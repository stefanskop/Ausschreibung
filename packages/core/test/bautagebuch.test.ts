import { describe, expect, it } from 'vitest';
import { bautagebuchAuswerten, leeresBautagebuch, tagAnlegen } from '../src/index.js';
import { exportBautagebuchPdf } from '../src/export/bautagebuch.js';

describe('Bautagebuch', () => {
  it('übernimmt Personal vom Vortag und wertet aus', async () => {
    const tb = leeresBautagebuch();
    const t1 = tagAnlegen(tb, '2027-03-01', 'Bauleiter');
    t1.personal.push({ id: 'p1', firma: 'Bau GmbH', anzahl: 5 }, { id: 'p2', firma: 'Elektro KG', anzahl: 2 });
    t1.wetter = 'Regen';
    t1.arbeitszeitVon = '07:00';
    const t2 = tagAnlegen(tb, '2027-03-02');
    expect(t2.personal.map((p) => [p.firma, p.anzahl])).toEqual([['Bau GmbH', 5], ['Elektro KG', 2]]);
    expect(t2.personal[0]!.id).not.toBe('p1');
    expect(t2.arbeitszeitVon).toBe('07:00');
    t2.personal[1]!.anzahl = 0;
    t2.behinderung = true;
    t2.vorkommnisse = 'Kran ausgefallen';
    t2.abgeschlossenAm = '2027-03-02T18:00:00Z';
    expect(() => tagAnlegen(tb, '2027-03-01')).toThrow('bereits');
    const a = bautagebuchAuswerten(tb);
    expect(a).toMatchObject({ tage: 2, personentage: 12, behinderungstage: ['2027-03-02'], schlechtwettertage: ['2027-03-01'], offen: ['2027-03-01'] });
    expect(a.jeFirma).toEqual([{ firma: 'Bau GmbH', personentage: 10, tage: 2 }, { firma: 'Elektro KG', personentage: 2, tage: 1 }]);
    expect(bautagebuchAuswerten(tb, '2027-03-02').tage).toBe(1);
    const pdf = await exportBautagebuchPdf(tb, 'Schule');
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
