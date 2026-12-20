import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importOnlv, istStammprojekt, leereAbrechnung, leereKalkulation, lvAusStamm, neuesAufmassblatt } from '../src/index.js';

describe('Stammprojekt', () => {
  it('übernimmt Grundeinstellungen ohne Positionen, Bieter und Rechnungen', () => {
    const stamm = importOnlv(readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8'));
    stamm.kenndaten.lvCode = 'STAMM___';
    expect(istStammprojekt(stamm.kenndaten)).toBe(true);
    expect(istStammprojekt({ lvCode: '01', vorhaben: 'Wohnhaus' })).toBe(false);
    stamm.vergabe = { bieter: [{ id: 'b1', name: 'Bau GmbH' } as never], angebote: [], spekulationsgrenzeProzent: '25', vermerk: { verfahren: 'Offenes Verfahren', geschaetzterWert: '100000' } };
    stamm.abrechnung = { ...leereAbrechnung(), haftruecklassProzent: '3', ustProzent: '20', rechnungsverwaltung: { gestellt: [{} as never], zahlungen: [], skontoProzent: '2' } };
    neuesAufmassblatt(stamm, {});
    stamm.kalkulation = { ...leereKalkulation(), positionen: { x: {} as never }, umlagen: [{ id: 'u', bezeichnung: 'BGK', quellen: ['x'], basis: 'gesamt' }] };
    stamm.zweitsprache = 'en';

    const lv = lvAusStamm(stamm, { lvCode: '02', vorhaben: 'Neubau', lvBezeichnung: 'Baumeister' });
    expect(lv.id).not.toBe(stamm.id);
    expect(lv.kenndaten).toMatchObject({ lvCode: '02', vorhaben: 'Neubau', lvBezeichnung: 'Baumeister', waehrung: stamm.kenndaten.waehrung ?? 'EUR' });
    expect(lv.kenndaten.auftraggeber).toEqual(stamm.kenndaten.auftraggeber);
    expect(lv.leistungsgruppen).toEqual([]);
    expect(lv.leistungsbuecher).toEqual(stamm.leistungsbuecher);
    expect(lv.vergabe).toEqual({ bieter: [], angebote: [], spekulationsgrenzeProzent: '25', vermerk: { verfahren: 'Offenes Verfahren' } });
    expect(lv.abrechnung).toMatchObject({ rechnungen: [], haftruecklassProzent: '3', ustProzent: '20', rechnungsverwaltung: { gestellt: [], zahlungen: [], skontoProzent: '2' } });
    expect(lv.abrechnung?.aufmassblaetter).toBeUndefined();
    expect(lv.kalkulation).toEqual({ grundlagen: stamm.kalkulation.grundlagen, positionen: {} });
    expect(lv.zweitsprache).toBe('en');
    // keine gemeinsamen Objekte mit dem Stamm
    lv.abrechnung!.rechnungsverwaltung!.skontoProzent = '3';
    expect(stamm.abrechnung.rechnungsverwaltung!.skontoProzent).toBe('2');
  });
});
