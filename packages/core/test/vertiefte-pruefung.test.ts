import { describe, expect, it } from 'vitest';
import { addLeistungsgruppe, addPosition, addUnterleistungsgruppe, aufklaerungsPunkt, aufklaerungsText, aufklaerungsVorschlaege, createLv, GESAMTPREIS, lvAusStamm, vertieftePruefungStand } from '../src/index.js';
import { aufklaerungsschreiben, exportAufklaerungDocx, exportAufklaerungPdf } from '../src/export/aufklaerung.js';
import { vergabevermerkInhalt } from '../src/export/vergabevermerk.js';

function lvMitAngeboten() {
  const lv = createLv({ lvBezeichnung: 'Rohbau', vorhaben: 'Schule' });
  const u = addUnterleistungsgruppe(addLeistungsgruppe(lv, 'Beton', '07'), 'Wände');
  const keys = ['Beton', 'Schalung', 'Fuge'].map((stichwort, i) => {
    const k = addPosition(u, { stichwort, einheit: 'm2', menge: ['1000', '500', '10'][i] });
    return `07${u.nr}${k.gt.nr}${k.pos.ftnr ?? ''}${k.pos.mfv ?? ''}`;
  }) as [string, string, string];
  const preise = (...e: string[]) => Object.fromEntries(keys.map((k, i) => [k, { ep: e[i] }]));
  lv.vergabe = {
    bieter: ['Alpha', 'Beta', 'Gamma'].map((name, i) => ({ id: `b${i}`, name, ort: 'Linz' })),
    angebote: [{ id: '0', bieterId: 'b0', preise: preise('40', '30', '9') }, { id: '1', bieterId: 'b1', preise: preise('100', '31', '5') }, { id: '2', bieterId: 'b2', preise: preise('104', '32', '5') }],
  };
  return { lv, keys };
}

describe('Vertiefte Angebotsprüfung', () => {
  it('schlägt unterpreiste und überhöhte Positionen sowie den niedrigen Gesamtpreis vor', () => {
    const { lv, keys } = lvMitAngeboten();
    const v = aufklaerungsVorschlaege(lv, 'b0');
    expect(v.map((x) => [x.schluessel, x.status, x.wesentlich])).toEqual([[GESAMTPREIS, 'gesamt', true], [keys[0], 'niedrig', true], [keys[2], 'hoch', false]]);
    expect(v[1]!.grund).toBe('Einheitspreis 60 % unter dem Median der Angebote');
    expect(aufklaerungsVorschlaege(lv, 'b1')).toEqual([]);
    expect(aufklaerungsVorschlaege(lv, 'fehlt')).toEqual([]);
  });

  it('erstellt das Schreiben ohne Vergleichswerte und führt den Stand', async () => {
    const { lv } = lvMitAngeboten();
    expect(() => aufklaerungsschreiben(lv, 'b0')).toThrow('keine Punkte');
    const p = { punkte: aufklaerungsVorschlaege(lv, 'b0').slice(0, 2).map(aufklaerungsPunkt), aufklaerungAm: '2026-12-01', antwortBis: '2026-12-15' };
    lv.vergabe!.vertiefte = { b0: p };
    const s = aufklaerungsschreiben(lv, 'b0');
    expect(s.punkte.map((x) => x.angebot)).toEqual(['55.090,00 € netto', '1.000,00 m2 zu 40,00 €']);
    expect(JSON.stringify(s)).not.toMatch(/Median|100,00 €|60 %/);
    expect(aufklaerungsText(p)).toContain('bis spätestens 15.12.2026');
    expect((await exportAufklaerungPdf(lv, 'b0')).subarray(0, 4).toString()).toBe('%PDF');
    expect((await exportAufklaerungDocx(lv, 'b0')).subarray(0, 2).toString()).toBe('PK');
    expect(vertieftePruefungStand(lv, 'b0', '2026-12-10')).toMatchObject({ status: 'aufgefordert', offen: 2 });
    expect(vertieftePruefungStand(lv, 'b0', '2026-12-16')!.status).toBe('Frist abgelaufen');
  });

  it('hält Antwort und Beurteilung im Vergabevermerk fest', () => {
    const { lv } = lvMitAngeboten();
    lv.vergabe!.vertiefte = { b0: { punkte: [{ ...aufklaerungsPunkt(aufklaerungsVorschlaege(lv, 'b0')[1]!), antwort: 'Eigene Schalung', beurteilung: 'nicht-nachvollziehbar', anmerkung: 'Lohnkosten fehlen' }], ergebnis: 'ausscheiden', begruendung: 'Nicht kostendeckend' } };
    const a = vergabevermerkInhalt(lv).abschnitte.find((x) => x.titel === 'Vertiefte Angebotsprüfung Alpha')!;
    expect(a.tabelle!.zeilen[0]!.slice(3)).toEqual(['Eigene Schalung', 'nicht nachvollziehbar: Lohnkosten fehlen']);
    expect(a.felder!.find(([l]) => l === 'Ergebnis')![1]).toContain('auszuscheiden');
    const neu = lvAusStamm(lv);
    expect(neu.vergabe!.vertiefte).toBeUndefined();
  });
});
