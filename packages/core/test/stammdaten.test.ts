import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  allePositionen, artikelNettopreis, artikelSuchen, bauelementAusLv, bauelementEinfuegen, betriebsmittelAusArtikel, betriebsmittelAusPreislisten,
  datanormLesen, datanormText, importOnlv, kalkulationspreiseAktualisieren, komponenteAusBetriebsmittel, lieferantBewerten, preislisteAusZeilen,
  type Leistungsverzeichnis,
} from '../src/index.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');

describe('Stammdaten', () => {
  it('liest DATANORM 4 mit Preiseinheit, Rabatt, EAN und Löschsatz', () => {
    const text = [
      'A;N;1001;00;Ziegel 25 cm;Planziegel;1;2;Stk;12550;R1;WG10;',
      'A;N;1002;00;Mörtel;Sackware;2;0;Sack;890;R2;WG20;',
      'A;N;1003;00;Alt;;1;0;Stk;100;R1;WG10;',
      'B;N;1001;;;;;;9001234567890;',
      'A;L;1003;00;;;;;;;;;',
    ].join('\r\n');
    const { liste } = datanormLesen(text, 'test.001');
    expect(liste.artikel.map((a) => a.nr)).toEqual(['1001', '1002']);
    const z = liste.artikel[0]!;
    expect(z).toMatchObject({ preis: '125.50', preiseinheit: 100, einheit: 'Stk', ean: '9001234567890', rabattgruppe: 'R1' });
    liste.rabatte = { R1: '20' };
    expect(artikelNettopreis(z, liste)).toBe('1.0040');
    expect(artikelNettopreis(liste.artikel[1]!, liste)).toBe('8.9000'); // netto, kein Rabatt
    expect(artikelSuchen(liste, 'planziegel').map((a) => a.nr)).toEqual(['1001']);
    expect(() => datanormLesen('nichts')).toThrow();
  });

  it('dekodiert Codepage 850', () => {
    expect(datanormText(new Uint8Array([0x4d, 0x94, 0x72, 0x74, 0x65, 0x6c]))).toBe('Mörtel');
  });

  it('liest Preislisten aus Tabellen', () => {
    const l = preislisteAusZeilen([['Titel'], ['Art.-Nr.', 'Bezeichnung', 'Einheit', 'Preis'], ['A1', 'Kies', 't', 18.5], ['A2', 'Sand', 't', '12,40 €'], ['', 'leer', '', '']], 'Liste');
    expect(l.artikel.map((a) => [a.nr, a.preis])).toEqual([['A1', '18.5'], ['A2', '12.40']]);
    expect(() => preislisteAusZeilen([['x', 'y']], 'L')).toThrow();
  });

  it('verknüpft Betriebsmittel mit Kalkulation und Preislisten', () => {
    const { liste } = datanormLesen('A;N;1001;00;Ziegel;;2;0;Stk;150;;;', 'x');
    const bm = betriebsmittelAusArtikel(liste, liste.artikel[0]!);
    expect(bm.preis).toBe('1.5000');
    const lv = importOnlv(fixture);
    const pid = [...allePositionen(lv)][0]!.pos.id;
    lv.kalkulation = { ...(lv.kalkulation ?? ({} as NonNullable<Leistungsverzeichnis['kalkulation']>)), positionen: { [pid]: { komponenten: [komponenteAusBetriebsmittel(bm, '10')] } } } as NonNullable<Leistungsverzeichnis['kalkulation']>;
    liste.artikel[0]!.preis = '1.80';
    const neu = betriebsmittelAusPreislisten([bm], [liste]);
    expect(neu[0]!.preis).toBe('1.8000');
    expect(kalkulationspreiseAktualisieren(lv, neu)).toEqual({ geaendert: 1, positionen: 1 });
    expect(lv.kalkulation!.positionen[pid]!.komponenten[0]!.preis).toBe('1.8000');
    expect(kalkulationspreiseAktualisieren(lv, neu).geaendert).toBe(0);
  });

  it('bewertet Lieferanten', () => {
    const e = lieferantBewerten({ id: 'l', name: 'X', art: 'lieferant', beurteilungen: [
      { id: '1', datum: '2026-01-01', qualitaet: 1, termintreue: 2 }, { id: '2', datum: '2026-02-01', qualitaet: 2, termintreue: 4, preis: 3 },
    ] });
    expect(e).toMatchObject({ anzahl: 2, qualitaet: '1.50', termintreue: '3.00', preis: '3.00' });
    expect(e.gesamt).toBe('2.50');
  });

  it('speichert und fügt Bauelemente ein', () => {
    const lv = importOnlv(fixture);
    const ps = [...allePositionen(lv)].filter((k) => k.pos.einheit !== undefined).slice(0, 2);
    ps[0]!.pos.menge = '20'; ps[1]!.pos.menge = '5';
    const e = bauelementAusLv(lv, ps.map((k) => k.pos.id), { name: 'Wand', einheit: 'm2', menge: '10' });
    expect(e.teile.map((t) => t.faktor)).toEqual(['2.0000', '0.5000']);
    const ulg = lv.leistungsgruppen[0]!.ulgs[0]!;
    const vorher = ulg.grundtexte.length;
    const neu = bauelementEinfuegen(lv, ulg, e, '3');
    expect(neu.map((p) => p.menge)).toEqual(['6.000', '1.500']);
    expect(ulg.grundtexte.length).toBe(vorher + 2);
  });
});
