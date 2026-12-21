import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allePositionen, exportOnpr, importOnlb, importOnlv, lbPreiseEinlesen, onprLesen, zusatzLvEinlesen } from '../src/index.js';

const onlb = readFileSync(join(__dirname, 'fixtures/beispiel.onlb'), 'utf8');
const onlv = readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8');
const nrs = (lv: ReturnType<typeof importOnlv>) => [...allePositionen(lv)].map((k) => k.nr + (k.pos.mfv ?? ''));

describe('LB-Preisdatenträger (ONPR)', () => {
  it('Export und Einlesen über die Positionsnummer', () => {
    const lb = importOnlb(onlb);
    const ps = [...allePositionen(lb)].filter((k) => k.pos.einheit !== undefined);
    ps[0]!.pos.einheitspreis = '12.5'; ps[0]!.pos.preisanteilLohn = '5'; ps[0]!.pos.preisanteilSonstiges = '7.5';
    ps[1]!.pos.einheitspreis = '3';
    const xml = exportOnpr(lb, { preisherausgeber: 'Test GmbH', preisdatum: '2026-12-01' });
    expect(xml).toContain('<onpr');
    const { kopf, preise } = onprLesen(xml);
    expect(kopf).toMatchObject({ preisherausgeber: 'Test GmbH', preisdatum: '2026-12-01', waehrung: 'EUR' });
    expect(preise[0]).toEqual({ nr: ps[0]!.nr + (ps[0]!.pos.mfv ?? ''), gesamt: '12.50', lohn: '5.00', sonstiges: '7.50' });

    const leer = importOnlb(onlb);
    const r = lbPreiseEinlesen(leer, xml.replace('</lg-liste>', '<lg nr="99"><lg-eigenschaften><stichwort>X</stichwort></lg-eigenschaften><ulg-liste><ulg nr="99"><ulg-eigenschaften><stichwort>X</stichwort></ulg-eigenschaften><positionen><grundtextnr nr="99"><folgeposition ftnr="Z"><pos-eigenschaften><stichwort>X</stichwort></pos-eigenschaften><preis><gesamt>1,00</gesamt></preis></folgeposition></grundtextnr></positionen></ulg></ulg-liste></lg></lg-liste>'));
    expect(r.zugeordnet).toBe(2);
    expect(r.unbekannt).toEqual(['999999Z']);
    const k = [...allePositionen(leer)].filter((x) => x.pos.einheit !== undefined);
    expect(k[0]!.pos).toMatchObject({ einheitspreis: '12.50', preisanteilLohn: '5.00', preisanteilSonstiges: '7.50' });
    expect(() => onprLesen('<onlv/>')).toThrow(/ONPR/);
    // Ältere, flache Preislisten werden weiterhin gelesen
    expect(onprLesen('<onpr><preis-liste><position nr="011202A"><preis><gesamt>4,20</gesamt></preis></position></preis-liste></onpr>').preise).toEqual([{ nr: '011202A', gesamt: '4.20' }]);
  });
});

describe('Zusatz- bzw. Vertragsanpassungs-LV', () => {
  it('neue Positionen als Nachtrag, vorhandene werden gemeldet', () => {
    const ziel = importOnlv(onlv);
    const quelle = importOnlv(onlv);
    // eine Position umbenennen, damit sie neu ist
    const neu = [...allePositionen(quelle)].filter((k) => k.pos.einheit !== undefined)[0]!;
    neu.pos.ftnr = 'Z'; neu.pos.mfv = undefined;
    const vorher = nrs(ziel).length;
    const r = zusatzLvEinlesen(ziel, quelle, 'Zusatzangebot 1');
    expect(r.nachtrag).toMatchObject({ nr: 'N01', bezeichnung: 'Zusatzangebot 1', status: 'eingereicht' });
    expect(r.positionen).toBe(1);
    expect(nrs(ziel).length).toBe(vorher + 1);
    expect([...allePositionen(ziel)].find((k) => k.pos.ftnr === 'Z')!.pos.nachtrag).toBe('N01');
    expect(r.vorhanden.length).toBeGreaterThan(0);
    // nichts Neues → kein leerer Nachtrag
    const r2 = zusatzLvEinlesen(ziel, importOnlv(onlv));
    expect(r2.positionen).toBe(0);
    expect(ziel.abrechnung!.nachtraege).toHaveLength(1);
  });
});

describe('Langtexte generieren', () => {
  it('übernimmt fehlende Langtexte aus gleichnummerigen Positionen, wahlweise alle', async () => {
    const { ausVorlageGenerieren } = await import('../src/index.js');
    const vorlage = importOnlv(onlv);
    const ziel = importOnlv(onlv);
    const k = [...allePositionen(ziel)].filter((x) => x.pos.langtext?.length);
    expect(k.length).toBeGreaterThan(0);
    for (const x of k) x.pos.langtext = undefined;
    const r = ausVorlageGenerieren(ziel, vorlage, 'langtexte');
    expect(r.gesetzt).toBeGreaterThanOrEqual(k.length);
    expect(k.every((x) => x.pos.langtext?.length)).toBe(true);
    k[0]!.pos.langtext = ['eigener Text'];
    ausVorlageGenerieren(ziel, vorlage, 'langtexte');
    expect(k[0]!.pos.langtext).toEqual(['eigener Text']);
    ausVorlageGenerieren(ziel, vorlage, 'langtexte', { ueberschreiben: true });
    expect(k[0]!.pos.langtext).not.toEqual(['eigener Text']);
  });
});
