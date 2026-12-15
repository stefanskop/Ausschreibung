import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allePositionen, importOnlv, schutzVerletzung } from '../src/index.js';

const lv = () => importOnlv(readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8'));
const erste = (l: ReturnType<typeof lv>) => [...allePositionen(l)].find((k) => k.pos.einheit)!.pos;

describe('Änderungsschutz', () => {
  it('meldet Änderungen an geschützten Preisen, Mengen und Texten', () => {
    const alt = lv();
    alt.schutz = { preise: true, mengen: true };
    const neu = structuredClone(alt);
    erste(neu).stichwort = 'neu';
    expect(schutzVerletzung(alt, neu)).toBeUndefined();
    erste(neu).einheitspreis = '9.00';
    expect(schutzVerletzung(alt, neu)).toMatch(/Einheitspreise/);
    const m = structuredClone(alt); erste(m).menge = '1.000';
    expect(schutzVerletzung(alt, m)).toMatch(/LV-Mengen/);
    alt.schutz = { texte: true };
    expect(schutzVerletzung(alt, neu)).toMatch(/Texte/);
    const g = structuredClone(alt); g.leistungsgruppen[0]!.ueberschrift = 'X';
    expect(schutzVerletzung(alt, g)).toMatch(/Gliederung/);
    expect(schutzVerletzung({ ...alt, schutz: undefined }, g)).toBeUndefined();
  });
});
