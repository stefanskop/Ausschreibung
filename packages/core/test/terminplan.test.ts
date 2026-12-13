import { describe, expect, it } from 'vitest';
import { feiertageAT, neuerVorgang, ostersonntag, terminplanBerechnen, type Terminplan } from '../src/index.js';

describe('Terminplan', () => {
  it('kennt Ostern und die österreichischen Feiertage', () => {
    expect(ostersonntag(2026)).toBe('2026-04-05');
    expect(ostersonntag(2027)).toBe('2027-03-28');
    const f = feiertageAT(2026);
    expect(f).toHaveLength(13);
    expect(f.find((x) => x.name === 'Fronleichnam')!.datum).toBe('2026-06-04');
    expect(f.find((x) => x.name === 'Pfingstmontag')!.datum).toBe('2026-05-25');
  });

  it('rechnet vorwärts und rückwärts über Arbeitstage und Feiertage', () => {
    const a = neuerVorgang({ name: 'Baustelleneinrichtung', dauer: 3 });
    const b = neuerVorgang({ name: 'Aushub', dauer: 2, abhaengigkeiten: [{ vorgaengerId: a.id, art: 'EA' }] });
    const c = neuerVorgang({ name: 'Vermessung', dauer: 1, abhaengigkeiten: [{ vorgaengerId: a.id, art: 'AA', abstand: 1 }] });
    const m = neuerVorgang({ name: 'Rohbau fertig', dauer: 0, abhaengigkeiten: [{ vorgaengerId: b.id, art: 'EA' }] });
    const g = neuerVorgang({ name: 'Rohbau', gruppe: true });
    const tp: Terminplan = { beginn: '2026-12-21', vorgaenge: [g, a, b, c, m] };
    const r = terminplanBerechnen(tp);
    const l = (v: { id: string }) => r.lagen.get(v.id)!;
    expect([l(a).start, l(a).ende]).toEqual(['2026-12-21', '2026-12-23']);
    // 25./26.12. Feiertage, 27.12. Sonntag
    expect([l(b).start, l(b).ende]).toEqual(['2026-12-24', '2026-12-28']);
    expect([l(c).start, l(c).puffer, l(c).kritisch]).toEqual(['2026-12-22', 3, false]);
    expect([l(a).kritisch, l(b).kritisch]).toEqual([true, true]);
    expect([l(m).start, l(m).ende]).toEqual(['2026-12-29', '2026-12-29']);
    expect(r.ende).toBe('2026-12-28');
    expect(r.gruppen.get(g.id)).toMatchObject({ start: '2026-12-21', ende: '2026-12-29' });
    expect(r.zyklus).toEqual([]);
  });

  it('berücksichtigt festen Beginn, EE-Beziehung und erkennt Zyklen', () => {
    const a = neuerVorgang({ name: 'A', dauer: 5, startFest: '2027-01-11' });
    const b = neuerVorgang({ name: 'B', dauer: 2, abhaengigkeiten: [{ vorgaengerId: a.id, art: 'EE' }] });
    const r = terminplanBerechnen({ beginn: '2027-01-04', vorgaenge: [a, b] });
    expect([r.lagen.get(a.id)!.start, r.lagen.get(a.id)!.ende]).toEqual(['2027-01-11', '2027-01-15']);
    expect([r.lagen.get(b.id)!.start, r.lagen.get(b.id)!.ende]).toEqual(['2027-01-14', '2027-01-15']);
    const x = neuerVorgang({ name: 'X', dauer: 1 });
    const y = neuerVorgang({ name: 'Y', dauer: 1, abhaengigkeiten: [{ vorgaengerId: x.id, art: 'EA' }] });
    x.abhaengigkeiten.push({ vorgaengerId: y.id, art: 'EA' });
    expect(terminplanBerechnen({ beginn: '2027-01-04', vorgaenge: [x, y] }).zyklus.sort()).toEqual([x.id, y.id].sort());
  });
});

describe('Vorgänger als Text', () => {
  it('liest und schreibt die Kurzschreibweise', async () => {
    const { vorgaengerParsen, vorgaengerText } = await import('../src/index.js');
    const g = neuerVorgang({ name: 'Gruppe', gruppe: true });
    const a = neuerVorgang({ name: 'A' }), b = neuerVorgang({ name: 'B' }), c = neuerVorgang({ name: 'C' });
    const tp: Terminplan = { beginn: '2027-01-04', vorgaenge: [g, a, b, c] };
    c.abhaengigkeiten = vorgaengerParsen(tp, '1; 2aa+2, 1EE-1', c.id);
    expect(c.abhaengigkeiten).toEqual([{ vorgaengerId: a.id, art: 'EA' }, { vorgaengerId: b.id, art: 'AA', abstand: 2 }, { vorgaengerId: a.id, art: 'EE', abstand: -1 }]);
    expect(vorgaengerText(tp, c)).toBe('1; 2AA+2; 1EE-1');
    expect(() => vorgaengerParsen(tp, '9', c.id)).toThrow('Nr. 9');
    expect(() => vorgaengerParsen(tp, '3', c.id)).toThrow('eigener');
    expect(() => vorgaengerParsen(tp, 'x', c.id)).toThrow();
  });
});
