import { useMemo, useRef, useState } from 'react';
import {
  betrag, DIREKTFAKTURA_QUELLEN, direktfakturaErlaubt, direktfakturaNull, direktfakturaUebernehmen, direktfakturaZeilen, formatDecimal,
  kurzansicht, normalizeDecimal, type DirektfakturaQuelle, type DirektfakturaSpalte, type Leistungsverzeichnis,
} from '@ausschreibung/core';

/**
 * Bearbeiten → Abrechnung → Direktfaktura wie im Original: AR- und Korrekturmengen je Position direkt erfassen.
 * F2 sucht eine Position, F5 setzt die AR-Spalte im Bereich auf null, F6 übernimmt LV-, AR-, Korrektur- oder Prognosemengen.
 */
const T = ({ t, i }: { t: string; i: number }) => <>{t.slice(0, i)}<u>{t[i]}</u>{t.slice(i + 1)}</>;
const dez = (v?: string, d = 3) => (v === undefined || v === '' ? '' : formatDecimal(v, d));
const zahl = (v: string) => (v.trim() ? normalizeDecimal(v.trim().replace(/\./g, '').replace(',', '.')) ?? undefined : undefined);

export function DirektfakturaDialog({ lv, schreibrecht, mutate, meldung, onClose }: {
  lv: Leistungsverzeichnis; schreibrecht: boolean; mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  meldung: (text: string, fehler?: boolean) => void; onClose: () => void;
}) {
  const rechnungen = [...(lv.abrechnung?.rechnungen ?? [])].sort((a, b) => a.nr - b.nr);
  const [rid, setRid] = useState(rechnungen.at(-1)?.id ?? '');
  const [von, setVon] = useState('');
  const [bis, setBis] = useState('');
  const [auto, setAuto] = useState(true);
  const [summeStand, setSummeStand] = useState(0);
  const [popup, setPopup] = useState<'f6' | 'f2' | null>(null);
  const [quelle, setQuelle] = useState<DirektfakturaQuelle>('lv');
  const [ziel, setZiel] = useState<DirektfakturaSpalte>('ar');
  const [suche, setSuche] = useState('');
  const [ver, setVer] = useState(0);
  const tabelle = useRef<HTMLDivElement>(null);
  const r = rechnungen.find((x) => x.id === rid);
  const erlaubt = direktfakturaErlaubt(lv);
  const ro = !schreibrecht || !erlaubt.erlaubt;
  const zeilen = useMemo(() => (r ? direktfakturaZeilen(lv, r) : []), [lv, r]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const summe = useMemo(() => (r ? kurzansicht(lv, r) : undefined), auto ? [lv, r] : [summeStand, r?.id]);

  const inRechnung = (fn: (d: Leistungsverzeichnis, i: number) => void) => mutate((d) => {
    const i = d.abrechnung?.rechnungen.findIndex((x) => x.id === rid) ?? -1;
    if (i >= 0) fn(d, i);
  });
  const setzen = (key: string, feld: 'eingereicht' | 'geprueft', text: string) => inRechnung((d, i) => {
    const t = d.abrechnung!.rechnungen[i]!;
    const w = zahl(text);
    const m = t.mengen[key] ?? (t.mengen[key] = {});
    if (w === undefined) delete m[feld]; else m[feld] = w;
    if (feld === 'eingereicht') delete m.ausmass;
    if (m.eingereicht === undefined && m.geprueft === undefined && !m.ausmass?.length && !m.vermerk) delete t.mengen[key];
  });
  const f5 = () => {
    if (ro) return;
    let n = 0;
    try { inRechnung((d, i) => { n = direktfakturaNull(d, d.abrechnung!.rechnungen[i]!, 'ar', von, bis); }); } catch (e) { meldung((e as Error).message, true); return; }
    setVer(ver + 1);
    meldung(`AR-Menge bei ${n} Position(en) auf null gesetzt.`);
  };
  const f6 = () => {
    let n = 0;
    try { inRechnung((d, i) => { n = direktfakturaUebernehmen(d, d.abrechnung!.rechnungen[i]!, quelle, ziel, von, bis); }); } catch (e) { meldung((e as Error).message, true); return; }
    setVer(ver + 1); setPopup(null);
    meldung(`${DIREKTFAKTURA_QUELLEN[quelle]} bei ${n} Position(en) als ${ziel === 'ar' ? 'AR-Menge' : 'Korrekturmenge'} übernommen.`);
  };
  const f2 = () => {
    const s = suche.replace(/\s/g, '').toUpperCase();
    const i = zeilen.findIndex((z) => z.nr.toUpperCase().startsWith(s));
    if (i < 0) { meldung(`Position ${suche} nicht gefunden.`, true); return; }
    setPopup(null);
    setTimeout(() => tabelle.current?.querySelectorAll<HTMLInputElement>('input[data-ar]')[i]?.focus(), 0);
  };
  const tasten = (ev: React.KeyboardEvent) => {
    if (ev.key === 'Escape') { if (popup) setPopup(null); else onClose(); return; }
    if (ev.key === 'F5') { ev.preventDefault(); f5(); }
    if (ev.key === 'F6' && !ro) { ev.preventDefault(); setPopup('f6'); }
    if (ev.key === 'F2') { ev.preventDefault(); setPopup('f2'); }
  };

  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal df-dialog" role="dialog" aria-label="Direktfaktura" onKeyDown={tasten}>
        <header><strong>Direktfaktura</strong><button className="psd-x" aria-label="Schließen" onClick={onClose}>✕</button></header>
        {!rechnungen.length ? <div className="pad"><p className="muted">Noch keine Rechnung angelegt.</p></div> : <>
          {!erlaubt.erlaubt && <p className="warn small df-hinweis">{erlaubt.grund}</p>}
          <div className="df-kopf">
            <label>Rechnung<select aria-label="Rechnung" value={rid} onChange={(ev) => setRid(ev.target.value)}>
              {rechnungen.map((x) => <option key={x.id} value={x.id}>{x.art === 'schluss' ? 'Schlussrechnung' : `${x.nr}. Teilrechnung`}</option>)}
            </select></label>
            <label>Position von<input aria-label="Position von" value={von} onChange={(ev) => setVon(ev.target.value)} placeholder={zeilen[0]?.nr} /></label>
            <label>bis<input aria-label="Position bis" value={bis} onChange={(ev) => setBis(ev.target.value)} placeholder={zeilen.at(-1)?.nr} /></label>
            <label className="df-auto"><input type="checkbox" checked={auto} onChange={(ev) => setAuto(ev.target.checked)} /> <T t="Automatisch rechnen" i={0} /></label>
            {!auto && <button className="btn" onClick={() => setSummeStand(summeStand + 1)}><T t="Rechnen" i={0} /></button>}
            <span className="df-summe">Leistungssumme <strong aria-label="Leistungssumme">{summe ? formatDecimal(summe.summe, 2) : ''}</strong></span>
          </div>
          <div className="df-tabelle" ref={tabelle}>
            <table className="grid">
              <thead><tr><th>Pos.-Nr.</th><th>Kurztext</th><th>EH</th><th className="num">LV-Menge</th><th className="num">AR-Menge</th><th className="num">Korrekturmenge</th><th className="num">EP</th><th className="num">Betrag</th></tr></thead>
              <tbody>
                {zeilen.map((z) => {
                  const m = z.korrektur ?? z.ar;
                  return (
                    <tr key={`${ver}-${rid}-${z.key}`}>
                      <td>{z.nr}</td><td className="df-kt">{z.stichwort}</td><td>{z.einheit}</td>
                      <td className="num">{dez(z.lvMenge)}</td>
                      <td><input data-ar className="num" disabled={ro} aria-label={`AR-Menge ${z.nr}`} defaultValue={dez(z.ar)} onBlur={(ev) => { if (zahl(ev.target.value) !== z.ar) setzen(z.key, 'eingereicht', ev.target.value); }} /></td>
                      <td><input className="num" disabled={ro} aria-label={`Korrekturmenge ${z.nr}`} defaultValue={dez(z.korrektur)} onBlur={(ev) => { if (zahl(ev.target.value) !== z.korrektur) setzen(z.key, 'geprueft', ev.target.value); }} /></td>
                      <td className="num">{dez(z.ep, 2)}</td>
                      <td className="num">{m !== undefined ? formatDecimal(betrag(m, z.ep ?? '0'), 2) : ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {popup === 'f6' && <div className="rd-popup df-popup" role="group" aria-label="Mengen übernehmen">
            <strong>Mengen übernehmen{von || bis ? ` (${von || 'Anfang'} bis ${bis || 'Ende'})` : ''}</strong>
            <label>aus<select aria-label="Quelle" value={quelle} onChange={(ev) => setQuelle(ev.target.value as DirektfakturaQuelle)}>
              {(Object.keys(DIREKTFAKTURA_QUELLEN) as DirektfakturaQuelle[]).map((q) => <option key={q} value={q}>{DIREKTFAKTURA_QUELLEN[q]}</option>)}
            </select></label>
            <label>in<select aria-label="Ziel" value={ziel} onChange={(ev) => setZiel(ev.target.value as DirektfakturaSpalte)}><option value="ar">AR-Menge</option><option value="korrektur">Korrekturmenge</option></select></label>
            <p className="small muted">Vorhandene Werte werden überschrieben.</p>
            <div className="row"><button className="btn primary" onClick={f6}>Übernehmen</button><button className="btn" onClick={() => setPopup(null)}>Abbrechen</button></div>
          </div>}
          {popup === 'f2' && <div className="rd-popup df-popup" role="group" aria-label="Position suchen">
            <label>Positionsnummer<input autoFocus aria-label="Positionsnummer" value={suche} onChange={(ev) => setSuche(ev.target.value)} onKeyDown={(ev) => ev.key === 'Enter' && f2()} /></label>
            <div className="row"><button className="btn primary" onClick={f2}>Suchen</button><button className="btn" onClick={() => setPopup(null)}>Abbrechen</button></div>
          </div>}
          <footer>
            <button className="btn" onClick={() => setPopup('f2')} title="F2">F2 Suchen</button>
            <button className="btn" disabled={ro} onClick={f5} title="F5">F5 AR-Menge null</button>
            <button className="btn" disabled={ro} onClick={() => setPopup('f6')} title="F6">F6 Mengen übernehmen</button>
            <span className="spacer" />
            <button className="btn primary" onClick={onClose}>OK</button>
          </footer>
        </>}
      </div>
    </div>
  );
}

/** Anzeigen → Rechnung: Kurzansicht Σ Abrechnungsmenge × LV-Einheitspreis (vor Preiserhöhungen, Nachlässen und Steuer) */
export function KurzansichtDialog({ lv, onClose }: { lv: Leistungsverzeichnis; onClose: () => void }) {
  const rechnungen = [...(lv.abrechnung?.rechnungen ?? [])].sort((a, b) => a.nr - b.nr);
  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal small-modal" role="dialog" aria-label="Rechnung" onKeyDown={(ev) => ev.key === 'Escape' && onClose()}>
        <header><strong>Rechnung</strong><span className="spacer" /><button className="psd-x" aria-label="Schließen" onClick={onClose}>✕</button></header>
        <div className="pad">
          <p className="small muted">Summe der Produkte aus Abrechnungsmenge und LV-Einheitspreis, vor Preiserhöhungen, Nachlässen und Steuer.</p>
          <table className="grid"><thead><tr><th>Rechnung</th><th className="num">Positionen</th><th className="num">Summe</th></tr></thead>
            <tbody>
              {rechnungen.map((r) => { const k = kurzansicht(lv, r); return <tr key={r.id}><td>{r.art === 'schluss' ? 'Schlussrechnung' : `${r.nr}. Teilrechnung`}</td><td className="num">{k.positionen}</td><td className="num" aria-label={`Summe ${r.nr}`}>{formatDecimal(k.summe, 2)}</td></tr>; })}
              {!rechnungen.length && <tr><td colSpan={3} className="muted">Noch keine Rechnung angelegt.</td></tr>}
            </tbody>
          </table>
        </div>
        <footer><button className="btn primary" onClick={onClose}>OK</button></footer>
      </div>
    </div>
  );
}
