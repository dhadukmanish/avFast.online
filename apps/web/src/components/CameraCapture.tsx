import { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, RotateCcw } from 'lucide-react';
import { openCamera, snapshot, stopCamera } from '@/lib/face';
import { Modal, Spinner } from './ui';

/**
 * In-app camera (getUserMedia). Many Android browsers ignore <input capture> and open the gallery,
 * so photos of workers, Aadhaar and stamped forms are taken here. onError → caller falls back to the file picker.
 */
export function CameraCapture({ open, onClose, onPhoto, onError, title = 'Take photo', facing: initial = 'environment' }: {
  open: boolean; onClose: () => void; onPhoto: (dataUrl: string) => void; onError?: () => void; title?: string; facing?: 'user' | 'environment';
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [facing, setFacing] = useState(initial);
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState('');
  const [shot, setShot] = useState('');

  useEffect(() => {
    if (!open || shot) return;
    let off = false;
    setReady(false);
    setErr('');
    (async () => {
      try {
        stopCamera(stream.current);
        if (!video.current) return;
        stream.current = await openCamera(video.current, facing, true);
        if (!off) setReady(true);
      } catch (e) {
        if (off) return;
        const denied = (e as Error).name === 'NotAllowedError';
        setErr(denied ? 'Camera permission is blocked. Allow camera for avfast.online in browser settings (lock icon → Permissions → Camera).' : 'Camera could not start on this phone.');
      }
    })();
    return () => {
      off = true;
      stopCamera(stream.current);
      stream.current = null;
    };
  }, [open, facing, shot]);

  useEffect(() => { if (!open) setShot(''); }, [open]);

  const take = () => {
    if (!video.current) return;
    setShot(snapshot(video.current, 1600));
    stopCamera(stream.current);
  };
  return (
    <Modal open={open} onClose={onClose} title={title} footer={shot ? <>
      <button className="btn-secondary" onClick={() => setShot('')}><RotateCcw className="h-4 w-4" /> Retake</button>
      <button className="btn-primary" onClick={() => { onPhoto(shot); onClose(); }}>Use photo</button>
    </> : <>
      {err && onError && <button className="btn-secondary" onClick={() => { onError(); onClose(); }}>Choose from gallery</button>}
      <button className="btn-primary" disabled={!ready} onClick={take}>{ready ? <Camera className="h-4 w-4" /> : <Spinner />} Capture</button>
    </>}>
      <div className="relative overflow-hidden rounded-lg bg-black">
        {shot ? <img src={shot} alt="" className="w-full" /> : <video ref={video} className={facing === 'user' ? 'aspect-[3/4] w-full -scale-x-100 object-cover' : 'aspect-[3/4] w-full object-cover'} muted playsInline />}
        {!shot && <button className="absolute right-2 top-2 rounded-full bg-white/85 p-2" onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))} aria-label="Switch camera"><RefreshCw className="h-4 w-4" /></button>}
        {err && <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white">{err}</div>}
      </div>
    </Modal>
  );
}
