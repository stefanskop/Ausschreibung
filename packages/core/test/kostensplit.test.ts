import { describe, expect, it } from 'vitest';
import { addLeistungsgruppe, addPosition, addUnterleistungsgruppe, createLv, kostensplit, neuerKostentraeger, splitSchluessel, toScaled, type Leistungsverzeichnis, type RechnungsSplit } from '../src/index.js';
import { exportKostensplitPdf, exportKostensplitXlsx } from '../src/export/kostensplit.js';

function lvMitRechnungen() {
  const lv = createLv({ lvBezeichnung: 'Auftrag' });
  lv.art = 'angebots-lv';
  const keys: string[] = [];
  for (const [t, nr, menge, ep] of [['Beton', '07', '100', '33.33'], ['Fenster', '51', '10', '777.77']] as const) {
    const u = addUnterleistungsgruppe(addLeistungsgruppe(lv, t, nr), t);
    const k = addPosition(u, { stichwort: t, einheit: 'm2', menge, einheitspreis: ep });
    keys.push(`${nr}${u.nr}${k.gt.nr}${k.pos.ftnr ?? ''}${k.pos.mfv ?? ''}`);
  }
  const [beton, fenster] = keys as [string, string];
  lv.abrechnung = {
    rechnungen: [
      { id: 'r1', nr: 1, art: 'teil', status: 'geprueft', mengen: { [beton]: { geprueft: '50' } } },
      { id: 'r2', nr: 2, art: 'schluss', status: 'geprueft', mengen: { [beton]: { geprueft: '101' }, [fenster]: { geprueft: '9.5' } } },
    ],
    regie: [{ id: 'x', beschreibung: 'Regie', menge: '3', einheit: 'h', ep: '61.11', rechnungNr: 2 }], nachtraege: [],
    deckungsruecklassProzent: '7', haftruecklassProzent: '3',
    kostensplit: { traeger: [{ id: 'a', nr: '1', bezeichnung: 'Haus A', prozent: '33.3333' }, { id: 'b', nr: '2', bezeichnung: 'Haus B', prozent: '33.3333' }, { id: 'c', nr: '3', bezeichnung: 'Garage', prozent: '33.3334' }] },
  };
  lv.nachlassProzent = '2.5';
  return { lv, beton, fenster };
}
function summenStimmen(s: RechnungsSplit) {
  for (const f of ['auftrag', 'gesamtleistung', 'ruecklass', 'bisherige', 'netto', 'ust', 'brutto'] as const) expect(s.zeilen.reduce((x, z) => x + toScaled(z[f], 2), 0n), f).toBe(toScaled(s.summe[f], 2));
}
const zeile = (lv: Leistungsverzeichnis, nr: number, id: string) => kostensplit(lv).find((s) => s.nr === nr)!.zeilen.find((z) => z.traegerId === id)!;

describe('Kostensplit', () => {
  it('teilt jede Rechnung centgenau auf, auch bei Dritteln, Rücklass, Nachlass und Regie', () => {
    const { lv } = lvMitRechnungen();
    const s = kostensplit(lv);
    expect(s).toHaveLength(2);
    s.forEach(summenStimmen);
    lv.abrechnung!.zuschlaege = [{ id: 'z', bezeichnung: 'Nachlass', art: 'nachlass', prozent: '1.7', lgs: ['51'], imAuftrag: true }];
    kostensplit(lv).forEach(summenStimmen);
  });

  it('verwendet den genauesten Schlüssel: Position vor Tops vor LG vor Standard', () => {
    const { lv, beton, fenster } = lvMitRechnungen();
    const sp = lv.abrechnung!.kostensplit!;
    sp.lgs = { '51': { a: '100' } };
    expect(zeile(lv, 2, 'b').jeLg).toEqual({ '07': '1122.11' });
    expect(zeile(lv, 2, 'a').jeLg['51']).toBe('7388.82');
    sp.positionen = { [fenster]: { b: '1', c: '3' } };
    expect(zeile(lv, 2, 'a').jeLg['51']).toBeUndefined();
    expect(zeile(lv, 2, 'c').jeLg['51']).toBe('5541.62');
    const pos = lv.leistungsgruppen[0]!.ulgs[0]!.grundtexte[0]!.positionen[0]!;
    pos.topMengen = { 'Top 1': '60', 'Top 2': '40' };
    sp.traeger[0]!.top = 'Top 1'; sp.traeger[1]!.top = 'Top 2';
    expect(splitSchluessel(sp, '07', beton, pos).herkunft).toBe('standard');
    sp.nachTops = true;
    expect(splitSchluessel(sp, '07', beton, pos)).toEqual({ herkunft: 'tops', verteilung: { a: '60', b: '40' } });
    kostensplit(lv).forEach(summenStimmen);
  });

  it('Nachlass einer LG trifft nur deren Kostenträger', () => {
    const { lv } = lvMitRechnungen();
    lv.nachlassProzent = undefined;
    lv.abrechnung!.regie = [];
    lv.abrechnung!.kostensplit!.lgs = { '07': { a: '100' }, '51': { b: '100' } };
    lv.abrechnung!.zuschlaege = [{ id: 'z', bezeichnung: 'Nachlass', art: 'nachlass', prozent: '10', lgs: ['51'] }];
    expect(zeile(lv, 2, 'a').gesamtleistung).toBe('3366.33');
    expect(zeile(lv, 2, 'b').gesamtleistung).toBe('6649.94');
  });

  it('weist Beträge ohne Schlüssel gesondert aus und schreibt PDF und Excel', async () => {
    const { lv } = lvMitRechnungen();
    lv.abrechnung!.kostensplit = { traeger: [neuerKostentraeger(undefined, 'Haus A')] };
    const s = kostensplit(lv);
    expect(s[1]!.zeilen.map((z) => [z.bezeichnung, z.anteilProzent])).toEqual([['Haus A', '0.00'], ['ohne Kostenträger', '100.00']]);
    s.forEach(summenStimmen);
    expect((await exportKostensplitPdf(lv, 2)).subarray(0, 4).toString()).toBe('%PDF');
    expect((await exportKostensplitXlsx(lv)).subarray(0, 2).toString()).toBe('PK');
    await expect(exportKostensplitPdf(lv, 9)).rejects.toThrow('nicht gefunden');
    lv.abrechnung!.kostensplit = undefined;
    expect(kostensplit(lv)).toEqual([]);
  });
});
