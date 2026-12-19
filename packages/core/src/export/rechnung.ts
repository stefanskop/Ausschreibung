/**
 * Ausdruck einer Teil- oder Schlussrechnung (Rechnungsprüfung) als PDF:
 * Deckblatt mit Rechnungsaufbau und Positionsliste mit kumulierten Mengen.
 */
import type { Leistungsverzeichnis } from '../model.js';
import { abrechnungsstand, eingereichteMenge, zaehltInAbrechnung } from '../abrechnung.js';
import { betrag, formatDecimal, fromScaled, toScaled } from '../util/decimal.js';
import { pdfAusDefinition } from './pdf.js';
import ExcelJS from 'exceljs';
import { beteiligterKurz, beteiligterLesen } from '../beteiligte.js';
import { HAFTBRIEF_ARTEN, rechnungsFristen } from '../rechnungswesen.js';
import { allePositionen } from '../lv-ops.js';
import { toPlainText } from '../richtext.js';
import { rechnungSummen } from '../rechnungsverwaltung.js';
export { rechnungSummen };

export interface RechnungDruckOptionen {
  /** nur Deckblatt mit Rechnungsaufbau */
  nurDeckblatt?: boolean;
  /** Gliederung der Positionsliste: einzelne Positionen (Standard) oder Summen je Leistungsgruppe */
  gliederung?: 'positionen' | 'lg';
  /** Rechnungsart als Text, z.B. „Teilschlussrechnung“ (Standard aus der Rechnung) */
  rechnungsart?: string;
  /** Rechnungsnummer für den Druck */
  rechnungsnummer?: string;
  /** zusätzliche Textzeile unter dem Titel */
  textzeile?: string;
  /** Text für die Endsumme (Standard „Rechnungsbetrag brutto“) */
  endsummeText?: string;
  /** Zusammenstellung (Rechnungsaufbau) drucken, Standard ja; wahlweise auf eigener Seite */
  zusammenstellung?: boolean;
  zusammenstellungNeueSeite?: boolean;
  /** Preise unterdrücken: Positionsliste nur mit Mengen */
  preiseUnterdruecken?: boolean;
  /** Nummer der ersten Seite */
  ersteSeite?: number;
  /** Deckblatt: mit Kopfdaten (Standard) oder ohne Kopfdaten und Unterschriften */
  deckblatt?: 'mit' | 'ohne';
  /** Druckmaske: Positionen einzeilig (Standard) oder zweizeilig (Kurztext in eigener Zeile) */
  druckmaske?: 'einzeilig' | 'zweizeilig';
  /** Rechnungskopf: Anschrift des Auftragnehmers oder Auftraggebers als Briefkopf */
  rechnungskopf?: 'keiner' | 'auftragnehmer' | 'auftraggeber';
  /** Langtexte unter den Positionen mitdrucken */
  langtexte?: boolean;
  /** Fehlerprotokoll (Mehrmengen, fehlende Prüfmengen, Preisgleitung) anhängen */
  fehlerprotokoll?: boolean;
  /** Abstand vor jeder Mengenposition in mm */
  abstandMm?: number;
  /** Deckungsrücklass nach Umsatzsteuer in Prozent vom Bruttobetrag */
  ruecklassNachUstProzent?: string;
  /** Korrektur (brutto, davon USt), bis zu zwei Zeilen */
  korrekturen?: { brutto: string; ust?: string }[];
  /** Skontobetrag, der vom Endbetrag abgezogen wird */
  skonto?: string;
  /**
   * abzüglich: bisherige Rechnungen netto (Standard, kumulative Rechnung), erhaltene Zahlungen bzw.
   * gestellte Rechnungen aus der Rechnungsverwaltung (brutto, nach der USt) oder keine Abzüge
   */
  abzueglich?: 'bisherige' | 'zahlungen' | 'rechnungen' | 'keine';
}

/** Zahlungsbetrag: Brutto − Deckungsrücklass nach USt (kaufmännisch gerundet) + Korrekturen − Skonto */
export function zahlungsbetrag(brutto: string, o: Pick<RechnungDruckOptionen, 'ruecklassNachUstProzent' | 'korrekturen' | 'skonto'>): { ruecklassNachUst: string; betrag: string; mitAbzuegen: boolean } {
  const sc = (v?: string) => toScaled(v?.trim() ? v.trim().replace(',', '.') : '0', 2);
  const p = o.ruecklassNachUstProzent?.trim() ? toScaled(o.ruecklassNachUstProzent.replace(',', '.'), 3) : 0n;
  const b = toScaled(brutto, 2);
  const z = b * p;
  const rnu = z / 100000n + ((z % 100000n) * 2n >= 100000n ? 1n : 0n);
  const korr = (o.korrekturen ?? []).reduce((s, k) => s + sc(k.brutto), 0n);
  const skonto = sc(o.skonto);
  return { ruecklassNachUst: fromScaled(rnu, 2), betrag: fromScaled(b - rnu + korr - skonto, 2), mitAbzuegen: rnu !== 0n || korr !== 0n || skonto !== 0n };
}

/** Projektinfovariablen für Textzeile und Endsummentext */
export const PROJEKTINFO_VARIABLEN: Record<string, string> = {
  '{Vorhaben}': 'Bauvorhaben', '{LV}': 'LV-Code und Bezeichnung', '{Rechnung}': 'Rechnungsart und Nummer',
  '{Datum}': 'Rechnungsdatum', '{LeistungBis}': 'Leistung bis', '{RechnungsnummerAN}': 'Rechnungsnummer des Auftragnehmers',
};

export async function exportRechnungPdf(lv: Leistungsverzeichnis, nr: number, optionen: RechnungDruckOptionen = {}): Promise<Buffer> {
  const a = lv.abrechnung;
  const r = a?.rechnungen.find((x) => x.nr === nr);
  if (!a || !r) throw new Error(`Rechnung ${nr} nicht gefunden`);
  const stand = abrechnungsstand(lv);
  const e = stand.rechnungen.find((x) => x.nr === nr)!;
  const idx = stand.rechnungen.findIndex((x) => x.nr === nr);
  const f = (v?: string, d = 2) => (v === undefined ? '' : formatDecimal(v, d));
  const titel = `${optionen.rechnungsart?.trim() ? `${optionen.rechnungsart.trim()}${r.art === 'schluss' ? '' : ` Nr. ${r.nr}`}` : r.art === 'schluss' ? 'Schlussrechnung' : `${r.nr}. Teilrechnung`}${r.status === 'geprueft' ? ' – geprüft' : ''}`;
  const ohnePreis = !!optionen.preiseUnterdruecken;
  const dat = (d?: string) => (d ? d.split('-').reverse().join('.') : '');
  const variablen = (t?: string) => t?.trim() ? t.trim().replace(/\{(Vorhaben|LV|Rechnung|Datum|LeistungBis|RechnungsnummerAN)\}/g, (_, k: string) => ({
    Vorhaben: lv.kenndaten.vorhaben ?? '', LV: [lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' '),
    Rechnung: r.art === 'schluss' ? 'Schlussrechnung' : `${r.nr}. Teilrechnung`, Datum: dat(r.datum), LeistungBis: dat(r.leistungBis), RechnungsnummerAN: r.rechnungsNrAn ?? '',
  })[k] ?? '') : undefined;
  optionen = { ...optionen, textzeile: variablen(optionen.textzeile), endsummeText: variablen(optionen.endsummeText) };
  const sb = rechnungSummen(lv, nr, optionen);
  const rv = a.rechnungsverwaltung;
  const abzArt = optionen.abzueglich ?? 'bisherige';
  const n0 = (v: string) => toScaled(v, 2) !== 0n;
  const mitAbzuegen = n0(sb.ruecklassNachUst) || n0(sb.abzueglich) || n0(sb.korrekturen) || n0(sb.skonto) || sb.zahlungsbetrag !== sb.brutto;
  const rnuProzent = toScaled(optionen.ruecklassNachUstProzent?.replace(',', '.') || '0', 3);
  const korr = (optionen.korrekturen ?? []).filter((k) => k.brutto?.trim());
  const sc = (v?: string) => toScaled(v?.trim() ? v.trim().replace(',', '.') : '0', 2);
  const neg = (v: string) => f(fromScaled(-toScaled(v, 2), 2));

  const aufbau: unknown[][] = [
    ['Leistung LV-Positionen (kumuliert)', { text: f(e.leistungPositionen), alignment: 'right' }],
    ['Regieleistungen (kumuliert)', { text: f(e.leistungRegie), alignment: 'right' }],
    ...e.zuschlaege.map((z) => [`${z.bezeichnung} ${f(z.prozent, 2)} %${z.entfallen ? ' (entfällt: Mindergrenze unterschritten)' : z.begrenzt ? ` (Bemessung begrenzt auf ${f(z.basis)})` : ''}`, { text: f(z.betrag), alignment: 'right' }]),
    [`Nachlass ${f(e.nachlassProzent, 2)} %`, { text: f(e.nachlass), alignment: 'right' }],
    ...(a.preisgleitung?.aktiv ? [['Preisgleitung (kumuliert)', { text: f(e.preisgleitung), alignment: 'right' }]] : []),
    [{ text: 'Gesamtleistung netto', bold: true }, { text: f(e.gesamtleistung), alignment: 'right', bold: true }],
    [`${e.ruecklassArt} ${f(e.ruecklassProzent, 2)} %${e.ruecklassAbgeloest ? ` (${f(e.ruecklassAbgeloest)} durch Haftbrief abgelöst)` : ''}`, { text: f(e.ruecklass), alignment: 'right' }],
    ...(sb.mitBisherigen ? [['Abzüglich bisherige Rechnungen', { text: f(e.bisherige), alignment: 'right' }]] : []),
    ...(sb.zusatz.zeilen.length ? [
      ['Zwischensumme netto', { text: f(sb.basis), alignment: 'right' }],
      ...sb.zusatz.zeilen.map((z) => [`${z.text}${z.k === '%' && !z.text.includes('%') ? ` ${f(z.wert, 2)} %` : ''}`, { text: f(z.betrag), alignment: 'right' }]),
    ] : []),
    [{ text: 'Rechnungsbetrag netto', bold: true }, { text: f(sb.netto), alignment: 'right', bold: true }],
    [`Umsatzsteuer ${f(e.ustProzent, 0)} %`, { text: f(sb.ust), alignment: 'right' }],
    [{ text: mitAbzuegen ? 'Rechnungsbetrag brutto' : optionen.endsummeText?.trim() || 'Rechnungsbetrag brutto', bold: true }, { text: f(sb.brutto), alignment: 'right', bold: true }],
    ...(n0(sb.ruecklassNachUst) ? [[`Deckungsrücklass nach USt ${f(fromScaled(rnuProzent, 3), 2)} %`, { text: neg(sb.ruecklassNachUst), alignment: 'right' }]] : []),
    ...(abzArt === 'zahlungen' || abzArt === 'rechnungen' ? [[abzArt === 'zahlungen' ? 'Abzüglich erhaltene Zahlungen' : 'Abzüglich gestellte Rechnungen', { text: neg(sb.abzueglich), alignment: 'right' }]] : []),
    ...korr.map((k) => [`Korrektur${k.ust?.trim() ? ` (davon USt ${f(k.ust.trim().replace(',', '.'))})` : ''}`, { text: f(fromScaled(sc(k.brutto), 2)), alignment: 'right' }]),
    ...(n0(sb.skonto) ? [['Skonto', { text: neg(sb.skonto), alignment: 'right' }]] : []),
    ...(mitAbzuegen ? [[{ text: optionen.endsummeText?.trim() || 'Zahlungsbetrag', bold: true }, { text: f(sb.zahlungsbetrag), alignment: 'right', bold: true }]] : []),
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
  const zweizeilig = optionen.druckmaske === 'zweizeilig';
  const abstand = Math.max(0, Math.min(10, optionen.abstandMm ?? 0)) * 2.835;
  const langtexte = new Map<string, string>();
  if (optionen.langtexte) for (const k of allePositionen(lv)) { const t = toPlainText(k.pos.langtext).trim(); if (t) langtexte.set(k.nr + (k.pos.mfv ?? ''), t); }
  const fehlende: string[] = [];
  for (const p of optionen.gliederung === 'lg' ? [] : stand.positionen) {
    const m = p.mengen[idx];
    if (m === undefined) continue;
    const rm = r.mengen[p.key];
    if (rm && rm.geprueft === undefined && eingereichteMenge(r, p.key, lv) !== undefined) fehlende.push(p.nr);
    const bisher = idx > 0 ? p.mengen[idx - 1] : undefined;
    const ueber = p.auftragsmenge !== undefined && Number(m) > Number(p.auftragsmenge);
    const nrText = `${p.nr}${p.nachtrag ? ` ${p.nachtrag}` : ''}`;
    if (zweizeilig) zeilen.push([{ text: nrText, fontSize: 7, bold: true, margin: [0, abstand, 0, 0] }, { text: p.stichwort, fontSize: 7, colSpan: 8, margin: [0, abstand, 0, 0] }, {}, {}, {}, {}, {}, {}, {}]);
    zeilen.push([
      { text: zweizeilig ? '' : nrText, fontSize: 7, margin: [0, zweizeilig ? 0 : abstand, 0, 0] },
      { text: zweizeilig ? '' : p.stichwort, fontSize: 7, margin: [0, zweizeilig ? 0 : abstand, 0, 0] },
      { text: p.einheit ?? '', fontSize: 7 },
      { text: ohnePreis ? '' : f(p.ep), alignment: 'right', fontSize: 7 },
      { text: f(p.auftragsmenge, 3), alignment: 'right', fontSize: 7 },
      { text: f(bisher, 3), alignment: 'right', fontSize: 7 },
      { text: f(eingereichteMenge(r, p.key, lv), 3), alignment: 'right', fontSize: 7 },
      { text: f(rm?.geprueft, 3), alignment: 'right', fontSize: 7, color: ueber ? '#b91c1c' : undefined },
      { text: ohnePreis ? '' : f(betrag(m, p.ep ?? '0')), alignment: 'right', fontSize: 7 },
    ]);
    const lt = langtexte.get(p.key);
    if (lt) zeilen.push([{ text: '' }, { text: lt, fontSize: 6.5, color: '#374151', colSpan: 8 }, {}, {}, {}, {}, {}, {}, {}]);
  }
  const lgZeilen: unknown[][] = [[{ text: 'LG', bold: true }, { text: 'Bezeichnung', bold: true }, { text: 'Leistung kumuliert', bold: true, alignment: 'right' }, { text: 'davon diese Rechnung', bold: true, alignment: 'right' }]];
  if (optionen.gliederung === 'lg') {
    const vorher = idx > 0 ? stand.rechnungen[idx - 1]!.leistungJeLg : {};
    for (const lg of lv.leistungsgruppen) {
      const kum = e.leistungJeLg[lg.nr];
      if (kum === undefined) continue;
      lgZeilen.push([lg.nr, lg.ueberschrift ?? '', { text: f(kum), alignment: 'right' }, { text: f(String(Math.round((Number(kum) - Number(vorher[lg.nr] ?? 0)) * 100) / 100)), alignment: 'right' }]);
    }
  }

  const ang = a.rechnungsangaben ?? {};
  const fristen = rechnungsFristen(ang, r);
  const ag = lv.kenndaten.auftraggeber ? beteiligterKurz(beteiligterLesen(lv.kenndaten.auftraggeber)) : '';
  const an = lv.kenndaten.bieter ? beteiligterKurz(beteiligterLesen(lv.kenndaten.bieter)) : '';
  const datum = (d?: string) => (d ? d.split('-').reverse().join('.') : '');
  const kopf: [string, string][] = ([
    ['Auftraggeber', [ag, ang.uidAuftraggeber && `UID ${ang.uidAuftraggeber}`].filter(Boolean).join(' · ')],
    ['Auftragnehmer', [an, ang.uidAuftragnehmer && `UID ${ang.uidAuftragnehmer}`].filter(Boolean).join(' · ')],
    ['Auftrag', [ang.auftragsreferenz, ang.auftragsdatum && `vom ${datum(ang.auftragsdatum)}`].filter(Boolean).join(' ')],
    ['Rechnungsnummer AN', r.rechnungsNrAn ?? ''],
    ['Rechnungsdatum', datum(r.datum)],
    ['Eingang', datum(r.eingangAm)],
    ['Leistungszeitraum', [datum(r.leistungVon), datum(r.leistungBis)].filter(Boolean).join(' bis ')],
    ['Zahlbar bis', datum(fristen.faelligAm)],
    ['Skonto', fristen.skontoBis ? `${f(ang.skontoProzent)} % bei Zahlung bis ${datum(fristen.skontoBis)}` : ''],
    ['Bankverbindung', [ang.iban, ang.bic, ang.bank].filter(Boolean).join(' · ')],
  ] as [string, string][]).filter(([, v]) => v);
  const pgPerioden = a.preisgleitung?.aktiv ? e.preisgleitungPerioden : [];
  const hb = r.haftbriefId ? a.haftbriefe?.find((h) => h.id === r.haftbriefId) : undefined;
  if (optionen.rechnungsnummer?.trim()) kopf.unshift(['Rechnungsnummer', optionen.rechnungsnummer.trim()]);
  const mitZs = optionen.zusammenstellung !== false;
  const ohneKopf = optionen.deckblatt === 'ohne';
  const briefkopfQuelle = optionen.rechnungskopf === 'auftragnehmer' ? lv.kenndaten.bieter : optionen.rechnungskopf === 'auftraggeber' ? lv.kenndaten.auftraggeber : undefined;
  const briefkopf = briefkopfQuelle ? beteiligterKurz(beteiligterLesen(briefkopfQuelle)) : '';
  const deckblatt: unknown[] = [
    briefkopf ? { text: briefkopf, fontSize: 8, color: '#374151', margin: [0, 0, 0, 10] } : '',
    { text: titel, fontSize: 16, bold: true, margin: [0, 0, 0, optionen.textzeile ? 2 : 8] },
    optionen.textzeile?.trim() ? { text: optionen.textzeile.trim(), margin: [0, 0, 0, 8] } : '',
    kopf.length && !ohneKopf ? { table: { widths: [120, '*'], body: kopf.map(([k, v]) => [{ text: k, color: '#6b7280' }, v]) }, layout: 'noBorders', margin: [0, 0, 0, 12] } : '',
    mitZs ? { table: { widths: ['*', 120], body: aufbau }, layout: 'lightHorizontalLines', margin: [0, 0, 0, 10], ...(optionen.zusammenstellungNeueSeite ? { pageBreak: 'before' } : {}) } : '',
    hb ? { text: `Haftbrief: ${HAFTBRIEF_ARTEN[hb.art]}, ${hb.bank}${hb.nummer ? ` Nr. ${hb.nummer}` : ''}, ${f(hb.betrag)} €${hb.gueltigBis ? `, gültig bis ${datum(hb.gueltigBis)}` : ''}`, fontSize: 8, margin: [0, 0, 0, 6] } : '',
    pgPerioden.length ? {
      table: { headerRows: 1, widths: [40, 50, '*', 70, 70], body: [
        ['Periode', 'Monat', 'Indexänderung (wirksam)', { text: 'Leistung', alignment: 'right' }, { text: 'Preisgleitung', alignment: 'right' }].map((t) => (typeof t === 'string' ? { text: t, bold: true, fontSize: 8 } : { ...t, bold: true, fontSize: 8 })),
        ...pgPerioden.map((p) => [
          { text: `${p.nr}.`, fontSize: 8 }, { text: p.monat ?? '', fontSize: 8 },
          { text: [...p.aenderungen.map((x) => `${x.index}: ${f(x.aenderungProzent, 2)} % (${f(x.wirksamProzent, 2)} %)`), ...p.fehler].join('; '), fontSize: 8, color: p.fehler.length ? '#b91c1c' : undefined },
          { text: f(p.basis), alignment: 'right', fontSize: 8 }, { text: f(p.betrag), alignment: 'right', fontSize: 8 },
        ]),
      ] }, layout: 'lightHorizontalLines', margin: [0, 0, 0, 10],
    } : '',
    e.mehrmengen.length ? { text: `Mehrmengen gegenüber Auftrag: ${e.mehrmengen.map((x) => x.pos).join(', ')}`, fontSize: 8, color: '#b91c1c', margin: [0, 0, 0, 8] } : '',
    r.anmerkung ? { text: `Anmerkung: ${r.anmerkung}`, margin: [0, 4, 0, 0], fontSize: 9 } : '',
    rv?.zusatzText?.trim() ? { text: rv.zusatzText.trim(), margin: [0, 4, 0, 0], fontSize: 9 } : '',
    ...sb.fehler.map((x) => ({ text: x, color: '#b91c1c', fontSize: 8, margin: [0, 2, 0, 0] })),
    ohneKopf ? '' : { columns: [{ text: '\n\n____________________________\nsachlich richtig', fontSize: 8 }, { text: '\n\n____________________________\nrechnerisch richtig', fontSize: 8 }, { text: '\n\n____________________________\nzur Zahlung freigegeben', fontSize: 8 }], margin: [0, 18, 0, 0] },
  ];

  const erste = Math.max(1, optionen.ersteSeite ?? 1);
  return pdfAusDefinition({
    pageSize: 'A4',
    pageMargins: [40, 50, 30, 40],
    header: { text: `${lv.kenndaten.vorhaben ?? ''} – ${[lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' ')}`, margin: [40, 20, 30, 0], fontSize: 8 },
    footer: (c: number, t: number) => ({ text: `Seite ${c + erste - 1} von ${t + erste - 1}`, alignment: 'right', fontSize: 8, margin: [40, 10, 30, 0] }),
    content: [
      ...deckblatt,
      ...(optionen.nurDeckblatt ? [] : optionen.gliederung === 'lg' ? [
        { text: 'Leistung je Leistungsgruppe', bold: true, margin: [0, 6, 0, 4], pageBreak: 'before' },
        { table: { headerRows: 1, widths: [30, '*', 100, 100], body: lgZeilen }, layout: 'lightHorizontalLines' },
      ] : [
        { text: 'Positionen (kumulierte Mengen)', bold: true, margin: [0, 6, 0, 4], pageBreak: 'before' },
        { table: { headerRows: 1, widths: [48, '*', 22, 40, 42, 42, 46, 42, 52], body: zeilen }, layout: 'lightHorizontalLines' },
      ]),
      ...(optionen.fehlerprotokoll ? [
        { text: 'Fehlerprotokoll', bold: true, fontSize: 11, margin: [0, 6, 0, 4], pageBreak: 'before' },
        { ul: [
          ...e.mehrmengen.map((x) => `Position ${x.pos}: Menge über der Auftragsmenge`),
          ...fehlende.map((x) => `Position ${x}: eingereichte Menge noch nicht geprüft`),
          ...(a.preisgleitung?.aktiv ? e.preisgleitungPerioden.flatMap((p) => p.fehler.map((x) => `Preisgleitung Periode ${p.nr}: ${x}`)) : []),
        ].concat(e.mehrmengen.length || fehlende.length ? [] : ['Keine Fehler gefunden.']), fontSize: 8 },
      ] : []),
    ],
    defaultStyle: { font: 'Roboto', fontSize: 9 },
  });
}

/** Leistungsmeldung: Leistung je Leistungsgruppe und Abrechnungsperiode (Zuwachs und kumuliert) */
export async function exportLeistungsmeldungXlsx(lv: Leistungsverzeichnis): Promise<Buffer> {
  const stand = abrechnungsstand(lv);
  const re = [...(lv.abrechnung?.rechnungen ?? [])].sort((x, y) => x.nr - y.nr);
  const lgs = lv.leistungsgruppen.map((l) => ({ nr: l.nr, titel: l.ueberschrift ?? '' }));
  const auftragJeLg = new Map<string, number>();
  for (const k of allePositionen(lv)) {
    if (!zaehltInAbrechnung(lv, k.pos)) continue;
    auftragJeLg.set(k.lg.nr, (auftragJeLg.get(k.lg.nr) ?? 0) + Number(betrag(k.pos.menge, k.pos.einheitspreis ?? '0')));
  }
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Leistungsmeldung', { views: [{ state: 'frozen', xSplit: 2, ySplit: 4 }] });
  ws.addRow([`Leistungsmeldung – ${[lv.kenndaten.vorhaben, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' – ')}`]).font = { bold: true, size: 13 };
  ws.addRow(['Leistung LV-Positionen netto je Abrechnungsperiode (Zuwachs); Regie, Nachlass und Preisgleitung gesondert']);
  ws.addRow([]);
  const perioden = re.map((r) => `${r.art === 'schluss' ? 'SR' : `${r.nr}. TR`}${r.leistungBis ? ` bis ${r.leistungBis.split('-').reverse().join('.')}` : ''}`);
  ws.addRow(['LG', 'Bezeichnung', 'Auftrag', ...perioden, 'kumuliert', '% vom Auftrag']).font = { bold: true };
  ws.getColumn(1).width = 6; ws.getColumn(2).width = 36;
  for (let c = 3; c <= perioden.length + 5; c++) { ws.getColumn(c).width = 15; ws.getColumn(c).numFmt = '#,##0.00'; }
  const zeile = (lg: string, titel: string, werte: number[], auftragWert?: number) => {
    const kum = werte.reduce((s, v) => s + v, 0);
    ws.addRow([lg, titel, auftragWert ?? null, ...werte, kum, auftragWert ? Math.round((kum / auftragWert) * 10000) / 100 : null]);
  };
  for (const lg of lgs) {
    const kumuliert = stand.rechnungen.map((e) => Number(e.leistungJeLg[lg.nr] ?? 0));
    if (!kumuliert.some((v) => v) && !auftragJeLg.get(lg.nr)) continue;
    zeile(lg.nr, lg.titel, kumuliert.map((v, i) => Math.round((v - (kumuliert[i - 1] ?? 0)) * 100) / 100), auftragJeLg.get(lg.nr));
  }
  const diff = (f: (e: (typeof stand.rechnungen)[number]) => string) => stand.rechnungen.map((e, i) => Math.round((Number(f(e)) - (i ? Number(f(stand.rechnungen[i - 1]!)) : 0)) * 100) / 100);
  zeile('', 'Regieleistungen', diff((e) => e.leistungRegie));
  if (stand.rechnungen.some((e) => e.zuschlaege.length)) zeile('', 'Aufschläge/Nachlässe', diff((e) => String(e.zuschlaege.reduce((s, z) => s + Number(z.betrag), 0))));
  zeile('', 'Nachlass', diff((e) => e.nachlass));
  if (lv.abrechnung?.preisgleitung?.aktiv) zeile('', 'Preisgleitung', diff((e) => e.preisgleitung));
  const summe = ws.addRow(['', 'Gesamtleistung netto', Number(stand.auftragssumme), ...diff((e) => e.gesamtleistung), Number(stand.rechnungen.at(-1)?.gesamtleistung ?? 0), Number(stand.abgerechnetProzent)]);
  summe.font = { bold: true };
  return Buffer.from(await wb.xlsx.writeBuffer());
}
