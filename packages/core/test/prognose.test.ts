import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allePositionen, importOnlv, positionsSchluessel, prognoseAlsLvMenge, prognoseAusLv, prognoseBerechnen } from '../src/index.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');
const mengen = (lv: ReturnType<typeof importOnlv>) => [...allePositionen(lv)].filter((k) => k.pos.einheit !== undefined);

describe('Prognosemengen', () => {
  it('berechnet, übernimmt aus einem anderen LV und setzt LV-Mengen', () => {
    const lv = importOnlv(fixture);
    const ps = mengen(lv);
    ps.forEach((k) => { k.pos.menge = '10.00'; delete k.pos.prognoseMenge; });
    expect(prognoseBerechnen(lv, { faktor: '1.15' })).toBe(ps.length);
    expect(ps[0]!.pos.prognoseMenge).toBe('11.500');
    ps[0]!.pos.prognoseMenge = '99';
    prognoseBerechnen(lv, { faktor: '2', nurLeere: true });
    expect(ps[0]!.pos.prognoseMenge).toBe('99');

    const ziel = importOnlv(fixture);
    mengen(ziel).forEach((k) => delete k.pos.prognoseMenge);
    const key = positionsSchluessel(ps[1]!.nr, ps[1]!.pos.mfv);
    const r = prognoseAusLv(ziel, lv, { aus: 'abgerechnet', mengeAus: (k) => (k === key ? '7.5' : undefined) });
    expect(r.uebernommen).toBe(1);
    expect(mengen(ziel)[1]!.pos.prognoseMenge).toBe('7.5');
    expect(prognoseAusLv(ziel, lv, { aus: 'prognose' }).uebernommen).toBe(ps.length);

    const z0 = mengen(ziel)[0]!;
    z0.pos.mengenermittlung = [{ id: 'm', formel: '3' } as never];
    const a = prognoseAlsLvMenge(ziel);
    expect(a.mitMengenermittlung).toEqual([positionsSchluessel(z0.nr, z0.pos.mfv)]);
    expect(mengen(ziel)[1]!.pos.menge).toBe('11.500');
  });
});
