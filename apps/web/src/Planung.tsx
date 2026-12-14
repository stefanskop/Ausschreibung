import { useMemo, useState } from 'react';
import {
  formatDecimal, leerePlanung, neuesDiagramm, planungFesthalten, planungRechnen, PLANUNGS_VERLAEUFE,
  type Leistungsverzeichnis, type Planung as PlanungDaten, type PlanungsVerlauf,
} from '@ausschreibung/core';
import { api } from './api';

interface Props {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  meldung: (text: string, fehler?: boolean) => void;
}

const dez = (v?: string) => (v && Number(v) ? formatDecimal(v, 2) : '');
const monatName = (m: string) => { const [y, mo] = m.split('-'); return `${mo}/${y}`; };

/** Leistungs- und Mittelabflussplanung (Erst- und Folgeplanung) */
export function Planung({ lv, schreibrecht, mutate, meldung }: Props) {
  const [stichtag, setStichtag] = useState('');
  const p = lv.planung;
  const ergebnis = useMemo(() => (p ? planungRechnen(lv, { stichtag: stichtag || undefined }) : undefined), [lv, p, stichtag]);
  const aendern = (fn: (x: PlanungDaten) => void) => mutate((d) => { d.planung ??= leerePlanung(); fn(d.planung); });

  if (!p || !ergebnis) {
    return (
      <main className="pad">
        <h3>Leistungs- und Mittelabflussplanung</h3>
        <p className="muted">Verteilen Sie die Leistung des LV mit Planungsdiagrammen (Zeitraum und Verlauf) auf Monate. Die Erstplanung zeigt den geplanten
          Leistungs- bzw. Mittelabfluss; die Folgeplanung zu einem Stichtag setzt die abgerechneten Mengen als Ist ein und verteilt die Restleistung neu.</p>
        {schreibrecht && <button className="btn primary" onClick={() => mutate((d) => { d.planung = leerePlanung(); })}>Planung anlegen</button>}
      </main>
    );
  }
  const max = Math.max(1, ...ergebnis.monate.map((z) => Math.max(Number(z.plan), Number(z.prognose))));
  const diagrammWahl = (id: string) => (
    <select disabled={!schreibrecht} value={p.zuordnung[id] ?? ''} onChange={(e) => aendern((x) => { if (e.target.value) x.zuordnung[id] = e.target.value; else delete x.zuordnung[id]; })}>
      <option value="">– übernommen –</option>
      {p.diagramme.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
    </select>
  );
  return (
    <main className="pad planung">
      <div className="row center">
        <h3 style={{ margin: 0 }}>Leistungs- und Mittelabflussplanung</h3>
        <span className="spacer" />
        <label className="inline" title="Leer = Erstplanung; mit Stichtag = Folgeplanung mit den abgerechneten Mengen bis zu diesem Tag">Stichtag Folgeplanung<input type="date" value={stichtag} onChange={(e) => setStichtag(e.target.value)} /></label>
        {schreibrecht && <button className="btn small" title="Aktuelles Ergebnis zum späteren Vergleich festhalten" onClick={() => { mutate((d) => planungFesthalten(d, ergebnis)); meldung('Planungsstand festgehalten.'); }}>Stand festhalten</button>}
        <a className="btn small" href={api.exportUrl(lv.id, 'planung-xlsx', stichtag ? `?stichtag=${stichtag}` : '')} target="_blank" rel="noreferrer">Excel</a>
        {schreibrecht && <button className="btn small danger" onClick={() => { if (confirm('Planung dieses LV löschen?')) mutate((d) => { delete d.planung; }); }}>Planung löschen</button>}
      </div>

      <div className="planung-grundlagen">
        <section>
          <h4>Planungsdiagramme</h4>
          <table className="grid">
            <thead><tr><th>Standard</th><th>Bezeichnung</th><th>Beginn</th><th>Ende</th><th>Verlauf</th><th /></tr></thead>
            <tbody>
              {p.diagramme.map((d) => {
                const set = (fn: (x: typeof d) => void) => aendern((x) => { const t = x.diagramme.find((y) => y.id === d.id); if (t) fn(t); });
                return (
                  <tr key={d.id}>
                    <td><input type="radio" disabled={!schreibrecht} checked={p.standardId === d.id} onChange={() => aendern((x) => { x.standardId = d.id; })} /></td>
                    <td><input disabled={!schreibrecht} value={d.name} onChange={(e) => set((t) => { t.name = e.target.value; })} /></td>
                    <td><input type="date" disabled={!schreibrecht} value={d.beginn} onChange={(e) => e.target.value && set((t) => { t.beginn = e.target.value; })} /></td>
                    <td><input type="date" disabled={!schreibrecht} value={d.ende} onChange={(e) => e.target.value && set((t) => { t.ende = e.target.value; })} /></td>
                    <td><select disabled={!schreibrecht} value={d.verlauf} onChange={(e) => set((t) => { t.verlauf = e.target.value as PlanungsVerlauf; })}>{Object.entries(PLANUNGS_VERLAEUFE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
                    <td>{schreibrecht && p.diagramme.length > 1 && <button className="btn tiny danger" onClick={() => aendern((x) => {
                      x.diagramme = x.diagramme.filter((y) => y.id !== d.id);
                      for (const [k, v] of Object.entries(x.zuordnung)) if (v === d.id) delete x.zuordnung[k];
                      if (x.standardId === d.id) x.standardId = x.diagramme[0]?.id;
                    })}>×</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {schreibrecht && <button className="btn small" onClick={() => aendern((x) => { const letzte = x.diagramme.at(-1); x.diagramme.push(neuesDiagramm(`Diagramm ${x.diagramme.length + 1}`, letzte?.beginn, 3)); })}>+ Diagramm</button>}
          <div className="row center" style={{ marginTop: 8 }}>
            <label className="inline">Planmenge
              <select disabled={!schreibrecht} value={p.mengenbasis ?? 'prognose'} onChange={(e) => aendern((x) => { x.mengenbasis = e.target.value as 'prognose' | 'lv'; })}>
                <option value="prognose">Prognosemenge, sonst LV-Menge</option><option value="lv">LV-Menge</option>
              </select>
            </label>
          </div>
        </section>
        <section>
          <h4>Zuordnung</h4>
          <p className="muted small">Ohne Zuordnung gilt das Diagramm der übergeordneten Gruppe, zuletzt das Standarddiagramm.</p>
          <div className="planung-zuordnung">
            {lv.leistungsgruppen.map((lg) => (
              <div key={lg.id}>
                <div className="row center"><span className="mono">{lg.nr}</span><span className="grow">{lg.ueberschrift}</span>{diagrammWahl(lg.id)}</div>
                {lg.ulgs.map((u) => (
                  <div key={u.id} className="row center einzug"><span className="mono">{lg.nr}{u.nr}</span><span className="grow muted">{u.ueberschrift}</span>{diagrammWahl(u.id)}</div>
                ))}
              </div>
            ))}
          </div>
        </section>
      </div>

      <h4>{stichtag ? `Folgeplanung zum ${stichtag.split('-').reverse().join('.')}` : 'Erstplanung'} <span className="muted small">· Beträge netto ohne Nachlass</span></h4>
      {ergebnis.hinweise.map((h) => <p key={h} className="muted small">{h}</p>)}
      <table className="grid planung-tabelle">
        <thead><tr><th>Monat</th><th className="num">Erstplanung</th>{stichtag && <th className="num">Ist</th>}{stichtag && <th className="num">Folgeplanung</th>}<th className="num">kumuliert</th><th className="num">Lohnstunden</th><th>Verlauf</th></tr></thead>
        <tbody>
          {ergebnis.monate.map((z) => {
            const wert = stichtag ? z.prognose : z.plan;
            const vergangen = stichtag && `${z.monat}-01` <= stichtag;
            return (
              <tr key={z.monat} className={vergangen ? 'vergangen' : ''}>
                <td>{monatName(z.monat)}</td>
                <td className="num">{dez(z.plan)}</td>
                {stichtag && <td className="num">{dez(z.ist)}</td>}
                {stichtag && <td className="num">{dez(z.prognose)}</td>}
                <td className="num">{dez(stichtag ? z.prognoseKumuliert : z.planKumuliert)}</td>
                <td className="num">{Number(z.stunden) ? formatDecimal(z.stunden, 1) : ''}</td>
                <td><div className="balken breit" title={dez(wert)}><span style={{ width: `${(Number(wert) / max) * 100}%` }} /></div></td>
              </tr>
            );
          })}
          <tr className="sum"><td>Summe</td><td className="num">{dez(ergebnis.summePlan)}</td>{stichtag && <td className="num">{dez(ergebnis.summeIst)}</td>}{stichtag && <td className="num">{dez(ergebnis.summePrognose)}</td>}<td /><td className="num">{Number(ergebnis.stunden) ? formatDecimal(ergebnis.stunden, 1) : ''}</td><td /></tr>
        </tbody>
      </table>
      {!!p.staende?.length && (
        <>
          <h4>Festgehaltene Stände</h4>
          <table className="grid">
            <thead><tr><th>Datum</th><th>Art</th><th className="num">Summe</th><th /></tr></thead>
            <tbody>
              {p.staende.map((s) => (
                <tr key={s.id}>
                  <td>{s.datum.split('-').reverse().join('.')}</td>
                  <td>{s.art === 'folge' ? `Folgeplanung zum ${s.stichtag?.split('-').reverse().join('.')}` : 'Erstplanung'}</td>
                  <td className="num">{dez(s.monate.reduce((a, m) => a + Number(m.betrag), 0).toFixed(2))}</td>
                  <td>{schreibrecht && <button className="btn tiny danger" onClick={() => aendern((x) => { x.staende = x.staende!.filter((y) => y.id !== s.id); })}>×</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </main>
  );
}
