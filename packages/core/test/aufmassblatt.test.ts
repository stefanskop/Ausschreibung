import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  allePositionen, blattAuswerten, FORMELKATALOG, importOnlv, katalogAnsatz, korrekturprotokoll, leereAbrechnung, mengenAusBlaettern,
  mengenvergleich, neueBlattZeile, neuesAufmassblatt, positionsSchluessel, rechnungAnlegen, summenblatt, ungepruefteZeilen, type Leistungsverzeichnis,
} from '../src/index.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');
const P1 = '011202B';
const P2 = '033301A1';

function lvMitBlaettern(): Leistungsverzeichnis {
  const lv = importOnlv(fixture);
  for (const k of allePositionen(lv)) {
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    if (key === P1) k.pos.einheitspreis = '100';
    if (key === P2) k.pos.einheitspreis = '10';
  }
  lv.abrechnung = leereAbrechnung();
  const b1 = neuesAufmassblatt(lv, { bauteil: 'EG', rechnungNr: 1 });
  b1.zeilen.push(neueBlattZeile(P1, '2'), { ...neueBlattZeile(P2, '50'), variable: 'L' }, { ...neueBlattZeile(P2, 'L*2'), korrektur: 'L*1,5', geprueft: true });
  const b2 = neuesAufmassblatt(lv, { bauteil: 'OG', rechnungNr: 2 });
  b2.zeilen.push(neueBlattZeile(P1, '1'), { ...neueBlattZeile(P1, '5'), gestrichen: true, vermerk: 'doppelt' });
  const b3 = neuesAufmassblatt(lv, { bauteil: 'OG', abgrenzung: true });
  b3.zeilen.push(neueBlattZeile(P2, '30'));
  return lv;
}

describe('Aufmaßblätter', () => {
  it('nummeriert fortlaufend und rechnet original und geprüft', () => {
    const lv = lvMitBlaettern();
    const [b1, b2] = lv.abrechnung!.aufmassblaetter!;
    expect([b1!.nr, b2!.nr]).toEqual(['0001', '0002']);
    const a = blattAuswerten(lv, b1!);
    expect(a.fehlerhaft).toBe(false);
    expect(a.positionen[P2]).toMatchObject({ original: '150.000', geprueft: '125.000', zeilen: 2, ungeprueft: 1 });
    const a2 = blattAuswerten(lv, b2!);
    expect(a2.positionen[P1]).toMatchObject({ original: '6.000', geprueft: '1.000' });
  });

  it('bildet das Summenblatt je Abrechnungszeitraum', () => {
    const lv = lvMitBlaettern();
    const s1 = summenblatt(lv, { bisRechnung: 1 });
    expect(s1.zeilen.map((z) => [z.key, z.geprueft])).toEqual([[P1, '2.000'], [P2, '125.000']]);
    const s2 = summenblatt(lv, { bisRechnung: 2 });
    expect(s2.zeilen.find((z) => z.key === P1)).toMatchObject({ original: '8.000', geprueft: '3.000' });
    expect(s2.zeilen.find((z) => z.key === P1)!.blaetter).toHaveLength(2);
    // Abgrenzung nur auf Wunsch
    expect(summenblatt(lv, { mitAbgrenzung: true }).zeilen.find((z) => z.key === P2)!.geprueft).toBe('155.000');
  });

  it('weist im Summenblatt-Excel Vorperioden und Zuwachs aus', async () => {
    const lv = lvMitBlaettern();
    const { exportSummenblattXlsx } = await import('../src/export/aufmassblatt.js');
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await exportSummenblattXlsx(lv, { bisRechnung: 2 })) as unknown as ArrayBuffer);
    const ws = wb.getWorksheet('Summenblatt')!;
    expect(ws.getRow(3).getCell(11).value).toBe('Vorperioden geprüft');
    const zeile = [...Array(ws.rowCount).keys()].map((i) => ws.getRow(i + 1)).find((r) => r.getCell(1).value === P1)!;
    expect(zeile.getCell(11).value).toBe(2);
    expect((zeile.getCell(12).value as { result: number }).result).toBe(1);
  });

  it('übernimmt Mengen in eine Rechnung', () => {
    const lv = lvMitBlaettern();
    const r = rechnungAnlegen(lv);
    expect(r.nr).toBe(1);
    expect(mengenAusBlaettern(lv, r)).toBe(2);
    expect(r.ausBlaettern).toBe(true);
    expect(r.mengen[P2]).toMatchObject({ eingereicht: '150.000', geprueft: '125.000' });
  });

  it('Massen rechnen mit Auswahl und Aufsummierung (Rechenprobe 0001 + 0003 = 17 m²)', () => {
    const lv = importOnlv(fixture);
    lv.abrechnung = leereAbrechnung();
    for (const [bt, m] of [['0001', '10'], ['0002', '4'], ['0003', '7']] as const) neuesAufmassblatt(lv, { bauteil: bt }).zeilen.push(neueBlattZeile(P1, m));
    const r = rechnungAnlegen(lv);
    const bauteile = (von: string, bis: string) => ({ bereiche: { bauteil: { von, bis } } });
    mengenAusBlaettern(lv, r, { auswahl: bauteile('0001', '0003') });
    expect(r.mengen[P1]).toMatchObject({ eingereicht: '21.000', geprueft: '21.000' });
    mengenAusBlaettern(lv, r, { auswahl: bauteile('0001', '0001') });
    expect(r.mengen[P1]!.geprueft).toBe('10.000');
    mengenAusBlaettern(lv, r, { auswahl: bauteile('0003', '0003'), aufsummieren: true });
    expect(r.mengen[P1]).toMatchObject({ eingereicht: '17.000', geprueft: '17.000' });
  });

  it('erstellt Mengenvergleich, Korrekturprotokoll und offene Zeilen', () => {
    const lv = lvMitBlaettern();
    const v = mengenvergleich(lv, { schwelleProzent: '20' });
    const z2 = v.zeilen.find((z) => z.key === P2)!;
    // Auftrag 120,125 m, Aufmaß 155 → +34,875 m (+29,03 %) × 10 = 348,75
    expect(z2).toMatchObject({ aufmass: '155.000', differenz: '34.875', differenzProzent: '29.03', differenzBetrag: '348.75', ueberSchwelle: true });
    const z1 = v.zeilen.find((z) => z.key === P1)!;
    expect(z1).toMatchObject({ aufmass: '3.000', differenz: '-0.500', ueberSchwelle: false });
    expect(v.minderkosten).toBe('-50.00');
    const k = korrekturprotokoll(lv);
    expect(k.map((e) => [e.blattNr, e.original, e.geprueft, e.differenz])).toEqual([['0001', '100.000', '75.000', '-25.000'], ['0002', '5.000', '0.000', '-5.000']]);
    expect(ungepruefteZeilen(lv)).toHaveLength(5);
  });

  it('setzt Maße in Katalogformeln ein', () => {
    const f = FORMELKATALOG.find((x) => x.id === 'trapez')!;
    expect(katalogAnsatz(f, { a: '3', c: '5', h: '2,5' })).toBe('(3+5)/2*2,5');
    expect(katalogAnsatz(FORMELKATALOG.find((x) => x.id === 'rechteck')!, { l: 'L', b: '2' })).toBe('(L)*2');
    expect(() => katalogAnsatz(f, { a: '3', c: '5' })).toThrow('Höhe fehlt');
  });
});

describe('Ausgaben der Bauabrechnung', () => {
  it('erzeugt PDF und Arbeitsmappen', async () => {
    const { exportAufmassblaetterPdf, exportMengenvergleichXlsx, exportSummenblattPdf, exportSummenblattXlsx } = await import('../src/export/aufmassblatt.js');
    const lv = lvMitBlaettern();
    // 1×1-PNG als Skizze
    lv.abrechnung!.aufmassblaetter![0]!.skizzen = [{ id: 's', titel: 'Grundriss', bild: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' }];
    for (const b of [await exportAufmassblaetterPdf(lv), await exportSummenblattPdf(lv, { bisRechnung: 2 })]) expect(b.subarray(0, 4).toString()).toBe('%PDF');
    for (const b of [await exportSummenblattXlsx(lv), await exportMengenvergleichXlsx(lv)]) expect(b.subarray(0, 2).toString()).toBe('PK');
    const mitOpt = [
      await exportSummenblattPdf(lv, {}, { details: true, zeilennummer: true, variablen: true, seiteJePosition: true }),
      await exportAufmassblaetterPdf(lv, { mitAbgrenzung: true }, { mitPreisen: true, pruefstatus: 'alle' }),
      await exportAufmassblaetterPdf(lv, { mitAbgrenzung: true }, { pruefstatus: 'ungeprueft' }),
    ];
    for (const b of mitOpt) expect(b.subarray(0, 4).toString()).toBe('%PDF');
  });
});

describe('Vieleck aus Koordinaten', () => {
  it('rechnet die Fläche nach der Gaußschen Trapezformel', () => {
    const f = FORMELKATALOG.find((x) => x.id === 'vieleck')!;
    const ansatz = katalogAnsatz(f, { punkte: '0/0; 4/0; 4/3; 0/3' });
    const lv = lvMitBlaettern();
    const b = neuesAufmassblatt(lv);
    b.zeilen = [neueBlattZeile('011202B', ansatz), neueBlattZeile('011202B', `(${ansatz})*2`)];
    const erg = blattAuswerten(lv, b);
    expect(b.zeilen.map((z) => erg.zeilen[z.id]!.original.wert)).toEqual(['12.000', '24.000']);
    // Gegen den Uhrzeigersinn ergibt dieselbe Fläche
    expect(katalogAnsatz(f, { punkte: '0/3; 4/3; 4/0; 0/0' })).toBeTruthy();
    expect(() => katalogAnsatz(f, { punkte: '0/0; 1/1' })).toThrow();
  });
  it('wendet den Multiplikator *= auf Ansatz und Korrektur an', () => {
    const lv = lvMitBlaettern();
    const b = neuesAufmassblatt(lv);
    b.zeilen = [{ ...neueBlattZeile('011202B', '2*3'), faktor: '4' }, { ...neueBlattZeile('011202B', '1'), faktor: '2', korrektur: '5' }];
    const erg = blattAuswerten(lv, b);
    expect(b.zeilen.map((z) => erg.zeilen[z.id]!.original.wert)).toEqual(['24.000', '2.000']);
    expect(erg.zeilen[b.zeilen[1]!.id]!.geprueft.wert).toBe('10.000');
  });
});

describe('Aufmaßblatt kopieren (F4)', () => {
  it('kopiert Originalansätze auf eine freie Nummer und verhindert doppelte Nummern', async () => {
    const { blattKopieren, neuesAufmassblatt, neueBlattZeile, blattUmnummerieren } = await import('../src/index.js');
    const l = { abrechnung: undefined } as unknown as import('../src/index.js').Leistungsverzeichnis;
    const b = neuesAufmassblatt(l);
    b.zeilen.push({ ...neueBlattZeile('030101B', '4,78*3,78'), korrektur: '4,5*3,78', geprueft: true });
    b.status = 'geprueft';
    neuesAufmassblatt(l);
    const k = blattKopieren(l, b.id, '0010');
    expect(k.status).toBe('offen');
    expect(k.zeilen[0]).toMatchObject({ position: '030101B', formel: '4,78*3,78' });
    expect(k.zeilen[0]!.korrektur).toBeUndefined();
    expect(k.zeilen[0]!.id).not.toBe(b.zeilen[0]!.id);
    expect(l.abrechnung!.aufmassblaetter!.map((x) => x.nr)).toEqual(['0001', '0002', '0010']);
    expect(() => blattKopieren(l, b.id, '0002')).toThrow(/bereits vergeben/);
    blattUmnummerieren(l, k.id, '0000');
    expect(l.abrechnung!.aufmassblaetter![0]!.nr).toBe('0000');
  });
});
