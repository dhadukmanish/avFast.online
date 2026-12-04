import { useRef, useState } from 'react';
import { Camera, FileText, Upload as UploadIcon, X } from 'lucide-react';
import { fileToDataUrl } from '@/lib/files';
import { fileUrl } from '@/lib/hooks';
import { toast } from '@/lib/store';
import { cx } from './ui';
import { CameraCapture } from './CameraCapture';

/** Photo / document picker: camera on phones, gallery or PDF. Value is a saved file key or a new data URL. */
export function ImagePick({ label, value, onChange, className, pdf, round }: { label: string; value: string | null | undefined; onChange: (v: string | null) => void; className?: string; pdf?: boolean; round?: boolean }) {
  const cam = useRef<HTMLInputElement>(null);
  const gal = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [cam_, setCam] = useState(false);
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
      <CameraCapture open={cam_} onClose={() => setCam(false)} onPhoto={(v) => onChange(v)} onError={() => gal.current?.click()} title={label} />
      <input ref={cam} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={gal} type="file" accept={pdf ? 'image/*,application/pdf' : 'image/*'} className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
}
