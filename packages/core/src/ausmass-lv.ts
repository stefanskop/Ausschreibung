/**
 * Mengenermittlung im LV: LV-weite Variablen und Mengenverweise zwischen Positionen.
 */
import type { Leistungsverzeichnis, Position } from './model.js';
import { allePositionen } from './lv-ops.js';
import { ausmassAuswerten, FormelFehler, type RechenUmgebung } from './mengenermittlung.js';
import { normalizeDecimal, toScaled } from './util/decimal.js';
import { positionsSchluessel } from './vergabe.js';

/**
 * Rechenumgebung für die Mengenermittlung eines LV. Ein Verweis auf eine
 * Position mit eigener Mengenermittlung rechnet diese aus (auch verkettet),
 * sonst gilt die eingetragene LV-Menge.
 */
export function lvUmgebung(lv: Leistungsverzeichnis): RechenUmgebung {
  const index = new Map<string, Position>();
  for (const k of allePositionen(lv)) index.set(positionsSchluessel(k.nr, k.pos.mfv).toUpperCase(), k.pos);
  const laufend = new Set<string>();
  const cache = new Map<string, string | undefined>();
  const umg: RechenUmgebung = {
    variablen: lv.ausmassVariablen,
    menge: (key) => {
      const p = index.get(key);
      if (!p) throw new FormelFehler(`Position [${key}] gibt es in diesem LV nicht`);
      if (!p.mengenermittlung?.length) return normalizeDecimal(p.menge);
      if (cache.has(key)) return cache.get(key);
      if (laufend.has(key)) throw new FormelFehler(`Zirkelbezug über Position [${key}]`);
      laufend.add(key);
      try {
        const a = ausmassAuswerten(p.mengenermittlung, umg);
        if (a.fehlerhaft) throw new FormelFehler(`Mengenermittlung von [${key}] ist fehlerhaft`);
        cache.set(key, a.summe);
        return a.summe;
      } finally {
        laufend.delete(key);
      }
    },
  };
  return umg;
}

/**
 * Rechnet die Mengen aller Positionen mit Mengenermittlung neu (z.B. nachdem
 * sich eine Variable oder eine verwiesene Position geändert hat).
 * Gibt die Schlüssel der geänderten Positionen zurück.
 */
export function mengenAktualisieren(lv: Leistungsverzeichnis): string[] {
  const umg = lvUmgebung(lv);
  const geaendert: string[] = [];
  for (const k of allePositionen(lv)) {
    const p = k.pos;
    if (!p.mengenermittlung?.length) continue;
    const summe = ausmassAuswerten(p.mengenermittlung, umg).summe;
    if (p.menge === undefined || toScaled(normalizeDecimal(p.menge) ?? '0', 3) !== toScaled(summe, 3)) {
      p.menge = summe;
      geaendert.push(positionsSchluessel(k.nr, p.mfv));
    }
  }
  return geaendert;
}
