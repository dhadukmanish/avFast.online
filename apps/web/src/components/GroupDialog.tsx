import { useState } from 'react';
import { useSave } from '@/lib/api';
import { Field, Modal, cx } from './ui';

/** Give the ticked workers a group name (or remove it) — used on Workers, Depart pay and Depart register. */
export function GroupDialog({ ids, groups, onClose, onDone }: { ids: string[]; groups: string[]; onClose: () => void; onDone: () => void }) {
  const [grp, setGrp] = useState('');
  const save = useSave({ invalidate: ['workers', 'worker', 'depart', 'attendance-grid'], onSuccess: onDone });
  const go = (g: string | null) => save.mutate({ method: 'post', url: '/api/workers/bulk', body: { ids, set: { group_name: g } } });
  return (
    <Modal open onClose={onClose} title={`Group for ${ids.length} worker(s)`} footer={<>
      <button className="btn-secondary mr-auto text-red-700" disabled={save.isPending} onClick={() => go(null)}>Remove group</button>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={!grp.trim() || save.isPending} onClick={() => go(grp.trim())}>Save group</button>
    </>}>
      <Field label="Group name">
        <input autoFocus className="input" placeholder="e.g. Shuttering team, Night shift…" value={grp} onChange={(e) => setGrp(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && grp.trim()) go(grp.trim()); }} />
      </Field>
      {groups.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">
        <span className="w-full text-xs text-slate-500">Existing groups — tap to use:</span>
        {groups.map((g) => <button key={g} type="button" onClick={() => setGrp(g)} className={cx('rounded-full px-2.5 py-1 text-xs font-semibold ring-1', grp === g ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50')}>{g}</button>)}
      </div>}
    </Modal>
  );
}

