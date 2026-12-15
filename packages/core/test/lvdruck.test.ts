import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importOnlv } from '../src/index.js';
import { buildPdfDefinition } from '../src/export/pdf.js';

const lv = () => importOnlv(readFileSync(join(__dirname, 'fixtures/beispiel.onlv'), 'utf8'));
const texte = (x: unknown): string => JSON.stringify(x);

describe('LV drucken: Optionen', () => {
  it('Titel, Umfang, LG-Auswahl, Leer-LV, Seitennummer', () => {
    const l = lv();
    for (const lg of l.leistungsgruppen) for (const u of lg.ulgs) for (const g of u.grundtexte) for (const p of g.positionen) { p.einheitspreis = '10'; p.prognoseMenge = '99'; }
    const d = buildPdfDefinition(l, { titel: 'Angebot', lgs: ['03'], umfang: 'ohne-zusammenstellung', deckblatt: false, inhaltsverzeichnis: false, ersteSeite: 5, mitPreisen: true, mengenbasis: 'prognose' });
    const t = texte(d.content);
    expect(t).toContain('Baugrube');
    expect(t).not.toContain('Baustellengemeinkosten');
    expect(t).not.toContain('Zusammenstellung');
    expect(t).toContain('99,00 m');
    expect(t).toContain('990,00');
    expect((d.footer as (a: number, b: number) => { columns: { text: string }[] })(1, 2).columns.map((c) => c.text)).toEqual(['Angebot / EUR', 'Seite 5 von 6']);
    const leer = texte(buildPdfDefinition(l, { leer: true, mitPreisen: true, deckblatt: false }).content);
    expect(leer).toContain('.......... m');
    expect(leer).not.toContain('EP: 10,00');
  });
  it('nur Zusammenstellung', () => {
    const t = texte(buildPdfDefinition(lv(), { umfang: 'nur-zusammenstellung', deckblatt: false }).content);
    expect(t).toContain('Zusammenstellung');
    expect(t).not.toContain('Pfahl 0-15m');
  });
});
