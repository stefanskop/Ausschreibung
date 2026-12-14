import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allePositionen, betriebsmittelAbc, importOnlv, kalkulationUebernehmen, komponentenTauschen, leereKalkulation, neueUmlage, umlagenRechnen, zaehltZurSumme } from '../src/index.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');

function lvMitKalk() {
  const lv = importOnlv(fixture);
  const ps = [...allePositionen(lv)].filter((k) => k.pos.einheit !== undefined && zaehltZurSumme(k.pos));
  lv.kalkulation = leereKalkulation();
  lv.kalkulation.grundlagen.zuschlagSonstiges = {};
  ps.forEach((k, i) => {
    k.pos.menge = '10.00';
    lv.kalkulation!.positionen[k.pos.id] = { komponenten: [{ id: `c${i}`, art: 'material', bezeichnung: i === 0 ? 'Baustelleneinrichtung' : 'Beton', menge: '1', preis: i === 0 ? '100' : '50' }] };
  });
  return { lv, ps };
}

describe('Umlagen und Betriebsmittel', () => {
  it('legt Quellpositionen auf die übrigen Positionen um', () => {
    const { lv, ps } = lvMitKalk();
    expect(ps.length).toBeGreaterThanOrEqual(2);
    const u = { ...neueUmlage(), quellen: [ps[0]!.pos.id] };
    lv.kalkulation!.umlagen = [u];
    const r = umlagenRechnen(lv);
    expect(r.preise.get(ps[0]!.pos.id)!.ep).toBe('0.00');
    // 1.000 € Quelle auf (n−1) × 500 € Basis
    const ziele = ps.length - 1;
    const zuschlag = 1000 / (ziele * 500) * 50;
    expect(Number(r.preise.get(ps[1]!.pos.id)!.ep)).toBeCloseTo(50 + zuschlag, 2);
    expect(r.protokoll[0]).toMatchObject({ umgelegt: '1000.00', zielPositionen: ziele });
    kalkulationUebernehmen(lv);
    expect(ps[0]!.pos.einheitspreis).toBe('0.00');
    expect(Number(ps[1]!.pos.einheitspreis)).toBeCloseTo(50 + zuschlag, 2);
  });

  it('tauscht Betriebsmittel und rechnet die ABC-Analyse', () => {
    const { lv, ps } = lvMitKalk();
    const abc = betriebsmittelAbc(lv);
    const beton = 50 * 10 * (ps.length - 1);
    expect(abc.map((x) => [x.bezeichnung, Number(x.kosten)])).toEqual(expect.arrayContaining([['Beton', beton], ['Baustelleneinrichtung', 1000]]));
    expect(abc[0]!.klasse).toBe('A');
    expect(Number(abc.at(-1)!.kumuliert)).toBe(100);
    const r = komponentenTauschen(lv, { art: 'material', bezeichnung: 'beton' }, { art: 'material', bezeichnung: 'Beton C25/30', preis: '60' });
    expect(r.positionen).toBe(ps.length - 1);
    expect(betriebsmittelAbc(lv).find((x) => x.bezeichnung === 'Beton C25/30')!.kosten).toBe(String(60 * 10 * (ps.length - 1)) + '.00');
  });
});
