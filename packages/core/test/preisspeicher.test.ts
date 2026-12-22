import { describe, expect, it } from 'vitest';
import { addLeistungsgruppe, addPosition, addUnterleistungsgruppe, auftragsLv, createLv, preisdatenbank, preisstandFaktor, type Leistungsverzeichnis } from '../src/index.js';

function lvMit(name: string, projektId: string, datum: string | undefined, eps: string[]): Leistungsverzeichnis {
  const lv = createLv({ lvBezeichnung: name });
  lv.projektId = projektId;
  const lg = addLeistungsgruppe(lv, 'Baumeister', '01');
  const k = addPosition(addUnterleistungsgruppe(lg, 'Beton'), { stichwort: 'Beton C25/30', einheit: 'm3', menge: '10' });
  const nr = `01${lg.ulgs[0]!.nr}${lg.ulgs[0]!.grundtexte[0]!.nr}${k.pos.ftnr ?? ''}${k.pos.mfv ?? ''}`;
  lv.vergabe = { bieter: eps.map((_, i) => ({ id: `b${i}`, name: `Bieter ${i + 1}` })), angebote: eps.map((ep, i) => ({ id: `a${i}`, bieterId: `b${i}`, eingelangtAm: datum, preise: { [nr]: { ep } } })) };
  return lv;
}
const index = { '2020-01': '100', '2023-01': '125', '2026-01': '150' };

describe('Preisspeicher mit Preisstand', () => {
  const alt = lvMit('Alt', 'p1', '2020-03-10', ['200', '220']);
  const neu = lvMit('Neu', 'p2', '2024-06-01', ['300']);
  const einzig = (m: ReturnType<typeof preisdatenbank>) => [...m.values()][0]!;

  it('rechnet alte Preise auf den Stichtag um, mit dem letzten Indexwert davor', () => {
    expect(preisstandFaktor(index, '2020-03', '2026-12')).toBe('1.500000');
    expect(preisstandFaktor(index, '2019-12', '2026-12')).toBeUndefined();
    const s = einzig(preisdatenbank([alt, neu], { index, stichtag: '2026-12-01' }));
    expect(s).toMatchObject({ anzahl: 3, min: '300.00', median: '330.00', max: '360.00', neuester: '360.00' });
    expect(s.werte[0]).toMatchObject({ ep: '360.00', epOriginal: '300', faktor: '1.200000', datum: '2024-06-01', projektId: 'p2' });
    expect(s.nichtUmgerechnet).toBeUndefined();
    expect(einzig(preisdatenbank([alt, neu])).median).toBe('220.00');
  });

  it('filtert nach Alter, Projekt und Herkunft', () => {
    expect(einzig(preisdatenbank([alt, neu], { stichtag: '2026-12-01', maxAlterJahre: '3' })).anzahl).toBe(1);
    expect(einzig(preisdatenbank([alt, neu], { projektIds: ['p1'] })).anzahl).toBe(2);
    expect(preisdatenbank([alt, neu], { herkunft: 'auftrag' }).size).toBe(0);
    const ohneDatum = lvMit('Ohne', 'p3', undefined, ['100']);
    expect(preisdatenbank([ohneDatum], { maxAlterJahre: '5' }).size).toBe(0);
    expect(einzig(preisdatenbank([ohneDatum], { index }))).toMatchObject({ median: '100.00', nichtUmgerechnet: 1 });
  });

  it('Auftragspreise tragen den Preisstand des Angebots, ältere Aufträge den der Ausschreibung', () => {
    const a = auftragsLv(alt, 'b0');
    expect(a.preisstand).toBe('2020-03-10');
    const s = einzig(preisdatenbank([a], { index, stichtag: '2026-12-01', herkunft: 'auftrag' }));
    expect(s.werte[0]).toMatchObject({ ep: '300.00', quelle: 'Auftrag Alt – Auftrag Bieter 1' });
    delete a.preisstand;
    expect(einzig(preisdatenbank([alt, a], { index, stichtag: '2026-12-01', herkunft: 'auftrag' })).median).toBe('300.00');
    expect(einzig(preisdatenbank([a], { index, stichtag: '2026-12-01' })).nichtUmgerechnet).toBe(1);
  });
});
