/** Kontrahententarif: Rechnung als PDF, Statistik und Rechnungsliste als Excel */
import ExcelJS from 'exceljs';
import { tarifrechnungRechnen, tarifStatistik } from '../kontrahenten.js';
import type { Leistungsverzeichnis } from '../model.js';
import { formatDecimal } from '../util/decimal.js';
import { pdfAusDefinition } from './pdf.js';

const GRAU = '#6b7280';
const f2 = (v?: string) => (v === undefined ? '' : formatDecimal(v, 2));
const f3 = (v?: string) => (v === undefined ? '' : formatDecimal(v, 3));
const datum = (d?: string) => (d ? d.split('-').reverse().join('.') : '');
const r = (text: string, extra: Record<string, unknown> = {}) => ({ text, alignment: 'right', ...extra });
const titel = (lv: Leistungsverzeichnis) => [lv.kenndaten.vorhaben, [lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' ')].filter(Boolean).join(' – ');

export async function exportTarifrechnungPdf(lv: Leistungsverzeichnis, rechnungId: string): Promise<Buffer> {
  const rechnung = lv.kontrahenten?.rechnungen.find((x) => x.id === rechnungId);
  if (!rechnung) throw new Error('Rechnung nicht gefunden');
  const e = tarifrechnungRechnen(lv, rechnung);
  const body: unknown[][] = [['Pos.-Nr.', 'Kurztext', 'EH', 'Menge', 'EP', 'Betrag'].map((t, i) => ({ text: t, bold: true, ...(i >= 3 ? { alignment: 'right' } : {}) }))];
  let lg: string | undefined;
  for (const z of e.zeilen) {
    if (z.lg !== lg) { lg = z.lg; body.push([{ text: `${z.lg}  ${e.lgs.find((x) => x.lg === z.lg)?.titel ?? ''}`, colSpan: 6, bold: true, fillColor: '#f3f4f6' }, '', '', '', '', '']); }
    body.push([z.key, z.stichwort ?? '', z.einheit ?? '', r(f3(z.menge)), r(f2(z.ep)), r(f2(z.betrag))]);
  }
  const zs: unknown[][] = [];
  for (const g of e.lgs) {
    zs.push([{ text: `${g.lg}  ${g.titel ?? ''}` }, r(f2((Number(g.lohn) + Number(g.sonstiges)).toFixed(2)))]);
    if (g.erhoehungLohn !== '0.00') zs.push([{ text: `   + Erhöhung Lohn`, color: GRAU }, r(f2(g.erhoehungLohn), { color: GRAU })]);
    if (g.erhoehungSonstiges !== '0.00') zs.push([{ text: `   + Erhöhung Sonstiges`, color: GRAU }, r(f2(g.erhoehungSonstiges), { color: GRAU })]);
    if (g.erhoehungLohn !== '0.00' || g.erhoehungSonstiges !== '0.00') zs.push([{ text: '' }, r(f2(g.summe), { bold: true })]);
  }
  zs.push([{ text: 'Leistungssumme', bold: true }, r(f2(e.leistung), { bold: true })]);
  for (const z of e.zuschlaege) zs.push([`${Number(z.prozent) >= 0 ? '+' : ''}${formatDecimal(z.prozent, 2)} % ${z.bezeichnung}`, r(f2(z.betrag))]);
  zs.push([{ text: 'Summe netto', bold: true }, r(f2(e.netto), { bold: true })], [`+ ${formatDecimal(e.ustProzent, 0)} % USt`, r(f2(e.ust))], [{ text: 'Summe brutto', bold: true }, r(f2(e.brutto), { bold: true })]);
  return pdfAusDefinition({
    pageSize: 'A4', pageMargins: [40, 50, 40, 50], defaultStyle: { font: 'Roboto', fontSize: 9 },
    header: { text: `Rechnung ${rechnung.nr} – ${titel(lv)}`, fontSize: 8, color: GRAU, margin: [40, 20, 40, 0] },
    footer: (c: number, t: number) => ({ text: `Seite ${c} von ${t}`, alignment: 'right', fontSize: 8, color: GRAU, margin: [40, 15, 40, 0] }),
    content: [
      { text: `Rechnung Nr. ${rechnung.nr}`, fontSize: 15, bold: true },
      { text: titel(lv), color: GRAU },
      { text: [rechnung.datum && `vom ${datum(rechnung.datum)}`, rechnung.auftrag && `Auftrag: ${rechnung.auftrag}`, (rechnung.leistungVon || rechnung.leistungBis) && `Leistung ${datum(rechnung.leistungVon)} – ${datum(rechnung.leistungBis)}`].filter(Boolean).join(' · '), color: GRAU, margin: [0, 0, 0, 6] },
      ...(rechnung.text ? [{ text: rechnung.text, margin: [0, 0, 0, 8] }] : []),
      e.zeilen.length ? { table: { headerRows: 1, widths: [58, '*', 28, 60, 55, 65], body }, layout: 'lightHorizontalLines' } : { text: 'Keine Mengen erfasst.', italics: true },
      { text: 'Zusammenstellung', fontSize: 12, bold: true, margin: [0, 14, 0, 4] },
      { table: { widths: ['*', 90], body: zs }, layout: 'noBorders', unbreakable: true },
    ],
  });
}

export async function exportTarifStatistikXlsx(lv: Leistungsverzeichnis, o: { von?: string; bis?: string } = {}): Promise<Buffer> {
  const s = tarifStatistik(lv, o);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Statistik', { views: [{ state: 'frozen', ySplit: 2, xSplit: 2 }] });
  ws.addRow([`Statistik der Tarifrechnungen: ${titel(lv)}${o.von || o.bis ? ` (${datum(o.von)} – ${datum(o.bis)})` : ''}`]).font = { bold: true, size: 13 };
  ws.addRow(['Pos.-Nr.', 'Kurztext', 'EH', 'EP', 'Menge gesamt', 'Betrag', 'Rechnungen', ...s.rechnungen.map((x) => `RE ${x.nr}`)]).font = { bold: true };
  for (const z of s.zeilen) ws.addRow([z.key, z.stichwort, z.einheit, Number(z.ep), Number(z.menge), Number(z.betrag), z.rechnungen, ...s.rechnungen.map((x) => (z.mengen[x.id] ? Number(z.mengen[x.id]) : null))]);
  ws.addRow(['', 'Summe', '', null, null, Number(s.summe)]).font = { bold: true };
  ws.columns = [{ width: 13 }, { width: 40 }, { width: 6 }, { width: 11 }, { width: 13 }, { width: 14 }, { width: 11 }, ...s.rechnungen.map(() => ({ width: 10 }))];
  ws.getColumn(4).numFmt = '#,##0.00';
  ws.getColumn(5).numFmt = '#,##0.000';
  ws.getColumn(6).numFmt = '#,##0.00';
  for (let i = 0; i < s.rechnungen.length; i++) ws.getColumn(8 + i).numFmt = '#,##0.000';
  const wl = wb.addWorksheet('Rechnungsliste');
  wl.addRow(['Nr.', 'Datum', 'Auftrag', 'Leistung von', 'bis', 'Netto', 'USt', 'Brutto', 'bezahlt']).font = { bold: true };
  for (const x of lv.kontrahenten?.rechnungen ?? []) {
    const e = tarifrechnungRechnen(lv, x);
    wl.addRow([x.nr, datum(x.datum), x.auftrag, datum(x.leistungVon), datum(x.leistungBis), Number(e.netto), Number(e.ust), Number(e.brutto), x.bezahlt ? 'ja' : '']);
  }
  wl.columns = [{ width: 8 }, { width: 11 }, { width: 36 }, { width: 12 }, { width: 12 }, { width: 14 }, { width: 12 }, { width: 14 }, { width: 8 }];
  for (const c of [6, 7, 8]) wl.getColumn(c).numFmt = '#,##0.00';
  return Buffer.from(await wb.xlsx.writeBuffer());
}
