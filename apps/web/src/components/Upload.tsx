import { createPortal } from 'react-dom';
import { useRef, useState } from 'react';
import { Camera, FileText, Upload as UploadIcon, X } from 'lucide-react';
import { fileToDataUrl } from '@/lib/files';
import { fileUrl } from '@/lib/hooks';
import { toast } from '@/lib/store';
import { cx } from './ui';
import { CameraCapture } from './CameraCapture';

/** Photo / document picker: camera on phones, gallery or PDF. Value is a saved file key or a new data URL. */
export function ImagePick({ label, value, onChange, className, pdf, round, compact, mini }: { label: string; value: string | null | undefined; onChange: (v: string | null) => void; className?: string; pdf?: boolean; round?: boolean; compact?: boolean; mini?: string }) {
  const cam = useRef<HTMLInputElement>(null);
  const gal = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [cam_, setCam] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const pick = async (f?: File) => {
    if (!f) return;
    setBusy(true);
    try {
      onChange(await fileToDataUrl(f));
    } catch {
      toast.error('Could not read this file');
    } finally {
      setBusy(false);
    }
  };
  const src = value ? (value.startsWith('data:') ? value : fileUrl(value)) : '';
  const isPdf = value ? value.startsWith('data:application/pdf') || value.endsWith('.pdf') : false;
  const inputs = (
    <>
      <CameraCapture open={cam_} onClose={() => setCam(false)} onPhoto={(v) => onChange(v)} onError={() => gal.current?.click()} title={label} />
      <input ref={cam} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={gal} type="file" accept={pdf ? 'image/*,application/pdf' : 'image/*'} className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
    </>
  );
  // Smallest: one labelled chip; tap → camera or gallery; once picked shows the thumbnail (✕ to remove).
  if (mini) return (
    <span className={cx('relative inline-flex shrink-0', className)}>
      {src ? (
        <span className="relative">
          <a href={src} target="_blank" rel="noreferrer" title={label}>{isPdf ? <span className="flex h-8 w-8 items-center justify-center rounded border border-emerald-300 bg-emerald-50"><FileText className="h-4 w-4" /></span> : <img src={src} alt="" className="h-8 w-8 rounded border-2 border-emerald-400 object-cover" />}</a>
          <button type="button" className="absolute -right-1.5 -top-1.5 rounded-full bg-white p-0.5 shadow" onClick={() => onChange(null)} aria-label={`Remove ${label}`}><X className="h-3 w-3" /></button>
        </span>
      ) : (
        <button type="button" title={`${label}: camera or gallery`} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu(menu ? null : { x: Math.max(8, r.right - 130), y: r.bottom + 4 }); }} className="flex h-8 min-w-[2rem] items-center justify-center gap-0.5 rounded border border-dashed border-slate-300 px-1 text-[10px] font-semibold text-slate-500 hover:border-brand-400 hover:text-brand-700">
          {busy ? '…' : <><Camera className="h-3 w-3" />{mini}</>}
        </button>
      )}
      {menu && createPortal(
        <>
          <div className="fixed inset-0 z-[60]" onClick={() => setMenu(null)} />
          <div style={{ left: menu.x, top: Math.min(menu.y, window.innerHeight - 90) }} className="fixed z-[61] flex w-[130px] flex-col overflow-hidden rounded-lg border border-line bg-white text-xs shadow-lg">
            <button type="button" className="flex items-center gap-1.5 whitespace-nowrap px-3 py-2 hover:bg-slate-50" onClick={() => { setMenu(null); setCam(true); }}><Camera className="h-3.5 w-3.5" /> Camera</button>
            <button type="button" className="flex items-center gap-1.5 whitespace-nowrap border-t border-slate-100 px-3 py-2 hover:bg-slate-50" onClick={() => { setMenu(null); gal.current?.click(); }}><UploadIcon className="h-3.5 w-3.5" /> Gallery</button>
          </div>
        </>, document.body)}
      {inputs}
    </span>
  );
  // One small row: thumbnail + camera + file (for dense forms).
  if (compact) return (
    <div className={cx('flex shrink-0 items-center gap-1', className)}>
      {src && (
        <span className="relative">
          {isPdf ? <a href={src} target="_blank" rel="noreferrer" className="flex h-8 w-8 items-center justify-center rounded border border-line"><FileText className="h-4 w-4" /></a>
            : <a href={src} target="_blank" rel="noreferrer"><img src={src} alt="" className="h-8 w-8 rounded border border-line object-cover" /></a>}
          <button type="button" className="absolute -right-1.5 -top-1.5 rounded-full bg-white p-0.5 shadow" onClick={() => onChange(null)} aria-label="Remove"><X className="h-3 w-3" /></button>
        </span>
      )}
      <button type="button" className="btn-secondary btn-sm !px-2" title={`${label}: camera`} onClick={() => setCam(true)}>{busy ? '…' : <Camera className="h-4 w-4" />}</button>
      <button type="button" className="btn-secondary btn-sm !px-2" title={`${label}: file`} onClick={() => gal.current?.click()}><UploadIcon className="h-4 w-4" /></button>
      {inputs}
    </div>
  );
  return (
    <div className={cx('block', className)}>
      <span className="label">{label}</span>
      <div className={cx('relative flex items-center justify-center overflow-hidden border border-dashed border-slate-300 bg-slate-50', round ? 'h-28 w-28 rounded-full' : 'h-32 w-full rounded-lg')}>
        {src && !isPdf && <img src={src} alt="" className="h-full w-full object-cover" />}
        {src && isPdf && <a href={value!.startsWith('data:') ? undefined : src} target="_blank" rel="noreferrer" className="flex flex-col items-center text-xs text-slate-600"><FileText className="h-8 w-8" />PDF</a>}
        {!src && <span className="text-xs text-slate-400">{busy ? 'Reading…' : 'No file'}</span>}
        {src && <button type="button" className="absolute right-1 top-1 rounded-full bg-white/90 p-1 shadow" onClick={() => onChange(null)} aria-label="Remove"><X className="h-3.5 w-3.5" /></button>}
      </div>
      <div className="mt-1.5 flex gap-1.5">
        <button type="button" className="btn-secondary btn-sm flex-1" onClick={() => setCam(true)}><Camera className="h-3.5 w-3.5" /> Camera</button>
        <button type="button" className="btn-secondary btn-sm flex-1" onClick={() => gal.current?.click()}><UploadIcon className="h-3.5 w-3.5" /> File</button>
      </div>
      {inputs}
    </div>
  );
}
