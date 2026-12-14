import { describe, expect, it } from 'vitest';
import { kostenAnteile, kostenEintraegeAusZeilen, kostenplanSummen, kostenschaetzungVerteilen, kostenstandFestschreiben, leererKostenplan, neuerKostenEintrag } from '../src/index.js';

describe('Kostenmanagement', () => {
  it('verteilt einen Gesamtbetrag nach Anteilen, Summe stimmt', () => {
    const e = kostenschaetzungVerteilen('1000000', { '2': '45', '3': '20', '4': '25', '7': '10.3333' }, { bgf: '400' });
    const summe = e.reduce((s, x) => s + Number(x.betrag), 0);
    expect(summe).toBe(1000000);
    expect(e.map((x) => x.kg)).toEqual(['2', '3', '4', '7']);
    expect(e.map((x) => x.betrag)).toEqual(['448504.00', '199336.00', '249170.00', '102990.00']); // auf Euro gerundet
    expect(e[0]).toMatchObject({ menge: '400', einheit: 'm² BGF' });
  });

  it('leitet Anteile aus einem Plan ab und schreibt Stände fest', () => {
    const plan = leererKostenplan();
    plan.eintraege.push({ ...neuerKostenEintrag('2', 'Rohbau'), betrag: '600' }, { ...neuerKostenEintrag('4C', 'Ausbau'), menge: '10', kennwert: '40' });
    expect(kostenplanSummen(plan)).toEqual({ '2': '600.00', '4': '400.00' });
    expect(kostenAnteile(kostenplanSummen(plan))).toEqual({ '2': '60.0000', '4': '40.0000' });
    const st = kostenstandFestschreiben(plan, '2026-12-14', 'Entwurf');
    expect(plan.staende).toHaveLength(1);
    expect(st).toMatchObject({ stufe: 'Kostenschätzung', datum: '2026-12-14', summen: { '2': '600.00' } });
  });

  it('liest Kostenplan-Zeilen aus einer Tabelle', () => {
    const { eintraege, uebersprungen } = kostenEintraegeAusZeilen([
      ['Kostenplan Musterprojekt'],
      ['KG', 'Bezeichnung', 'Menge', 'EH', 'Kennwert', 'Betrag'],
      ['2', 'Rohbau', 1200, 'm² BGF', 450, 540000],
      ['4C', 'Bodenbeläge', '', '', '', '35.000,50'],
      ['x', 'falsch'],
      ['', 'Summe', '', '', '', 575000.5],
    ]);
    expect(uebersprungen).toBe(1);
    expect(eintraege).toHaveLength(2);
    expect(eintraege[0]).toMatchObject({ kg: '2', menge: '1200', einheit: 'm² BGF', kennwert: '450' });
    expect(eintraege[0]!.betrag).toBeUndefined();
    expect(eintraege[1]).toMatchObject({ kg: '4C', betrag: '35000.50' });
  });
});
