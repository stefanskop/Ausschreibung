import { useEffect, useState } from 'react';
import {
  eintragsBetrag,
  formatDecimal,
  KOSTENGRUPPEN,
  KOSTENSTUFEN,
  neuerKostenEintrag,
  normalizeDecimal,
  type Kostenplan,
  type Kostenverfolgung,
} from '@ausschreibung/core';
import { api, type Projekt } from './api';
import { darfBearbeiten, useBenutzer } from './App';

const dez = (v?: string) => (v ? formatDecimal(v, 2) : '');
const zahl = (v: string) => normalizeDecimal(v.replace(/\./g, '').replace(',', '.'));
const LV_ART: Record<string, string> = { 'ausschreibungs-lv': 'Ausschreibung', 'angebots-lv': 'Auftrag/Angebot', leistungsbuch: 'LB' };

/** Kostenplanung (ÖNORM B 1801-1) und Kostenverfolgung eines Projekts */
export function Kosten({ projektId, onClose, onOpen }: { projektId: string; onClose: () => void; onOpen: (lvId: string) => void }) {
  const darf = darfBearbeiten(useBenutzer());
  const [projekt, setProjekt] = useState<Projekt | null>(null);
  const [plan, setPlan] = useState<Kostenplan | null>(null);
  const [verfolgung, setVerfolgung] = useState<Kostenverfolgung | null>(null);
  const [dirty, setDirty] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [meldung, setMeldung] = useState<string | null>(null);

  const laden = () => api.kosten(projektId).then((r) => { setProjekt(r.projekt); setPlan(r.plan); setVerfolgung(r.verfolgung); setDirty(false); }).catch((e) => setFehler(String(e.message ?? e)));
  useEffect(() => { laden(); }, [projektId]);

  if (fehler) return <main className="pad"><div className="error">{fehler}</div><button className="btn" onClick={onClose}>Zurück</button></main>;
  if (!plan || !verfolgung || !projekt) return <main className="pad muted">Lade …</main>;

  const aendern = (fn: (p: Kostenplan) => void) => { const n = structuredClone(plan); fn(n); setPlan(n); setDirty(true); };
  const speichern = async () => {
    try { await api.kostenplanSpeichern(projektId, plan); await laden(); setMeldung('Kostenplan gespeichert.'); }
    catch (e) { setMeldung(`Fehler: ${(e as Error).message}`); }
  };
  const planSumme = plan.eintraege.reduce((s, e) => s + Number(eintragsBetrag(e)), 0);

  return (
    <main className="pad kosten">
      <div className="row center">
        <button className="btn small" onClick={onClose}>← Zurück</button>
        <h2 style={{ margin: 0 }}>Kosten · {projekt.nummer ? `${projekt.nummer} ` : ''}{projekt.name}</h2>
        <span className="spacer" />
        {meldung && <span className="muted">{meldung}</span>}
        {darf && <button className="btn primary" disabled={!dirty} onClick={speichern}>Speichern</button>}
      </div>

      <section>
        <h3>Kostenverfolgung</h3>
        <p className="muted small">Budget aus dem Kostenplan, Kostenberechnung aus den Preisen noch nicht vergebener Ausschreibungs-LVs, Aufträge und Abrechnung aus den Auftrags-LVs. Ordnen Sie LVs in den Projektdaten des LV einer Kostengruppe zu.</p>
        <table className="grid">
          <thead><tr><th>KG</th><th>Bezeichnung</th><th className="num">Budget</th><th className="num">Kostenberechnung</th><th className="num">Auftrag</th><th className="num">Abgerechnet</th><th className="num">Prognose</th><th className="num">Abweichung</th><th>Ausschöpfung</th></tr></thead>
          <tbody>
            {verfolgung.zeilen.filter((z) => z.budget !== '0.00' || z.lvs.length).map((z) => {
              const ueber = Number(z.abweichung) > 0;
              const anteil = Number(z.budget) ? Math.min(100, (Number(z.prognose) / Number(z.budget)) * 100) : 0;
              return (
                <tr key={z.kg}>
                  <td className="mono">{z.kg}</td>
                  <td>{z.titel}
                    {z.lvs.map((l) => <div key={l.id} className="small"><a href="#" onClick={(e) => { e.preventDefault(); onOpen(l.id); }}>{l.bezeichnung}</a> <span className="muted">({LV_ART[l.art] ?? l.art})</span></div>)}
                  </td>
                  <td className="num">{dez(z.budget)}</td>
                  <td className="num">{dez(z.berechnet)}</td>
                  <td className="num">{dez(z.auftrag)}</td>
                  <td className="num">{dez(z.abgerechnet)}</td>
                  <td className="num">{dez(z.prognose)}</td>
                  <td className={`num ${ueber ? 'ueberschritten' : ''}`}>{Number(z.budget) ? dez(z.abweichung) : ''}</td>
                  <td>{Number(z.budget) > 0 && <div className="balken" title={`${anteil.toFixed(0)} %`}><span className={ueber ? 'ueber' : ''} style={{ width: `${anteil}%` }} /></div>}</td>
                </tr>
              );
            })}
            <tr className="sum">
              <td /><td>Summe netto</td>
              <td className="num">{dez(verfolgung.summe.budget)}</td><td className="num">{dez(verfolgung.summe.berechnet)}</td><td className="num">{dez(verfolgung.summe.auftrag)}</td>
              <td className="num">{dez(verfolgung.summe.abgerechnet)}</td><td className="num">{dez(verfolgung.summe.prognose)}</td>
              <td className={`num ${Number(verfolgung.summe.abweichung) > 0 ? 'ueberschritten' : ''}`}>{dez(verfolgung.summe.abweichung)}</td><td />
            </tr>
          </tbody>
        </table>
        {verfolgung.ohneKostengruppe.length > 0 && (
          <p className="small muted">Ohne Kostengruppe: {verfolgung.ohneKostengruppe.map((l, i) => <span key={l.id}>{i > 0 && ', '}<a href="#" onClick={(e) => { e.preventDefault(); onOpen(l.id); }}>{l.bezeichnung}</a></span>)}</p>
        )}
      </section>

      <section>
        <h3>Kostenplan</h3>
        <fieldset className="plain" disabled={!darf}>
          <div className="row center">
            <label className="inline">Kostenstufe
              <select value={plan.stufe ?? ''} onChange={(e) => aendern((p) => { p.stufe = (e.target.value || undefined) as Kostenplan['stufe']; })}>
                {KOSTENSTUFEN.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className="inline">Stand<input type="date" value={plan.stand ?? ''} onChange={(e) => aendern((p) => { p.stand = e.target.value || undefined; })} /></label>
            <label className="inline">BGF m²<input className="num w6" defaultValue={plan.bgf?.replace('.', ',') ?? ''} onBlur={(e) => aendern((p) => { p.bgf = zahl(e.target.value); })} /></label>
            {plan.bgf && Number(plan.bgf) > 0 && <span className="muted">{formatDecimal(String((planSumme / Number(plan.bgf)).toFixed(2)), 2)} €/m² BGF</span>}
          </div>
          <table className="grid">
            <thead><tr><th>KG</th><th>Bezeichnung</th><th className="num">Menge</th><th>EH</th><th className="num">Kennwert €</th><th className="num">Betrag netto €</th><th /></tr></thead>
            <tbody>
              {plan.eintraege.map((e) => {
                const set = (fn: (x: typeof e) => void) => aendern((p) => { const t = p.eintraege.find((y) => y.id === e.id); if (t) fn(t); });
                return (
                  <tr key={e.id}>
                    <td>
                      <select value={e.kg[0]} onChange={(ev) => set((t) => { t.kg = ev.target.value; })}>
                        {KOSTENGRUPPEN.map((g) => <option key={g.kg} value={g.kg}>{g.kg} {g.titel}</option>)}
                      </select>
                    </td>
                    <td><input className="breit" defaultValue={e.bezeichnung} onBlur={(ev) => set((t) => { t.bezeichnung = ev.target.value; })} /></td>
                    <td className="num"><input className="num w6" defaultValue={e.menge?.replace('.', ',') ?? ''} onBlur={(ev) => set((t) => { t.menge = zahl(ev.target.value); })} /></td>
                    <td><input className="w4" defaultValue={e.einheit ?? ''} onBlur={(ev) => set((t) => { t.einheit = ev.target.value || undefined; })} /></td>
                    <td className="num"><input className="num w6" defaultValue={e.kennwert?.replace('.', ',') ?? ''} onBlur={(ev) => set((t) => { t.kennwert = zahl(ev.target.value); })} /></td>
                    <td className="num"><input className="num w8" placeholder={e.menge && e.kennwert ? dez(eintragsBetrag({ ...e, betrag: undefined })) : ''} defaultValue={e.betrag?.replace('.', ',') ?? ''} onBlur={(ev) => set((t) => { t.betrag = zahl(ev.target.value); })} title="Leer lassen = Menge × Kennwert" /></td>
                    <td><button className="btn tiny danger" onClick={() => aendern((p) => { p.eintraege = p.eintraege.filter((y) => y.id !== e.id); })}>×</button></td>
                  </tr>
                );
              })}
              <tr className="sum"><td /><td>Summe Kostenplan netto</td><td colSpan={3} /><td className="num">{formatDecimal(planSumme.toFixed(2), 2)}</td><td /></tr>
            </tbody>
          </table>
          <button className="btn small" onClick={() => aendern((p) => { p.eintraege.push(neuerKostenEintrag('2')); })}>+ Kostenposition</button>
        </fieldset>
      </section>
    </main>
  );
}
