import { useEffect, useMemo, useState } from 'react';
import { Download, FileArchive, FileSpreadsheet, FileText, FileImage, Loader2 } from 'lucide-react';
import { getAttachmentBlob } from '../../lib/chat';

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}
function attachmentIcon(name = '') {
  const extension = name.split('.').pop()?.toLowerCase();
  if (['xls', 'xlsx', 'csv'].includes(extension)) return FileSpreadsheet;
  if (['zip', 'rar', '7z', 'gz', 'tar'].includes(extension)) return FileArchive;
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'psd', 'ai'].includes(extension)) return FileImage;
  return FileText;
}

export default function AttachmentPreview({ attachment, onImageClick }) {
  const isImage = String(attachment.mime_type || '').startsWith('image/');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const Icon = useMemo(() => attachmentIcon(attachment.file_name || ''), [attachment.file_name]);

  useEffect(() => {
    let cancelled = false;
    let objectUrl = '';
    if (isImage) {
      getAttachmentBlob(attachment).then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      }).catch((e) => { if (!cancelled) setError(e.message); });
    }
    return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [attachment.id, attachment.object_path, isImage]);

  const download = async () => {
    setBusy(true); setError('');
    try {
      const blob = await getAttachmentBlob(attachment);
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl; anchor.download = attachment.file_name || 'attachment';
      document.body.appendChild(anchor); anchor.click(); anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  if (isImage) return (
    <div className="mt-1.5 max-w-[min(100%,420px)]">
      {url
        ? <button type="button" className="block overflow-hidden rounded-lg border border-line bg-sunken" onClick={() => onImageClick?.(url, attachment.file_name)} aria-label={`Open image ${attachment.file_name}`}><img src={url} alt={attachment.file_name || 'Chat image'} className="max-h-[320px] w-auto max-w-full object-contain" loading="lazy"/></button>
        : <div className="flex h-24 items-center gap-2 rounded-lg bg-sunken px-4 text-sm text-muted"><FileImage className="h-5 w-5 shrink-0"/>{error || 'Loading image preview…'}</div>}
      <p className="mt-1 truncate text-[11px] text-muted">{attachment.file_name} · {formatBytes(attachment.size_bytes)}</p>
      {error && <p className="text-xs text-bad">{error}</p>}
    </div>
  );

  return (
    <div className="mt-1.5 flex max-w-[min(100%,420px)] items-center gap-2.5 rounded-lg border border-line bg-sunken/70 p-2.5">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-surface text-accent"><Icon className="h-[18px] w-[18px]"/></span>
      <span className="min-w-0 flex-1"><span className="block break-all text-[13px] font-bold leading-4">{attachment.file_name}</span><span className="mt-0.5 block text-[11px] text-muted">{formatBytes(attachment.size_bytes)} · {new Date(attachment.created_at).toLocaleDateString()}</span></span>
      <button type="button" className="btn btn-ghost btn-sm shrink-0" onClick={download} disabled={busy} aria-label={`Download ${attachment.file_name}`} title="Download original file">{busy ? <Loader2 className="h-4 w-4 animate-spin"/> : <Download className="h-4 w-4"/>}<span className="hidden sm:inline">Download</span></button>
      {error && <span className="basis-full text-xs text-bad">{error}</span>}
    </div>
  );
}
