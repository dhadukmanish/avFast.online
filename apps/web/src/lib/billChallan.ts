import { pen, type Page } from './agencyReport';

export type Lang = 'en' | 'gu';
export type BLine = { description: string; qty: number | null; unit: string | null; qty2: number | null; unit2: string | null; rate: number | null; hold_pct: number; amount: number };
/** Units offered in the bill form (a unit typed earlier on a bill is kept too). */
export const UNITS = ['NA - Not Applicable', 'Nos - Numbers', 'HRS - Hours', 'Days', 'Months', 'Sqft', 'Sqm', 'Rft', 'Rmt', 'Cft', 'Cum', 'Kg', 'Ton', 'Ltr', 'Bag', 'Set', 'Trip', 'Load', 'LS - Lumpsum'];
/** "8 HRS × 1" style text for a line's quantities; NA units are left out. */
export function qtyText(l: Pick<BLine, 'qty' | 'unit' | 'qty2' | 'unit2'>) {
  const u = (x: string | null) => (x && !/^NA\b/i.test(x) ? ` ${x.split(' - ')[0]}` : '');
  if (l.qty == null) return '';
  const a = `${Math.round(l.qty * 1000) / 1000}${u(l.unit)}`;
  return l.qty2 != null && l.qty2 !== 1 ? `${a} × ${Math.round(l.qty2 * 1000) / 1000}${u(l.unit2)}` : a;
}
export type BPay = { id: string; pay_date: string; amount: number; mode: string; reference: string | null };
export type BRel = { id: string; release_date: string; amount: number; pct: number | null; note: string | null };
export type Bill = { id: string; bill_no: number; agency_id: string; agency_name: string; agency_mobile: string | null; site_id: string | null; bill_date: string; ref_no: string | null; note: string | null; total: number; hold_pct: number; hold: number; released: number; hold_left: number; due_now: number; releases: BRel[]; paid: number; balance: number; bill_kind: 'parent' | 'child'; parent_id: string | null; parent_no: number | null; lines: BLine[]; payments: BPay[] };

const T = {
  en: { hold: 'Hold', held: 'On hold (paid after work completion)', released: 'Hold released', bill: 'BILL', statement: 'ACCOUNT STATEMENT', no: 'Bill no', date: 'Date', ref: 'Ref', item: 'Item', qty: 'Qty', rate: 'Rate', amt: 'Amount', total: 'Bill total', pays: 'Payments', paid: 'Paid', bal: 'Balance to pay', done: 'Fully paid', billed: 'Total billed', bills: 'Bills', modes: { cash: 'Cash', bank: 'Bank', upi: 'UPI', cheque: 'Cheque' } as Record<string, string> },
  gu: { hold: 'રોકેલ', held: 'રોકેલ રકમ (કામ પૂરું થયે ચૂકવાશે)', released: 'છોડેલ રોકેલ રકમ', bill: 'બિલ', statement: 'હિસાબ', no: 'બિલ નં', date: 'તારીખ', ref: 'સંદર્ભ', item: 'વિગત', qty: 'જથ્થો', rate: 'ભાવ', amt: 'રકમ', total: 'બિલ કુલ', pays: 'ચૂકવણી', paid: 'ચૂકવેલ', bal: 'બાકી ચૂકવવાના', done: 'પૂરું ચૂકવાઈ ગયું', billed: 'કુલ બિલ', bills: 'બિલ', modes: { cash: 'રોકડા', bank: 'બેંક', upi: 'UPI', cheque: 'ચેક' } as Record<string, string> },
};
const rs = (n: number) => `₹${(Math.round(n * 100) / 100).toLocaleString('en-IN')}`;
const dmy = (iso: string) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;
const num = (n: number) => String(Math.round(n * 1000) / 1000);

function frame(h: number) {
  const W = 1080;
  const c = document.createElement('canvas');
  c.width = W; c.height = h;
  const p = pen(c);
  p.g.fillStyle = '#F4F5FB'; p.g.fillRect(0, 0, W, h);
  return { c, W, P: 48, ...p };
}
function finish(c: HTMLCanvasElement, W: number, y: number): Page {
  const out = document.createElement('canvas');
  out.width = W; out.height = Math.min(c.height, y);
  out.getContext('2d')!.drawImage(c, 0, 0);
  return { url: out.toDataURL('image/jpeg', 0.9), w: W, h: out.height };
}
function header(f: ReturnType<typeof frame>, site: string, title: string, agency: string) {
  const { W, P, text, box } = f;
  box(0, 0, W, 200, 0, '#4F52B2');
  text(site || 'AvFast', P, 62, 30, 'rgba(255,255,255,0.85)');
  text(title, P, 140, 58, '#FFFFFF', 800);
  box(P, 225, W - P * 2, 100, 20, '#FFFFFF');
  text(agency, P + 28, 292, 46, '#111827', 800, 'left', W - P * 2 - 56);
}
function bigBalance(f: ReturnType<typeof frame>, y: number, bal: number, t: (typeof T)['en']) {
  const { W, P, text, box } = f;
  box(P, y, W - P * 2, 120, 22, bal > 0.009 ? '#B91C1C' : '#047857');
  text(bal > 0.009 ? t.bal : t.done, P + 30, y + 76, 38, '#FFFFFF', 800);
  text(rs(bal), W - P - 30, y + 80, 56, '#FFFFFF', 800, 'right');
  return y + 150;
}

/** One bill: items, payments made against it and what is left. */
export function drawBill(b: Bill, site: string, lang: Lang): Page {
  const t = T[lang];
  const f = frame(1700 + b.lines.length * 70 + b.payments.length * 64 + b.releases.length * 62);
  const { c, W, P, text, box } = f;
  header(f, site, `${t.bill} #${b.bill_no}`, b.agency_name);
  let y = 375;
  text(`${t.date}: ${dmy(b.bill_date)}`, P, y, 30, '#374151', 700);
  if (b.ref_no) text(`${t.ref}: ${b.ref_no}`, W - P, y, 30, '#374151', 700, 'right');
  y += 36;
  const cx = [P + 20, P + 560, P + 760, W - P - 20];
  if (b.bill_kind === 'child' && b.parent_no) { text(lang === 'gu' ? `મુખ્ય બિલ #${b.parent_no} નું પેટા બિલ` : `Child bill of #${b.parent_no}`, P, y + 8, 26, '#7C3AED', 700); y += 40; }
  box(P, y, W - P * 2, 58, 12, '#4F52B2');
  text(t.item, cx[0], y + 40, 26, '#FFFFFF', 700);
  text(t.qty, cx[1], y + 40, 26, '#FFFFFF', 700, 'right');
  text(t.rate, cx[2], y + 40, 26, '#FFFFFF', 700, 'right');
  text(t.amt, cx[3], y + 40, 26, '#FFFFFF', 700, 'right');
  y += 64;
  b.lines.forEach((l, i) => {
    box(P, y, W - P * 2, 62, 10, i % 2 ? '#F9FAFB' : '#FFFFFF');
    text(l.description, cx[0], y + 41, 28, '#111827', 700, 'left', l.qty != null ? 260 : 640);
    if (l.qty != null) text(qtyText(l), cx[1], y + 41, 24, '#374151', 600, 'right', 260);
    if (l.rate != null) text(rs(l.rate), cx[2], y + 41, 26, '#374151', 600, 'right');
    text(rs(l.amount), cx[3], y + 41, 28, '#111827', 800, 'right');
    if (l.hold_pct > 0) { box(cx[0] + 270, y + 14, 110, 34, 8, '#FEF3C7'); text(`${t.hold} ${l.hold_pct}%`, cx[0] + 325, y + 39, 20, '#92400E', 700, 'center'); }
    y += 68;
  });
  box(P, y, W - P * 2, 70, 12, '#EEF0FB', '#C5CBFA');
  text(t.total, cx[0], y + 47, 32, '#3D3F9A', 800);
  text(rs(b.total), cx[3], y + 48, 38, '#3D3F9A', 800, 'right');
  y += 84;
  if (b.hold > 0) {
    box(P, y, W - P * 2, 60, 12, '#FEF3C7', '#FCD34D');
    text(`${t.held}${b.hold_pct > 0 ? ` · ${b.hold_pct}%` : ''}`, cx[0], y + 40, 26, '#92400E', 700, 'left', 640);
    text(`− ${rs(b.hold)}`, cx[3], y + 41, 30, '#92400E', 800, 'right');
    y += 68;
    b.releases.forEach((r) => {
      box(P, y, W - P * 2, 54, 10, '#FFFBEB');
      text(`${t.released} · ${dmy(r.release_date)}${r.pct ? ` · ${r.pct}%` : ''}`, cx[0], y + 37, 24, '#92400E', 600, 'left', 640);
      text(`+ ${rs(r.amount)}`, cx[3], y + 37, 26, '#92400E', 800, 'right');
      y += 60;
    });
  }
  y += 16;
  if (b.note) { text(b.note, P, y, 26, '#6B7280', 600, 'left', W - P * 2); y += 46; }
  if (b.payments.length) {
    y += 20;
    text(t.pays, P, y, 34, '#111827', 800);
    y += 22;
    b.payments.forEach((p, i) => {
      box(P, y, W - P * 2, 56, 10, i % 2 ? '#FFFFFF' : '#ECFDF5');
      text(dmy(p.pay_date), P + 20, y + 38, 28, '#111827', 700);
      text([t.modes[p.mode] ?? p.mode, p.reference].filter(Boolean).join(' · '), P + 280, y + 38, 26, '#6B7280', 600, 'left', 440);
      text(rs(p.amount), W - P - 20, y + 38, 30, '#047857', 800, 'right');
      y += 62;
    });
    box(P, y, W - P * 2, 60, 10, '#D1FAE5');
    text(t.paid, P + 20, y + 41, 30, '#065F46', 800);
    text(rs(b.paid), W - P - 20, y + 42, 32, '#065F46', 800, 'right');
    y += 84;
  }
  y = bigBalance(f, y + 10, b.due_now, t);
  if (b.hold_left > 0.009) { box(P, y - 14, W - P * 2, 64, 16, '#FEF3C7'); text(t.held, P + 30, y + 28, 26, '#92400E', 700, 'left', 640); text(rs(b.hold_left), W - P - 30, y + 30, 32, '#92400E', 800, 'right'); y += 70; }
  text(dmy(new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10)), W / 2, y + 10, 24, '#6B7280', 600, 'center');
  return finish(c, W, y + 50);
}

/** All bills of one agency: each bill with paid / balance, the payments and the total balance. */
export function drawStatement(agency: string, bills: Bill[], site: string, lang: Lang): Page {
  const t = T[lang];
  const pays = bills.flatMap((b) => b.payments.map((p) => ({ ...p, no: b.bill_no }))).sort((a, b) => b.pay_date.localeCompare(a.pay_date)).slice(0, 15);
  const f = frame(1400 + bills.length * 64 + pays.length * 62);
  const { c, W, P, text, box } = f;
  header(f, site, t.statement, agency);
  const billed = bills.reduce((s, b) => s + b.total, 0), paid = bills.reduce((s, b) => s + b.paid, 0), bal = bills.reduce((s, b) => s + b.due_now, 0), held = bills.reduce((s, b) => s + b.hold_left, 0);
  let y = 355;
  const tw = (W - P * 2 - 24) / 2;
  [[t.billed, rs(billed), '#FFFFFF', '#111827'], [t.paid, rs(paid), '#ECFDF5', '#047857']].forEach(([k, v, bg, fg], i) => {
    const x = P + i * (tw + 24);
    box(x, y, tw, 130, 20, bg, '#E5E7EB');
    text(k, x + 26, y + 46, 30, '#374151', 700);
    text(v, x + 26, y + 106, 50, fg, 800);
  });
  y += 170;
  text(t.bills, P, y, 34, '#111827', 800);
  y += 22;
  const cx = [P + 20, P + 200, P + 600, P + 800, W - P - 20];
  box(P, y, W - P * 2, 56, 12, '#4F52B2');
  [[t.no, 0, 'left'], [t.date, 1, 'left'], [t.total, 2, 'right'], [t.paid, 3, 'right'], [t.bal.split(' ')[0], 4, 'right']].forEach(([s, i, a]) => text(String(s), cx[Number(i)], y + 38, 24, '#FFFFFF', 700, a as CanvasTextAlign));
  y += 62;
  [...bills].sort((a, b) => a.bill_date.localeCompare(b.bill_date)).forEach((b, i) => {
    box(P, y, W - P * 2, 56, 10, b.balance > 0.009 ? (i % 2 ? '#FFFFFF' : '#F9FAFB') : '#ECFDF5');
    text(`#${b.bill_no}${b.parent_no ? ` ↳${b.parent_no}` : ''}`, cx[0], y + 38, 26, '#3D3F9A', 800);
    text(dmy(b.bill_date), cx[1], y + 38, 26, '#111827', 600);
    text(rs(b.total), cx[2], y + 38, 26, '#111827', 700, 'right');
    text(rs(b.paid), cx[3], y + 38, 26, '#047857', 700, 'right');
    text(rs(b.balance), cx[4], y + 38, 28, b.balance > 0.009 ? '#B91C1C' : '#047857', 800, 'right');
    y += 62;
  });
  if (pays.length) {
    y += 40;
    text(t.pays, P, y, 34, '#111827', 800);
    y += 22;
    pays.forEach((p, i) => {
      box(P, y, W - P * 2, 54, 10, i % 2 ? '#FFFFFF' : '#ECFDF5');
      text(dmy(p.pay_date), P + 20, y + 37, 26, '#111827', 700);
      text(`#${p.no} · ${t.modes[p.mode] ?? p.mode}${p.reference ? ` · ${p.reference}` : ''}`, P + 260, y + 37, 24, '#6B7280', 600, 'left', 460);
      text(rs(p.amount), W - P - 20, y + 37, 28, '#047857', 800, 'right');
      y += 60;
    });
  }
  y = bigBalance(f, y + 30, bal, t);
  if (held > 0.009) { box(P, y - 14, W - P * 2, 64, 16, '#FEF3C7'); text(t.held, P + 30, y + 28, 26, '#92400E', 700, 'left', 640); text(rs(held), W - P - 30, y + 30, 32, '#92400E', 800, 'right'); y += 70; }
  text(dmy(new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10)), W / 2, y + 10, 24, '#6B7280', 600, 'center');
  return finish(c, W, y + 50);
}

export function billMessage(b: Bill, lang: Lang) {
  return lang === 'gu'
    ? `${b.agency_name} – બિલ #${b.bill_no} (${dmy(b.bill_date)})\nકુલ ₹${b.total} | ચૂકવેલ ₹${b.paid} | બાકી ₹${b.due_now}${b.hold_left > 0 ? ` | રોકેલ ₹${b.hold_left}` : ''}`
    : `${b.agency_name} – Bill #${b.bill_no} (${dmy(b.bill_date)})\nTotal Rs ${b.total} | Paid Rs ${b.paid} | Balance Rs ${b.due_now}${b.hold_left > 0 ? ` | On hold Rs ${b.hold_left}` : ''}`;
}
export function statementMessage(agency: string, bills: Bill[], lang: Lang) {
  const tot = (k: 'total' | 'paid' | 'due_now' | 'hold_left') => Math.round(bills.reduce((s, b) => s + b[k], 0) * 100) / 100;
  return lang === 'gu'
    ? `${agency} – હિસાબ\nકુલ બિલ ₹${tot('total')} | ચૂકવેલ ₹${tot('paid')} | બાકી ₹${tot('due_now')}${tot('hold_left') > 0 ? ` | રોકેલ ₹${tot('hold_left')}` : ''}`
    : `${agency} – Account statement\nBilled Rs ${tot('total')} | Paid Rs ${tot('paid')} | Balance Rs ${tot('due_now')}${tot('hold_left') > 0 ? ` | On hold Rs ${tot('hold_left')}` : ''}`;
}
