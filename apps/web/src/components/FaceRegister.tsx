import { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw } from 'lucide-react';
import { api, errText } from '@/lib/api';
import { detectFace, loadFaceApi, openCamera, snapshot, stopCamera } from '@/lib/face';
import { toast } from '@/lib/store';
import { Modal, Spinner } from './ui';

/** Register a worker's face: 3 good captures averaged into one descriptor. */
export function FaceRegister({ workerId, open, onClose, onDone }: { workerId: string; open: boolean; onClose: () => void; onDone: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [facing, setFacing] = useState<'user' | 'environment'>('environment');
  const [status, setStatus] = useState('Loading face engine…');
  const [samples, setSamples] = useState<Float32Array[]>([]);
  const [photo, setPhoto] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let off = false;
    setSamples([]);
    (async () => {
      try {
        await loadFaceApi();
        if (off || !video.current) return;
        stopCamera(stream.current);
        stream.current = await openCamera(video.current, facing);
        setStatus('Keep the face in the frame and tap Capture (3 times, small head turns).');
      } catch (e) {
        setStatus(errText(e));
      }
    })();
    return () => {
      off = true;
      stopCamera(stream.current);
      stream.current = null;
    };
  }, [open, facing]);

  const capture = async () => {
    if (!video.current) return;
    setBusy(true);
    try {
      const hit = await detectFace(video.current);
      if (!hit) return toast.error('No clear face found. Move closer, face the light.');
      if (!samples.length) setPhoto(snapshot(video.current, 640));
      setSamples((s) => [...s, hit.descriptor]);
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    const avg = Array.from({ length: 128 }, (_, i) => samples.reduce((s, d) => s + d[i], 0) / samples.length);
    setBusy(true);
    try {
      await api.put(`/api/workers/${workerId}/face`, { descriptor: avg, photo });
      toast.success('Face registered');
      onDone();
      onClose();
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Register face" footer={<>
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={samples.length < 3 || busy} onClick={save}>{busy && <Spinner />} Save ({samples.length}/3)</button>
    </>}>
      <div className="relative overflow-hidden rounded-lg bg-black">
        <video ref={video} className="aspect-[4/3] w-full object-cover" muted playsInline />
        <button className="absolute right-2 top-2 rounded-full bg-white/80 p-2" onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))} aria-label="Switch camera"><RefreshCw className="h-4 w-4" /></button>
      </div>
      <p className="mt-2 text-sm text-slate-600">{status}</p>
      <button className="btn-primary mt-2 w-full" onClick={capture} disabled={busy || samples.length >= 3}>{busy ? <Spinner /> : <Camera className="h-4 w-4" />} Capture {samples.length + 1 > 3 ? '' : samples.length + 1}</button>
    </Modal>
  );
}
