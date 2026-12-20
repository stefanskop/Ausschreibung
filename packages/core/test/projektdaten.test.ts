import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allePositionen, auftragsLv, importOnlv, kennwertAuswertung, projektdatenBereinigen, ustTabelle, variantenImLv, zusammenstellung } from '../src/index.js';

const lv = () => importOnlv(readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8'));

describe('Allgemeine Projektdaten', () => {
  it('Kennwerte: LV-Summe je Einheit', () => {
    const l = lv();
    l.projektdaten = { kennwerte: [{ bezeichnung: 'BGF', wert: '250', einheit: 'm²' }, { bezeichnung: 'leer', wert: '0' }] };
    const summe = Number(zusammenstellung(l).leistungssumme);
    const k = kennwertAuswertung(l);
    expect(Number(k[0]!.jeEinheit)).toBeCloseTo(summe / 250, 2);
    expect(k[1]!.jeEinheit).toBeUndefined();
  });
  it('USt-Tabelle mit Standard, Varianten aus dem LV, Bereinigen', () => {
    const l = lv();
    expect(ustTabelle(l)).toEqual([{ gruppe: '0', prozent: '20', bezeichnung: 'Normalsteuersatz' }]);
    const p = [...allePositionen(l)].find((x) => x.pos.einheit);
    p!.pos.variantennummer = '2';
    l.projektdaten = { varianten: [{ nr: '1', bezeichnung: 'Holz' }] };
    expect(variantenImLv(l)).toEqual([{ nr: '1', positionen: 0, bezeichnung: 'Holz' }, { nr: '2', positionen: 1, bezeichnung: undefined }]);
    expect(projektdatenBereinigen({ zugelassen: {}, kennwerte: [], staendigeVorbemerkungen: ' ' })).toBeUndefined();
    expect(projektdatenBereinigen({ zusatzangebote: { alternativ: true } })).toEqual({ zusatzangebote: { alternativ: true } });
  });
  it('Auftrags-LV ohne Bieter übernimmt die Preise des Ausschreibungs-LV', () => {
    const l = lv();
    l.art = 'ausschreibungs-lv';
    l.abrechnung = { rechnungen: [], regie: [], nachtraege: [], haftruecklassProzent: '3' };
    const a = auftragsLv(l);
    expect(a.art).toBe('angebots-lv');
    expect(a.ausschreibungId).toBe(l.id);
    expect(a.kenndaten.lvBezeichnung).toMatch(/– Auftrag$/);
    expect(zusammenstellung(a).leistungssumme).toBe(zusammenstellung(l).leistungssumme);
    expect(a.abrechnung?.haftruecklassProzent).toBe('3');
    expect(() => auftragsLv(l, 'gibtsnicht')).toThrow();
  });
});
