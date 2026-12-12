import { useEffect, useMemo, useState } from 'react';
import { Check, FileSpreadsheet, Info, X } from 'lucide-react';
import { Button, Modal } from '../ui';
import { parseSpreadsheetPaste } from '../../lib/chatSpreadsheet';

export default function SpreadsheetPasteModal({ open, onClose, onInsert }) {
  const [source, setSource] = useState('');
  const [firstRowIsHeader, setFirstRowIsHeader] = useState(false);
  const [error, setError] = useState('');
  const parsed = useMemo(() => {
    if (!source.trim()) return null;
    try { return { value: parseSpreadsheetPaste(source), error: '' }; }
    catch (issue) { return { value: null, error: issue.message || 'Could not read this table.' }; }
  }, [source]);

  useEffect(() => {
    if (open) { setSource(''); setFirstRowIsHeader(false); setError(''); }
  }, [open]);

  useEffect(() => {
    if (parsed?.value) setFirstRowIsHeader(Boolean(parsed.value.suggestedHeader));
  }, [parsed?.value]);

  const table = parsed?.value || null;
  const tableError = parsed?.error || error;
  const addTable = () => {
    if (!table) { setError(tableError || 'Paste a valid table first.'); return; }
    onInsert({ rows: table.rows, firstRowIsHeader });
    onClose();
  };

  return (
    <Modal open={open} title="Insert a Google Sheets table" onClose={onClose} wide>
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-xl border border-accent/20 bg-accent/5 p-3.5 text-sm">
          <FileSpreadsheet className="mt-0.5 h-5 w-5 shrink-0 text-accent"/>
          <div className="min-w-0">
            <p className="font-bold text-ink">Copy cells, then paste them here</p>
            <p className="mt-1 text-xs leading-5 text-muted">In Google Sheets or Excel, select the cells and press Ctrl+C. Then click below and press Ctrl+V. Columns and rows stay in a clean table layout.</p>
          </div>
        </div>

        <label className="block space-y-2">
          <span className="text-sm font-bold text-ink">Paste spreadsheet data</span>
          <textarea
            autoFocus
            className="input spreadsheet-paste-input min-h-[180px] w-full resize-y rounded-xl px-4 py-3 font-mono text-[13px] leading-6"
            value={source}
            onChange={(event) => { setSource(event.target.value); setError(''); }}
            placeholder={'Dr Maliha\tauthor, speaker\tmalihahashmi@gmail.com\thttps://linkedin.com/in/...\nAllissa\tPerforce\tallissa@perforce.com\thttps://linkedin.com/in/...'}
            spellCheck="false"
          />
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-ink">
            <input type="checkbox" checked={firstRowIsHeader} onChange={(event) => setFirstRowIsHeader(event.target.checked)} className="h-4 w-4 rounded border-line text-accent focus:ring-accent"/>
            First row contains column headings
          </label>
          {table && <span className="rounded-full bg-good/10 px-3 py-1 text-xs font-bold text-good">{table.rowCount} rows · {table.columnCount} columns detected</span>}
        </div>

        {table && (
          <div className="overflow-hidden rounded-xl border border-line">
            <div className="flex items-center justify-between gap-3 border-b border-line bg-sunken/70 px-4 py-2.5">
              <span className="text-xs font-bold text-ink">Preview</span>
              <span className="text-[11px] text-muted">First 6 rows shown</span>
            </div>
            <div className="spreadsheet-preview-scroll max-h-64 overflow-auto">
              <table className="spreadsheet-preview-table">
                {firstRowIsHeader && <thead><tr>{table.rows[0].map((cell, index) => <th key={`h-${index}`}>{cell || <span className="text-muted/50">—</span>}</th>)}</tr></thead>}
                <tbody>
                  {(firstRowIsHeader ? table.rows.slice(1) : table.rows).slice(0, 6).map((row, rowIndex) => (
                    <tr key={`r-${rowIndex}`}>{row.map((cell, cellIndex) => <td key={`c-${cellIndex}`}>{cell || <span className="text-muted/40">—</span>}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tableError && source.trim() && <p className="rounded-lg border border-bad/20 bg-bad/5 px-3 py-2.5 text-xs text-bad" role="alert">{tableError}</p>}
        {!source.trim() && <p className="flex items-start gap-2 text-xs leading-5 text-muted"><Info className="mt-0.5 h-4 w-4 shrink-0"/> Supported: Google Sheets / Excel TSV, CSV and Markdown pipe tables. Links and email addresses in cells become clickable in chat.</p>}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
          <span className="text-[11px] text-muted">Up to 200 rows × 20 columns per table.</span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={onClose}><X className="h-4 w-4"/>Cancel</Button>
            <Button onClick={addTable} disabled={!table}><Check className="h-4 w-4"/>Insert table into message</Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
