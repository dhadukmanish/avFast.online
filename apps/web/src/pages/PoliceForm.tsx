import { Fragment, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { ArrowLeft, Download, Printer, Share2 } from 'lucide-react';
import { fmtDate, todayIST } from '@afb/shared';
import { api, errText, useSave } from '@/lib/api';
import { pagesToPdf, shareOrDownload } from '@/lib/pdf';
import { toast } from '@/lib/store';
import { fileUrl } from '@/lib/hooks';
import { useAuth } from '@/lib/store';
import { Loading, Spinner, Switch } from '@/components/ui';

/** Gujarati + English labels exactly as on the printed "Police verification revised form". */
export const ROWS1: [string, string, string][] = [
  ['1.', 'વર્કરનુ નામ અને સુરતનુ સરનામુ સંપર્ક નંબર', "Worker's name And surat address/ Contact number"],
  ['2.', 'કંપનીનુ નામ', 'Company Name'],
  ['3.', 'વર્કર દ્વારા લેવાનાર કામનો પ્રકાર/કંપનીમાં તેના કામનો વિભાગ', 'Type of work undertaken by the worker/division of his work in the company'],
  ['4.', 'રોજગારી પ્રકાર (કાયમી/કૉન્ટ્રાક્ટ આધરીત)', 'employment Type (permanent/ contract based)'],
  ['5.', 'પગાર ધોરણ', 'Pay scale'],
  ['6.', 'લેબર કોન્ટ્રાક્ટર કે ભરતી કરનાર એજન્સી', '(Labor contractor or recruitment agency)'],
  ['7.', 'લેબર કોન્ટ્રાક્ટર કે એજન્સીનુ રજીસ્ટ્રેશન કે લાયસન્સ નંબર તથા તેના પુરાવા', 'Registration or license number of the labor contractor or agency and its proof'],
  ['8.', 'લેબર/વર્કર/કાયમી એમ્પ્લોયના ઓળખના પુરાવા', '(Identity proof of laborer/worker /permanent employee) (૧) આધાર કાર્ડ (Aadhar card) (૨) ડ્રાઇવીંગ લાયસન્સ (Driving license)'],
  ['9.', 'લેબર/વર્કર/કાયમી એમ્પ્લોયના ભારતીય નાગરિકત્વના પુરાવા(ચુંટણીકાર્ડ)', 'Proof of indian citizenship of the laborer/worker/permanent employee (Election Card)'],
  ['10.', 'લેબર/વર્કર/કાયમી એમ્પ્લોયના મૂળ વતનના સંપર્ક', "Contact details of the laborer/worker/ permanent employee's home country"],
];
export const ROWS2: [string, string, string][] = [
  ['A.', 'જે તે ગામ શહેરના રહેઠાણનુ સરનામુ', 'address of Residence in each village or city'],
  ['B.', 'જે તે રહેઠાણના ગામના સરપંચ/ કોપોરેટરનો સંપર્ક નંબર', 'Contact number of the Sarpanch/ Corporator of the village where the person resides'],
  ['C.', 'રહેઠાણ જે વિસ્તારમાં હોય તેને લાગુ પડતા પોલીસ સ્ટેશનનો નંબર', 'Number of the police station applicable to the area where the residence is located'],
  ['D.', 'લેબર/વર્કર/કાયમી એમ્પ્લોયના મૂળ નિવાસના ગામના તેના કોઇ બે સગા સંબંધી કે પડોશીના સંપર્ક નંબર', 'Contact number of any two relatives or neighbours of the laborer/ worker/ permanent employee in the village of his/her original residence'],
  ['E.', 'લેબર/વર્કર/કાયમી એમ્પ્લોયના સુરત ખાતેના નિવાસના મકાન માલિક કે આશરો આપનારનો સંપર્ક નંબર', 'Contact number of the landlord or shelter provider of the Laborer / worker/ permanent employee residence in Surat'],
  ['F.', 'લેબર/વર્કર/કાયમી એમ્પ્લોયના સુરત ખાતેના બે ઓળખીતાના સંપર્ક નંબર', 'contact numbers of Two acquaintances in surat of the laborer/worker/permanent employee'],
  ['G.', 'પાસપોર્ટ સાઇઝના બે ફોટા એક ફોર્મ ઉપર', 'Two Passport size photos on one form'],
];

const DOC_NAME: Record<string, string> = { aadhaar_front: 'Aadhaar front', aadhaar_back: 'Aadhaar back', pan: 'PAN card', election: 'Election card', license: 'Driving licence' };
const j = (...p: (string | null | undefined)[]) => p.filter((x) => x && String(x).trim()).join(', ');
const pm = (n?: string | null, m?: string | null) => (n || m ? `${n ?? ''}${m ? ` — ${m}` : ''}` : '');
const aadhaar = (a?: string | null) => (a ? a.replace(/(\d{4})(?=\d)/g, '$1 ') : '');

function values(w: any, orgName?: string): ReactNode[][] {
  const site = w.site ?? {};
  const ag = w.agency;
  // Worker's own value, else the agency's common value (Police verification → Agency form details).
  const dft = (ag?.police_defaults ?? {}) as Record<string, string>;
  const v = (k: string, own?: string | null) => (own && String(own).trim() ? own : dft[k] || '');
  const p1: ReactNode[] = [
    <>{w.name}{w.father_name ? ` (S/o ${w.father_name})` : ''}<br />{w.surat_address}<br />{w.mobile && <>Mo. {w.mobile}</>}</>,
    <><b>{v('police_company', w.police_company) || site.company_name || orgName}</b><br />Site: {j(site.name, site.address, site.city)}<br />{site.contact_person && <>Contact: {pm(site.contact_person, site.contact_mobile)}</>}</>,
    w.work_division ? j(w.work_type, w.work_division) : dft.work_text || w.work_type || '',
    (dft.employment_type || w.employment_type) === 'permanent' ? 'કાયમી / Permanent' : 'કૉન્ટ્રાક્ટ આધરીત / Contract based',
    v('pay_scale', w.pay_scale) || (Number(w.rate) ? `₹${Number(w.rate)} per ${w.rate_type === 'day' ? 'day' : 'hour'}` : ''),
    ag ? <>{ag.name}<br />{pm(ag.contact_person, ag.mobile)}<br />{ag.address}</> : 'Direct (company)',
    ag ? <>{ag.license_no}{ag.gst_no ? <><br />GST: {ag.gst_no}</> : null}</> : '',
    <>(૧) {aadhaar(w.aadhaar_no)}<br />(૨) {w.driving_license_no}</>,
    w.election_card_no,
    j(w.native_village, w.native_district, w.native_state),
  ];
  const p2: ReactNode[] = [
    w.native_address || j(w.native_village, w.native_district, w.native_state),
    pm(w.sarpanch_name, w.sarpanch_mobile),
    pm(w.native_police_station, w.native_police_phone),
    <>{pm(w.relative1_name, w.relative1_mobile)}<br />{pm(w.relative2_name, w.relative2_mobile)}</>,
    pm(v('landlord_name', w.landlord_name), v('landlord_mobile', w.landlord_mobile)),
    <>{pm(v('acquaintance1_name', w.acquaintance1_name), v('acquaintance1_mobile', w.acquaintance1_mobile))}<br />{pm(v('acquaintance2_name', w.acquaintance2_name), v('acquaintance2_mobile', w.acquaintance2_mobile))}</>,
    null,
  ];
  return [p1, p2];
}

function Rows({ rows, vals, photo, w }: { rows: [string, string, string][]; vals: ReactNode[]; photo: boolean; w: any }) {
  return (
    <table className="pf-table">
      <tbody>
        {rows.map(([n, gu, en], i) => (
          <tr key={n}>
            <td className="pf-n">{n}</td>
            <td className="pf-l"><div className="pf-gu">{gu}</div><div>{en}</div></td>
            <td className="pf-v">
              {n === 'G.' ? (
                <div className="flex gap-3">{[0, 1].map((k) => <div key={k} className="pf-photo">{photo && w.photo_file ? <img src={fileUrl(w.photo_file)} alt="" /> : 'Photo'}</div>)}</div>
              ) : vals[i]}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function PoliceForm() {
  const { id } = useParams();
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const org = useAuth((s) => s.session?.org);
  const ids = id ? [id] : (sp.get('ids') ?? '').split(',').filter(Boolean);
  const photo = sp.get('photo') === '1';
  const docs = sp.get('docs') === '1';
  const qs = useQueries({ queries: ids.map((x) => ({ queryKey: ['worker', x], queryFn: () => api.get<any>(`/api/workers/${x}`) })) });
  const toggle = (k: string, v: boolean) => { sp.set(k, v ? '1' : '0'); setSp(sp, { replace: true }); };
  const root = useRef<HTMLDivElement>(null);
  const [making, setMaking] = useState('');
  const mark = useSave({ invalidate: ['workers', 'worker'], success: 'Marked as submitted to police' });
  const makePdf = async (share: boolean) => {
    const el = root.current;
    if (!el) return;
    setMaking('Loading…');
    el.classList.add('pf-capture');
    try {
      const pages = [...el.querySelectorAll<HTMLElement>('.pf-page')];
      const blob = await pagesToPdf(pages, (d, t) => setMaking(`Page ${d} / ${t}`));
      const list = qs.map((q) => q.data).filter(Boolean) as any[];
      const site = (list[0]?.site?.name ?? 'site').replace(/[^\w]+/g, '-');
      const name = list.length === 1 ? `Police-form-${list[0].code}-${list[0].name.replace(/[^\w]+/g, '-')}.pdf` : `Police-forms-${site}-${todayIST()}-${list.length}-workers.pdf`;
      const how = await shareOrDownload(blob, name, share);
      toast.success(how === 'shared' ? 'PDF ready to send' : `PDF downloaded (${(blob.size / 1048576).toFixed(1)} MB)`);
    } catch (e) {
      toast.error(`Could not make PDF: ${errText(e)}`);
    } finally {
      el.classList.remove('pf-capture');
      setMaking('');
    }
  };
  if (qs.some((q) => q.isLoading)) return <Loading />;
  const workers = qs.map((q) => q.data).filter(Boolean);
  return (
    <div className="pf-root" ref={root}>
      <style>{`
        .pf-root { background:#e5e5e5; min-height:100vh; padding-bottom:40px; }
        .pf-page { box-sizing:border-box; width:210mm; min-height:297mm; margin:12px auto; background:#fff; padding:14mm 14mm 12mm; box-shadow:0 2px 8px rgba(0,0,0,.15); font-family:'Noto Sans Gujarati','Segoe UI',sans-serif; color:#000; font-size:12.5px; position:relative; }
        .pf-title { text-align:center; font-size:20px; font-weight:600; margin:4mm 0 4mm; }
        .pf-table { width:100%; border-collapse:collapse; }
        .pf-table td { border:1px solid #000; vertical-align:middle; padding:5px 7px; }
        .pf-n { width:9mm; text-align:center; }
        .pf-l { width:72mm; line-height:1.35; }
        .pf-gu { font-size:13.5px; margin-bottom:2px; }
        .pf-v { font-size:13px; line-height:1.45; }
        .pf-table tr { height:17mm; }
        .pf-photo { width:30mm; height:36mm; border:1px solid #000; display:flex; align-items:center; justify-content:center; overflow:hidden; font-size:11px; color:#555; }
        .pf-photo img { width:100%; height:100%; object-fit:cover; }
        .pf-top { position:absolute; right:14mm; top:10mm; }
        .pf-title-top { margin-top:30mm; }
        .pf-doc { display:block; width:100%; max-height:122mm; object-fit:contain; border:1px solid #ccc; margin:0 auto 6mm; }
        .pf-capture .pf-page { width:210mm; height:297mm; min-height:0; overflow:hidden; margin:0 0 4px; box-shadow:none; }
        @media (max-width: 820px) { .pf-root:not(.pf-capture) .pf-page { width:100%; min-height:0; padding:12px; margin:8px 0; } .pf-root:not(.pf-capture) .pf-l { width:45%; } .pf-root:not(.pf-capture) .pf-top { position:static; display:flex; justify-content:flex-end; } .pf-root:not(.pf-capture) .pf-title-top { margin-top:4mm; } }
        @media print {
          @page { size:A4; margin:0; }
          .pf-root { background:#fff; padding:0; }
          .pf-bar { display:none !important; }
          .pf-page { margin:0; box-shadow:none; width:210mm; height:297mm; min-height:0; overflow:hidden; page-break-after:always; break-after:page; }
          .pf-page:last-child { page-break-after:auto; break-after:auto; }
        }
      `}</style>
      <div className="pf-bar sticky top-0 z-10 flex flex-wrap items-center gap-3 bg-white px-3 py-2 shadow print:hidden">
        <button className="btn-ghost" onClick={() => nav(-1)}><ArrowLeft className="h-4 w-4" /> Back</button>
        <Switch checked={photo} onChange={(v) => toggle('photo', v)} label="With photo" />
        <Switch checked={docs} onChange={(v) => toggle('docs', v)} label="Attach Aadhaar / PAN copies" />
        <span className="text-xs text-slate-500">{workers.length} form(s)</span>
        <div className="ml-auto flex flex-wrap gap-2">
          {making ? <span className="flex items-center gap-2 text-sm"><Spinner /> Making PDF… {making}</span> : <>
            <button className="btn-primary" onClick={() => makePdf(true)}><Share2 className="h-4 w-4" /> WhatsApp / Share PDF</button>
            <button className="btn-secondary" onClick={() => makePdf(false)}><Download className="h-4 w-4" /> Download PDF</button>
            <button className="btn-secondary" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print</button>
            {workers.some((w: any) => w.police_status === 'pending') && <button className="btn-ghost" onClick={() => mark.mutate({ method: 'post', url: '/api/workers/police-status', body: { ids: workers.filter((w: any) => w.police_status === 'pending').map((w: any) => w.id), police_status: 'submitted', date: todayIST() } })}>Mark submitted</button>}
          </>}
        </div>
      </div>
      {workers.map((w: any) => {
        const [v1, v2] = values(w, org?.name);
        const ORDER = ['aadhaar_front', 'aadhaar_back', 'pan', 'election', 'license'];
        const idDocs = (w.documents ?? []).filter((d: any) => ORDER.includes(d.kind) && !d.file_key.endsWith('.pdf')).sort((a: any, b: any) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
        const docPages: any[][] = [];
        for (let i = 0; i < idDocs.length; i += 2) docPages.push(idDocs.slice(i, i + 2));
        return (
          <Fragment key={w.id}>
            <section className="pf-page">
              <div className="pf-top"><div className="pf-photo">{photo && w.photo_file ? <img src={fileUrl(w.photo_file)} alt="" /> : 'Photo'}</div></div>
              <div className="pf-title pf-title-top">પોલીસ વેરીફીકેશનનો સુધારેલો ફોર્મ</div>
              <Rows rows={ROWS1} vals={v1} photo={photo} w={w} />
            </section>
            <section className="pf-page">
              <Rows rows={ROWS2} vals={v2} photo={photo} w={w} />
              <p className="pf-gu" style={{ marginTop: '5mm', fontSize: 15 }}>ઉપરોક્ત તમામ માહિતી લેબર કોન્ટ્રાક્ટર કે ભરતી કરનાર એજન્સીએ મેળવી તે સાચી હોવાની ખાત્રી કરીને આપવાની રહેશે.</p>
              <p style={{ marginTop: '3mm' }}>All the above information must be obtained and provided by the labor contractor or recruiting agency ensuring that it is correct.</p>
              <div className="flex justify-between" style={{ marginTop: '22mm' }}>
                <div className="text-center"><div style={{ borderTop: '1px solid #000', width: '60mm', paddingTop: 4 }}>{w.agency?.name ?? 'Agency'}<br />Sign &amp; stamp</div></div>
                <div className="text-center"><div style={{ borderTop: '1px solid #000', width: '60mm', paddingTop: 4 }}>{w.site?.company_name ?? org?.name ?? 'Company'}<br />Sign &amp; stamp</div></div>
              </div>
              <div style={{ marginTop: '8mm', fontSize: 11, color: '#444' }}>Worker code {w.code}{w.joined_on ? ` · joined ${fmtDate(w.joined_on)}` : ''}</div>
            </section>
            {docs && docPages.map((pair, i) => (
              <section key={i} className="pf-page">
                <div className="mb-3 font-semibold">{w.name} ({w.code}) — {pair.map((d: any) => DOC_NAME[d.kind]).join(' + ')}</div>
                {pair.map((d: any) => <img key={d.id} className="pf-doc" src={fileUrl(d.file_key)} alt={d.kind} />)}
              </section>
            ))}
          </Fragment>
        );
      })}
    </div>
  );
}
