import { useState } from 'react';
import { PRESETS, presetRange, type Preset } from '@/lib/hooks';
import { DateRangeInput } from './DateInput';

export function useRange(initial: Preset = 'month') {
  const [preset, setPreset] = useState<Preset>(initial);
  const [range, setRange] = useState(presetRange(initial));
  return { preset, range, setPreset: (p: Preset) => { setPreset(p); if (p !== 'custom') setRange(presetRange(p)); }, setRange };
}

export function RangePicker({ r, presets }: { r: ReturnType<typeof useRange>; presets?: Preset[] }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select className="input !w-auto" value={r.preset} onChange={(e) => r.setPreset(e.target.value as Preset)}>
        {PRESETS.filter((p) => !presets || presets.includes(p.value)).map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
      </select>
      <div className="min-w-[300px]"><DateRangeInput compact from={r.range.from} to={r.range.to} onChange={(from, to) => { r.setRange({ from, to }); }} /></div>
    </div>
  );
}
