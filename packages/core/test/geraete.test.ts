import { describe, expect, it } from 'vitest';
import { geraetekosten } from '../src/index.js';

describe('Gerätekosten (Schema Baugeräteliste)', () => {
  it('rechnet Vorhalte- und Betriebskosten je Monat und Stunde', () => {
    const g = { neuwert: '150000', avProzent: '2.1', reparaturProzent: '1.6', leistungKw: '100', verbrauchLiterJeKwh: '0.15', energiepreis: '1.60', schmierstoffProzent: '15' };
    expect(geraetekosten(g)).toEqual({
      abschreibungVerzinsungMonat: '3150.00', reparaturMonat: '2400.00', vorhaltungMonat: '5550.00',
      vorhaltungStunde: '32.65', betriebStunde: '27.60', gesamtStunde: '60.25',
    });
    expect(geraetekosten({ ...g, ansatzProzent: '70', stundenJeMonat: '160', leistungKw: undefined })).toMatchObject({ vorhaltungMonat: '3885.00', vorhaltungStunde: '24.28', betriebStunde: '0.00' });
  });
});
