import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  allePositionen, direktfakturaErlaubt, direktfakturaNull, direktfakturaUebernehmen, direktfakturaZeilen, importOnlv, kurzansicht,
  leereAbrechnung, positionsSchluessel, rechnungAnlegen, type Leistungsverzeichnis,
} from '../src/index.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');

function lv(): Leistungsverzeichnis {
  const l = importOnlv(fixture);
  for (const k of allePositionen(l)) {
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    k.pos.einheitspreis = key === '011202B' ? '40' : key === '033301A1' ? '25' : '0';
  }
  l.abrechnung = leereAbrechnung();
  return l;
}

describe('Direktfaktura', () => {
  it('Kurzansicht 17 m² × 25 + 3 Stk × 40 = 545', () => {
    const l = lv();
    const r = rechnungAnlegen(l);
    r.mengen['033301A1'] = { eingereicht: '17' };
    r.mengen['011202B'] = { eingereicht: '3' };
    expect(kurzansicht(l, r)).toEqual({ summe: '545.00', positionen: 2 });
  });

  it('F6 übernimmt LV-Mengen im Bereich, F5 setzt die AR-Spalte auf null', () => {
    const l = lv();
    const r = rechnungAnlegen(l);
    const zeilen = direktfakturaZeilen(l, r);
    expect(zeilen.length).toBeGreaterThan(2);
    const erste = zeilen[0]!.nr, zweite = zeilen[1]!.nr;
    expect(direktfakturaUebernehmen(l, r, 'lv', 'ar', erste, zweite)).toBeLessThanOrEqual(2);
    const n = direktfakturaUebernehmen(l, r, 'lv', 'ar');
    expect(n).toBe(zeilen.filter((z) => z.lvMenge !== undefined).length);
    direktfakturaUebernehmen(l, r, 'ar', 'korrektur');
    expect(r.mengen[zeilen[0]!.key]?.geprueft).toBe(r.mengen[zeilen[0]!.key]?.eingereicht);
    expect(direktfakturaNull(l, r, 'ar', erste, erste)).toBe(1);
    expect(r.mengen[zeilen[0]!.key]?.eingereicht).toBeUndefined();
    direktfakturaNull(l, r, 'ar');
    expect(Object.values(r.mengen).every((m) => m.eingereicht === undefined)).toBe(true);
    expect(() => direktfakturaNull(l, r, 'ar', '999999')).toThrow(/nicht gefunden/);
  });

  it('entfällt bei vorhandenen Aufmaßblättern', () => {
    const l = lv();
    expect(direktfakturaErlaubt(l).erlaubt).toBe(true);
    l.abrechnung!.aufmassblaetter = [{ id: 'b', nr: '0001', zeilen: [] } as never];
    expect(direktfakturaErlaubt(l).erlaubt).toBe(false);
  });
});
