import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { abweichungsanalyse, angebotAusTabelle, identePositionen, importOnlv, type Leistungsverzeichnis } from '../src/index.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');

function lvMit(preise: Record<string, Record<string, string>>, klonen = false): Leistungsverzeichnis {
  const lv = importOnlv(fixture);
  if (klonen) {
    const lg = structuredClone(lv.leistungsgruppen.find((l) => l.nr === '01')!);
    lg.nr = '99';
    lv.leistungsgruppen.push(lg);
  }
  const ids = Object.keys(preise);
  lv.vergabe = {
    bieter: ids.map((id) => ({ id, name: id.toUpperCase() })),
    angebote: ids.map((id) => angebotAusTabelle(lv, Object.entries(preise[id]!).map(([nr, ep]) => ({ nr, ep })), id).angebot),
  };
  return lv;
}

describe('Abweichungsanalyse', () => {
  const lv = lvMit({ a: { '011202B': '100', '033301A1': '80' }, b: { '011202B': '90', '033301A1': '85' }, d: { '011202B': '200', '033301A1': '40' } });

  it('vergleicht mit dem Median und sortiert nach Auswirkung', () => {
    const r = abweichungsanalyse(lv, 'd', { grenzeProzent: '30' })!;
    expect(r.bieter).toBe('D');
    expect(r.zeilen[0]).toMatchObject({ schluessel: '033301A1', status: 'niedrig', vergleich: '80.00', abweichungProzent: '-50.00', auswirkung: '-4805.00' });
    expect(r.zeilen[1]).toMatchObject({ schluessel: '011202B', status: 'hoch', abweichungProzent: '100.00', auswirkung: '350.00' });
    expect(r.summeHoch).toBe('350.00');
    expect(r.summeNiedrig).toBe('-4805.00');
    expect(r.anzahl.hoch).toBe(1);
  });

  it('unauffällige Bieter bleiben ok, unbekannte liefern undefined', () => {
    const r = abweichungsanalyse(lv, 'a')!;
    expect(r.zeilen.every((z) => z.status === 'ok')).toBe(true);
    expect(abweichungsanalyse(lv, 'x')).toBeUndefined();
  });
});

describe('Idente Positionen', () => {
  it('findet gleiche Leistungen in verschiedenen Gruppen und uneinheitliche Preise', () => {
    const lv = lvMit({ a: { '011202B': '100', '991202B': '100' }, b: { '011202B': '90', '991202B': '120' } }, true);
    const g = identePositionen(lv).find((x) => x.positionen.includes('011202B'))!;
    expect(g.positionen).toEqual(['011202B', '991202B']);
    expect(g.bieter[0]).toMatchObject({ name: 'A', uneinheitlich: false });
    expect(g.bieter[1]).toMatchObject({ name: 'B', uneinheitlich: true, spanneProzent: '33.33' });
  });

  it('ohne Duplikate keine Gruppen', () => {
    expect(identePositionen(lvMit({ a: { '011202B': '1' } }))).toEqual([]);
  });
});
