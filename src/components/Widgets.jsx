import { ResponsiveContainer } from 'recharts';
import { Card } from './ui';
import { RANGE_PRESETS } from '../lib/finance';
import { DatePicker } from './DatePicker';

export const C = {
  accent: 'rgb(var(--accent))',
  good: 'rgb(var(--good))',
  warn: 'rgb(var(--warn))',
  bad: 'rgb(var(--bad))',
  muted: 'rgb(var(--muted))',
  line: 'rgb(var(--line))',
  ink: 'rgb(var(--ink))',
};
export const PIE = [C.accent, C.good, C.warn, C.bad, C.muted, '#8B5CF6', '#14B8A6'];

export const axisProps = { stroke: C.muted, fontSize: 11, tickLine: false, axisLine: false };
export const tooltipStyle = {
  contentStyle: { background: 'rgb(var(--surface))', border: '1px solid rgb(var(--line))', borderRadius: 8, fontSize: 12, color: 'rgb(var(--ink))' },
  labelStyle: { color: 'rgb(var(--ink))', fontWeight: 700 },
  cursor: { fill: 'rgb(var(--sunken))' },
};

export function ChartCard({ title, children, height = 220, note }) {
  return (
    <Card title={title} className="min-w-0">
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer>
      </div>
      {note && <p className="mt-2 text-xs text-muted">{note}</p>}
    </Card>
  );
}

export function RangeFilter({ preset, setPreset, custom, setCustom }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select className="input w-auto" value={preset} onChange={(e) => setPreset(e.target.value)} aria-label="Date range">
        {RANGE_PRESETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      {preset === 'custom' && (
        <>
          <DatePicker className="w-40" value={custom.from || ''} onChange={(value) => setCustom({ ...custom, from: value })} ariaLabel="From date" placeholder="From date" />
          <span className="text-muted">to</span>
          <DatePicker className="w-40" value={custom.to || ''} onChange={(value) => setCustom({ ...custom, to: value })} ariaLabel="To date" placeholder="To date" />
        </>
      )}
    </div>
  );
}

export function CurrencyTabs({ currencies, value, onChange }) {
  if (currencies.length <= 1) return currencies.length ? <span className="rounded-md bg-sunken px-3 py-2 text-sm font-semibold">{currencies[0]}</span> : null;
  return (
    <div className="inline-flex rounded-md border border-line bg-surface p-0.5" role="tablist" aria-label="Currency">
      {currencies.map((c) => (
        <button key={c} role="tab" aria-selected={c === value} onClick={() => onChange(c)}
          className={`rounded px-3 py-1.5 text-sm font-semibold ${c === value ? 'bg-accent text-white dark:text-bg' : 'text-muted hover:text-ink'}`}>{c}</button>
      ))}
    </div>
  );
}
