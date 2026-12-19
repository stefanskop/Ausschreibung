import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  abzueglichSumme, allePositionen, gestellteRechnungEintragen, importOnlv, leereAbrechnung, leereRechnungsverwaltung, positionsSchluessel,
  rechnungAnlegen, summenblock, zahlungRunden, zusatzzeilenAnwenden, type Leistungsverzeichnis,
} from '../src/index.js';
import { exportRechnungPdf, rechnungSummen } from '../src/export/rechnung.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');
const P2 = '033301A1';

/** 100 m × 100,00 = 10.000,00 netto, USt 20 % */
function lv(): Leistungsverzeichnis {
  const l = importOnlv(fixture);
  for (const k of allePositionen(l)) k.pos.einheitspreis = positionsSchluessel(k.nr, k.pos.mfv) === P2 ? '100' : '0';
  l.abrechnung = { ...leereAbrechnung(), deckungsruecklassProzent: '0', haftruecklassProzent: '0', ustProzent: '20' };
  rechnungAnlegen(l).mengen[P2] = { eingereicht: '100' };
  return l;
}

describe('Rechnungsverwaltung', () => {
  it('Zusatzzeilen: B vor % ergibt 9.604, in vertauschter Reihenfolge 9.600', () => {
    expect(zusatzzeilenAnwenden('10000', [{ k: 'B', wert: '-200' }, { k: '%', wert: '-2' }]).summe).toBe('9604.00');
    expect(zusatzzeilenAnwenden('10000', [{ k: '%', wert: '-2' }, { k: 'B', wert: '-200' }]).summe).toBe('9600.00');
    expect(zusatzzeilenAnwenden('10000', [{ k: 'B', wert: '' }]).zeilen).toHaveLength(0);
  });

  it('Rechenprobe der Hilfe: Deckung nach USt und frühere Zahlung', () => {
    const s = summenblock({ basis: '10000', ustProzent: '20', zusatzzeilen: [{ k: 'B', wert: '-200' }, { k: '%', wert: '-2' }], ruecklassNachUstProzent: '5', abzueglich: '1200' });
    expect(s).toMatchObject({ netto: '9604.00', ust: '1920.80', brutto: '11524.80', ruecklassNachUst: '576.24', zahlungsbetrag: '9748.56', fehler: [] });
    // Deckung nach USt neben Haft-/Deckungsrücklass ist ausgeschlossen
    const x = summenblock({ basis: '10000', ustProzent: '20', ruecklassNachUstProzent: '5', ruecklassVorUst: true });
    expect(x.ruecklassNachUst).toBe('0.00');
    expect(x.fehler).toHaveLength(1);
  });

  it('Gestellte Rechnungen: gleiche Nummer überschreibt, Abzug ohne die aktuelle Nummer', () => {
    let rv = gestellteRechnungEintragen(undefined, { nr: 'TR-01', brutto: '1000', automatisch: true });
    rv = gestellteRechnungEintragen(rv, { nr: 'TR-02', brutto: '500' });
    rv = gestellteRechnungEintragen(rv, { nr: 'tr-01', brutto: '1200' });
    expect(rv.gestellt.map((g) => [g.nr, g.brutto])).toEqual([['tr-01', '1200'], ['TR-02', '500']]);
    expect(abzueglichSumme(rv, 'rechnungen', 'TR-02')).toBe('1200.00');
    expect(abzueglichSumme({ ...leereRechnungsverwaltung(), zahlungen: [{ id: 'z', betrag: '1.200,00'.replace('.', '') }] }, 'zahlungen')).toBe('1200.00');
  });

  it('Rundung des Zahlungsbetrags', () => {
    expect(zahlungRunden('9748.56', '0.10')).toBe('9748.60');
    expect(zahlungRunden('9748.56', '1.00')).toBe('9749.00');
    expect(zahlungRunden('9748.56', 'keine')).toBe('9748.56');
  });

  it('Rechnungsdruck übernimmt Zusatzzeilen und erhaltene Zahlungen', async () => {
    const l = lv();
    l.abrechnung!.rechnungsverwaltung = { ...leereRechnungsverwaltung(), zusatzzeilen: [{ k: 'B', wert: '-200' }, { k: '%', wert: '-2' }], zahlungen: [{ id: 'z', betrag: '1200' }] };
    expect(rechnungSummen(l, 1).netto).toBe('9604.00');
    const s = rechnungSummen(l, 1, { abzueglich: 'zahlungen', ruecklassNachUstProzent: '5' });
    expect(s.zahlungsbetrag).toBe('9748.56');
    const pdf = await exportRechnungPdf(l, 1, { abzueglich: 'zahlungen', ruecklassNachUstProzent: '5' });
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
  });
});

describe('Druckmasken und Datenbasis', () => {
  it('Original rechnet mit AR-, Korrektur mit Korrekturmengen', () => {
    const l = lv();
    l.abrechnung!.rechnungen[0]!.mengen[P2] = { eingereicht: '100', geprueft: '90' };
    expect(rechnungSummen(l, 1, { datenbasis: 'original' }).netto).toBe('10000.00');
    expect(rechnungSummen(l, 1, { datenbasis: 'korrektur' }).netto).toBe('9000.00');
    expect(rechnungSummen(l, 1, { datenbasis: 'ueberarbeitung' }).netto).toBe('9000.00');
  });

  it('alle fünf Layouts erzeugen ein PDF', async () => {
    const l = lv();
    for (const k of allePositionen(l)) if (positionsSchluessel(k.nr, k.pos.mfv) === P2) { k.pos.preisanteilLohn = '40'; k.pos.preisanteilSonstiges = '60'; }
    l.abrechnung!.rechnungen[0]!.mengen[P2] = { eingereicht: '100', geprueft: '90' };
    for (const druckmaske of [1, 2, 3, 4, 5] as const) {
      const pdf = await exportRechnungPdf(l, 1, { druckmaske, datenbasis: 'ueberarbeitung', preiseUnterdruecken: druckmaske === 3 });
      expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
    }
  });
});

describe('E-Rechnung mit Zusatzzeilen', () => {
  it('ebInterface übernimmt Zusatzzeilen als Abschläge und den Betrag des Summenblocks', async () => {
    const { exportEbInterface } = await import('../src/export/ebinterface.js');
    const l = lv();
    l.abrechnung!.rechnungsverwaltung = { ...leereRechnungsverwaltung(), zusatzzeilen: [{ k: 'B', wert: '-200' }, { k: '%', wert: '-2' }] };
    const { xml } = exportEbInterface(l, 1);
    expect(xml).toContain('<TotalGrossAmount>11524.80</TotalGrossAmount>');
    expect(xml).toContain('<Amount>200.00</Amount>');
    expect(xml).toContain('<Amount>196.00</Amount>');
  });
});
