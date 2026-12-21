import { useEffect, useState } from 'react';
import { angebotssumme, formatDecimal, type Leistungsverzeichnis } from '@ausschreibung/core';
import { api, type LvSummary } from './api';

/**
 * Abrechnen im Ausschreibungs-LV: abgerechnet wird im Auftrags-LV. Statt gesperrter Einträge erklärt diese Seite den
 * Ablauf und erstellt das Auftrags-LV direkt (mit den Preisen eines Bieters oder den Preisen dieses LV) bzw. öffnet
 * ein vorhandenes Auftrags-LV desselben Bauvorhabens im gewählten Abrechnungsfenster.
 */
export function AbrechnenHinweis({ lv, stadien, ziel, zielText, schreibrecht, speichern, onOpen, meldung }: {
  lv: Leistungsverzeichnis;
  stadien: LvSummary[];
  /** Eintrag der Aufgabenleiste, der im Auftrags-LV ausgeführt wird (z.B. „verzeichnis“) */
  ziel: string;
  zielText: string;
  schreibrecht: boolean;
  speichern: () => Promise<boolean>;
  onOpen?: (id: string, start?: string) => void;
  meldung: (text: string, fehler?: boolean) => void;
}) {
  const v = lv.vergabe;
  const mitAngebot = (v?.bieter ?? []).filter((b) => v?.angebote.some((a) => a.bieterId === b.id));
  const vorschlag = v?.vorschlagBieterId && mitAngebot.some((b) => b.id === v.vorschlagBieterId) ? v.vorschlagBieterId : mitAngebot[0]?.id;
  const [bieter, setBieter] = useState<string>(vorschlag ?? '');
  const [laeuft, setLaeuft] = useState(false);
  // Auftrags-LVs dieses Ausschreibungs-LV (auch ohne Bauvorhaben) und weitere Angebots-LVs desselben Bauvorhabens
  const [eigene, setEigene] = useState<LvSummary[]>([]);
  useEffect(() => { api.list().then((l) => setEigene(l.filter((x) => x.art === 'angebots-lv' && x.ausschreibungId === lv.id))).catch(() => {}); }, [lv.id]);
  const auftraege = [...eigene, ...stadien.filter((x) => x.art === 'angebots-lv' && !eigene.some((y) => y.id === x.id))];

  const erstellen = async () => {
    setLaeuft(true);
    try {
      if (!(await speichern())) return;
      const s = await api.auftrag(lv.id, bieter || undefined);
      meldung(`Auftrags-LV „${s.lv.kenndaten.lvBezeichnung}“ erstellt.`);
      onOpen?.(s.lv.id, ziel);
    } catch (e) {
      meldung((e as Error).message, true);
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <main className="pad abrechnen-hinweis">
      <h3>Abrechnen – {zielText}</h3>
      <p>
        Dieses Leistungsverzeichnis ist ein <b>Ausschreibungs-LV</b>. Aufmaßblätter, Summenblätter und Rechnungen werden im <b>Auftrags-LV</b> erfasst,
        damit die Ausschreibung (Bieterpreise, Preisspiegel, Vergabe) unverändert bleibt.
      </p>
      {auftraege.length > 0 && (
        <section>
          <h4>Vorhandene Auftrags-LVs dieses Bauvorhabens</h4>
          <table className="grid">
            <thead><tr><th>LV-Code</th><th>Bezeichnung</th><th>geändert</th><th /></tr></thead>
            <tbody>
              {auftraege.map((x) => (
                <tr key={x.id}>
                  <td className="mono">{x.lvCode}</td><td>{x.lvBezeichnung}</td><td className="small">{new Date(x.geaendertAm).toLocaleString('de-AT')}</td>
                  <td><button className="btn small primary" disabled={!onOpen} onClick={() => onOpen?.(x.id, ziel)}>Öffnen: {zielText}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <section>
        <h4>{auftraege.length ? 'Weiteres Auftrags-LV erstellen' : 'Auftrags-LV erstellen'}</h4>
        <div className="row center wrap">
          <label className="inline">Preise
            <select value={bieter} onChange={(e) => setBieter(e.target.value)} aria-label="Preise für das Auftrags-LV">
              {mitAngebot.map((b) => <option key={b.id} value={b.id}>Bieter {b.name} – {formatDecimal(angebotssumme(lv, v!.angebote.find((a) => a.bieterId === b.id)!))} EUR</option>)}
              <option value="">ohne Bieter – Einheitspreise dieses LV übernehmen</option>
            </select>
          </label>
          <button className="btn primary" disabled={!schreibrecht || laeuft} onClick={() => void erstellen()}>Auftrags-LV erstellen und {zielText} öffnen</button>
        </div>
        <p className="muted small">
          Das Auftrags-LV ist eine Kopie dieses LV {bieter ? 'mit den Einheitspreisen und dem Nachlass des gewählten Bieters' : 'mit den hier eingetragenen Einheitspreisen (z.B. bei Direktvergabe)'}.
          Es erscheint unter „Projektstadien“ und in der Projektverwaltung; ein Angebots-LV eines Auftragnehmers kann alternativ über „A2063 LV einlesen“ übernommen werden.
        </p>
        {!schreibrecht && <p className="warn small">Zum Erstellen fehlt das Schreibrecht.</p>}
      </section>
    </main>
  );
}
