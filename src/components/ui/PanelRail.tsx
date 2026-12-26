import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { ChevronsDown, ChevronsLeft, ChevronsRight, ChevronsUp, type LucideIcon } from 'lucide-react';

/** Shared navigation for apps and editor plugins. The caller retains the panel state and its mounted content. */
export interface RailPanel {
  key: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  select: (byKeyboard: boolean) => void;
  /** The host puts its own and the plugin's ids in separate namespaces. */
  group?: string;
  tab?: string;
  id?: string;
  controls?: string;
  badge?: ReactNode;
  testId: string;
}

const SHEET = '(max-width: 859px) and (orientation: portrait), (max-width: 680px)';
function useSheet(sheet: boolean | 'responsive'): boolean {
  const [compact, setCompact] = useState(() => typeof matchMedia === 'function' && matchMedia(SHEET).matches);
  useEffect(() => {
    if (sheet !== 'responsive' || typeof matchMedia !== 'function') return;
    const mq = matchMedia(SHEET);
    const update = (): void => setCompact(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, [sheet]);
  return sheet === 'responsive' ? compact : sheet;
}

/** Keep the whole exposed strip clickable. Buttons (including their SVGs) already perform their own action. */
export function railBackground(event: React.MouseEvent): boolean {
  return event.target instanceof Element && !event.target.closest('button');
}

export function PanelRail({ panels, name, bodyId, collapsed, sheet, toggle, triggerTestId, toggleRef, end }: {
  panels: RailPanel[];
  name: string;
  bodyId: string;
  collapsed: boolean;
  sheet: boolean | 'responsive';
  toggle: () => void;
  triggerTestId: string;
  toggleRef?: Ref<HTMLButtonElement>;
  end?: ReactNode;
}): React.ReactElement {
  const horizontal = useSheet(sheet);
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const [tip, setTip] = useState<{ key: string; label: string; x: number; y: number } | null>(null);
  const hint = (button: HTMLButtonElement, key: string, label: string): void => {
    const { left, top, width, height } = button.getBoundingClientRect();
    setTip({ key, label, x: horizontal ? left + width / 2 : left - 12, y: horizontal ? top - 9 : top + height / 2 });
  };
  const clear = (key: string): void => setTip(t => t?.key === key ? null : t);
  const move = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    const count = panels.length;
    const to = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? (index + 1) % count
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? (index + count - 1) % count
      : event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : -1;
    if (to === -1) return;
    event.preventDefault();
    refs.current[to]?.focus();
    panels[to]!.select(true);
  };
  const Toggle = horizontal ? (collapsed ? ChevronsUp : ChevronsDown) : (collapsed ? ChevronsLeft : ChevronsRight);
  const action = collapsed ? 'Open the panel' : horizontal ? 'Minimise the panel' : 'Collapse the panel';
  return (
    <div className="wk-panel-rail" data-sheet={horizontal} data-collapsed={collapsed}>
      {panels.length > 0 && (
        <div className="wk-panel-rail-items" role="tablist" aria-label={name}
          aria-orientation={horizontal ? 'horizontal' : 'vertical'} onScroll={() => setTip(null)}>
          {panels.map(({ key, label, icon: Icon, active, select, group, tab, id, controls, badge, testId }, i) => (
            <button key={key} type="button" id={id} role="tab" ref={el => { refs.current[i] = el; }}
              aria-selected={active} aria-controls={controls ?? bodyId} tabIndex={active ? 0 : -1}
              data-testid={testId} data-tab={tab} data-group={group} className="wk-panel-rail-button"
              onKeyDown={e => move(e, i)} onClick={() => { setTip(null); select(false); }}
              onFocus={e => hint(e.currentTarget, key, label)} onBlur={() => clear(key)}
              onPointerEnter={e => { if (e.pointerType !== 'touch') hint(e.currentTarget, key, label); }}
              onPointerLeave={() => clear(key)}>
              <Icon size={18} aria-hidden />
              <span className="wk-panel-rail-label">{label}</span>
              {badge}
            </button>
          ))}
        </div>
      )}
      <button type="button" ref={toggleRef} className="wk-panel-rail-button wk-panel-rail-toggle"
        data-testid={triggerTestId} aria-controls={bodyId} aria-expanded={!collapsed}
        aria-label={action} title={action} onClick={() => { setTip(null); toggle(); }}>
        <Toggle size={17} aria-hidden />
      </button>
      {end}
      {tip !== null && <span className="wk-panel-rail-tip" aria-hidden style={{ left: tip.x, top: tip.y }}>{tip.label}</span>}
    </div>
  );
}
