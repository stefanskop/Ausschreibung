import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allePositionen, ausVorlageGenerieren, createLv, importOnlv, uebernehmeAusLeistungsbuch } from '../src/index.js';

const vorlage = () => {
  const l = importOnlv(readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8'));
  for (const k of allePositionen(l)) if (k.pos.einheit) { k.pos.einheitspreis = '12.50'; k.pos.stoffgruppe = 'B1'; k.pos.positionsart = 'wesentlicheposition'; }
  return l;
};

describe('Ausschreibung aus Vorlageprojekt', () => {
  it('übernimmt erfasste Mengen und beachtet die Übernahmeoptionen', () => {
    const v = vorlage();
    const ziel = createLv();
    const pfahl = [...allePositionen(v)].find((k) => k.nr === '033301A')!;
    const r = uebernehmeAusLeistungsbuch(ziel, v, [{ grundtextId: pfahl.gt.id, positionIds: [pfahl.pos.id] }],
      { preise: true, mengenJePosition: { [pfahl.pos.id]: '42.000' }, stoffgruppen: false, wesentliche: false });
    expect(r.neuePositionen).toEqual(['033301A']);
    const neu = [...allePositionen(ziel)][0]!.pos;
    expect(neu).toMatchObject({ menge: '42.000', einheitspreis: '12.50', positionsart: 'normalposition' });
    expect(neu.stoffgruppe).toBeUndefined();
  });

  it('generiert Stoffgruppen und Einheitspreise aus einer Vorlage', () => {
    const v = vorlage();
    const lv = importOnlv(readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8'));
    const erste = [...allePositionen(lv)].find((k) => k.pos.einheit)!;
    erste.pos.einheitspreis = '99.00';
    const ep = ausVorlageGenerieren(lv, v, 'einheitspreise');
    expect(ep.gesetzt).toBe(2);
    expect(erste.pos.einheitspreis).toBe('99.00');
    expect(ausVorlageGenerieren(lv, v, 'einheitspreise', { ueberschreiben: true }).gesetzt).toBe(3);
    expect(erste.pos.einheitspreis).toBe('12.50');
    expect(ausVorlageGenerieren(lv, v, 'stoffgruppen').gesetzt).toBe(3);
    expect([...allePositionen(lv)].filter((k) => k.pos.stoffgruppe === 'B1')).toHaveLength(3);
  });
});
