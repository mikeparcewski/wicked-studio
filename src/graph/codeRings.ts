/**
 * The code adapter for the ring model (Graph rings, part 1). It owns everything code-specific — how a
 * blast radius becomes rings, the collapse/paging state, the owner map, the ring labels, the block
 * order and the refusal wording — and hands ringModel.ts only placed nodes, drawn items, an ownerOf
 * and a levelLabel. ringModel knows nothing of files, symbols or hops.
 *
 * Ids are tagged: q:<query> (the centre), n:<symbolId>, g:<level>:<encodedFile> (a file group),
 * m:<level>:files (a ring's "+N more files"), m:<groupId> (a group's "+N more" members), s:<k>
 * (the summary). The tags are this module's private contract; ringModel never parses one.
 */

import {
  REFUSE_LIMIT,
  type AdapterView,
  type Item,
  type RingInput,
  type VisibleModel,
  tryApply as tryApplyCore,
  visibleModel,
} from './ringModel.js';

// Re-exported so callers import bfsLevels from the adapter too; ringModel.ts stays the source.
export { bfsLevels } from './ringModel.js';

export interface CodeRow {
  symbolId: string;
  name: string;
  file: string;
  /** blast depth; placed when a supported positive hop, otherwise the row is unplaced. */
  depth: number | null;
}

export interface CodeSliceNode {
  symbolId: string;
  name: string;
  file: string;
}

/** A raw dependency edge, read as "src depends on tgt"; endpoints are symbolIds or the query name. */
export interface CodeRawEdge {
  src: string;
  tgt: string;
}

export interface CodeBlastInput {
  query: string;
  rows: CodeRow[];
  edges: CodeRawEdge[];
  /** the broader loaded slice (optional); a slice node with no row is a centre member or loaded-not-placed. */
  sliceNodes?: CodeSliceNode[];
}

export interface CollapseState {
  openLevel: number;
  /** level → pages of 12 files shown (absent = 1). */
  filePages: Readonly<Record<number, number>>;
  /** open group ids. */
  openGroups: ReadonlySet<string>;
  /** group id → pages of 20 members shown (absent = 1). */
  memberPages: Readonly<Record<string, number>>;
}

export const INLINE_MAX = 24; // a level with ≤ this many rows shows symbols inline
export const FILE_PAGE = 12; // files per "+N more files" page
export const MEMBER_PAGE = 20; // members per "+N more" page
export const DEFAULT_LIMIT = 150; // the largest level whose closed view stays under this is openLevel

/** A row counted but never drawn (bad/missing depth), retained so a later inspector can list it. */
export interface CodeUnplacedRow {
  id: string;
  name: string;
  file: string;
  depth: number | null;
}

/** The code adapter's drawable model: the generic model plus the retained unplaced rows. */
export interface CodeVisibleModel extends VisibleModel {
  unplacedRows: CodeUnplacedRow[];
}

export interface BlockDescriptor {
  level: number;
  kind: 'symbol' | 'group' | 'more-files';
  id: string;
  label: string;
  count: number;
  file?: string;
  open?: boolean;
  /** for a group: the full member list (tagged ids), sorted by label then id, regardless of paging. */
  members?: string[];
}

interface PlacedSymbol {
  symbolId: string;
  id: string; // n:<symbolId>
  name: string;
  file: string;
  level: number;
}

interface FileBlock {
  file: string;
  groupId: string; // g:<level>:<enc>
  members: PlacedSymbol[]; // sorted by (label, id)
  count: number;
}

// Unicode-mode matching leaves valid surrogate pairs intact. %u cannot be emitted by encodeURIComponent.
const enc = (file: string): string => file.split(/([\uD800-\uDFFF])/u)
  .map((part, index) => index % 2 === 0 ? encodeURIComponent(part) : `%u${part.charCodeAt(0).toString(16)}`)
  .join('');
const groupIdOf = (level: number, file: string): string => `g:${level}:${enc(file)}`;
const moreFilesId = (level: number): string => `m:${level}:files`;
const moreMembersId = (groupId: string): string => `m:${groupId}`;
const summaryId = (level: number): string => `s:${level}`;

const compareText = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;
const byLabelThenId = (a: PlacedSymbol, b: PlacedSymbol): number =>
  compareText(a.name, b.name) || compareText(a.id, b.id);
const byMetadata = (a: { name: string; file: string }, b: { name: string; file: string }): number =>
  compareText(a.name, b.name) || compareText(a.file, b.file);

// Even empty rings allocate a guide and spine, so bound the drawable hop as well as the item count.
export const isDrawableHop = (depth: unknown): depth is number =>
  typeof depth === 'number' && Number.isSafeInteger(depth) && depth >= 1 && depth <= REFUSE_LIMIT;

// Block sort: −count, full file path, id.
const byBlockOrder = (a: FileBlock, b: FileBlock): number =>
  b.count - a.count || (a.file < b.file ? -1 : a.file > b.file ? 1 : a.groupId < b.groupId ? -1 : a.groupId > b.groupId ? 1 : 0);

export interface CodeRings {
  readonly focusId: string;
  defaultState(): CollapseState;
  ringInput(): RingInput;
  view(state: CollapseState): AdapterView;
  model(state: CollapseState): CodeVisibleModel;
  blocks(state: CollapseState, level: number): BlockDescriptor[];
  levelAccounting(state: CollapseState): Map<number, { placed: number; drawn: number; closed: number; more: number; summary: number }>;
  openGroup(state: CollapseState, groupId: string): CollapseState;
  closeGroup(state: CollapseState, groupId: string): CollapseState;
  moreGroups(state: CollapseState, level: number): CollapseState;
  moreMembers(state: CollapseState, groupId: string): CollapseState;
  openToLevel(state: CollapseState, level: number): CollapseState;
  reveal(state: CollapseState, id: string): CollapseState;
  tryApply(prev: CollapseState, next: CollapseState): { state: CollapseState; refused?: { visible: number; message: string } };
  refusalText(visible: number): string;
}

export function buildCodeRings(input: CodeBlastInput): CodeRings {
  const { query } = input;
  const focusId = `q:${query}`;

  const rowIds = new Set(input.rows.map((r) => r.symbolId));
  const slice = input.sliceNodes ?? [];
  const centreMemberIds = new Set(slice.filter((s) => s.name === query && !rowIds.has(s.symbolId)).map((s) => s.symbolId));
  const centreMembers = new Set([...centreMemberIds].map((id) => `n:${id}`));
  const loadedNotPlaced = new Set(slice
    .filter((s) => !rowIds.has(s.symbolId) && !centreMemberIds.has(s.symbolId))
    .map((s) => s.symbolId)).size;

  // Keep one row per ID, preferring the shallowest valid depth, then name and path.
  const placedBySymbol = new Map<string, PlacedSymbol>();
  const unplacedBySymbol = new Map<string, CodeUnplacedRow>();
  for (const r of input.rows) {
    const id = `n:${r.symbolId}`;
    if (!isDrawableHop(r.depth)) {
      const prev = unplacedBySymbol.get(r.symbolId);
      if (!prev || (byMetadata(r, prev) || compareText(String(r.depth), String(prev.depth))) < 0) {
        unplacedBySymbol.set(r.symbolId, { id, name: r.name, file: r.file, depth: r.depth });
      }
      continue;
    }
    const prev = placedBySymbol.get(r.symbolId);
    if (!prev || (r.depth - prev.level || byMetadata(r, prev)) < 0) {
      placedBySymbol.set(r.symbolId, { symbolId: r.symbolId, id, name: r.name, file: r.file, level: r.depth });
    }
  }
  for (const symbolId of placedBySymbol.keys()) unplacedBySymbol.delete(symbolId);
  const unplacedRows = [...unplacedBySymbol.values()];
  const unplaced = unplacedRows.length;
  const placed = [...placedBySymbol.values()];
  const levelById = new Map<string, number>();
  const symbolsByLevel = new Map<number, PlacedSymbol[]>();
  for (const p of placed) {
    levelById.set(p.id, p.level);
    const symbols = symbolsByLevel.get(p.level);
    if (symbols) symbols.push(p);
    else symbolsByLevel.set(p.level, [p]);
  }

  const placedLevels = [...symbolsByLevel.keys()].sort((a, b) => a - b);
  const maxPlacedLevel = placedLevels.at(-1) ?? 0;

  // Per level: the placed symbols, and (when grouped) the file blocks in block order.
  const perLevel = new Map<number, { symbols: PlacedSymbol[]; inline: boolean; fileBlocks: FileBlock[] }>();
  for (const k of placedLevels) {
    const symbols = symbolsByLevel.get(k)!.sort(byLabelThenId);
    const inline = symbols.length <= INLINE_MAX;
    const byFile = new Map<string, PlacedSymbol[]>();
    if (!inline) {
      for (const s of symbols) (byFile.get(s.file) ?? byFile.set(s.file, []).get(s.file)!).push(s);
    }
    const fileBlocks: FileBlock[] = [...byFile.entries()]
      .map(([file, members]) => ({ file, groupId: groupIdOf(k, file), members, count: members.length }))
      .sort(byBlockOrder);
    perLevel.set(k, { symbols, inline, fileBlocks });
  }

  // O(1) lookups built once: symbol id → {level, file index, member index}; group id → {level, file index, block}.
  const symbolLoc = new Map<string, { level: number; fileIndex: number; memberIndex: number }>();
  const blockByGroupId = new Map<string, { level: number; fileIndex: number; fb: FileBlock }>();
  for (const k of placedLevels) {
    const pl = perLevel.get(k)!;
    pl.fileBlocks.forEach((fb, fi) => {
      blockByGroupId.set(fb.groupId, { level: k, fileIndex: fi, fb });
      fb.members.forEach((m, mi) => symbolLoc.set(m.id, { level: k, fileIndex: fi, memberIndex: mi }));
    });
  }

  const placedCount = (k: number): number => perLevel.get(k)?.symbols.length ?? 0;
  const filePagesOf = (state: CollapseState, k: number): number => Math.max(1, state.filePages[k] ?? 1);
  const memberPagesOf = (state: CollapseState, groupId: string): number => Math.max(1, state.memberPages[groupId] ?? 1);
  const shownFiles = (state: CollapseState, k: number): number => {
    const total = perLevel.get(k)?.fileBlocks.length ?? 0;
    return Math.min(total, filePagesOf(state, k) * FILE_PAGE);
  };
  const shownMembers = (state: CollapseState, fb: FileBlock): number => Math.min(fb.members.length, memberPagesOf(state, fb.groupId) * MEMBER_PAGE);

  // Tagged edges: a centre-member endpoint (or the query itself) becomes the focus; everything else n:<id>.
  const tag = (raw: string): string =>
    !rowIds.has(raw) && (raw === focusId || raw === query || raw === 'q:' || centreMemberIds.has(raw))
      ? focusId : `n:${raw}`;
  const taggedEdges = input.edges.map((e) => ({ src: tag(e.src), tgt: tag(e.tgt) }));

  const ringInput = (): RingInput => ({
    focusId,
    nodes: placed.map((p) => ({ id: p.id, label: p.name, level: p.level, groupKey: p.file })),
    edges: taggedEdges,
  });

  // ---- default openLevel: largest L ≥ 1 whose all-closed view stays ≤ DEFAULT_LIMIT ----
  let closedVisible = 1; // focus
  let defaultOpenLevel = Math.max(1, maxPlacedLevel);
  for (const k of placedLevels) {
    const pl = perLevel.get(k)!;
    const total = pl.fileBlocks.length;
    closedVisible += pl.inline ? pl.symbols.length : Math.min(total, FILE_PAGE) + Number(total > FILE_PAGE);
    if (closedVisible + Number(k < maxPlacedLevel) > DEFAULT_LIMIT) {
      defaultOpenLevel = Math.max(1, k - 1);
      break;
    }
  }

  const defaultState = (): CollapseState => ({ openLevel: defaultOpenLevel, filePages: {}, openGroups: new Set(), memberPages: {} });

  // ---- block descriptors per level ----
  const blocks = (state: CollapseState, level: number): BlockDescriptor[] => {
    const pl = perLevel.get(level);
    if (pl === undefined) return [];
    if (pl.inline) {
      return pl.symbols.map((s) => ({ level, kind: 'symbol' as const, id: s.id, label: s.name, count: 1 }));
    }
    const out: BlockDescriptor[] = [];
    const shown = shownFiles(state, level);
    pl.fileBlocks.slice(0, shown).forEach((fb) => {
      out.push({
        level,
        kind: 'group',
        id: fb.groupId,
        label: fb.file,
        count: fb.count,
        file: fb.file,
        open: state.openGroups.has(fb.groupId),
        members: fb.members.map((m) => m.id),
      });
    });
    const hidden = pl.fileBlocks.length - shown;
    if (hidden > 0) out.push({ level, kind: 'more-files', id: moreFilesId(level), label: `+${hidden} more files`, count: hidden });
    return out;
  };

  // ---- the drawn items for a state, with block order stamped into item.order ----
  const buildItems = (state: CollapseState): Item[] => {
    const items: Item[] = [];
    let order = 0;
    const focusCount = Math.max(1, centreMemberIds.size);
    items.push({
      id: focusId,
      kind: 'focus',
      size: 'focus',
      outlined: false,
      refocusable: false,
      activatable: false,
      level: 0,
      order: order++,
      colorLevel: 0,
      label: query,
      count: focusCount,
      hiddenLinks: 0,
    });

    for (const k of placedLevels) {
      if (k > state.openLevel) continue;
      const pl = perLevel.get(k)!;
      if (pl.inline) {
        for (const s of pl.symbols) items.push(symbolItem(s, order++));
        continue;
      }
      const shown = shownFiles(state, k);
      const shownBlocks = pl.fileBlocks.slice(0, shown);
      for (const fb of shownBlocks) {
        if (!state.openGroups.has(fb.groupId)) {
          items.push(groupItem(fb, k, order++));
          continue;
        }
        const sm = shownMembers(state, fb);
        for (const m of fb.members.slice(0, sm)) items.push(symbolItem(m, order++));
        const overflow = fb.members.length - sm;
        if (overflow > 0)
          items.push(placeholderItem(moreMembersId(fb.groupId), 'more', `+${overflow} more`, overflow, k, order++));
      }
      const hiddenFiles = pl.fileBlocks.length - shown;
      if (hiddenFiles > 0)
        items.push(placeholderItem(moreFilesId(k), 'more', `+${hiddenFiles} more files`, hiddenFiles, k, order++));
    }

    if (state.openLevel < maxPlacedLevel) {
      const first = state.openLevel + 1;
      const last = maxPlacedLevel;
      const total = placedLevels.filter((k) => k > state.openLevel).reduce((s, k) => s + placedCount(k), 0);
      const label = `${first}${last > first ? `–${last}` : ''} hop${last > 1 ? 's' : ''} · ${total}`;
      items.push(placeholderItem(summaryId(first), 'summary', label, total, first, order++));
    }
    return items;
  };

  const symbolItem = (s: PlacedSymbol, order: number): Item => ({
    id: s.id,
    kind: 'symbol',
    size: 'node',
    outlined: false,
    refocusable: true,
    activatable: false,
    level: s.level,
    order,
    colorLevel: s.level,
    label: s.name,
    count: 1,
    hiddenLinks: 0,
  });
  const groupItem = (fb: FileBlock, level: number, order: number): Item => ({
    id: fb.groupId,
    kind: 'group',
    size: 'placeholder',
    outlined: true,
    refocusable: false,
    activatable: true,
    level,
    order,
    colorLevel: level,
    label: fb.file,
    count: fb.count,
    hiddenLinks: 0,
  });
  const placeholderItem = (id: string, kind: 'more' | 'summary', label: string, count: number, level: number, order: number): Item => ({
    id,
    kind,
    size: 'placeholder',
    outlined: true,
    refocusable: false,
    activatable: true,
    level,
    order,
    colorLevel: level,
    label,
    count,
    hiddenLinks: 0,
  });

  // ---- owner map (first match wins; every ownerOf lookup is O(1) via symbolLoc) ----
  const ownerOf = (state: CollapseState) => (id: string): string => {
    if (id === focusId || centreMembers.has(id)) return focusId;
    const lvl = levelById.get(id);
    if (lvl === undefined) return id; // not a placed symbol
    if (lvl > state.openLevel) return summaryId(state.openLevel + 1); // 1: summary
    const pl = perLevel.get(lvl)!;
    if (pl.inline) return id; // 4: the node itself
    const loc = symbolLoc.get(id);
    if (loc === undefined) return id;
    const shown = shownFiles(state, lvl);
    if (loc.fileIndex >= shown) return moreFilesId(lvl); // 2: "+N more files"
    const fb = pl.fileBlocks[loc.fileIndex]!;
    if (!state.openGroups.has(fb.groupId)) return fb.groupId; // 3: the closed group
    if (loc.memberIndex >= shownMembers(state, fb)) return moreMembersId(fb.groupId); // 3: the group's "+N more"
    return id; // 4: the node itself
  };

  const membersOf = (state: CollapseState) => (itemId: string): string[] => {
    if (itemId === focusId) return [...centreMemberIds].map((s) => `n:${s}`);
    const lvl = levelById.get(itemId);
    if (lvl !== undefined) return [itemId]; // a drawn symbol represents itself
    // summary
    if (itemId.startsWith('s:')) {
      const first = Number(itemId.slice(2));
      return placed.filter((p) => p.level >= first).map((p) => p.id);
    }
    // "+N more files"
    const mf = /^m:(\d+):files$/.exec(itemId);
    if (mf) {
      const k = Number(mf[1]);
      const pl = perLevel.get(k);
      if (pl === undefined) return [];
      return pl.fileBlocks.slice(shownFiles(state, k)).flatMap((fb) => fb.members.map((m) => m.id));
    }
    // a group "+N more" members: m:g:<level>:<enc>
    if (itemId.startsWith('m:g:')) {
      const entry = blockByGroupId.get(itemId.slice(2));
      if (entry === undefined) return [];
      return entry.fb.members.slice(shownMembers(state, entry.fb)).map((m) => m.id);
    }
    // a closed group: g:<level>:<enc>
    if (itemId.startsWith('g:')) {
      const entry = blockByGroupId.get(itemId);
      return entry ? entry.fb.members.map((m) => m.id) : [];
    }
    return [];
  };

  const levelLabel = (k: number, count: number): string => `${k} hop${k === 1 ? '' : 's'} · ${count}`;

  const view = (state: CollapseState): AdapterView => {
    const items = buildItems(state);
    const shownByLevel = new Map<number, number>();
    for (const it of items) shownByLevel.set(it.level, (shownByLevel.get(it.level) ?? 0) + 1);
    return {
      items,
      openLevel: state.openLevel,
      ownerOf: ownerOf(state),
      levelLabel,
      membersOf: membersOf(state),
      centreMembers,
      placedLevels,
      placedCount,
      shownCount: (k: number) => shownByLevel.get(k) ?? 0,
      unplaced,
      loadedNotPlaced,
    };
  };

  const model = (state: CollapseState): CodeVisibleModel => ({ ...visibleModel(ringInput(), view(state)), unplacedRows });

  // ---- per-level conservation accounting (rows) ----
  const levelAccounting = (state: CollapseState) => {
    const out = new Map<number, { placed: number; drawn: number; closed: number; more: number; summary: number }>();
    for (const k of placedLevels) {
      const placedK = placedCount(k);
      const acc = { placed: placedK, drawn: 0, closed: 0, more: 0, summary: 0 };
      if (k > state.openLevel) {
        acc.summary = placedK;
      } else {
        const pl = perLevel.get(k)!;
        if (pl.inline) {
          acc.drawn = placedK;
        } else {
          const shown = shownFiles(state, k);
          pl.fileBlocks.slice(0, shown).forEach((fb) => {
            if (!state.openGroups.has(fb.groupId)) {
              acc.closed += fb.count;
            } else {
              const sm = shownMembers(state, fb);
              acc.drawn += sm;
              acc.more += fb.members.length - sm;
            }
          });
          acc.more += pl.fileBlocks.slice(shown).reduce((s, fb) => s + fb.count, 0);
        }
      }
      out.set(k, acc);
    }
    return out;
  };

  // ---- transitions ----
  const withFilePages = (state: CollapseState, level: number, pages: number): CollapseState => ({
    ...state,
    filePages: { ...state.filePages, [level]: pages },
  });
  const withMemberPages = (state: CollapseState, groupId: string, pages: number): CollapseState => ({
    ...state,
    memberPages: { ...state.memberPages, [groupId]: pages },
  });

  const openGroup = (state: CollapseState, groupId: string): CollapseState => ({ ...state, openGroups: new Set([...state.openGroups, groupId]) });
  const closeGroup = (state: CollapseState, groupId: string): CollapseState => {
    const next = new Set(state.openGroups);
    next.delete(groupId);
    return { ...state, openGroups: next };
  };
  const moreGroups = (state: CollapseState, level: number): CollapseState => withFilePages(state, level, filePagesOf(state, level) + 1);
  const moreMembers = (state: CollapseState, groupId: string): CollapseState => withMemberPages(state, groupId, memberPagesOf(state, groupId) + 1);
  const openToLevel = (state: CollapseState, level: number): CollapseState => ({ ...state, openLevel: level });

  const reveal = (state: CollapseState, id: string): CollapseState => {
    // reveal a symbol: open its level, file page, group and member page so it is drawn.
    if (id.startsWith('n:')) {
      const lvl = levelById.get(id);
      if (lvl === undefined) return state;
      let next: CollapseState = lvl > state.openLevel ? openToLevel(state, lvl) : state;
      const pl = perLevel.get(lvl)!;
      if (pl.inline) return next;
      const loc = symbolLoc.get(id);
      if (loc === undefined) return next;
      const fb = pl.fileBlocks[loc.fileIndex]!;
      const neededFilePages = Math.ceil((loc.fileIndex + 1) / FILE_PAGE);
      if (neededFilePages > filePagesOf(next, lvl)) next = withFilePages(next, lvl, neededFilePages);
      next = openGroup(next, fb.groupId);
      const neededMemberPages = Math.ceil((loc.memberIndex + 1) / MEMBER_PAGE);
      if (neededMemberPages > memberPagesOf(next, fb.groupId)) next = withMemberPages(next, fb.groupId, neededMemberPages);
      return next;
    }
    // reveal a file group: open its level and file page only; leave its expansion and member page alone.
    if (id.startsWith('g:')) {
      const entry = blockByGroupId.get(id);
      if (entry === undefined) return state;
      const { level: lvl, fileIndex } = entry;
      let next: CollapseState = lvl > state.openLevel ? openToLevel(state, lvl) : state;
      const neededFilePages = Math.ceil((fileIndex + 1) / FILE_PAGE);
      if (neededFilePages > filePagesOf(next, lvl)) next = withFilePages(next, lvl, neededFilePages);
      return next;
    }
    return state;
  };

  const refusalText = (visible: number): string => `Showing ${visible}. Close a group to open more.`;

  const tryApply = (prev: CollapseState, next: CollapseState): { state: CollapseState; refused?: { visible: number; message: string } } => {
    const res = tryApplyCore(prev, next, (s) => model(s).counts.visible);
    if (res.refused) {
      const current = model(prev).counts.visible;
      return { state: res.state, refused: { visible: res.refused.visible, message: refusalText(current) } };
    }
    return { state: res.state };
  };

  return {
    focusId,
    defaultState,
    ringInput,
    view,
    model,
    blocks,
    levelAccounting,
    openGroup,
    closeGroup,
    moreGroups,
    moreMembers,
    openToLevel,
    reveal,
    tryApply,
    refusalText,
  };
}
