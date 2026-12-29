import { create } from 'zustand';

/**
 * studio#631: the seats a composer send uses, per viewer. Stored as the seats the operator DROPPED
 * (localStorage, this browser), so a seat the daemon adds later is on until it is dropped — the
 * launch form's rule (every eligible seat, minus what you turned off). The Desk / session composer's
 * helper row and the Ask drawer's write it; the Ask's first send (`POST /chats {clis}`) and a
 * `/workflow-<key>` launch (`POST /runs {clisJson}`) both read it, so what the row shows is what is
 * sent. The New job wizard keeps its own choice ([`useLaunchSeats`], studio#840).
 */
const KEY = 'wicked_composer_dropped_seats';
/** (operator ruling 2026-10-11) The OPT-IN seats the operator turned ON (opencode): off unless picked. */
const PICK_KEY = 'wicked_composer_picked_optin_seats';

/** The opt-in CLIs — never in a default pick (opencode keeps stalling); an instance is its CLI's. */
export const OPT_IN_SEAT_KEYS: readonly string[] = ['opencode'];
/** The one-line note shown beside an opt-in seat. */
export const OPT_IN_NOTE = 'opt-in: known to stall';

export function isOptInKey(key: string): boolean {
  return OPT_IN_SEAT_KEYS.includes(key.split('#')[0] ?? key);
}

/** Whether a seat is in a DEFAULT pick: every seat but an opt-in one, or a named profile, the operator has not picked. */
export function defaultOn(key: string, picked: readonly string[] = useComposerSeats.getState().picked): boolean {
  return !offByDefault(key, null) || picked.includes(key);
}

/** A named profile of a CLI (`codex#studio_…`, crew's managed seat): a helper of its own beside the CLI it runs on. */
export function isProfileKey(key: string): boolean {
  return /^[^#]+#studio_[0-9a-f]{32}$/u.test(key);
}

/** The helper whose sign-in `key` uses: a named profile shares its tool's; any other helper has its own. */
export function signInKeyOf(key: string): string {
  return isProfileKey(key) ? key.slice(0, key.indexOf('#')) : key;
}

/**
 * Whether a helper joins a send only when the person turned it on here. `pool` is the saved pick of helpers for new work
 * (Agents), and the rule is crew's for a job (`jobSeatPool`): with a pick, exactly the picked ones join by themselves, an
 * opt-in one included; with none saved, everyone but the opt-in ones and the named profiles.
 */
export function offByDefault(key: string, pool: readonly string[] | null): boolean {
  return pool !== null ? !pool.includes(key) : isOptInKey(key) || isProfileKey(key);
}

/** Whether `key` is OFF for a send: not turned on when it is off by default, else dropped. */
export function seatOff(key: string, dropped: readonly string[], picked: readonly string[], pool: readonly string[] | null = null): boolean {
  return offByDefault(key, pool) ? !picked.includes(key) : dropped.includes(key);
}

function load(storeKey: string): string[] {
  try {
    const raw = globalThis.localStorage?.getItem(storeKey);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string') : [];
  } catch {
    return [];
  }
}

function save(dropped: readonly string[], storeKey: string): void {
  try { globalThis.localStorage?.setItem(storeKey, JSON.stringify(dropped)); } catch { /* private mode: this tab only */ }
}

interface ComposerSeatsStore {
  dropped: string[];
  /** The opt-in seats turned ON. */
  picked: string[];
  /** The seats turned ON by a press in this tab since a chat last opened. Never stored: a choice remembered from another
   *  day or chat is not a press for this one ({@link pressedForChat}). */
  pressed: string[];
  /** Turn one seat off (or back on); an opt-in seat toggles its explicit pick. `asPick`: toggle the
   *  explicit pick for any seat that is off by default (PRODUCT-WORKS J4: a signed-out or benched
   *  helper in the New job wizard). `drop`: toggle whether it is left out, for an opt-in one that is on by the saved pick. */
  toggle: (key: string, asPick?: boolean | 'drop') => void;
}

/** One composer's saved helper choice, under its own storage keys (studio#840). */
function createSeatChoice(droppedKey: string, pickedKey: string) {
  const press = (now: readonly string[], key: string, on: boolean): string[] => [...now.filter((k) => k !== key), ...(on ? [key] : [])];
  const store = create<ComposerSeatsStore>((set, get) => ({
    dropped: load(droppedKey),
    picked: load(pickedKey),
    pressed: [],
    toggle: (key, asPick = false) => {
      // Re-read the stored choice first: another tab may have changed it since this one loaded
      // (codex r2 on #631) — a toggle applies to the latest choice, never overwrites it.
      if (asPick !== 'drop' && (asPick || isOptInKey(key))) {
        const cur = load(pickedKey);
        const picked = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key];
        save(picked, pickedKey);
        set({ picked, pressed: press(get().pressed, key, picked.includes(key)) });
        return;
      }
      const cur = load(droppedKey);
      const dropped = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key];
      save(dropped, droppedKey);
      set({ dropped, pressed: press(get().pressed, key, !dropped.includes(key)) });
    },
  }));
  // Another tab's toggle lands here too, so every tab sends the same choice.
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (e) => {
      if (e.key === droppedKey) store.setState({ dropped: load(droppedKey) });
      if (e.key === pickedKey) store.setState({ picked: load(pickedKey) });
    });
  }
  const reset = (): void => {
    save([], droppedKey);
    save([], pickedKey);
    store.setState({ dropped: [], picked: [], pressed: [] });
  };
  return { store, reset };
}

const composerChoice = createSeatChoice(KEY, PICK_KEY);
/** The Desk / session composer's and the Ask drawer's helper choice: both show a helpers row. */
export const useComposerSeats = composerChoice.store;

/**
 * studio#840: the New job wizard's own helper choice. It used to share the composer's, so helpers
 * turned off for one job stayed off for every later Ask — whose drawer then refused the send with
 * nothing left to pick. A job's pick is the job's; it never changes who answers an Ask.
 */
export const LAUNCH_DROPPED_KEY = 'wicked_launch_dropped_seats';
export const LAUNCH_PICKED_KEY = 'wicked_launch_picked_optin_seats';
const launchChoice = createSeatChoice(LAUNCH_DROPPED_KEY, LAUNCH_PICKED_KEY);
export const useLaunchSeats = launchChoice.store;

/** The seats a send uses: the eligible ones, in roster order, minus the dropped, and one that is off by default
 *  ({@link offByDefault}) only when the operator turned it on here. */
export function chosenSeats(
  eligible: readonly string[],
  dropped: readonly string[],
  picked: readonly string[] = useComposerSeats.getState().picked,
  pool: readonly string[] | null = null,
): string[] {
  return eligible.filter((k) => !seatOff(k, dropped, picked, pool));
}

/** The helpers of `clis` the person pressed for the chat that opens now: the lead when they picked it (`lead`), and the ones
 *  they turned on in the helpers row since the last chat. The default list and a remembered choice are neither. */
export function pressedForChat(clis: readonly string[], lead: string | null): string[] {
  const { pressed } = useComposerSeats.getState();
  return clis.filter((k) => k === lead || pressed.includes(k));
}

/** The chat opened with them: the next chat starts with none pressed. */
export function pressesUsed(): void {
  useComposerSeats.setState({ pressed: [] });
}

/** The refusal when every eligible seat is dropped — the send would otherwise fall back to them all. */
export const NO_SEAT_PICKED = 'No helper is picked for this send — turn one on in the helpers row.';

/** A helper that is ON for a send but the daemon will not seat in it (out of quota, benched, not
 *  signed in): its name and the daemon's reason, when it gave one. */
export interface UnavailableSeat {
  name: string;
  reason?: string | undefined;
}

/**
 * studio#840: the refusal when no helper is left for a send, saying why when a helper that is ON
 * cannot answer (the E2E's case: Copilot, the only one left on, was out of quota, so "no helper is
 * picked" read as wrong — one was).
 */
export function noSeatPickedMessage(unavailable: readonly UnavailableSeat[]): string {
  if (unavailable.length === 0) return NO_SEAT_PICKED;
  const said = unavailable.map((u) => (u.reason !== undefined && u.reason !== '' ? `${u.name} (${u.reason})` : u.name)).join(', ');
  const verb = unavailable.length === 1 ? 'is on but can’t answer right now' : 'are on but can’t answer right now';
  return `No helper can take this send — ${said} ${verb}. Turn another one on in the helpers row.`;
}

/** Test hook: back to nothing dropped, in every composer's choice. */
export function resetComposerSeats(): void {
  composerChoice.reset();
  launchChoice.reset();
}
