import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  abrechnungsstand, allePositionen, haftbriefStatus, importOnlv, indexAenderung, indexwerteEinlesen, leereAbrechnung, positionsSchluessel,
  rechnungAnlegen, rechnungsFristen, type Leistungsverzeichnis,
} from '../src/index.js';
import { exportEbInterface, einheitCode } from '../src/export/ebinterface.js';
import { exportLeistungsmeldungXlsx, exportRechnungPdf, zahlungsbetrag } from '../src/export/rechnung.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');
const P1 = '011202B'; // LG 01, Auftrag 3,5 Stk × 100 = 350
const P2 = '033301A1'; // LG 03, Auftrag 120,125 m × 10 = 1.201,25

function lv(): Leistungsverzeichnis {
  const l = importOnlv(fixture);
  for (const k of allePositionen(l)) {
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    k.pos.einheitspreis = key === P1 ? '100' : key === P2 ? '10' : '0';
  }
  l.abrechnung = { ...leereAbrechnung(), deckungsruecklassProzent: '0', haftruecklassProzent: '0' };
  return l;
}

describe('Aufschläge und Nachlässe', () => {
  it('begrenzt mit der Mehrgrenze und lässt den Nachlass bei Unterschreitung der Mindergrenze entfallen', () => {
    const l = lv();
    l.abrechnung!.zuschlaege = [{ id: 'z', bezeichnung: 'Nachlass Erdbau', art: 'nachlass', prozent: '5', lgs: ['03'], grenzeMehrProzent: '10', grenzeMinderProzent: '20' }];
    const r1 = rechnungAnlegen(l);
    r1.mengen[P2] = { eingereicht: '200' }; // 2.000 > 1.201,25 × 1,1 = 1.321,375 → Bemessung 1.321,38
    r1.mengen[P1] = { eingereicht: '1' };
    const e1 = abrechnungsstand(l).rechnungen[0]!;
    expect(e1.zuschlaege[0]).toMatchObject({ basis: '1321.38', betrag: '-66.07', begrenzt: true });
    expect(e1.gesamtleistung).toBe('2033.93');
    const r2 = rechnungAnlegen(l, 'schluss');
    r2.mengen[P2] = { eingereicht: '50' }; // 500 < 1.201,25 × 0,8 → entfällt
    const e2 = abrechnungsstand(l).rechnungen[1]!;
    expect(e2.zuschlaege[0]).toMatchObject({ betrag: '0.00', entfallen: true });
  });
});

describe('Preisgleitung', () => {
  it('rechnet den Leistungszuwachs je Periode mit dem wirksamen Indexfaktor', () => {
    const l = lv();
    l.abrechnung!.preisgleitung = {
      aktiv: true, basisMonat: '2026-01', schwelleProzent: '2', standardIndex: 'i',
      indizes: [{ id: 'i', bezeichnung: 'BKI Hochbau', festerAnteilProzent: '10', werte: { '2026-01': '100', '2026-03': '101,5'.replace(',', '.'), '2026-06': '105' } }],
    };
    const r1 = rechnungAnlegen(l);
    r1.leistungBis = '2026-03-31';
    r1.mengen[P2] = { eingereicht: '100' }; // 1.000, Änderung 1,5 % ≤ 2 % → keine Preisgleitung
    const r2 = rechnungAnlegen(l);
    r2.leistungBis = '2026-06-30';
    r2.mengen[P2] = { eingereicht: '120' }; // Zuwachs 200 × 5 % × 90 % = 9,00
    const [e1, e2] = abrechnungsstand(l).rechnungen;
    expect(e1!.preisgleitung).toBe('0.00');
    expect(e1!.preisgleitungPerioden[0]!.aenderungen[0]).toMatchObject({ aenderungProzent: '1.5000', wirksamProzent: '0.0000' });
    expect(e2!.preisgleitung).toBe('9.00');
    expect(e2!.gesamtleistung).toBe('1209.00');
    expect(e2!.netto).toBe('209.00');
  });

  it('meldet fehlende Indexwerte und liest Wertelisten ein', () => {
    const l = lv();
    l.abrechnung!.preisgleitung = { aktiv: true, basisMonat: '2026-01', standardIndex: 'i', indizes: [{ id: 'i', bezeichnung: 'BKI', werte: { '2026-01': '100' } }] };
    const r = rechnungAnlegen(l);
    r.leistungBis = '2026-02-28';
    r.mengen[P1] = { eingereicht: '1' };
    expect(abrechnungsstand(l).rechnungen[0]!.preisgleitungPerioden[0]!.fehler).toEqual(['BKI: kein Wert für 2026-02']);
    expect(indexwerteEinlesen('2026-01;118,3\n02.2026\t1.119,5\nMüll')).toEqual({ '2026-01': '118.3', '2026-02': '1119.5' });
    expect(indexAenderung({ aktiv: true, basisMonat: '2026-01', indizes: [] }, { id: 'x', bezeichnung: 'X', werte: { '2026-01': '100', '2026-02': '97' } }, '2026-02')).toMatchObject({ wirksamProzent: '-3.0000' });
  });
});

describe('Haftbriefe und Fristen', () => {
  it('löst den Haftrücklass durch einen Haftbrief ab', () => {
    const l = lv();
    l.abrechnung!.haftruecklassProzent = '3';
    l.abrechnung!.haftbriefe = [{ id: 'h', art: 'haftruecklass', bank: 'Testbank', betrag: '20', gueltigBis: '2027-01-10' }];
    const r = rechnungAnlegen(l, 'schluss');
    r.mengen[P1] = { eingereicht: '3' }; // 300, Rücklass 9,00
    r.haftbriefId = 'h';
    const e = abrechnungsstand(l).rechnungen[0]!;
    expect(e).toMatchObject({ ruecklass: '0.00', ruecklassAbgeloest: '9.00', netto: '300.00' });
    expect(haftbriefStatus(l.abrechnung!.haftbriefe![0]!, '2026-12-20')).toEqual({ status: 'laeuftAb', tage: 21 });
    expect(haftbriefStatus(l.abrechnung!.haftbriefe![0]!, '2027-02-01').status).toBe('abgelaufen');
    expect(rechnungsFristen({ zahlungszielTage: 30, skontoProzent: '2', skontoTage: 14 }, { datum: '2026-12-01', eingangAm: '2026-12-03' })).toEqual({ faelligAm: '2027-01-02', skontoBis: '2026-12-17' });
  });
});

describe('E-Rechnung und Ausgaben', () => {
  it('gibt die Periode einer kumulierten Rechnung als ebInterface aus', async () => {
    const l = lv();
    l.nachlassProzent = '3';
    l.abrechnung!.deckungsruecklassProzent = '5';
    l.abrechnung!.rechnungsangaben = { uidAuftragnehmer: 'ATU12345678', auftragsreferenz: '4500012345', iban: 'AT61 1904 3002 3457 3201', zahlungszielTage: 30 };
    const r1 = rechnungAnlegen(l);
    r1.mengen[P1] = { eingereicht: '1' };
    const r2 = rechnungAnlegen(l);
    r2.mengen[P1] = { eingereicht: '2,5'.replace(',', '.') };
    r2.mengen[P2] = { eingereicht: '10' };
    r2.datum = '2026-12-01';
    l.abrechnung!.regie.push({ id: 'g', beschreibung: 'Facharbeiter', menge: '2', einheit: 'h', ep: '50', rechnungNr: 2 });
    const e2 = abrechnungsstand(l).rechnungen[1]!;
    const { xml, hinweise } = exportEbInterface(l, 2);
    expect(xml).toContain('DocumentType="InvoiceForPartialDelivery"');
    expect(xml).toContain('<Quantity Unit="H87">1.500</Quantity>');
    expect(xml).toContain('<Quantity Unit="MTR">10.000</Quantity>');
    expect(xml).toContain('<IBAN>AT611904300234573201</IBAN>');
    expect(xml).toContain('<DueDate>2026-12-31</DueDate>');
    expect(xml).toContain(`<PayableAmount>${e2.brutto}</PayableAmount>`);
    // Zeilen + Zuschläge − Abschläge = Rechnungsbetrag netto
    const summe = (re: RegExp) => [...xml.matchAll(re)].reduce((s, m) => s + Number(m[1]), 0);
    const netto = summe(/<LineItemAmount>([-\d.]+)<\/LineItemAmount>/g) + summe(/<Surcharge><BaseAmount>[\d.]+<\/BaseAmount><Amount>([\d.]+)/g) - summe(/<Reduction><BaseAmount>[\d.]+<\/BaseAmount><Amount>([\d.]+)/g);
    expect(netto.toFixed(2)).toBe(e2.netto);
    expect(hinweise.some((h) => h.includes('Auftragnehmer'))).toBe(true);
    expect(einheitCode('m²')).toBe('MTK');
    const pdf = await exportRechnungPdf(l, 2, { nurDeckblatt: true });
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
    expect((await exportLeistungsmeldungXlsx(l)).subarray(0, 2).toString()).toBe('PK');
    const voll = await exportRechnungPdf(l, 2, {
      deckblatt: 'ohne', druckmaske: 'zweizeilig', rechnungskopf: 'auftragnehmer', langtexte: true, fehlerprotokoll: true, abstandMm: 2,
      ruecklassNachUstProzent: '3', korrekturen: [{ brutto: '-12,00', ust: '-2,00' }], skonto: '10', textzeile: '{Rechnung} {Vorhaben}', endsummeText: 'FORDERUNGSBETRAG',
    });
    expect(voll.subarray(0, 4).toString()).toBe('%PDF');
  });

  it('Zahlungsbetrag mit Rücklass nach USt, Korrektur und Skonto', () => {
    expect(zahlungsbetrag('1200.00', {})).toEqual({ ruecklassNachUst: '0.00', betrag: '1200.00', mitAbzuegen: false });
    expect(zahlungsbetrag('1200.00', { ruecklassNachUstProzent: '3', korrekturen: [{ brutto: '-12,00' }], skonto: '10' })).toEqual({ ruecklassNachUst: '36.00', betrag: '1142.00', mitAbzuegen: true });
    expect(zahlungsbetrag('100.15', { ruecklassNachUstProzent: '2,5' }).ruecklassNachUst).toBe('2.50');
  });
});
