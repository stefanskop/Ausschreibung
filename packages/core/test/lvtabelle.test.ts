import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importOnlv, lvTabelle } from '../src/index.js';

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
