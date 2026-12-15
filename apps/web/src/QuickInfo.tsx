import { useMemo } from 'react';
import {
  abrechnungsstand, formatDecimal, lvTabelle, preisspiegel, zusammenstellung,
  type Leistungsverzeichnis,
} from '@ausschreibung/core';

export type QuickInfoBereich = 'ausschreiben' | 'abrechnen' | 'verwalten';

interface Props {
  lv: Leistungsverzeichnis;
  bereich: QuickInfoBereich;
  dirty: boolean;
  version?: number;
  /** Sprungziele für die Kacheln */
  aktionen: { text: string; onClick: () => void }[];
}

const eur = (v?: string) => (v === undefined ? '–' : `${formatDecimal(v, 2)} EUR`);
const ART: Record<string, string> = { 'ausschreibungs-lv': 'Ausschreibungs-LV', 'angebots-lv': 'Angebots-/Auftrags-LV', leistungsbuch: 'Leistungsbuch' };

/** Quick Info je Arbeitsbereich: Kennzahlen auf einen Blick und die häufigsten nächsten Schritte. */
export function QuickInfo({ lv, bereich, dirty, version, aktionen }: Props) {
  const daten = useMemo(() => {
    const z = lvTabelle(lv);
    const pos = z.filter((x) => x.art === 'pos');
    const mitMenge = pos.filter((x) => x.einheit !== undefined);
    return {
      lgs: z.filter((x) => x.art === 'lg').length,
      ulgs: z.filter((x) => x.art === 'ulg').length,
      positionen: mitMenge.length,
      texte: pos.length - mitMenge.length,
      zPos: pos.filter((x) => x.h === 'Z').length,
      eventual: pos.filter((x) => x.p === 'E').length,
      wahl: pos.filter((x) => x.p === 'W').length,
      ohneMenge: mitMenge.filter((x) => !x.menge || Number(x.menge) === 0).length,
      ohnePreis: mitMenge.filter((x) => !x.ausser && (!x.ep || Number(x.ep) === 0)).length,
      prognose: mitMenge.filter((x) => x.pos?.prognoseMenge !== undefined).length,
      markiert: pos.filter((x) => x.m).length,
    };
  }, [lv]);
  const summen = useMemo(() => (lv.art === 'leistungsbuch' ? undefined : zusammenstellung(lv)), [lv]);
  const spiegel = useMemo(() => (bereich === 'ausschreiben' && lv.vergabe?.angebote.length ? preisspiegel(lv) : undefined), [lv, bereich]);
  const stand = useMemo(() => (bereich === 'abrechnen' && lv.art === 'angebots-lv' ? abrechnungsstand(lv) : undefined), [lv, bereich]);
  const k = lv.kenndaten;
  const zeile = (t: string, w: React.ReactNode) => <tr><th>{t}</th><td>{w}</td></tr>;

  return (
    <div className="quickinfo">
      <h2>Quick Info · {bereich === 'ausschreiben' ? 'Ausschreiben' : bereich === 'abrechnen' ? 'Abrechnen' : 'Verwalten'}</h2>
      <div className="qi-kacheln">
        <section className="qi-karte">
          <h3>Projekt und LV</h3>
          <table><tbody>
            {zeile('Vorhaben', k.vorhaben ?? '–')}
            {zeile('LV', `${k.lvCode ?? ''} ${k.lvBezeichnung ?? ''}`.trim() || '–')}
            {zeile('Art', ART[lv.art] ?? lv.art)}
            {zeile('Stand', `${dirty ? 'ungespeicherte Änderungen' : 'gespeichert'}${version ? ` · Version ${version}` : ''}`)}
          </tbody></table>
        </section>

        {bereich !== 'abrechnen' && (
          <section className="qi-karte">
            <h3>Gliederung</h3>
            <table><tbody>
              {zeile('Leistungsgruppen', daten.lgs)}
              {zeile('Unterleistungsgruppen', daten.ulgs)}
              {zeile('Positionen', daten.positionen)}
              {zeile('Textpositionen', daten.texte)}
              {zeile('Frei formuliert (Z)', daten.zPos)}
              {zeile('Eventual / Wahl', `${daten.eventual} / ${daten.wahl}`)}
            </tbody></table>
          </section>
        )}

        {bereich === 'ausschreiben' && (
          <section className="qi-karte">
            <h3>Status</h3>
            <table><tbody>
              {zeile('Positionen ohne Menge', <span className={daten.ohneMenge ? 'warn-text' : ''}>{daten.ohneMenge}</span>)}
              {lv.art !== 'leistungsbuch' && zeile('Positionen ohne Preis', daten.ohnePreis)}
              {zeile('Mit Prognosemenge', daten.prognose)}
              {zeile('Markierte Positionen', daten.markiert)}
              {summen && zeile('LV-Summe netto', <strong>{eur(summen.leistungssumme)}</strong>)}
              {summen && Number(summen.nachlassBetrag) ? zeile('nach Nachlass', eur(summen.gesamtpreisNetto)) : null}
            </tbody></table>
          </section>
        )}

        {bereich === 'ausschreiben' && lv.art === 'ausschreibungs-lv' && (
          <section className="qi-karte">
            <h3>Preisvergleich</h3>
            {spiegel ? (
              <table><tbody>
                {zeile('Bieter / Angebote', `${lv.vergabe?.bieter.length ?? 0} / ${lv.vergabe?.angebote.length ?? 0}`)}
                {spiegel.bieter.filter((b) => b.rang !== undefined).sort((a, b) => a.rang! - b.rang!).slice(0, 3).map((b) => zeile(`${b.rang}. ${b.name}`, eur(b.netto)))}
              </tbody></table>
            ) : <p className="muted">Noch keine Angebote erfasst.</p>}
          </section>
        )}

        {stand && (
          <>
            <section className="qi-karte">
              <h3>Auftrag</h3>
              <table><tbody>
                {zeile('Auftragssumme netto', <strong>{eur(stand.auftragssumme)}</strong>)}
                {zeile('davon Nachträge', eur(stand.nachtraegeBeauftragt))}
                {zeile('Abgerechnet', `${formatDecimal(stand.abgerechnetProzent, 1)} %`)}
              </tbody></table>
            </section>
            <section className="qi-karte">
              <h3>Aufmaß und Rechnungen</h3>
              <table><tbody>
                {zeile('Aufmaßblätter', lv.abrechnung?.aufmassblaetter?.length ?? 0)}
                {zeile('Rechnungen', stand.rechnungen.length)}
                {stand.rechnungen.length > 0 && zeile(`Letzte: ${stand.rechnungen.at(-1)!.nr}. ${stand.rechnungen.at(-1)!.art === 'schluss' ? 'Schlussrechnung' : 'Teilrechnung'}`, eur(stand.rechnungen.at(-1)!.gesamtleistung))}
                {zeile('Regieberichte', lv.abrechnung?.regie.length ?? 0)}
                {zeile('Nachträge', lv.abrechnung?.nachtraege.length ?? 0)}
              </tbody></table>
            </section>
          </>
        )}
      </div>
      {aktionen.length > 0 && (
        <div className="qi-aktionen">
          {aktionen.map((a) => <button key={a.text} className="btn" onClick={a.onClick}>{a.text}</button>)}
        </div>
      )}
    </div>
  );
}
