/**
 * Ausdruck des Preisspiegels als Excel-Tabelle und PDF (Querformat).
 */
import ExcelJS from 'exceljs';
import type { Leistungsverzeichnis } from '../model.js';
import { formatDecimal } from '../util/decimal.js';
import { preisspiegel, type Preisspiegel } from '../vergabe.js';
import { pdfAusDefinition } from './pdf.js';
import { abcAnalyse } from '../wertung.js';

const PZ: Record<string, string> = { eventualposition: 'E', wahlposition: 'W' };
const num = (v?: string) => (v === undefined ? undefined : Number(v));

export async function exportPreisspiegelXlsx(lv: Leistungsverzeichnis, ps: Preisspiegel = preisspiegel(lv)): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Ausschreibung';
  const ws = wb.addWorksheet('Preisspiegel', {
    views: [{ state: 'frozen', xSplit: 5, ySplit: 6 }],
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  const n = ps.bieter.length;
  ws.getCell('A1').value = `Preisspiegel – ${lv.kenndaten.vorhaben ?? ''}`;
  ws.getCell('A1').font = { bold: true, size: 13 };
  ws.getCell('A2').value = [lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' ');

  // Bieterübersicht
  const kopf = ws.getRow(4);
  kopf.values = ['', '', 'Bieter', '', '', ...ps.bieter.flatMap((b) => [b.name, ''])];
  kopf.font = { bold: true };
  const rang = ws.getRow(5);
  rang.values = ['', '', 'Rang / Netto nach Nachlass', '', '', ...ps.bieter.flatMap((b) => [b.rang ? `${b.rang}.` : b.ausgeschieden ? 'ausgeschieden' : 'unvollständig', num(b.netto)])];
  const h = ws.getRow(6);
  h.values = ['Pos.-Nr.', 'PZ', 'Kurztext', 'Menge', 'EH', ...ps.bieter.flatMap(() => ['EP', 'GB']), 'Median EP'];
  h.font = { bold: true };
  h.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5E7EB' } }; });
  ws.columns = [{ width: 11 }, { width: 4 }, { width: 45 }, { width: 10 }, { width: 6 }, ...ps.bieter.flatMap(() => [{ width: 11 }, { width: 13 }]), { width: 11 }];
  for (let i = 0; i < n; i++) ws.mergeCells(4, 6 + 2 * i, 4, 7 + 2 * i);

  for (const z of ps.zeilen) {
    const row = ws.addRow([z.schluessel, PZ[z.positionsart ?? ''] ?? '', z.stichwort, num(z.menge), z.einheit,
      ...z.zellen.flatMap((c): (string | number | undefined)[] => (c.nichtAngeboten ? ['n.a.', ''] : [num(c.ep), num(c.gb)])), num(z.median)]);
    z.zellen.forEach((c, i) => {
      const ep = row.getCell(6 + 2 * i);
      ep.numFmt = '#,##0.00';
      row.getCell(7 + 2 * i).numFmt = '#,##0.00';
      if (c.billigst) ep.font = { bold: true, color: { argb: 'FF166534' } };
      if (c.auffaellig) {
        ep.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: c.auffaellig === 'niedrig' || c.auffaellig === 'null' ? 'FFFDE68A' : 'FFFECACA' } };
        ep.note = `Abweichung vom Median: ${c.abweichung ?? '–'} %`;
      }
    });
    if (!z.zaehlt) row.font = { italic: true, color: { argb: 'FF6B7280' } };
    row.getCell(4).numFmt = '#,##0.00';
    row.getCell(6 + 2 * n).numFmt = '#,##0.00';
  }
  ws.addRow([]);
  for (const l of ps.lgSummen) {
    const r = ws.addRow(['', '', `Summe LG ${l.nr} ${l.ueberschrift}`, '', '', ...l.summen.flatMap((s) => ['', num(s)])]);
    r.font = { bold: true };
    l.summen.forEach((_, i) => { r.getCell(7 + 2 * i).numFmt = '#,##0.00'; });
  }
  const zeile = (titel: string, werte: (number | string | undefined)[]) => {
    const r = ws.addRow(['', '', titel, '', '', ...werte.flatMap((w) => ['', w])]);
    r.font = { bold: true };
    werte.forEach((_, i) => { r.getCell(7 + 2 * i).numFmt = '#,##0.00'; });
  };
  zeile('Summe netto', ps.bieter.map((b) => num(b.summe)));
  zeile('Nachlässe', ps.bieter.map((b) => (b.nachlassProzent === '0' ? '–' : b.nachlassProzent)));
  zeile('Nachlass-Betrag', ps.bieter.map((b) => num(b.nachlass)));
  zeile('Gesamtpreis netto', ps.bieter.map((b) => num(b.netto)));
  zeile('Differenz zum Billigstbieter', ps.bieter.map((b) => num(b.differenzZumBesten)));
  ws.addRow([]);
  ws.addRow(['', '', `Auffällig: Einheitspreis weicht mehr als ${formatDecimal(ps.grenzeProzent, 0)} % vom Median ab (rot = höher, gelb = niedriger oder 0).`]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Preisspiegel nach LG-Summen: je LG Lohn, Sonstiges, Summe und Differenz zum Vergleichsangebot */
export async function exportPreisspiegelLgPdf(lv: Leistungsverzeichnis, ps: Preisspiegel = preisspiegel(lv)): Promise<Buffer> {
  const f = (v?: string) => (v === undefined ? '' : formatDecimal(v));
  const ref = ps.referenz;
  const diff = (werte: string[], i: number) => {
    if (ref === undefined) return '';
    const r = Number(werte[ref]);
    if (!r) return '';
    return `${formatDecimal(String(((Number(werte[i]) - r) / r) * 100), 2)} %`;
  };
  const kopf = [{ text: '', border: [false, false, false, true] }, ...ps.bieter.map((b, i) => ({
    text: `${b.rang ? `${b.rang}. ` : ''}${b.name}${i === ref ? ' (Vergleich)' : ''}${b.ausgeschieden ? ' (ausgeschieden)' : ''}`, bold: true, alignment: 'center', colSpan: 2,
  })).flatMap((k) => [k, {}])];
  const body: unknown[][] = [kopf];
  const block = (titel: string, lohn: string[], sonst: string[], nachlass: string[], summe: string[]) => {
    body.push([{ text: titel, bold: true, colSpan: 1 + 2 * ps.bieter.length, fillColor: '#f3f4f6' }, ...Array(2 * ps.bieter.length).fill({})]);
    body.push(['Lohn', ...lohn.flatMap((x) => [{ text: f(x), alignment: 'right' }, ''])]);
    body.push(['Sonstiges', ...sonst.flatMap((x) => [{ text: f(x), alignment: 'right' }, ''])]);
    if (nachlass.some((x) => Number(x) !== 0)) body.push(['Nachlass', ...nachlass.flatMap((x) => [{ text: f(x), alignment: 'right' }, ''])]);
    body.push([{ text: 'Summe / Differenz', bold: true }, ...summe.flatMap((x, i) => [
      { text: f(x), alignment: 'right', bold: true, color: ps.bieter[i]?.rang === 1 ? '#166534' : undefined },
      { text: diff(summe, i), alignment: 'right', fontSize: 7 },
    ])]);
  };
  for (const l of ps.lgSummen) {
    const netto = l.summen.map((s, i) => String((Number(s) + Number(l.nachlaesse[i])).toFixed(2)));
    block(`LG ${l.nr} ${l.ueberschrift}`, l.lohn, l.sonstiges, l.nachlaesse, netto);
  }
  const sumUeber = (k: 'lohn' | 'sonstiges') => ps.bieter.map((_, i) => ps.lgSummen.reduce((a, l) => a + Number(l[k][i]), 0).toFixed(2));
  block('Summe LV (Nachlässe eingerechnet)', sumUeber('lohn'), sumUeber('sonstiges'), ps.bieter.map((b) => b.nachlass), ps.bieter.map((b) => b.netto));
  return pdfAusDefinition({
    pageSize: 'A4',
    pageOrientation: 'landscape',
    pageMargins: [30, 40, 30, 35],
    header: { text: `Preisspiegel nach LG-Summen – ${lv.kenndaten.vorhaben ?? ''} – ${[lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' ')}`, margin: [30, 15, 30, 0], fontSize: 9 },
    footer: (current: number, total: number) => ({ text: `Seite ${current} von ${total}`, alignment: 'right', fontSize: 8, margin: [30, 10, 30, 0] }),
    content: [
      { table: { headerRows: 1, widths: [110, ...ps.bieter.flatMap(() => ['*', 38])], body }, layout: { hLineWidth: () => 0.3, vLineWidth: () => 0, hLineColor: () => '#d1d5db' } },
      { text: `Alle Preise in EUR ohne USt. Differenz in % zum Vergleichsangebot${ref !== undefined ? ` (${ps.bieter[ref]!.name})` : ''}. Grün = Billigstbieter.`, fontSize: 7, margin: [0, 8, 0, 0] },
    ],
    defaultStyle: { font: 'Roboto', fontSize: 8 },
  });
}

export async function exportPreisspiegelPdf(lv: Leistungsverzeichnis, ps: Preisspiegel = preisspiegel(lv)): Promise<Buffer> {
  const f = (v?: string) => (v === undefined ? '' : formatDecimal(v));
  const bieterKopf = ps.bieter.map((b) => ({ text: `${b.rang ? `${b.rang}. ` : ''}${b.name}`, bold: true, alignment: 'center', colSpan: 2 }));
  const body: unknown[][] = [
    [{ text: 'Pos.-Nr.', bold: true }, { text: 'Kurztext', bold: true }, { text: 'Menge', bold: true }, ...bieterKopf.flatMap((k) => [k, {}])],
    ['', '', '', ...ps.bieter.flatMap(() => [{ text: 'EP', bold: true, alignment: 'right' }, { text: 'GB', bold: true, alignment: 'right' }])],
  ];
  for (const z of ps.zeilen) {
    body.push([
      { text: `${z.schluessel}${PZ[z.positionsart ?? ''] ? ` ${PZ[z.positionsart ?? '']}` : ''}`, fontSize: 7 },
      { text: z.stichwort, fontSize: 7 },
      { text: `${f(z.menge)} ${z.einheit ?? ''}`, fontSize: 7, alignment: 'right' },
      ...z.zellen.flatMap((c): Record<string, unknown>[] => c.nichtAngeboten
        ? [{ text: 'n. a.', fontSize: 7, colSpan: 2, alignment: 'center' }, {}]
        : [
          { text: f(c.ep), fontSize: 7, alignment: 'right', bold: c.billigst, fillColor: c.auffaellig ? (c.auffaellig === 'hoch' ? '#fecaca' : '#fde68a') : undefined },
          { text: f(c.gb), fontSize: 7, alignment: 'right', color: z.zaehlt ? undefined : '#6b7280' },
        ]),
    ]);
  }
  const summe = (titel: string, werte: string[]) =>
    body.push([{ text: titel, bold: true, colSpan: 3 }, {}, {}, ...werte.flatMap((w) => [{ text: w, bold: true, alignment: 'right', colSpan: 2 }, {}])]);
  for (const l of ps.lgSummen) summe(`Summe LG ${l.nr} ${l.ueberschrift}`, l.summen.map(f));
  summe('Summe netto', ps.bieter.map((b) => f(b.summe)));
  summe('Nachlass', ps.bieter.map((b) => `${b.nachlassProzent === '0' ? '' : `${b.nachlassProzent} = `}${f(b.nachlass)}`));
  summe('Gesamtpreis netto', ps.bieter.map((b) => f(b.netto)));
  summe('Differenz zum Billigstbieter', ps.bieter.map((b) => (b.differenzZumBesten !== undefined ? `${f(b.differenzZumBesten)} (${formatDecimal(b.differenzProzent, 1)} %)` : b.ausgeschieden ? 'ausgeschieden' : 'unvollständig')));

  return pdfAusDefinition({
    pageSize: 'A4',
    pageOrientation: 'landscape',
    pageMargins: [30, 40, 30, 35],
    header: { text: `Preisspiegel – ${lv.kenndaten.vorhaben ?? ''} – ${[lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' ')}`, margin: [30, 15, 30, 0], fontSize: 9 },
    footer: (current: number, total: number) => ({ text: `Seite ${current} von ${total}`, alignment: 'right', fontSize: 8, margin: [30, 10, 30, 0] }),
    content: [
      {
        table: { headerRows: 2, widths: [48, '*', 50, ...ps.bieter.flatMap(() => [42, 52])], body },
        layout: { hLineWidth: () => 0.3, vLineWidth: () => 0.3, hLineColor: () => '#d1d5db', vLineColor: () => '#d1d5db' },
      },
      { text: `Fett = billigster Einheitspreis. Markiert = Abweichung vom Median über ${formatDecimal(ps.grenzeProzent, 0)} % (rot höher, gelb niedriger) oder Preis 0.`, fontSize: 7, margin: [0, 8, 0, 0] },
    ],
    defaultStyle: { font: 'Roboto', fontSize: 8 },
  });
}

/** ABC-Analyse als Excel: Positionen nach Positionspreis absteigend mit Anteil und Klasse */
export async function exportAbcXlsx(lv: Leistungsverzeichnis, optionen: Parameters<typeof abcAnalyse>[1] = {}): Promise<Buffer> {
  const abc = abcAnalyse(lv, optionen);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('ABC-Analyse', { views: [{ state: 'frozen', ySplit: 3 }] });
  ws.addRow([`ABC-Analyse – ${[lv.kenndaten.vorhaben, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' – ')}`]).font = { bold: true, size: 13 };
  ws.addRow([`${abc.quelle}; A bis ${abc.grenzen.a.replace('.', ',')} %, B bis ${abc.grenzen.b.replace('.', ',')} % der Summe`]);
  const kopf = ws.addRow(['Klasse', 'Pos.-Nr.', 'Kurztext', 'Menge', 'EH', 'EP', 'Positionspreis', 'Anteil %', 'kumuliert %']);
  kopf.font = { bold: true };
  ws.columns = [{ width: 7 }, { width: 13 }, { width: 46 }, { width: 12 }, { width: 6 }, { width: 12 }, { width: 15 }, { width: 10 }, { width: 11 }];
  for (const z of abc.zeilen) {
    ws.addRow([z.klasse, z.schluessel, z.stichwort, Number(z.menge ?? 0), z.einheit, Number(z.ep), Number(z.gb), Number(z.anteil), Number(z.kumuliert)]);
  }
  ws.addRow([]);
  for (const k of ['A', 'B', 'C'] as const) ws.addRow([k, `${abc.klassen[k].anzahl} Positionen`, '', '', '', '', Number(abc.klassen[k].summe), Number(abc.klassen[k].anteil)]).font = { bold: true };
  ws.addRow(['', 'Summe', '', '', '', '', Number(abc.summe), 100]).font = { bold: true };
  for (const c of [4]) ws.getColumn(c).numFmt = '#,##0.000';
  for (const c of [6, 7, 8, 9]) ws.getColumn(c).numFmt = '#,##0.00';
  return Buffer.from(await wb.xlsx.writeBuffer());
}
