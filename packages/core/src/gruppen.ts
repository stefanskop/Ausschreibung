/**
 * Summenebenen über den Leistungsgruppen: Obergruppen (OG) und Hauptgruppen (HG).
 * Zuordnung LG → OG → HG und Summen je Ebene. „Idente Positionen in HG/OG“ siehe identePositionen (wertung.ts).
 */
import { newId, type Leistungsverzeichnis, type Obergruppe } from './model.js';
import { lgSumme } from './calc.js';
import { fromScaled, toScaled } from './util/decimal.js';

export interface GruppenSummenZeile {
  ebene: 'hg' | 'og';
  nr: string;
  ueberschrift: string;
  summe: string;
  /** zugeordnete Leistungsgruppen */
  lgs: string[];
}

/** Obergruppe einer Leistungsgruppe (erste Zuordnung) */
export function obergruppeVon(lv: Leistungsverzeichnis, lgNr: string): Obergruppe | undefined {
  return lv.gruppierung?.obergruppen.find((o) => o.lgs.includes(lgNr));
}

/** Bezeichnung „HG 1 / OG 2“ einer Leistungsgruppe (leer ohne Zuordnung) */
export function gruppenBezeichnung(lv: Leistungsverzeichnis, lgNr: string): string {
  const og = obergruppeVon(lv, lgNr);
  if (!og) return '';
  return [og.hg ? `HG ${og.hg}` : '', `OG ${og.nr}`].filter(Boolean).join(' / ');
}

/** Summen je Obergruppe und Hauptgruppe (in LV-Reihenfolge; HG vor ihren OG) */
export function gruppenSummen(lv: Leistungsverzeichnis): GruppenSummenZeile[] {
  const g = lv.gruppierung;
  if (!g) return [];
  const lgSummen = new Map(lv.leistungsgruppen.map((lg) => [lg.nr, toScaled(lgSumme(lg), 2)]));
  const og = g.obergruppen.map((o) => {
    const lgs = o.lgs.filter((nr) => lgSummen.has(nr));
    return { ebene: 'og' as const, nr: o.nr, ueberschrift: o.ueberschrift ?? '', hg: o.hg, lgs, wert: lgs.reduce((s, nr) => s + lgSummen.get(nr)!, 0n) };
  });
  const zeilen: GruppenSummenZeile[] = [];
  for (const h of g.hauptgruppen) {
    const ogs = og.filter((o) => o.hg === h.nr);
    zeilen.push({ ebene: 'hg', nr: h.nr, ueberschrift: h.ueberschrift ?? '', lgs: ogs.flatMap((o) => o.lgs), summe: fromScaled(ogs.reduce((s, o) => s + o.wert, 0n), 2) });
    for (const o of ogs) zeilen.push({ ebene: 'og', nr: o.nr, ueberschrift: o.ueberschrift, lgs: o.lgs, summe: fromScaled(o.wert, 2) });
  }
  for (const o of og.filter((x) => !x.hg || !g.hauptgruppen.some((h) => h.nr === x.hg))) {
    zeilen.push({ ebene: 'og', nr: o.nr, ueberschrift: o.ueberschrift, lgs: o.lgs, summe: fromScaled(o.wert, 2) });
  }
  return zeilen;
}

/** Prüft die Gruppierung: doppelt zugeordnete oder unbekannte LG, OG mit unbekannter HG, doppelte Nummern */
export function gruppierungPruefen(lv: Leistungsverzeichnis): string[] {
  const g = lv.gruppierung;
  if (!g) return [];
  const fehler: string[] = [];
  const lgNrs = new Set(lv.leistungsgruppen.map((l) => l.nr));
  const gesehen = new Map<string, string>();
  for (const o of g.obergruppen) {
    for (const nr of o.lgs) {
      if (!lgNrs.has(nr)) fehler.push(`OG ${o.nr}: Leistungsgruppe ${nr} gibt es im LV nicht.`);
      else if (gesehen.has(nr)) fehler.push(`Leistungsgruppe ${nr} ist OG ${gesehen.get(nr)} und OG ${o.nr} zugeordnet.`);
      else gesehen.set(nr, o.nr);
    }
    if (o.hg && !g.hauptgruppen.some((h) => h.nr === o.hg)) fehler.push(`OG ${o.nr}: Hauptgruppe ${o.hg} gibt es nicht.`);
  }
  const doppelt = (nrs: string[], art: string) => nrs.filter((n, i) => nrs.indexOf(n) !== i).forEach((n) => fehler.push(`${art} ${n} ist doppelt vergeben.`));
  doppelt(g.obergruppen.map((o) => o.nr), 'OG');
  doppelt(g.hauptgruppen.map((h) => h.nr), 'HG');
  for (const lg of lv.leistungsgruppen) if (g.obergruppen.length && !gesehen.has(lg.nr)) fehler.push(`Leistungsgruppe ${lg.nr} ist keiner Obergruppe zugeordnet.`);
  return fehler;
}

/**
 * Leistungsgruppen einer Obergruppe (und optional Hauptgruppe) zuordnen; fehlende OG/HG werden angelegt.
 * Bereits einer anderen Obergruppe zugeordnete Leistungsgruppen bleiben dort.
 */
export function lgsInObergruppe(lv: Leistungsverzeichnis, lgNrs: string[], ogNr: string, hgNr?: string): void {
  const og = ogNr.trim(), hg = hgNr?.trim() || undefined;
  if (!og) return;
  const g = (lv.gruppierung ??= { hauptgruppen: [], obergruppen: [] });
  if (hg && !g.hauptgruppen.some((h) => h.nr === hg)) g.hauptgruppen.push({ id: newId('hg'), nr: hg });
  let ziel = g.obergruppen.find((o) => o.nr === og);
  if (!ziel) { ziel = { id: newId('og'), nr: og, hg, lgs: [] }; g.obergruppen.push(ziel); }
  else if (hg && !ziel.hg) ziel.hg = hg;
  for (const nr of lgNrs) if (!g.obergruppen.some((o) => o.lgs.includes(nr))) ziel.lgs.push(nr);
  const reihenfolge = lv.leistungsgruppen.map((l) => l.nr);
  ziel.lgs.sort((a, b) => reihenfolge.indexOf(a) - reihenfolge.indexOf(b));
}
