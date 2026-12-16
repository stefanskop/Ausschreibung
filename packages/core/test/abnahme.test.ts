/**
 * Abnahmetests aus der Erhebung der Referenzinstallation (Export/Abnahmetests.csv):
 * Eingaben und Erwartungen je Testfall, soweit sie am Original abgelesen oder in der Hilfe dokumentiert sind.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  allePositionen, angebotAusTabelle, bestbieter, bieterpreisSetzen, epAufteilen, importOnlv, neueBlattZeile, neuesAufmassblatt,
  preisspiegel, summenblatt, type AngebotsPreis, type Leistungsverzeichnis,
} from '../src/index.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');
const pos = (lv: Leistungsverzeichnis, key: string) => [...allePositionen(lv)].find((k) => k.nr + (k.pos.mfv ?? '') === key)!.pos;

describe('Abnahmetests', () => {
  it('A02: Bieterpreise auf Positionsebene (Lohn 0,79 + Sonstiges 0,53 bei 200 m²)', () => {
    const lv = importOnlv(fixture);
    Object.assign(pos(lv, '033301A1'), { menge: '200', einheit: 'm2' });
    const p: AngebotsPreis = {};
    bieterpreisSetzen(p, 'lohn', '0.79');
    bieterpreisSetzen(p, 'sonst', '0.53');
    expect(p.ep).toBe('1.32');
    const a = angebotAusTabelle(lv, [], 'b1').angebot;
    a.preise['033301A1'] = p;
    // zweite, getrennt gespeicherte Bieterpreisliste
    const b = angebotAusTabelle(lv, [{ nr: '033301A1', ep: '1.40' }], 'b2').angebot;
    lv.vergabe = { bieter: [{ id: 'b1', name: 'Bieter 1' }, { id: 'b2', name: 'Bieter 2' }], angebote: [a, b] };
    const z = preisspiegel(lv).zeilen.find((x) => x.schluessel === '033301A1')!;
    expect(z.zellen[0]).toMatchObject({ ep: '1.32', gb: '264.00', billigst: true });
    expect(z.zellen[1]).toMatchObject({ ep: '1.40', gb: '280.00' });
  });

  it('A03: Gesamtpreis auf die Preisanteile aufteilen', () => {
    // Preisanteile 10 und 8 (Summe 18); neuer Gesamtpreis 27 wird im bisherigen Verhältnis aufgeteilt
    const r = epAufteilen({ preisanteilLohn: '10', preisanteilSonstiges: '8' }, '27');
    expect(r).toMatchObject({ einheitspreis: '27.00' });
    expect(Number(r.preisanteilLohn) + Number(r.preisanteilSonstiges)).toBeCloseTo(27, 2);
    expect(r.preisanteilLohn).toBe('15.00');
  });

  it('A05: Gewichte von 90 % ergeben keine Wertung, 100 % schon', () => {
    const lv = importOnlv(fixture);
    const a = angebotAusTabelle(lv, [{ nr: '011202B', ep: '100' }, { nr: '033301A1', ep: '80' }], 'a').angebot;
    lv.vergabe = { bieter: [{ id: 'a', name: 'Alpha' }], angebote: [a], zuschlagskriterien: [
      { id: 'p', bezeichnung: 'Preis', gewicht: '60', art: 'preis' },
      { id: 'q', bezeichnung: 'Qualität', gewicht: '30', art: 'punkte' },
    ], bewertungen: { a: { q: '80' } } };
    const neunzig = bestbieter(lv);
    expect(neunzig.fehler.join(' ')).toContain('90 %');
    expect(neunzig.bieter.every((x) => x.rang === undefined)).toBe(true);
    lv.vergabe.zuschlagskriterien![1]!.gewicht = '40';
    const hundert = bestbieter(lv);
    expect(hundert.fehler).toEqual([]);
    expect(hundert.bieter[0]!.rang).toBe(1);
  });

  it('A08: Abgrenzungsblatt nur bei „alle Aufmaßblätter“ in der Summe', () => {
    const lv = importOnlv(fixture);
    lv.art = 'angebots-lv';
    const b1 = neuesAufmassblatt(lv, { leistungVon: '2026-01-01', leistungBis: '2026-01-31' });
    b1.zeilen.push(neueBlattZeile('011202B', '2'));
    const b2 = neuesAufmassblatt(lv, { leistungVon: '2026-02-01', leistungBis: '2026-02-28', abgrenzung: true });
    b2.zeilen.push(neueBlattZeile('011202B', '3'));
    const menge = (a: Parameters<typeof summenblatt>[1]) => summenblatt(lv, a).zeilen.find((z) => z.key === '011202B')?.original;
    expect(menge({ umfang: 'alle' })).toBe('5.000');
    expect(menge({ umfang: 'ohne-abgrenzung' })).toBe('2.000');
  });

  it('A16: Preis trotz N zählt nicht, Nullpreis ist ein eigener Zustand', () => {
    const lv = importOnlv(fixture);
    const a = angebotAusTabelle(lv, [{ nr: '011202B', ep: '100' }, { nr: '033301A1', ep: '80' }], 'a').angebot;
    a.preise['011202B']!.nichtAngeboten = true; // Preis bleibt eingetragen, aber mit N
    const b = angebotAusTabelle(lv, [{ nr: '011202B', ep: '0' }, { nr: '033301A1', ep: '80' }], 'b').angebot;
    lv.vergabe = { bieter: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], angebote: [a, b] };
    const ps = preisspiegel(lv);
    const z = ps.zeilen.find((x) => x.schluessel === '011202B')!;
    expect(z.zellen[0]).toMatchObject({ nichtAngeboten: true });
    expect(z.zellen[0]!.ep).toBeUndefined();
    expect(z.zellen[1]).toMatchObject({ ep: '0.00', auffaellig: 'null' });
    // Summe A ohne die N-Position: 120,125 m × 80 = 9.610,00
    expect(ps.bieter[0]!.summe).toBe('9610.00');
  });
});

describe('Prüfsummen LV-Mengen', () => {
  it('summiert alle Positionsmengen je LG und getrennt die nicht auszuwerfenden', async () => {
    const { pruefsummenLvMengen } = await import('../src/index.js');
    const lv = importOnlv(fixture);
    const r = pruefsummenLvMengen(lv);
    // LG 01: 011202A (Eventual, 10) + 011202B (3,5); LG 03: 033301A1 (120,125)
    expect(r.zeilen.map((z) => [z.lg, z.summe, z.nichtAuszuwerfen])).toEqual([['01', '13.500', '10.000'], ['03', '120.125', '0.000']]);
    expect(r.summe).toBe('133.625');
  });
});
