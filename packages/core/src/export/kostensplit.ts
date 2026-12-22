/** Kostensplit einer Rechnung als PDF (Beilage zur Rechnung) und aller Rechnungen als Excel-Arbeitsmappe */
import ExcelJS from 'exceljs';
import type { Leistungsverzeichnis } from '../model.js';
import { formatDecimal } from '../util/decimal.js';
import { kostensplit } from '../kostensplit.js';
import { pdfAusDefinition } from './pdf.js';

const datum = (d?: string) => (d ? d.split('-').reverse().join('.') : '');
const titelVon = (lv: Leistungsverzeichnis, nr: number) => {
  const r = lv.abrechnung?.rechnungen.find((x) => x.nr === nr);
  return `${r?.art === 'schluss' ? 'Schlussrechnung' : `${nr}. Teilrechnung`}${r?.datum ? ` vom ${datum(r.datum)}` : ''}`;
};

function splitVon(lv: Leistungsverzeichnis, nr: number) {
  const s = kostensplit(lv).find((x) => x.nr === nr);
  if (!s) throw new Error(lv.abrechnung?.kostensplit?.traeger.length ? 'Rechnung nicht gefunden.' : 'Es sind keine Kostenträger angelegt.');
  return s;
}

export async function exportKostensplitPdf(lv: Leistungsverzeichnis, nr: number): Promise<Buffer> {
  const s = splitVon(lv, nr);
  const k = lv.kenndaten;
  const lgs = [...new Set(s.zeilen.flatMap((z) => Object.keys(z.jeLg)))].sort();
  const re = (t: string, fett = false) => ({ text: t, alignment: 'right', bold: fett });
  const kopf = (xs: string[], links: number) => xs.map((t, i) => ({ text: t, bold: true, fillColor: '#f3f4f6', alignment: i < links ? 'left' : 'right' }));
  const linien = { hLineWidth: () => 0.3, vLineWidth: () => 0, hLineColor: () => '#d1d5db', paddingTop: () => 3, paddingBottom: () => 3 };
  const f = (v: string) => formatDecimal(v);
  const name = (z: { nr: string; bezeichnung: string }) => [z.nr, z.bezeichnung].filter(Boolean).join(' ');
  return pdfAusDefinition({
    pageSize: 'A4', pageOrientation: 'landscape', pageMargins: [45, 45, 45, 45],
    footer: (seite: number, von: number) => ({ text: `Kostensplit – Seite ${seite} von ${von}`, alignment: 'right', fontSize: 8, margin: [45, 12, 45, 0] }),
    defaultStyle: { font: 'Roboto', fontSize: 9 },
    content: [
      { text: 'Kostensplit', fontSize: 16, bold: true },
      { text: [k.vorhaben, [k.lvCode, k.lvBezeichnung].filter(Boolean).join(' ')].filter(Boolean).join(' – '), margin: [0, 3, 0, 0] },
      { text: titelVon(lv, nr), bold: true, margin: [0, 3, 0, 12] },
      {
        table: {
          headerRows: 1, widths: ['*', ...Array(7).fill('auto')],
          body: [
            kopf(['Kostenträger', 'Gesamtleistung', 'Anteil %', 'Rücklass', 'Bisherige Rechnungen', 'Netto', 'USt', 'Brutto'], 1),
            ...s.zeilen.map((z) => [name(z), re(f(z.gesamtleistung)), re(f(z.anteilProzent)), re(f(z.ruecklass)), re(f(z.bisherige)), re(f(z.netto)), re(f(z.ust)), re(f(z.brutto), true)]),
            [{ text: 'Rechnung', bold: true }, ...[s.summe.gesamtleistung, '100', s.summe.ruecklass, s.summe.bisherige, s.summe.netto, s.summe.ust, s.summe.brutto].map((x) => re(f(x), true))],
          ],
        },
        layout: linien,
      },
      { text: 'Leistung aus LV-Positionen je Leistungsgruppe', bold: true, margin: [0, 16, 0, 5] },
      {
        table: {
          headerRows: 1, widths: [30, '*', ...s.zeilen.map(() => 'auto')],
          body: [kopf(['LG', 'Bezeichnung', ...s.zeilen.map(name)], 2), ...lgs.map((lg) => [lg, lv.leistungsgruppen.find((l) => l.nr === lg)?.ueberschrift ?? '', ...s.zeilen.map((z) => re(z.jeLg[lg] ? f(z.jeLg[lg]!) : ''))])],
        },
        layout: linien,
      },
      { text: 'Kumulierte Leistung vor Nachlass, Aufschlägen, Preisgleitung und Regie. Diese werden im Verhältnis der Leistung verteilt, Regie nach dem Standardschlüssel. Alle Beträge in Euro.', fontSize: 8, color: '#4b5563', margin: [0, 6, 0, 0] },
    ],
  });
}

export async function exportKostensplitXlsx(lv: Leistungsverzeichnis): Promise<Buffer> {
  const alle = kostensplit(lv);
  if (!alle.length) throw new Error('Es gibt keine Rechnung oder keinen Kostenträger.');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Ausschreibung';
  const titel = [lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' ');
  const eur = (r: ExcelJS.Row, ab: number, bis: number) => { for (let i = ab; i <= bis; i++) r.getCell(i).numFmt = '#,##0.00'; };
  const ue = wb.addWorksheet('Übersicht', { views: [{ state: 'frozen', ySplit: 3 }] });
  ue.columns = [{ width: 8 }, { width: 34 }, { width: 8 }, { width: 16 }, ...alle.map(() => ({ width: 16 })), { width: 16 }, { width: 16 }];
  ue.addRow([`Kostensplit – ${titel}`]).font = { bold: true, size: 13 };
  ue.addRow(['Rechnungsbeträge netto je Kostenträger']);
  ue.addRow(['Nr.', 'Kostenträger', 'KG', 'Auftrag', ...alle.map((s) => `Rechnung ${s.nr}`), 'Verrechnet', 'Rest Auftrag']).font = { bold: true };
  alle[0]!.zeilen.forEach((z, i) => {
    const je = alle.map((s) => Number(s.zeilen[i]!.netto));
    const summe = Math.round(je.reduce((a, b) => a + b, 0) * 100) / 100;
    eur(ue.addRow([z.nr, z.bezeichnung, z.kostengruppe ?? '', Number(z.auftrag), ...je, summe, Math.round((Number(z.auftrag) - summe) * 100) / 100]), 4, alle.length + 6);
  });
  const je = alle.map((s) => Number(s.summe.netto));
  const ges = Math.round(je.reduce((a, b) => a + b, 0) * 100) / 100;
  const sr = ue.addRow(['', 'Summe', '', Number(alle[0]!.summe.auftrag), ...je, ges, Math.round((Number(alle[0]!.summe.auftrag) - ges) * 100) / 100]);
  sr.font = { bold: true }; eur(sr, 4, alle.length + 6);
  for (const s of alle) {
    const ws = wb.addWorksheet(`Rechnung ${s.nr}`);
    const lgs = [...new Set(s.zeilen.flatMap((z) => Object.keys(z.jeLg)))].sort();
    ws.columns = [{ width: 8 }, { width: 34 }, ...Array.from({ length: 7 + lgs.length }, () => ({ width: 15 }))];
    ws.addRow([titelVon(lv, s.nr)]).font = { bold: true, size: 13 };
    ws.addRow([]);
    ws.addRow(['Nr.', 'Kostenträger', 'Gesamtleistung', 'Anteil %', 'Rücklass', 'Bisherige', 'Netto', 'USt', 'Brutto', ...lgs.map((l) => `Leistung LG ${l}`)]).font = { bold: true };
    for (const z of s.zeilen) eur(ws.addRow([z.nr, z.bezeichnung, ...[z.gesamtleistung, z.anteilProzent, z.ruecklass, z.bisherige, z.netto, z.ust, z.brutto].map(Number), ...lgs.map((l) => Number(z.jeLg[l] ?? 0))]), 3, 9 + lgs.length);
    const r = ws.addRow(['', 'Rechnung', Number(s.summe.gesamtleistung), 100, Number(s.summe.ruecklass), Number(s.summe.bisherige), Number(s.summe.netto), Number(s.summe.ust), Number(s.summe.brutto)]);
    r.font = { bold: true }; eur(r, 3, 9);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
