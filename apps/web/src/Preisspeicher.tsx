import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  allePositionen, epAufteilen, formatDecimal, hatPreisanteile, positionsSchluessel, zaehltZurSumme,
  type Leistungsverzeichnis, type Preisindex, type PreisspeicherEinstellung, type Preisstatistik,
} from '@ausschreibung/core';
import { api, stammdaten, type Projekt } from './api';

interface Props {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  meldung: (text: string, fehler?: boolean) => void;
  /** Geladene Preise auch für die Hinweise im Positionsdetail verwenden */
  onPreise: (p: Record<string, Preisstatistik>) => void;
}

type Wert = 'median' | 'mittel' | 'neuester' | 'min' | 'max';
const WERTE: Record<Wert, string> = { median: 'Median', mittel: 'Mittelwert', neuester: 'jüngster Preis', min: 'niedrigster Preis', max: 'höchster Preis' };
const heute = () => new Date().toISOString().slice(0, 10);

/** Einheitspreise aus früheren Angeboten und Aufträgen, umgerechnet auf einen Preisstand */
export function Preisspeicher({ lv, schreibrecht, mutate, meldung, onPreise }: Props) {
  const [e, setE] = useState<PreisspeicherEinstellung>(lv.preisspeicher ?? {});
  const [indizes, setIndizes] = useState<Preisindex[]>([]);
  const [projekte, setProjekte] = useState<Projekt[]>([]);
  const [preise, setPreise] = useState<Record<string, Preisstatistik> | null>(null);
  const [wert, setWert] = useState<Wert>('median');
  const [nurOhne, setNurOhne] = useState(true);
  const [markiert, setMarkiert] = useState<Set<string>>(new Set());
  const [offen, setOffen] = useState<string | null>(null);
  useEffect(() => {
    stammdaten.liste('preisindex').then(setIndizes).catch(() => setIndizes([]));
    api.projekte().then(setProjekte).catch(() => setProjekte([]));
  }, []);
  useEffect(() => {
    let alt = false;
    api.preise(lv.id, e).then((p) => { if (!alt) { setPreise(p); onPreise(p); } }).catch((x) => meldung((x as Error).message, true));
    return () => { alt = true; };
  }, [lv.id, JSON.stringify(e)]);

  const einstellen = (p: Partial<PreisspeicherEinstellung>) => {
    const n = { ...e, ...p };
    for (const k of Object.keys(n) as (keyof PreisspeicherEinstellung)[]) if (n[k] === undefined || n[k] === '' || (Array.isArray(n[k]) && !n[k].length)) delete n[k];
    setE(n);
    if (schreibrecht) mutate((d) => { d.preisspeicher = Object.keys(n).length ? n : undefined; });
  };
  const zeilen = useMemo(() => [...allePositionen(lv)].filter((k) => k.pos.einheit !== undefined).map((k) => ({ id: k.pos.id, key: positionsSchluessel(k.nr, k.pos.mfv), pos: k.pos, st: preise?.[k.pos.id] })), [lv, preise]);
  const sichtbar = zeilen.filter((z) => z.st && (!nurOhne || !z.pos.einheitspreis));
  const ohneVergleich = zeilen.filter((z) => !z.st && !z.pos.einheitspreis && zaehltZurSumme(z.pos)).length;
  const vorschlag = (s: Preisstatistik) => s[wert];
  const gewaehlt = sichtbar.filter((z) => markiert.has(z.id) && vorschlag(z.st!));
  const nichtUm = sichtbar.reduce((s, z) => s + (z.st!.nichtUmgerechnet ?? 0), 0);
  const uebernehmen = () => {
    const neu = new Map(gewaehlt.map((z) => [z.id, vorschlag(z.st!)!]));
    const anteile = hatPreisanteile(lv);
    if (mutate((d) => { for (const k of allePositionen(d)) { const ep = neu.get(k.pos.id); if (ep) Object.assign(k.pos, anteile ? epAufteilen(k.pos, ep) : { einheitspreis: ep }); } })) {
      meldung(`${neu.size} Einheitspreise übernommen (${WERTE[wert]}). Rückgängig mit Strg+Z.`);
      setMarkiert(new Set());
    }
  };

  return (
    <main className="pad preisspeicher">
      <section>
        <h3>Preise aus dem Preisspeicher</h3>
        <p className="muted small">Einheitspreise vergleichbarer Positionen aus allen Angeboten und Aufträgen Ihrer anderen LVs. Mit einem Preisindex werden ältere Preise auf den Preisstand umgerechnet.</p>
        <div className="row center wrap">
          <label className="inline">Preisindex
            <select disabled={!schreibrecht} value={e.indexId ?? ''} onChange={(x) => einstellen({ indexId: x.target.value || undefined })}>
              <option value="">keine Umrechnung</option>
              {indizes.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </select>
          </label>
          <label className="inline">Preisstand<input type="date" disabled={!schreibrecht} value={e.stichtag ?? heute()} onChange={(x) => einstellen({ stichtag: x.target.value === heute() ? undefined : x.target.value || undefined })} /></label>
          <label className="inline">Höchstens
            <select disabled={!schreibrecht} value={e.maxAlterJahre ?? ''} onChange={(x) => einstellen({ maxAlterJahre: x.target.value || undefined })}>
              <option value="">beliebig alt</option>{['1', '2', '3', '5', '10'].map((j) => <option key={j} value={j}>{j} {j === '1' ? 'Jahr' : 'Jahre'} alt</option>)}
            </select>
          </label>
          <label className="inline">Herkunft
            <select disabled={!schreibrecht} value={e.herkunft ?? ''} onChange={(x) => einstellen({ herkunft: (x.target.value || undefined) as PreisspeicherEinstellung['herkunft'] })}>
              <option value="">Angebote und Aufträge</option><option value="auftrag">nur Aufträge</option><option value="angebot">nur Angebote</option>
            </select>
          </label>
          <details className="projektwahl"><summary>{e.projektIds?.length ? `${e.projektIds.length} Projekt${e.projektIds.length === 1 ? '' : 'e'}` : 'alle Projekte'}</summary>
            {projekte.map((p) => <div key={p.id}><label className="inline"><input type="checkbox" disabled={!schreibrecht} checked={!!e.projektIds?.includes(p.id)} onChange={(x) => einstellen({ projektIds: x.target.checked ? [...(e.projektIds ?? []), p.id] : (e.projektIds ?? []).filter((y) => y !== p.id) })} /> {[p.nummer, p.name].filter(Boolean).join(' ')}</label></div>)}
          </details>
        </div>
        {!indizes.length && <p className="muted small">Einen Index legen Sie unter Stammdaten › Preisindizes an.</p>}
        {e.indexId && nichtUm > 0 && <p className="warn small">{nichtUm} Preise sind nicht umgerechnet, weil Datum oder Indexwert fehlt. Sie sind mit * gekennzeichnet.</p>}
        <div className="row center">
          <label className="inline"><input type="checkbox" checked={nurOhne} onChange={(x) => setNurOhne(x.target.checked)} /> nur Positionen ohne Einheitspreis</label>
          <span className="muted small">{sichtbar.length} Positionen mit Vergleichspreisen{ohneVergleich ? `, ${ohneVergleich} ohne Einheitspreis und ohne Vergleichspreis` : ''}</span>
          <span className="spacer" />
          {schreibrecht && <>
            <label className="inline">Übernehmen als<select value={wert} onChange={(x) => setWert(x.target.value as Wert)}>{(Object.keys(WERTE) as Wert[]).map((w) => <option key={w} value={w}>{WERTE[w]}</option>)}</select></label>
            <button className="btn small primary" disabled={!gewaehlt.length} onClick={uebernehmen}>{gewaehlt.length} Preise übernehmen</button>
          </>}
        </div>
        {preise === null ? <p className="muted">Lade Preise …</p> : (
          <table className="grid">
            <thead><tr>
              <th><input type="checkbox" aria-label="Alle markieren" checked={sichtbar.length > 0 && sichtbar.every((z) => markiert.has(z.id))} onChange={(x) => setMarkiert(x.target.checked ? new Set(sichtbar.map((z) => z.id)) : new Set())} /></th>
              <th>Pos.-Nr.</th><th>Stichwort</th><th>EH</th><th className="num">EP im LV</th><th className="num">Preise</th><th className="num">Min</th><th className="num">Median</th><th className="num">Mittel</th><th className="num">Max</th><th className="num">Jüngster</th>
            </tr></thead>
            <tbody>
              {sichtbar.map((z) => (
                <Fragment key={z.id}>
                  <tr className={`clickable ${offen === z.id ? 'sel' : ''}`} onClick={() => setOffen(offen === z.id ? null : z.id)} title="Klick: einzelne Preise zeigen">
                    <td onClick={(x) => x.stopPropagation()}><input type="checkbox" aria-label={`Position ${z.key}`} checked={markiert.has(z.id)} onChange={(x) => { const n = new Set(markiert); if (x.target.checked) n.add(z.id); else n.delete(z.id); setMarkiert(n); }} /></td>
                    <td className="mono">{z.key}</td><td>{z.pos.stichwort ?? z.pos.stichwortKurz}</td><td>{z.pos.einheit}</td>
                    <td className="num">{formatDecimal(z.pos.einheitspreis)}</td><td className="num">{z.st!.anzahl}{z.st!.nichtUmgerechnet ? ' *' : ''}</td>
                    {(['min', 'median', 'mittel', 'max', 'neuester'] as const).map((w) => <td key={w} className={`num ${w === wert ? 'billigst' : ''}`}>{formatDecimal(z.st![w])}</td>)}
                  </tr>
                  {offen === z.id && z.st!.werte.map((w, i) => (
                    <tr key={i} className="unterzeile"><td /><td>{w.datum ? `${w.datum.slice(5, 7)}.${w.datum.slice(0, 4)}` : 'ohne Datum'}</td><td colSpan={4}>{w.quelle}</td>
                      <td className="num">{formatDecimal(w.ep)}{w.nichtUmgerechnet ? ' *' : ''}</td><td colSpan={4} className="muted">{w.epOriginal ? `damals ${formatDecimal(w.epOriginal)}, Faktor ${formatDecimal(w.faktor, 4)}` : ''}</td></tr>
                  ))}
                </Fragment>
              ))}
              {!sichtbar.length && <tr><td colSpan={11} className="muted">Keine Vergleichspreise zu dieser Auswahl.</td></tr>}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
