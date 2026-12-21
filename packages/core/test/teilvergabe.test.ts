import { describe, expect, it } from 'vitest';
import {
  abrechnungsstand, addLeistungsgruppe, addPosition, addUnterleistungsgruppe, angebotsWertung, auftragsLv, createLv, kostenverfolgung, leererKostenplan, lvKennzahlen,
  neueVergabeeinheit, offeneKostenberechnung, teilLv, teilvergabe, vergabeeinheitenStand, vergabeeinheitLv, type Angebot, type Leistungsverzeichnis,
} from '../src/index.js';
import { vergabevermerkInhalt } from '../src/export/vergabevermerk.js';

/** Drei Leistungsgruppen mit je einer Position, dazu eine reine Text-LG */
function lv3(): Leistungsverzeichnis {
  const lv = createLv({ lvBezeichnung: 'Gesamt' });
  for (const [titel, nr, menge, ep] of [['Allgemeines', '00', undefined, undefined], ['Baumeister', '01', '100', '50'], ['Zimmerer', '02', '10', '200'], ['Spengler', '03', '5', '100']] as const) {
    const lg = addLeistungsgruppe(lv, titel, nr);
    const u = addUnterleistungsgruppe(lg, titel);
    addPosition(u, menge ? { stichwort: titel, einheit: 'm2', menge, einheitspreis: ep } : { stichwort: titel, einheit: undefined, menge: undefined });
  }
  return lv;
}
const key = (lv: Leistungsverzeichnis, lg: string) => { const l = lv.leistungsgruppen.find((x) => x.nr === lg)!; const u = l.ulgs[0]!, g = u.grundtexte[0]!, p = g.positionen[0]!; return `${lg}${u.nr}${g.nr}${p.ftnr ?? ''}${p.mfv ?? ''}`; };
function mitAngeboten() {
  const lv = lv3();
  const preise = (a: string, b: string, c?: string): Angebot['preise'] => ({ [key(lv, '01')]: { ep: a, preisanteilLohn: '30', preisanteilSonstiges: String(Number(a) - 30) }, [key(lv, '02')]: { ep: b }, ...(c ? { [key(lv, '03')]: { ep: c } } : {}) });
  lv.vergabe = {
    bieter: [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }],
    angebote: [
      { id: 'x', bieterId: 'a', preise: preise('48', '230', '110'), nachlassProzent: '2' },
      { id: 'y', bieterId: 'b', preise: preise('52', '190', '120'), lgNachlaesse: { '01': { pa1: '10' }, '02': { prozent: '5' } } },
    ],
  };
  return lv;
}

describe('Teilvergabe', () => {
  it('schlägt je LG das günstigste Angebot nach Nachlass vor und vergleicht mit dem Gesamtangebot', () => {
    const lv = mitAngeboten();
    const t = teilvergabe(lv);
    // LG 01: Alpha 4800 − 2 % = 4704, Beta 5200 − 10 % von 3000 Lohn = 4900
    expect(t.lgs.map((l) => [l.lg, l.bieterId, l.angebote.map((a) => a.netto)])).toEqual([
      ['01', 'a', ['4704.00', '4900.00']], ['02', 'b', ['1805.00', '2254.00']], ['03', 'a', ['539.00', '600.00']],
    ]);
    expect(t.auftraege.map((a) => [a.name, a.lgs, a.netto, a.nachlassAufGesamtLv])).toEqual([['Alpha', ['01', '03'], '5243.00', true], ['Beta', ['02'], '1805.00', false]]);
    expect(t).toMatchObject({ netto: '7048.00', offen: [], gesamt: { name: 'Beta', netto: '7305.00' }, differenz: '-257.00' });
    const t2 = teilvergabe(lv, { '01': 'b', '03': '' });
    expect(t2.offen).toEqual(['03']);
    expect(t2.auftraege).toHaveLength(1);
  });

  it('wertet „nicht angeboten“ und Teilangebote nicht als Angebot für die LG', () => {
    const lv = mitAngeboten();
    lv.vergabe!.angebote[0]!.preise[key(lv, '03')] = { nichtAngeboten: true };
    lv.vergabe!.angebote[1]!.teilangebotLgs = ['01', '02'];
    expect(teilvergabe(lv).lgs[2]).toMatchObject({ lg: '03', angebote: [] });
    expect(teilvergabe(lv).offen).toEqual(['03']);
  });

  it('erstellt Auftrags-LVs nur mit den gewählten LG, Text-LG bleibt erhalten', () => {
    const lv = mitAngeboten();
    const a = auftragsLv(lv, 'a', { lgs: ['03', '01'] });
    expect(a.leistungsgruppen.map((l) => l.nr)).toEqual(['00', '01', '03']);
    expect(a.auftragLgs).toEqual(['01', '03']);
    expect(a.kenndaten.lvBezeichnung).toBe('Gesamt – Auftrag Alpha LG 01, 03');
    expect(abrechnungsstand(a).auftragssumme).toBe('5243.00');
    expect(auftragsLv(lv, 'a').auftragLgs).toBeUndefined();
    expect(() => auftragsLv(lv, 'a', { lgs: [] })).toThrow('mindestens eine');
    expect(() => auftragsLv(lv, 'a', { lgs: ['09'] })).toThrow('09');
    lv.vergabe!.angebote[1]!.teilangebotLgs = ['02'];
    expect(() => auftragsLv(lv, 'b', { lgs: ['01'] })).toThrow('nicht angeboten');
    expect(auftragsLv(lv, 'b').auftragLgs).toEqual(['02']);
  });

  it('übernimmt Nachlässe je LG und nach Preisanteilen in Auftragssumme und Abrechnung', () => {
    const lv = mitAngeboten();
    const b = auftragsLv(lv, 'b');
    expect(b.abrechnung!.zuschlaege!.map((z) => [z.lgs, z.art, z.prozent])).toEqual([[['01'], 'nachlass', '5.769231'], [['02'], 'nachlass', '5']]);
    const soll = angebotsWertung(lv, lv.vergabe!.angebote[1]!).netto;
    expect(abrechnungsstand(b).auftragssumme).toBe(soll);
    b.abrechnung!.rechnungen.push({ id: 'r', nr: 1, art: 'teil', status: 'geprueft', mengen: { [key(lv, '01')]: { geprueft: '100' }, [key(lv, '02')]: { geprueft: '10' }, [key(lv, '03')]: { geprueft: '5' } } });
    expect(abrechnungsstand(b).rechnungen[0]!.gesamtleistung).toBe(soll);
    lv.vergabe!.angebote[0]!.nachlassProzent = undefined;
    lv.vergabe!.angebote[0]!.nachlassPa = { pa1: '3', pa2: '1' };
    expect(abrechnungsstand(auftragsLv(lv, 'a')).auftragssumme).toBe(angebotsWertung(lv, lv.vergabe!.angebote[0]!).netto);
  });

  it('Kostenverfolgung zieht nur vergebene LG von der Kostenberechnung ab', () => {
    const lv = mitAngeboten();
    lv.kostengruppe = '2';
    const a = auftragsLv(lv, 'a', { lgs: ['01'] });
    const k = [lv, a].map(lvKennzahlen);
    expect(offeneKostenberechnung(k[0]!, k)).toBe('2500.00');
    expect(kostenverfolgung(leererKostenplan(), k).zeilen[2]).toMatchObject({ berechnet: '2500.00', auftrag: '4704.00', prognose: '7204.00' });
    const voll = [lv, auftragsLv(lv, 'a')].map(lvKennzahlen);
    expect(offeneKostenberechnung(voll[0]!, voll)).toBe('0.00');
  });

  it('steht mit gespeicherter Auswahl im Vergabevermerk', () => {
    const lv = mitAngeboten();
    expect(vergabevermerkInhalt(lv).abschnitte.some((a) => a.titel.startsWith('Teilvergabe'))).toBe(false);
    lv.vergabe!.teilvergabe = {};
    const inh = vergabevermerkInhalt(lv);
    expect(inh.abschnitte.find((a) => a.titel.startsWith('Teilvergabe'))!.tabelle!.zeilen).toHaveLength(3);
    expect(inh.abschnitte.at(-1)!.felder![0]![1]).toContain('Alpha, Beta');
  });
});

describe('Vergabeeinheiten', () => {
  it('legt Paket-LVs an und stellt Budget, Vergabe und Rest gegenüber', () => {
    const lv = lv3();
    lv.kostengruppe = '2';
    lv.vergabeeinheiten = [{ ...neueVergabeeinheit(lv, 'Rohbau', ['01', '02']), budget: '8000' }];
    lv.vergabeeinheiten.push({ ...neueVergabeeinheit(lv, 'Dach', ['03']), kostengruppe: '4', budget: '400' });
    expect(lv.vergabeeinheiten.map((v) => v.nr)).toEqual(['VE 01', 'VE 02']);
    const [ve1, ve2] = lv.vergabeeinheiten as [typeof lv.vergabeeinheiten[0], typeof lv.vergabeeinheiten[0]];
    const p1 = vergabeeinheitLv(lv, ve1.id), p2 = vergabeeinheitLv(lv, ve2.id);
    expect(p1.leistungsgruppen.map((l) => l.nr)).toEqual(['00', '01', '02']);
    expect(p1.vergabeeinheit).toEqual({ gesamtLvId: lv.id, einheitId: ve1.id, lgs: ['01', '02'] });
    expect(p1.vergabeeinheiten).toBeUndefined();
    expect([p1.kostengruppe, p2.kostengruppe]).toEqual(['2', '4']);

    p1.vergabe = { bieter: [{ id: 'a', name: 'Alpha' }], angebote: [{ id: 'x', bieterId: 'a', preise: { [key(lv, '01')]: { ep: '55' }, [key(lv, '02')]: { ep: '210' } } }] };
    const teil = auftragsLv(p1, 'a', { lgs: ['01'] });
    expect(teil.vergabeeinheit).toBeUndefined();
    const s = vergabeeinheitenStand(lv, [lv, p1, p2, teil]);
    expect(s.zeilen[0]).toMatchObject({ status: 'teilvergeben', berechnet: '7000.00', vergeben: '5500.00', offen: '2000.00', rest: '500.00', lvId: p1.id });
    expect(s.zeilen[1]).toMatchObject({ status: 'ausgeschrieben', vergeben: '0.00', offen: '500.00', rest: '-100.00' });
    expect(s.summe).toMatchObject({ budget: '8400.00', rest: '400.00' });
    expect(vergabeeinheitenStand(lv, [lv, p1]).zeilen[0]).toMatchObject({ status: 'angebote', bestesAngebot: { name: 'Alpha', netto: '7600.00' } });

    // Kostenverfolgung zählt jedes Paket genau einmal
    const k = [lv, p1, p2, teil].map(lvKennzahlen);
    const v = kostenverfolgung(leererKostenplan(), k);
    expect(v.zeilen[2]).toMatchObject({ berechnet: '2000.00', auftrag: '5500.00' });
    expect(v.zeilen[4]).toMatchObject({ berechnet: '500.00' });
    expect(teilLv(p1).vergabeeinheit).toBeUndefined();
  });

  it('zeigt offene und doppelte LG sowie Aufträge direkt aus dem Gesamt-LV', () => {
    const lv = mitAngeboten();
    lv.vergabeeinheiten = [neueVergabeeinheit(lv, 'A', ['01'])];
    lv.vergabeeinheiten.push(neueVergabeeinheit(lv, 'B', ['01', '02']));
    const s = vergabeeinheitenStand(lv, []);
    expect(s.doppelt).toEqual(['01']);
    expect(s.ohneEinheit).toEqual([{ lg: '03', ueberschrift: 'Spengler', summe: '500.00' }]);
    lv.vergabeeinheiten = [neueVergabeeinheit(lv, 'A', ['01'])];
    const t = vergabeeinheitenStand(lv, [auftragsLv(lv, 'a', { lgs: ['01'] }), auftragsLv(lv, 'b', { lgs: ['02', '03'] })]);
    expect(t.zeilen[0]).toMatchObject({ status: 'vergeben', vergeben: '4704.00' });
    expect(t.uebergreifend).toHaveLength(1);
  });
});
