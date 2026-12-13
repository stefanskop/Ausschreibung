import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { auftragnehmerAusLvs, auftragsLv, importOnlv, projektkonto, rechnungAnlegen, type Leistungsverzeichnis } from '../src/index.js';

const fixture = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');

function auftrag(): Leistungsverzeichnis {
  const lv = importOnlv(fixture);
  lv.vergabe = {
    bieter: [{ id: 'a', name: 'Alpha Bau GmbH', ort: 'Graz', email: 'office@alpha.example' }],
    angebote: [{ id: 'x', bieterId: 'a', preise: { '011202B': { ep: '100' }, '033301A1': { ep: '80' } } }],
  };
  return auftragsLv(lv, 'a');
}

describe('Projektpartner und Projektkonto', () => {
  it('übernimmt Auftragnehmer aus den Auftrags-LVs', () => {
    const a = auftrag();
    const neu = auftragnehmerAusLvs({ partner: [] }, [a]);
    expect(neu).toHaveLength(1);
    expect(neu[0]).toMatchObject({ rolle: 'Auftragnehmer', firma: 'Alpha Bau GmbH', ort: 'Graz', email: 'office@alpha.example', lvIds: [a.id] });
    expect(auftragnehmerAusLvs({ partner: neu }, [a])).toEqual([]);
  });

  it('stellt geprüfte Rechnungen den Zahlungen gegenüber', () => {
    const a = auftrag();
    const r1 = rechnungAnlegen(a);
    r1.mengen['033301A1'] = { geprueft: '50' };
    r1.status = 'geprueft';
    const r2 = rechnungAnlegen(a);
    r2.mengen['033301A1'] = { eingereicht: '100' };
    r2.status = 'eingereicht';
    const k = projektkonto([a], { zahlungen: [
      { id: 'z1', datum: '2027-04-01', lvId: a.id, rechnungNr: 1, betrag: '4000', art: 'zahlung' },
      { id: 'z2', datum: '2027-04-01', lvId: a.id, rechnungNr: 1, betrag: '80', art: 'skonto' },
    ] });
    const zeile = k.zeilen[0]!;
    // 50 × 80 = 4.000 netto, ohne Rücklass-Standard → brutto 4.800
    expect(zeile.rechnungen[0]).toMatchObject({ nr: 1, geprueft: true, netto: '4000.00', brutto: '4800.00', gezahlt: '4080.00', offen: '720.00' });
    expect(zeile.rechnungen[1]).toMatchObject({ nr: 2, geprueft: false, offen: '0.00' });
    expect(zeile).toMatchObject({ auftragnehmer: 'Alpha Bau GmbH', freigegeben: '4800.00', gezahlt: '4080.00', offen: '720.00', ungeprueft: 1, ohneRechnung: '0.00' });
    expect(k.summe.offen).toBe('720.00');
  });
});
