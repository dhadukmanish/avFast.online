import { useState } from 'react';
import { useSave } from '@/lib/api';
import { Modal, Spinner, cx } from './ui';

/** Delete one or many workers: (1) only from the attendance machines, or (2) from the app and the machines. */
export function DeleteWorkers({ ids, label, onClose, onDone }: { ids: string[]; label: string; onClose: () => void; onDone?: () => void }) {
  const [mode, setMode] = useState<'device' | 'both' | ''>('');
  const save = useSave({ invalidate: ['workers', 'worker', 'unlinked', 'agencies', 'devices'], onSuccess: () => { onClose(); onDone?.(); } });
  const opt = (v: 'device' | 'both', title: string, text: string) => (
    <label className={cx('flex cursor-pointer gap-3 rounded-lg border p-3', mode === v ? 'border-brand-400 bg-brand-50' : 'border-line hover:bg-slate-50')}>
      <input type="radio" name="delmode" className="mt-1" checked={mode === v} onChange={() => setMode(v)} />
      <span><span className="block text-sm font-semibold">{title}</span><span className="block text-xs text-slate-600">{text}</span></span>
    </label>
  );
  return (
    <Modal open onClose={onClose} title={`Delete ${label}`} footer={<>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-danger" disabled={!mode || save.isPending} onClick={() => save.mutate(ids.length === 1 ? { method: 'del', url: `/api/workers/${ids[0]}?mode=${mode}` } : { method: 'post', url: '/api/workers/bulk-delete', body: { ids, mode } })}>{save.isPending && <Spinner />} Delete</button>
    </>}>
      <div className="space-y-2">
        {opt('device', '1) Only from the attendance machines', 'Worker and all attendance stay in the app. On both machines the ID, face and finger are deleted - they can no longer punch.')}
        {opt('both', '2) From the app and the machines', 'Removed from both machines and from the app. Anyone with attendance or payments is kept as "Left" (hidden, hisab safe); the rest are deleted.')}
      </div>
      <p className="mt-3 text-xs text-slate-500">Face / finger deleted from the machine cannot be brought back - the person must be enrolled again if they return.</p>
    </Modal>
  );
}
