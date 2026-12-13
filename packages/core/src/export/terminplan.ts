/**
 * Terminplan als PDF-Balkenplan (A4 quer): Vorgangsliste links, Balken
 * nach Kalenderwochen rechts; kritische Vorgänge rot, Meilensteine als Raute.
 */
import { datumPlus, kalendertage, terminplanBerechnen, type Terminplan } from '../terminplan.js';
import { pdfAusDefinition } from './pdf.js';

const kurz = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(2, 4)}`;

/** ISO-Kalenderwoche */
function kw(iso: string): number {
  const d = new Date(`${iso}T00:00:00Z`);
  const tag = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - tag + 3);
  const erster = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d.getTime() - erster.getTime()) / 86_400_000 - 3 + ((erster.getUTCDay() + 6) % 7)) / 7);
}

export async function exportTerminplanPdf(tp: Terminplan, titel: string): Promise<Buffer> {
  const r = terminplanBerechnen(tp);
  // Zeitachse: ab Montag der ersten Woche bis Sonntag der letzten
  const alle = [...r.lagen.values()];
  const von0 = alle.length ? alle.map((l) => l.start).sort()[0]! : tp.beginn;
  const bis0 = alle.length ? alle.map((l) => l.ende).sort().at(-1)! : tp.beginn;
  const wt = (iso: string) => (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
  const von = datumPlus(von0, -wt(von0));
  const bis = datumPlus(bis0, 6 - wt(bis0));
  const tage = kalendertage(von, bis) + 1;
  const BREITE = 470;
  const px = BREITE / tage;
  const x = (iso: string) => kalendertage(von, iso) * px;

  // Kopf mit Kalenderwochen
  const wochen: unknown[] = [];
  for (let d = von; d <= bis; d = datumPlus(d, 7)) {
    const x0 = x(d);
    wochen.push({ type: 'line', x1: x0, y1: 0, x2: x0, y2: 14, lineWidth: 0.3, lineColor: '#9ca3af' });
  }
  const kopfText = [];
  const schritt = Math.max(1, Math.ceil(28 / (7 * px)));
  let i = 0;
  for (let d = von; d <= bis; d = datumPlus(d, 7), i++) if (i % schritt === 0) kopfText.push({ text: `KW ${kw(d)}`, absolutePosition: undefined, d });

  const body: unknown[][] = [[
    { text: 'Nr.', bold: true }, { text: 'Vorgang', bold: true }, { text: 'AT', bold: true, alignment: 'right' },
    { text: 'Beginn', bold: true }, { text: 'Ende', bold: true },
    {
      stack: [
        { canvas: wochen, margin: [0, 0, 0, 0] },
        { columns: kopfText.map((k) => ({ text: k.text, fontSize: 6, width: 7 * px * schritt })), margin: [0, -13, 0, 0] },
      ],
    },
  ]];
  let nr = 0;
  for (const v of tp.vorgaenge) {
    const grp = v.gruppe ? r.gruppen.get(v.id) : undefined;
    const l = r.lagen.get(v.id);
    if (v.gruppe) {
      const balken: unknown[] = grp ? [{ type: 'rect', x: x(grp.start), y: 3, w: Math.max(2, x(datumPlus(grp.ende, 1)) - x(grp.start)), h: 4, color: '#111827' }] : [];
      body.push(['', { text: v.name, bold: true, colSpan: 1 }, '', { text: grp ? kurz(grp.start) : '', bold: true }, { text: grp ? kurz(grp.ende) : '', bold: true }, { canvas: [...balken, { type: 'rect', x: 0, y: 0, w: 0.1, h: 10, color: 'white' }] }]);
      continue;
    }
    nr++;
    if (!l) continue;
    const meilenstein = Math.round(v.dauer) <= 0;
    const farbe = l.kritisch ? '#dc2626' : '#2563eb';
    const formen: unknown[] = [];
    if (meilenstein) {
      const cx = x(l.start);
      formen.push({ type: 'polyline', closePath: true, color: '#111827', points: [{ x: cx, y: 1 }, { x: cx + 4, y: 5 }, { x: cx, y: 9 }, { x: cx - 4, y: 5 }] });
    } else {
      const x0 = x(l.start), w = Math.max(1.5, x(datumPlus(l.ende, 1)) - x0);
      formen.push({ type: 'rect', x: x0, y: 1.5, w, h: 7, color: farbe, fillOpacity: 0.35 });
      if (v.fortschritt) formen.push({ type: 'rect', x: x0, y: 1.5, w: (w * Math.min(100, v.fortschritt)) / 100, h: 7, color: farbe });
      formen.push({ type: 'rect', x: x0, y: 1.5, w, h: 7, lineColor: farbe, lineWidth: 0.6 });
    }
    body.push([
      { text: String(nr), color: '#6b7280' }, { text: v.name, color: l.kritisch ? '#991b1b' : undefined },
      { text: meilenstein ? 'MS' : String(Math.round(v.dauer)), alignment: 'right' }, kurz(l.start), kurz(l.ende),
      { canvas: formen },
    ]);
  }
  return pdfAusDefinition({
    pageSize: 'A4',
    pageOrientation: 'landscape',
    pageMargins: [28, 40, 28, 34],
    header: { columns: [{ text: `Terminplan – ${titel}`, bold: true }, { text: `Beginn ${kurz(tp.beginn)} · Ende ${kurz(r.ende)} · ${r.dauer} Arbeitstage`, alignment: 'right' }], margin: [28, 16, 28, 0], fontSize: 9 },
    footer: (c: number, t: number) => ({ columns: [{ text: 'Rot = kritischer Weg (kein Puffer) · Raute = Meilenstein (MS) · AT = Arbeitstage', fontSize: 7, color: '#6b7280' }, { text: `Seite ${c} von ${t}`, alignment: 'right', fontSize: 8 }], margin: [28, 12, 28, 0] }),
    content: [{
      table: { headerRows: 1, widths: [18, 170, 22, 38, 38, BREITE], body },
      layout: { hLineWidth: (i: number) => (i <= 1 ? 0.6 : 0.2), vLineWidth: () => 0, hLineColor: () => '#d1d5db', paddingTop: () => 2, paddingBottom: () => 2 },
    }],
    defaultStyle: { font: 'Roboto', fontSize: 7.5 },
  });
}
