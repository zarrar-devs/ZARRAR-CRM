import { createPortal } from 'react-dom';
import { Component, cloneElement, createContext, isValidElement, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { CheckCircle2, AlertTriangle, X, Loader2, Inbox } from 'lucide-react';
import { titleCase } from '../lib/format';

/* ---------- Toasts ---------- */
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((message, kind = 'ok') => {
    const id = Math.random().toString(36).slice(2);
    setItems((i) => [...i.slice(-3), { id, message, kind }]);
    setTimeout(() => setItems((i) => i.filter((x) => x.id !== id)), kind === 'ok' ? 4500 : 8000);
  }, []);
  const dismiss = (id) => setItems((i) => i.filter((x) => x.id !== id));
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed bottom-4 right-4 z-[80] flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`card page-enter flex items-start gap-2 border-l-4 p-3 text-sm ${t.kind === 'ok' ? 'border-l-good' : 'border-l-bad'}`}>
            {t.kind === 'ok' ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-good" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-bad" />}
            <span className="min-w-0 flex-1 break-words">{t.message}</span>
            <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss" className="-mr-1 -mt-1 rounded p-1 text-muted hover:bg-sunken hover:text-ink"><X className="h-3.5 w-3.5" /></button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ---------- Basic building blocks ---------- */
export const Spinner = ({ label = 'Loading' }) => (
  <div role="status" aria-busy="true" className="space-y-4">
    <span className="sr-only">{label}…</span>
    <div className="space-y-2"><div className="skeleton h-7 w-56" /><div className="skeleton h-4 w-80 max-w-full" /></div>
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="card space-y-3 p-4"><div className="skeleton h-3 w-20" /><div className="skeleton h-7 w-28" /></div>)}</div>
    <div className="card space-y-3 p-5">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-4 w-full" style={{ opacity: 1 - i * 0.18 }} />)}</div>
  </div>
);

/** Catches a crash inside one page so the sidebar and the rest of the CRM keep working. */
export class PageErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error) { console.error('Page crashed:', error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="card mx-auto mt-10 max-w-lg p-8 text-center" role="alert">
        <AlertTriangle className="mx-auto h-8 w-8 text-bad" />
        <h2 className="mt-3 text-lg font-bold">This page hit a problem</h2>
        <p className="mt-1 text-sm text-muted">Nothing was lost. Try again, or open another section from the menu.</p>
        <div className="mt-5 flex justify-center gap-2">
          <button type="button" className="btn btn-primary" onClick={() => this.setState({ error: null })}>Try again</button>
          <button type="button" className="btn btn-ghost" onClick={() => window.location.assign('/')}>Go to dashboard</button>
        </div>
      </div>
    );
  }
}

export const Empty = ({ title = 'Nothing here yet', hint, action }) => (
  <div className="flex flex-col items-center gap-1.5 p-8 text-center">
    <span className="grid h-10 w-10 place-items-center rounded-full bg-sunken"><Inbox className="h-5 w-5 text-muted" /></span>
    <p className="font-semibold">{title}</p>
    {hint && <p className="max-w-sm text-sm text-muted">{hint}</p>}
    {action}
  </div>
);

export const ErrorBox = ({ error }) => (
  <div className="m-3 flex items-start gap-2 rounded-md border border-bad/40 bg-bad/10 p-3 text-sm text-bad">
    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> <span>{error?.message || String(error)}</span>
  </div>
);

export function Button({ variant = 'primary', loading, children, className = '', ...rest }) {
  return (
    <button className={`btn btn-${variant} ${className}`} disabled={loading || rest.disabled} {...rest}>
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Card({ title, actions, children, className = '', pad = true }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
          <h2 className="text-sm font-bold">{title}</h2>
          <div className="flex items-center gap-2">{actions}</div>
        </header>
      )}
      <div className={pad ? 'p-4' : ''}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
      <div className="min-w-0">
        <h1 className="text-2xl font-extrabold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{actions}</div>
    </div>
  );
}

const TONES = {
  good: 'bg-good/15 text-good',
  warn: 'bg-warn/15 text-warn',
  bad: 'bg-bad/15 text-bad',
  accent: 'bg-accent/15 text-accent',
  muted: 'bg-sunken text-muted',
};
export const Badge = ({ tone = 'muted', children }) => (
  <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-px text-[11px] font-semibold ${TONES[tone]}`}>{children}</span>
);

const STATUS_TONE = {
  paid: 'good', prepaid: 'accent', partial: 'warn', pending: 'muted', overdue: 'bad', cancelled: 'muted',
  active: 'good', completed: 'accent', inactive: 'muted', lead: 'warn', on_hold: 'warn', pending_start: 'muted',
  received: 'good', failed: 'bad',
  voided: 'bad',
  not_started: 'muted', planning: 'muted', in_progress: 'accent', under_review: 'warn', waiting_for_client: 'warn',
  todo: 'muted', review: 'warn', done: 'good',
  low: 'muted', medium: 'accent', high: 'warn', urgent: 'bad',
};
const STATUS_LABEL = { partial: 'Partially paid', prepaid: 'Paid ahead' };
export const StatusBadge = ({ value }) => (value ? <Badge tone={STATUS_TONE[value] || 'muted'}>{STATUS_LABEL[value] || titleCase(value)}</Badge> : null);

export function Field({ label, hint, error, children, className = '' }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-xs font-semibold text-ink/80">{label}</span>
      {error && isValidElement(children) ? cloneElement(children, { 'aria-invalid': true, className: `${children.props.className || ''} !border-bad focus:!ring-bad/20`.trim() }) : children}
      {hint && !error && <span className="mt-1 block text-xs text-muted">{hint}</span>}
      {error && <span className="mt-1 block text-xs font-medium text-bad" role="alert">{error}</span>}
    </label>
  );
}

export const Input = ({ className = '', ...props }) => <input className={`input ${className}`.trim()} {...props} />;
export const Textarea = ({ className = '', ...props }) => <textarea className={`input min-h-[72px] ${className}`.trim()} {...props} />;
export function Select({ options, placeholder, value, className = '', ...rest }) {
  return (
    <select className={`input ${className}`.trim()} value={value ?? ''} {...rest}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => {
        const [v, l] = Array.isArray(o) ? o : [o, titleCase(String(o))];
        return <option key={v} value={v}>{l}</option>;
      })}
    </select>
  );
}

/* ---------- Modal ---------- */
export function Modal({ open, title, onClose, children, wide = false }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose();
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden'; // the page behind a dialog should not scroll
    document.addEventListener('keydown', onKey);
    ref.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      if (previous && typeof previous.focus === 'function') previous.focus();
    };
  }, [open, onClose]);
  if (!open) return null;
  // Rendered in a portal: a `position: fixed` overlay inside an animated/transformed page wrapper is clipped to that wrapper's box.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/50 p-3 pt-6 backdrop-blur-[2px] sm:p-4 sm:pt-[8vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={`card page-enter w-full ${wide ? 'max-w-3xl' : 'max-w-xl'} outline-none`}>
        <header className="flex items-center justify-between border-b border-line px-4 py-2.5">
          <h2 className="text-base font-bold">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="rounded-md p-1.5 text-muted hover:bg-sunken hover:text-ink"><X className="h-4 w-4" /></button>
        </header>
        <div className="p-4">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/** Generic form modal: state handling + save/cancel. `children` receives (values, set). */
export function FormModal({ open, title, initial, onClose, onSave, saveLabel = 'Save', wide, validate, children }) {
  const [values, setValues] = useState(initial || {});
  const [errors, setErrors] = useState({});
  const formRef = useRef(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (open) { setValues(initial || {}); setError(''); setErrors({}); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k, v) => { setValues((s) => ({ ...s, [k]: v })); setErrors((current) => (current[k] ? { ...current, [k]: undefined } : current)); };
  const submit = async (e) => {
    e.preventDefault();
    if (validate) {
      const found = Object.fromEntries(Object.entries(validate(values) || {}).filter(([, message]) => message));
      setErrors(found);
      if (Object.keys(found).length) {
        setError(`Please fix ${Object.keys(found).length} field${Object.keys(found).length === 1 ? '' : 's'} highlighted below.`);
        requestAnimationFrame(() => formRef.current?.querySelector('[aria-invalid="true"]')?.focus());
        return;
      }
    }
    setSaving(true);
    setError('');
    try {
      await onSave(values);
      onClose();
    } catch (err) {
      setError(err.message || 'Something went wrong');
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open={open} title={title} onClose={onClose} wide={wide}>
      <form ref={formRef} onSubmit={submit} noValidate={Boolean(validate)} className="space-y-3">
        {children(values, set, errors)}
        {error && <div className="rounded-md border border-bad/40 bg-bad/10 px-3 py-2 text-[13px] text-bad" role="alert">{error}</div>}
        <div className="flex justify-end gap-2 border-t border-line pt-3">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={saving}>{saveLabel}</Button>
        </div>
      </form>
    </Modal>
  );
}

export function ConfirmButton({ children, message = 'Are you sure?', onConfirm, variant = 'ghost', className = '' }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant={variant}
      className={className}
      loading={busy}
      onClick={async () => {
        if (!window.confirm(message)) return;
        setBusy(true);
        try { await onConfirm(); } finally { setBusy(false); }
      }}
    >
      {children}
    </Button>
  );
}

/* ---------- Table + data loading ---------- */
export function Table({ columns, rows, onRowClick, empty }) {
  if (!rows.length) return empty || <Empty />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse">
        <thead className="sticky top-0 z-[1] border-b border-line bg-sunken">
          <tr>{columns.map((c) => <th key={c.key} className={`th ${c.right ? 'text-right' : ''}`}>{c.label}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={r.id || r.$id} onClick={onRowClick ? () => onRowClick(r) : undefined} className={onRowClick ? 'cursor-pointer transition-colors hover:bg-sunken/70' : 'hover:bg-sunken/40'}>
              {columns.map((c) => <td key={c.key} className={`td ${c.right ? 'text-right tabular-nums' : ''}`}>{c.render ? c.render(r) : r[c.key] ?? '-'}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Run an async loader; returns {data, loading, error, reload}. */
export function useLoad(loader, deps = []) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const run = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      setState({ data: await loader(), loading: false, error: null });
    } catch (e) {
      setState({ data: null, loading: false, error: e });
    }
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { run(); }, [run]);
  return { ...state, reload: run };
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="flex gap-1 overflow-x-auto border-b border-line" role="tablist">
      {tabs.map(([id, label]) => (
        <button key={id} role="tab" aria-selected={value === id} onClick={() => onChange(id)}
          className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-semibold transition-colors ${value === id ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-ink'}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function Stat({ label, value, sub, tone }) {
  const color = tone === 'bad' ? 'text-bad' : tone === 'good' ? 'text-good' : '';
  return (
    <div className="card px-3.5 py-3">
      <p className="text-xs font-semibold text-muted">{label}</p>
      <p className={`mt-0.5 text-xl font-extrabold tabular-nums tracking-tight ${color}`}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}
    </div>
  );
}
