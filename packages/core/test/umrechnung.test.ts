import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allePositionen, importOnlv, preiseUmrechnen } from '../src/index.js';

const lv = () => {
  const l = importOnlv(readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8'));
  for (const k of allePositionen(l)) if (k.pos.einheit) { k.pos.einheitspreis = '100.00'; k.pos.preisanteilLohn = '60.00'; k.pos.preisanteilSonstiges = '40.00'; }
  return l;
};

describe('Prozent-/Pauschalumrechnung und Protokoll', () => {
  it('getrennte Prozentsätze je Preisanteil, Positionsbereich und Protokolleintrag', () => {
    const l = lv();
    const p = preiseUmrechnen(l, { art: 'prozent', wert: '', lohnProzent: '10', sonstigesProzent: '-5', von: '0112', bis: '0112' });
    expect(p.zeilen.map((z) => [z.key, z.neu])).toEqual([['011202A', '104.00'], ['011202B', '104.00']]);
    const pfahl = [...allePositionen(l)].find((k) => k.lg.nr === '03' && !!k.pos.einheit)!;
    expect(pfahl.pos.einheitspreis).toBe('100.00');
    expect(l.umrechnungen).toHaveLength(1);
    expect(l.umrechnungen![0]).toMatchObject({ art: 'prozent', anzahl: 2, beschreibung: 'Lohn 10 %, Sonstiges -5 %, ohne Anteile 0 % · Positionen 0112–0112' });
  });
  it('Währungsumrechnung setzt Währung und protokolliert', () => {
    const l = lv();
    preiseUmrechnen(l, { art: 'faktor', wert: '1.1', waehrung: 'CHF' });
    expect(l.kenndaten.waehrung).toBe('CHF');
    expect(l.umrechnungen![0]).toMatchObject({ art: 'faktor', waehrungAlt: 'EUR', waehrungNeu: 'CHF' });
  });
});
