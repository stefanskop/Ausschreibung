import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  abrechnungsstand, allePositionen, importOnlv, indexgruppeFestlegen, leereAbrechnung, positionsSchluessel, ppAenderung, ppBezeichnung, ppFuerLz,
  rechnungAnlegen, type Leistungsverzeichnis, type Preisgleitung,
} from '../src/index.js';
import { exportRechnungPdf } from '../src/export/rechnung.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');
const P2 = '033301A1';

const pg = (x: Partial<Preisgleitung> = {}): Preisgleitung => ({
  aktiv: true, indizes: [], schwelleProzent: '2', erstePreisperiode: 0,
  perioden: [
    { id: 'a', beginnLz: '2026-01', werte: { '05': { lohn: '100', sonstiges: '100' } } },
    { id: 'b', beginnLz: '2026-04', werte: { '05': { lohn: '103.55', sonstiges: '110' } } },
  ],
  ...x,
});

/** P2: 200 m × 100,00 (Lohn 40, Sonstiges 60), IGr 05; R1 bis Februar 100 m, R2 bis Mai kumuliert 150 m */
function lv(p: Preisgleitung = pg()): Leistungsverzeichnis {
  const l = importOnlv(fixture);
  for (const k of allePositionen(l)) {
    const ist = positionsSchluessel(k.nr, k.pos.mfv) === P2;
    k.pos.einheitspreis = ist ? '100' : '0';
    if (ist) { k.pos.preisanteilLohn = '40'; k.pos.preisanteilSonstiges = '60'; k.pos.menge = '200'; }
  }
  l.abrechnung = { ...leereAbrechnung(), deckungsruecklassProzent: '0', haftruecklassProzent: '0', ustProzent: '20', preisgleitung: p };
  const r1 = rechnungAnlegen(l); r1.leistungBis = '2026-02-28'; r1.mengen[P2] = { eingereicht: '100' };
  const r2 = rechnungAnlegen(l); r2.leistungBis = '2026-05-31'; r2.mengen[P2] = { eingereicht: '150' };
  indexgruppeFestlegen(l, '05');
  return l;
}

describe('Preisperioden und Indexgruppen', () => {
  it('Zuordnung nach Beginn-LZ, Änderung = Index / Basis − 1', () => {
    const p = pg();
    expect(ppFuerLz(p, '2025-12')).toBe(0);
    expect(ppFuerLz(p, '2026-03')).toBe(0);
    expect(ppFuerLz(p, '2026-04')).toBe(1);
    expect(ppFuerLz(p, '2027-01')).toBe(1);
    expect(ppBezeichnung(p, 1)).toBe('PP 1');
    expect(ppBezeichnung({ ...p, erstePreisperiode: 1 }, 1)).toBe('PP 2');
    expect(ppAenderung(p, 1, '05', 'lohn')).toEqual({ aenderungProzent: '3.5500', wirksamProzent: '3.5500' });
    expect(ppAenderung(p, 0, '05', 'lohn').wirksamProzent).toBe('0');
    expect(ppAenderung({ ...p, schwelleProzent: '5' }, 1, '05', 'lohn').wirksamProzent).toBe('0.0000');
    expect(ppAenderung(p, 1, '07', 'lohn').fehler).toMatch(/IGr 07/);
  });

  it('Mehrbetrag je Preisperiode aus Lohn- und Sonstigesanteil', () => {
    const st = abrechnungsstand(lv());
    const [e1, e2] = st.rechnungen;
    expect(e1!.preisgleitung).toBe('0.00');
    expect(e1!.ppMengen?.[P2]).toEqual(['100.000', '0.000']);
    // 50 m × (40 × 3,55 % + 60 × 10 %) = 371,00
    expect(e2!.ppMengen?.[P2]).toEqual(['100.000', '50.000']);
    expect(e2!.preisgleitung).toBe('371.00');
    expect(e2!.preisgleitungPerioden.at(-1)).toMatchObject({ nr: 2, monat: '2026-05', betrag: '371.00', fehler: [] });
    expect(e2!.gesamtleistung).toBe('15371.00');
  });

  it('Schwellenwert, Aufteilung nach LZ aus der Datei und erste Preisperiode 1', () => {
    expect(abrechnungsstand(lv(pg({ schwelleProzent: '5' }))).rechnungen[1]!.preisgleitung).toBe('300.00');
    const l = lv();
    l.abrechnung!.rechnungen[1]!.mengen[P2]!.zeitraeume = [{ lz: '2026-03', menge: '120' }, { lz: '2026-05', menge: '30' }];
    expect(abrechnungsstand(l).rechnungen[1]!.preisgleitung).toBe('222.60');
    const eins = pg({
      erstePreisperiode: 1, urwerte: { '05': { lohn: '100', sonstiges: '100' } },
      perioden: [
        { id: 'a', beginnLz: '2026-01', werte: { '05': { lohn: '100', sonstiges: '100' } } },
        { id: 'b', beginnLz: '2026-04', werte: { '05': { lohn: '103.55', sonstiges: '110' } } },
      ],
    });
    expect(abrechnungsstand(lv(eins)).rechnungen[1]!.preisgleitung).toBe('371.00');
  });

  it('Positionen ohne Indexgruppe werden gemeldet, Standard-IGr greift', () => {
    const l = lv();
    expect(indexgruppeFestlegen(l, '', { von: P2, bis: P2 })).toBe(1);
    expect(abrechnungsstand(l).rechnungen[1]!.preisgleitungPerioden.at(-1)!.fehler).toContain('Positionen ohne Indexgruppe');
    l.abrechnung!.preisgleitung!.standardIndexgruppe = '05';
    expect(abrechnungsstand(l).rechnungen[1]!.preisgleitung).toBe('371.00');
  });

  it('Layout 5 druckt die Mengen je Preisperiode', async () => {
    const pdf = await exportRechnungPdf(lv(), 2, { druckmaske: 5, ppBuendeln: true });
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
  });
});
