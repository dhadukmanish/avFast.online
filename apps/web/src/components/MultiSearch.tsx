import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Search, X } from 'lucide-react';
import { cx } from './ui';

/** Terms of a comma list ("44, sunil, 53 anita" → ['44', 'sunil', '53 anita']). */
export const searchTerms = (q: string) => q.toLowerCase().split(/[,;\n]+/).map((t) => t.trim()).filter(Boolean);

const norm = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^a-z0-9\u0A80-\u0AFF\u0900-\u097F]+/g, '');
/** Does one term match a worker? A number = exact ID / code; text = part of the name (spaces ignored); "44 sunil" = ID 44 or name sunil. */
export function termMatches(t: string, fields: { name?: unknown; ids?: unknown[] }) {
  const n = norm(t);
  if (!n) return false;
  const ids = (fields.ids ?? []).map(norm);
  if (ids.includes(n)) return true;
  const lead = t.match(/^\s*(\d+)\s+(.+)$/); // "44 sunil"
  if (lead && ids.includes(lead[1])) return true;
  const name = norm(fields.name);
  if (/^\d+$/.test(n)) return false; // a bare number only matches an ID
  return n.length > 1 && (name.includes(n) || (!!lead && name.includes(norm(lead[2]))));
}

type SR = { lang: string; continuous: boolean; interimResults: boolean; start: () => void; stop: () => void; onresult: ((e: any) => void) | null; onend: (() => void) | null; onerror: ((e: any) => void) | null };
const SpeechRec = (typeof window !== 'undefined' && ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)) as (new () => SR) | undefined;

/**
 * Search box for many names / IDs, comma separated, with a 🎤 button: each thing you say is added with a comma
 * (say "comma" or pause between names).
 */
export function MultiSearch({ value, onChange, placeholder = 'Name / ID (comma for many)', className }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  const [on, setOn] = useState(false);
  const [lang, setLang] = useState<'en-IN' | 'gu-IN'>(() => { try { return (localStorage.getItem('micLang') as 'gu-IN') || 'en-IN'; } catch { return 'en-IN'; } });
  const rec = useRef<SR | null>(null);
  const cur = useRef(value);
  cur.current = value;
  useEffect(() => () => rec.current?.stop(), []);
  const add = (said: string) => {
    const parts = said.replace(/\b(comma|koma|kama|next|and)\b/gi, ',').replace(/,/g, ',').split(',').map((s) => s.trim().replace(/[.?!]+$/, '')).filter(Boolean);
    if (!parts.length) return;
    const base = cur.current.trim().replace(/,\s*$/, '');
    onChange(`${base ? `${base}, ` : ''}${parts.join(', ')}, `);
  };
  const start = () => {
    if (!SpeechRec) return;
    const r = new SpeechRec();
    r.lang = lang; r.continuous = true; r.interimResults = false;
    r.onresult = (e: any) => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) add(e.results[i][0].transcript); };
    r.onend = () => { setOn(false); rec.current = null; };
    r.onerror = (e: any) => { setOn(false); if (e?.error === 'not-allowed') alert('Allow the microphone for this site in the browser to search by voice.'); };
    rec.current = r;
    try { r.start(); setOn(true); } catch { setOn(false); }
  };
  const stop = () => rec.current?.stop();
  return (
    <div className={cx('relative flex items-center', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input className={cx('input pl-9', SpeechRec ? 'pr-[5.5rem]' : 'pr-8', on && '!border-red-400 ring-2 ring-red-200')} value={value} onChange={(e) => onChange(e.target.value)} placeholder={on ? 'Listening… say names / IDs' : placeholder} />
      <span className="absolute right-1 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
        {value && <button type="button" className="rounded p-1 text-slate-400 hover:text-slate-700" onClick={() => onChange('')} aria-label="Clear"><X className="h-4 w-4" /></button>}
        {SpeechRec && <>
          <button type="button" title="Voice language" className="rounded px-1 text-[10px] font-bold text-slate-500 hover:bg-slate-100" onClick={() => { const l = lang === 'en-IN' ? 'gu-IN' : 'en-IN'; setLang(l); try { localStorage.setItem('micLang', l); } catch { /* ignore */ } }}>{lang === 'en-IN' ? 'EN' : 'ગુ'}</button>
          <button type="button" title={on ? 'Stop' : 'Speak names / IDs — each one is added with a comma'} onClick={on ? stop : start}
            className={cx('rounded-md p-1.5', on ? 'animate-pulse bg-red-600 text-white' : 'text-brand-700 hover:bg-brand-50')}>{on ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}</button>
        </>}
      </span>
    </div>
  );
}
