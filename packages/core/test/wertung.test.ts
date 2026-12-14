import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exportAbcXlsx } from '../src/export/preisspiegel.js';
import { exportOeffnungsprotokollPdf, oeffnungsprotokollInhalt, vergabevermerkInhalt } from '../src/export/vergabevermerk.js';
import { abcAnalyse, allePositionen, angebotAusTabelle, bestbieter, importOnlv, preisspiegel, preisuebernahmeAnwenden, preisuebernahmeVorschau, type Leistungsverzeichnis } from '../src/index.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');

/** 011202B 3,5 Stk und 033301A1 120,125 m; A = 9.960,00, B = 9.473,07 (10 % Nachlass), C ausgeschieden */
function lvMitAngeboten(): Leistungsverzeichnis {
  const lv = importOnlv(fixture);
  const ang = (id: string, eps: Record<string, string>) => angebotAusTabelle(lv, Object.entries(eps).map(([nr, ep]) => ({ nr, ep })), id).angebot;
  const a = ang('a', { '011202B': '100', '033301A1': '80' });
  const b = ang('b', { '011202B': '90', '033301A1': '85' });
  b.nachlassProzent = '10';
  const c = ang('c', { '011202B': '10', '033301A1': '10' });
  c.ausgeschieden = true;
  lv.vergabe = { bieter: [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }, { id: 'c', name: 'Gamma' }], angebote: [a, b, c] };
  return lv;
}

describe('Bestbieterermittlung', () => {
  it('rechnet Preispunkte und gewichtete Kriterien', () => {
    const lv = lvMitAngeboten();
    lv.vergabe!.zuschlagskriterien = [
      { id: 'p', bezeichnung: 'Preis', gewicht: '90', art: 'preis' },
      { id: 'g', bezeichnung: 'Verlängerte Gewährleistung', gewicht: '10', art: 'punkte', maxPunkte: '10' },
    ];
    lv.vergabe!.bewertungen = { a: { g: '10' }, b: { g: '2' } };
    const e = bestbieter(lv);
    expect(e.fehler).toEqual([]);
    const [a, b] = e.bieter;
    // Beta ist billiger (100 % Preis = 90 Punkte) + 2/10 → 92; Alpha 9473,07/9960 = 95,11 % → 85,60 + 10 = 95,60
    expect(b).toMatchObject({ name: 'Beta', gesamt: '92.00', rang: 2 });
    expect(a).toMatchObject({ name: 'Alpha', gesamt: '95.60', rang: 1 });
    expect(a!.kriterien[0]).toMatchObject({ erfuellung: '95.11', gewichtet: '85.60' });
    expect(e.bieter.some((x) => x.name === 'Gamma')).toBe(false);
  });

  it('meldet falsche Gewichte und fehlende Bewertungen', () => {
    const lv = lvMitAngeboten();
    lv.vergabe!.zuschlagskriterien = [
      { id: 'p', bezeichnung: 'Preis', gewicht: '60', art: 'preis', formel: 'abstand' },
      { id: 'q', bezeichnung: 'Qualität', gewicht: '30', art: 'punkte' },
    ];
    expect(bestbieter(lv).fehler[0]).toContain('90 %');
    lv.vergabe!.zuschlagskriterien[1]!.gewicht = '40';
    lv.vergabe!.bewertungen = { a: { q: '50' } };
    const e = bestbieter(lv);
    expect(e.fehler).toEqual(['Noch nicht vollständig bewertet: Beta.']);
    // Abstandsformel: 1 − 486,93 / 9473,07 = 94,86 %
    expect(e.bieter[0]!.kriterien[0]!.erfuellung).toBe('94.86');
    expect(e.bieter.every((x) => x.rang === undefined)).toBe(true);
  });
});

describe('Preisübernahme ins LV', () => {
  it('zeigt die Differenzen vor dem Übernehmen und übernimmt nur die Auswahl', () => {
    const lv = lvMitAngeboten();
    const pos = [...allePositionen(lv)].find((k) => k.nr === '011202B')!.pos;
    pos.einheitspreis = '95';
    const v = preisuebernahmeVorschau(lv, { art: 'billigst' });
    // Gamma ist ausgeschieden und zählt nicht
    expect(v.zeilen.map((z) => [z.schluessel, z.alt, z.neu, z.herkunft])).toEqual([
      ['011202B', '95', '90.00', 'Billigst: Beta'],
      ['033301A1', undefined, '80.00', 'Billigst: Alpha'],
    ]);
    expect(v.zeilen[0]!.differenz).toBe('-17.50');
    expect(v.summeNeu).toBe('9925.00');
    expect(preisuebernahmeAnwenden(lv, v, [pos.id])).toBe(1);
    expect(pos.einheitspreis).toBe('90.00');
    expect([...allePositionen(lv)].find((k) => k.nr + (k.pos.mfv ?? '') === '033301A1')!.pos.einheitspreis).toBeUndefined();
    // nur Positionen ohne Preis
    expect(preisuebernahmeVorschau(lv, { art: 'mittel' }, { nurOhnePreis: true }).zeilen.map((z) => [z.schluessel, z.neu])).toEqual([['033301A1', '82.50']]);
    expect(preisuebernahmeVorschau(lv, { art: 'bieter', bieterId: 'c' }).zeilen[0]!.neu).toBe('10');
  });
});

describe('ABC-Analyse und Prognosemengen', () => {
  it('ordnet Positionen nach Anteil an der Summe', () => {
    const lv = lvMitAngeboten();
    const abc = abcAnalyse(lv, { bieterId: 'a' });
    expect(abc.summe).toBe('9960.00');
    expect(abc.zeilen.map((z) => [z.schluessel, z.anteil, z.klasse])).toEqual([['033301A1', '96.49', 'A'], ['011202B', '3.51', 'C']]);
    expect(abc.klassen.A).toMatchObject({ anzahl: 1, summe: '9610.00' });
    expect(abc.quelle).toBe('Angebot Alpha');
  });

  it('wertet den Preisspiegel mit Prognosemengen', () => {
    const lv = lvMitAngeboten();
    [...allePositionen(lv)].find((k) => k.nr + (k.pos.mfv ?? '') === '033301A1')!.pos.prognoseMenge = '10';
    const ps = preisspiegel(lv, { mengenbasis: 'prognose' });
    // A: 350 + 800 = 1150; B: 315 + 850 = 1165 − 10 % = 1048,50 → B; mit LV-Mengen ist B ebenfalls billiger
    expect(ps.bieter.map((b) => b.netto)).toEqual(['1150.00', '1048.50', '135.00']);
    expect(ps.mengenbasis).toBe('prognose');
    expect(ps.zeilen.find((z) => z.schluessel === '033301A1')!.menge).toBe('10');
    expect(preisspiegel(lv).bieter[0]!.netto).toBe('9960.00');
  });
});

describe('Ausgaben', () => {
  it('Öffnungsniederschrift, Bestbieter im Vergabevermerk, ABC als Excel', async () => {
    const lv = lvMitAngeboten();
    lv.vergabe!.angebote[0]!.summeBieter = '9960.00';
    const o = oeffnungsprotokollInhalt(lv);
    expect(o.abschnitte[1]!.tabelle!.zeilen.map((z) => [z[1], z[3], z[4]])).toEqual([['Alpha', '9.960,00 €', ''], ['Beta', '', '10,00 %'], ['Gamma', '', '']]);
    expect((await exportOeffnungsprotokollPdf(lv)).subarray(0, 4).toString()).toBe('%PDF');
    lv.vergabe!.zuschlagskriterien = [{ id: 'p', bezeichnung: 'Preis', gewicht: '100', art: 'preis' }];
    const bb = vergabevermerkInhalt(lv).abschnitte.find((a) => a.titel === 'Bestbieterermittlung')!;
    expect(bb.tabelle!.zeilen[0]!.slice(0, 2)).toEqual(['1.', 'Beta']);
    expect((await exportAbcXlsx(lv)).length).toBeGreaterThan(1000);
  });
});

describe('LG-Nachlässe und Anmerkungen', () => {
  it('liest und schreibt LG-Nachlässe als Text', async () => {
    const { lgNachlaesseLesen, lgNachlaesseText } = await import('../src/index.js');
    const n = lgNachlaesseLesen('1: 3; 03 = -1,5 %; x: 2; 04: 0');
    expect(n).toEqual({ '01': { prozent: '3' }, '03': { prozent: '-1.5' } });
    expect(lgNachlaesseText(n)).toBe('01: 3; 03: -1,5');
    expect(lgNachlaesseLesen('  ')).toBeUndefined();
  });

  it('sammelt Anmerkungen je Angebot und Preis und gibt sie als PDF aus', async () => {
    const { vergabeAnmerkungen } = await import('../src/index.js');
    const { exportAusschreibungslistePdf } = await import('../src/export/listen.js');
    const lv = lvMitAngeboten();
    lv.vergabe!.angebote[0]!.anmerkung = 'Aufklärung angefordert';
    lv.vergabe!.angebote[0]!.preise['033301A1']!.anmerkung = 'EP sehr niedrig';
    expect(vergabeAnmerkungen(lv)).toEqual([
      { bieter: 'Alpha', anmerkung: 'Aufklärung angefordert' },
      { bieter: 'Alpha', schluessel: '033301A1', stichwort: expect.any(String), ep: '80', anmerkung: 'EP sehr niedrig' },
    ]);
    expect((await exportAusschreibungslistePdf(lv, 'anmerkungen')).subarray(0, 5).toString()).toBe('%PDF-');
  });
});
