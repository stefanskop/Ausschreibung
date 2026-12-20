import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  allePositionen, fibuEintragen, fibuLesen, fibuRechnung, fibuSchreiben, gestellteRechnungEintragen, importOnlv, inRechnungsverwaltung,
  leereAbrechnung, leereFibuSammeldatei, naechsteRechnungsnummer, positionsSchluessel, rechnungAnlegen, type Leistungsverzeichnis,
} from '../src/index.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');
const P2 = '033301A1';

/** 100 m × 100,00 = 10.000,00 netto, Deckungsrücklass 5 %, USt 20 % */
function lv(): Leistungsverzeichnis {
  const l = importOnlv(fixture);
  for (const k of allePositionen(l)) k.pos.einheitspreis = positionsSchluessel(k.nr, k.pos.mfv) === P2 ? '100' : '0';
  l.abrechnung = { ...leereAbrechnung(), deckungsruecklassProzent: '5', haftruecklassProzent: '0', ustProzent: '20', rechnungsangaben: { infofelder: [{ bezeichnung: 'Kostenstelle', wert: '4711' }, { bezeichnung: ' ', wert: 'x' }] } };
  rechnungAnlegen(l).mengen[P2] = { eingereicht: '100' };
  return l;
}

describe('FIBU-Sammeldatei', () => {
  it('Serialisierung nach Maske (Beispiel der Hilfe) und ohne Maske', () => {
    expect(naechsteRechnungsnummer('A94-0001/HB/01', '    XXXX')).toBe('A94-0002/HB/01');
    expect(naechsteRechnungsnummer('A94-0999/HB/01', '    XXXX')).toBe('A94-1000/HB/01');
    expect(naechsteRechnungsnummer('2026-017', '')).toBe('2026-018');
    expect(naechsteRechnungsnummer('', 'XX')).toBe('');
  });

  it('Rechnung-Knoten mit Rücklass, Beträgen und Infofeldern; Lesen und Schreiben', () => {
    const r = fibuRechnung(lv(), 1, { rechnungsnummer: 'AR-0001', dateiname: 'Test', projektnummer: 'P-1' });
    expect(r).toMatchObject({
      rechnungsnummer: 'AR-0001', waehrung: 'EUR', ust: '20', leistungssummeNetto: '10000.00',
      ruecklass: { art: 'DeckungsruecklassVorUst', betrag: '500.00' },
      nettobetrag: '9500.00', ustBetrag: '1900.00', bruttoBetrag: '11400.00',
      infofelder: [{ bezeichnung: 'Kostenstelle', wert: '4711' }],
    });
    let d = { ...leereFibuSammeldatei(), rechnungsnummer: 'AR-0000', maske: '   XXXX' };
    d = fibuEintragen(d, r);
    expect(d.rechnungsnummer).toBe('AR-0001');
    expect(() => fibuEintragen(d, r)).toThrow(/bereits/);
    const xml = fibuSchreiben(d);
    expect(xml).toContain('<Rechnungsnummernvergabe>');
    expect(xml).toContain('<DeckungsruecklassVorUst>500.00</DeckungsruecklassVorUst>');
    expect(xml).toContain('<InfoFeld>');
    expect(fibuLesen(xml)).toEqual(d);
    // das FIBU-Programm löscht übernommene Rechnungen – Nummernvergabe bleibt
    const geleert = fibuLesen(xml.replace(/<Rechnung>[\s\S]*<\/Rechnung>\s*/, ''));
    expect(geleert).toMatchObject({ rechnungsnummer: 'AR-0001', maske: '   XXXX', rechnungen: [] });
  });

  it('Rechnungen aus der Rechnungsverwaltung sind ausgeschlossen', () => {
    const l = lv();
    expect(inRechnungsverwaltung(l, 'AR-0001')).toBe(false);
    l.abrechnung!.rechnungsverwaltung = gestellteRechnungEintragen(undefined, { nr: 'ar-0001', brutto: '1' });
    expect(inRechnungsverwaltung(l, 'AR-0001')).toBe(true);
  });
});
