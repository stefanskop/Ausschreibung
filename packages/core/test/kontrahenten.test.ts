import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allePositionen, importOnlv, positionsSchluessel, tarifrechnungAnlegen, tarifrechnungRechnen, tarifStatistik } from '../src/index.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');

function tarif() {
  const lv = importOnlv(fixture);
  for (const k of allePositionen(lv)) {
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    if (key === '011202B') Object.assign(k.pos, { einheitspreis: '100', preisanteilLohn: '60', preisanteilSonstiges: '40' });
    if (key === '033301A1') Object.assign(k.pos, { einheitspreis: '10', preisanteilLohn: undefined, preisanteilSonstiges: undefined });
  }
  lv.kontrahenten = { erhoehungLohnProzent: '2.83', erhoehungSonstigesProzent: '2.5', zuschlaege: [{ id: 'z', bezeichnung: 'Zuschlag', prozent: '5', lgs: ['01'] }], rechnungen: [] };
  return lv;
}

describe('Kontrahententarif', () => {
  it('rechnet Erhöhungen getrennt nach Lohn und Sonstigem, Zuschläge auf gewählte LG und USt', () => {
    const lv = tarif();
    const r = tarifrechnungAnlegen(lv);
    r.mengen = { '011202B': '2', '033301A1': '10', '999999X': '1' };
    const e = tarifrechnungRechnen(lv, r);
    expect(e.lgs).toEqual([
      expect.objectContaining({ lg: '01', lohn: '120.00', sonstiges: '80.00', erhoehungLohn: '3.40', erhoehungSonstiges: '2.00', summe: '205.40' }),
      expect.objectContaining({ lg: '03', lohn: '0.00', sonstiges: '100.00', erhoehungSonstiges: '2.50', summe: '102.50' }),
    ]);
    expect(e).toMatchObject({ leistung: '307.90', netto: '318.17', ust: '63.63', brutto: '381.80', unbekannt: ['999999X'] });
    expect(e.zuschlaege[0]).toMatchObject({ basis: '205.40', betrag: '10.27' });
  });

  it('Statistik summiert die Mengen aller Rechnungen im Zeitraum', () => {
    const lv = tarif();
    const a = tarifrechnungAnlegen(lv); a.datum = '2026-03-01'; a.mengen = { '011202B': '2' };
    const b = tarifrechnungAnlegen(lv); b.datum = '2026-05-01'; b.mengen = { '011202B': '1.5', '033301A1': '4' };
    expect(b.nr).toBe('2');
    const s = tarifStatistik(lv);
    expect(s.zeilen.find((z) => z.key === '011202B')).toMatchObject({ menge: '3.500', betrag: '350.00', rechnungen: 2 });
    expect(s.summe).toBe('390.00');
    expect(tarifStatistik(lv, { von: '2026-04-01' }).summe).toBe('190.00');
  });
});

describe('Kontrahententarif Ausgaben', () => {
  it('erzeugt Rechnungs-PDF und Statistik-Excel', async () => {
    const { exportTarifrechnungPdf, exportTarifStatistikXlsx } = await import('../src/export/kontrahenten.js');
    const lv = tarif();
    const r = tarifrechnungAnlegen(lv); r.mengen = { '011202B': '2' }; r.text = 'Reparatur Gehsteig';
    expect((await exportTarifrechnungPdf(lv, r.id)).subarray(0, 5).toString()).toBe('%PDF-');
    expect((await exportTarifStatistikXlsx(lv)).subarray(0, 2).toString()).toBe('PK');
    await expect(exportTarifrechnungPdf(lv, 'x')).rejects.toThrow('nicht gefunden');
  });
});
