import { useEffect, useMemo, useState } from 'react';
import { formatDecimal, leereVergabe, teilvergabe, vergebbareLgs, type Leistungsverzeichnis } from '@ausschreibung/core';
import { api, type LvSummary } from './api';

interface Props {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  sichern: () => Promise<number | null>;
  meldung: (text: string, fehler?: boolean) => void;
  onOpen?: (id: string) => void;
}

/** Teilvergabe: je Leistungsgruppe einen Bieter wählen und je Bieter ein Auftrags-LV erstellen */
export function Teilvergabe({ lv, schreibrecht, mutate, sichern, meldung, onOpen }: Props) {
  const [offen, setOffen] = useState(!!lv.vergabe?.teilvergabe);
  const [erteilt, setErteilt] = useState<LvSummary[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const laden = () => api.list().then((l) => setErteilt(l.filter((x) => x.art === 'angebots-lv' && x.ausschreibungId === lv.id))).catch(() => setErteilt([]));
  useEffect(() => { if (offen) void laden(); }, [lv.id, offen]);
  const auftragFuer = (lg: string) => erteilt.find((x) => !x.auftragLgs || x.auftragLgs.includes(lg));
  const t = useMemo(() => {
    if (!offen) return undefined;
    // Bereits beauftragte Leistungsgruppen zeigen den tatsächlichen Auftragnehmer
    const beauftragt = Object.fromEntries(vergebbareLgs(lv).flatMap((lg) => { const b = auftragFuer(lg)?.auftragBieterId; return b ? [[lg, b]] : []; }));
    return teilvergabe(lv, { ...lv.vergabe?.teilvergabe, ...beauftragt });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lv, offen, erteilt]);

  const setzen = (lg: string, bieterId: string) => mutate((d) => {
    d.vergabe ??= leereVergabe();
    // Beim ersten Eingriff die ganze Vorgabe festhalten, damit spätere Angebote die Auswahl nicht verschieben
    d.vergabe.teilvergabe ??= Object.fromEntries(t!.lgs.map((l) => [l.lg, l.bieterId ?? '']));
    d.vergabe.teilvergabe[lg] = bieterId;
  });

  const erstellen = async (bieterId: string, name: string, lgs: string[]) => {
    setBusy(bieterId);
    try {
      if ((await sichern()) === null) return;
      const s = await api.auftrag(lv.id, bieterId, lgs);
      meldung(`Auftrags-LV für ${name} mit LG ${lgs.join(', ')} erstellt.`);
      await laden();
      if (onOpen && confirm('Auftrags-LV jetzt öffnen?')) onOpen(s.lv.id);
    } catch (e) { meldung((e as Error).message, true); } finally { setBusy(null); }
  };

  return (
    <section className="teilvergabe">
      <h3>Teilvergabe <button className="btn small" onClick={() => setOffen(!offen)}>{offen ? 'Schließen' : 'Nach Leistungsgruppen vergeben …'}</button></h3>
      {t && <>
        <p className="muted small">Je Leistungsgruppe wählen Sie einen Bieter, je Bieter entsteht ein eigenes Auftrags-LV. Vorgeschlagen ist das günstigste vollständige Angebot, netto nach allen Nachlässen.</p>
        <table className="grid">
          <thead><tr><th>LG</th><th>Bezeichnung</th><th>Auftragnehmer</th><th className="num">Netto</th><th className="num">Mehr als günstigstes</th><th>Stand</th></tr></thead>
          <tbody>
            {t.lgs.map((l) => {
              const g = l.angebote.find((a) => a.bieterId === l.bieterId);
              const auftrag = auftragFuer(l.lg);
              const mehr = g && l.angebote[0] ? Number(g.netto) - Number(l.angebote[0].netto) : 0;
              return (
                <tr key={l.lg}>
                  <td className="mono">{l.lg}</td>
                  <td>{l.ueberschrift}</td>
                  <td>
                    <select disabled={!schreibrecht || !!auftrag} aria-label={`Auftragnehmer LG ${l.lg}`} value={l.bieterId ?? ''} onChange={(e) => setzen(l.lg, e.target.value)}>
                      <option value="">{l.angebote.length ? 'nicht vergeben' : 'kein vollständiges Angebot'}</option>
                      {l.angebote.map((a) => <option key={a.bieterId} value={a.bieterId}>{a.rang}. {a.name} – {formatDecimal(a.netto)} EUR</option>)}
                    </select>
                  </td>
                  <td className="num">{g ? formatDecimal(g.netto) : ''}</td>
                  <td className="num">{mehr > 0 ? formatDecimal(mehr.toFixed(2)) : ''}</td>
                  <td>{auftrag ? <button className="link" title="Auftrags-LV öffnen" onClick={() => onOpen?.(auftrag.id)}>beauftragt: {auftrag.lvBezeichnung}</button> : <span className="muted">offen</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <table className="grid">
          <thead><tr><th>Auftragnehmer</th><th>Leistungsgruppen</th><th className="num">Summe</th><th className="num">Nachlass</th><th className="num">Netto</th><th /></tr></thead>
          <tbody>
            {t.auftraege.map((a) => {
              const neu = a.lgs.filter((lg) => !auftragFuer(lg));
              return (
                <tr key={a.bieterId}>
                  <td><strong>{a.name}</strong>{a.nachlassAufGesamtLv && a.lgs.length < t.lgs.length && <div className="warn small">Nachlass gilt laut Angebot für das ganze LV. Bitte klären, ob er auch für die Teilvergabe gilt.</div>}</td>
                  <td className="mono">{a.lgs.join(', ')}</td>
                  <td className="num">{formatDecimal(a.summe)}</td><td className="num">{formatDecimal(a.nachlass)}</td><td className="num">{formatDecimal(a.netto)}</td>
                  <td className="nowrap">{schreibrecht && (neu.length
                    ? <button className="btn small primary" disabled={busy !== null} onClick={() => erstellen(a.bieterId, a.name, neu)}>{busy === a.bieterId ? 'Erstelle …' : `Auftrags-LV für LG ${neu.join(', ')}`}</button>
                    : <span className="muted small">alle beauftragt</span>)}</td>
                </tr>
              );
            })}
            <tr className="sum"><td colSpan={4}>Teilvergabe gesamt{t.offen.length ? ` (ohne LG ${t.offen.join(', ')})` : ''}</td><td className="num">{formatDecimal(t.netto)}</td><td /></tr>
            {t.gesamt && <tr><td colSpan={4}>Zum Vergleich: alles an {t.gesamt.name}</td><td className="num">{formatDecimal(t.gesamt.netto)}</td><td className={Number(t.differenz) < 0 ? 'gut' : ''}>{Number(t.differenz) === 0 ? 'gleich hoch' : `Teilvergabe ${formatDecimal(t.differenz!.replace('-', ''))} EUR ${Number(t.differenz) < 0 ? 'günstiger' : 'teurer'}`}</td></tr>}
          </tbody>
        </table>
        {lv.vergabe?.teilvergabe && schreibrecht && <button className="btn small" onClick={() => mutate((d) => { delete d.vergabe!.teilvergabe; })}>Auswahl auf günstigste Angebote zurücksetzen</button>}
      </>}
    </section>
  );
}
