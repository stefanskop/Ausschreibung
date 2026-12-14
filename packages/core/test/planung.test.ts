import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allePositionen, importOnlv, monatsanteile, planungRechnen, positionsSchluessel, rechnungAnlegen, zaehltZurSumme, type PlanungsDiagramm } from '../src/index.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');
const d = (verlauf: PlanungsDiagramm['verlauf']): PlanungsDiagramm => ({ id: 'd1', name: 'Q1', beginn: '2027-01-01', ende: '2027-03-31', verlauf });

describe('Leistungsplanung', () => {
  it('verteilt nach Tagen und Verlauf', () => {
    const lin = monatsanteile(d('linear'));
    expect([...lin.keys()]).toEqual(['2027-01', '2027-02', '2027-03']);
    expect(lin.get('2027-02')).toBeCloseTo(28 / 90, 10);
    const glocke = monatsanteile(d('glocke'));
    expect(glocke.get('2027-02')!).toBeGreaterThan(glocke.get('2027-01')!);
    expect([...glocke.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
    expect(monatsanteile(d('anlauf')).get('2027-03')!).toBeGreaterThan(monatsanteile(d('auslauf')).get('2027-03')!);
    // ab Stichtag: Rest renormiert
    const ab = monatsanteile(d('linear'), '2027-01-31');
    expect([...ab.keys()]).toEqual(['2027-02', '2027-03']);
    expect(ab.get('2027-02')).toBeCloseTo(28 / 59, 10);
  });

  it('rechnet Erst- und Folgeplanung mit abgerechneten Mengen', () => {
    const lv = importOnlv(fixture);
    lv.art = 'angebots-lv';
    const ps = [...allePositionen(lv)].filter((k) => k.pos.einheit !== undefined);
    for (const k of ps) { k.pos.einheitspreis = '10.00'; k.pos.menge = '100.00'; delete k.pos.prognoseMenge; }
    lv.planung = { diagramme: [d('linear')], standardId: 'd1', zuordnung: {}, mengenbasis: 'prognose' };
    const erst = planungRechnen(lv);
    const zaehlend = Number(erst.summePlan) / 1000;
    expect(zaehlend).toBeGreaterThan(0);
    expect(erst.monate.map((m) => m.monat)).toEqual(['2027-01', '2027-02', '2027-03']);
    expect(Number(erst.monate[0]!.plan)).toBeCloseTo((1000 * zaehlend * 31) / 90, 1);

    const b = ps.find((k) => zaehltZurSumme(k.pos))!;
    const r = rechnungAnlegen(lv);
    r.leistungBis = '2027-01-31';
    r.status = 'geprueft';
    r.mengen[positionsSchluessel(b.nr, b.pos.mfv)] = { geprueft: '40.00' };
    const folge = planungRechnen(lv, { stichtag: '2027-01-31' });
    expect(folge.summeIst).toBe('400.00');
    expect(folge.monate[0]).toMatchObject({ monat: '2027-01', ist: '400.00', prognose: '400.00' });
    // Gesamtsumme bleibt, die Restleistung verteilt sich auf Februar und März
    expect(Number(folge.summePrognose)).toBeCloseTo(Number(erst.summePlan), 1);
  });
});
