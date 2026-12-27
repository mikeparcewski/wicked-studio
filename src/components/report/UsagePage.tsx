import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Download, RefreshCw } from 'lucide-react';
import { apiFetch } from '../../api/client.js';
import type { Navigate } from '../../hooks/useRoute.js';
import { useCapabilities } from '../../store/capabilities.js';
import type { UsageCatalog } from '../../usage/catalog.js';
import { flushUsage, privacySignal, setAllowed } from '../../usage/collector.js';
import { usageLabel, usageRate, usageTotals } from '../../usage/summary.js';
import type { StudioTraffic, StudioUsageResponse } from '../../usage/types.js';
import { readUsageAccess, usageCatalog, useUsageAccess, useUsagePreference } from '../../usage/useStudioUsage.js';
import { Segmented, Skeleton, Switch } from '../ui/index.js';

type Report = { data: StudioUsageResponse; catalog: UsageCatalog };
type Topic = 'views' | 'components' | 'actions' | 'links';
type Filter = 'active' | 'unused' | 'all';
const PER_PAGE = 8;
const fmt = (n: number): string => n.toLocaleString();
const breakdown = (entries: [string, number][]): string => entries.map(([key, n]) => usageLabel(key) + ' ' + fmt(n)).join(' · ');
function Breakdown({ entries }: { entries: [string, number][] }): React.ReactElement {
  return entries.length > 2
    ? <details><summary>{breakdown(entries.slice(0, 2))} · {entries.length - 2} more</summary>{breakdown(entries.slice(2))}</details>
    : <>{breakdown(entries) || '—'}</>;
}

/** What is kept, what never is, and where: always on screen beside the switch. */
function UsageChoice({ accounts }: { accounts: boolean }): React.ReactElement {
  const on = useUsagePreference();
  const [unsaved, setUnsaved] = useState<'on' | 'off' | null>(null);
  const blocked = privacySignal();
  function choose(next: boolean): void {
    setUnsaved(setAllowed(next) ? null : next ? 'on' : 'off');
  }
  return <section data-studio-part="UsageSettings" aria-label="Counting" className="wk-usage-choice">
    <Switch label="Count what I use in this browser" checked={on} onChange={choose} data-testid="usage-switch"
      disabled={blocked ? 'Your browser asks sites not to track you, so counting stays off here.' : null} />
    <p role="status" data-testid="usage-state">{on ? 'Counting is on. Turn it off and it stops at once.' : 'Counting is off. Nothing from this browser is recorded or sent.'}</p>
    {unsaved === 'on' && <p role="alert">This browser couldn’t save your choice, so counting stays off.</p>}
    {unsaved === 'off' && <p role="alert">Counting has stopped in this tab, but this browser couldn’t save your choice. Check the switch after a reload.</p>}
    <dl className="wk-usage-kept" data-testid="usage-kept">
      <dt>What is kept</dt>
      <dd>The names of Studio’s own pages and components, with how often each was shown and used per day. Also which page came before, and how often a kind of request, such as sending a message, was accepted or failed.</dd>
      <dt>Never kept</dt>
      <dd>What you type or read, and the names of projects, repositories, files or people.</dd>
      <dt>Where</dt>
      <dd>In daily totals on the computer that runs this crew, for 30 days. Studio sends them nowhere else. Turning counting off keeps earlier totals until their 30 days are over.</dd>
      {accounts && <><dt>Who can see it</dt>
        <dd>Everyone’s totals are added together without names. People who can make changes on this crew can see them. The switch is only for you, in this browser.</dd></>}
    </dl>
  </section>;
}

export function UsagePage({ navigate }: { navigate: Navigate }): React.ReactElement {
  const supported = useCapabilities(s => s.studioUsage);
  const ready = useCapabilities(s => s.loaded);
  const { state: access, accounts } = useUsageAccess();
  const allowed = supported && access === 'yes';
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [fault, setFault] = useState(false);
  const [traffic, setTraffic] = useState<StudioTraffic>('browser');
  const [days, setDays] = useState<'1' | '7' | '30'>('7');
  const [topic, setTopic] = useState<Topic>('components');
  const [filter, setFilter] = useState<Filter>('active');
  const [scope, setScope] = useState<string | null>(null);
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  useEffect(() => { if (supported && access === 'unknown') void readUsageAccess(); }, [supported, access]);
  useEffect(() => {
    if (!allowed) return;
    let live = true;
    setLoading(true);
    setFault(false);
    void Promise.all([usageCatalog(), flushUsage()]).then(async ([catalog]) => {
      if (!live) return;
      const data = await apiFetch<StudioUsageResponse>('/insights/usage?traffic=' + traffic, { cache: 'no-store', referrerPolicy: 'no-referrer' });
      if (data.traffic !== traffic || !Array.isArray(data.rows)) throw new Error('Missing usage data');
      if (live) setReport({ data, catalog });
    }).catch(() => { if (live) { setFault(true); setReport(null); } }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [allowed, traffic, revision]);
  const data = report?.data.traffic === traffic ? report : null;
  const total = useMemo(() => data && usageTotals(data.data, data.catalog, Number(days), scope), [data, days, scope]);
  function choose(t: Topic, view: string | null = null): void {
    setTopic(t);
    setScope(view);
    setFilter('active');
    setKeyword('');
    setPage(0);
  }
  function download(): void {
    if (total === null) return;
    const rows = total.rows.map(row => ({ ...row, traffic, product: 'Studio', dateBasis: 'UTC' }));
    // A file on this device. Nothing is sent.
    const url = URL.createObjectURL(new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.download = 'studio-usage-' + traffic + '-' + total.since + '.json';
    a.href = url;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  const titles: Record<Topic, string[]> = {
    views: ['Page', 'Visits', 'How it opened', 'Page before'],
    components: ['Component', 'Shown', 'Used', 'Usage rate', 'Seen in'],
    actions: ['Request', 'Sent', 'Accepted', 'Failed'],
    links: ['Old address', 'Times opened'],
  };
  type Item = { key: string; name: React.ReactNode; values: React.ReactNode[]; n: number; untouched?: boolean };
  const rows: Item[] = [];
  if (total && topic === 'views') for (const v of total.pages) {
    rows.push({ key: v.key, n: v.n, name: v.n > 0
      ? <button type="button" className="wk-rep-link" onClick={() => choose('components', v.key)} aria-label={'Components in ' + usageLabel(v.key)}>
        {usageLabel(v.key)} <ArrowRight size={13} aria-hidden /></button> : usageLabel(v.key),
    values: [fmt(v.n), <Breakdown entries={v.via} />, <Breakdown entries={v.previous} />] });
  }
  if (total && topic === 'components') for (const c of total.components) {
    rows.push({ key: c.key, n: Math.max(c.n, c.used), untouched: c.n > 0 && !c.used, name: usageLabel(c.key),
      values: [fmt(c.n), fmt(c.used), usageRate(c.n, c.used), <Breakdown entries={c.onViews} />] });
  }
  if (total && topic === 'actions') for (const a of total.outcomes) {
    rows.push({ key: a.key, n: a.n, name: usageLabel(a.key), values: [fmt(a.n), fmt(a.ok), fmt(a.failed)] });
  }
  if (total && topic === 'links') for (const [key, n] of total.links) {
    rows.push({ key, n, name: usageLabel(key), values: [fmt(n)] });
  }
  const search = keyword.trim().toLowerCase();
  const matching = rows.filter(r => (filter === 'all' || (filter === 'unused' ? r.untouched : r.n > 0))
    && (!search || (usageLabel(r.key) + ' ' + r.key).toLowerCase().includes(search)));
  const last = Math.max(0, Math.ceil(matching.length / PER_PAGE) - 1);
  const current = Math.min(page, last);
  const start = current * PER_PAGE;
  const details: Record<Topic, string> = {
    views: 'Choose a page to see its components. Each time a page opens counts as a visit, a reload too.',
    components: 'Shown: it was visible on screen. Used: someone clicked it or changed it. Each counts at most once per visit.',
    actions: 'What Studio asked crew to do. An accepted request can still lead to a failed job; Insights shows how jobs ended.',
    links: 'Old addresses that led to a page. The visit itself counts for that page.',
  };
  const empty = traffic === 'browser' ? 'Nothing was counted in this period.' : 'Nothing was counted for automated checks in this period.';
  return <div className="wk-desk wk-desk2"><div className="wk-desk-scroll wk-desk2-scroll"><div className="wk-rep wk-usage" data-testid="studio-usage">
    <div className="wk-rep-col">
      <header className="wk-rep-head">
        <div className="wk-rep-hello">
          <button type="button" className="wk-rep-link" data-testid="usage-back" onClick={() => navigate('/report')}><ArrowLeft size={14} aria-hidden /> Insights</button>
          <h1 className="wk-rep-title">Studio usage</h1>
          <p className="wk-rep-lede">See which parts of Studio were shown and which were used.</p>
        </div>
        {allowed && <div className="wk-usage-controls">
          <button className="wk-btn wk-btn--quiet wk-btn--sm" type="button" data-testid="usage-refresh" disabled={loading} onClick={() => setRevision(v => v + 1)}>
            <RefreshCw size={14} aria-hidden /> Refresh</button>
          <button className="wk-btn wk-btn--secondary wk-btn--sm" type="button" data-studio-part="UsageExport"
            disabled={!total?.rows.length || loading} onClick={download}><Download size={14} aria-hidden /> Save as file</button>
        </div>}
      </header>
      {!ready || (supported && access === 'unknown') ? <Skeleton rows={3} variant="line" />
        : !supported ? <p className="wk-rep-quiet" data-testid="usage-unavailable">This crew does not count Studio usage. Nothing is recorded.</p>
        : access === 'failed' ? <div className="wk-usage-controls"><p role="alert" className="wk-rep-quiet">Couldn’t check whether you may see this. Nothing is recorded.</p>
          <button type="button" className="wk-btn wk-btn--secondary wk-btn--sm" onClick={() => void readUsageAccess()}>Try again</button></div>
        : access === 'no' ? <p className="wk-rep-quiet" data-testid="usage-refused">Only people who can make changes on this crew can see these totals or turn counting on. Nothing from this browser is recorded.</p> : <>
        <UsageChoice accounts={accounts} />
        <div className="wk-usage-bar">
          <Segmented<StudioTraffic> label="Who used it" value={traffic} options={[{ value: 'browser', label: 'People' }, { value: 'automated', label: 'Automated checks' }]}
            onChange={value => { setTraffic(value); setScope(null); setPage(0); }} />
          <Segmented<'1' | '7' | '30'> label="Period" value={days} options={[{ value: '1', label: 'Today' }, { value: '7', label: '7 days' }, { value: '30', label: '30 days' }]}
            onChange={value => { setDays(value); setPage(0); }} />
        </div>
        {fault ? <p role="alert" className="wk-rep-quiet">Couldn’t read the totals. Refresh to try again.</p>
          : !total || !data ? <Skeleton rows={3} variant="line" /> : <>
            <div className="wk-usage-stats" aria-label="Usage summary" data-testid="usage-totals">
              <div><strong>{fmt(total.visits)}</strong>Visits</div>
              <div><strong>{fmt(total.visited)}</strong>Pages opened</div>
              <div><strong>{fmt(total.used)} <small>{total.unmatched ? '· ' : 'of '}{fmt(total.seen)} shown</small></strong>Components used{scope ? ' in ' + usageLabel(scope) : ''}</div>
              <div><strong>{fmt(total.redirects)}</strong>Old links followed</div>
            </div>
            <div className="wk-usage-scope">
              <span>{total.since} – {data.data.today} · days counted in UTC · all projects</span>
              {traffic === 'automated' ? <strong>Automated checks only</strong> : <span>Without automated checks</span>}
            </div>
            <details className="wk-usage-evidence" data-studio-part="UsageEvidence">
              <summary>How to read these numbers{data.data.dropped || total.unmatched ? ' · some counts are missing' : ''}
                <span>Counted on {total.observedDays} of {days} {days === '1' ? 'day' : 'days'}</span>
              </summary>
              <p>A repeat visit counts again. A day is the day crew received the count, and today is not over yet.</p>
              <p>{traffic === 'automated' ? 'These come from browsers steered by a test program. They show what tests reach, not what people need.'
                : 'Browsers that say a test program steers them are left out.'} Only browsers with counting on are included, so a zero does not prove that nobody uses a part.</p>
              <p>A part inside another can count for both. An accepted request can still fail later.</p>
            </details>
            {total.unmatched && <p className="wk-usage-note">Some uses have no matching display in this period. Their rates are hidden.</p>}
            {data.data.dropped > 0 && <p role="status">Some counts are missing: a day in the last 30 reached its storage limit.</p>}
            <section className="wk-rep-sec" aria-label="Usage breakdown" aria-busy={loading}>
              <div className="wk-usage-bar">
                <div className="wk-usage-nav" role="group" aria-label="Break down usage">
                  {([['components', 'Components'], ['views', 'Pages'], ['actions', 'Requests'], ['links', 'Old links']] as const).map(([t, label]) =>
                    <button key={t} type="button" data-studio-part={t === 'views' ? 'UsageViews' : t === 'components' ? 'UsageComponents' : undefined}
                      aria-pressed={topic === t} onClick={() => choose(t)}>{label}</button>)}
                </div>
                <input type="search" placeholder="Filter by name" aria-label="Filter by name" value={keyword} className="wk-field"
                  onChange={e => { setKeyword(e.target.value); setPage(0); }} />
              </div>
              <p className="wk-usage-note">{details[topic]}</p>
              {scope && <div className="wk-usage-controls"><strong>{usageLabel(scope)}</strong>
                <button type="button" className="wk-rep-link" onClick={() => choose(topic)}>Show all pages</button></div>}
              {topic !== 'links' && <div className="wk-usage-controls">
                <Segmented<Filter> label="Show rows" value={filter} options={[{ value: 'active', label: 'Counted' },
                  ...(topic === 'components' ? [{ value: 'unused' as const, label: 'Shown only' }] : []),
                  ...(!scope ? [{ value: 'all' as const, label: 'All' }] : [])]}
                  onChange={value => { setFilter(value); setPage(0); }} />
              </div>}
              {matching.length === 0 ? <p className="wk-rep-quiet" role="status">
                {search ? 'No matching names.' : !total.rows.length ? empty : filter === 'unused' ? 'No components were shown without being used.'
                  : topic === 'links' ? 'No old links were followed in this period.' : 'Nothing was counted for this selection.'}</p>
                : <div className="wk-usage-table">
                  <table aria-label={titles[topic][0] + ' usage'}>
                    <thead><tr>{titles[topic].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
                    <tbody>{matching.slice(start, start + PER_PAGE).map(r => <tr key={r.key}>
                      <th scope="row">{r.name}</th>{r.values.map((v, index) => <td key={titles[topic][index + 1]} data-label={titles[topic][index + 1]}>{v}</td>)}
                    </tr>)}</tbody>
                  </table>
                  <div className="wk-usage-bar">
                    <span role="status">{start + 1}–{Math.min(start + PER_PAGE, matching.length)} of {matching.length}</span>
                    {last > 0 && <div className="wk-usage-controls">
                      <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm" disabled={!current} onClick={() => setPage(current - 1)}>Previous</button>
                      <button type="button" className="wk-btn wk-btn--quiet wk-btn--sm" disabled={current >= last} onClick={() => setPage(current + 1)}>Next</button>
                    </div>}
                  </div>
                </div>}
            </section>
          </>}
      </>}
    </div>
  </div></div></div>;
}
