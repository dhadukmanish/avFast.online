/**
 * Worker hisab slip as a picture (for WhatsApp): big Gujarati words, big numbers, a month calendar with ✓ / ✗,
 * the money given and what is still to come. Drawn on a canvas, no extra packages.
 */
export type SlipDay = { date: string; hours: number; kind: 'full' | 'short' | 'noout' | 'miss' | 'absent' | 'set' | 'future' };
export type SlipPay = { date: string; amount: number; forMonth: string };
export type SlipData = {
  site: string; name: string; pin: string | null; agency: string; rate: string;
  monthLabel: string; present: number; payDays: number; hours: number;
  earned: number; paid: number; balance: number; totalBalance: number;
  days: SlipDay[]; pays: SlipPay[]; dayHours: number;
};

const GU_MON = ['જાન્યુઆરી', 'ફેબ્રુઆરી', 'માર્ચ', 'એપ્રિલ', 'મે', 'જૂન', 'જુલાઈ', 'ઓગસ્ટ', 'સપ્ટેમ્બર', 'ઓક્ટોબર', 'નવેમ્બર', 'ડિસેમ્બર'];
const GU_WD = ['રવિ', 'સોમ', 'મંગળ', 'બુધ', 'ગુરુ', 'શુક્ર', 'શનિ'];
export const guMonth = (iso: string) => `${GU_MON[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const FONT = '"Noto Sans Gujarati", "Nirmala UI", "Shruti", "Segoe UI", Arial, sans-serif';
const rs = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const dmy = (iso: string) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;

export function drawSlip(d: SlipData): string { return drawSlipPage(d).url; }

export function drawSlipPage(d: SlipData): { url: string; w: number; h: number } {
  const W = 1080, P = 48;
  const weeks = Math.ceil((new Date(`${d.days[0]?.date ?? '2026-01-01'}T00:00:00`).getDay() + d.days.length) / 7);
  const cell = Math.floor((W - P * 2) / 7);
  const payRows = Math.min(d.pays.length, 6);
  const H = 1400 + weeks * cell + payRows * 62; // drawn tall, cut to the real height at the end
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const text = (s: string, x: number, y: number, size: number, color: string, weight = 600, align: CanvasTextAlign = 'left') => {
    g.font = `${weight} ${size}px ${FONT}`; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'alphabetic'; g.fillText(s, x, y);
  };
  const box = (x: number, y: number, w: number, h: number, r: number, fill: string, stroke?: string) => {
    g.beginPath(); g.roundRect(x, y, w, h, r); g.fillStyle = fill; g.fill();
    if (stroke) { g.lineWidth = 3; g.strokeStyle = stroke; g.stroke(); }
  };

  // Page
  g.fillStyle = '#F4F5FB'; g.fillRect(0, 0, W, H);
  // Header
  box(0, 0, W, 250, 0, '#4F52B2');
  text(d.site || 'AvFast', P, 70, 34, 'rgba(255,255,255,0.85)', 600);
  text('પગાર અને હાજરી હિસાબ', P, 135, 54, '#FFFFFF', 800);
  text(d.monthLabel, P, 205, 44, '#FDE68A', 800);
  // Worker
  let y = 280;
  box(P, y, W - P * 2, 150, 24, '#FFFFFF');
  if (d.pin) { box(P + 28, y + 30, 120, 90, 18, '#1F2937'); text(d.pin, P + 88, y + 92, 52, '#FFFFFF', 800, 'center'); }
  const nx = d.pin ? P + 175 : P + 32;
  text(d.name, nx, y + 75, 56, '#111827', 800);
  text(`${d.agency}  ·  ${d.rate}`, nx, y + 125, 32, '#4B5563', 600);
  // Four big tiles
  y += 180;
  const tw = (W - P * 2 - 24) / 2, th = 150;
  const tiles: [string, string, string, string][] = [
    ['હાજર દિવસ', String(d.present), '#ECFDF5', '#047857'],
    ['કમાણી', rs(d.earned), '#FFFFFF', '#111827'],
    ['મળેલ પૈસા', rs(d.paid), '#ECFDF5', '#047857'],
    ['આ મહિને બાકી', rs(d.balance), d.balance > 0 ? '#FEF2F2' : '#ECFDF5', d.balance > 0 ? '#B91C1C' : '#047857'],
  ];
  tiles.forEach(([k, v, bg, fg], i) => {
    const x = P + (i % 2) * (tw + 24), yy = y + Math.floor(i / 2) * (th + 20);
    box(x, yy, tw, th, 22, bg, '#E5E7EB');
    text(k, x + 30, yy + 52, 34, '#374151', 700);
    text(v, x + 30, yy + 122, 64, fg, 800);
  });
  y += th * 2 + 20 + 40;
  text(`કામના કલાક ${Math.round(d.hours * 10) / 10}  ·  પગાર દિવસ ${Math.round(d.payDays * 100) / 100} (${d.dayHours} કલાક = 1 દિવસ)`, P, y, 30, '#4B5563', 600);
  // Calendar
  y += 30;
  GU_WD.forEach((wd, i) => text(wd, P + i * cell + cell / 2, y + 36, 28, i === 0 ? '#B45309' : '#374151', 700, 'center'));
  y += 56;
  const first = new Date(`${d.days[0]?.date}T00:00:00`).getDay();
  const ch = cell - 14;
  d.days.forEach((day, i) => {
    const pos = first + i, col = pos % 7, row = Math.floor(pos / 7);
    const x = P + col * cell + 5, yy = y + row * ch;
    const k = day.kind;
    const [bg, fg, mark] = k === 'future' ? ['#F3F4F6', '#9CA3AF', '']
      : k === 'absent' ? ['#FEE2E2', '#B91C1C', '✗']
      : k === 'full' || k === 'set' ? ['#D1FAE5', '#047857', '✓']
      : k === 'short' ? ['#FEF3C7', '#92400E', '']
      : ['#FFEDD5', '#9A3412', '!'];
    box(x, yy, cell - 10, ch - 10, 14, bg);
    text(String(Number(day.date.slice(8))), x + 14, yy + 34, 26, '#374151', 700);
    // Fewer hours: the hours themselves, big, on an amber day.
    if (k === 'short' && day.hours > 0) text(`${Math.round(day.hours * 10) / 10}h`, x + (cell - 10) / 2, yy + ch - 34, 38, fg, 800, 'center');
    else if (mark) text(mark, x + (cell - 10) / 2, yy + ch - 34, 46, fg, 800, 'center');
    if (day.hours > 0 && k !== 'full' && k !== 'short') text(`${Math.round(day.hours * 10) / 10}h`, x + cell - 22, yy + 34, 20, fg, 700, 'right');
  });
  y += weeks * ch + 10;
  // Legend
  const lg: [string, string, string][] = [['✓', 'પૂરો દિવસ', '#047857'], ['6h', 'ઓછા કલાક', '#92400E'], ['!', 'OUT નથી', '#9A3412'], ['✗', 'ગેરહાજર', '#B91C1C']];
  lg.forEach(([m, t, col], i) => { const x = P + i * ((W - P * 2) / 4); text(m, x, y + 34, m.length > 1 ? 28 : 36, col, 800); text(t, x + (m.length > 1 ? 52 : 40), y + 32, 26, '#374151', 600); });
  y += 80;
  // Payments
  if (payRows) {
    text('મળેલ પૈસા (તારીખ પ્રમાણે)', P, y + 40, 36, '#111827', 800);
    y += 62;
    d.pays.slice(0, 6).forEach((p, i) => {
      box(P, y + i * 62, W - P * 2, 54, 14, i % 2 ? '#FFFFFF' : '#F9FAFB');
      text(dmy(p.date), P + 24, y + i * 62 + 38, 30, '#111827', 700);
      text(p.forMonth, P + 290, y + i * 62 + 38, 28, '#6B7280', 600);
      text(rs(p.amount), W - P - 24, y + i * 62 + 38, 32, '#047857', 800, 'right');
    });
    y += payRows * 62 + 24;
  }
  // Total still to come
  box(P, y, W - P * 2, 120, 24, d.totalBalance > 0 ? '#B91C1C' : '#047857');
  text(d.totalBalance > 0 ? 'કુલ બાકી પૈસા' : 'બધો હિસાબ પૂરો', P + 32, y + 76, 44, '#FFFFFF', 800);
  text(rs(d.totalBalance), W - P - 32, y + 80, 60, '#FFFFFF', 800, 'right');
  text(`તારીખ ${dmy(new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10))}  ·  કોઈ ભૂલ લાગે તો સુપરવાઈઝરને કહો`, W / 2, y + 160, 24, '#6B7280', 600, 'center');
  const out = document.createElement('canvas');
  out.width = W; out.height = Math.min(H, y + 190);
  out.getContext('2d')!.drawImage(c, 0, 0);
  return { url: out.toDataURL('image/jpeg', 0.9), w: W, h: out.height };
}
