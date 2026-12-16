import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allePositionen, gruppenBezeichnung, gruppenSummen, gruppierungPruefen, identePositionen, importOnlv, lgSumme, newId, positionsSchluessel, zaehltZurSumme } from '../src/index.js';
import { exportIdentePdf } from '../src/export/preisspiegel.js';

const laden = () => importOnlv(readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8'));

describe('Haupt- und Obergruppen', () => {
  it('summiert je OG und HG und prüft die Zuordnung', () => {
    const lv = laden();
    for (const k of allePositionen(lv)) if (k.pos.einheit) k.pos.einheitspreis = '10.00';
    const [lg1, lg3] = lv.leistungsgruppen;
    lv.gruppierung = {
      hauptgruppen: [{ id: 'h1', nr: '1', ueberschrift: 'Haus A' }],
      obergruppen: [
        { id: 'o1', nr: '1', ueberschrift: 'Rohbau', hg: '1', lgs: [lg1!.nr] },
        { id: 'o2', nr: '2', ueberschrift: 'Erdarbeiten', lgs: [lg3!.nr] },
      ],
    };
    const z = gruppenSummen(lv);
    expect(z.map((x) => `${x.ebene}${x.nr}`)).toEqual(['hg1', 'og1', 'og2']);
    expect(z[0]!.summe).toBe(lgSumme(lg1!));
    expect(z[2]!.summe).toBe(lgSumme(lg3!));
    expect(gruppenBezeichnung(lv, lg1!.nr)).toBe('HG 1 / OG 1');
    expect(gruppenBezeichnung(lv, lg3!.nr)).toBe('OG 2');
    expect(gruppierungPruefen(lv)).toEqual([]);
    lv.gruppierung.obergruppen[1]!.lgs.push(lg1!.nr, '99');
    lv.gruppierung.obergruppen[1]!.hg = '7';
    const f = gruppierungPruefen(lv);
    expect(f.some((x) => x.includes('99'))).toBe(true);
    expect(f.some((x) => x.includes('OG 1 und OG 2'))).toBe(true);
    expect(f.some((x) => x.includes('Hauptgruppe 7'))).toBe(true);
  });

  it('findet idente Positionen in verschiedenen Obergruppen und uneinheitliche Bieterpreise', async () => {
    const lv = laden();
    const pos = [...allePositionen(lv)].filter((k) => k.pos.einheit && zaehltZurSumme(k.pos));
    const a = pos.find((k) => k.lg.nr === lv.leistungsgruppen[0]!.nr)!;
    const b = pos.find((k) => k.lg.nr === lv.leistungsgruppen[1]!.nr)!;
    // gleiche Leistung in LG 01 und LG 03
    b.pos.stichwort = a.pos.stichwort; b.pos.einheit = a.pos.einheit; b.pos.langtext = a.pos.langtext;
    b.gt.grundtext = a.gt.grundtext;
    const ka = positionsSchluessel(a.nr, a.pos.mfv), kb = positionsSchluessel(b.nr, b.pos.mfv);
    lv.vergabe = { bieter: [{ id: 'b1', name: 'Bieter 1' }, { id: 'b2', name: 'Bieter 2' }], angebote: [
      { id: newId('a'), bieterId: 'b1', preise: { [ka]: { ep: '10' }, [kb]: { ep: '12' } } },
      { id: newId('a'), bieterId: 'b2', preise: { [ka]: { ep: '11' }, [kb]: { ep: '11' } } },
    ] } as never;
    expect(identePositionen(lv, { nurHgOg: true })).toEqual([]); // ohne Gliederung keine HG/OG-Treffer
    lv.gruppierung = { hauptgruppen: [], obergruppen: [
      { id: 'o1', nr: '1', lgs: [lv.leistungsgruppen[0]!.nr] },
      { id: 'o2', nr: '2', lgs: [lv.leistungsgruppen[1]!.nr] },
    ] };
    const g = identePositionen(lv, { nurHgOg: true }).find((x) => x.positionen.includes(ka) && x.positionen.includes(kb));
    expect(g).toBeDefined();
    expect(g!.gruppen).toEqual(['OG 1', 'OG 2']);
    expect(g!.bieter.map((x) => x.uneinheitlich)).toEqual([true, false]);
    // beide in derselben OG: keine HG/OG-Treffer mehr
    lv.gruppierung.obergruppen = [{ id: 'o1', nr: '1', lgs: lv.leistungsgruppen.map((l) => l.nr) }];
    expect(identePositionen(lv, { nurHgOg: true }).some((x) => x.positionen.includes(ka) && x.positionen.includes(kb))).toBe(false);
    const pdf = await exportIdentePdf(lv, { nurHgOg: true });
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
  });
});
