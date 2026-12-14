import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  allePositionen, angebotsbuchEintrag, angebotsStatistik, controllingAuswerten, importOnlv, leereKalkulation, neueBuchung, nuAnfrageAnlegen,
  nuPreisspiegel, nuPreiseAusLv, nuPreiseUebernehmen, positionsSchluessel, rechnungAnlegen, stundenvorgabe, type Leistungsverzeichnis,
} from '../src/index.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');
const P1 = '011202B';
const P2 = '033301A1';
function lv(): Leistungsverzeichnis {
  const l = importOnlv(fixture);
  for (const k of allePositionen(l)) {
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    if (key === P1) { k.pos.einheitspreis = '100'; k.pos.menge = '10'; }
    if (key === P2) { k.pos.einheitspreis = '10'; k.pos.menge = '100'; }
  }
  return l;
}
const pid = (l: Leistungsverzeichnis, key: string) => [...allePositionen(l)].find((k) => positionsSchluessel(k.nr, k.pos.mfv) === key)!.pos.id;

describe('Unternehmerseite Teil 2', () => {
  it('führt Nachunternehmer-Anfragen mit Preisspiegel und Übernahme in die Kalkulation', () => {
    const l = lv();
    const a = nuAnfrageAnlegen(l, { firma: 'NU A', positionen: [P1, P2] });
    const b = nuAnfrageAnlegen(l, { firma: 'NU B', positionen: [P1, P2] });
    const antwort = lv();
    for (const k of allePositionen(antwort)) k.pos.einheitspreis = positionsSchluessel(k.nr, k.pos.mfv) === P1 ? '80' : '12';
    expect(nuPreiseAusLv(a, antwort)).toEqual({ uebernommen: 2, fehlend: [] });
    b.preise = { [P1]: '90' };
    b.nachlassProzent = '10';
    const s = nuPreisspiegel(l);
    expect(s.anfragen.map((x) => [x.firma, x.summe, x.vollstaendig, x.rang])).toEqual([['NU A', '2000.00', true, 1], ['NU B', '810.00', false, undefined]]);
    expect(s.zeilen.find((z) => z.key === P1)).toMatchObject({ preise: { [a.id]: '80.00', [b.id]: '81.00' }, bester: a.id });
    expect(nuPreiseUebernehmen(l, a.id, { zuschlagProzent: '5' }).positionen).toBe(2);
    nuPreiseUebernehmen(l, a.id);
    const ks = l.kalkulation!.positionen[pid(l, P1)]!.komponenten;
    expect(ks).toHaveLength(1);
    expect(ks[0]).toMatchObject({ art: 'fremdleistung', preis: '80.00', bezeichnung: 'NU NU A' });
  });

  it('rechnet Stundenvorgabe und Soll-Ist-Vergleich', () => {
    const l = lv();
    l.kalkulation = leereKalkulation();
    l.kalkulation.positionen[pid(l, P1)] = { aufwandswert: '1.5', komponenten: [{ id: 'k', art: 'material', bezeichnung: 'M', menge: '1', preis: '20' }] };
    l.kalkulation.positionen[pid(l, P2)] = { aufwandswert: '0.2', komponenten: [] };
    const sv = stundenvorgabe(l);
    expect(sv.stunden).toBe('35.00');
    expect(sv.partie).toBe('5.00');
    expect(sv.arbeitstage).toBe('0.88');
    // Leistung: Rechnung mit halber Menge bei P1
    const r = rechnungAnlegen(l); r.mengen[P1] = { eingereicht: '5' };
    expect(stundenvorgabe(l, { basis: 'leistung' }).stunden).toBe('7.50');
    l.controlling = { buchungen: [neueBuchung({ art: 'lohn', lg: '01', betrag: '400', stunden: '9' }), neueBuchung({ art: 'material', lg: '01', betrag: '90' }), neueBuchung({ art: 'sonstiges', betrag: '50' })] };
    const c = controllingAuswerten(l);
    const lg01 = c.zeilen.find((z) => z.lg === '01')!;
    expect(lg01.leistung).toBe('500.00');
    expect(lg01.sollStunden).toBe('7.50');
    expect(lg01.soll.material).toBe('100.00');
    expect(lg01.ist.gesamt).toBe('490.00');
    expect(lg01.ergebnis).toBe('10.00');
    expect(c.zeilen.some((z) => z.lg === '' && z.titel === 'nicht zugeordnet')).toBe(true);
    expect(c.summe.ist.gesamt).toBe('540.00');
    // Restaufwand: Soll-Kosten der offenen Menge; Prognose = Ist + Rest
    expect(Number(lg01.restaufwand)).toBeGreaterThan(0);
    expect(Number(lg01.prognoseKosten)).toBeCloseTo(Number(lg01.ist.gesamt) + Number(lg01.restaufwand), 2);
    expect(Number(c.summe.restaufwand)).toBeCloseTo(c.zeilen.reduce((s, z) => s + Number(z.restaufwand), 0), 2);
  });

  it('führt das Angebotsbuch', () => {
    const l = lv();
    expect(angebotsbuchEintrag(l)).toBeUndefined();
    l.angebot = { status: 'nicht-beauftragt', summe: '110000', bestbieterSumme: '100000' };
    const e = angebotsbuchEintrag(l)!;
    expect(e.abstandProzent).toBe('10.00');
    const st = angebotsStatistik([e, { ...e, status: 'beauftragt' }, { ...e, status: 'abgegeben' }]);
    expect(st.trefferquote).toBe('50.0');
    expect(st.jeStatus.abgegeben).toEqual({ anzahl: 1, summe: '110000.00' });
  });
});
