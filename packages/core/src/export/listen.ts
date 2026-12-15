/** Ausschreibungslisten als PDF: wesentliche Positionen, Zusatzpositionen, Lückentexte, Schuttmassenberechnung */
import { LUECKEN_ARTEN, lueckentexte, schuttmassen, wesentlichePositionen, zusatzpositionen, type ListenPosition } from '../ausschreibungslisten.js';
import type { Leistungsverzeichnis } from '../model.js';
import { vergabeAnmerkungen } from '../vergabe.js';
import { aufmassAnmerkungen } from '../aufmassblatt.js';
import { formatDecimal } from '../util/decimal.js';
import { basVergleich } from '../stundenkontrolle.js';
import { allePositionen } from '../lv-ops.js';
import { positionsSchluessel } from '../vergabe.js';
import { pdfAusDefinition } from './pdf.js';

export type ListenArt = 'wesentlich' | 'zusatz' | 'luecken' | 'schutt' | 'anmerkungen' | 'aufmass' | 'bas' | 'basvergleich';
export const LISTEN_TITEL: Record<ListenArt, string> = { wesentlich: 'Wesentliche Positionen', zusatz: 'Zusatzpositionen', luecken: 'Lückentexte', schutt: 'Schuttmassenberechnung', anmerkungen: 'Anmerkungen zu den Angeboten', aufmass: 'Anmerkungen zu den Aufmaßblättern', bas: 'Bauarbeitsschlüssel (Kontierungsliste)', basvergleich: 'BAS-Vergleich Soll/Ist-Stunden' };

const GRAU = '#6b7280';
const f3 = (v?: string) => (v === undefined ? '' : formatDecimal(v, 3));
const r = (text: string, extra: Record<string, unknown> = {}) => ({ text, alignment: 'right', ...extra });
const kopf = (...t: string[]) => t.map((x, i) => ({ text: x, bold: true, ...(i >= 3 && x !== 'Text' && x !== 'Kurztext' ? { alignment: 'right' } : {}) }));

function positionsTabelle(z: ListenPosition[]) {
  return z.length
    ? { table: { headerRows: 1, widths: [60, '*', 30, 70], body: [kopf('Pos.-Nr.', 'Kurztext', 'EH', 'Menge'), ...z.map((p) => [p.key, p.stichwort, p.einheit ?? '', r(f3(p.menge))])] }, layout: 'lightHorizontalLines' }
    : { text: 'Keine Positionen.', italics: true };
}

export async function exportAusschreibungslistePdf(lv: Leistungsverzeichnis, art: ListenArt): Promise<Buffer> {
  const titel = LISTEN_TITEL[art];
  const k = lv.kenndaten;
  const content: unknown[] = [
    { text: titel, fontSize: 15, bold: true, margin: [0, 0, 0, 2] },
    { text: [k.vorhaben, [k.lvCode, k.lvBezeichnung].filter(Boolean).join(' ')].filter(Boolean).join(' – '), color: GRAU, margin: [0, 0, 0, 10] },
  ];
  if (art === 'wesentlich') content.push(positionsTabelle(wesentlichePositionen(lv)));
  else if (art === 'zusatz') content.push(positionsTabelle(zusatzpositionen(lv)));
  else if (art === 'aufmass') {
    const z = aufmassAnmerkungen(lv);
    content.push(z.length ? {
      table: {
        headerRows: 1, widths: [45, 70, 60, '*'],
        body: [kopf('Blatt', 'Bauteil', 'Pos.-Nr.', 'Text'), ...z.map((a) => [a.blattNr, a.bauteil ?? '', a.position ?? { text: 'Blatt', italics: true, color: GRAU }, a.art === 'pruefvermerk' ? { text: a.text, color: '#b91c1c' } : a.text])],
      },
      layout: 'lightHorizontalLines',
    } : { text: 'Keine Anmerkungen oder Prüfvermerke.', italics: true });
  } else if (art === 'bas') {
    // Kontierungshilfe für Polier und Vorarbeiter: Schlüssel mit den zugeordneten Positionen, ohne Stunden
    const tabelle = new Map((lv.controlling?.basTabelle ?? []).map((b) => [b.nr.trim() || '0', b.bezeichnung]));
    const jeBas = new Map<string, string[][]>();
    for (const k of allePositionen(lv)) {
      const pk = lv.kalkulation?.positionen[k.pos.id];
      if (!pk?.aufwandswert || k.pos.einheit === undefined) continue;
      const nr = pk.bas?.trim() || '0';
      jeBas.set(nr, [...(jeBas.get(nr) ?? []), [positionsSchluessel(k.nr, k.pos.mfv), k.pos.stichwort ?? k.pos.stichwortKurz ?? '']]);
    }
    for (const nr of tabelle.keys()) if (!jeBas.has(nr)) jeBas.set(nr, []);
    const nrn = [...jeBas.keys()].sort((a, b) => (Number(a) - Number(b)) || a.localeCompare(b));
    content.push(nrn.length ? {
      table: {
        headerRows: 1, widths: [40, 150, 60, '*'],
        body: [kopf('BAS', 'Tätigkeit', 'Pos.-Nr.', 'Kurztext'), ...nrn.flatMap((nr) => {
          const pos = jeBas.get(nr)!;
          const t = tabelle.get(nr) ?? (nr === '0' ? 'nicht zugeordnet' : '');
          return pos.length ? pos.map((p, i) => [i ? '' : { text: nr, bold: true }, i ? '' : t, p[0], p[1]]) : [[{ text: nr, bold: true }, t, '', '']];
        })],
      },
      layout: 'lightHorizontalLines',
    } : { text: 'Keine Bauarbeitsschlüssel erfasst.', italics: true });
  } else if (art === 'basvergleich') {
    const v = basVergleich(lv);
    const f2 = (x: string) => formatDecimal(x, 2);
    content.push(v.zeilen.length ? {
      table: {
        headerRows: 1, widths: [40, '*', 65, 65, 60, 50],
        body: [kopf('BAS', 'Tätigkeit', 'Soll-Std.', 'Ist-Std.', 'Delta', 'Delta %'),
          ...v.zeilen.map((z) => [z.nr, z.bezeichnung, r(f2(z.sollStunden)), r(f2(z.istStunden)), r(f2(z.delta), Number(z.delta) > 0 ? { color: '#b91c1c' } : {}), r(z.deltaProzent === '?' ? '?' : f2(z.deltaProzent))]),
          ['', { text: 'Summe', bold: true }, r(f2(v.summe.soll), { bold: true }), r(f2(v.summe.ist), { bold: true }), r(f2(v.summe.delta), { bold: true }), '']],
      },
      layout: 'lightHorizontalLines',
    } : { text: 'Keine Soll- oder Ist-Stunden.', italics: true });
    content.push({ text: '„?“: nur Soll- oder nur Ist-Stunden vorhanden (Kalkulation oder Stundenbericht prüfen).', fontSize: 8, color: GRAU, margin: [0, 8, 0, 0] });
  } else if (art === 'anmerkungen') {
    const z = vergabeAnmerkungen(lv);
    content.push(z.length ? {
      table: {
        headerRows: 1, widths: [90, 55, 120, 50, '*'],
        body: [kopf('Bieter', 'Pos.-Nr.', 'Kurztext', 'EP', 'Anmerkung'), ...z.map((a, i) => [
          i && z[i - 1]!.bieter === a.bieter ? '' : { text: a.bieter, bold: true }, a.schluessel ?? { text: 'Angebot', italics: true, color: GRAU }, a.stichwort ?? '',
          r(a.ep ? formatDecimal(a.ep, 2) : ''), a.anmerkung])],
      },
      layout: 'lightHorizontalLines',
    } : { text: 'Keine Anmerkungen erfasst.', italics: true });
  } else if (art === 'luecken') {
    const z = lueckentexte(lv);
    content.push(z.length ? {
      table: {
        headerRows: 1, widths: [60, 150, 90, '*'],
        body: [kopf('Pos.-Nr.', 'Kurztext', 'Art', 'Text'), ...z.flatMap((p) => p.luecken.map((l, i) => [i ? '' : p.key, i ? '' : p.stichwort, { text: LUECKEN_ARTEN[l.art], color: GRAU }, l.text ? l.text : { text: '(offen)', italics: true, color: '#b91c1c' }]))],
      },
      layout: 'lightHorizontalLines',
    } : { text: 'Keine Lückentexte.', italics: true });
  } else {
    const gruppen = schuttmassen(lv);
    if (!gruppen.length) content.push({ text: 'Keine Positionen mit Stoffgruppe.', italics: true });
    for (const g of gruppen) {
      content.push({ text: `Stoffgruppe ${g.stoffgruppe}${g.faktor ? ` (Faktor ${formatDecimal(g.faktor, 4)} ${g.einheit ?? ''} je Einheit)` : ''}`, bold: true, margin: [0, 8, 0, 4] });
      content.push({
        table: {
          headerRows: 1, widths: [60, '*', 30, 70, 70],
          body: [kopf('Pos.-Nr.', 'Kurztext', 'EH', 'Menge', g.einheit ? `Masse ${g.einheit}` : 'Masse'),
            ...g.positionen.map((p) => [p.key, p.stichwort, p.einheit ?? '', r(f3(p.menge)), r(f3(p.masse))]),
            ...Object.entries(g.mengen).map(([e, m]) => ['', { text: `Summe ${e}`, bold: true }, e, r(f3(m), { bold: true }), '']),
            ...(g.masse ? [['', { text: 'Summe Masse', bold: true }, '', '', r(`${f3(g.masse)} ${g.einheit ?? ''}`, { bold: true })]] : [])],
        },
        layout: 'lightHorizontalLines',
      });
    }
  }
  return pdfAusDefinition({
    pageSize: 'A4', pageMargins: [40, 50, 40, 50], defaultStyle: { font: 'Roboto', fontSize: 9 },
    header: { text: `${titel} – ${k.vorhaben ?? ''}`, fontSize: 8, color: GRAU, margin: [40, 20, 40, 0] },
    footer: (c: number, t: number) => ({ text: `Seite ${c} von ${t}`, alignment: 'right', fontSize: 8, color: GRAU, margin: [40, 15, 40, 0] }),
    content,
  });
}
