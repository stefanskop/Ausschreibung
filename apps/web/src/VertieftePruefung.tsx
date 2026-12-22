import { useMemo, useRef, useState } from 'react';
import {
  aufklaerungsPunkt, aufklaerungsText, aufklaerungsVorschlaege, BEURTEILUNGEN, formatDecimal, GESAMTPREIS, leereVergabe, vertieftePruefungStand,
  type AufklaerungsBeurteilung, type AufklaerungsPunkt, type Leistungsverzeichnis, type VertieftePruefung as Pruefung,
} from '@ausschreibung/core';
import { api } from './api';

interface Props {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  sichern: () => Promise<number | null>;
}

const inTagen = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

/** Vertiefte Angebotsprüfung: Positionen wählen, Aufklärung verlangen, Antwort beurteilen */
export function VertieftePruefung({ lv, schreibrecht, mutate, sichern }: Props) {
  const v = lv.vergabe ?? leereVergabe();
  const bieter = v.bieter.filter((b) => v.angebote.some((a) => a.bieterId === b.id && (!a.ausgeschieden || v.vertiefte?.[b.id])));
  // Nach einer Änderung im selben Klick gilt der neue Speicherzustand
  const sichernRef = useRef(sichern);
  sichernRef.current = sichern;
  const [wahl, setWahl] = useState('');
  const [alle, setAlle] = useState(false);
  const id = bieter.some((b) => b.id === wahl) ? wahl : bieter.find((b) => v.vertiefte?.[b.id])?.id ?? bieter[0]?.id ?? '';
  const vorschlaege = useMemo(() => (id ? aufklaerungsVorschlaege(lv, id) : []), [lv, id]);
  const p = v.vertiefte?.[id];
  const stand = useMemo(() => (id ? vertieftePruefungStand(lv, id) : undefined), [lv, id]);
  if (!bieter.length) return null;
  const angebot = v.angebote.find((a) => a.bieterId === id);
  const aendern = (fn: (x: Pruefung) => void) => mutate((d) => { const t = ((d.vergabe ??= leereVergabe()).vertiefte ??= {}); fn((t[id] ??= { punkte: [] })); });
  const punkt = (key: string, fn: (x: AufklaerungsPunkt) => void) => aendern((x) => { const t = x.punkte.find((y) => y.schluessel === key); if (t) fn(t); });
  const gewaehlt = new Set(p?.punkte.map((x) => x.schluessel));
  const sichtbar = alle ? vorschlaege : vorschlaege.filter((x) => x.wesentlich || gewaehlt.has(x.schluessel));
  const umschalten = (key: string, an: boolean) => {
    const x = p?.punkte.find((y) => y.schluessel === key);
    if (!an && (x?.antwort || x?.beurteilung) && !confirm('Zu diesem Punkt gibt es schon eine Antwort oder Beurteilung. Trotzdem entfernen?')) return;
    aendern((t) => { t.punkte = an ? [...t.punkte, aufklaerungsPunkt(vorschlaege.find((y) => y.schluessel === key)!)] : t.punkte.filter((y) => y.schluessel !== key); });
  };
  const schreiben = async (format: 'aufklaerung-pdf' | 'aufklaerung-docx') => {
    const fenster = window.open('', '_blank');
    if (schreibrecht && !p?.aufklaerungAm) aendern((x) => { x.aufklaerungAm = inTagen(0); x.antwortBis ??= inTagen(14); });
    // Erst nach dem Rendern sichern, damit das Datum im gespeicherten Stand steht
    await new Promise((r) => setTimeout(r, 0));
    if (schreibrecht && (await sichernRef.current()) === null) { fenster?.close(); return; }
    const url = api.exportUrl(lv.id, format, `?bieter=${encodeURIComponent(id)}`);
    if (fenster) fenster.location.href = url; else window.location.href = url;
  };
  const text = (key: keyof AufklaerungsPunkt, x: AufklaerungsPunkt, titel: string) => (
    <textarea rows={3} aria-label={`${titel} ${x.schluessel}`} disabled={!schreibrecht} defaultValue={(x[key] as string | undefined) ?? ''} onBlur={(e) => { const t = e.target.value.trim(); if (t !== (x[key] ?? '')) punkt(x.schluessel, (y) => { if (key === 'frage') y.frage = t; else if (t) (y as unknown as Record<string, string>)[key] = t; else delete (y as unknown as Record<string, unknown>)[key]; }); }} />
  );

  return (
    <section className="vertiefte">
      <h3>Vertiefte Angebotsprüfung</h3>
      <div className="row center">
        <label className="inline">Angebot
          <select value={id} onChange={(e) => setWahl(e.target.value)}>{bieter.map((b) => <option key={b.id} value={b.id}>{b.name}{v.vertiefte?.[b.id]?.punkte.length ? ` (${v.vertiefte[b.id]!.punkte.length} Punkte)` : ''}</option>)}</select>
        </label>
        {stand && stand.punkte.length > 0 && <span className="badge">{stand.status}</span>}
        <span className="spacer" />
        {vorschlaege.some((x) => !x.wesentlich) && <label className="inline"><input type="checkbox" checked={alle} onChange={(e) => setAlle(e.target.checked)} /> auch weniger bedeutende Positionen</label>}
        {schreibrecht && <button className="btn small" disabled={!vorschlaege.some((x) => x.wesentlich && !gewaehlt.has(x.schluessel))} onClick={() => aendern((x) => { x.punkte.push(...vorschlaege.filter((y) => y.wesentlich && !gewaehlt.has(y.schluessel)).map(aufklaerungsPunkt)); })}>Alle wesentlichen auswählen</button>}
      </div>
      {sichtbar.length === 0 ? <p className="muted small">{vorschlaege.length ? 'Keine wesentlichen Positionen auffällig.' : 'Keine auffälligen Preise.'}</p> : (
        <table className="grid">
          <thead><tr><th /><th>Position</th><th>Auffälligkeit</th><th className="num">Angebot</th><th className="num">Vergleich</th><th className="num">Auswirkung</th></tr></thead>
          <tbody>
            {sichtbar.map((x) => (
              <tr key={x.schluessel}>
                <td><input type="checkbox" aria-label={`Aufklärung ${x.schluessel}`} disabled={!schreibrecht} checked={gewaehlt.has(x.schluessel)} onChange={(e) => umschalten(x.schluessel, e.target.checked)} /></td>
                <td>{x.schluessel !== GESAMTPREIS && <span className="mono">{x.schluessel} </span>}{x.stichwort}</td><td>{x.grund}</td>
                <td className="num">{formatDecimal(x.ep)}</td><td className="num muted">{formatDecimal(x.vergleich)}</td><td className="num">{formatDecimal(x.auswirkung)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {p && stand && stand.punkte.length > 0 && <>
        <h4>Aufklärung durch den Bieter</h4>
        <div className="formgrid">
          <label>Schreiben vom<input type="date" disabled={!schreibrecht} value={p.aufklaerungAm ?? ''} onChange={(e) => aendern((x) => { x.aufklaerungAm = e.target.value || undefined; })} /></label>
          <label>Antwort bis<input type="date" disabled={!schreibrecht} value={p.antwortBis ?? ''} onChange={(e) => aendern((x) => { x.antwortBis = e.target.value || undefined; })} /></label>
          <label>Antwort eingelangt am<input type="date" disabled={!schreibrecht} value={p.antwortAm ?? ''} onChange={(e) => aendern((x) => { x.antwortAm = e.target.value || undefined; })} /></label>
          <label className="breit">Text des Schreibens
            <textarea key={`${id}${p.text ?? p.antwortBis ?? ''}`} rows={6} disabled={!schreibrecht} defaultValue={aufklaerungsText(p)} onBlur={(e) => { const t = e.target.value.trim(); if (t !== aufklaerungsText(p)) aendern((x) => { x.text = t && t !== aufklaerungsText({ antwortBis: x.antwortBis }) ? t : undefined; }); }} />
          </label>
        </div>
        <div className="row center"><button className="btn small" onClick={() => schreiben('aufklaerung-pdf')}>Aufklärungsschreiben PDF</button><button className="btn small" onClick={() => schreiben('aufklaerung-docx')}>Word</button><span className="muted small">Das Schreiben nennt keine Vergleichspreise anderer Bieter.</span></div>
        <table className="grid aufklaerung">
          <thead><tr><th>Position</th><th>Frage an den Bieter</th><th>Antwort</th><th>Beurteilung</th></tr></thead>
          <tbody>
            {stand.punkte.map((x) => (
              <tr key={x.schluessel}>
                <td>{x.schluessel !== GESAMTPREIS && <span className="mono">{x.schluessel}</span>} {x.stichwort}<div className="muted small">{formatDecimal(x.ep)} €, {x.grund}</div></td>
                <td>{text('frage', x, 'Frage')}</td><td>{text('antwort', x, 'Antwort')}</td>
                <td><select aria-label={`Beurteilung ${x.schluessel}`} disabled={!schreibrecht} value={x.beurteilung ?? ''} onChange={(e) => punkt(x.schluessel, (y) => { y.beurteilung = (e.target.value || undefined) as AufklaerungsBeurteilung | undefined; })}><option value="">offen</option>{Object.entries(BEURTEILUNGEN).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>{text('anmerkung', x, 'Begründung')}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="formgrid">
          <label>Ergebnis der Prüfung
            <select disabled={!schreibrecht} value={p.ergebnis ?? ''} onChange={(e) => aendern((x) => { x.ergebnis = (e.target.value || undefined) as Pruefung['ergebnis']; })}>
              <option value="">offen{stand.offen ? ` (${stand.offen} Punkte nicht beurteilt)` : ''}</option><option value="in-ordnung">Preise nachvollziehbar, Angebot bleibt in der Wertung</option><option value="ausscheiden">Preise nicht nachvollziehbar, Angebot ausscheiden</option>
            </select>
          </label>
          <label>Geprüft von<input disabled={!schreibrecht} defaultValue={p.geprueftVon ?? ''} onBlur={(e) => aendern((x) => { x.geprueftVon = e.target.value.trim() || undefined; })} /></label>
          <label className="breit">Begründung<textarea rows={2} disabled={!schreibrecht} defaultValue={p.begruendung ?? ''} onBlur={(e) => aendern((x) => { x.begruendung = e.target.value.trim() || undefined; })} /></label>
        </div>
        {p.ergebnis === 'ausscheiden' && angebot && !angebot.ausgeschieden && schreibrecht && (
          <p className="warn small">Das Angebot ist noch in der Wertung. <button className="btn small danger" onClick={() => mutate((d) => { const a = d.vergabe?.angebote.find((x) => x.id === angebot.id); if (a) { a.ausgeschieden = true; a.anmerkung ??= p.begruendung ?? 'Preise nach vertiefter Angebotsprüfung nicht nachvollziehbar'; } })}>Angebot ausscheiden</button></p>
        )}
      </>}
    </section>
  );
}
