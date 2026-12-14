/**
 * Ausgaben der LV-Werkzeuge: Mengendifferenzen (LV-Vergleich), Übersetzungstabelle, Topzuordnung,
 * Stoffgruppen und Nachtragshistorie.
 */
import ExcelJS from 'exceljs';
import { allePositionen } from '../lv-ops.js';
import type { Leistungsverzeichnis } from '../model.js';
import { nachtragssumme } from '../abrechnung.js';
import { lvVergleichen, stoffgruppenAuswertung, topAuswertung, uebersetzungsTabelle, type UebersetzungsZeile } from '../lv-werkzeuge.js';
import { formatDecimal } from '../util/decimal.js';
import { positionsSchluessel } from '../vergabe.js';
import { pdfAusDefinition } from './pdf.js';

const XLSX_TYP = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export { XLSX_TYP };
const n = (v?: string) => (v === undefined ? null : Number(v));
const f2 = (v?: string) => (v === undefined ? '' : formatDecimal(v, 2));
const f3 = (v?: string) => (v === undefined ? '' : formatDecimal(v, 3));
const titel = (lv: Leistungsverzeichnis) => [lv.kenndaten.vorhaben, [lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' ')].filter(Boolean).join(' – ');
const ART = { neu: 'neu', entfallen: 'entfallen', geaendert: 'geändert' } as const;

export async function exportLvVergleichXlsx(alt: Leistungsverzeichnis, neu: Leistungsverzeichnis): Promise<Buffer> {
  const v = lvVergleichen(alt, neu);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Mengendifferenzen', { views: [{ state: 'frozen', ySplit: 3 }] });
  ws.addRow([`LV-Vergleich: ${titel(alt)} → ${titel(neu)}`]).font = { bold: true, size: 13 };
  ws.addRow([`Summe alt ${f2(v.summeAlt)} €, neu ${f2(v.summeNeu)} €`]);
  ws.addRow(['Pos.-Nr.', 'Kurztext', 'EH', 'Änderung', 'Menge alt', 'Menge neu', 'Differenz', 'EP alt', 'EP neu', 'Betrag alt', 'Betrag neu', 'Differenz €', 'Text geändert']).font = { bold: true };
  ws.columns = [{ width: 13 }, { width: 42 }, { width: 6 }, { width: 10 }, ...Array(8).fill({ width: 13 }), { width: 10 }];
  for (const z of v.zeilen) ws.addRow([z.key, z.stichwort, z.einheit, ART[z.art], n(z.mengeAlt), n(z.mengeNeu), n(z.mengeDifferenz), n(z.epAlt), n(z.epNeu), n(z.gbAlt), n(z.gbNeu), n(z.gbDifferenz), z.textGeaendert ? 'ja' : '']);
  for (const c of [5, 6, 7]) ws.getColumn(c).numFmt = '#,##0.000';
  for (const c of [8, 9, 10, 11, 12]) ws.getColumn(c).numFmt = '#,##0.00';
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function exportLvVergleichPdf(alt: Leistungsverzeichnis, neu: Leistungsverzeichnis): Promise<Buffer> {
  const v = lvVergleichen(alt, neu);
  const kopf = ['Pos.-Nr.', 'Kurztext', 'EH', 'Menge alt', 'Menge neu', 'Differenz', 'Betrag alt', 'Betrag neu', 'Differenz €'];
  const body: unknown[][] = [kopf.map((t, i) => ({ text: t, bold: true, alignment: i > 2 ? 'right' : 'left', fontSize: 8 }))];
  for (const z of v.zeilen) {
    body.push([
      { text: z.key, fontSize: 8 }, { text: `${z.stichwort}${z.art !== 'geaendert' ? ` (${ART[z.art]})` : ''}${z.textGeaendert ? ' (Text geändert)' : ''}`, fontSize: 8 }, { text: z.einheit ?? '', fontSize: 8 },
      ...[f3(z.mengeAlt), f3(z.mengeNeu), f3(z.mengeDifferenz), f2(z.gbAlt), f2(z.gbNeu), f2(z.gbDifferenz)].map((t, i) => ({ text: t, alignment: 'right', fontSize: 8, color: (i === 2 || i === 5) && t.startsWith('-') ? '#b91c1c' : undefined })),
    ]);
  }
  body.push([{ text: 'Summe', bold: true, colSpan: 6 }, {}, {}, {}, {}, {}, { text: f2(v.summeAlt), alignment: 'right', bold: true }, { text: f2(v.summeNeu), alignment: 'right', bold: true }, { text: f2(String((Number(v.summeNeu) - Number(v.summeAlt)).toFixed(2))), alignment: 'right', bold: true }]);
  return pdfAusDefinition({
    pageSize: 'A4', pageOrientation: 'landscape', pageMargins: [30, 40, 30, 40],
    footer: (c: number, t: number) => ({ text: `Seite ${c} von ${t}`, alignment: 'right', fontSize: 8, margin: [30, 10, 30, 0] }),
    content: [
      { text: 'Mengendifferenzen', fontSize: 15, bold: true },
      { text: `${titel(alt)}  →  ${titel(neu)}`, color: '#6b7280', margin: [0, 2, 0, 10] },
      v.zeilen.length ? { table: { headerRows: 1, widths: [55, '*', 25, 60, 60, 60, 65, 65, 65], body }, layout: 'lightHorizontalLines' } : { text: 'Keine Unterschiede.', italics: true },
    ],
    defaultStyle: { font: 'Roboto', fontSize: 9 },
  });
}

export async function exportUebersetzungXlsx(lv: Leistungsverzeichnis): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Übersetzung', { views: [{ state: 'frozen', ySplit: 1, xSplit: 1 }] });
  const sprache = lv.zweitsprache ?? 'Zweitsprache';
  ws.addRow(['Schlüssel', 'Stichwort', 'Langtext', `Stichwort (${sprache})`, `Langtext (${sprache})`]).font = { bold: true };
  ws.columns = [{ width: 14 }, { width: 40 }, { width: 70 }, { width: 40 }, { width: 70 }];
  for (const z of uebersetzungsTabelle(lv)) {
    const r = ws.addRow([z.key, z.stichwort, z.langtext, z.stichwortZweit ?? '', z.langtextZweit ?? '']);
    r.alignment = { wrapText: true, vertical: 'top' };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Liest eine ausgefüllte Übersetzungstabelle (Spalten wie beim Export) */
export async function uebersetzungAusXlsx(daten: Uint8Array): Promise<Pick<UebersetzungsZeile, 'key' | 'stichwortZweit' | 'langtextZweit'>[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(daten as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('Die Datei enthält kein Tabellenblatt.');
  const text = (v: ExcelJS.CellValue) => {
    if (v && typeof v === 'object' && 'richText' in v) return v.richText.map((t) => t.text).join('');
    return v === null || v === undefined ? '' : String(v);
  };
  const out: Pick<UebersetzungsZeile, 'key' | 'stichwortZweit' | 'langtextZweit'>[] = [];
  ws.eachRow((row, i) => {
    if (i === 1) return;
    const key = text(row.getCell(1).value).trim();
    if (key) out.push({ key, stichwortZweit: text(row.getCell(4).value) || undefined, langtextZweit: text(row.getCell(5).value) || undefined });
  });
  return out;
}

export async function exportTopsXlsx(lv: Leistungsverzeichnis): Promise<Buffer> {
  const t = topAuswertung(lv);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Topzuordnung', { views: [{ state: 'frozen', ySplit: 2, xSplit: 2 }] });
  ws.addRow([`Topzuordnung – ${titel(lv)}`]).font = { bold: true, size: 13 };
  ws.addRow(['Pos.-Nr.', 'Kurztext', 'EH', 'EP', 'Menge', ...t.tops, 'nicht zugeordnet']).font = { bold: true };
  ws.columns = [{ width: 13 }, { width: 40 }, { width: 6 }, { width: 11 }, { width: 12 }, ...t.tops.map(() => ({ width: 12 })), { width: 14 }];
  for (const z of t.zeilen) ws.addRow([z.key, z.stichwort, z.einheit, n(z.ep), n(z.menge), ...t.tops.map((x) => n(z.topMengen[x])), n(z.rest)]);
  ws.addRow([]);
  ws.addRow(['', 'Kosten je Top (netto)', '', '', '', ...t.tops.map((x) => Number(t.summen[x])), Number(t.nichtZugeordnet)]).font = { bold: true };
  for (let c = 5; c <= t.tops.length + 6; c++) ws.getColumn(c).numFmt = '#,##0.000';
  ws.lastRow!.eachCell((c, i) => { if (i > 5) c.numFmt = '#,##0.00'; });
  const sg = wb.addWorksheet('Stoffgruppen');
  sg.addRow(['Stoffgruppe', 'Positionen', 'Summe netto', 'Anteil %']).font = { bold: true };
  sg.columns = [{ width: 20 }, { width: 12 }, { width: 16 }, { width: 10 }];
  for (const s of stoffgruppenAuswertung(lv)) sg.addRow([s.stoffgruppe, s.positionen, Number(s.summe), Number(s.anteil)]);
  sg.getColumn(3).numFmt = '#,##0.00';
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const NT_STATUS = { eingereicht: 'eingereicht', beauftragt: 'beauftragt', abgelehnt: 'abgelehnt' } as const;

/** Nachtragshistorie: jeder Nachtrag mit Status, Datum, Beträgen und seinen Positionen */
export async function exportNachtragshistoriePdf(lv: Leistungsverzeichnis): Promise<Buffer> {
  const nts = [...(lv.abrechnung?.nachtraege ?? [])].sort((a, b) => a.nr.localeCompare(b.nr, 'de', { numeric: true }));
  const pos = [...allePositionen(lv)];
  const content: unknown[] = [
    { text: 'Nachtragshistorie', fontSize: 15, bold: true },
    { text: titel(lv), color: '#6b7280', margin: [0, 2, 0, 10] },
  ];
  if (!nts.length) content.push({ text: 'Keine Nachträge.', italics: true });
  let beauftragt = 0, eingereicht = 0;
  for (const nt of nts) {
    const summe = nachtragssumme(lv, nt.nr);
    if (nt.status === 'beauftragt') beauftragt += Number(summe);
    if (nt.status === 'eingereicht') eingereicht += Number(summe);
    content.push({ text: `${nt.nr}  ${nt.bezeichnung}`, bold: true, margin: [0, 8, 0, 2] });
    content.push({ text: [`Status: ${NT_STATUS[nt.status]}`, nt.datum && `Datum: ${nt.datum.split('-').reverse().join('.')}`, nt.betragAn && `Angebot AN: ${f2(nt.betragAn)} €`, `Summe Positionen: ${f2(summe)} €`].filter(Boolean).join(' · '), fontSize: 8, color: '#6b7280', margin: [0, 0, 0, 3] });
    const zeilen = pos.filter((k) => k.pos.nachtrag === nt.nr && k.pos.einheit !== undefined);
    if (zeilen.length) {
      content.push({
        table: {
          headerRows: 1, widths: [60, '*', 25, 55, 55, 65],
          body: [
            ['Pos.-Nr.', 'Kurztext', 'EH', 'Menge', 'EP', 'Betrag'].map((t, i) => ({ text: t, bold: true, fontSize: 8, alignment: i > 2 ? 'right' : 'left' })),
            ...zeilen.map((k) => [
              { text: positionsSchluessel(k.nr, k.pos.mfv), fontSize: 8 }, { text: k.pos.stichwort ?? '', fontSize: 8 }, { text: k.pos.einheit ?? '', fontSize: 8 },
              { text: f3(k.pos.menge), alignment: 'right', fontSize: 8 }, { text: f2(k.pos.einheitspreis), alignment: 'right', fontSize: 8 },
              { text: f2(k.pos.einheitspreis && k.pos.menge ? (Number(k.pos.menge) * Number(k.pos.einheitspreis)).toFixed(2) : undefined), alignment: 'right', fontSize: 8 },
            ]),
          ],
        },
        layout: 'lightHorizontalLines',
      });
    }
  }
  if (nts.length) content.push({ text: `Beauftragt: ${f2(beauftragt.toFixed(2))} €   Offen (eingereicht): ${f2(eingereicht.toFixed(2))} €`, bold: true, margin: [0, 12, 0, 0] });
  return pdfAusDefinition({
    pageSize: 'A4', pageMargins: [40, 40, 40, 40],
    footer: (c: number, t: number) => ({ text: `Seite ${c} von ${t}`, alignment: 'right', fontSize: 8, margin: [40, 10, 40, 0] }),
    content, defaultStyle: { font: 'Roboto', fontSize: 9 },
  });
}
