import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importOnlv, lvTabelle, spaltenwerteSetzen } from '../src/index.js';

const beispiel = () => importOnlv(readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8'));

describe('LV-Tabelle', () => {
  it('stellt das LV als fortlaufende Zeilen mit Gliederungsart und Kennzeichen dar', () => {
    const lv = importOnlv(readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8'));
    const t = lvTabelle(lv);
    expect(t.map((z) => z.zeile)).toEqual(t.map((_, i) => i + 1));
    expect(t.map((z) => [z.posNr, z.gr, z.p, z.h])).toMatchSnapshot();
    expect(t[0]).toMatchObject({ art: 'lg', gr: 'LG' });
    expect(t.find((z) => z.posNr === '011202A')).toMatchObject({ p: 'E', ausser: true, einheit: 'Wo' });
  });
});

describe('spaltenwerteSetzen', () => {
  it('trägt Werte in einen Bereich ein und löscht sie wieder', () => {
    const lv = beispiel();
    const ulg03 = lv.leistungsgruppen.find((l) => l.nr === '03')!.ulgs[0]!.id;
    expect(spaltenwerteSetzen(lv, 'm', 'a', { ulgId: ulg03 })).toBe(1);
    expect(lvTabelle(lv).filter((z) => z.m === 'A').map((z) => z.posNr)).toEqual(['033301A1']);
    expect(spaltenwerteSetzen(lv, 'lt', '2')).toBe(3);
    expect(spaltenwerteSetzen(lv, 'lt', '2', { markierung: 'A' })).toBe(0);
    expect(spaltenwerteSetzen(lv, 'm', '')).toBe(1);
    expect(lvTabelle(lv).some((z) => z.m)).toBe(false);
  });
});
