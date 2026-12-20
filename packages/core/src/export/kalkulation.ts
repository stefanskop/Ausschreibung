/**
 * Kalkulationsblätter als Excel-Arbeitsmappe in Anlehnung an ÖNORM B 2061:
 * K3 (Mittellohnpreis), K6 (Gesamtzuschlag) und K7 (Preisermittlung je Position).
 */
import ExcelJS from 'exceljs';
import { betrag } from '../util/decimal.js';
import { allePositionen } from '../lv-ops.js';
import type { Leistungsverzeichnis } from '../model.js';
import { KOMPONENTEN_ARTEN, mittellohn, positionsPreis, type Zuschlaege } from '../kalkulation.js';
import { positionsSchluessel } from '../vergabe.js';
import { k3Rechnen, type K3Ergebnis, type K3Satz } from '../k3.js';
import { kBlaetterAusLv, type KBlaetter, type KBlattPosition } from '../kblaetter.js';
import { leereKalkulation, type Kalkulationsgrundlagen } from '../kalkulation.js';
import { normalizeDecimal } from '../util/decimal.js';
import { newId } from '../model.js';

/** Arbeitsblatt mit allen Ansätzen eines K3-Satzes (Bruttomittellohn) */
function k3Blatt(wb: ExcelJS.Workbook, s: K3Satz, e: K3Ergebnis, untertitel?: string) {
  const ws = wb.addWorksheet('K3 Bruttomittellohn');
  ws.columns = [{ width: 42 }, { width: 12 }, { width: 14 }, { width: 14 }, { width: 14 }];
  ws.getCell('A1').value = `K3 – Bruttomittellohn: ${s.name}`;
  ws.getCell('A1').font = { bold: true, size: 13 };
  if (untertitel) ws.getCell('A2').value = untertitel;
  const fett = (r: ExcelJS.Row) => { r.font = { bold: true }; };
  const wert = (text: string, v: string, fmt = '#,##0.0000', b = false) => {
    const r = ws.addRow([text, '', '', '', Number(v)]);
    r.getCell(5).numFmt = fmt;
    if (b) fett(r);
  };
  ws.addRow([]);
  fett(ws.addRow(['1. Partie', 'Gruppe', 'Anzahl', 'KV-Lohn', 'Überzahlung %']));
  for (const p of s.partie) ws.addRow([p.bezeichnung, p.gruppe ?? '', n(p.anzahl), n(p.kvLohn), n(p.ueberzahlungProzent) ?? 0]);
  wert('Mittellohn je Stunde', e.mittellohn, '#,##0.0000', true);
  ws.addRow([]);
  fett(ws.addRow(['2. Aufzahlungen']));
  ws.addRow(['Arbeitszeit je Woche / Überstunden je Woche', '', n(s.arbeitszeit.wochenstunden), n(s.arbeitszeit.ueberstundenJeWoche) ?? 0]);
  wert(`Überstundenzuschlag ${s.arbeitszeit.ueberstundenZuschlagProzent ?? 0} % (in % von ML)`, e.ueberstundenProzent);
  for (const zl of s.zulagen) ws.addRow([`${zl.bezeichnung}: ${zl.betragJeStunde} €/h für ${zl.anteilProzent} % der Stunden`]);
  wert('Zulagen in % von ML', e.zulagenProzent);
  if (Number(s.aufzahlungenProzent ?? 0)) wert('Weitere Aufzahlungen in %', s.aufzahlungenProzent!);
  wert('Aufzahlungen gesamt in %', e.aufzahlungenProzent, '#,##0.0000', true);
  ws.addRow([]);
  fett(ws.addRow(['3. Umgelegte Lohnnebenkosten', '', '', 'Tage', 'Stunden']));
  const zt = s.zeiten;
  ws.addRow(['Bezahlte Stunden je Jahr', '', '', '', Number(e.bezahlteStunden)]);
  for (const [t, v] of [['Urlaub', zt.urlaubstage], ['Feiertage', zt.feiertage], ['Krankenstand', zt.krankenstandstage], ['Sonstige bezahlte Freistellungen', zt.sonstigeTage]] as const) {
    if (Number(v ?? 0)) ws.addRow([t, '', '', Number(v)]);
  }
  if (Number(zt.ausfallstunden ?? 0)) ws.addRow(['Bezahlte Ausfallstunden', '', '', '', Number(zt.ausfallstunden)]);
  ws.addRow(['Nichtleistungsstunden', '', '', '', Number(e.nichtleistungsStunden)]);
  ws.addRow(['Produktive Stunden', '', '', '', Number(e.produktiveStunden)]);
  ws.addRow([`Sonderzahlungen (${zt.sonderzahlungenMonate ?? 0} Monatslöhne)`, '', '', '', Number(e.sonderzahlungsStunden)]);
  wert('Zeitanteil in % der produktiven Stunden', e.zeitanteilProzent);
  for (const a of s.abgaben) ws.addRow([`${a.bezeichnung} (${a.basis === 'lohn' ? 'auf Lohn' : 'auf Bruttolohn'})`, '', '', '', Number(a.prozent)]);
  wert('Umgelegte Lohnnebenkosten in %', e.lohnnebenkostenProzent, '#,##0.0000', true);
  ws.addRow([]);
  fett(ws.addRow(['4. Lohngebundene Kosten', '', '', 'Betrag', 'je']));
  for (const k of s.lohngebunden) ws.addRow([k.bezeichnung, '', '', Number(k.betrag), k.je === 'tag' ? 'Tag' : 'Stunde']);
  wert('Lohngebundene Kosten je Stunde', e.lohngebundenJeStunde);
  ws.addRow([]);
  fett(ws.addRow(['5. Mittellohnkosten je Stunde']));
  wert('Mittellohn', e.mittellohn);
  wert('Aufzahlungen', e.aufzahlungen);
  wert('Umgelegte Lohnnebenkosten', e.lohnnebenkosten);
  wert('Lohngebundene Kosten', e.lohngebundenJeStunde);
  wert('Mittellohnkosten', e.mittellohnkosten, '#,##0.0000', true);
  if (e.hinweise.length) { ws.addRow([]); for (const h of e.hinweise) ws.addRow([`Hinweis: ${h}`]); }
  return ws;
}

/** Einzelner K3-Satz als Excel-Datei */
export async function exportK3SatzXlsx(s: K3Satz): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Ausschreibung';
  k3Blatt(wb, s, k3Rechnen(s));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const n = (v?: string) => (v === undefined || v === '' ? undefined : Number(v));
const EUR = '#,##0.00';

export async function exportKalkulationXlsx(lv: Leistungsverzeichnis): Promise<Buffer> {
  const k = lv.kalkulation;
  if (!k) throw new Error('Für dieses LV gibt es keine Kalkulation.');
  const g = k.grundlagen;
  const ml = mittellohn(g);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Ausschreibung';
  const titel = [lv.kenndaten.vorhaben, [lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' ')].filter(Boolean).join(' – ');
  const kopf = (ws: ExcelJS.Worksheet, t: string) => {
    ws.getCell('A1').value = t;
    ws.getCell('A1').font = { bold: true, size: 13 };
    ws.getCell('A2').value = titel;
  };

  // K3
  const k3 = wb.addWorksheet('K3 Mittellohnpreis');
  kopf(k3, 'K3 – Mittellohnpreis');
  k3.columns = [{ width: 38 }, { width: 12 }, { width: 14 }, { width: 14 }];
  k3.addRow([]);
  k3.addRow(['Arbeitskraft', 'Anzahl', 'Lohn €/h', 'Summe €/h']).font = { bold: true };
  for (const a of g.arbeitskraefte) {
    const r = k3.addRow([a.bezeichnung, n(a.anzahl), n(a.stundenlohn), Number(betrag(a.anzahl, a.stundenlohn))]);
    r.getCell(3).numFmt = EUR; r.getCell(4).numFmt = EUR;
  }
  const zeile = (text: string, wert: string, fett = false) => {
    const r = k3.addRow([text, '', '', Number(wert)]);
    r.getCell(4).numFmt = '#,##0.0000';
    if (fett) r.font = { bold: true };
  };
  k3.addRow([]);
  zeile(`Mittellohn (${ml.anzahl.replace('.', ',')} Arbeitskräfte)`, ml.mittellohn, true);
  zeile(`Aufzahlungen ${g.aufzahlungenProzent ?? 0} %`, ml.aufzahlungen);
  zeile(`Umgelegte Lohnnebenkosten ${g.lohnnebenkostenProzent ?? 0} %`, ml.lohnnebenkosten);
  if (Number(ml.lohngebunden)) zeile('Sonstige lohngebundene Kosten', ml.lohngebunden);
  zeile('Mittellohnkosten', ml.mittellohnkosten, true);
  zeile(`Gesamtzuschlag Lohn ${ml.gesamtzuschlagLohn} %`, String(Number(ml.mittellohnpreis) - Number(ml.mittellohnkosten)));
  zeile('Mittellohnpreis', ml.mittellohnpreis, true);

  if (g.k3) k3Blatt(wb, g.k3.satz, g.k3.ergebnis, `${titel} – übernommen am ${g.k3.am.slice(0, 10)}`);

  // K6
  const k6 = wb.addWorksheet('K6 Gesamtzuschlag');
  kopf(k6, 'K6 – Gesamtzuschlag');
  k6.columns = [{ width: 38 }, { width: 14 }, { width: 14 }];
  k6.addRow([]);
  k6.addRow(['Zuschlag in % der Kosten', 'auf Lohn', 'auf Sonstiges']).font = { bold: true };
  const zs: [string, keyof Zuschlaege][] = [['Geschäftsgemeinkosten', 'geschaeftsgemeinkosten'], ['Bauzinsen', 'bauzinsen'], ['Wagnis', 'wagnis'], ['Gewinn', 'gewinn'], ['Sonstige Zuschläge', 'sonstige']];
  for (const [t, key] of zs) k6.addRow([t, n(g.zuschlagLohn[key]) ?? 0, n(g.zuschlagSonstiges[key]) ?? 0]);
  k6.addRow(['Gesamtzuschlag', Number(ml.gesamtzuschlagLohn), Number(ml.gesamtzuschlagSonstiges)]).font = { bold: true };

  // K7
  const k7 = wb.addWorksheet('K7 Preisermittlung', { views: [{ state: 'frozen', ySplit: 4 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
  kopf(k7, 'K7 – Preisermittlung je Position');
  const arten = KOMPONENTEN_ARTEN;
  k7.columns = [{ width: 11 }, { width: 40 }, { width: 6 }, { width: 11 }, { width: 9 }, { width: 11 }, ...arten.map(() => ({ width: 11 })), { width: 12 }, { width: 12 }, { width: 12 }, { width: 14 }];
  const h = k7.getRow(4);
  h.values = ['Pos.-Nr.', 'Kurztext', 'EH', 'Menge', 'Std/EH', 'Lohnkosten', ...arten.map((a) => a.titel), 'Preis Lohn', 'Preis Sonst.', 'EP', 'GB'];
  h.font = { bold: true };
  h.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE5E7EB' } }; });
  let summe = 0;
  for (const kk of allePositionen(lv)) {
    const pk = k.positionen[kk.pos.id];
    if (!pk || kk.pos.einheit === undefined) continue;
    const r = positionsPreis(g, pk, ml);
    const gb = Number(betrag(kk.pos.menge, r.ep));
    summe += gb;
    const row = k7.addRow([positionsSchluessel(kk.nr, kk.pos.mfv), kk.pos.stichwort ?? [kk.pos.stichwortKurz, kk.pos.stichwortLuecke].filter(Boolean).join(' '), kk.pos.einheit, n(kk.pos.menge), n(pk.aufwandswert), Number(r.kostenLohn),
      ...arten.map((a) => Number(r.jeArt[a.art])), Number(r.lohn), Number(r.sonstiges), Number(r.ep), gb]);
    for (let c = 6; c <= 10 + arten.length; c++) row.getCell(c).numFmt = EUR;
    row.getCell(4).numFmt = '#,##0.00';
    for (const c of pk.komponenten) {
      const e = r.komponenten.find((x) => x.id === c.id)!;
      const sub = k7.addRow(['', `   ${arten.find((a) => a.art === c.art)?.titel}: ${c.bezeichnung} – ${c.menge.replace('.', ',')} ${c.einheit ?? ''} × ${c.preis.replace('.', ',')} € (+${e.zuschlagProzent.replace('.', ',')} %)`]);
      sub.font = { italic: true, color: { argb: 'FF6B7280' }, size: 9 };
    }
  }
  const s = k7.addRow(['', 'Summe kalkulierter Positionen', '', '', '', '', ...arten.map(() => ''), '', '', '', summe]);
  s.font = { bold: true };
  s.getCell(10 + arten.length).numFmt = EUR;

  if (g.variablen?.length) {
    const vs = wb.addWorksheet('Variablen');
    kopf(vs, 'Kalkulationsvariablen');
    vs.columns = [{ width: 18 }, { width: 30 }, { width: 40 }];
    vs.addRow([]);
    vs.addRow(['Name', 'Ansatz', 'Beschreibung']).font = { bold: true };
    for (const v of g.variablen) vs.addRow([v.name, v.formel, v.text ?? '']);
  }

  // Maschinenlesbare Kopie aller K-Blätter für „K-Blätter importieren“ in einem anderen Projekt
  const daten = wb.addWorksheet(DATEN_BLATT, { state: 'veryHidden' });
  const json = JSON.stringify(kBlaetterAusLv(lv));
  for (let i = 0; i < json.length; i += 30000) daten.addRow([json.slice(i, i + 30000)]);

  return Buffer.from(await wb.xlsx.writeBuffer());
}

const DATEN_BLATT = 'K-Blätter-Daten';

const zellText = (v: ExcelJS.CellValue): string => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if ('result' in v && v.result !== undefined) return zellText(v.result as ExcelJS.CellValue);
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return String(v.text);
    return '';
  }
  return String(v).trim();
};
const zahlAus = (v: ExcelJS.CellValue) => normalizeDecimal(typeof v === 'number' ? String(v) : zellText(v));

/**
 * K-Blätter aus einer Excel-Arbeitsmappe lesen: vollständig aus einer K-Blätter-Ausgabe dieses Programms,
 * sonst (z.B. nachbearbeitete Mappen) K3-Arbeitskräfte, K6-Zuschläge und K7-Aufwandswerte aus den Tabellen.
 */
export async function kBlaetterAusXlsx(buf: Buffer | ArrayBuffer | Uint8Array, dateiname = 'Excel'): Promise<KBlaetter> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as ArrayBuffer);
  const daten = wb.getWorksheet(DATEN_BLATT);
  if (daten) {
    let json = '';
    daten.eachRow((r) => { json += zellText(r.getCell(1).value); });
    const k = JSON.parse(json) as KBlaetter;
    return { ...k, quelle: `${dateiname}${k.quelle ? ` (${k.quelle})` : ''}` };
  }
  const blatt = (re: RegExp) => wb.worksheets.find((w) => re.test(w.name));
  const g: Kalkulationsgrundlagen = { ...leereKalkulation().grundlagen, arbeitskraefte: [] };
  let gefunden = false;
  const k3 = blatt(/^K3/i);
  if (k3) {
    let inPartie = false;
    k3.eachRow((r) => {
      const a = zellText(r.getCell(1).value);
      if (/^Arbeitskraft$/i.test(a)) { inPartie = true; return; }
      if (inPartie) {
        const anzahl = zahlAus(r.getCell(2).value), lohn = zahlAus(r.getCell(3).value);
        if (!a || anzahl === undefined || lohn === undefined) { inPartie = false; return; }
        g.arbeitskraefte.push({ id: newId('ak'), bezeichnung: a, anzahl, stundenlohn: lohn });
        gefunden = true;
      }
      const m = /^(Aufzahlungen|Umgelegte Lohnnebenkosten)\s+([\d.,]+)\s*%/i.exec(a);
      if (m) { const v = normalizeDecimal(m[2]!); if (/^Aufz/i.test(m[1]!)) g.aufzahlungenProzent = v; else g.lohnnebenkostenProzent = v; }
      if (/^Sonstige lohngebundene/i.test(a)) g.lohngebundenJeStunde = zahlAus(r.getCell(4).value);
    });
  }
  const k6 = blatt(/^K6/i);
  const zs: [RegExp, keyof Kalkulationsgrundlagen['zuschlagLohn']][] = [[/^Geschäftsgemein/i, 'geschaeftsgemeinkosten'], [/^Bauzinsen/i, 'bauzinsen'], [/^Wagnis/i, 'wagnis'], [/^Gewinn/i, 'gewinn'], [/^Sonstige/i, 'sonstige']];
  if (k6) {
    k6.eachRow((r) => {
      const a = zellText(r.getCell(1).value);
      const z = zs.find(([re]) => re.test(a));
      if (!z) return;
      g.zuschlagLohn[z[1]] = zahlAus(r.getCell(2).value);
      g.zuschlagSonstiges[z[1]] = zahlAus(r.getCell(3).value);
      gefunden = true;
    });
  }
  const positionen: Record<string, KBlattPosition> = {};
  const k7 = blatt(/^K7/i);
  if (k7) {
    let spalten: Record<string, number> | undefined;
    k7.eachRow((r) => {
      const werte = Array.from({ length: r.cellCount }, (_, i) => zellText(r.getCell(i + 1).value));
      if (!spalten) {
        if (werte.some((w) => /^Pos/i.test(w)) && werte.some((w) => /Std/i.test(w))) {
          spalten = {};
          werte.forEach((w, i) => { if (/^Pos/i.test(w)) spalten!.nr = i + 1; else if (/^EH$/i.test(w)) spalten!.eh = i + 1; else if (/Std/i.test(w)) spalten!.std = i + 1; else if (/^Kurztext/i.test(w)) spalten!.text = i + 1; });
        }
        return;
      }
      const nr = spalten.nr ? zellText(r.getCell(spalten.nr).value).replace(/\s+/g, '') : '';
      const std = spalten.std ? zahlAus(r.getCell(spalten.std).value) : undefined;
      if (!/^\d{4,}/.test(nr) || std === undefined) return;
      positionen[nr] = { aufwandswert: std, komponenten: [], einheit: spalten.eh ? zellText(r.getCell(spalten.eh).value) || undefined : undefined, kurztext: spalten.text ? zellText(r.getCell(spalten.text).value) : undefined };
    });
  }
  if (!gefunden && !Object.keys(positionen).length) throw new Error('Die Datei enthält keine K-Blätter (Arbeitsblätter K3, K6 bzw. K7).');
  return { quelle: dateiname, grundlagen: gefunden ? g : undefined, positionen };
}
