import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';
import { cx } from './ui';

type SR = { lang: string; continuous: boolean; interimResults: boolean; start: () => void; stop: () => void; onresult: ((e: any) => void) | null; onend: (() => void) | null; onerror: ((e: any) => void) | null };
const SpeechRec = (typeof window !== 'undefined' && ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)) as (new () => SR) | undefined;
export const hasVoice = !!SpeechRec;

// Spoken number words (English / Gujarati) → digits, for mobile numbers.
const WORDS: Record<string, string> = {
  zero: '0', oh: '0', one: '1', two: '2', to: '2', three: '3', four: '4', for: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9',
  'શૂન્ય': '0', 'એક': '1', 'બે': '2', 'ત્રણ': '3', 'ચાર': '4', 'પાંચ': '5', 'છ': '6', 'સાત': '7', 'આઠ': '8', 'નવ': '9',
};
const GU_DIGITS = '૦૧૨૩૪૫૬૭૮૯';
function toDigits(s: string) {
  let t = s.replace(/[૦-૯]/g, (d) => String(GU_DIGITS.indexOf(d)));
  t = t.replace(/\b(double|triple)\s+(\d)/gi, (_, k: string, d: string) => d.repeat(k.toLowerCase() === 'double' ? 2 : 3));
  t = t.split(/\s+/).map((w) => WORDS[w.toLowerCase()] ?? w).join(' ');
  return t.replace(/[^0-9+]/g, '');
}

/** Voice language for all mic boxes, remembered in this browser. */
export function useVoiceLang(): ['en-IN' | 'gu-IN', (l: 'en-IN' | 'gu-IN') => void] {
  const [lang, setLang] = useState<'en-IN' | 'gu-IN'>(() => { try { return (localStorage.getItem('micLang') as 'gu-IN') || 'en-IN'; } catch { return 'en-IN'; } });
  return [lang, (l) => { setLang(l); try { localStorage.setItem('micLang', l); } catch { /* ignore */ } }];
}

/**
 * Text box with a 🎤 button: speak and the words are written in (added after what is there).
 * tel = a phone number: only digits are kept ("nine eight two…" / "૯૮૨…" → 9 8 2…).
 */
export function VoiceInput({ value, onChange, placeholder, tel, disabled, lang = 'en-IN', className }: { value: string; onChange: (v: string) => void; placeholder?: string; tel?: boolean; disabled?: boolean; lang?: string; className?: string }) {
  const [on, setOn] = useState(false);
  const rec = useRef<SR | null>(null);
  const cur = useRef(value);
  cur.current = value;
  useEffect(() => () => rec.current?.stop(), []);
  const add = (said: string) => {
    const t = said.trim().replace(/[.?!]+$/, '');
    if (!t) return;
    if (tel) onChange((cur.current.replace(/\s/g, '') + toDigits(t)).slice(0, 15));
    else onChange(cur.current.trim() ? `${cur.current.trim()} ${t}` : t);
  };
  const start = () => {
    if (!SpeechRec) return;
    const r = new SpeechRec();
    r.lang = lang; r.continuous = true; r.interimResults = false;
    r.onresult = (e: any) => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) add(e.results[i][0].transcript); };
    r.onend = () => { setOn(false); rec.current = null; };
    r.onerror = (e: any) => { setOn(false); if (e?.error === 'not-allowed') alert('Allow the microphone for this site in the browser to type by voice.'); };
    rec.current = r;
    try { r.start(); setOn(true); } catch { setOn(false); }
  };
  return (
    <div className={cx('relative', className)}>
      <input className={cx('input', SpeechRec && !disabled && 'pr-10', on && '!border-red-400 ring-2 ring-red-200')} placeholder={on ? 'Listening… speak now' : placeholder} inputMode={tel ? 'tel' : undefined}
        value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
      {SpeechRec && !disabled && (
        <button type="button" title={on ? 'Stop' : 'Speak to type'} onClick={on ? () => rec.current?.stop() : start}
          className={cx('absolute right-1 top-1/2 -translate-y-1/2 rounded-md p-1.5', on ? 'animate-pulse bg-red-600 text-white' : 'text-brand-700 hover:bg-brand-50')}>
          {on ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>
      )}
    </div>
  );
}
