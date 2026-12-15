import { useEffect, useMemo, useState } from 'react';
import {
  aufmassblaetter, bautagebuchStundenOffen, bautagebuchStundenUebernehmen, basStundenCsvLesen, basStundenJeMonat, basVergleich, formatDecimal, newId, normalizeDecimal, stundennachkalkulation,
  type Bautagebuch, type BasStunden, type Controlling, type Leistungsverzeichnis, type StundenFilter,
} from '@ausschreibung/core';
import { api } from './api';

interface Props {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  meldung: (text: string, fehler?: boolean) => void;
}

const dez = (v: string | undefined, d = 2) => (v === undefined || v === '' ? '' : formatDecimal(v, d));
const zahl = (v: string) => normalizeDecimal(v.trim().replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
const heute = () => new Date().toISOString().slice(0, 10);
const vorzeichen = (v: string) => (v.startsWith('-') ? ' gut' : Number(v) ? ' schlecht' : '');

/** Stundenkontrolle über Bauarbeitsschlüssel: BAS-Tabelle, Ist-Stunden, BAS-Vergleich, Stundennachkalkulation */
export function Stundenkontrolle({ lv, schreibrecht, mutate, meldung }: Props) {
  const ro = !schreibrecht;
  const [filter, setFilter] = useState<StundenFilter>({});
  const [prognose, setPrognose] = useState<'lv' | 'prognose'>('lv');
  const [neu, setNeu] = useState<Partial<BasStunden>>({ datum: heute() });
  const vergleich = useMemo(() => basVergleich(lv, filter), [lv, filter]);
  const nk = useMemo(() => stundennachkalkulation(lv, { ...filter, prognose }), [lv, filter, prognose]);
  const monate = useMemo(() => basStundenJeMonat(lv), [lv]);
  const tabelle = lv.controlling?.basTabelle ?? [];
  const stunden = lv.controlling?.basStunden ?? [];
  const rechnungen = [...(lv.abrechnung?.rechnungen ?? [])].sort((a, b) => a.nr - b.nr);
  const bauteile = [...new Set(aufmassblaetter(lv).map((b) => b.bauteil).filter((x): x is string => !!x))].sort();
  const cAendern = (fn: (x: Controlling) => void) => mutate((d) => { d.controlling ??= { buchungen: [] }; fn(d.controlling); });
  const [tb, setTb] = useState<Bautagebuch | null>(null);
  useEffect(() => { if (lv.projektId) api.projekt(lv.projektId).then((p) => setTb((p.bautagebuch as Bautagebuch | undefined) ?? { eintraege: [] })).catch(() => setTb(null)); }, [lv.projektId]);
  const ausBtb = useMemo(() => bautagebuchStundenOffen(tb ?? undefined, lv), [tb, lv]);
  const zugeordnet = Object.values(lv.kalkulation?.positionen ?? {}).filter((p) => p.bas).length;

  const hinzu = () => {
    const h = zahl(neu.stunden ?? '');
    if (!neu.bas?.trim() || !h) { meldung('BAS und Stunden angeben.', true); return; }
    cAendern((x) => { (x.basStunden ??= []).push({ id: newId('bh'), ...neu, bas: neu.bas!.trim(), stunden: h }); });
    setNeu({ datum: neu.datum, lz: neu.lz, bauteil: neu.bauteil });
  };
  const csv = async (f?: File) => {
    if (!f) return;
    const r = basStundenCsvLesen(await f.text());
    if (r.stunden.length) cAendern((x) => { (x.basStunden ??= []).push(...r.stunden); });
    meldung(`${r.stunden.length} Stundenzeilen eingelesen${r.fehler.length ? `, ${r.fehler.length} übersprungen (${r.fehler.slice(0, 3).join('; ')})` : ''}.`, !r.stunden.length);
  };

  return (
    <>
      <section>
        <div className="row center wrap">
          <h3>Stundenkontrolle nach Bauarbeitsschlüssel</h3>
          <label className="inline">bis Leistungszeitraum
            <select value={filter.bisLz ?? ''} onChange={(e) => setFilter({ ...filter, bisLz: e.target.value ? Number(e.target.value) : undefined })}>
              <option value="">aktueller Stand</option>
              {rechnungen.map((r) => <option key={r.id} value={r.nr}>{r.nr}. Rechnung</option>)}
            </select>
          </label>
          {bauteile.length > 0 && (
            <label className="inline">Bauteil
              <select value={filter.bauteil ?? ''} onChange={(e) => setFilter({ ...filter, bauteil: e.target.value || undefined })}>
                <option value="">alle</option>
                {bauteile.map((b) => <option key={b}>{b}</option>)}
              </select>
            </label>
          )}
          <span className="spacer" />
          <a className="btn small" href={api.exportUrl(lv.id, 'liste-pdf', '?art=bas')} target="_blank" rel="noreferrer" title="Kontierungshilfe für Polier und Vorarbeiter">Kontierungsliste</a>
          <a className="btn small" href={api.exportUrl(lv.id, 'liste-pdf', '?art=basvergleich')} target="_blank" rel="noreferrer">BAS-Vergleich PDF</a>
          <a className="btn small" href={api.exportUrl(lv.id, 'controlling-xlsx')}>Excel</a>
        </div>
        <p className="muted small">
          Soll-Stunden = Aufwandswert der Kalkulation × Leistungsmenge, zugeordnet über die Spalte BAS in der Kalkulation ({zugeordnet} Positionen zugeordnet; ohne Zuordnung gilt BAS 0).
          Ist-Stunden aus den Stundenberichten unten. „?“ = nur Soll oder nur Ist vorhanden.
        </p>
        <table className="grid narrow">
          <thead><tr><th>BAS</th><th>Tätigkeit</th><th className="num">Soll-Std.</th><th className="num">Ist-Std.</th><th className="num">Delta</th><th className="num">Delta %</th><th>Positionen</th><th /></tr></thead>
          <tbody>
            {vergleich.zeilen.map((z) => {
              const t = tabelle.find((b) => b.nr === z.nr);
              return (
                <tr key={z.nr}>
                  <td className="mono">{z.nr}</td>
                  <td>
                    <input key={`${z.nr}-${t?.bezeichnung ?? ''}`} className="w16" disabled={ro} defaultValue={t?.bezeichnung ?? z.bezeichnung} placeholder="Bezeichnung"
                      onBlur={(e) => { const v = e.target.value.trim(); if (v === (t?.bezeichnung ?? z.bezeichnung)) return; cAendern((x) => { const l = (x.basTabelle ??= []); const b = l.find((y) => y.nr === z.nr); if (b) b.bezeichnung = v; else l.push({ nr: z.nr, bezeichnung: v }); }); }} />
                  </td>
                  <td className="num">{dez(z.sollStunden)}</td><td className="num">{dez(z.istStunden)}</td>
                  <td className={`num${vorzeichen(z.delta)}`}>{dez(z.delta)}</td>
                  <td className="num">{z.deltaProzent === '?' ? '?' : dez(z.deltaProzent)}</td>
                  <td className="mono small">{z.positionen.slice(0, 6).join(', ')}{z.positionen.length > 6 ? ` … (+${z.positionen.length - 6})` : ''}</td>
                  <td>{!ro && t && <button className="btn tiny danger" title="Aus der BAS-Tabelle entfernen" onClick={() => cAendern((x) => { x.basTabelle = x.basTabelle?.filter((y) => y.nr !== z.nr); })}>×</button>}</td>
                </tr>
              );
            })}
            {tabelle.filter((b) => !vergleich.zeilen.some((z) => z.nr === b.nr)).map((b) => (
              <tr key={b.nr} className="muted"><td className="mono">{b.nr}</td><td>{b.bezeichnung}</td><td colSpan={5} className="small">noch keine Soll- oder Ist-Stunden</td>
                <td>{!ro && <button className="btn tiny danger" onClick={() => cAendern((x) => { x.basTabelle = x.basTabelle?.filter((y) => y.nr !== b.nr); })}>×</button>}</td></tr>
            ))}
            <tr className="summe"><td /><td>Summe</td><td className="num">{dez(vergleich.summe.soll)}</td><td className="num">{dez(vergleich.summe.ist)}</td><td className={`num${vorzeichen(vergleich.summe.delta)}`}>{dez(vergleich.summe.delta)}</td><td colSpan={3} /></tr>
          </tbody>
        </table>
        {!ro && (
          <button className="btn small" onClick={() => {
            const nr = prompt('Nummer des Bauarbeitsschlüssels (0–9999)')?.trim();
            if (!nr) return;
            if (tabelle.some((b) => b.nr === nr)) { meldung(`BAS ${nr} ist schon angelegt.`, true); return; }
            const bezeichnung = prompt('Tätigkeit')?.trim() ?? '';
            cAendern((x) => { (x.basTabelle ??= []).push({ nr, bezeichnung }); x.basTabelle.sort((a, b) => Number(a.nr) - Number(b.nr)); });
          }}>+ Bauarbeitsschlüssel</button>
        )}
      </section>

      <section>
        <div className="row center wrap">
          <h3>Ist-Stunden (Stundenberichte)</h3>
          <span className="spacer" />
          {!ro && ausBtb.length > 0 && (
            <button className="btn small primary" title={ausBtb.map((x) => `${x.datum.split('-').reverse().join('.')} BAS ${x.bas}: ${x.stunden} h`).join('\n')}
              onClick={() => { let n = 0; mutate((d) => { n = bautagebuchStundenUebernehmen(d, ausBtb); }); meldung(`${n} Stundenberichte aus dem Bautagebuch übernommen.`); }}>
              {ausBtb.length} aus dem Bautagebuch übernehmen
            </button>
          )}
          {!ro && <label className="btn small" title="CSV mit Spalten BAS; Datum; Stunden; LZ; Bauteil; Text">CSV einlesen<input type="file" accept=".csv,.txt" hidden onChange={(e) => { void csv(e.target.files?.[0]); e.target.value = ''; }} /></label>}
        </div>
        <table className="grid narrow">
          <thead><tr><th>Datum</th><th>BAS</th><th>LZ</th><th>Bauteil</th><th className="num">Stunden</th><th>Text</th><th /></tr></thead>
          <tbody>
            {stunden.map((s) => (
              <tr key={s.id}>
                <td>{s.datum?.split('-').reverse().join('.')}</td><td className="mono">{s.bas}</td><td>{s.lz ?? ''}</td><td>{s.bauteil ?? ''}</td>
                <td className="num">{dez(s.stunden)}</td><td>{s.text ?? ''}</td>
                <td>{!ro && <button className="btn tiny danger" onClick={() => cAendern((x) => { x.basStunden = x.basStunden?.filter((y) => y.id !== s.id); })}>×</button>}</td>
              </tr>
            ))}
            {!ro && (
              <tr className="neu">
                <td><input type="date" value={neu.datum ?? ''} onChange={(e) => setNeu({ ...neu, datum: e.target.value || undefined })} /></td>
                <td><input className="w4" aria-label="BAS der neuen Zeile" list="bas-liste" value={neu.bas ?? ''} onChange={(e) => setNeu({ ...neu, bas: e.target.value })} /></td>
                <td><select aria-label="Leistungszeitraum" value={neu.lz ?? ''} onChange={(e) => setNeu({ ...neu, lz: e.target.value ? Number(e.target.value) : undefined })}><option value="">–</option>{rechnungen.map((r) => <option key={r.id} value={r.nr}>{r.nr}</option>)}</select></td>
                <td><input className="w6" aria-label="Bauteil" list="bauteil-liste" value={neu.bauteil ?? ''} onChange={(e) => setNeu({ ...neu, bauteil: e.target.value || undefined })} /></td>
                <td><input className="num w4" aria-label="Stunden der neuen Zeile" value={neu.stunden ?? ''} onChange={(e) => setNeu({ ...neu, stunden: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && hinzu()} /></td>
                <td><input className="w16" aria-label="Text" value={neu.text ?? ''} onChange={(e) => setNeu({ ...neu, text: e.target.value || undefined })} onKeyDown={(e) => e.key === 'Enter' && hinzu()} /></td>
                <td><button className="btn small" onClick={hinzu}>+</button></td>
              </tr>
            )}
          </tbody>
        </table>
        <datalist id="bas-liste">{tabelle.map((b) => <option key={b.nr} value={b.nr}>{b.bezeichnung}</option>)}</datalist>
        <datalist id="bauteil-liste">{bauteile.map((b) => <option key={b} value={b} />)}</datalist>
        {monate.zeilen.length > 0 && monate.monate.length > 1 && (
          <table className="grid narrow">
            <thead><tr><th>BAS</th>{monate.monate.map((m) => <th key={m} className="num">{m}</th>)}<th className="num">Summe</th></tr></thead>
            <tbody>{monate.zeilen.map((z) => <tr key={z.bas}><td className="mono">{z.bas}</td>{monate.monate.map((m) => <td key={m} className="num">{dez(z.jeMonat[m])}</td>)}<td className="num"><strong>{dez(z.summe)}</strong></td></tr>)}</tbody>
          </table>
        )}
      </section>

      <section>
        <div className="row center wrap">
          <h3>Stundennachkalkulation</h3>
          <label className="inline">Hochrechnung auf
            <select value={prognose} onChange={(e) => setPrognose(e.target.value as 'lv' | 'prognose')}><option value="lv">LV-Menge</option><option value="prognose">Prognosemenge</option></select>
          </label>
        </div>
        <p className="muted small">
          Ist-Stunden je BAS werden auf dessen Positionen im Verhältnis der Soll-Stunden verteilt{nk.nichtZugeordnet !== '0.00' && <>; {dez(nk.nichtZugeordnet)} h von Schlüsseln ohne Soll werden auf alle Positionen umgelegt</>}.
          Die Prognose rechnet die Ist-Stunden linear auf die {prognose === 'lv' ? 'LV-Menge' : 'Prognosemenge'} hoch; bei kleiner Leistungsmenge mit Vorsicht lesen.
        </p>
        {nk.zeilen.length ? (
          <div className="table-wrap">
            <table className="grid">
              <thead><tr><th>Pos.-Nr.</th><th>Kurztext</th><th>EH</th><th>BAS</th><th className="num">Leistung</th><th className="num">AW Soll</th><th className="num">Soll-Std.</th><th className="num">Ist-Std.</th><th className="num">AW Ist</th><th className="num">Abw. %</th><th className="num">Menge Prognose</th><th className="num">Soll gesamt</th><th className="num">Prognose Std.</th></tr></thead>
              <tbody>
                {nk.zeilen.map((z) => (
                  <tr key={z.key}>
                    <td className="mono">{z.key}</td><td>{z.stichwort}</td><td>{z.einheit}</td><td className="mono">{z.bas}</td>
                    <td className="num">{dez(z.menge, 3)}</td><td className="num">{dez(z.sollAw, 3)}</td><td className="num">{dez(z.sollStunden)}</td><td className="num">{dez(z.istStunden)}</td>
                    <td className="num">{dez(z.istAw, 3)}</td><td className={`num${z.abweichungProzent ? vorzeichen(z.abweichungProzent) : ''}`}>{dez(z.abweichungProzent)}</td>
                    <td className="num">{dez(z.prognoseMenge, 3)}</td><td className="num">{dez(z.sollGesamt)}</td><td className="num">{dez(z.prognoseStunden)}</td>
                  </tr>
                ))}
                <tr className="summe"><td /><td>Summe</td><td colSpan={4} /><td className="num">{dez(nk.summe.soll)}</td><td className="num">{dez(nk.summe.ist)}</td><td /><td className="num">{dez(nk.summe.abweichungProzent)}</td><td /><td className="num">{dez(nk.summe.sollGesamt)}</td><td className="num">{dez(nk.summe.prognose)}</td></tr>
              </tbody>
            </table>
          </div>
        ) : <p className="muted">Keine Positionen mit Leistungsmenge. Leistung kommt aus der letzten Rechnung oder dem Leistungsstand im Soll-Ist-Vergleich.</p>}
      </section>
    </>
  );
}
