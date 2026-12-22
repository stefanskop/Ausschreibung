import { useEffect, useMemo, useState } from 'react';
import {
  formatDecimal, neueVergabeeinheit, normalizeDecimal, VERGABEEINHEIT_STATUS, vergabeeinheitenStand, vergebbareLgs,
  type Leistungsverzeichnis, type Vergabeeinheit, type VergabeeinheitenStand,
} from '@ausschreibung/core';
import { api } from './api';

interface Props {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  sichern: () => Promise<number | null>;
  meldung: (text: string, fehler?: boolean) => void;
  onOpen?: (id: string) => void;
}

const zahl = (v: string) => normalizeDecimal(v.trim().replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));

/** Vergabeeinheiten: Gesamt-LV nach Leistungsgruppen auf Pakete aufteilen, Budget und Vergabestand verfolgen */
export function Vergabeeinheiten({ lv, schreibrecht, mutate, sichern, meldung, onOpen }: Props) {
  // Stand der Paket-LVs und Aufträge kommt vom Server, die Aufteilung aus dem bearbeiteten LV
  const [server, setServer] = useState<VergabeeinheitenStand | null>(null);
  const [auswahl, setAuswahl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const laden = () => api.vergabeeinheiten(lv.id).then(setServer).catch((e) => meldung((e as Error).message, true));
  useEffect(() => { void laden(); }, [lv.id]);
  const lokal = useMemo(() => vergabeeinheitenStand(lv, []), [lv]);
  const zeilen = lokal.zeilen.map((z) => {
    const s = server?.zeilen.find((x) => x.einheit.id === z.einheit.id);
    if (!s || s.status === 'geplant') return z;
    return { ...s, einheit: z.einheit, rest: z.einheit.budget ? (Number(z.einheit.budget) - Number(s.vergeben) - Number(s.offen)).toFixed(2) : undefined };
  });
  const summe = (f: (z: (typeof zeilen)[number]) => string | undefined) => zeilen.reduce((s, z) => s + Number(f(z) ?? 0), 0).toFixed(2);
  const lgs = useMemo(() => vergebbareLgs(lv).map((nr) => ({ nr, titel: lv.leistungsgruppen.find((l) => l.nr === nr)?.ueberschrift ?? '' })), [lv]);
  const aendern = (id: string, fn: (e: Vergabeeinheit) => void) => mutate((d) => { const e = d.vergabeeinheiten?.find((x) => x.id === id); if (e) fn(e); });
  const aktiv = zeilen.find((z) => z.einheit.id === auswahl);

  const ausschreiben = async (e: Vergabeeinheit) => {
    setBusy(true);
    try {
      if ((await sichern()) === null) return;
      const s = await api.vergabeeinheitAusschreiben(lv.id, e.id);
      meldung(`Ausschreibungs-LV „${s.lv.kenndaten.lvBezeichnung}“ erstellt.`);
      await laden();
      if (onOpen && confirm('Ausschreibungs-LV jetzt öffnen?')) onOpen(s.lv.id);
    } catch (x) { meldung((x as Error).message, true); } finally { setBusy(false); }
  };

  if (lv.vergabeeinheit) {
    return <main className="pad"><p>Dieses LV ist selbst eine Vergabeeinheit. Die Übersicht steht im Gesamt-LV. {onOpen && <button className="btn small" onClick={() => onOpen(lv.vergabeeinheit!.gesamtLvId)}>Gesamt-LV öffnen</button>}</p></main>;
  }

  return (
    <main className="pad vergabeeinheiten">
      <section>
        <h3>Vergabeeinheiten</h3>
        <p className="muted small">Teilen Sie das Gesamt-LV nach Leistungsgruppen auf Pakete auf. Je Paket entsteht ein eigenes Ausschreibungs-LV, in dem Sie Bieter, Angebote und Auftrag führen. Beträge netto.</p>
        <div className="tabelle-breit"><table className="grid ve-tabelle">
          <thead><tr><th>Nr.</th><th>Bezeichnung</th><th>LG</th><th>KG</th><th>Vergabetermin</th><th className="num">Budget</th><th className="num">Kostenberechnung</th><th className="num">Vergabesumme</th><th className="num">Rest</th><th className="num">Abgerechnet</th><th>Stand</th><th /></tr></thead>
          <tbody>
            {zeilen.map((z) => {
              const e = z.einheit;
              return (
                <tr key={e.id} className={auswahl === e.id ? 'sel' : ''}>
                  <td><input className="w6" disabled={!schreibrecht} aria-label="Nummer" defaultValue={e.nr} onBlur={(x) => aendern(e.id, (t) => { t.nr = x.target.value.trim() || t.nr; })} /></td>
                  <td><input className="w12" disabled={!schreibrecht} aria-label={`Bezeichnung ${e.nr}`} placeholder="z.B. Baumeisterarbeiten" defaultValue={e.bezeichnung} onBlur={(x) => aendern(e.id, (t) => { t.bezeichnung = x.target.value.trim(); })} /></td>
                  <td><button className="btn small" disabled={!!z.lvId || !schreibrecht} title={z.lvId ? 'Das Ausschreibungs-LV ist schon erstellt' : 'Leistungsgruppen zuordnen'} onClick={() => setAuswahl(auswahl === e.id ? null : e.id)}>{e.lgs.length ? e.lgs.join(', ') : 'zuordnen …'}</button></td>
                  <td><input className="w4" disabled={!schreibrecht} aria-label={`Kostengruppe ${e.nr}`} placeholder={lv.kostengruppe ?? ''} defaultValue={e.kostengruppe ?? ''} onBlur={(x) => aendern(e.id, (t) => { t.kostengruppe = x.target.value.trim() || undefined; })} /></td>
                  <td><input type="date" disabled={!schreibrecht} aria-label={`Vergabetermin ${e.nr}`} value={e.termin ?? ''} onChange={(x) => aendern(e.id, (t) => { t.termin = x.target.value || undefined; })} /></td>
                  <td className="num"><input key={e.budget} className="num w8" disabled={!schreibrecht} aria-label={`Budget ${e.nr}`} defaultValue={e.budget ? formatDecimal(e.budget) : ''} onBlur={(x) => aendern(e.id, (t) => { t.budget = zahl(x.target.value); })} /></td>
                  <td className="num">{formatDecimal(z.berechnet)}</td>
                  <td className="num">{Number(z.vergeben) ? formatDecimal(z.vergeben) : ''}{z.bestesAngebot && <div className="muted small" title="Günstigstes gewertetes Angebot">{z.bestesAngebot.name}: {formatDecimal(z.bestesAngebot.netto)}</div>}{Number(z.nachtraege) !== 0 && <div className="muted small">davon Nachträge {formatDecimal(z.nachtraege)}</div>}</td>
                  <td className={`num ${Number(z.rest) < 0 ? 'ueberschritten' : ''}`} title="Budget − Vergabesumme − Kostenberechnung noch nicht vergebener Leistungsgruppen">{z.rest !== undefined ? formatDecimal(z.rest) : ''}</td>
                  <td className="num">{Number(z.abgerechnet) ? formatDecimal(z.abgerechnet) : ''}</td>
                  <td className="small">{VERGABEEINHEIT_STATUS[z.status]}{z.auftraege.map((a) => <div key={a.lvId}><button className="link" onClick={() => onOpen?.(a.lvId)}>{a.bezeichnung}</button></div>)}</td>
                  <td className="nowrap">
                    {z.lvId ? <button className="btn small" onClick={() => onOpen?.(z.lvId!)}>LV öffnen</button>
                      : schreibrecht && z.status === 'geplant' && <button className="btn small primary" disabled={busy || !e.lgs.length} onClick={() => ausschreiben(e)}>Ausschreiben</button>}{' '}
                    {schreibrecht && z.status === 'geplant' && <button className="btn small danger" onClick={() => { if (confirm(`Vergabeeinheit ${e.nr} löschen?`)) mutate((d) => { d.vergabeeinheiten = d.vergabeeinheiten?.filter((x) => x.id !== e.id); }); }}>Löschen</button>}
                  </td>
                </tr>
              );
            })}
            {!zeilen.length && <tr><td colSpan={12} className="muted">Noch keine Vergabeeinheiten angelegt.</td></tr>}
            {zeilen.length > 0 && <tr className="sum"><td colSpan={5}>Summe</td><td className="num">{formatDecimal(summe((z) => z.einheit.budget))}</td><td className="num">{formatDecimal(summe((z) => z.berechnet))}</td><td className="num">{formatDecimal(summe((z) => z.vergeben))}</td><td className="num">{formatDecimal(summe((z) => z.rest))}</td><td className="num">{formatDecimal(summe((z) => z.abgerechnet))}</td><td colSpan={2} /></tr>}
          </tbody>
        </table></div>
        {aktiv && (
          <div className="ve-lgs">
            <h4>Leistungsgruppen für {aktiv.einheit.nr} {aktiv.einheit.bezeichnung}</h4>
            {lgs.map((l) => {
              const andere = (lv.vergabeeinheiten ?? []).filter((x) => x.id !== aktiv.einheit.id && x.lgs.includes(l.nr));
              return (
                <div key={l.nr}><label className="inline"><input type="checkbox" checked={aktiv.einheit.lgs.includes(l.nr)} disabled={andere.length > 0 && !aktiv.einheit.lgs.includes(l.nr)}
                  onChange={(e) => aendern(aktiv.einheit.id, (t) => { t.lgs = e.target.checked ? [...t.lgs, l.nr].sort() : t.lgs.filter((x) => x !== l.nr); })} /> {l.nr} {l.titel}{andere.length > 0 && <span className="muted small"> (in {andere.map((x) => x.nr).join(', ')})</span>}</label></div>
              );
            })}
          </div>
        )}
        {schreibrecht && (
          <div className="row center">
            <button className="btn small primary" onClick={() => { const n = neueVergabeeinheit(lv); if (mutate((d) => { (d.vergabeeinheiten ??= []).push(n); })) setAuswahl(n.id); }}>+ Vergabeeinheit</button>
            <button className="btn small" disabled={!lokal.ohneEinheit.length} title="Für jede noch nicht zugeordnete Leistungsgruppe eine eigene Vergabeeinheit anlegen" onClick={() => mutate((d) => { for (const o of lokal.ohneEinheit) (d.vergabeeinheiten ??= []).push(neueVergabeeinheit(d, o.ueberschrift, [o.lg])); })}>Je offener LG eine Vergabeeinheit</button>
            <button className="btn small" disabled={!zeilen.some((z) => !z.einheit.budget && Number(z.berechnet))} title="Fehlende Budgets mit der Summe der geschätzten Preise füllen" onClick={() => mutate((d) => { for (const z of zeilen) { const t = d.vergabeeinheiten?.find((x) => x.id === z.einheit.id); if (t && !t.budget && Number(z.berechnet)) t.budget = z.berechnet; } })}>Fehlende Budgets aus Kostenberechnung</button>
          </div>
        )}
        {lokal.ohneEinheit.length > 0 && zeilen.length > 0 && <p className="warn small">Noch keiner Vergabeeinheit zugeordnet: {lokal.ohneEinheit.map((o) => `LG ${o.lg} ${o.ueberschrift}`.trim() + (Number(o.summe) ? ` (${formatDecimal(o.summe)})` : '')).join(', ')}</p>}
        {lokal.doppelt.length > 0 && <p className="error small">In mehreren Vergabeeinheiten: LG {lokal.doppelt.join(', ')}</p>}
        {!!server?.uebergreifend.length && <p className="warn small">Aufträge aus dem Gesamt-LV, die nicht zu einer Vergabeeinheit passen: {server.uebergreifend.map((u) => `${u.bezeichnung} (${formatDecimal(u.summe)})`).join(', ')}</p>}
      </section>
    </main>
  );
}
