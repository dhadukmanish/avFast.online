import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, MapPin, RefreshCw, UserSearch } from 'lucide-react';
import { distanceM } from '@afb/shared';
import { api, errText, qs } from '@/lib/api';
import { bestMatch, detectFace, loadFaceApi, openCamera, snapshot, stopCamera } from '@/lib/face';
import { useAuth, useSite, toast } from '@/lib/store';
import { Modal, SearchBox, Spinner, Switch, cx } from '@/components/ui';

interface FaceWorker { id: string; code: string; name: string; agency_name: string | null; face_descriptor: number[] | null }
interface Faces { site: { id: string; name: string; latitude: number | null; longitude: number | null; geofence_m: number }; workers: FaceWorker[]; threshold: number }
interface Result { name: string; time: string; kind: 'IN' | 'OUT'; hours: number; outside: boolean; distance: number | null }

/** Supervisor's phone as a face attendance machine: match → punch with selfie + GPS. */
export default function Punch() {
  const nav = useNavigate();
  const sites = useAuth((s) => s.session?.sites ?? []);
  const headerSite = useSite((s) => s.siteId);
  const [siteId, setSiteId] = useState(headerSite || (sites.length === 1 ? sites[0].id : ''));
  const faces = useQuery({ queryKey: ['faces', siteId], queryFn: () => api.get<Faces>(`/api/mobile/faces${qs({ site_id: siteId })}`), enabled: !!siteId });
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [facing, setFacing] = useState<'user' | 'environment'>('environment');
  const [engine, setEngine] = useState<'loading' | 'ready' | 'error'>('loading');
  const [engineErr, setEngineErr] = useState('');
  const [gps, setGps] = useState<{ lat: number; lng: number; acc: number } | null>(null);
  const [gpsErr, setGpsErr] = useState('');
  const [match, setMatch] = useState<{ w: FaceWorker; score: number } | null>(null);
  const [auto, setAuto] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [pick, setPick] = useState(false);
  const [q, setQ] = useState('');
  const lastHit = useRef<{ id: string; n: number }>({ id: '', n: 0 });
  const cooldown = useRef<Record<string, number>>({});
  const busyRef = useRef(false);

  // GPS
  useEffect(() => {
    if (!navigator.geolocation) return setGpsErr('No GPS on this device');
    const id = navigator.geolocation.watchPosition(
      (p) => { setGps({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) }); setGpsErr(''); },
      (e) => setGpsErr(e.code === 1 ? 'Location permission denied — allow location for this site' : 'Getting location…'),
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, []);

  // Face engine + camera
  useEffect(() => {
    if (!siteId) return;
    let off = false;
    (async () => {
      try {
        await loadFaceApi();
        if (off || !video.current) return;
        stopCamera(stream.current);
        stream.current = await openCamera(video.current, facing);
        setEngine('ready');
      } catch (e) {
        setEngine('error');
        setEngineErr(errText(e));
      }
    })();
    return () => {
      off = true;
      stopCamera(stream.current);
      stream.current = null;
    };
  }, [siteId, facing]);

  const punch = useCallback(async (w: FaceWorker, score: number | null) => {
    if (!video.current || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const r = await api.post<Result>('/api/mobile/punch', { worker_id: w.id, site_id: siteId, selfie: snapshot(video.current), latitude: gps?.lat ?? null, longitude: gps?.lng ?? null, accuracy_m: gps?.acc ?? null, face_score: score });
      cooldown.current[w.id] = Date.now() + 5 * 60_000; // same person again only after 5 min (server refuses earlier)
      setResult(r);
      if (navigator.vibrate) navigator.vibrate(120);
      setTimeout(() => setResult(null), 3500);
    } catch (e) {
      cooldown.current[w.id] = Date.now() + 30_000;
      toast.error(errText(e));
    } finally {
      busyRef.current = false;
      setBusy(false);
      setMatch(null);
      lastHit.current = { id: '', n: 0 };
    }
  }, [siteId, gps]);

  // Detection loop
  useEffect(() => {
    if (engine !== 'ready' || !faces.data) return;
    let stop = false;
    const people = faces.data.workers.filter((w) => w.face_descriptor);
    const tick = async () => {
      if (stop) return;
      if (video.current && !busyRef.current && !pick && video.current.readyState >= 2) {
        try {
          const hit = await detectFace(video.current);
          const m = hit ? bestMatch(hit.descriptor, people) : null;
          if (m && m.distance < faces.data!.threshold && (cooldown.current[m.person.id] ?? 0) < Date.now()) {
            const score = Math.round((1 - m.distance) * 100);
            setMatch({ w: m.person, score });
            lastHit.current = lastHit.current.id === m.person.id ? { id: m.person.id, n: lastHit.current.n + 1 } : { id: m.person.id, n: 1 };
            if (auto && lastHit.current.n >= 2) await punch(m.person, 1 - m.distance);
          } else {
            setMatch(null);
            lastHit.current = { id: '', n: 0 };
          }
        } catch {
          /* next frame */
        }
      }
      if (!stop) setTimeout(tick, 450);
    };
    tick();
    return () => { stop = true; };
  }, [engine, faces.data, auto, pick, punch]);

  const site = faces.data?.site;
  const dist = site?.latitude != null && site?.longitude != null && gps ? distanceM(site.latitude, site.longitude, gps.lat, gps.lng) : null;
  const registered = faces.data?.workers.filter((w) => w.face_descriptor).length ?? 0;

  if (!siteId) {
    return (
      <div className="mx-auto max-w-md">
        <div className="card p-4">
          <div className="mb-3 font-semibold">Which site?</div>
          {sites.map((s) => <button key={s.id} className="btn-secondary mb-2 w-full justify-start" onClick={() => setSiteId(s.id)}>{s.name}</button>)}
          {!sites.length && <p className="text-sm text-slate-500">No site is given to you. Ask admin.</p>}
        </div>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-md space-y-3">
      <div className="flex items-center gap-2">
        <button className="btn-ghost !px-2" onClick={() => nav(-1)}><ArrowLeft className="h-5 w-5" /></button>
        <select className="input flex-1" value={siteId} onChange={(e) => setSiteId(e.target.value)}>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <button className="btn-secondary !px-2" onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))} aria-label="Switch camera"><RefreshCw className="h-4 w-4" /></button>
      </div>
      <div className="relative overflow-hidden rounded-xl bg-black">
        <video ref={video} className={cx('aspect-[3/4] w-full object-cover', facing === 'user' && '-scale-x-100')} muted playsInline />
        {engine === 'loading' && <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white"><Spinner className="h-8 w-8" /><span className="text-sm">Loading face engine (first time ~10 sec)…</span></div>}
        {engine === 'error' && <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white">{engineErr}. Use “Pick worker” below.</div>}
        {match && !result && (
          <div className="absolute inset-x-3 bottom-3 rounded-lg bg-white/95 p-3 shadow-lg">
            <div className="text-lg font-bold">{match.w.name}</div>
            <div className="text-xs text-slate-500">{match.w.code} · {match.w.agency_name ?? 'Direct'} · match {match.score}%</div>
            {!auto && <button className="btn-primary mt-2 w-full" disabled={busy} onClick={() => punch(match.w, match.score / 100)}>{busy && <Spinner />} Punch</button>}
          </div>
        )}
        {result && (
          <div className={cx('absolute inset-0 flex flex-col items-center justify-center gap-2 text-white', result.kind === 'IN' ? 'bg-green-700/90' : 'bg-brand-800/90')}>
            <CheckCircle2 className="h-14 w-14" />
            <div className="text-2xl font-bold">{result.name}</div>
            <div className="text-xl">{result.kind} · {result.time}</div>
            {result.kind === 'OUT' && <div className="text-sm">Today {result.hours} h</div>}
            {result.outside && <div className="rounded bg-red-600 px-2 py-1 text-xs">Outside site area ({result.distance} m)</div>}
          </div>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className={cx('flex items-center gap-1', gpsErr ? 'text-red-600' : dist != null && site && dist > site.geofence_m ? 'text-amber-700' : 'text-slate-600')}>
          <MapPin className="h-3.5 w-3.5" />{gpsErr || (gps ? `GPS ±${gps.acc} m${dist != null ? ` · ${dist} m from site` : ''}` : 'Getting location…')}
        </span>
        <span className="text-slate-500">{registered}/{faces.data?.workers.length ?? 0} faces registered</span>
      </div>
      <Switch checked={auto} onChange={setAuto} label="Auto punch when the face matches" />
      <button className="btn-secondary w-full" onClick={() => setPick(true)}><UserSearch className="h-4 w-4" /> Pick worker (face not matching)</button>
      <Modal open={pick} onClose={() => setPick(false)} title="Punch for…">
        <SearchBox value={q} onChange={setQ} className="mb-2" />
        <div className="max-h-[50vh] divide-y divide-line overflow-y-auto">
          {(faces.data?.workers ?? []).filter((w) => !q || `${w.name} ${w.code}`.toLowerCase().includes(q.toLowerCase())).map((w) => (
            <button key={w.id} className="flex w-full items-center justify-between px-2 py-2.5 text-left text-sm hover:bg-slate-50" onClick={() => { setPick(false); punch(w, null); }}>
              <span>{w.name} <span className="text-slate-500">· {w.code}</span></span><span className="text-xs text-slate-500">{w.agency_name}</span>
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-500">A photo is still taken and saved as proof.</p>
      </Modal>
    </div>
  );
}
