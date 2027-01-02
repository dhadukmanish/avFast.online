import { downloadBlob, makeXlsxBook, type Cell, type Sheet } from './xlsx';
import type { Bill } from './billChallan';

const r2 = (n: number) => Math.round(n * 100) / 100;
const dmy = (iso: string) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;
const MODES: Record<string, string> = { cash: 'Cash', bank: 'Bank / NEFT', upi: 'UPI', cheque: 'Cheque' };
const H = (xs: string[]): Cell[] => xs.map((v) => ({ v, s: 'head' as const }));
const sum = (bs: Bill[], k: 'total' | 'hold' | 'released' | 'paid' | 'balance' | 'hold_left' | 'due_now') => r2(bs.reduce((s, b) => s + b[k], 0));

/** Bills & pay to Excel: a Summary sheet (one line per agency) and one sheet per agency (bills with items, then payments). */
export function exportBillsExcel(bills: Bill[], site: string) {
  const byAgency = new Map<string, Bill[]>();
  for (const b of [...bills].sort((x, y) => x.bill_date.localeCompare(y.bill_date) || x.bill_no - y.bill_no)) {
    byAgency.set(b.agency_name, [...(byAgency.get(b.agency_name) ?? []), b]);
  }
  const agencies = [...byAgency.keys()].sort((a, b) => a.localeCompare(b));

  // Summary
  const sRows: Cell[][] = [H(['Sr. No.', 'Agency', 'Bills', 'Billed', 'Hold', 'Hold released', 'Paid', 'Balance', 'On hold', 'Pay now'])];
  agencies.forEach((a, i) => {
    const bs = byAgency.get(a)!;
    sRows.push([{ v: i + 1, s: 'num' }, { v: a, s: 'text' }, { v: bs.length, s: 'num' }, { v: sum(bs, 'total'), s: 'money' }, { v: sum(bs, 'hold'), s: 'money' }, { v: sum(bs, 'released'), s: 'money' },
      { v: sum(bs, 'paid'), s: 'money' }, { v: sum(bs, 'balance'), s: 'money' }, { v: sum(bs, 'hold_left'), s: 'money' }, { v: sum(bs, 'due_now'), s: 'money' }]);
  });
  sRows.push([{ v: '', s: 'total' }, { v: `Total (${agencies.length})`, s: 'total' }, { v: bills.length, s: 'total' }, ...(['total', 'hold', 'released', 'paid', 'balance', 'hold_left', 'due_now'] as const).map((k) => ({ v: sum(bills, k), s: 'totalMoney' as const }))]);
  const sheets: Sheet[] = [{ name: 'Summary', rows: sRows, widths: [7, 32, 7, 14, 12, 13, 14, 14, 12, 14], freeze: { rows: 1, cols: 2 } }];

  // One sheet per agency
  for (const a of agencies) {
    const bs = byAgency.get(a)!;
    const rows: Cell[][] = [[{ v: `${a} — bills`, s: 'total' }]];
    rows.push(H(['Bill #', 'Type', 'Date', 'Their ref', 'Item / work', 'Qty 1', 'Unit 1', 'Qty 2', 'Unit 2', 'Rate', 'Amount', 'Hold %', 'Bill total', 'Hold', 'Released', 'Paid', 'Pay now', 'On hold']));
    for (const b of bs) {
      const type = b.bill_kind === 'child' ? (b.parent_no ? `Child of #${b.parent_no}` : 'Child (not linked)') : 'Parent';
      const lines = b.lines.length ? b.lines : [{ description: '', qty: null, unit: null, qty2: null, unit2: null, rate: null, hold_pct: 0, amount: 0 }];
      lines.forEach((l, i) => {
        const first = i === 0;
        rows.push([
          { v: first ? `#${b.bill_no}` : '', s: 'num' }, { v: first ? type : '', s: 'text' }, { v: first ? dmy(b.bill_date) : '', s: 'num' }, { v: first ? b.ref_no ?? '' : '', s: 'text' },
          { v: l.description, s: 'wrap' }, { v: l.qty, s: 'num' }, { v: l.unit ?? '', s: 'text' }, { v: l.qty2, s: 'num' }, { v: l.unit2 ?? '', s: 'text' },
          { v: l.rate, s: 'money' }, { v: l.amount, s: 'money' }, { v: l.hold_pct || null, s: 'num' },
          ...(first
            ? [{ v: b.total, s: 'money' as const }, { v: b.hold || null, s: 'money' as const }, { v: b.released || null, s: 'money' as const }, { v: b.paid, s: 'money' as const }, { v: b.due_now, s: 'money' as const }, { v: b.hold_left || null, s: 'money' as const }]
            : []),
        ]);
      });
      if (b.hold_pct > 0) rows.push([{ v: '', s: 'num' }, { v: '', s: 'text' }, { v: '', s: 'num' }, { v: '', s: 'text' }, { v: `Bill hold ${b.hold_pct}% (on the amount left after line holds)`, s: 'amber' }]);
      if (b.note) rows.push([{ v: '', s: 'num' }, { v: '', s: 'text' }, { v: '', s: 'num' }, { v: '', s: 'text' }, { v: `Note: ${b.note}`, s: 'wrap' }]);
    }
    rows.push([{ v: 'Total', s: 'total' }, { v: `${bs.length} bill(s)`, s: 'total' }, ...Array.from({ length: 10 }, () => ({ v: '', s: 'total' as const })),
      ...(['total', 'hold', 'released', 'paid', 'due_now', 'hold_left'] as const).map((k) => ({ v: sum(bs, k), s: 'totalMoney' as const }))]);

    const pays = bs.flatMap((b) => b.payments.map((p) => ({ ...p, no: b.bill_no }))).sort((x, y) => x.pay_date.localeCompare(y.pay_date));
    rows.push([], [{ v: `${a} — payments`, s: 'total' }], H(['Date', 'Bill #', 'Mode', 'Reference', 'Amount']));
    if (!pays.length) rows.push([{ v: 'No payment yet', s: 'text' }]);
    for (const p of pays) rows.push([{ v: dmy(p.pay_date), s: 'num' }, { v: `#${p.no}`, s: 'num' }, { v: MODES[p.mode] ?? p.mode, s: 'text' }, { v: p.reference ?? '', s: 'text' }, { v: p.amount, s: 'money' }]);
    rows.push([{ v: 'Total paid', s: 'total' }, { v: '', s: 'total' }, { v: '', s: 'total' }, { v: '', s: 'total' }, { v: r2(pays.reduce((s, p) => s + p.amount, 0)), s: 'totalMoney' }]);

    const rels = bs.flatMap((b) => (b.releases ?? []).map((r) => ({ ...r, no: b.bill_no })));
    if (rels.length) {
      rows.push([], [{ v: `${a} — hold released`, s: 'total' }], H(['Date', 'Bill #', '% of hold', 'Note', 'Amount']));
      for (const r of rels) rows.push([{ v: dmy(r.release_date), s: 'num' }, { v: `#${r.no}`, s: 'num' }, { v: r.pct, s: 'num' }, { v: r.note ?? '', s: 'text' }, { v: r.amount, s: 'money' }]);
    }
    sheets.push({ name: a, rows, widths: [9, 16, 11, 12, 42, 8, 12, 8, 12, 11, 13, 8, 13, 11, 11, 13, 13, 11], freeze: { rows: 2, cols: 0 } });
  }
  const base = (site || 'bills').replace(/[^A-Za-z0-9 _-]/g, '').trim() || 'bills';
  downloadBlob(makeXlsxBook(sheets), `${base} bills ${new Date().toISOString().slice(0, 10)}.xlsx`);
}
