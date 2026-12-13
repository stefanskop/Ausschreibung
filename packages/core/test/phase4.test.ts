import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  abrechnungsstand,
  allePositionen,
  angebotAusTabelle,
  ausmassSumme,
  auftragsLv,
  berechne,
  FormelFehler,
  importOnlv,
  kostenverfolgung,
  lvKennzahlen,
  nachtragAnlegen,
  nachtragssumme,
  neueAusmassZeile,
  neuerKostenEintrag,
  preisdatenbank,
  preisSchluessel,
  rechnungAnlegen,
  addFolgeposition,
  findPosition,
} from '../src/index.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');

/** Auftrags-LV: B = 3,5 Stk × 100; Pfahl = 120,125 m × 80 → 9.960,00 */
function auftrag(nachlass?: string) {
  const lv = importOnlv(fixture);
  const a = angebotAusTabelle(lv, [{ nr: '011202A', ep: '50' }, { nr: '011202B', ep: '100' }, { nr: '033301A1', ep: '80' }], 'b').angebot;
  a.nachlassProzent = nachlass;
  lv.vergabe = { bieter: [{ id: 'b', name: 'Alpha Bau' }], angebote: [a] };
  return { ausschreibung: lv, auftrag: auftragsLv(lv, 'b') };
}

describe('Mengenermittlung', () => {
  it('rechnet Ansätze exakt', () => {
    expect(berechne('2 * 3,50 * (0,25 + 0,1)')).toBe('2.450');
    expect(berechne('1/3*3')).toBe('1.000');
    expect(berechne('-1,2*0,8')).toBe('-0.960');
    expect(berechne('2^3 + rund(10/3; 2)')).toBe('11.330');
    expect(berechne('wurzel(2)*wurzel(2)')).toBe('2.000');
    expect(berechne('4 x 2,5')).toBe('10.000');
    expect(() => berechne('2*(3')).toThrow(FormelFehler);
    expect(() => berechne('1/0')).toThrow('Division durch 0');
    expect(ausmassSumme([neueAusmassZeile('10*2'), neueAusmassZeile('-1,5*2', 'Abzug Tür'), neueAusmassZeile('x?')])).toBe('17.000');
  });
});

describe('Abrechnung', () => {
  it('rechnet Teil- und Schlussrechnungen kumulativ mit Rücklässen', () => {
    const { auftrag: lv } = auftrag('2');
    lv.abrechnung = { rechnungen: [], regie: [], nachtraege: [], deckungsruecklassProzent: '10', haftruecklassProzent: '3' };
    const r1 = rechnungAnlegen(lv);
    r1.mengen['011202B'] = { eingereicht: '2' };
    r1.mengen['033301A1'] = { ausmass: [neueAusmassZeile('50'), neueAusmassZeile('10,5')] };
    r1.status = 'geprueft';
    r1.mengen['033301A1'].geprueft = '60';
    const r2 = rechnungAnlegen(lv, 'schluss');
    expect(r2.mengen['033301A1']).toEqual({ eingereicht: '60' }); // übernimmt geprüfte Menge
    r2.mengen['033301A1'] = { eingereicht: '125' };
    r2.mengen['011202B'] = { eingereicht: '3.5' };
    lv.abrechnung.regie.push({ id: 'r', beschreibung: 'Facharbeiter', menge: '8', einheit: 'h', ep: '55', rechnungNr: 2 });
    r2.betragAn = '9000';

    const s = abrechnungsstand(lv);
    // Auftrag 9.960 − 2 % = 9.760,80
    expect(s.auftragssumme).toBe('9760.80');
    const [e1, e2] = s.rechnungen;
    // R1: 200 + 60×80 = 5.000; −2 % = 4.900; DRL 10 % = 490; netto 4.410; USt 882
    expect(e1).toMatchObject({ leistungPositionen: '5000.00', nachlass: '-100.00', gesamtleistung: '4900.00', ruecklass: '-490.00', netto: '4410.00', ust: '882.00', brutto: '5292.00' });
    expect(e1!.korrigiert).toEqual([{ pos: '033301A1', eingereicht: '60.500', geprueft: '60' }]);
    // R2: 350 + 125×80 = 10.350 + Regie 440 = 10.790; −2 % = 10.574,20; HRL 3 % = 317,23; − bisher 4.410
    expect(e2).toMatchObject({ leistungRegie: '440.00', gesamtleistung: '10574.20', ruecklassArt: 'Haftrücklass', ruecklass: '-317.23', bisherige: '-4410.00', netto: '5846.97' });
    expect(e2!.mehrmengen).toEqual([{ pos: '033301A1', auftrag: '120.125', menge: '125' }]);
    expect(e2!.differenzAn).toBe('-3153.03');
    expect(() => rechnungAnlegen(lv)).toThrow('Schlussrechnung');
  });

  it('zählt Nachtragspositionen erst nach Beauftragung', () => {
    const { auftrag: lv } = auftrag();
    const n = nachtragAnlegen(lv, 'Zusätzliche Bewachung');
    expect(n.nr).toBe('N01');
    const k = [...allePositionen(lv)].find((x) => x.nr === '011202B')!;
    const p = addFolgeposition(k.gt, { stichwort: 'Mehrleistung', einheit: 'Stk', menge: '2', einheitspreis: '100', nachtrag: 'N01' });
    expect(findPosition(lv, p.id)!.nr).toBe('011202C');
    expect(nachtragssumme(lv, 'N01')).toBe('200.00');
    expect(abrechnungsstand(lv).auftragssumme).toBe('9960.00');
    n.status = 'beauftragt';
    const s = abrechnungsstand(lv);
    expect(s).toMatchObject({ auftragssumme: '10160.00', nachtraegeBeauftragt: '200.00', auftragssummeOhneNachtraege: '9960.00' });
  });

  it('rechnet ausgeführte Eventualpositionen ab, ohne sie zur Auftragssumme zu zählen', () => {
    const { auftrag: lv } = auftrag();
    const r = rechnungAnlegen(lv);
    r.mengen['011202A'] = { ausmass: [neueAusmassZeile('2*3,5'), neueAusmassZeile('-1')] };
    const s = abrechnungsstand(lv);
    expect(s.auftragssumme).toBe('9960.00');
    expect(s.rechnungen[0]!.leistungPositionen).toBe('300.00');
  });
});

describe('Kosten und Preisdatenbank', () => {
  it('verfolgt Kosten je Kostengruppe', () => {
    const { ausschreibung, auftrag: av } = auftrag();
    ausschreibung.kostengruppe = '2';
    av.kostengruppe = '2';
    av.abrechnung = { rechnungen: [], regie: [], nachtraege: [] };
    rechnungAnlegen(av).mengen['033301A1'] = { eingereicht: '10' };
    const zweitesLv = importOnlv(fixture);
    zweitesLv.kostengruppe = '4C';
    for (const k of allePositionen(zweitesLv)) if (k.nr === '011202B') k.pos.einheitspreis = '1000';
    const plan = { eintraege: [{ ...neuerKostenEintrag('2', 'Rohbau'), betrag: '12000' }, { ...neuerKostenEintrag('4', 'Ausbau'), menge: '100', kennwert: '30' }] };
    const kv = kostenverfolgung(plan, [ausschreibung, av, zweitesLv].map(lvKennzahlen));
    const kg2 = kv.zeilen.find((z) => z.kg === '2')!;
    // Ausschreibung ist vergeben → nur Auftrag zählt
    expect(kg2).toMatchObject({ budget: '12000.00', auftrag: '9960.00', berechnet: '0.00', abgerechnet: '800.00', prognose: '9960.00', abweichung: '-2040.00' });
    const kg4 = kv.zeilen.find((z) => z.kg === '4')!;
    expect(kg4).toMatchObject({ budget: '3000.00', berechnet: '3500.00', prognose: '3500.00', abweichung: '500.00' });
    expect(kv.zeilen.find((z) => z.kg === '6')!.prognose).toBe('0.00');
    expect(kv.summe).toMatchObject({ budget: '15000.00', prognose: '13460.00' });
  });

  it('sammelt Preise aus Angeboten und Aufträgen', () => {
    const { ausschreibung, auftrag: av } = auftrag();
    const a2 = angebotAusTabelle(ausschreibung, [{ nr: '011202B', ep: '120' }, { nr: '033301A1', ep: '0' }], 'c').angebot;
    ausschreibung.vergabe!.bieter.push({ id: 'c', name: 'Beta' });
    ausschreibung.vergabe!.angebote.push(a2);
    const db = preisdatenbank([ausschreibung, av]);
    const k = [...allePositionen(av)].find((x) => x.nr === '011202B')!;
    const st = db.get(preisSchluessel(k.nr, k.pos))!;
    expect(st).toMatchObject({ anzahl: 3, min: '100.00', max: '120.00', median: '100.00', mittel: '106.66' });
    const pfahl = [...allePositionen(av)].find((x) => x.nr === '033301A')!;
    expect(db.get(preisSchluessel(pfahl.nr, pfahl.pos))!.anzahl).toBe(2); // Preis 0 wird nicht gesammelt
  });
});
