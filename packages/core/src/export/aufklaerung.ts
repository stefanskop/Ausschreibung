/** Aufklärungsschreiben an einen Bieter (vertiefte Angebotsprüfung) als PDF und als bearbeitbares Word-Dokument */
import { AlignmentType, BorderStyle, Document, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import { beteiligterKurz, beteiligterLesen } from '../beteiligte.js';
import type { Leistungsverzeichnis } from '../model.js';
import { formatDecimal } from '../util/decimal.js';
import { aufklaerungsText, GESAMTPREIS, vertieftePruefungStand } from '../vertiefte-pruefung.js';
import { pdfAusDefinition } from './pdf.js';

export interface Aufklaerungsschreiben {
  absender: string;
  empfaenger: string[];
  ortDatum: string;
  betreff: string[];
  text: string[];
  punkte: { nr: string; position: string; angebot: string; frage: string }[];
  verfasser: string;
}

const datum = (iso?: string) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '');

export function aufklaerungsschreiben(lv: Leistungsverzeichnis, bieterId: string): Aufklaerungsschreiben {
  const b = lv.vergabe?.bieter.find((x) => x.id === bieterId);
  const p = lv.vergabe?.vertiefte?.[bieterId];
  const stand = vertieftePruefungStand(lv, bieterId);
  if (!b || !p || !stand?.punkte.length) throw new Error('Für diesen Bieter sind keine Punkte zur Aufklärung ausgewählt.');
  const k = lv.kenndaten, m = lv.vergabe!.vermerk ?? {};
  const stelle = k.vergebendeStelle ?? k.auftraggeber;
  return {
    absender: stelle ? beteiligterKurz(beteiligterLesen(stelle)) : '',
    empfaenger: [b.name, b.name2, b.kontaktperson && `z.H. ${b.kontaktperson}`, b.strasse, [b.plz, b.ort].filter(Boolean).join(' '), b.email].filter((x): x is string => !!x),
    ortDatum: [m.ort, datum(p.aufklaerungAm ?? new Date().toISOString())].filter(Boolean).join(', '),
    betreff: [
      'Ersuchen um Aufklärung zu Ihrem Angebot',
      [k.vorhaben, [k.lvCode, k.lvBezeichnung].filter(Boolean).join(' ')].filter(Boolean).join(', '),
      ...(b.angebotsdatum ? [`Ihr Angebot vom ${datum(b.angebotsdatum)}`] : []),
    ].filter(Boolean),
    text: aufklaerungsText(p).split(/\n{2,}/),
    punkte: stand.punkte.map((x, i) => ({
      nr: String(i + 1),
      position: x.schluessel === GESAMTPREIS ? 'Gesamtpreis' : `${x.schluessel} ${x.stichwort}`.trim(),
      angebot: x.schluessel === GESAMTPREIS ? `${formatDecimal(x.ep)} € netto` : `${formatDecimal(x.menge, 2)} ${x.einheit ?? ''} zu ${x.ep !== undefined ? `${formatDecimal(x.ep)} €` : 'ohne Preis'}`,
      frage: x.frage,
    })),
    verfasser: p.geprueftVon ?? m.verfasser ?? '',
  };
}

const KOPF = ['Nr.', 'Position', 'Ihr Angebot', 'Frage'];

export async function exportAufklaerungPdf(lv: Leistungsverzeichnis, bieterId: string): Promise<Buffer> {
  const s = aufklaerungsschreiben(lv, bieterId);
  return pdfAusDefinition({
    pageSize: 'A4', pageMargins: [60, 60, 60, 55], info: { title: s.betreff.join(', ') },
    footer: (seite: number, von: number) => ({ text: `Seite ${seite} von ${von}`, alignment: 'right', fontSize: 8, margin: [60, 15, 60, 0] }),
    defaultStyle: { font: 'Roboto', fontSize: 10, lineHeight: 1.15 },
    content: [
      { text: s.absender || ' ', fontSize: 8, color: '#4b5563', margin: [0, 0, 0, 22] },
      { stack: s.empfaenger, margin: [0, 0, 0, 28] },
      { text: s.ortDatum, alignment: 'right', margin: [0, 0, 0, 18] },
      { stack: s.betreff.map((t) => ({ text: t, bold: true })), margin: [0, 0, 0, 14] },
      ...s.text.map((t) => ({ text: t, margin: [0, 0, 0, 9] })),
      {
        table: { headerRows: 1, dontBreakRows: true, widths: [22, 135, 90, '*'], body: [KOPF.map((h) => ({ text: h, bold: true, fillColor: '#f3f4f6' })), ...s.punkte.map((p) => [p.nr, p.position, p.angebot, p.frage])] },
        layout: { hLineWidth: () => 0.4, vLineWidth: () => 0, hLineColor: () => '#d1d5db', paddingTop: () => 4, paddingBottom: () => 4 }, fontSize: 9, margin: [0, 4, 0, 18],
      },
      { stack: ['Mit freundlichen Grüßen', { text: s.verfasser || ' ', margin: [0, 34, 0, 0] }], unbreakable: true },
    ],
  });
}

export async function exportAufklaerungDocx(lv: Leistungsverzeichnis, bieterId: string): Promise<Buffer> {
  const s = aufklaerungsschreiben(lv, bieterId);
  const p = (text: string, o: { fett?: boolean; nach?: number; vor?: number; klein?: boolean; rechts?: boolean } = {}) => new Paragraph({
    alignment: o.rechts ? AlignmentType.RIGHT : AlignmentType.LEFT, spacing: { after: o.nach ?? 0, before: o.vor ?? 0 }, children: [new TextRun({ text, bold: o.fett, size: o.klein ? 16 : 20 })],
  });
  const breiten = [500, 2700, 1800, 4000];
  const linie = { style: BorderStyle.SINGLE, size: 2, color: 'D1D5DB' }, keine = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const zeile = (z: string[], kopf = false) => new TableRow({
    tableHeader: kopf, cantSplit: true,
    children: z.map((t, i) => new TableCell({
      width: { size: breiten[i]!, type: WidthType.DXA }, borders: { top: linie, bottom: linie, left: keine, right: keine }, shading: kopf ? { fill: 'F3F4F6' } : undefined,
      children: [new Paragraph({ children: [new TextRun({ text: t, bold: kopf, size: 18 })] })],
    })),
  });
  const doc = new Document({
    creator: 'Ausschreibung', title: s.betreff.join(', '), styles: { default: { document: { run: { font: 'Arial', size: 20 } } } },
    sections: [{
      properties: { page: { margin: { top: 1200, bottom: 1100, left: 1300, right: 1300 } } },
      children: [
        p(s.absender, { klein: true, nach: 440 }),
        ...s.empfaenger.map((t) => p(t)),
        p(s.ortDatum, { rechts: true, vor: 480, nach: 360 }),
        ...s.betreff.map((t, i) => p(t, { fett: true, nach: i === s.betreff.length - 1 ? 280 : 0 })),
        ...s.text.map((t) => p(t, { nach: 180 })),
        new Table({ width: { size: 9000, type: WidthType.DXA }, columnWidths: breiten, rows: [zeile(KOPF, true), ...s.punkte.map((x) => zeile([x.nr, x.position, x.angebot, x.frage]))] }),
        p('Mit freundlichen Grüßen', { vor: 360, nach: 700 }),
        p(s.verfasser),
      ],
    }],
  });
  return Buffer.from(await Packer.toBuffer(doc));
}
