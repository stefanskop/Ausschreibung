import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allePositionen, formelWert, kalkulationsVariablen, variablenWerte, importOnlv, kalkulationFormelnRechnen, kBlaetterAusLv, kBlaetterImportieren, leereKalkulation, mittellohn, neueKomponente, positionsPreis, positionsSchluessel } from '../src/index.js';
import { exportKalkulationXlsx, kBlaetterAusXlsx } from '../src/export/kalkulation.js';

const lv = () => importOnlv(readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8'));
const posMitEh = (l: ReturnType<typeof lv>) => [...allePositionen(l)].filter((x) => x.pos.einheit !== undefined);

describe('Variablen in der Kalkulation', () => {
  it('rechnet Ansätze mit Kalkulations-, Positions- und vordefinierten Variablen', () => {
    expect(formelWert('Dicke*1,05', [{ id: 'a', name: 'Dicke', formel: '0,2' }])).toEqual({ wert: '0.210000' });
    const k = leereKalkulation();
    k.grundlagen.variablen = [{ id: 'v1', name: 'Dicke', formel: '0,2' }, { id: 'v2', name: 'Verschnitt', formel: '1,05' }];
    k.positionen.p = {
      aufwandswertFormel: 'Dicke*2', komponenten: [{ ...neueKomponente('material'), mengeFormel: 'Dicke*Verschnitt', preisFormel: 'Beton', preis: '0' }],
      variablen: [{ id: 'v3', name: 'Beton', formel: '120' }, { id: 'v4', name: 'Dicke', formel: '0,25' }],
    };
    k.positionen.q = { aufwandswertFormel: '10/MLP', komponenten: [] };
    expect(kalkulationFormelnRechnen(k)).toEqual([]);
    const w = variablenWerte({ variablen: kalkulationsVariablen(k, k.positionen.p) });
    expect(w.v4).toEqual({ wert: '0.250' });
    expect(w.v1).toBeUndefined();
    // Positionsvariable überschreibt die Kalkulationsvariable
    expect(k.positionen.p!.aufwandswert).toBe('0.5');
    expect(k.positionen.p!.komponenten[0]!.menge).toBe('0.2625');
    expect(k.positionen.p!.komponenten[0]!.preis).toBe('120');
    expect(positionsPreis(k.grundlagen, k.positionen.p!).kostenSonstiges).toBe('31.5000');
    expect(Number(k.positionen.q!.aufwandswert)).toBeCloseTo(10 / Number(mittellohn(k.grundlagen).mittellohnpreis), 5);
    // Fehler: Wert bleibt, Meldung
    k.positionen.p!.aufwandswertFormel = 'Unbekannt*2';
    const f = kalkulationFormelnRechnen(k);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ posId: 'p', feld: 'Std/EH' });
    expect(k.positionen.p!.aufwandswert).toBe('0.5');
  });
});

describe('K-Blätter importieren', () => {
  const quelle = () => {
    const l = lv();
    l.kalkulation = leereKalkulation();
    l.kalkulation.grundlagen.zuschlagLohn.gewinn = '7';
    l.kalkulation.grundlagen.arbeitskraefte = [{ id: 'a', bezeichnung: 'Polier', anzahl: '1', stundenlohn: '30' }];
    l.kalkulation.grundlagen.variablen = [{ id: 'v', name: 'Faktor', formel: '2' }];
    const [a, b] = posMitEh(l);
    l.kalkulation.positionen[a!.pos.id] = { aufwandswert: '0.4', aufwandswertFormel: 'Faktor*0,2', komponenten: [neueKomponente('material', { bezeichnung: 'Beton', preis: '100', menge: '1' })] };
    l.kalkulation.positionen[b!.pos.id] = { aufwandswert: '1', komponenten: [] };
    return l;
  };
  it('aus anderem LV: K3, K6, Variablen und K7 nach Positionsnummer', () => {
    const q = quelle();
    const z = lv();
    const [a, b] = posMitEh(z);
    z.kalkulation = leereKalkulation();
    z.kalkulation.positionen[b!.pos.id] = { aufwandswert: '9', komponenten: [] };
    const kb = kBlaetterAusLv(q);
    expect(Object.keys(kb.positionen)).toHaveLength(2);
    const r = kBlaetterImportieren(z, kb, { k3: true, k6: true, variablen: true, k7: 'leere' });
    expect(r).toMatchObject({ k3: true, k6: true, variablen: 1, k7: 1, vorhanden: [positionsSchluessel(b!.nr, b!.pos.mfv)] });
    expect(z.kalkulation.grundlagen.arbeitskraefte[0]).toMatchObject({ bezeichnung: 'Polier', stundenlohn: '30' });
    expect(z.kalkulation.grundlagen.zuschlagLohn.gewinn).toBe('7');
    const pa = z.kalkulation.positionen[a!.pos.id]!;
    expect(pa.aufwandswert).toBe('0.4');
    expect(pa.komponenten[0]!.id).not.toBe(q.kalkulation!.positionen[posMitEh(q)[0]!.pos.id]!.komponenten[0]!.id);
    expect(z.kalkulation.positionen[b!.pos.id]!.aufwandswert).toBe('9');
    // alle überschreiben, andere Einheit wird nicht übernommen
    kb.positionen[positionsSchluessel(b!.nr, b!.pos.mfv)]!.einheit = 'kg';
    const r2 = kBlaetterImportieren(z, kb, { k7: 'alle' });
    expect(r2.andereEinheit).toHaveLength(1);
    expect(r2.k7).toBe(1);
  });
  it('Excel-Rundlauf über die K-Blätter-Ausgabe und Lesen fremder Mappen', async () => {
    const q = quelle();
    const kb = await kBlaetterAusXlsx(await exportKalkulationXlsx(q), 'k.xlsx');
    expect(kb.quelle).toMatch(/^k\.xlsx/);
    expect(kb.grundlagen?.variablen?.[0]?.name).toBe('Faktor');
    expect(Object.values(kb.positionen)[0]?.aufwandswertFormel).toBe('Faktor*0,2');
    // ohne Datenblatt: K3/K6/K7-Tabellen auswerten
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await exportKalkulationXlsx(q) as unknown as ArrayBuffer);
    wb.removeWorksheet(wb.getWorksheet('K-Blätter-Daten')!.id);
    const fremd = await kBlaetterAusXlsx(Buffer.from(await wb.xlsx.writeBuffer()), 'fremd.xlsx');
    expect(fremd.grundlagen?.arbeitskraefte).toMatchObject([{ bezeichnung: 'Polier', anzahl: '1', stundenlohn: '30' }]);
    expect(fremd.grundlagen?.zuschlagLohn.gewinn).toBe('7');
    expect(fremd.grundlagen?.aufzahlungenProzent).toBe('10');
    expect(Object.values(fremd.positionen).map((p) => p.aufwandswert).sort()).toEqual(['0.4', '1']);
  });
});
