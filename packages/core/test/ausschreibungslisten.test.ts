import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allePositionen, importOnlv, lueckentexte, mengenUmrechnen, positionsSchluessel, schuttmassen, wesentlichePositionen, zusatzpositionen } from '../src/index.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');
const P1 = '011202B';
const P2 = '033301A1';
const pos = (l: ReturnType<typeof importOnlv>, key: string) => [...allePositionen(l)].find((k) => positionsSchluessel(k.nr, k.pos.mfv) === key)!.pos;

describe('Ausschreibungslisten', () => {
  it('listet wesentliche Positionen, Zusatzpositionen und Lückentexte', () => {
    const l = importOnlv(fixture);
    pos(l, P1).positionsart = 'wesentlicheposition';
    expect(wesentlichePositionen(l).map((z) => z.key)).toEqual([P1]);
    expect(zusatzpositionen(l).length).toBeGreaterThan(0);
    pos(l, P2).langtext = [{ tag: 'p', children: ['Fabrikat ', { tag: 'bl', children: [] }, ' Farbe ', { tag: 'al', children: ['RAL 9010'] }] }];
    const lt = lueckentexte(l).find((z) => z.key === P2)!;
    expect(lt.luecken).toEqual([{ art: 'bieter', text: '' }, { art: 'ausschreiber', text: 'RAL 9010' }, { art: 'ausschreiber', text: '700KN' }]);
  });

  it('rechnet Schuttmassen nach Stoffgruppen mit Faktor', () => {
    const l = importOnlv(fixture);
    Object.assign(pos(l, P1), { stoffgruppe: 'Bauschutt', menge: '4' });
    Object.assign(pos(l, P2), { stoffgruppe: 'Bauschutt', menge: '100' });
    l.stoffgruppen = { Bauschutt: { faktor: '0.25', einheit: 't' } };
    const [g] = schuttmassen(l);
    expect(g).toMatchObject({ stoffgruppe: 'Bauschutt', einheit: 't', masse: '26.000', mengen: { Stk: '4.000', m: '100.000' } });
    expect(g!.positionen.map((p) => p.masse)).toEqual(['1.000', '25.000']);
  });

  it('rechnet Mengen um und lässt Positionen mit Mengenermittlung unverändert', () => {
    const l = importOnlv(fixture);
    Object.assign(pos(l, P1), { menge: '3.5' });
    Object.assign(pos(l, P2), { menge: '120.125' });
    const r = mengenUmrechnen(l, { art: 'prozent', wert: '10', stellen: 0, aufrunden: true });
    expect(r.zeilen.find((z) => z.key === P1)).toMatchObject({ alt: '3.500', neu: '4.000' });
    expect(pos(l, P2).menge).toBe('133.000');
    pos(l, P2).mengenermittlung = [{ id: 'z', formel: '1' }];
    const r2 = mengenUmrechnen(l, { art: 'faktor', wert: '0.5' });
    expect(pos(l, P1).menge).toBe('2.000');
    expect(r2.mitMengenermittlung).toContain(P2);
    expect(pos(l, P2).menge).toBe('133.000');
  });
});

describe('Ausschreibungslisten als PDF', () => {
  it('erzeugt alle vier Listen', async () => {
    const { exportAusschreibungslistePdf } = await import('../src/export/listen.js');
    const l = importOnlv(fixture);
    for (const art of ['wesentlich', 'zusatz', 'luecken', 'schutt'] as const) expect((await exportAusschreibungslistePdf(l, art)).subarray(0, 5).toString()).toBe('%PDF-');
  });
});
