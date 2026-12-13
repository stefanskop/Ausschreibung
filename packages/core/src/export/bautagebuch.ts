/**
 * Bautagebuch als PDF: je Tag ein Block mit Wetter, Arbeitszeit, Personal,
 * Geräten, Leistungen, Vorkommnissen; am Ende eine Auswertung.
 */
import { bautagebuchAuswerten, type Bautagebuch } from '../bautagebuch.js';
import { pdfAusDefinition } from './pdf.js';

const TAGE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const datum = (iso: string) => `${TAGE[new Date(`${iso}T00:00:00Z`).getUTCDay()]}, ${iso.split('-').reverse().join('.')}`;

export async function exportBautagebuchPdf(tb: Bautagebuch, titel: string, opts: { von?: string; bis?: string } = {}): Promise<Buffer> {
  const tage = tb.eintraege.filter((e) => (!opts.von || e.datum >= opts.von) && (!opts.bis || e.datum <= opts.bis)).sort((a, b) => a.datum.localeCompare(b.datum));
  const content: unknown[] = [
    { text: 'Bautagebuch', fontSize: 18, bold: true },
    { text: titel, fontSize: 11, margin: [0, 2, 0, 4] },
    { text: tage.length ? `${tage[0]!.datum.split('-').reverse().join('.')} bis ${tage.at(-1)!.datum.split('-').reverse().join('.')} · ${tage.length} Tage` : 'Keine Einträge', color: '#4b5563', margin: [0, 0, 0, 12] },
  ];
  const feld = (label: string, text?: string) => (text?.trim() ? [{ text: label, color: '#4b5563' }, { text }] : null);
  for (const t of tage) {
    const pers = t.personal.filter((p) => p.firma.trim() || p.anzahl);
    const summe = pers.reduce((s, p) => s + (Number(p.anzahl) || 0), 0);
    const zeilen = [
      feld('Wetter', [t.wetter, t.temperaturMin || t.temperaturMax ? `${t.temperaturMin ?? '?'} bis ${t.temperaturMax ?? '?'} °C` : ''].filter(Boolean).join(', ')),
      feld('Arbeitszeit', t.arbeitszeitVon || t.arbeitszeitBis ? `${t.arbeitszeitVon ?? ''} – ${t.arbeitszeitBis ?? ''} Uhr` : undefined),
      pers.length ? [{ text: 'Personal', color: '#4b5563' }, { text: `${pers.map((p) => `${p.firma}: ${p.anzahl}${p.anmerkung ? ` (${p.anmerkung})` : ''}`).join(' · ')} – gesamt ${summe}` }] : null,
      feld('Geräte', t.geraete),
      feld('Ausgeführte Leistungen', t.leistungen),
      t.vorkommnisse?.trim() || t.behinderung ? [{ text: t.behinderung ? 'Behinderung / Vorkommnisse' : 'Vorkommnisse', color: t.behinderung ? '#b91c1c' : '#4b5563', bold: !!t.behinderung }, { text: t.vorkommnisse ?? '' }] : null,
      feld('Besuche', t.besuche),
      feld('Lieferungen', t.lieferungen),
    ].filter(Boolean) as unknown[][];
    content.push({
      unbreakable: zeilen.length < 8,
      stack: [
        {
          columns: [
            { text: datum(t.datum), bold: true, fontSize: 11 },
            { text: [t.verfasser ? `Verfasser: ${t.verfasser}` : '', t.abgeschlossenAm ? ` · abgeschlossen ${t.abgeschlossenAm.slice(0, 10).split('-').reverse().join('.')}` : ' · Entwurf'].join(''), alignment: 'right', color: '#6b7280', fontSize: 8 },
          ],
          margin: [0, 8, 0, 4],
        },
        { table: { widths: [110, '*'], body: zeilen.length ? zeilen : [[{ text: 'keine Angaben', italics: true, colSpan: 2 }, {}]] }, layout: { hLineWidth: () => 0.3, vLineWidth: () => 0, hLineColor: () => '#e5e7eb', paddingTop: () => 2, paddingBottom: () => 2 } },
      ],
    });
  }
  if (tage.length) {
    const a = bautagebuchAuswerten({ eintraege: tage });
    content.push({ text: 'Auswertung', fontSize: 13, bold: true, margin: [0, 18, 0, 6], pageBreak: tage.length > 3 ? 'before' : undefined });
    content.push({
      table: {
        widths: [180, 80, 80],
        body: [
          [{ text: 'Firma / Gewerk', bold: true }, { text: 'Personentage', bold: true, alignment: 'right' }, { text: 'Tage', bold: true, alignment: 'right' }],
          ...a.jeFirma.map((f) => [f.firma, { text: String(f.personentage), alignment: 'right' }, { text: String(f.tage), alignment: 'right' }]),
          [{ text: 'Gesamt', bold: true }, { text: String(a.personentage), alignment: 'right', bold: true }, { text: String(a.tage), alignment: 'right', bold: true }],
        ],
      },
      layout: 'lightHorizontalLines',
    });
    content.push({ text: `Behinderungstage: ${a.behinderungstage.length ? a.behinderungstage.map((d) => d.split('-').reverse().join('.')).join(', ') : 'keine'}`, margin: [0, 8, 0, 0] });
    content.push({ text: `Schlechtwettertage: ${a.schlechtwettertage.length ? a.schlechtwettertage.map((d) => d.split('-').reverse().join('.')).join(', ') : 'keine'}` });
  }
  return pdfAusDefinition({
    pageSize: 'A4',
    pageMargins: [45, 45, 45, 45],
    footer: (c: number, n: number) => ({ text: `Bautagebuch ${titel} – Seite ${c} von ${n}`, alignment: 'right', fontSize: 8, margin: [45, 15, 45, 0] }),
    content,
    defaultStyle: { font: 'Roboto', fontSize: 9 },
  });
}
