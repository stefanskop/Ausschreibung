import { useMemo, useState } from 'react';
import {
  allePositionen, formatDecimal, kostensplit, leereAbrechnung, neuerKostentraeger, normalizeDecimal, positionsSchluessel, splitSchluessel, verteilungSumme,
  type Kostensplit as Split, type Leistungsverzeichnis, type Verteilung,
} from '@ausschreibung/core';
import { api } from './api';

interface Props {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
}
const HERKUNFT = { position: 'eigener Schlüssel', tops: 'Top-Mengen', lg: 'Schlüssel der LG', standard: 'Standard', ohne: 'kein Schlüssel' } as const;
const prozent = (v: string) => normalizeDecimal(v.trim().replace('%', '').replace(',', '.'));

/** Kostensplit: Kostenträger, Verteilungsschlüssel und Aufteilung jeder Rechnung */
export function Kostensplit({ lv, schreibrecht, mutate }: Props) {
  const s: Split = lv.abrechnung?.kostensplit ?? { traeger: [] };
  const ergebnis = useMemo(() => kostensplit(lv), [lv]);
  const [nr, setNr] = useState<number | undefined>();
  const [offeneLg, setOffeneLg] = useState<string | null>(null);
  const r = ergebnis.find((x) => x.nr === nr) ?? ergebnis.at(-1);
  const aendern = (fn: (x: Split) => void) => mutate((d) => { d.abrechnung ??= leereAbrechnung(); fn((d.abrechnung.kostensplit ??= { traeger: [] })); });
  const anteilSetzen = (art: 'lgs' | 'positionen', schluessel: string, traegerId: string, wert: string) => aendern((x) => {
    const m = (x[art] ??= {}), v: Verteilung = { ...m[schluessel] };
    const p = prozent(wert);
    if (p && Number(p) > 0) v[traegerId] = p; else delete v[traegerId];
    if (Object.keys(v).length) m[schluessel] = v; else delete m[schluessel];
    if (!Object.keys(m).length) delete x[art];
  });
  const positionen = useMemo(() => [...allePositionen(lv)].filter((k) => k.pos.einheit !== undefined).map((k) => ({ key: positionsSchluessel(k.nr, k.pos.mfv), lg: k.lg.nr, pos: k.pos })), [lv]);
  const summeText = (v?: Verteilung) => { const x = Number(verteilungSumme(v)); return x && Math.abs(x - 100) > 0.001 ? <span className="warn small" title="Die Anteile gelten als Verhältnis">{formatDecimal(String(x), 2)} %</span> : x ? '100 %' : ''; };
  const standard = Object.fromEntries(s.traeger.filter((t) => t.prozent).map((t) => [t.id, t.prozent!]));
  const felder = (art: 'lgs' | 'positionen', schluessel: string, titel: string, vorgabe?: Verteilung) => s.traeger.map((t) => {
    const w = s[art]?.[schluessel]?.[t.id];
    return <td key={t.id} className="num"><input key={w ?? ''} className="num w4" disabled={!schreibrecht} aria-label={`${titel}, ${t.bezeichnung || t.nr}`} placeholder={vorgabe?.[t.id] ? formatDecimal(vorgabe[t.id], 2) : '–'} defaultValue={w?.replace('.', ',') ?? ''} onBlur={(e) => { if ((prozent(e.target.value) ?? '') !== (w ?? '')) anteilSetzen(art, schluessel, t.id, e.target.value); }} /></td>;
  });

  return (
    <section className="kostensplit">
      <h3>Kostensplit</h3>
      <p className="muted small">Teilt jede Rechnung auf Kostenträger auf, z.B. Bauteile, Förderstellen oder Miteigentümer. Es gilt der genaueste Schlüssel: Position, dann Leistungsgruppe, dann Standard. Eine Änderung wirkt auf alle Rechnungen dieses Auftrags.</p>
      <table className="grid">
        <thead><tr><th>Nr.</th><th>Kostenträger</th><th className="num">Standard %</th><th>KG</th>{!!lv.tops?.length && <th>Top</th>}<th /></tr></thead>
        <tbody>
          {s.traeger.map((t) => {
            const set = (fn: (x: typeof t) => void) => aendern((x) => { const z = x.traeger.find((y) => y.id === t.id); if (z) fn(z); });
            return (
              <tr key={t.id}>
                <td><input className="w4 links" disabled={!schreibrecht} aria-label="Nummer" defaultValue={t.nr} onBlur={(e) => set((x) => { x.nr = e.target.value.trim(); })} /></td>
                <td><input className="w12" disabled={!schreibrecht} aria-label={`Kostenträger ${t.nr}`} placeholder="z.B. Haus A" defaultValue={t.bezeichnung} onBlur={(e) => set((x) => { x.bezeichnung = e.target.value.trim(); })} /></td>
                <td className="num"><input key={t.prozent} className="num w6" disabled={!schreibrecht} aria-label={`Standardanteil ${t.nr}`} defaultValue={t.prozent?.replace('.', ',') ?? ''} onBlur={(e) => set((x) => { x.prozent = prozent(e.target.value); })} /></td>
                <td><input className="w4" disabled={!schreibrecht} aria-label={`Kostengruppe ${t.nr}`} defaultValue={t.kostengruppe ?? ''} onBlur={(e) => set((x) => { x.kostengruppe = e.target.value.trim() || undefined; })} /></td>
                {!!lv.tops?.length && <td><select disabled={!schreibrecht} aria-label={`Top ${t.nr}`} value={t.top ?? ''} onChange={(e) => set((x) => { x.top = e.target.value || undefined; })}><option value="">–</option>{lv.tops.map((x) => <option key={x}>{x}</option>)}</select></td>}
                <td>{schreibrecht && <button className="btn tiny danger" title="Kostenträger entfernen" onClick={() => { if (confirm(`Kostenträger „${t.bezeichnung || t.nr}“ mit seinen Anteilen entfernen?`)) aendern((x) => {
                  x.traeger = x.traeger.filter((y) => y.id !== t.id);
                  for (const m of [x.lgs, x.positionen]) for (const [k, v] of Object.entries(m ?? {})) { delete v[t.id]; if (!Object.keys(v).length) delete m![k]; }
                }); }}>×</button>}</td>
              </tr>
            );
          })}
          {s.traeger.length > 0 && <tr className="sum"><td colSpan={2}>Summe</td><td className="num">{summeText(standard)}</td><td colSpan={lv.tops?.length ? 3 : 2} /></tr>}
        </tbody>
      </table>
      {schreibrecht && <div className="row center">
        <button className="btn small primary" onClick={() => aendern((x) => { x.traeger.push(neuerKostentraeger(x)); })}>+ Kostenträger</button>
        {!!lv.tops?.length && !s.traeger.length && <button className="btn small" onClick={() => aendern((x) => { for (const t of lv.tops!) x.traeger.push({ ...neuerKostentraeger(x, t), top: t }); x.nachTops = true; })}>Aus Tops übernehmen</button>}
        {s.traeger.length > 1 && <button className="btn small" onClick={() => aendern((x) => { const n = x.traeger.length, b = Math.floor(1_000_000 / n); x.traeger.forEach((t, i) => { t.prozent = ((i === n - 1 ? 1_000_000 - b * (n - 1) : b) / 10_000).toFixed(4).replace(/\.?0+$/, ''); }); })}>Gleichmäßig verteilen</button>}
        {s.traeger.some((t) => t.top) && <label className="inline"><input type="checkbox" checked={!!s.nachTops} onChange={(e) => aendern((x) => { x.nachTops = e.target.checked || undefined; })} /> Positionen mit Top-Mengen danach aufteilen</label>}
      </div>}

      {s.traeger.length > 0 && <>
        <h4>Rechnungen</h4>
        {!r ? <p className="muted">Noch keine Rechnung angelegt.</p> : <>
          <div className="row center">
            <label className="inline">Rechnung<select value={r.nr} onChange={(e) => setNr(Number(e.target.value))}>{ergebnis.map((x) => <option key={x.nr} value={x.nr}>{x.nr}. {lv.abrechnung?.rechnungen.find((y) => y.nr === x.nr)?.art === 'schluss' ? 'Schlussrechnung' : 'Teilrechnung'}</option>)}</select></label>
            <span className="spacer" />
            <span className="muted small">gespeicherter Stand:</span>
            <a className="btn small" href={api.exportUrl(lv.id, 'kostensplit-pdf', `?nr=${r.nr}`)} target="_blank" rel="noreferrer">PDF</a>
            <a className="btn small" href={api.exportUrl(lv.id, 'kostensplit-xlsx')} target="_blank" rel="noreferrer">Excel, alle Rechnungen</a>
          </div>
          <table className="grid">
            <thead><tr><th>Kostenträger</th><th className="num">Auftrag</th><th className="num">Gesamtleistung</th><th className="num">Anteil</th><th className="num">Rücklass</th><th className="num">Bisherige</th><th className="num">Netto</th><th className="num">USt</th><th className="num">Brutto</th></tr></thead>
            <tbody>
              {r.zeilen.map((z) => <tr key={z.traegerId} className={z.traegerId ? '' : 'warn'}><td>{z.nr} {z.bezeichnung}</td><td className="num muted">{formatDecimal(z.auftrag)}</td><td className="num">{formatDecimal(z.gesamtleistung)}</td><td className="num">{formatDecimal(z.anteilProzent)} %</td><td className="num">{formatDecimal(z.ruecklass)}</td><td className="num">{formatDecimal(z.bisherige)}</td><td className="num">{formatDecimal(z.netto)}</td><td className="num">{formatDecimal(z.ust)}</td><td className="num"><strong>{formatDecimal(z.brutto)}</strong></td></tr>)}
              <tr className="sum"><td>Rechnung</td><td className="num">{formatDecimal(r.summe.auftrag)}</td><td className="num">{formatDecimal(r.summe.gesamtleistung)}</td><td /><td className="num">{formatDecimal(r.summe.ruecklass)}</td><td className="num">{formatDecimal(r.summe.bisherige)}</td><td className="num">{formatDecimal(r.summe.netto)}</td><td className="num">{formatDecimal(r.summe.ust)}</td><td className="num">{formatDecimal(r.summe.brutto)}</td></tr>
            </tbody>
          </table>
        </>}
        <h4>Abweichende Schlüssel in %</h4>
        <p className="muted small">Leer lassen heißt, der allgemeinere Schlüssel gilt (grau angezeigt). Klick auf eine Leistungsgruppe zeigt ihre Positionen.</p>
        <table className="grid">
          <thead><tr><th>Nr.</th><th>Bezeichnung</th>{s.traeger.map((t) => <th key={t.id} className="num">{t.bezeichnung || t.nr}</th>)}<th className="num">Summe</th><th>Es gilt</th></tr></thead>
          <tbody>
            {lv.leistungsgruppen.filter((l) => positionen.some((p) => p.lg === l.nr)).flatMap((l) => {
              const eigene = positionen.filter((p) => p.lg === l.nr && s.positionen?.[p.key]).length;
              const vorgabeLg = s.lgs?.[l.nr] ? undefined : standard;
              return [
                <tr key={l.nr}><td className="mono"><button className="link" aria-expanded={offeneLg === l.nr} onClick={() => setOffeneLg(offeneLg === l.nr ? null : l.nr)}>{offeneLg === l.nr ? '▾' : '▸'} {l.nr}</button></td><td>{l.ueberschrift}{eigene > 0 && <span className="muted small"> ({eigene} {eigene === 1 ? 'Position' : 'Positionen'} abweichend)</span>}</td>{felder('lgs', l.nr, `LG ${l.nr}`, vorgabeLg)}<td className="num">{summeText(s.lgs?.[l.nr])}</td><td className="muted small">{s.lgs?.[l.nr] ? 'Schlüssel der LG' : 'Standard'}</td></tr>,
                ...(offeneLg === l.nr ? positionen.filter((p) => p.lg === l.nr).map((p) => {
                  const g = splitSchluessel(s, l.nr, p.key, p.pos);
                  return <tr key={p.key} className="unterzeile"><td className="mono">{p.key}</td><td>{p.pos.stichwort ?? p.pos.stichwortKurz}</td>{felder('positionen', p.key, `Position ${p.key}`, g.herkunft === 'position' || g.herkunft === 'tops' ? undefined : g.verteilung)}<td className="num">{summeText(s.positionen?.[p.key])}</td><td className="muted small">{HERKUNFT[g.herkunft]}</td></tr>;
                }) : []),
              ];
            })}
          </tbody>
        </table>
      </>}
    </section>
  );
}
