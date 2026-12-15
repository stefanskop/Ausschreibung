import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  allePositionen, basStundenCsvLesen, basStundenJeMonat, basVergleich, importOnlv, leereKalkulation, positionsSchluessel, rechnungAnlegen, stundennachkalkulation,
  type Leistungsverzeichnis,
} from '../src/index.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');
const P1 = '011202B';
const P2 = '033301A1';
function lv(): Leistungsverzeichnis {
  const l = importOnlv(fixture);
  l.kalkulation = leereKalkulation();
  for (const k of allePositionen(l)) {
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    if (key === P1) { k.pos.menge = '10'; l.kalkulation.positionen[k.pos.id] = { aufwandswert: '1.5', bas: '10', komponenten: [] }; }
    if (key === P2) { k.pos.menge = '100'; k.pos.prognoseMenge = '120'; l.kalkulation.positionen[k.pos.id] = { aufwandswert: '0.2', bas: '20', komponenten: [] }; }
  }
  const r = rechnungAnlegen(l);
  r.mengen[P1] = { eingereicht: '5' };
  r.mengen[P2] = { eingereicht: '50' };
  l.controlling = {
    buchungen: [],
    basTabelle: [{ nr: '10', bezeichnung: 'Pfähle bohren' }, { nr: '20', bezeichnung: 'Probebelastung' }],
    basStunden: [
      { id: 'a', bas: '10', stunden: '9', lz: 1, datum: '2026-11-20' },
      { id: 'b', bas: '20', stunden: '8', lz: 1, datum: '2026-12-02' },
      { id: 'c', bas: '99', stunden: '3.5', lz: 2, bauteil: 'EG', datum: '2026-12-03' },
    ],
  };
  return l;
}

describe('Stundenkontrolle (BAS)', () => {
  it('vergleicht Soll- und Ist-Stunden je Bauarbeitsschlüssel', () => {
    const v = basVergleich(lv());
    expect(v.zeilen.map((z) => [z.nr, z.bezeichnung, z.sollStunden, z.istStunden, z.delta, z.deltaProzent])).toEqual([
      ['10', 'Pfähle bohren', '7.50', '9.00', '1.50', '20.00'],
      ['20', 'Probebelastung', '10.00', '8.00', '-2.00', '-20.00'],
      ['99', '', '0.00', '3.50', '3.50', '?'],
    ]);
    expect(v.summe).toEqual({ soll: '17.50', ist: '20.50', delta: '3.00' });
    // nur Leistungszeitraum 1: Stunden aus LZ 2 fallen weg
    expect(basVergleich(lv(), { bisLz: 1 }).summe.ist).toBe('17.00');
  });

  it('rechnet die Stundennachkalkulation mit Verteilung nicht zugeordneter Stunden und Prognose', () => {
    const n = stundennachkalkulation(lv());
    expect(n.nichtZugeordnet).toBe('3.50');
    const z = Object.fromEntries(n.zeilen.map((x) => [x.key, x]));
    expect(z[P1]).toMatchObject({ bas: '10', sollStunden: '7.50', istStunden: '10.50', istAw: '2.1000', abweichungProzent: '40.00', sollGesamt: '15.00', prognoseStunden: '21.00' });
    expect(z[P2]).toMatchObject({ istStunden: '10.00', istAw: '0.2000', abweichungProzent: '0.00', prognoseStunden: '20.00' });
    expect(n.summe).toMatchObject({ soll: '17.50', ist: '20.50', sollGesamt: '35.00', prognose: '41.00' });
    expect(stundennachkalkulation(lv(), { prognose: 'prognose' }).zeilen.find((x) => x.key === P2)).toMatchObject({ prognoseMenge: '120.000', prognoseStunden: '24.00' });
  });

  it('liest Stundenberichte aus CSV und gliedert nach Monaten', () => {
    const r = basStundenCsvLesen('BAS;Datum;Stunden;Bauteil;Tätigkeit\n10;03.12.2026;8,5;EG;bohren\n20;2026-12;1.234,5;;\n;x;3\n');
    expect(r.fehler).toEqual(['Zeile 3: BAS oder Stunden fehlen']);
    expect(r.stunden.map((s) => [s.bas, s.datum, s.stunden, s.bauteil, s.text])).toEqual([['10', '2026-12-03', '8.5', 'EG', 'bohren'], ['20', '2026-12', '1234.5', undefined, undefined]]);
    const m = basStundenJeMonat(lv());
    expect(m.monate).toEqual(['2026-11', '2026-12']);
    expect(m.zeilen[0]).toEqual({ bas: '10', jeMonat: { '2026-11': '9.00' }, summe: '9.00' });
  });
});

describe('Bautagebuch-Stunden', () => {
  it('übernimmt Stundenberichte aus dem Bautagebuch genau einmal mit Leistungszeitraum', async () => {
    const { bautagebuchStundenOffen, bautagebuchStundenUebernehmen } = await import('../src/index.js');
    const l = lv();
    l.abrechnung!.rechnungen[0]!.leistungVon = '2026-12-01';
    l.abrechnung!.rechnungen[0]!.leistungBis = '2026-12-31';
    const tb = { eintraege: [
      { id: 'e1', datum: '2026-12-04', personal: [], stunden: [{ id: 's1', lvId: l.id, bas: '10', stunden: '6,5', bauteil: 'EG' }, { id: 's2', lvId: 'anderes', bas: '10', stunden: '3' }, { id: 's3', lvId: l.id, bas: '', stunden: '2' }] },
      { id: 'e2', datum: '2027-01-10', personal: [], stunden: [{ id: 's4', lvId: l.id, bas: '20', stunden: '4' }] },
    ] };
    const offen = bautagebuchStundenOffen(tb, l);
    expect(offen.map((s) => s.id)).toEqual(['s1', 's4']);
    expect(bautagebuchStundenUebernehmen(l, offen)).toBe(2);
    expect(l.controlling!.basStunden!.slice(-2).map((s) => [s.bas, s.stunden, s.datum, s.lz, s.bauteil, s.herkunft])).toEqual([
      ['10', '6.5', '2026-12-04', 1, 'EG', 'btb:s1'], ['20', '4', '2027-01-10', undefined, undefined, 'btb:s4'],
    ]);
    expect(bautagebuchStundenOffen(tb, l)).toEqual([]);
  });
});
