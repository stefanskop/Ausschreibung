import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  allePositionen, bieterlueckenFuellen, importOnlv, leereAbrechnung, lvEinfuegen, lvInZweitsprache, lvSortieren, lvVergleichen, mengeNachSchluessel,
  offeneBieterluecken, positionsSchluessel, preiseUmrechnen, pruefsummen, stoffgruppenAuswertung, topAuswertung, uebersetzungenUebernehmen,
  uebersetzungsTabelle, type Leistungsverzeichnis, type Position,
} from '../src/index.js';
import { exportLvVergleichPdf, exportNachtragshistoriePdf, exportTopsXlsx, exportUebersetzungXlsx, uebersetzungAusXlsx } from '../src/export/werkzeuge.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');
const P1 = '011202B';
const P2 = '033301A1';
function lv(): Leistungsverzeichnis {
  const l = importOnlv(fixture);
  for (const k of allePositionen(l)) {
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    k.pos.einheitspreis = key === P1 ? '100' : key === P2 ? '10' : undefined;
  }
  return l;
}
const pos = (l: Leistungsverzeichnis, key: string): Position => [...allePositionen(l)].find((k) => positionsSchluessel(k.nr, k.pos.mfv) === key)!.pos;

describe('LV-Werkzeuge', () => {
  it('rechnet Preise um (Prozent, Zielsumme, Währung) mit Protokoll', () => {
    const l = lv();
    const p = preiseUmrechnen(l, { art: 'prozent', wert: '-3' });
    expect(p.summeAlt).toBe('1551.25');
    expect(pos(l, P1).einheitspreis).toBe('97.00');
    expect(p.zeilen).toHaveLength(2);
    const z = preiseUmrechnen(l, { art: 'zielsumme', wert: '1500' });
    expect(Number(z.rundungsdifferenz!)).toBeLessThan(1);
    const w = preiseUmrechnen(l, { art: 'faktor', wert: '24.5', waehrung: 'CZK', lgs: ['01'] });
    expect(w.zeilen.map((x) => x.key)).toEqual([P1]);
    expect(l.kenndaten.waehrung).toBe('CZK');
    expect(() => preiseUmrechnen(l, { art: 'prozent', wert: '-100' })).toThrow();
  });

  it('sortiert, fügt zusammen und vergleicht', () => {
    const l = lv();
    l.leistungsgruppen.reverse();
    expect(lvSortieren(l)).toBeGreaterThan(0);
    expect(l.leistungsgruppen[0]!.nr <= l.leistungsgruppen.at(-1)!.nr).toBe(true);
    const ziel = lv();
    const anzahl = [...allePositionen(ziel)].length;
    const e1 = lvEinfuegen(ziel, lv());
    expect(e1.positionen).toBe(0);
    expect(e1.konflikte).toHaveLength(anzahl);
    const e2 = lvEinfuegen(ziel, lv(), 'anhaengen');
    expect(Object.keys(e2.umnummeriert).length).toBe(lv().leistungsgruppen.length);
    expect([...allePositionen(ziel)].length).toBe(anzahl * 2);
    const neu = lv();
    pos(neu, P2).menge = '130';
    pos(neu, P1).stichwort = 'geändert';
    const v = lvVergleichen(lv(), neu);
    expect(v.zeilen.find((x) => x.key === P2)).toMatchObject({ mengeDifferenz: '9.875', gbDifferenz: '98.75' });
    expect(v.zeilen.find((x) => x.key === P1)!.textGeaendert).toBe(true);
    const a = pruefsummen(lv()), b = pruefsummen(neu);
    expect(a.positionen).toBe(b.positionen);
    expect(a.textPruefzahl).not.toBe(b.textPruefzahl);
    expect(a.preisPruefzahl).toBe(b.preisPruefzahl);
    expect(pruefsummen(lv())).toEqual(a);
  });

  it('füllt Bieterlücken, verwaltet die Zweitsprache, Stoffgruppen und Tops', async () => {
    const l = lv();
    const offen = offeneBieterluecken(l);
    expect(offen.length).toBeGreaterThan(0);
    const n = bieterlueckenFuellen(l, 'lt. Angebot');
    expect(n).toBe(offen.reduce((s, o) => s + o.pflicht + o.optional, 0));
    expect(offeneBieterluecken(l)).toEqual([]);
    const t = uebersetzungsTabelle(l);
    expect(uebersetzungenUebernehmen(l, [{ key: P1, stichwortZweit: 'Plate load test', langtextZweit: 'Static plate load test.' }, { key: `LG ${l.leistungsgruppen[0]!.nr}`, stichwortZweit: 'Site facilities' }])).toBe(2);
    const zweit = lvInZweitsprache(l);
    expect(pos(zweit, P1).stichwort).toBe('Plate load test');
    expect(zweit.leistungsgruppen[0]!.ueberschrift).toBe('Site facilities');
    expect(pos(l, P1).stichwort).not.toBe('Plate load test');
    const xlsx = await exportUebersetzungXlsx(l);
    const gelesen = await uebersetzungAusXlsx(new Uint8Array(xlsx));
    expect(gelesen).toHaveLength(t.length);
    expect(gelesen.find((x) => x.key === P1)).toMatchObject({ stichwortZweit: 'Plate load test' });

    pos(l, P1).stoffgruppe = 'Beton';
    expect(stoffgruppenAuswertung(l).find((s) => s.stoffgruppe === 'Beton')).toMatchObject({ positionen: 1, summe: '350.00' });
    l.tops = ['Top 1', 'Top 2'];
    mengeNachSchluessel(pos(l, P2), { 'Top 1': '60', 'Top 2': '40' });
    expect(pos(l, P2).topMengen).toEqual({ 'Top 1': '72.075', 'Top 2': '48.050' });
    const ta = topAuswertung(l);
    expect(ta.summen).toEqual({ 'Top 1': '720.75', 'Top 2': '480.50' });
    expect(ta.nichtZugeordnet).toBe('350.00');
    expect((await exportTopsXlsx(l)).subarray(0, 2).toString()).toBe('PK');
    expect((await exportLvVergleichPdf(lv(), l)).subarray(0, 4).toString()).toBe('%PDF');
    l.abrechnung = leereAbrechnung();
    l.abrechnung.nachtraege.push({ id: 'n', nr: 'N01', bezeichnung: 'Mehrleistung', status: 'beauftragt' });
    pos(l, P1).nachtrag = 'N01';
    expect((await exportNachtragshistoriePdf(l)).subarray(0, 4).toString()).toBe('%PDF');
  });
});
