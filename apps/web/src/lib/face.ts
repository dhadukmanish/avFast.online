/**
 * Face detection + recognition in the browser with @vladmandic/face-api (TFJS bundled), loaded from the CDN
 * the first time it is needed (~1.5 MB script + ~7 MB models, cached by the browser afterwards).
 * The server only stores the 128-number descriptor and does the bookkeeping; matching happens on the phone.
 */
const BASE = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7';
let loading: Promise<any> | null = null;

export function loadFaceApi(): Promise<any> {
  if (!loading) {
    loading = (async () => {
      const faceapi: any = await import(/* @vite-ignore */ `${BASE}/dist/face-api.esm.js`);
      await faceapi.tf?.ready?.();
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(`${BASE}/model`),
        faceapi.nets.faceLandmark68Net.loadFromUri(`${BASE}/model`),
        faceapi.nets.faceRecognitionNet.loadFromUri(`${BASE}/model`),
      ]);
      return faceapi;
    })().catch((e) => {
      loading = null;
      throw e;
    });
  }
  return loading;
}

export interface FaceHit {
  descriptor: Float32Array;
  box: { x: number; y: number; width: number; height: number };
  score: number;
}

/** The biggest face in a video frame / image, or null. */
export async function detectFace(input: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement): Promise<FaceHit | null> {
  const faceapi = await loadFaceApi();
  const r = await faceapi.detectSingleFace(input, new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.5 })).withFaceLandmarks().withFaceDescriptor();
  if (!r) return null;
  return { descriptor: r.descriptor, box: r.detection.box, score: r.detection.score };
}

export function euclidean(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s);
}

/** Closest registered worker. distance < threshold (default 0.5) = same person. */
export function bestMatch<T extends { face_descriptor: number[] | null }>(d: ArrayLike<number>, people: T[]): { person: T; distance: number } | null {
  let best: { person: T; distance: number } | null = null;
  for (const p of people) {
    if (!p.face_descriptor) continue;
    const dist = euclidean(d, p.face_descriptor);
    if (!best || dist < best.distance) best = { person: p, distance: dist };
  }
  return best;
}

/** Current video frame → JPEG data URL (small: proof photo). */
export function snapshot(video: HTMLVideoElement, maxW = 480): string {
  const scale = Math.min(1, maxW / (video.videoWidth || maxW));
  const c = document.createElement('canvas');
  c.width = Math.round((video.videoWidth || maxW) * scale);
  c.height = Math.round((video.videoHeight || maxW) * scale);
  c.getContext('2d')!.drawImage(video, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.75);
}

export async function openCamera(video: HTMLVideoElement, facing: 'user' | 'environment', hd = false): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera needs HTTPS and a modern browser');
  const size = hd ? { width: { ideal: 1920 }, height: { ideal: 1080 } } : { width: { ideal: 640 }, height: { ideal: 480 } };
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, ...size }, audio: false });
  video.srcObject = stream;
  video.setAttribute('playsinline', 'true');
  await video.play();
  return stream;
}
export const stopCamera = (s: MediaStream | null) => s?.getTracks().forEach((t) => t.stop());
