/**
 * Ausmaßblätter als PDF: je Position die Rechenansätze mit Ergebnis und Summe.
 * Ohne Rechnungsnummer aus der Mengenermittlung des LV, sonst aus dem
 * Ausmaß des Auftragnehmers zur gewählten Rechnung.
 */
import type { Leistungsverzeichnis } from '../model.js';
import { allePositionen } from '../lv-ops.js';
import { ausmassAuswerten, variablenWerte, type AusmassZeile } from '../mengenermittlung.js';
import { lvUmgebung } from '../ausmass-lv.js';
import { rechnungsUmgebung } from '../abrechnung.js';
import { formatDecimal } from '../util/decimal.js';
import { positionsSchluessel } from '../vergabe.js';
import { pdfAusDefinition } from './pdf.js';

export interface AusmassBlatt {
  schluessel: string;
  stichwort: string;
  einheit: string;
  zeilen: { nr: number; text: string; formel: string; ergebnis?: string; variable?: string; hilfe?: boolean }[];
  summe: string;
  /** LV-Menge bzw. geprüfte Menge zum Vergleich */
  vergleich?: string;
}

export function ausmassBlaetter(lv: Leistungsverzeichnis, rechnungNr?: number): { titel: string; blaetter: AusmassBlatt[] } {
  const r = rechnungNr === undefined ? undefined : lv.abrechnung?.rechnungen.find((x) => x.nr === rechnungNr);
  if (rechnungNr !== undefined && !r) throw new Error(`Rechnung ${rechnungNr} nicht gefunden`);
  const blaetter: AusmassBlatt[] = [];
  const umg = r ? rechnungsUmgebung(r, lv) : lvUmgebung(lv);
  for (const k of allePositionen(lv)) {
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    const zeilen: AusmassZeile[] | undefined = r ? r.mengen[key]?.ausmass : k.pos.mengenermittlung;
    if (!zeilen?.length) continue;
    blaetter.push({
      schluessel: key,
      stichwort: k.pos.stichwort ?? [k.pos.stichwortKurz, k.pos.stichwortLuecke].filter(Boolean).join(' '),
      einheit: k.pos.einheit ?? '',
      ...(() => {
        const a = ausmassAuswerten(zeilen, umg);
        return {
          zeilen: zeilen.map((z, i) => ({ nr: i + 1, text: z.text ?? '', formel: z.formel, ergebnis: a.zeilen[z.id]?.wert, variable: z.variable?.trim() || undefined, hilfe: z.hilfe })),
          summe: a.summe,
        };
      })(),
      vergleich: r ? r.mengen[key]?.geprueft : k.pos.menge,
    });
  }
  const titel = r
    ? `Ausmaß zur ${r.art === 'schluss' ? 'Schlussrechnung' : `${r.nr}. Teilrechnung`}${r.leistungBis ? ` (Leistung bis ${r.leistungBis.split('-').reverse().join('.')})` : ''}`
    : 'Mengenermittlung';
  return { titel, blaetter };
}

export async function exportAusmassPdf(lv: Leistungsverzeichnis, rechnungNr?: number): Promise<Buffer> {
  const { titel, blaetter } = ausmassBlaetter(lv, rechnungNr);
  const k = lv.kenndaten;
  const f3 = (v?: string) => (v === undefined ? '' : formatDecimal(v, 3));
  const content: unknown[] = [
    { text: titel, fontSize: 15, bold: true, margin: [0, 0, 0, 2] },
    { text: [k.vorhaben, [k.lvCode, k.lvBezeichnung].filter(Boolean).join(' ')].filter(Boolean).join(' – '), margin: [0, 0, 0, 12] },
  ];
  if (!blaetter.length) content.push({ text: 'Keine Ausmaße erfasst.', italics: true });
  const vars = lv.ausmassVariablen ?? [];
  if (vars.length && blaetter.length) {
    const re = rechnungNr === undefined ? undefined : lv.abrechnung?.rechnungen.find((x) => x.nr === rechnungNr);
    const werte = variablenWerte(re ? rechnungsUmgebung(re, lv) : lvUmgebung(lv));
    content.push({ text: 'Variablen', bold: true, margin: [0, 0, 0, 4] });
    content.push({
      table: {
        headerRows: 1, widths: [70, '*', 170, 70],
        body: [
          [{ text: 'Name', bold: true }, { text: 'Beschreibung', bold: true }, { text: 'Ansatz', bold: true }, { text: 'Wert', bold: true, alignment: 'right' }],
          ...vars.map((v) => [v.name, v.text ?? '', v.formel, werte[v.id]?.wert === undefined ? { text: 'Fehler', color: '#b91c1c', alignment: 'right' } : { text: f3(werte[v.id]!.wert), alignment: 'right' }]),
        ],
      },
      layout: 'lightHorizontalLines',
      margin: [0, 0, 0, 12],
    });
  }
  const vergleichText = rechnungNr === undefined ? 'LV-Menge' : 'geprüft';
  for (const b of blaetter) {
    const body: unknown[][] = [
      [{ text: `${b.schluessel}  ${b.stichwort}`, bold: true, colSpan: 4, fillColor: '#f3f4f6' }, {}, {}, { text: b.einheit, bold: true, alignment: 'right', fillColor: '#f3f4f6' }],
      ...b.zeilen.map((z) => [
        { text: String(z.nr), color: '#6b7280' },
        { text: [z.text, z.hilfe ? '(Hilfsansatz)' : ''].filter(Boolean).join(' '), color: z.hilfe ? '#6b7280' : undefined },
        { text: z.variable ? `${z.variable} = ${z.formel}` : z.formel, font: 'Roboto', characterSpacing: 0.2 },
        z.ergebnis === undefined ? { text: 'Fehler', color: '#b91c1c', alignment: 'right' } : { text: z.hilfe ? `(${f3(z.ergebnis)})` : f3(z.ergebnis), alignment: 'right', color: z.hilfe ? '#6b7280' : undefined },
      ]),
      [{ text: 'Summe', bold: true, colSpan: 3 }, {}, {}, { text: `${f3(b.summe)} ${b.einheit}`, bold: true, alignment: 'right' }],
    ];
    if (b.vergleich !== undefined && b.vergleich !== b.summe) {
      body.push([{ text: vergleichText, colSpan: 3, color: '#6b7280' }, {}, {}, { text: `${f3(b.vergleich)} ${b.einheit}`, alignment: 'right', color: '#6b7280' }]);
    }
    content.push({
      table: { headerRows: 1, dontBreakRows: true, widths: [18, '*', 170, 70], body },
      layout: { hLineWidth: (i: number, node: { table: { body: unknown[] } }) => (i === 0 || i === 1 || i >= node.table.body.length - 1 ? 0.6 : 0.2), vLineWidth: () => 0, hLineColor: () => '#9ca3af' },
      margin: [0, 0, 0, 10],
    });
  }
  return pdfAusDefinition({
    pageSize: 'A4',
    pageMargins: [40, 50, 40, 50],
    header: { text: `${titel} – ${k.vorhaben ?? ''}`, fontSize: 8, color: '#6b7280', margin: [40, 20, 40, 0] },
    footer: (current: number, total: number) => ({
      columns: [{ text: 'Aufgestellt: ____________________   Geprüft: ____________________', fontSize: 8 }, { text: `Blatt ${current} von ${total}`, alignment: 'right', fontSize: 8 }],
      margin: [40, 15, 40, 0],
    }),
    content,
    defaultStyle: { font: 'Roboto', fontSize: 9 },
  });
}
