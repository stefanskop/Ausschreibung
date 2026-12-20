import { useMemo, useState } from 'react';
import {
  abcAnalyse,
  abweichungsanalyse,
  identePositionen,
  bestbieter,
  formatDecimal,
  leereVergabe,
  newId,
  normalizeDecimal,
  preisuebernahmeAnwenden,
  preisuebernahmeVorschau,
  type Leistungsverzeichnis,
  type PreisQuelle,
  type Preisuebernahme,
  type Zuschlagskriterium,
} from '@ausschreibung/core';
import { api } from './api';

interface Props {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  meldung: (text: string, fehler?: boolean) => void;
}

type Vergabe = NonNullable<Leistungsverzeichnis['vergabe']>;

/** Bestbieterermittlung mit gewichteten Zuschlagskriterien */
export function Bestbieter({ lv, schreibrecht, mutate }: Props) {
  const v = lv.vergabe ?? leereVergabe();
  const kriterien = v.zuschlagskriterien ?? [];
  const e = useMemo(() => bestbieter(lv), [lv]);
  const aendern = (fn: (x: Vergabe) => void) => mutate((d) => { d.vergabe ??= leereVergabe(); fn(d.vergabe); });
  const kAendern = (id: string, patch: Partial<Zuschlagskriterium>) => aendern((x) => { const k = x.zuschlagskriterien?.find((y) => y.id === id); if (k) Object.assign(k, patch); });
  if (!kriterien.length) {
    return (
      <section>
        <h3>Bestbieterermittlung</h3>
        <p className="muted small">Für das Bestbieterprinzip legen Sie Zuschlagskriterien mit Gewichtung fest und bewerten die Angebote; der Preis wird automatisch in Punkte umgerechnet.</p>
        {schreibrecht && <button className="btn small" onClick={() => aendern((x) => {
          x.zuschlagskriterien = [{ id: newId('k'), bezeichnung: 'Preis', gewicht: '100', art: 'preis', formel: 'linear' }];
          x.vermerk = { ...x.vermerk, zuschlagsprinzip: 'bestbieter' };
        })}>Zuschlagskriterien festlegen</button>}
      </section>
    );
  }

  const gewertet = e.bieter;
  return (
    <section>
      <h3>Bestbieterermittlung</h3>
      <table className="grid">
        <thead><tr><th>Kriterium</th><th className="num">Gewicht %</th><th>Bewertung</th><th>Beschreibung</th><th /></tr></thead>
        <tbody>
          {kriterien.map((k) => (
            <tr key={k.id}>
              <td><input disabled={!schreibrecht} defaultValue={k.bezeichnung} onBlur={(ev) => kAendern(k.id, { bezeichnung: ev.target.value.trim() || k.bezeichnung })} /></td>
              <td><input className="num w6" disabled={!schreibrecht} defaultValue={k.gewicht.replace('.', ',')} onBlur={(ev) => kAendern(k.id, { gewicht: normalizeDecimal(ev.target.value) ?? '0' })} /></td>
              <td>
                <select disabled={!schreibrecht} value={k.art === 'preis' ? `preis-${k.formel ?? 'linear'}` : 'punkte'} onChange={(ev) => {
                  const w = ev.target.value;
                  kAendern(k.id, w === 'punkte' ? { art: 'punkte', formel: undefined, maxPunkte: k.maxPunkte ?? '100' } : { art: 'preis', formel: w === 'preis-abstand' ? 'abstand' : 'linear', maxPunkte: undefined });
                }}>
                  <option value="preis-linear">Preis: Billigstpreis / Angebotspreis</option>
                  <option value="preis-abstand">Preis: Abstand zum Billigstpreis</option>
                  <option value="punkte">Punkte vergeben</option>
                </select>
                {k.art === 'punkte' && <> bis <input className="num w4" disabled={!schreibrecht} defaultValue={(k.maxPunkte ?? '100').replace('.', ',')} onBlur={(ev) => kAendern(k.id, { maxPunkte: normalizeDecimal(ev.target.value) ?? '100' })} /> Punkte</>}
              </td>
              <td><input disabled={!schreibrecht} defaultValue={k.beschreibung ?? ''} placeholder="z.B. Verlängerung der Gewährleistung je Jahr 2 Punkte" onBlur={(ev) => kAendern(k.id, { beschreibung: ev.target.value.trim() || undefined })} /></td>
              <td>{schreibrecht && <button className="btn small danger" onClick={() => aendern((x) => { x.zuschlagskriterien = x.zuschlagskriterien?.filter((y) => y.id !== k.id); })}>Entfernen</button>}</td>
            </tr>
          ))}
          <tr>
            <td>{schreibrecht && <button className="btn small" onClick={() => aendern((x) => { (x.zuschlagskriterien ??= []).push({ id: newId('k'), bezeichnung: 'Qualität', gewicht: '0', art: 'punkte', maxPunkte: '100' }); })}>+ Kriterium</button>}</td>
            <td className={`num ${e.gewichtSumme === '100.00' ? '' : 'zero'}`}>Σ {formatDecimal(e.gewichtSumme, 0)} %</td>
            <td colSpan={3} />
          </tr>
        </tbody>
      </table>

      {gewertet.length > 0 && kriterien.length > 0 && (
        <table className="grid">
          <thead>
            <tr><th>Rang</th><th>Bieter</th><th className="num">Gesamtpreis netto</th>{kriterien.map((k) => <th key={k.id} className="num">{k.bezeichnung} ({formatDecimal(k.gewicht, 0)} %)</th>)}<th className="num">Punkte</th></tr>
          </thead>
          <tbody>
            {[...gewertet].sort((a, b) => (a.rang ?? 999) - (b.rang ?? 999)).map((z) => (
              <tr key={z.bieterId}>
                <td>{z.rang ? `${z.rang}.` : ''}</td>
                <td><strong>{z.name}</strong></td>
                <td className="num">{formatDecimal(z.netto)}</td>
                {kriterien.map((k, i) => {
                  const x = z.kriterien[i]!;
                  return (
                    <td key={k.id} className="num">
                      {k.art === 'punkte'
                        ? <input className="num w4" disabled={!schreibrecht} key={v.bewertungen?.[z.bieterId]?.[k.id] ?? ''} defaultValue={v.bewertungen?.[z.bieterId]?.[k.id]?.replace('.', ',') ?? ''} placeholder="–"
                          onBlur={(ev) => aendern((y) => { const n = normalizeDecimal(ev.target.value); const b = ((y.bewertungen ??= {})[z.bieterId] ??= {}); if (n === undefined) delete b[k.id]; else b[k.id] = n; })} />
                        : <span className="muted small">{x.erfuellung !== undefined ? `${formatDecimal(x.erfuellung)} %` : '–'}</span>}
                      {x.gewichtet !== undefined && <> → {formatDecimal(x.gewichtet)}</>}
                    </td>
                  );
                })}
                <td className={`num ${z.rang === 1 ? 'billigst' : ''}`}><strong>{z.gesamt !== undefined ? formatDecimal(z.gesamt) : '–'}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {e.fehler.length > 0 ? <p className="warn small">{e.fehler.join(' ')}</p>
        : <p className="muted small">Gewertet werden nur vollständige, nicht ausgeschiedene Angebote. Punkte je Kriterium = Erfüllungsgrad × Gewicht; bei Gleichstand entscheidet der niedrigere Preis. Das Ergebnis erscheint auch im Vergabevermerk.</p>}
    </section>
  );
}

/** Preise aus den Angeboten ins LV übernehmen (z.B. als Kostenschätzung), mit Differenzliste */
export function Preisuebernahme({ lv, schreibrecht, mutate, meldung }: Props) {
  const v = lv.vergabe ?? leereVergabe();
  const [quelle, setQuelle] = useState('billigst');
  const [nurOhnePreis, setNurOhnePreis] = useState(false);
  const [vorschau, setVorschau] = useState<Preisuebernahme | null>(null);
  const [auswahl, setAuswahl] = useState<Set<string>>(new Set());
  const q = (): PreisQuelle => (quelle.startsWith('bieter:') ? { art: 'bieter', bieterId: quelle.slice(7) } : { art: quelle as 'billigst' | 'mittel' | 'median' });

  const zeigen = () => {
    const p = preisuebernahmeVorschau(lv, q(), { nurOhnePreis });
    setVorschau(p);
    setAuswahl(new Set(p.zeilen.filter((z) => z.geaendert).map((z) => z.positionId)));
  };
  const uebernehmen = () => {
    if (!vorschau) return;
    let n = 0;
    mutate((d) => { n = preisuebernahmeAnwenden(d, preisuebernahmeVorschau(d, q(), { nurOhnePreis }), [...auswahl]); });
    meldung(`${n} Einheitspreise ins LV übernommen.`);
    setVorschau(null);
  };
  const geaendert = vorschau?.zeilen.filter((z) => z.geaendert) ?? [];

  return (
    <section>
      <h3>Preise ins LV übernehmen</h3>
      <p className="muted small">Übernimmt Einheitspreise aus den Angeboten in dieses LV, z.B. als Kostenschätzung für weitere Ausschreibungen. Vorher sehen Sie jede Änderung mit altem und neuem Preis.</p>
      <div className="row center">
        <label className="inline">Preise von
          <select value={quelle} onChange={(e) => { setQuelle(e.target.value); setVorschau(null); }}>
            <option value="billigst">billigstem Bieter je Position</option>
            <option value="mittel">Mittelwert aller Angebote</option>
            <option value="median">Median aller Angebote</option>
            {v.bieter.filter((b) => v.angebote.some((a) => a.bieterId === b.id)).map((b) => <option key={b.id} value={`bieter:${b.id}`}>{b.name}</option>)}
          </select>
        </label>
        <label className="inline"><input type="checkbox" checked={nurOhnePreis} onChange={(e) => { setNurOhnePreis(e.target.checked); setVorschau(null); }} /> nur Positionen ohne Preis</label>
        <button className="btn small" onClick={zeigen}>Vorschau</button>
      </div>
      {vorschau && (
        <>
          <p className="small">{geaendert.length} Änderungen · Summe bisher {formatDecimal(vorschau.summeAlt)} € → neu {formatDecimal(vorschau.summeNeu)} € (ohne Nachlässe)</p>
          {geaendert.length > 0 && (
            <div className="ps-wrap">
              <table className="grid">
                <thead><tr><th><input type="checkbox" checked={auswahl.size === geaendert.length} onChange={(e) => setAuswahl(new Set(e.target.checked ? geaendert.map((z) => z.positionId) : []))} /></th><th>Pos.-Nr.</th><th>Kurztext</th><th className="num">Menge</th><th>EH</th><th className="num">EP bisher</th><th className="num">EP neu</th><th>Herkunft</th><th className="num">Änderung GB</th></tr></thead>
                <tbody>
                  {geaendert.map((z) => (
                    <tr key={z.positionId}>
                      <td><input type="checkbox" checked={auswahl.has(z.positionId)} onChange={(e) => { const s = new Set(auswahl); if (e.target.checked) s.add(z.positionId); else s.delete(z.positionId); setAuswahl(s); }} /></td>
                      <td className="mono">{z.schluessel}</td><td>{z.stichwort}</td>
                      <td className="num">{formatDecimal(z.menge, 3)}</td><td>{z.einheit}</td>
                      <td className="num muted">{z.alt !== undefined ? formatDecimal(z.alt) : '–'}</td>
                      <td className="num">{formatDecimal(z.neu)}</td>
                      <td className="small muted">{z.herkunft}</td>
                      <td className={`num ${z.differenz.startsWith('-') ? '' : 'zero'}`}>{z.differenz.startsWith('-') ? '' : '+'}{formatDecimal(z.differenz)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="row center">
            {schreibrecht && geaendert.length > 0 && <button className="btn primary small" disabled={!auswahl.size} onClick={uebernehmen}>{auswahl.size} Preise übernehmen</button>}
            <button className="btn small" onClick={() => setVorschau(null)}>Schließen</button>
          </div>
        </>
      )}
    </section>
  );
}

/** ABC-Analyse: wenige Positionen machen den Großteil der Summe aus */
export function AbcAnalyse({ lv }: { lv: Leistungsverzeichnis }) {
  const v = lv.vergabe ?? leereVergabe();
  const [bieterId, setBieterId] = useState('');
  const [grenzen, setGrenzen] = useState({ a: '80', b: '95' });
  const [alle, setAlle] = useState(false);
  const abc = useMemo(() => abcAnalyse(lv, { bieterId: bieterId || undefined, grenzeA: grenzen.a, grenzeB: grenzen.b, mengenbasis: v.mengenbasis }), [lv, bieterId, grenzen, v.mengenbasis]);
  const zeilen = alle ? abc.zeilen : abc.zeilen.filter((z) => z.klasse === 'A');
  const query = `?${new URLSearchParams({ ...(bieterId ? { bieter: bieterId } : {}), a: grenzen.a, b: grenzen.b, ...(v.mengenbasis && v.mengenbasis !== 'lv' ? { mengen: v.mengenbasis } : {}) })}`;
  return (
    <section>
      <h3>ABC-Analyse</h3>
      <div className="row center">
        <label className="inline">Preise
          <select value={bieterId} onChange={(e) => setBieterId(e.target.value)}>
            <option value="">des LV (Kostenschätzung)</option>
            {v.bieter.filter((b) => v.angebote.some((a) => a.bieterId === b.id)).map((b) => <option key={b.id} value={b.id}>Angebot {b.name}</option>)}
          </select>
        </label>
        <label className="inline">A bis <input className="num w4" defaultValue={grenzen.a} onBlur={(e) => setGrenzen({ ...grenzen, a: normalizeDecimal(e.target.value) ?? '80' })} /> %</label>
        <label className="inline">B bis <input className="num w4" defaultValue={grenzen.b} onBlur={(e) => setGrenzen({ ...grenzen, b: normalizeDecimal(e.target.value) ?? '95' })} /> %</label>
        <label className="inline"><input type="checkbox" checked={alle} onChange={(e) => setAlle(e.target.checked)} /> alle Positionen</label>
        <span className="spacer" />
        <a className="btn small" href={api.exportUrl(lv.id, 'abc-xlsx', query)} target="_blank" rel="noreferrer">Excel</a>
      </div>
      {abc.zeilen.length === 0 ? <p className="muted small">Keine bepreisten Positionen.</p> : (
        <>
          <p className="small">
            {(['A', 'B', 'C'] as const).map((k) => `${k}: ${abc.klassen[k].anzahl} Positionen = ${formatDecimal(abc.klassen[k].anteil, 1)} %`).join(' · ')} · Summe {formatDecimal(abc.summe)} €
          </p>
          <div className="ps-wrap">
            <table className="grid">
              <thead><tr><th>Kl.</th><th>Pos.-Nr.</th><th>Kurztext</th><th className="num">Menge</th><th>EH</th><th className="num">EP</th><th className="num">Positionspreis</th><th className="num">Anteil</th><th className="num">kumuliert</th></tr></thead>
              <tbody>
                {zeilen.map((z) => (
                  <tr key={z.positionId}>
                    <td><span className="badge">{z.klasse}</span></td>
                    <td className="mono">{z.schluessel}</td><td>{z.stichwort}</td>
                    <td className="num">{formatDecimal(z.menge, 3)}</td><td>{z.einheit}</td>
                    <td className="num">{formatDecimal(z.ep)}</td><td className="num">{formatDecimal(z.gb)}</td>
                    <td className="num">{formatDecimal(z.anteil)} %</td><td className="num muted">{formatDecimal(z.kumuliert)} %</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

const STATUS_TEXT: Record<string, string> = { hoch: 'zu hoch', niedrig: 'zu niedrig', null: 'Nullpreis', fehlt: 'fehlt', 'nicht-angeboten': 'nicht angeboten', ok: 'ok' };

/** Preisprüfung: Abweichungsanalyse je Bieter und gleiche Leistungen mit unterschiedlichen Preisen */
export function Preispruefung({ lv }: { lv: Leistungsverzeichnis }) {
  const v = lv.vergabe ?? leereVergabe();
  const mitAngebot = v.bieter.filter((b) => v.angebote.some((a) => a.bieterId === b.id && !a.ausgeschieden));
  const [bieterId, setBieterId] = useState(mitAngebot[0]?.id ?? '');
  const [vergleich, setVergleich] = useState<'median' | 'mittel' | 'lv'>('median');
  const [grenze, setGrenze] = useState(v.spekulationsgrenzeProzent ?? '30');
  const [alle, setAlle] = useState(false);
  const id = mitAngebot.some((b) => b.id === bieterId) ? bieterId : mitAngebot[0]?.id ?? '';
  const r = useMemo(() => (id ? abweichungsanalyse(lv, id, { vergleich, grenzeProzent: grenze, mengenbasis: v.mengenbasis }) : undefined), [lv, id, vergleich, grenze, v.mengenbasis]);
  const idente = useMemo(() => identePositionen(lv), [lv]);
  if (mitAngebot.length === 0) return null;
  const zeilen = r ? (alle ? r.zeilen : r.zeilen.filter((z) => z.status !== 'ok')) : [];
  return (
    <section>
      <h3>Preisprüfung</h3>
      <div className="row center">
        <label className="inline">Angebot
          <select value={id} onChange={(e) => setBieterId(e.target.value)}>
            {mitAngebot.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
        <label className="inline">verglichen mit
          <select value={vergleich} onChange={(e) => setVergleich(e.target.value as typeof vergleich)}>
            <option value="median">Median der Angebote</option>
            <option value="mittel">Mittelwert der Angebote</option>
            <option value="lv">Preisen des LV (Kostenschätzung)</option>
          </select>
        </label>
        <label className="inline">auffällig ab ± <input className="num w4" defaultValue={grenze} onBlur={(e) => setGrenze(normalizeDecimal(e.target.value) ?? '30')} /> %</label>
        <label className="inline"><input type="checkbox" checked={alle} onChange={(e) => setAlle(e.target.checked)} /> alle Positionen</label>
      </div>
      {r && (
        <>
          <p className="small">
            {r.anzahl.hoch} zu hoch (Auswirkung {formatDecimal(r.summeHoch)} €) · {r.anzahl.niedrig} zu niedrig ({formatDecimal(r.summeNiedrig)} €) · {r.anzahl.null} Nullpreise · {r.anzahl.fehlt + r.anzahl['nicht-angeboten']} ohne Preis
          </p>
          {zeilen.length === 0 ? <p className="muted small">Keine auffälligen Einheitspreise.</p> : (
            <div className="ps-wrap">
              <table className="grid preispruefung">
                <thead><tr><th>Pos.-Nr.</th><th>Kurztext</th><th className="num">Menge</th><th>EH</th><th className="num">EP</th><th className="num">Vergleich</th><th className="num">Abweichung</th><th className="num">Auswirkung</th><th>Befund</th></tr></thead>
                <tbody>
                  {zeilen.map((z) => (
                    <tr key={z.schluessel} className={`pp-${z.status}`}>
                      <td className="mono">{z.schluessel}</td><td>{z.stichwort}</td>
                      <td className="num">{formatDecimal(z.menge, 3)}</td><td>{z.einheit}</td>
                      <td className="num">{formatDecimal(z.ep)}</td><td className="num muted">{formatDecimal(z.vergleich)}</td>
                      <td className="num">{z.abweichungProzent !== undefined ? `${formatDecimal(z.abweichungProzent, 1)} %` : ''}</td>
                      <td className="num">{formatDecimal(z.auswirkung)}</td>
                      <td>{STATUS_TEXT[z.status]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      <h4>Idente Positionen</h4>
      {idente.length === 0 ? <p className="muted small">Keine gleichen Leistungen in verschiedenen Gruppen gefunden.</p> : (
        <div className="ps-wrap">
          <table className="grid">
            <thead><tr><th>Leistung</th><th>EH</th><th>Positionen</th>{idente[0]!.bieter.map((b) => <th key={b.name}>{b.name}</th>)}</tr></thead>
            <tbody>
              {idente.map((g) => (
                <tr key={g.positionen.join()}>
                  <td>{g.stichwort}</td><td>{g.einheit}</td><td className="mono">{g.positionen.join(', ')}</td>
                  {g.bieter.map((b) => (
                    <td key={b.name} className={b.uneinheitlich ? 'pp-hoch' : ''} title={b.uneinheitlich ? `Spanne ${formatDecimal(b.spanneProzent, 1)} %` : undefined}>
                      {b.eps.map((e) => (e === undefined ? '–' : formatDecimal(e))).join(' / ')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
