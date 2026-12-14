import { describe, expect, it } from 'vitest';
import { k3InKalkulation, k3LoehneAktualisieren, k3Rechnen, leereKalkulation, mittellohn, neueLohntafel, neuerK3Satz, type K3Satz } from '../src/index.js';

const satz = (): K3Satz => ({
  id: 'k3-test', name: 'Test',
  partie: [
    { id: 'a', bezeichnung: 'Facharbeiter', gruppe: 'B', anzahl: '2', kvLohn: '20' },
    { id: 'b', bezeichnung: 'Hilfsarbeiter', gruppe: 'D', anzahl: '1', kvLohn: '17' },
  ],
  arbeitszeit: { wochenstunden: '40', tageJeWoche: '5' },
  zulagen: [],
  zeiten: { urlaubstage: '25', feiertage: '10', sonderzahlungenMonate: '2' },
  abgaben: [{ id: 'sv', bezeichnung: 'SV', prozent: '20', basis: 'brutto' }],
  lohngebunden: [{ id: 'f', bezeichnung: 'Fahrt', betrag: '16', je: 'tag' }],
});

describe('K3-Satz (Bruttomittellohn)', () => {
  it('rechnet Zeitanteil, Lohnnebenkosten und Mittellohnkosten', () => {
    const e = k3Rechnen(satz());
    expect(e.mittellohn).toBe('19.0000');
    expect(e.bezahlteStunden).toBe('2085.71');
    expect(e.nichtleistungsStunden).toBe('280.00');
    expect(e.produktiveStunden).toBe('1805.71');
    expect(e.sonderzahlungsStunden).toBe('347.62');
    expect(e.zeitanteilProzent).toBe('34.7574');
    expect(e.lohnnebenkostenProzent).toBe('61.7089');
    expect(e.lohngebundenJeStunde).toBe('2.0000');
    expect(e.mittellohnkosten).toBe('32.7247');
    expect(e.hinweise).toEqual([]);
  });

  it('rechnet Überstundenzuschläge, Zulagen und Überzahlung als Aufzahlungen', () => {
    const s = satz();
    s.partie = [{ id: 'a', bezeichnung: 'FA', anzahl: '1', kvLohn: '20', ueberzahlungProzent: '10' }];
    s.arbeitszeit = { wochenstunden: '40', tageJeWoche: '5', ueberstundenJeWoche: '10', ueberstundenZuschlagProzent: '50' };
    s.zulagen = [{ id: 'z', bezeichnung: 'Schmutz', betragJeStunde: '2.20', anteilProzent: '50' }];
    const e = k3Rechnen(s);
    expect(e.mittellohn).toBe('22.0000');
    expect(e.ueberstundenProzent).toBe('10.0000'); // 10/50 × 50 %
    expect(e.zulagenProzent).toBe('5.0000'); // 1,10 €/h von 22 €
    expect(e.aufzahlungenProzent).toBe('15.0000');
    expect(e.aufzahlungen).toBe('3.3000');
  });

  it('übernimmt den Satz in die Kalkulation und aktualisiert Löhne aus der Lohntafel', () => {
    const k = leereKalkulation();
    const s = satz();
    k3InKalkulation(k.grundlagen, s, '2026-12-14T00:00:00Z');
    expect(k.grundlagen.arbeitskraefte.map((a) => a.stundenlohn)).toEqual(['20.0000', '17.0000']);
    expect(k.grundlagen.k3?.name).toBe('Test');
    expect(mittellohn(k.grundlagen).mittellohnkosten).toBe('32.7247');

    const tafel = neueLohntafel();
    tafel.gruppen.find((g) => g.gruppe === 'B')!.kvLohn = '21.00';
    const r = k3LoehneAktualisieren(s, tafel);
    expect(r).toEqual({ geaendert: 2, fehlend: [] });
    expect(s.partie.map((p) => p.kvLohn)).toEqual(['21.00', '16.50']);
    expect(k3Rechnen(neuerK3Satz()).hinweise).toEqual([]);
  });
});

describe('Preisanteile aufteilen', async () => {
  const { epAufteilen, epAusAnteilen } = await import('../src/index.js');
  it('teilt im bisherigen Verhältnis auf, Rest in Sonstiges', () => {
    expect(epAufteilen({ preisanteilLohn: '10', preisanteilSonstiges: '8' }, '20')).toEqual({ einheitspreis: '20.00', preisanteilLohn: '11.11', preisanteilSonstiges: '8.89' });
    expect(epAufteilen({ preisanteilLohn: '0.79', preisanteilSonstiges: '0.53' }, '1.32')).toEqual({ einheitspreis: '1.32', preisanteilLohn: '0.79', preisanteilSonstiges: '0.53' });
    expect(epAufteilen({}, '5')).toEqual({ einheitspreis: '5.00', preisanteilLohn: '0.00', preisanteilSonstiges: '5.00' });
    expect(epAusAnteilen('0.79', '0.53').einheitspreis).toBe('1.32');
    expect(epAusAnteilen(undefined, undefined).einheitspreis).toBeUndefined();
  });
});
