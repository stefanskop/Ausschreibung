import { useMemo, useState } from 'react';
import {
  allePositionen, formatDecimal, leererTarif, newId, normalizeDecimal, positionsSchluessel, tarifrechnungAnlegen, tarifrechnungRechnen, tarifStatistik,
  type Kontrahententarif, type Leistungsverzeichnis, type Tarifrechnung,
} from '@ausschreibung/core';
import { api } from './api';

interface Props {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  meldung: (text: string, fehler?: boolean) => void;
}

const d2 = (v?: string) => (v === undefined ? '' : formatDecimal(v, 2));
const d3 = (v?: string) => (v === undefined ? '' : formatDecimal(v, 3));
const zahl = (v: string) => normalizeDecimal(v.trim().replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
const lgListe = (t: string) => { const l = t.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean).map((x) => x.padStart(2, '0')); return l.length ? l : undefined; };
const datum = (d?: string) => (d ? d.split('-').reverse().join('.') : '');

/** Kontrahenten- und Jahresbauverträge: Tarifrechnungen nach diesem LV */
export function Tarifrechnungen({ lv, schreibrecht, mutate, meldung }: Props) {
  const ro = !schreibrecht;
  const t = lv.kontrahenten ?? leererTarif();
  const [aktivId, setAktivId] = useState<string | null>(t.rechnungen.at(-1)?.id ?? null);
  const [suche, setSuche] = useState('');
  const [nurMitMenge, setNurMitMenge] = useState(false);
  const tAendern = (fn: (x: Kontrahententarif) => void) => mutate((d) => { d.kontrahenten ??= leererTarif(); fn(d.kontrahenten); });
  const rAendern = (id: string, fn: (r: Tarifrechnung) => void) => tAendern((x) => { const r = x.rechnungen.find((y) => y.id === id); if (r) fn(r); });
  const aktiv = t.rechnungen.find((r) => r.id === aktivId);
  const ergebnis = useMemo(() => (aktiv ? tarifrechnungRechnen(lv, aktiv) : undefined), [lv, aktiv]);
  const summen = useMemo(() => new Map(t.rechnungen.map((r) => [r.id, tarifrechnungRechnen(lv, r)])), [lv, t.rechnungen]);
  const stat = useMemo(() => tarifStatistik(lv), [lv]);
  const positionen = useMemo(() => [...allePositionen(lv)].filter((k) => k.pos.einheit !== undefined).map((k) => ({ key: positionsSchluessel(k.nr, k.pos.mfv), lg: k.lg.nr, stichwort: k.pos.stichwort ?? k.pos.stichwortKurz ?? '', einheit: k.pos.einheit, ep: k.pos.einheitspreis })), [lv]);
  const zeilen = positionen.filter((p) => (!nurMitMenge || aktiv?.mengen[p.key]) && (!suche || `${p.key} ${p.stichwort}`.toLowerCase().includes(suche.toLowerCase())));

  return (
    <>
      <section>
        <h3>Tarif</h3>
        <div className="row center wrap">
          <label className="inline">Erhöhung Lohn %<input className="num w6" disabled={ro} key={`el${t.erhoehungLohnProzent}`} defaultValue={t.erhoehungLohnProzent?.replace('.', ',') ?? ''} onBlur={(e) => tAendern((x) => { x.erhoehungLohnProzent = zahl(e.target.value); })} /></label>
          <label className="inline">Erhöhung Sonstiges %<input className="num w6" disabled={ro} key={`es${t.erhoehungSonstigesProzent}`} defaultValue={t.erhoehungSonstigesProzent?.replace('.', ',') ?? ''} onBlur={(e) => tAendern((x) => { x.erhoehungSonstigesProzent = zahl(e.target.value); })} /></label>
          <label className="inline">für LG<input className="w8" disabled={ro} key={`eg${t.erhoehungLgs?.join()}`} defaultValue={t.erhoehungLgs?.join(', ') ?? ''} placeholder="alle" onBlur={(e) => tAendern((x) => { x.erhoehungLgs = lgListe(e.target.value); })} /></label>
          <label className="inline">USt %<input className="num w4" disabled={ro} key={`u${t.ustProzent}`} defaultValue={t.ustProzent?.replace('.', ',') ?? ''} placeholder="20" onBlur={(e) => tAendern((x) => { x.ustProzent = zahl(e.target.value); })} /></label>
        </div>
        <table className="grid kompakt">
          <thead><tr><th>Zu-/Abschlag</th><th className="num">%</th><th>auf LG</th><th /></tr></thead>
          <tbody>
            {t.zuschlaege.map((z) => (
              <tr key={z.id}>
                <td><input disabled={ro} defaultValue={z.bezeichnung} onBlur={(e) => tAendern((x) => { const y = x.zuschlaege.find((q) => q.id === z.id); if (y) y.bezeichnung = e.target.value.trim() || 'Zuschlag'; })} aria-label="Zuschlag Bezeichnung" /></td>
                <td className="num"><input className="num w6" disabled={ro} defaultValue={z.prozent.replace('.', ',')} onBlur={(e) => tAendern((x) => { const y = x.zuschlaege.find((q) => q.id === z.id); if (y) y.prozent = zahl(e.target.value) ?? '0'; })} aria-label="Zuschlag Prozent" /></td>
                <td><input className="w8" disabled={ro} defaultValue={z.lgs?.join(', ') ?? ''} placeholder="alle" onBlur={(e) => tAendern((x) => { const y = x.zuschlaege.find((q) => q.id === z.id); if (y) y.lgs = lgListe(e.target.value); })} aria-label="Zuschlag LG" /></td>
                <td>{!ro && <button className="btn tiny" onClick={() => tAendern((x) => { x.zuschlaege = x.zuschlaege.filter((q) => q.id !== z.id); })}>×</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!ro && <button className="btn small" onClick={() => tAendern((x) => { x.zuschlaege.push({ id: newId('tz'), bezeichnung: 'Zuschlag', prozent: '0' }); })}>+ Zu-/Abschlag</button>}
      </section>

      <section>
        <div className="row center">
          <h3>Rechnungen</h3>
          <span className="spacer" />
          <a className="btn small" href={api.exportUrl(lv.id, 'tarifstatistik-xlsx')} title="Mengen aller Rechnungen je Position und Rechnungsliste">Statistik (Excel)</a>
          {!ro && <button className="btn small primary" onClick={() => { let id = ''; if (mutate((d) => { id = tarifrechnungAnlegen(d).id; })) setAktivId(id); }}>+ Rechnung</button>}
        </div>
        {t.rechnungen.length > 0 ? (
          <table className="grid tarif-rechnungen">
            <thead><tr><th>Nr.</th><th>Datum</th><th>Auftrag</th><th className="num">Netto</th><th className="num">Brutto</th><th>bezahlt</th></tr></thead>
            <tbody>
              {t.rechnungen.map((r) => (
                <tr key={r.id} className={`klickbar${r.id === aktivId ? ' aktiv' : ''}`} onClick={() => setAktivId(r.id)}>
                  <td>{r.nr}</td><td>{datum(r.datum)}</td><td>{r.auftrag}</td><td className="num">{d2(summen.get(r.id)?.netto)}</td><td className="num">{d2(summen.get(r.id)?.brutto)}</td>
                  <td><input type="checkbox" disabled={ro} checked={!!r.bezahlt} onClick={(e) => e.stopPropagation()} onChange={(e) => rAendern(r.id, (x) => { x.bezahlt = e.target.checked || undefined; })} aria-label={`Rechnung ${r.nr} bezahlt`} /></td>
                </tr>
              ))}
              <tr className="summe"><td colSpan={3}>Statistik: {stat.zeilen.length} Positionen abgerechnet</td><td className="num">{d2(stat.summe)}</td><td colSpan={2} className="muted small">(ohne Erhöhungen/Zuschläge)</td></tr>
            </tbody>
          </table>
        ) : <p className="muted">Noch keine Rechnungen. Für Kontrahenten- und Jahresbauverträge werden einzelne Aufträge nach den Tarifpreisen dieses LV abgerechnet.</p>}
      </section>

      {aktiv && ergebnis && (
        <section className="tarif-rechnung">
          <div className="row center">
            <h3>Rechnung {aktiv.nr}</h3>
            <span className="spacer" />
            <a className="btn small" href={api.exportUrl(lv.id, 'tarifrechnung-pdf', `?r=${aktiv.id}`)} target="_blank" rel="noreferrer">PDF</a>
            {!ro && <button className="btn small danger" onClick={() => { if (confirm(`Rechnung ${aktiv.nr} löschen?`)) { tAendern((x) => { x.rechnungen = x.rechnungen.filter((y) => y.id !== aktiv.id); }); setAktivId(null); } }}>Löschen</button>}
          </div>
          <div className="formgrid">
            <label>Nr.<input key={`${aktiv.id}n`} disabled={ro} defaultValue={aktiv.nr} onBlur={(e) => rAendern(aktiv.id, (x) => { x.nr = e.target.value.trim() || x.nr; })} /></label>
            <label>Datum<input type="date" disabled={ro} value={aktiv.datum ?? ''} onChange={(e) => rAendern(aktiv.id, (x) => { x.datum = e.target.value || undefined; })} /></label>
            <label className="breit">Auftrag / Objekt<input key={`${aktiv.id}a`} disabled={ro} defaultValue={aktiv.auftrag ?? ''} placeholder="z.B. Auftrag 4711, Hauptstraße 5" onBlur={(e) => rAendern(aktiv.id, (x) => { x.auftrag = e.target.value.trim() || undefined; })} /></label>
            <label>Leistung von<input type="date" disabled={ro} value={aktiv.leistungVon ?? ''} onChange={(e) => rAendern(aktiv.id, (x) => { x.leistungVon = e.target.value || undefined; })} /></label>
            <label>bis<input type="date" disabled={ro} value={aktiv.leistungBis ?? ''} onChange={(e) => rAendern(aktiv.id, (x) => { x.leistungBis = e.target.value || undefined; })} /></label>
            <label className="breit">Rechnungstext<textarea key={`${aktiv.id}t`} rows={2} disabled={ro} defaultValue={aktiv.text ?? ''} onBlur={(e) => rAendern(aktiv.id, (x) => { x.text = e.target.value.trim() || undefined; })} /></label>
          </div>
          <div className="row center">
            <input placeholder="Position suchen" value={suche} onChange={(e) => setSuche(e.target.value)} aria-label="Position suchen" />
            <label className="inline"><input type="checkbox" checked={nurMitMenge} onChange={(e) => setNurMitMenge(e.target.checked)} /> nur mit Menge</label>
            {!ro && Object.keys(aktiv.mengen).length > 0 && <button className="btn small" onClick={() => { if (confirm('Alle Mengen dieser Rechnung löschen?')) rAendern(aktiv.id, (x) => { x.mengen = {}; }); }}>Mengen löschen</button>}
          </div>
          <div className="table-wrap kurz">
            <table className="grid kompakt">
              <thead><tr><th>Pos.-Nr.</th><th>Kurztext</th><th>EH</th><th className="num">EP</th><th className="num">Menge</th><th className="num">Betrag</th></tr></thead>
              <tbody>
                {zeilen.map((p) => (
                  <tr key={p.key}>
                    <td className="mono">{p.key}</td><td>{p.stichwort}</td><td>{p.einheit}</td><td className="num">{d2(p.ep)}</td>
                    <td className="num"><input key={`${aktiv.id}${p.key}${aktiv.mengen[p.key] ?? ''}`} className="num w8" disabled={ro} defaultValue={aktiv.mengen[p.key] ? formatDecimal(aktiv.mengen[p.key]!, 3) : ''} aria-label={`Menge ${p.key}`}
                      onBlur={(e) => { const v = zahl(e.target.value); if (v === aktiv.mengen[p.key]) return; rAendern(aktiv.id, (x) => { if (v && Number(v) !== 0) x.mengen[p.key] = v; else delete x.mengen[p.key]; }); }} /></td>
                    <td className="num">{d2(ergebnis.zeilen.find((z) => z.key === p.key)?.betrag)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <table className="grid kompakt zusammenstellung">
            <tbody>
              {ergebnis.lgs.map((g) => (
                <tr key={g.lg}><td>LG {g.lg} {g.titel}</td><td className="num muted small">{Number(g.erhoehungLohn) || Number(g.erhoehungSonstiges) ? `+ Erhöhung ${d2((Number(g.erhoehungLohn) + Number(g.erhoehungSonstiges)).toFixed(2))}` : ''}</td><td className="num">{d2(g.summe)}</td></tr>
              ))}
              <tr className="summe"><td colSpan={2}>Leistungssumme</td><td className="num">{d2(ergebnis.leistung)}</td></tr>
              {ergebnis.zuschlaege.map((z, i) => <tr key={i}><td>{z.bezeichnung} {formatDecimal(z.prozent, 2)} %</td><td className="num muted small">von {d2(z.basis)}</td><td className="num">{d2(z.betrag)}</td></tr>)}
              <tr className="summe"><td colSpan={2}>Netto</td><td className="num">{d2(ergebnis.netto)}</td></tr>
              <tr><td colSpan={2}>USt {formatDecimal(ergebnis.ustProzent, 0)} %</td><td className="num">{d2(ergebnis.ust)}</td></tr>
              <tr className="summe"><td colSpan={2}>Brutto</td><td className="num">{d2(ergebnis.brutto)}</td></tr>
            </tbody>
          </table>
          {ergebnis.unbekannt.length > 0 && <p className="error small">Mengen zu Positionen, die nicht im Tarif sind: {ergebnis.unbekannt.join(', ')}</p>}
        </section>
      )}
    </>
  );
}
