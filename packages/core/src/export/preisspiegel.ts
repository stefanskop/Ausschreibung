/**
 * Ausdruck des Preisspiegels als Excel-Tabelle und PDF (Querformat).
 */
import ExcelJS from 'exceljs';
import type { Leistungsverzeichnis } from '../model.js';
import { formatDecimal, fromScaled, toScaled } from '../util/decimal.js';
import { mittellohn, positionsPreis } from '../kalkulation.js';
import { MENGENBASEN, positionsSchluessel, preisspiegel, type Mengenbasis, type Preisspiegel } from '../vergabe.js';
import { allePositionen } from '../lv-ops.js';
import { pdfAusDefinition } from './pdf.js';
import { abcAnalyse, identePositionen } from '../wertung.js';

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

export interface PreisspiegelDruckOptionen {
  /** Vergleichsmenge: LV- oder Prognosemenge */
  mengenbasis?: Mengenbasis;
  /** nur diese Leistungsgruppen */
  lgs?: string[];
  /** nur diese Bieter (IDs); Rang bleibt wie im ganzen Preisspiegel */
  bieter?: string[];
  /** Druckvariante: 4 Bieter je Seite im Hochformat oder 6 im Querformat */
  variante?: 'hoch4' | 'quer6';
  /** Positionsauswahl von/bis (Positionsschlüssel, z.B. 011202A) */
  von?: string;
  bis?: string;
  /** nur Positionen mit dieser Markierung */
  markierung?: string;
  mitMittelwert?: boolean;
  mitBilligst?: boolean;
  /** eigener Preis: Einheitspreis im LV (Kostenschätzung) */
  mitEigenemPreis?: boolean;
  mitAnmerkungen?: boolean;
  mitBieterdaten?: boolean;
  /** eigene Kosten je Einheit aus der Kalkulation (Lohn- und Sonstige Kosten ohne Zuschlag) */
  mitEigenenKosten?: boolean;
  /** fehlende Preise im Ausdruck ersetzen (Mittelwert, Billigst- oder Höchstpreis der anderen Bieter) */
  fehlendePreise?: 'mittel' | 'billigst' | 'hoechst';
  /** Vergleichsbieter für die Differenzzeile (Bieter-ID); ohne Angabe der Billigstbieter */
  vergleichsbieter?: string;
  /** Ausführungsvariante „ZZ|Variantennummer“; ohne Angabe die Normalausführung */
  ausfuehrung?: string;
  /** LV-Nachlass des Bieters in die Einheitspreise einrechnen */
  nachlaesseEinrechnen?: boolean;
}

/** Betrag (2 Nachkommastellen) um einen Prozentsatz vermindern, kaufmännisch gerundet */
export function abzueglich(wert: string, prozent: string): string {
  const w = toScaled(wert, 2), p = toScaled(prozent, 3);
  const z = w * (100000n - p);
  const q = z / 100000n, r = z % 100000n;
  return fromScaled(q + (r * 2n >= 100000n ? 1n : r * 2n <= -100000n ? -1n : 0n), 2);
}

export async function exportPreisspiegelPdf(lv: Leistungsverzeichnis, psOderOpt: Preisspiegel | PreisspiegelDruckOptionen = {}): Promise<Buffer> {
  const o: PreisspiegelDruckOptionen = 'zeilen' in psOderOpt ? {} : psOderOpt;
  const ps = 'zeilen' in psOderOpt ? psOderOpt : preisspiegel(lv, { mengenbasis: o.mengenbasis });
  const f = (v?: string) => (v === undefined ? '' : formatDecimal(v));
  // Positionsauswahl
  const eigene = new Map<string, { ep?: string; m?: string; kosten?: string }>();
  const kalk = lv.kalkulation, ml = kalk && o.mitEigenenKosten ? mittellohn(kalk.grundlagen) : undefined;
  for (const k of allePositionen(lv)) {
    const pk = kalk && ml ? kalk.positionen[k.pos.id] : undefined;
    const pp = pk && kalk && ml ? positionsPreis(kalk.grundlagen, pk, ml) : undefined;
    eigene.set(positionsSchluessel(k.nr, k.pos.mfv), { ep: k.pos.einheitspreis, m: k.pos.markierung, kosten: pp ? formatDecimal(fromScaled((toScaled(pp.kostenLohn, 4) + toScaled(pp.kostenSonstiges, 4) + 50n) / 100n, 2), 2) : undefined });
  }
  // Nachlass je Bieter (für „Aufschläge/Nachlässe in die Einheitspreise einrechnen“)
  const nachlassVon = (bieterId: string) => {
    const p = lv.vergabe?.angebote.find((a) => a.bieterId === bieterId)?.nachlassProzent;
    return o.nachlaesseEinrechnen && p && toScaled(p, 3) !== 0n ? p : undefined;
  };
  // Ersatzpreis für fehlende Preise
  const ersatz = (z: Preisspiegel['zeilen'][number]): string | undefined => {
    if (!o.fehlendePreise) return undefined;
    if (o.fehlendePreise === 'mittel') return z.mittel;
    if (o.fehlendePreise === 'billigst') return z.min;
    const eps = z.zellen.filter((c) => !c.nichtAngeboten && c.ep !== undefined).map((c) => toScaled(c.ep!, 2));
    return eps.length ? fromScaled(eps.reduce((a, b) => (b > a ? b : a)), 2) : undefined;
  };
  const gbAus = (ep: string, menge?: string) => fromScaled((toScaled(ep, 2) * toScaled(menge ?? '0', 3) + 500n) / 1000n, 2);
  const ersetzt = ps.bieter.map(() => 0n);
  const lgSet = o.lgs?.length ? new Set(o.lgs) : undefined;
  const von = o.von?.trim(), bis = o.bis?.trim();
  const mark = o.markierung?.trim().toUpperCase();
  const zeilen = ps.zeilen.filter((z) => (!lgSet || lgSet.has(z.lg)) && (!von || z.schluessel >= von) && (!bis || z.schluessel.slice(0, bis.length) <= bis)
    && (!mark || eigene.get(z.schluessel)?.m === mark));
  const teilauswahl = zeilen.length !== ps.zeilen.length;
  // Bieter in Seitengruppen
  const alle = ps.bieter.map((b, i) => ({ b, i })).filter(({ b }) => !o.bieter?.length || o.bieter.includes(b.bieterId));
  const jeSeite = o.variante === 'hoch4' ? 4 : o.variante === 'quer6' ? 6 : Math.max(1, alle.length);
  const gruppen: (typeof alle)[] = [];
  for (let i = 0; i < alle.length; i += jeSeite) gruppen.push(alle.slice(i, i + jeSeite));
  if (!gruppen.length) gruppen.push([]);
  const anmerkung = (bieterId: string, key: string) => lv.vergabe?.angebote.find((a) => a.bieterId === bieterId)?.preise[key]?.anmerkung;
  const extra = [o.mitEigenemPreis && 'eigen', o.mitEigenenKosten && 'kosten', o.mitBilligst && 'billigst', o.mitMittelwert && 'mittel'].filter(Boolean) as ('eigen' | 'kosten' | 'billigst' | 'mittel')[];
  const EXTRA_TITEL = { eigen: 'Eigener EP', kosten: 'Eigene Kosten', billigst: 'Billigst EP', mittel: 'Mittel EP' };

  const content: unknown[] = [];
  if (o.mitBieterdaten) {
    const daten = alle.map(({ b }) => { const x = lv.vergabe?.bieter.find((y) => y.id === b.bieterId); return [b.rang ? `${b.rang}.` : '', b.name, [x?.strasse, [x?.plz, x?.ort].filter(Boolean).join(' ')].filter(Boolean).join(', '), [x?.telefon, x?.email].filter(Boolean).join(' · '), x?.kontaktperson ?? '']; });
    content.push({ text: 'Bieter', bold: true, margin: [0, 0, 0, 4] }, { table: { headerRows: 1, widths: [20, '*', '*', '*', 90], body: [['Rang', 'Name', 'Anschrift', 'Telefon / E-Mail', 'Ansprechperson'].map((t) => ({ text: t, bold: true })), ...daten] }, layout: 'lightHorizontalLines', fontSize: 7, margin: [0, 0, 0, 10] });
  }
  gruppen.forEach((gr, gi) => {
    const bieterKopf = gr.map(({ b }) => ({ text: `${b.rang ? `${b.rang}. ` : ''}${b.name}`, bold: true, alignment: 'center', colSpan: 2 }));
    const body: unknown[][] = [
      [{ text: 'Pos.-Nr.', bold: true }, { text: 'Kurztext', bold: true }, { text: 'Menge', bold: true }, ...extra.map((e) => ({ text: EXTRA_TITEL[e], bold: true, alignment: 'right' })), ...bieterKopf.flatMap((k) => [k, {}])],
      ['', '', '', ...extra.map(() => ''), ...gr.flatMap(() => [{ text: 'EP', bold: true, alignment: 'right' }, { text: 'GB', bold: true, alignment: 'right' }])],
    ];
    const breite = 3 + extra.length + gr.length * 2;
    for (const z of zeilen) {
      body.push([
        { text: `${z.schluessel}${PZ[z.positionsart ?? ''] ? ` ${PZ[z.positionsart ?? '']}` : ''}`, fontSize: 7 },
        { text: z.stichwort, fontSize: 7 },
        { text: `${f(z.menge)} ${z.einheit ?? ''}`, fontSize: 7, alignment: 'right' },
        ...extra.map((e) => ({ text: e === 'kosten' ? (eigene.get(z.schluessel)?.kosten ?? '') : f(e === 'eigen' ? eigene.get(z.schluessel)?.ep : e === 'billigst' ? z.min : z.mittel), fontSize: 7, alignment: 'right', italics: true })),
        ...gr.flatMap(({ b, i }): Record<string, unknown>[] => {
          const c = z.zellen[i]!;
          const nl = nachlassVon(b.bieterId);
          if (c.nichtAngeboten || c.ep === undefined) {
            const e = ersatz(z);
            if (e === undefined) return [{ text: 'n. a.', fontSize: 7, colSpan: 2, alignment: 'center' }, {}];
            const ep = nl ? abzueglich(e, nl) : e, gb = gbAus(ep, z.menge);
            if (z.zaehlt) ersetzt[i]! += toScaled(gb, 2);
            return [
              { text: `${f(ep)}*`, fontSize: 7, alignment: 'right', italics: true, color: '#6b7280' },
              { text: `${f(gb)}*`, fontSize: 7, alignment: 'right', italics: true, color: '#6b7280' },
            ];
          }
          const ep = nl ? abzueglich(c.ep, nl) : c.ep, gb = nl && c.gb !== undefined ? abzueglich(c.gb, nl) : c.gb;
          return [
            { text: f(ep), fontSize: 7, alignment: 'right', bold: c.billigst, fillColor: c.auffaellig ? (c.auffaellig === 'hoch' ? '#fecaca' : '#fde68a') : undefined },
            { text: f(gb), fontSize: 7, alignment: 'right', color: z.zaehlt ? undefined : '#6b7280' },
          ];
        }),
      ]);
      if (o.mitAnmerkungen) {
        const notizen = gr.map(({ b }) => anmerkung(b.bieterId, z.schluessel) ? `${b.name}: ${anmerkung(b.bieterId, z.schluessel)}` : '').filter(Boolean);
        if (notizen.length) body.push([{ text: '', fontSize: 6 }, { text: notizen.join(' · '), colSpan: breite - 1, fontSize: 6.5, italics: true, color: '#1d4ed8' }, ...Array(breite - 2).fill({})]);
      }
    }
    const summe = (titel: string, werte: string[]) =>
      body.push([{ text: titel, bold: true, colSpan: 3 + extra.length }, ...Array(2 + extra.length).fill({}), ...werte.flatMap((w) => [{ text: w, bold: true, alignment: 'right', colSpan: 2 }, {}])]);
    const sel = <T,>(xs: T[]) => gr.map(({ i }) => xs[i]!);
    for (const l of ps.lgSummen) if (!lgSet || lgSet.has(l.nr)) summe(`Summe LG ${l.nr} ${l.ueberschrift}`, sel(l.summen).map(f));
    if (!teilauswahl) {
      summe('Summe netto', gr.map(({ b }) => f(b.summe)));
      summe('Nachlass', gr.map(({ b }) => `${b.nachlassProzent === '0' ? '' : `${b.nachlassProzent} = `}${f(b.nachlass)}`));
      summe('Gesamtpreis netto', gr.map(({ b }) => f(b.netto)));
      if (o.fehlendePreise && gr.some(({ i }) => ersetzt[i]! !== 0n)) {
        summe('Gesamtpreis inkl. ersetzter Preise*', gr.map(({ b, i }) => f(fromScaled(toScaled(b.netto, 2) + ersetzt[i]!, 2))));
      }
      const vgl = o.vergleichsbieter ? ps.bieter.find((b) => b.bieterId === o.vergleichsbieter) : undefined;
      if (vgl) {
        const basis = toScaled(vgl.netto, 2);
        summe(`Differenz zu ${vgl.name}`, gr.map(({ b }) => {
          if (b.bieterId === vgl.bieterId) return 'Vergleichsbieter';
          const d = toScaled(b.netto, 2) - basis;
          return `${f(fromScaled(d, 2))}${basis !== 0n ? ` (${formatDecimal(String(Number(d) * 100 / Number(basis)), 1)} %)` : ''}`;
        }));
      } else summe('Differenz zum Billigstbieter', gr.map(({ b }) => (b.differenzZumBesten !== undefined ? `${f(b.differenzZumBesten)} (${formatDecimal(b.differenzProzent, 1)} %)` : b.ausgeschieden ? 'ausgeschieden' : 'unvollständig')));
      const va = o.ausfuehrung ? ps.varianten.find((v) => `${v.zz}|${v.variantennummer}` === o.ausfuehrung) : undefined;
      if (va) {
        summe(`Mehr-/Minderkosten Variante ZZ ${va.zz} / V ${va.variantennummer}`, sel(va.differenz).map((d) => (d === undefined ? 'unvollständig' : f(d))));
        summe(`Gesamtpreis netto mit Variante`, gr.map(({ i }) => (va.netto[i] === undefined ? 'unvollständig' : `${f(va.netto[i])}${va.rang[i] ? ` (Rang ${va.rang[i]})` : ''}`)));
      }
    }
    content.push({
      table: { headerRows: 2, widths: o.variante === 'hoch4' ? [42, '*', 40, ...extra.map(() => 34), ...gr.flatMap(() => [34, 42])] : [48, '*', 50, ...extra.map(() => 42), ...gr.flatMap(() => [42, 52])], body },
      layout: { hLineWidth: () => 0.3, vLineWidth: () => 0.3, hLineColor: () => '#d1d5db', vLineColor: () => '#d1d5db' },
      ...(gi > 0 ? { pageBreak: 'before' } : {}),
    });
  });
  content.push({ text: `Fett = billigster Einheitspreis. Markiert = Abweichung vom Median über ${formatDecimal(ps.grenzeProzent, 0)} % (rot höher, gelb niedriger) oder Preis 0.${ps.mengenbasis !== 'lv' ? ` Vergleichsmenge: ${MENGENBASEN.find((m) => m.wert === ps.mengenbasis)?.text ?? 'Prognosemenge'}.` : ''}${o.fehlendePreise ? ` * = fehlender Preis ersetzt durch ${{ mittel: 'Mittelwert', billigst: 'Billigstpreis', hoechst: 'Höchstpreis' }[o.fehlendePreise]}.` : ''}${o.nachlaesseEinrechnen ? ' Nachlässe der Bieter in die Einheitspreise eingerechnet.' : ''}${teilauswahl ? ' Positionsauswahl: Gesamtsummen nicht gedruckt.' : ''}`, fontSize: 7, margin: [0, 8, 0, 0] });

  return pdfAusDefinition({
    pageSize: 'A4',
    pageOrientation: o.variante === 'hoch4' ? 'portrait' : 'landscape',
    pageMargins: [30, 40, 30, 35],
    header: { text: `Preisspiegel – ${lv.kenndaten.vorhaben ?? ''} – ${[lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' ')}`, margin: [30, 15, 30, 0], fontSize: 9 },
    footer: (current: number, total: number) => ({ text: `Seite ${current} von ${total}`, alignment: 'right', fontSize: 8, margin: [30, 10, 30, 0] }),
    content,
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

const pdfKopf = (lv: Leistungsverzeichnis, titel: string, zusatz?: string): unknown[] => [
  { text: titel, fontSize: 15, bold: true, margin: [0, 0, 0, 2] },
  { text: [lv.kenndaten.vorhaben, [lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' ')].filter(Boolean).join(' – '), color: '#6b7280', margin: [0, 0, 0, zusatz ? 2 : 10] },
  ...(zusatz ? [{ text: zusatz, color: '#6b7280', margin: [0, 0, 0, 10] }] : []),
];
const fussPdf = (titel: string) => (seite: number, von: number) => ({ columns: [{ text: titel, color: '#6b7280' }, { text: `Seite ${seite} von ${von}`, alignment: 'right', color: '#6b7280' }], margin: [40, 10, 40, 0], fontSize: 8 });

/**
 * Abweichungsanalyse: alle Einheitspreise, die mehr als die Spekulationsgrenze vom Median abweichen
 * (oder 0 sind), je Bieter mit Median, Abweichung und Auswirkung auf den Positionspreis.
 */
export async function exportAbweichungsanalysePdf(lv: Leistungsverzeichnis, optionen: { mengenbasis?: Mengenbasis } = {}): Promise<Buffer> {
  const ps = preisspiegel(lv, optionen);
  const content: unknown[] = pdfKopf(lv, 'Abweichungsanalyse', `Einheitspreise mit mehr als ${formatDecimal(ps.grenzeProzent, 1)} % Abweichung vom Median sowie Preise von 0`);
  let gesamt = 0;
  ps.bieter.forEach((b, i) => {
    const zeilen = ps.zeilen.filter((z) => z.zellen[i]?.auffaellig);
    if (!zeilen.length) return;
    gesamt += zeilen.length;
    const body: unknown[][] = [[
      { text: 'Pos.-Nr.', bold: true }, { text: 'Kurztext', bold: true }, { text: 'EH', bold: true },
      ...['Menge', 'EP Bieter', 'Median EP', 'Abw. %', 'Differenz GB'].map((t) => ({ text: t, bold: true, alignment: 'right' })),
    ]];
    for (const z of zeilen) {
      const c = z.zellen[i]!;
      const diff = c.ep !== undefined && z.median !== undefined && z.menge !== undefined ? String(Math.round((Number(c.ep) - Number(z.median)) * Number(z.menge) * 100) / 100) : undefined;
      body.push([
        z.schluessel, z.stichwort, z.einheit ?? '',
        { text: z.menge !== undefined ? formatDecimal(z.menge, 3) : '', alignment: 'right' },
        { text: c.ep !== undefined ? formatDecimal(c.ep, 2) : '', alignment: 'right', color: c.auffaellig === 'hoch' ? '#b91c1c' : '#1d4ed8', bold: true },
        { text: z.median !== undefined ? formatDecimal(z.median, 2) : '', alignment: 'right' },
        { text: c.auffaellig === 'null' ? 'EP 0' : c.abweichung !== undefined ? formatDecimal(c.abweichung, 1) : '', alignment: 'right' },
        { text: diff !== undefined ? formatDecimal(diff, 2) : '', alignment: 'right' },
      ]);
    }
    content.push(
      { text: `${b.name}${b.rang ? ` (Rang ${b.rang})` : ''} – ${zeilen.length} auffällige Preise`, bold: true, fontSize: 11, margin: [0, 8, 0, 4] },
      { table: { headerRows: 1, widths: [55, '*', 26, 50, 55, 55, 42, 60], body }, layout: 'lightHorizontalLines' },
    );
  });
  if (!gesamt) content.push({ text: ps.bieter.length ? 'Keine auffälligen Einheitspreise.' : 'Keine Angebote vorhanden.', italics: true });
  return pdfAusDefinition({ pageSize: 'A4', pageMargins: [40, 40, 40, 50], content, footer: fussPdf('Abweichungsanalyse'), defaultStyle: { font: 'Roboto', fontSize: 8.5 } });
}

/** Alternative Varianten: Mehr-/Minderkosten und Rang je Bieter, wenn statt der Normalausführung die Variante beauftragt wird */
export async function exportVariantenPdf(lv: Leistungsverzeichnis, optionen: { mengenbasis?: Mengenbasis } = {}): Promise<Buffer> {
  const ps = preisspiegel(lv, optionen);
  const content: unknown[] = pdfKopf(lv, 'Alternative Varianten', 'Wahlpositionen statt der zugehörigen Normalpositionen (Zuordnungskennzeichen und Variantennummer)');
  if (!ps.varianten.length) content.push({ text: 'Das LV enthält keine Varianten (Wahlpositionen).', italics: true });
  else {
    const body: unknown[][] = [[{ text: 'Variante', bold: true }, { text: 'Positionen', bold: true }, ...ps.bieter.map((b) => ({ text: b.name, bold: true, alignment: 'right' }))]];
    body.push([{ text: 'Normalausführung', italics: true }, '', ...ps.bieter.map((b) => ({ text: `${formatDecimal(b.netto, 2)}${b.rang ? `\nRang ${b.rang}` : ''}`, alignment: 'right' }))]);
    for (const v of ps.varianten) {
      body.push([
        `ZZ ${v.zz} / V ${v.variantennummer}`, { text: v.positionen.join(', '), fontSize: 7.5 },
        ...ps.bieter.map((_, i) => ({
          text: v.netto[i] === undefined ? 'nicht vollständig' : `${formatDecimal(v.netto[i]!, 2)}\n${Number(v.differenz[i]) >= 0 ? '+' : ''}${formatDecimal(v.differenz[i]!, 2)}${v.rang[i] ? ` · Rang ${v.rang[i]}` : ''}`,
          alignment: 'right', color: v.rang[i] === 1 ? '#047857' : undefined,
        })),
      ]);
    }
    content.push({ table: { headerRows: 1, widths: [80, 110, ...ps.bieter.map(() => '*')], body }, layout: 'lightHorizontalLines' });
    content.push({ text: 'Je Zelle: Gesamtpreis netto mit dieser Variante, darunter Mehr-/Minderkosten gegenüber der Normalausführung und Rang.', color: '#6b7280', margin: [0, 6, 0, 0] });
  }
  return pdfAusDefinition({ pageSize: 'A4', pageOrientation: ps.bieter.length > 4 ? 'landscape' : 'portrait', pageMargins: [40, 40, 40, 50], content, footer: fussPdf('Alternative Varianten'), defaultStyle: { font: 'Roboto', fontSize: 8.5 } });
}

/**
 * Idente Positionen (in HG/OG): gleiche Leistung an mehreren Stellen des LV mit den Einheitspreisen je Bieter;
 * uneinheitlich bepreiste Leistungen eines Bieters sind rot markiert.
 */
export async function exportIdentePdf(lv: Leistungsverzeichnis, optionen: { nurHgOg?: boolean } = {}): Promise<Buffer> {
  const gruppen = identePositionen(lv, optionen);
  const titel = optionen.nurHgOg ? 'Idente Positionen in HG/OG' : 'Idente Positionen';
  const content: unknown[] = pdfKopf(lv, titel, optionen.nurHgOg
    ? 'Gleiche Leistungen (Einheit, Stichwort, Grund- und Langtext) in verschiedenen Obergruppen bzw. Hauptgruppen'
    : 'Gleiche Leistungen (Einheit, Stichwort, Grund- und Langtext) an mehreren Stellen des LV');
  if (optionen.nurHgOg && !lv.gruppierung?.obergruppen.length) content.push({ text: 'Das LV ist nicht in Ober- und Hauptgruppen gegliedert (Bearbeiten › Gliederung HG/OG).', italics: true });
  else if (!gruppen.length) content.push({ text: 'Keine identen Positionen gefunden.', italics: true });
  const bieter = gruppen[0]?.bieter.map((b) => b.name) ?? [];
  for (const g of gruppen) {
    const body: unknown[][] = [[
      { text: 'Pos.-Nr.', bold: true }, ...(g.gruppen ? [{ text: 'HG/OG', bold: true }] : []),
      ...bieter.map((n) => ({ text: n, bold: true, alignment: 'right' })),
    ]];
    g.positionen.forEach((key, j) => body.push([
      key, ...(g.gruppen ? [g.gruppen[j] ?? ''] : []),
      ...g.bieter.map((b) => ({ text: b.eps[j] !== undefined ? formatDecimal(b.eps[j]!, 2) : '–', alignment: 'right', color: b.uneinheitlich ? '#b91c1c' : undefined, bold: b.uneinheitlich })),
    ]));
    if (g.bieter.some((b) => b.uneinheitlich)) body.push([
      { text: 'Spanne', italics: true }, ...(g.gruppen ? [''] : []),
      ...g.bieter.map((b) => ({ text: b.spanneProzent ? `${formatDecimal(b.spanneProzent, 1)} %` : '', alignment: 'right', italics: true })),
    ]);
    content.push(
      { text: `${g.stichwort}${g.einheit ? ` (${g.einheit})` : ''}`, bold: true, margin: [0, 8, 0, 3] },
      { table: { headerRows: 1, widths: [60, ...(g.gruppen ? [70] : []), ...bieter.map(() => '*')], body }, layout: 'lightHorizontalLines' },
    );
  }
  return pdfAusDefinition({ pageSize: 'A4', pageOrientation: bieter.length > 5 ? 'landscape' : 'portrait', pageMargins: [40, 40, 40, 50], content, footer: fussPdf(titel), defaultStyle: { font: 'Roboto', fontSize: 8.5 } });
}
