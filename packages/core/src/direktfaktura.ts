/**
 * Direktfaktura (Bearbeiten → Abrechnung → Direktfaktura) wie im Original: direkte Eingabe von AR- und
 * Korrekturmengen je Leistungsposition einer Rechnung. AR-Menge = eingereichte, Korrekturmenge = geprüfte Menge.
 * - F5 setzt die AR-Spalte im Bereich „Position von/bis“ auf null (ohne Grenzen die ganze Spalte),
 * - F6 übernimmt LV-, AR-, Korrektur- oder Prognosemengen in die AR- bzw. Korrekturspalte,
 * - in einem Projekt mit Aufmaßblättern entfällt die Direktfaktura („Rechnen → Abrechnung“ ersetzt die Mengen).
 * Kurzansicht (Anzeigen → Rechnung): Summe der Produkte aus Abrechnungsmenge und LV-Einheitspreis,
 * vor Preiserhöhungen, Nachlässen und Steuer.
 */
import { allePositionen } from './lv-ops.js';
import type { Leistungsverzeichnis } from './model.js';
import { abrechenbar, rechnungsMenge, type Rechnung, type RechnungsMenge } from './abrechnung.js';
import { positionsSchluessel } from './vergabe.js';
import { betrag, fromScaled, toScaled } from './util/decimal.js';

export type DirektfakturaSpalte = 'ar' | 'korrektur';
export type DirektfakturaQuelle = 'lv' | 'ar' | 'korrektur' | 'prognose';

export const DIREKTFAKTURA_QUELLEN: Record<DirektfakturaQuelle, string> = { lv: 'LV-Menge', ar: 'AR-Menge', korrektur: 'Korrekturmenge', prognose: 'Prognosemenge' };

/** Direktfaktura nur ohne Aufmaßblätter (sonst Mengen aus „Rechnen → Abrechnung“) */
export function direktfakturaErlaubt(lv: Leistungsverzeichnis): { erlaubt: boolean; grund?: string } {
  if (lv.abrechnung?.aufmassblaetter?.length) return { erlaubt: false, grund: 'Im Projekt sind Aufmaßblätter vorhanden. Die Mengen werden mit „Rechnen → Abrechnung“ aus den Aufmaßblättern ermittelt.' };
  return { erlaubt: true };
}

export interface DirektfakturaZeile { key: string; nr: string; stichwort: string; einheit?: string; lvMenge?: string; prognose?: string; ep?: string; ar?: string; korrektur?: string }

/** Abrechenbare Positionen in LV-Reihenfolge mit ihren Mengen in der Rechnung */
export function direktfakturaZeilen(lv: Leistungsverzeichnis, r: Rechnung): DirektfakturaZeile[] {
  const z: DirektfakturaZeile[] = [];
  for (const k of allePositionen(lv)) {
    if (!abrechenbar(lv, k.pos)) continue;
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    const m = r.mengen[key];
    z.push({ key, nr: k.nr + (k.pos.mfv ?? ''), stichwort: k.pos.stichwort ?? '', einheit: k.pos.einheit, lvMenge: k.pos.menge, prognose: k.pos.prognoseMenge, ep: k.pos.einheitspreis, ar: m?.eingereicht, korrektur: m?.geprueft });
  }
  return z;
}

/** Schlüssel der Positionen im Bereich von/bis (Positionsnummern, einschließlich; leer = ohne Grenze) */
export function positionsBereich(zeilen: { key: string; nr: string }[], von?: string, bis?: string): Set<string> {
  const norm = (s?: string) => s?.replace(/\s/g, '').toUpperCase() || undefined;
  const v = norm(von), b = norm(bis);
  const iv = v ? zeilen.findIndex((x) => x.nr.toUpperCase() === v || x.key.toUpperCase() === v) : 0;
  const ib = b ? zeilen.findIndex((x) => x.nr.toUpperCase() === b || x.key.toUpperCase() === b) : zeilen.length - 1;
  if (iv < 0) throw new Error(`Position ${von} nicht gefunden`);
  if (ib < 0) throw new Error(`Position ${bis} nicht gefunden`);
  return new Set(zeilen.slice(Math.min(iv, ib), Math.max(iv, ib) + 1).map((x) => x.key));
}

const feldVon = (s: DirektfakturaSpalte): keyof Pick<RechnungsMenge, 'eingereicht' | 'geprueft'> => (s === 'ar' ? 'eingereicht' : 'geprueft');
const aufraeumen = (r: Rechnung, key: string) => {
  const m = r.mengen[key];
  if (m && m.eingereicht === undefined && m.geprueft === undefined && !m.ausmass?.length && !m.vermerk && !m.zeitraeume?.length) delete r.mengen[key];
};

/** F5: Spalte im Bereich auf null setzen; liefert die Anzahl der geänderten Positionen */
export function direktfakturaNull(lv: Leistungsverzeichnis, r: Rechnung, spalte: DirektfakturaSpalte = 'ar', von?: string, bis?: string): number {
  const zeilen = direktfakturaZeilen(lv, r);
  const bereich = positionsBereich(zeilen, von, bis);
  const f = feldVon(spalte);
  let n = 0;
  for (const key of bereich) {
    const m = r.mengen[key];
    if (m?.[f] === undefined) continue;
    delete m[f];
    if (spalte === 'ar') delete m.ausmass;
    aufraeumen(r, key);
    n++;
  }
  return n;
}

/** F6: Mengen aus einer Quelle übernehmen (überschreibt vorhandene Werte); liefert die Anzahl der Positionen */
export function direktfakturaUebernehmen(lv: Leistungsverzeichnis, r: Rechnung, quelle: DirektfakturaQuelle, ziel: DirektfakturaSpalte, von?: string, bis?: string): number {
  const zeilen = direktfakturaZeilen(lv, r);
  const bereich = positionsBereich(zeilen, von, bis);
  const f = feldVon(ziel);
  let n = 0;
  for (const z of zeilen) {
    if (!bereich.has(z.key)) continue;
    const wert = quelle === 'lv' ? z.lvMenge : quelle === 'prognose' ? z.prognose : quelle === 'ar' ? z.ar : z.korrektur;
    if (wert === undefined || (quelle === ziel)) continue;
    const m = r.mengen[z.key] ?? (r.mengen[z.key] = {});
    m[f] = wert;
    if (ziel === 'ar') delete m.ausmass;
    n++;
  }
  return n;
}

/** Kurzansicht: Σ Abrechnungsmenge × LV-Einheitspreis (vor Preisgleitung, Nachlässen und Steuer) */
export function kurzansicht(lv: Leistungsverzeichnis, r: Rechnung): { summe: string; positionen: number } {
  let s = 0n, n = 0;
  for (const z of direktfakturaZeilen(lv, r)) {
    const m = rechnungsMenge(r, z.key, lv);
    if (m === undefined) continue;
    s += toScaled(betrag(m, z.ep ?? '0'), 2);
    n++;
  }
  return { summe: fromScaled(s, 2), positionen: n };
}
