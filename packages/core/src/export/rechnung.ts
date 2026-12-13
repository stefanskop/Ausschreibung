/**
 * Ausdruck einer Teil- oder Schlussrechnung (Rechnungsprüfung) als PDF:
 * Deckblatt mit Rechnungsaufbau und Positionsliste mit kumulierten Mengen.
 */
import type { Leistungsverzeichnis } from '../model.js';
import { abrechnungsstand, rechnungsMenge } from '../abrechnung.js';
import { betrag, formatDecimal } from '../util/decimal.js';
import { pdfAusDefinition } from './pdf.js';

export async function exportRechnungPdf(lv: Leistungsverzeichnis, nr: number): Promise<Buffer> {
  const a = lv.abrechnung;
  const r = a?.rechnungen.find((x) => x.nr === nr);
  if (!a || !r) throw new Error(`Rechnung ${nr} nicht gefunden`);
  const stand = abrechnungsstand(lv);
  const e = stand.rechnungen.find((x) => x.nr === nr)!;
  const idx = stand.rechnungen.findIndex((x) => x.nr === nr);
  const f = (v?: string, d = 2) => (v === undefined ? '' : formatDecimal(v, d));
  const titel = `${r.art === 'schluss' ? 'Schlussrechnung' : `${r.nr}. Teilrechnung`}${r.status === 'geprueft' ? ' – geprüft' : ''}`;

  const aufbau: unknown[][] = [
    ['Leistung LV-Positionen (kumuliert)', { text: f(e.leistungPositionen), alignment: 'right' }],
    ['Regieleistungen (kumuliert)', { text: f(e.leistungRegie), alignment: 'right' }],
    [`Nachlass ${f(e.nachlassProzent, 2)} %`, { text: f(e.nachlass), alignment: 'right' }],
    [{ text: 'Gesamtleistung netto', bold: true }, { text: f(e.gesamtleistung), alignment: 'right', bold: true }],
    [`${e.ruecklassArt} ${f(e.ruecklassProzent, 2)} %`, { text: f(e.ruecklass), alignment: 'right' }],
    ['Abzüglich bisherige Rechnungen', { text: f(e.bisherige), alignment: 'right' }],
    [{ text: 'Rechnungsbetrag netto', bold: true }, { text: f(e.netto), alignment: 'right', bold: true }],
    [`Umsatzsteuer ${f(e.ustProzent, 0)} %`, { text: f(e.ust), alignment: 'right' }],
    [{ text: 'Rechnungsbetrag brutto', bold: true }, { text: f(e.brutto), alignment: 'right', bold: true }],
  ];
  if (e.betragAn !== undefined) {
    aufbau.push(['Rechnungsbetrag netto laut Auftragnehmer', { text: f(e.betragAn), alignment: 'right' }]);
    aufbau.push(['Differenz Prüfung – Auftragnehmer', { text: f(e.differenzAn), alignment: 'right' }]);
  }

  const zeilen: unknown[][] = [[
    { text: 'Pos.-Nr.', bold: true }, { text: 'Kurztext', bold: true }, { text: 'EH', bold: true },
    { text: 'EP', bold: true, alignment: 'right' }, { text: 'Auftrag', bold: true, alignment: 'right' },
    { text: 'bisher', bold: true, alignment: 'right' }, { text: 'eingereicht', bold: true, alignment: 'right' },
    { text: 'geprüft', bold: true, alignment: 'right' }, { text: 'Betrag kum.', bold: true, alignment: 'right' },
  ]];
  for (const p of stand.positionen) {
    const m = p.mengen[idx];
    if (m === undefined) continue;
    const rm = r.mengen[p.key];
    const bisher = idx > 0 ? p.mengen[idx - 1] : undefined;
    const ueber = p.auftragsmenge !== undefined && Number(m) > Number(p.auftragsmenge);
    zeilen.push([
      { text: `${p.nr}${p.nachtrag ? ` ${p.nachtrag}` : ''}`, fontSize: 7 },
      { text: p.stichwort, fontSize: 7 },
      { text: p.einheit ?? '', fontSize: 7 },
      { text: f(p.ep), alignment: 'right', fontSize: 7 },
      { text: f(p.auftragsmenge, 3), alignment: 'right', fontSize: 7 },
      { text: f(bisher, 3), alignment: 'right', fontSize: 7 },
      { text: f(rm?.eingereicht ?? (rm?.ausmass ? rechnungsMenge({ ...r, status: 'eingereicht' }, p.key) : undefined), 3), alignment: 'right', fontSize: 7 },
      { text: f(rm?.geprueft, 3), alignment: 'right', fontSize: 7, color: ueber ? '#b91c1c' : undefined },
      { text: f(betrag(m, p.ep ?? '0')), alignment: 'right', fontSize: 7 },
    ]);
  }

  return pdfAusDefinition({
    pageSize: 'A4',
    pageMargins: [40, 50, 30, 40],
    header: { text: `${lv.kenndaten.vorhaben ?? ''} – ${[lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' ')}`, margin: [40, 20, 30, 0], fontSize: 8 },
    footer: (c: number, t: number) => ({ text: `Seite ${c} von ${t}`, alignment: 'right', fontSize: 8, margin: [40, 10, 30, 0] }),
    content: [
      { text: titel, fontSize: 16, bold: true, margin: [0, 0, 0, 4] },
      { text: [r.datum && `Rechnungsdatum ${r.datum}`, r.leistungBis && `Leistung bis ${r.leistungBis}`].filter(Boolean).join(' · '), fontSize: 9, margin: [0, 0, 0, 12] },
      { table: { widths: ['*', 120], body: aufbau }, layout: 'lightHorizontalLines', margin: [0, 0, 0, 14] },
      e.mehrmengen.length ? { text: `Mehrmengen gegenüber Auftrag: ${e.mehrmengen.map((x) => x.pos).join(', ')}`, fontSize: 8, color: '#b91c1c', margin: [0, 0, 0, 8] } : '',
      { text: 'Positionen (kumulierte Mengen)', bold: true, margin: [0, 6, 0, 4] },
      { table: { headerRows: 1, widths: [48, '*', 22, 40, 42, 42, 46, 42, 52], body: zeilen }, layout: 'lightHorizontalLines' },
      r.anmerkung ? { text: `Anmerkung: ${r.anmerkung}`, margin: [0, 10, 0, 0], fontSize: 9 } : '',
    ],
    defaultStyle: { font: 'Roboto', fontSize: 9 },
  });
}
