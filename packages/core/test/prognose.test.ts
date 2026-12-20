import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  allePositionen, importOnlv, mengenbasisAus, neueBlattZeile, neuesAufmassblatt, positionsSchluessel, prognoseAlsLvMenge, prognoseAusAbrechnung, prognoseAusLv,
  prognoseBerechnen, prognoseVon, summenblatt, wertungsMenge,
} from '../src/index.js';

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

  it('führt vier Prognosespalten und übernimmt geprüfte Abrechnungsmengen nur innerhalb der Positionsgrenzen', () => {
    const lv = importOnlv(fixture);
    const ps = mengen(lv);
    ps.forEach((k) => { k.pos.menge = '10.00'; k.pos.prognoseMenge = '12'; });
    const b = neuesAufmassblatt(lv, {});
    const z = neueBlattZeile('011202B', '4');
    z.korrektur = '3';
    b.zeilen.push(z, neueBlattZeile('033301A1', '5'));
    const s = new Map(summenblatt(lv).zeilen.map((x) => [x.key, x]));
    expect(s.get('011202B')).toMatchObject({ original: '4.000', geprueft: '3.000' });

    const r = prognoseAusAbrechnung(lv, s, { art: 'geprueft', spalte: 2, von: '0112', bis: '0112' });
    expect(r.uebernommen).toBe(1);
    const pos = (key: string) => ps.find((k) => positionsSchluessel(k.nr, k.pos.mfv) === key)!.pos;
    expect(prognoseVon(pos('011202B'), 2)).toBe('3.000');
    expect(prognoseVon(pos('033301A1'), 2)).toBeUndefined();
    // Prognose 1 bleibt unberührt
    expect(pos('011202B').prognoseMenge).toBe('12');

    prognoseAusAbrechnung(lv, s, { art: 'original', spalte: 3 });
    expect(prognoseVon(pos('011202B'), 3)).toBe('4.000');
    expect(prognoseVon(pos('033301A1'), 3)).toBe('5.000');

    expect(wertungsMenge(pos('011202B'), mengenbasisAus('prognose2'))).toBe('3.000');
    expect(wertungsMenge(pos('033301A1'), 'prognose2')).toBe('10.00');
    expect(wertungsMenge(pos('033301A1'), 'prognose')).toBe('12');
    expect(mengenbasisAus('xyz')).toBeUndefined();

    prognoseBerechnen(lv, { faktor: '2', spalte: 4 });
    expect(prognoseVon(pos('011202B'), 4)).toBe('20.000');
    expect(prognoseAlsLvMenge(lv, 2).geaendert).toBe(1);
    expect(pos('011202B').menge).toBe('3.000');
  });
});
