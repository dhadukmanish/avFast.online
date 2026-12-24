/**
 * Agency report for WhatsApp: a one-page summary picture, and a PDF (summary + worker pages, either
 * "total per worker" or "day by day"). Drawn on canvases in the browser (Gujarati works), PDF wraps the pages as JPEGs.
 */
export type Lang = 'en' | 'gu';
export type RMonth = { from: string; label: string; workers: number; days: number; earned: number; paid: number; balance: number };
export type RPay = { date: string; amount: number; forMonth: string; mode: string };
export type RWorker = { pin: string | null; name: string; present: number; days: number; hours: number; rate: string; earned: number; att: Record<string, number>; raw: Record<string, string> };
export type RData = {
  site: string; agency: string; monthFrom: string; monthLabel: string; dayHours: number; today: string;
  month: RMonth; months: RMonth[]; pays: RPay[]; totalBalance: number; workers: RWorker[]; dates: string[];
};

const T = {
  en: { title: 'Agency account', workers: 'Workers', days: 'Pay days', earned: 'Earned', paid: 'Paid', bal: 'Remaining', total: 'Total remaining (all months)', done: 'All paid', months: 'Month-wise', month: 'Month', pays: 'Payments given', id: 'ID', name: 'Name', present: 'Present', hours: 'Hours', rate: 'Rate', amount: 'Amount', att: 'Attendance', page: 'Page', of: 'of', date: 'Date', mode: 'Mode', forM: 'For month', dayNote: (h: number) => `${h} hours = 1 day` },
  gu: { title: 'એજન્સી હિસાબ', workers: 'કારીગર', days: 'પગાર દિવસ', earned: 'કમાણી', paid: 'ચૂકવેલ', bal: 'બાકી', total: 'કુલ બાકી (બધા મહિના)', done: 'બધો હિસાબ પૂરો', months: 'મહિના પ્રમાણે', month: 'મહિનો', pays: 'ચૂકવેલ પૈસા', id: 'ID', name: 'નામ', present: 'હાજર', hours: 'કલાક', rate: 'રેટ', amount: 'રકમ', att: 'હાજરી', page: 'પાનું', of: '/', date: 'તારીખ', mode: 'રીત', forM: 'કયા મહિના', dayNote: (h: number) => `${h} કલાક = 1 દિવસ` },
};
const GU_MON = ['જાન્યુઆરી', 'ફેબ્રુઆરી', 'માર્ચ', 'એપ્રિલ', 'મે', 'જૂન', 'જુલાઈ', 'ઓગસ્ટ', 'સપ્ટેમ્બર', 'ઓક્ટોબર', 'નવેમ્બર', 'ડિસેમ્બર'];
const EN_MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (iso: string, lang: Lang) => `${(lang === 'gu' ? GU_MON : EN_MON)[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const FONT = '"Noto Sans Gujarati", "Nirmala UI", "Shruti", "Segoe UI", Arial, sans-serif';
const rs = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const n2 = (n: number) => String(Math.round(n * 100) / 100);
const dmy = (iso: string) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;
const todayDmy = () => dmy(new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10));

export function pen(c: HTMLCanvasElement) {
  const g = c.getContext('2d')!;
  return {
    g,
    text(s: string, x: number, y: number, size: number, color: string, weight = 600, align: CanvasTextAlign = 'left', maxW?: number) {
      g.font = `${weight} ${size}px ${FONT}`; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'alphabetic';
      if (maxW) { let t = s; while (t.length > 1 && g.measureText(t).width > maxW) t = t.slice(0, -1); if (t !== s) t = `${t.slice(0, -1)}…`; g.fillText(t, x, y); } else g.fillText(s, x, y);
    },
    box(x: number, y: number, w: number, h: number, r: number, fill: string, stroke?: string) {
      g.beginPath(); g.roundRect(x, y, w, h, r); g.fillStyle = fill; g.fill();
      if (stroke) { g.lineWidth = 2; g.strokeStyle = stroke; g.stroke(); }
    },
  };
}

/** One picture: the month's totals, every month, the last payments and what is still to come. */
export function drawSummary(d: RData, lang: Lang): string { return drawSummaryPage(d, lang).url; }

export function drawSummaryPage(d: RData, lang: Lang): { url: string; w: number; h: number } {
  const t = T[lang];
  const W = 1080, P = 48;
  const c = document.createElement('canvas');
  c.width = W; c.height = 2400;
  const { g, text, box } = pen(c);
  g.fillStyle = '#F4F5FB'; g.fillRect(0, 0, W, c.height);
  box(0, 0, W, 240, 0, '#4F52B2');
  text(d.site || 'AvFast', P, 66, 32, 'rgba(255,255,255,0.85)');
  text(t.title, P, 130, 54, '#FFFFFF', 800);
  text(monthName(d.monthFrom, lang), P, 198, 42, '#FDE68A', 800);
  let y = 270;
  box(P, y, W - P * 2, 110, 22, '#FFFFFF');
  text(d.agency, P + 30, y + 72, 52, '#111827', 800, 'left', W - P * 2 - 60);
  y += 140;
  const tw = (W - P * 2 - 24) / 2, th = 140;
  const tiles: [string, string, string, string][] = [
    [t.workers, String(d.month.workers), '#FFFFFF', '#111827'],
    [t.days, n2(d.month.days), '#EEF0FB', '#3D3F9A'],
    [t.earned, rs(d.month.earned), '#FFFFFF', '#111827'],
    [t.paid, rs(d.month.paid), '#ECFDF5', '#047857'],
  ];
  tiles.forEach(([k, v, bg, fg], i) => {
    const x = P + (i % 2) * (tw + 24), yy = y + Math.floor(i / 2) * (th + 18);
    box(x, yy, tw, th, 20, bg, '#E5E7EB');
    text(k, x + 28, yy + 48, 32, '#374151', 700);
    text(v, x + 28, yy + 114, 60, fg, 800);
  });
  y += th * 2 + 18 + 20;
  box(P, y, W - P * 2, 120, 20, d.month.balance > 0 ? '#FEF2F2' : '#ECFDF5', '#E5E7EB');
  text(`${t.bal} · ${monthName(d.monthFrom, lang)}`, P + 28, y + 50, 32, '#374151', 700);
  text(rs(d.month.balance), W - P - 28, y + 92, 64, d.month.balance > 0 ? '#B91C1C' : '#047857', 800, 'right');
  y += 160;
  text(t.dayNote(d.dayHours), P, y, 26, '#6B7280');
  // Month-wise
  y += 70;
  text(t.months, P, y, 36, '#111827', 800);
  y += 24;
  const cols = [P + 20, P + 330, P + 560, P + 780, W - P - 20];
  box(P, y, W - P * 2, 58, 12, '#4F52B2');
  [[t.month, 0, 'left'], [t.earned, 2, 'right'], [t.paid, 3, 'right'], [t.bal, 4, 'right']].forEach(([s, i, a]) => text(String(s), i === 0 ? cols[0] : cols[Number(i)], y + 40, 26, '#FFFFFF', 700, a as CanvasTextAlign));
  y += 64;
  for (const m of d.months) {
    box(P, y, W - P * 2, 56, 10, m.from === d.monthFrom ? '#FEF9C3' : '#FFFFFF');
    text(monthName(m.from, lang), cols[0], y + 38, 28, '#111827', 700);
    text(rs(m.earned), cols[2], y + 38, 28, '#111827', 600, 'right');
    text(rs(m.paid), cols[3], y + 38, 28, '#047857', 700, 'right');
    text(rs(m.balance), cols[4], y + 38, 28, m.balance > 0 ? '#B91C1C' : '#047857', 800, 'right');
    y += 62;
  }
  // Payments
  const pays = d.pays.slice(0, 6);
  if (pays.length) {
    y += 56;
    text(t.pays, P, y, 36, '#111827', 800);
    y += 24;
    pays.forEach((p, i) => {
      box(P, y, W - P * 2, 54, 10, i % 2 ? '#FFFFFF' : '#F9FAFB');
      text(dmy(p.date), P + 20, y + 37, 28, '#111827', 700);
      text(p.forMonth, P + 300, y + 37, 26, '#6B7280');
      text(p.mode, P + 560, y + 37, 26, '#6B7280');
      text(rs(p.amount), W - P - 20, y + 37, 30, '#047857', 800, 'right');
      y += 60;
    });
  }
  y += 30;
  box(P, y, W - P * 2, 120, 22, d.totalBalance > 0 ? '#B91C1C' : '#047857');
  text(d.totalBalance > 0 ? t.total : t.done, P + 30, y + 75, 38, '#FFFFFF', 800);
  text(rs(d.totalBalance), W - P - 30, y + 80, 58, '#FFFFFF', 800, 'right');
  y += 170;
  text(todayDmy(), W / 2, y, 24, '#6B7280', 600, 'center');
  const out = document.createElement('canvas');
  out.width = W; out.height = Math.min(c.height, y + 40);
  out.getContext('2d')!.drawImage(c, 0, 0);
  return { url: out.toDataURL('image/jpeg', 0.9), w: W, h: out.height };
}

export type Page = { url: string; w: number; h: number };

/** Worker pages for the PDF: "total" = one line per worker; "days" = day-by-day grid (landscape). */
export function drawWorkerPages(d: RData, lang: Lang, mode: 'total' | 'days'): Page[] {
  const t = T[lang];
  const pages: Page[] = [];
  const landscape = mode === 'days';
  const W = landscape ? 1754 : 1240, H = landscape ? 1240 : 1754, P = 50;
  const per = landscape ? 26 : 34;
  const rowH = landscape ? 38 : 42;
  const chunks: RWorker[][] = [];
  for (let i = 0; i < d.workers.length; i += per) chunks.push(d.workers.slice(i, i + per));
  if (!chunks.length) chunks.push([]);
  chunks.forEach((list, pi) => {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const { g, text, box } = pen(c);
    g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, W, H);
    box(0, 0, W, 110, 0, '#4F52B2');
    text(`${d.agency} · ${monthName(d.monthFrom, lang)}`, P, 50, 34, '#FFFFFF', 800);
    text(`${mode === 'days' ? t.att : t.workers} · ${d.site}`, P, 90, 22, 'rgba(255,255,255,0.85)');
    text(`${t.page} ${pi + 1} ${t.of} ${chunks.length}`, W - P, 50, 22, '#FFFFFF', 600, 'right');
    let y = 140;
    if (mode === 'total') {
      const X = { id: P + 10, name: P + 90, present: 640, days: 790, hours: 930, rate: 1060, amount: W - P - 10 };
      box(P, y, W - P * 2, 46, 8, '#EEF0FB');
      text(t.id, X.id, y + 32, 22, '#3D3F9A', 700); text(t.name, X.name, y + 32, 22, '#3D3F9A', 700);
      text(t.present, X.present, y + 32, 22, '#3D3F9A', 700, 'right'); text(t.days, X.days, y + 32, 22, '#3D3F9A', 700, 'right');
      text(t.hours, X.hours, y + 32, 22, '#3D3F9A', 700, 'right'); text(t.rate, X.rate, y + 32, 22, '#3D3F9A', 700, 'right'); text(t.amount, X.amount, y + 32, 22, '#3D3F9A', 700, 'right');
      y += 52;
      list.forEach((w, i) => {
        if (i % 2) box(P, y - 4, W - P * 2, rowH, 4, '#F7F7FB');
        text(w.pin ?? '', X.id, y + 26, 22, '#111827', 700);
        text(w.name, X.name, y + 26, 22, '#111827', 600, 'left', 440);
        text(String(w.present), X.present, y + 26, 22, '#047857', 700, 'right');
        text(n2(w.days), X.days, y + 26, 22, '#3D3F9A', 700, 'right');
        text(n2(w.hours), X.hours, y + 26, 22, '#374151', 500, 'right');
        text(w.rate, X.rate, y + 26, 20, '#374151', 500, 'right');
        text(rs(w.earned), X.amount, y + 26, 22, '#111827', 700, 'right');
        y += rowH;
      });
    } else {
      const nameW = 290, idW = 60, endW = 270;
      const dw = (W - P * 2 - nameW - idW - endW) / Math.max(1, d.dates.length);
      box(P, y, W - P * 2, 50, 8, '#EEF0FB');
      text(t.id, P + 8, y + 33, 18, '#3D3F9A', 700); text(t.name, P + idW, y + 33, 18, '#3D3F9A', 700);
      d.dates.forEach((dt, i) => { const sun = new Date(`${dt}T00:00:00`).getDay() === 0; text(String(Number(dt.slice(8))), P + idW + nameW + i * dw + dw / 2, y + 33, 17, sun ? '#B45309' : '#3D3F9A', 700, 'center'); });
      text(t.present, W - P - endW + 80, y + 33, 16, '#3D3F9A', 700, 'right'); text(t.days, W - P - endW + 170, y + 33, 16, '#3D3F9A', 700, 'right'); text(t.amount, W - P - 6, y + 33, 17, '#3D3F9A', 700, 'right');
      y += 56;
      list.forEach((w, i) => {
        if (i % 2) box(P, y - 4, W - P * 2, rowH, 4, '#F7F7FB');
        text(w.pin ?? '', P + 8, y + 24, 18, '#111827', 700);
        text(w.name, P + idW, y + 24, 18, '#111827', 600, 'left', nameW - 10);
        d.dates.forEach((dt, j) => {
          const h = w.att[dt] ?? 0, had = !!w.raw[dt] || h > 0;
          const x = P + idW + nameW + j * dw + dw / 2;
          if (dt > d.today) return;
          if (!had) text('✗', x, y + 24, 16, '#DC2626', 700, 'center');
          else if (h >= d.dayHours - 0.01) text('✓', x, y + 24, 18, '#047857', 800, 'center');
          else text(n2(h), x, y + 24, 13, '#B45309', 700, 'center');
        });
        text(String(w.present), W - P - endW + 80, y + 24, 18, '#047857', 700, 'right');
        text(n2(w.days), W - P - endW + 170, y + 24, 18, '#3D3F9A', 700, 'right');
        text(rs(w.earned), W - P - 6, y + 24, 18, '#111827', 700, 'right');
        y += rowH;
      });
      text(`✓ = ${d.dayHours}h   ✗ = ${lang === 'gu' ? 'ગેરહાજર' : 'absent'}   ${lang === 'gu' ? 'આંકડો = કલાક' : 'number = hours'}`, P, H - 40, 18, '#6B7280');
    }
    if (pi === chunks.length - 1) {
      const tot = d.workers.reduce((s, w) => ({ p: s.p + w.present, d: s.d + w.days, e: s.e + w.earned }), { p: 0, d: 0, e: 0 });
      y += 14;
      box(P, y, W - P * 2, 56, 10, '#EEF0FB');
      text(`${t.workers} ${d.workers.length} · ${t.present} ${tot.p} · ${t.days} ${n2(tot.d)}`, P + 16, y + 37, 22, '#3D3F9A', 700);
      text(rs(tot.e), W - P - 16, y + 37, 24, '#111827', 800, 'right');
    }
    pages.push({ url: c.toDataURL('image/jpeg', 0.85), w: W, h: H });
  });
  return pages;
}

/** Wraps JPEG pages into a PDF (one picture per page). Returns a data: URL. */
export function makePdf(pages: Page[]): string {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let len = 0;
  const push = (b: Uint8Array | string) => { const u = typeof b === 'string' ? enc.encode(b) : b; parts.push(u); len += u.length; };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const n = pages.length;
  // objects: 1 catalog, 2 pages, then per page: page, image, content
  const pageObj = (i: number) => 3 + i * 3;
  const obj = (id: number, body: string | Uint8Array[], dict?: string) => {
    offsets[id] = len;
    if (typeof body === 'string') push(`${id} 0 obj\n${body}\nendobj\n`);
    else { push(`${id} 0 obj\n${dict}\nstream\n`); body.forEach((b) => push(b)); push('\nendstream\nendobj\n'); }
  };
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${n} /Kids [${pages.map((_, i) => `${pageObj(i)} 0 R`).join(' ')}] >>`);
  pages.forEach((p, i) => {
    // Page keeps the picture's shape: A4 width (portrait) or A4 width turned (landscape).
    const landscape = p.w > p.h;
    const pw = landscape ? 842 : 595;
    const ph = Math.round((pw * p.h) / p.w);
    const jpg = Uint8Array.from(atob(p.url.split(',')[1]), (ch) => ch.charCodeAt(0));
    const content = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;
    obj(pageObj(i), `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 ${pageObj(i) + 1} 0 R >> >> /Contents ${pageObj(i) + 2} 0 R >>`);
    obj(pageObj(i) + 1, [jpg], `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>`);
    obj(pageObj(i) + 2, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });
  const total = 3 + n * 3;
  const xref = len;
  let x = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let i = 1; i < total; i++) x += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  push(`${x}trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const all = new Uint8Array(len);
  let o = 0;
  for (const p of parts) { all.set(p, o); o += p.length; }
  let bin = '';
  for (let i = 0; i < all.length; i += 0x8000) bin += String.fromCharCode(...all.subarray(i, i + 0x8000));
  return `data:application/pdf;base64,${btoa(bin)}`;
}
