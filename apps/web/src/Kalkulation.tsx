import { useEffect, useMemo, useState } from 'react';
import {
  allePositionen,
  formatDecimal,
  hatPreisanteile,
  kalkulationUebernehmen,
  kalkulationspreiseAktualisieren,
  komponenteAusBetriebsmittel,
  type Betriebsmittel,
  type Komponente,
  KOMPONENTEN_ARTEN,
  komponentenKatalog,
  leereKalkulation,
  mittellohn,
  neueKomponente,
  newId,
  normalizeDecimal,
  positionsPreis,
  positionsSchluessel,
  preisanteileEinschalten,
  type Kalkulation as KalkulationDaten,
  type KomponentenArt,
  type Leistungsverzeichnis,
  type PositionsKalkulation,
  type Zuschlaege,
} from '@ausschreibung/core';
import { api, stammdaten } from './api';
import { BM_ARTEN } from './Stammdaten';
import { K3Uebernahme } from './Mittellohn';

interface Props {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  meldung: (text: string, fehler?: boolean) => void;
}

/** „1.234,5“ und „0.5“ beide verstehen */
const zahl = (v: string): string | undefined => {
  const t = v.trim();
  if (!t) return undefined;
  return normalizeDecimal(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
};
const anzeigen = (v: string | undefined) => (v === undefined || v === '' ? '' : v.replace('.', ','));

function Zahl({ wert, onChange, disabled, className = 'num w6', placeholder }: { wert?: string; onChange: (v: string | undefined) => void; disabled?: boolean; className?: string; placeholder?: string }) {
  return (
    <input key={wert ?? ''} className={className} disabled={disabled} defaultValue={anzeigen(wert)} placeholder={placeholder}
      onBlur={(e) => { const v = zahl(e.target.value); if (v !== wert) onChange(v); }} />
  );
}

const ZUSCHLAEGE: [keyof Zuschlaege, string][] = [
  ['geschaeftsgemeinkosten', 'Geschäftsgemeinkosten'],
  ['bauzinsen', 'Bauzinsen'],
  ['wagnis', 'Wagnis'],
  ['gewinn', 'Gewinn'],
  ['sonstige', 'Sonstige (z.B. Baustellengemeinkosten)'],
];

export function Kalkulation({ lv, schreibrecht, mutate, meldung }: Props) {
  const k = lv.kalkulation;
  const [posId, setPosId] = useState<string | null>(null);
  const [nurKalkuliert, setNurKalkuliert] = useState(false);
  const ml = useMemo(() => (k ? mittellohn(k.grundlagen) : undefined), [k]);
  const positionen = useMemo(() => [...allePositionen(lv)].filter((x) => x.pos.einheit !== undefined), [lv]);
  const katalog = useMemo(() => komponentenKatalog(k), [k]);
  const mitPa = hatPreisanteile(lv);

  const aendern = (fn: (x: KalkulationDaten) => void) => mutate((d) => { d.kalkulation ??= leereKalkulation(); fn(d.kalkulation); });
  const posAendern = (id: string, fn: (p: PositionsKalkulation) => void) => aendern((x) => { const p = (x.positionen[id] ??= { komponenten: [] }); fn(p); });

  if (!k || !ml) {
    return (
      <main className="pad">
        <h3>Kalkulation nach ÖNORM B 2061</h3>
        <p className="muted">Ermitteln Sie Einheitspreise aus Mittellohnpreis (K3), Gesamtzuschlag (K6) und Aufwandswerten, Material, Geräten und Fremdleistungen je Position (K7).
          Die Preise lassen sich anschließend ins LV übernehmen, auf Wunsch mit den Preisanteilen Lohn und Sonstiges.</p>
        {schreibrecht && <button className="btn primary" onClick={() => mutate((d) => { d.kalkulation = leereKalkulation(); })}>Kalkulation anlegen</button>}
      </main>
    );
  }

  const g = k.grundlagen;
  const ergebnisse = new Map(positionen.map((x) => [x.pos.id, k.positionen[x.pos.id] ? positionsPreis(g, k.positionen[x.pos.id]!, ml) : undefined]));
  const liste = nurKalkuliert ? positionen.filter((x) => k.positionen[x.pos.id]) : positionen;
  const aktuell = posId ? positionen.find((x) => x.pos.id === posId) : undefined;
  const pk = aktuell ? k.positionen[aktuell.pos.id] : undefined;
  const erg = aktuell ? ergebnisse.get(aktuell.pos.id) : undefined;
  const abweichend = positionen.filter((x) => { const e = ergebnisse.get(x.pos.id); return e && e.ep !== x.pos.einheitspreis; }).length;
  const summeKalk = positionen.reduce((s, x) => { const e = ergebnisse.get(x.pos.id); return e && x.pos.menge ? s + Number(e.ep) * Number(x.pos.menge) : s; }, 0);

  return (
    <main className="pad kalkulation">
      <div className="row center">
        <h3 style={{ margin: 0 }}>Kalkulation nach ÖNORM B 2061</h3>
        <span className="spacer" />
        {schreibrecht && <button className="btn small" title="Komponenten, die aus Betriebsmitteln stammen, mit den aktuellen Preisen der Stammdaten neu bewerten" onClick={async () => {
          try {
            const bm = await stammdaten.liste('betriebsmittel');
            let r = { geaendert: 0, positionen: 0 };
            mutate((d) => { r = kalkulationspreiseAktualisieren(d, bm); });
            meldung(r.geaendert ? `${r.geaendert} Komponentenpreise in ${r.positionen} Positionen aktualisiert.` : 'Alle Preise entsprechen den Stammdaten.');
          } catch (e) { meldung((e as Error).message, true); }
        }}>Preise aus Stammdaten aktualisieren</button>}
        <a className="btn small" href={api.exportUrl(lv.id, 'kalkulation-xlsx')} target="_blank" rel="noreferrer">K-Blätter (Excel)</a>
        {schreibrecht && (
          <button className="btn small danger" onClick={() => { if (confirm('Kalkulation dieses LV löschen? Die Einheitspreise im LV bleiben erhalten.')) mutate((d) => { delete d.kalkulation; }); }}>Kalkulation löschen</button>
        )}
      </div>

      <div className="kalk-grundlagen">
        <section>
          <h4>K3 – Mittellohn</h4>
          <K3Uebernahme grundlagen={g} schreibrecht={schreibrecht} meldung={meldung} aendern={(fn) => aendern((x) => fn(x.grundlagen))} />
          <table className="grid">
            <thead><tr><th>Arbeitskraft</th><th className="num">Anzahl</th><th className="num">Lohn €/h</th><th /></tr></thead>
            <tbody>
              {g.arbeitskraefte.map((a) => (
                <tr key={a.id}>
                  <td><input key={a.bezeichnung} disabled={!schreibrecht} defaultValue={a.bezeichnung} onBlur={(e) => aendern((x) => { const t = x.grundlagen.arbeitskraefte.find((y) => y.id === a.id); if (t) t.bezeichnung = e.target.value.trim(); })} /></td>
                  <td className="num"><Zahl disabled={!schreibrecht} wert={a.anzahl} onChange={(v) => aendern((x) => { const t = x.grundlagen.arbeitskraefte.find((y) => y.id === a.id); if (t) t.anzahl = v ?? '0'; })} /></td>
                  <td className="num"><Zahl disabled={!schreibrecht} wert={a.stundenlohn} onChange={(v) => aendern((x) => { const t = x.grundlagen.arbeitskraefte.find((y) => y.id === a.id); if (t) t.stundenlohn = v ?? '0'; })} /></td>
                  <td>{schreibrecht && <button className="btn small" title="Entfernen" onClick={() => aendern((x) => { x.grundlagen.arbeitskraefte = x.grundlagen.arbeitskraefte.filter((y) => y.id !== a.id); })}>×</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {schreibrecht && <button className="btn small" onClick={() => aendern((x) => { x.grundlagen.arbeitskraefte.push({ id: newId('ak'), bezeichnung: 'Facharbeiter', anzahl: '1', stundenlohn: '0' }); })}>+ Arbeitskraft</button>}
          <div className="formgrid kompakt">
            <label>Aufzahlungen %<Zahl className="num" disabled={!schreibrecht} wert={g.aufzahlungenProzent} placeholder="0" onChange={(v) => aendern((x) => { x.grundlagen.aufzahlungenProzent = v; })} /></label>
            <label>Lohnnebenkosten %<Zahl className="num" disabled={!schreibrecht} wert={g.lohnnebenkostenProzent} placeholder="0" onChange={(v) => aendern((x) => { x.grundlagen.lohnnebenkostenProzent = v; })} /></label>
            <label title="Sonstige lohngebundene Kosten je Stunde">Lohngebunden €/h<Zahl className="num" disabled={!schreibrecht} wert={g.lohngebundenJeStunde} placeholder="0" onChange={(v) => aendern((x) => { x.grundlagen.lohngebundenJeStunde = v; })} /></label>
          </div>
        </section>

        <section>
          <h4>K6 – Gesamtzuschlag</h4>
          <table className="grid">
            <thead><tr><th>Zuschlag in % der Kosten</th><th className="num">Lohn</th><th className="num">Sonstiges</th></tr></thead>
            <tbody>
              {ZUSCHLAEGE.map(([key, titel]) => (
                <tr key={key}>
                  <td>{titel}</td>
                  <td className="num"><Zahl disabled={!schreibrecht} wert={g.zuschlagLohn[key]} placeholder="0" onChange={(v) => aendern((x) => { x.grundlagen.zuschlagLohn[key] = v; })} /></td>
                  <td className="num"><Zahl disabled={!schreibrecht} wert={g.zuschlagSonstiges[key]} placeholder="0" onChange={(v) => aendern((x) => { x.grundlagen.zuschlagSonstiges[key] = v; })} /></td>
                </tr>
              ))}
              <tr className="sum"><td>Gesamtzuschlag</td><td className="num">{formatDecimal(ml.gesamtzuschlagLohn)} %</td><td className="num">{formatDecimal(ml.gesamtzuschlagSonstiges)} %</td></tr>
            </tbody>
          </table>
        </section>

        <section className="kalk-ergebnis">
          <h4>Mittellohnpreis</h4>
          <table className="grid">
            <tbody>
              <tr><td>Mittellohn ({formatDecimal(ml.anzahl, 0)} AK)</td><td className="num">{formatDecimal(ml.mittellohn, 2)}</td></tr>
              <tr><td>+ Aufzahlungen</td><td className="num">{formatDecimal(ml.aufzahlungen, 2)}</td></tr>
              <tr><td>+ Lohnnebenkosten</td><td className="num">{formatDecimal(ml.lohnnebenkosten, 2)}</td></tr>
              {Number(ml.lohngebunden) !== 0 && <tr><td>+ lohngebunden</td><td className="num">{formatDecimal(ml.lohngebunden, 2)}</td></tr>}
              <tr className="sum"><td>Mittellohnkosten €/h</td><td className="num">{formatDecimal(ml.mittellohnkosten, 2)}</td></tr>
              <tr><td>+ Gesamtzuschlag {formatDecimal(ml.gesamtzuschlagLohn)} %</td><td className="num">{formatDecimal(String(Number(ml.mittellohnpreis) - Number(ml.mittellohnkosten)), 2)}</td></tr>
              <tr className="sum"><td><strong>Mittellohnpreis €/h</strong></td><td className="num"><strong>{formatDecimal(ml.mittellohnpreis)}</strong></td></tr>
            </tbody>
          </table>
        </section>
      </div>

      <section>
        <div className="row center">
          <h4 style={{ margin: 0 }}>K7 – Preisermittlung je Position</h4>
          <label className="inline"><input type="checkbox" checked={nurKalkuliert} onChange={(e) => setNurKalkuliert(e.target.checked)} /> nur kalkulierte</label>
          <span className="spacer" />
          <span className="muted small">Summe kalkuliert: {formatDecimal(summeKalk.toFixed(2))} €</span>
          {schreibrecht && !mitPa && (
            <button className="btn small" title="Das LV erhält das Preisanteilmodell Lohn/Sonstiges; die ONLV-Ausgabe enthält dann beide Preisanteile." onClick={() => mutate((d) => preisanteileEinschalten(d))}>Preisanteile Lohn/Sonstiges einschalten</button>
          )}
          {schreibrecht && (
            <button className="btn small primary" disabled={!abweichend} onClick={() => {
              let n = 0;
              mutate((d) => { n = kalkulationUebernehmen(d).positionen; });
              meldung(`${n} ${n === 1 ? 'Einheitspreis' : 'Einheitspreise'}${mitPa ? ' mit Preisanteilen' : ''} ins LV übernommen.`);
            }}>Preise ins LV übernehmen{abweichend ? ` (${abweichend})` : ''}</button>
          )}
        </div>
        <div className="ps-wrap">
          <table className="grid kalk-tabelle">
            <thead>
              <tr>
                <th>Pos.-Nr.</th><th>Kurztext</th><th>EH</th><th className="num">Menge</th><th className="num">Std/EH</th>
                <th className="num">Lohn</th><th className="num">Sonstiges</th><th className="num">EP kalkuliert</th><th className="num">EP im LV</th>
              </tr>
            </thead>
            <tbody>
              {liste.map((x) => {
                const e = ergebnisse.get(x.pos.id);
                const p = k.positionen[x.pos.id];
                return (
                  <tr key={x.pos.id} className={posId === x.pos.id ? 'selected' : ''} onClick={() => setPosId(x.pos.id)}>
                    <td className="mono">{positionsSchluessel(x.nr, x.pos.mfv)}</td>
                    <td>{x.pos.stichwort ?? [x.pos.stichwortKurz, x.pos.stichwortLuecke].filter(Boolean).join(' ')}</td>
                    <td>{x.pos.einheit}</td>
                    <td className="num">{formatDecimal(x.pos.menge)}</td>
                    <td className="num" onClick={(ev) => ev.stopPropagation()}>
                      <Zahl disabled={!schreibrecht} wert={p?.aufwandswert} placeholder="–" onChange={(v) => posAendern(x.pos.id, (q) => { q.aufwandswert = v; })} />
                    </td>
                    <td className="num">{e ? formatDecimal(e.lohn) : ''}</td>
                    <td className="num">{e ? formatDecimal(e.sonstiges) : ''}{p?.komponenten.length ? <span className="muted small"> ({p.komponenten.length})</span> : null}</td>
                    <td className="num"><strong>{e ? formatDecimal(e.ep) : ''}</strong></td>
                    <td className={`num ${e && e.ep !== x.pos.einheitspreis ? 'warn' : 'muted'}`}>{formatDecimal(x.pos.einheitspreis)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="muted small">Lohn = Aufwandswert × Mittellohnpreis. Sonstiges = Summe aus Material, Geräten, Fremdleistungen und Sonstigem je Einheit, jeweils mit dem Gesamtzuschlag Sonstiges (oder einem eigenen Zuschlag). Zeile anklicken, um die Komponenten zu erfassen.</p>
      </section>

      {aktuell && (
        <section className="kalk-detail">
          <h4>{positionsSchluessel(aktuell.nr, aktuell.pos.mfv)} {aktuell.pos.stichwort ?? [aktuell.pos.stichwortKurz, aktuell.pos.stichwortLuecke].filter(Boolean).join(' ')} <span className="muted">je {aktuell.pos.einheit}</span>
            <button className="btn small" style={{ marginLeft: 8 }} onClick={() => setPosId(null)}>Schließen</button></h4>
          <datalist id="kalk-katalog">{katalog.map((c) => <option key={c.id} value={c.bezeichnung} />)}</datalist>
          <table className="grid">
            <thead><tr><th>Art</th><th>Bezeichnung</th><th className="num">Menge je {aktuell.pos.einheit}</th><th>EH</th><th className="num">Kosten je EH</th><th className="num">Zuschlag %</th><th className="num">Kosten</th><th className="num">Preis</th><th /></tr></thead>
            <tbody>
              {(pk?.komponenten ?? []).map((c) => {
                const ce = erg?.komponenten.find((y) => y.id === c.id);
                const setze = (fn: (t: typeof c) => void) => posAendern(aktuell.pos.id, (q) => { const t = q.komponenten.find((y) => y.id === c.id); if (t) fn(t); });
                return (
                  <tr key={c.id}>
                    <td>
                      <select disabled={!schreibrecht} value={c.art} onChange={(e) => setze((t) => { t.art = e.target.value as KomponentenArt; })}>
                        {KOMPONENTEN_ARTEN.map((a) => <option key={a.art} value={a.art}>{a.titel}</option>)}
                      </select>
                    </td>
                    <td><input key={c.bezeichnung} list="kalk-katalog" disabled={!schreibrecht} defaultValue={c.bezeichnung} onBlur={(e) => {
                      const b = e.target.value.trim();
                      if (b === c.bezeichnung) return;
                      const vorlage = katalog.find((y) => y.bezeichnung === b && y.id !== c.id);
                      setze((t) => { t.bezeichnung = b; if (vorlage && t.preis === '0') { t.art = vorlage.art; t.einheit = vorlage.einheit; t.preis = vorlage.preis; } });
                    }} /></td>
                    <td className="num"><Zahl disabled={!schreibrecht} wert={c.menge} onChange={(v) => setze((t) => { t.menge = v ?? '0'; })} /></td>
                    <td><input key={c.einheit ?? ''} className="w4" disabled={!schreibrecht} defaultValue={c.einheit ?? ''} onBlur={(e) => setze((t) => { t.einheit = e.target.value.trim() || undefined; })} /></td>
                    <td className="num"><Zahl disabled={!schreibrecht} wert={c.preis} onChange={(v) => setze((t) => { t.preis = v ?? '0'; })} /></td>
                    <td className="num"><Zahl disabled={!schreibrecht} wert={c.zuschlagProzent} placeholder={formatDecimal(ml.gesamtzuschlagSonstiges)} onChange={(v) => setze((t) => { t.zuschlagProzent = v; })} /></td>
                    <td className="num">{ce ? formatDecimal(ce.kosten, 2) : ''}</td>
                    <td className="num">{ce ? formatDecimal(ce.preis, 2) : ''}</td>
                    <td>{schreibrecht && <button className="btn small" title="Entfernen" onClick={() => posAendern(aktuell.pos.id, (q) => { q.komponenten = q.komponenten.filter((y) => y.id !== c.id); })}>×</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {schreibrecht && (
            <div className="row">
              {KOMPONENTEN_ARTEN.map((a) => (
                <button key={a.art} className="btn small" onClick={() => posAendern(aktuell.pos.id, (q) => { q.komponenten.push(neueKomponente(a.art, { einheit: a.art === 'geraet' ? 'h' : undefined })); })}>+ {a.titel}</button>
              ))}
              <BetriebsmittelWahl onWahl={(k) => posAendern(aktuell.pos.id, (q) => { q.komponenten.push(k); })} />
              <span className="spacer" />
              {pk && <button className="btn small" onClick={() => {
                if (!confirm('Diese Kalkulation auf alle Positionen mit gleicher Einheit ohne eigene Kalkulation übertragen?')) return;
                aendern((x) => {
                  const quelle = x.positionen[aktuell.pos.id]!;
                  for (const y of positionen) {
                    if (y.pos.id === aktuell.pos.id || y.pos.einheit !== aktuell.pos.einheit || x.positionen[y.pos.id]) continue;
                    x.positionen[y.pos.id] = { ...structuredClone(quelle), komponenten: quelle.komponenten.map((c) => ({ ...c, id: newId('kk') })) };
                  }
                });
              }}>Auf gleichartige Positionen übertragen</button>}
              {pk && <button className="btn small danger" onClick={() => aendern((x) => { delete x.positionen[aktuell.pos.id]; })}>Kalkulation der Position löschen</button>}
            </div>
          )}
          {erg && (
            <p>
              Lohn: {formatDecimal(pk?.aufwandswert, 3)} h × {formatDecimal(ml.mittellohnpreis)} = <strong>{formatDecimal(erg.lohn)}</strong> ·
              Sonstiges: Kosten {formatDecimal(erg.kostenSonstiges, 2)} + Zuschlag = <strong>{formatDecimal(erg.sonstiges)}</strong> ·
              Einheitspreis <strong>{formatDecimal(erg.ep)}</strong>
            </p>
          )}
        </section>
      )}
    </main>
  );
}

/** Komponente aus den Betriebsmitteln der Stammdaten wählen */
function BetriebsmittelWahl({ onWahl }: { onWahl: (k: Komponente) => void }) {
  const [offen, setOffen] = useState(false);
  const [liste, setListe] = useState<Betriebsmittel[] | null>(null);
  const [filter, setFilter] = useState('');
  useEffect(() => { if (offen && !liste) stammdaten.liste('betriebsmittel').then(setListe).catch(() => setListe([])); }, [offen, liste]);
  const f = filter.trim().toLowerCase();
  const treffer = (liste ?? []).filter((b) => !f || `${b.nr ?? ''} ${b.bezeichnung} ${b.gruppe ?? ''}`.toLowerCase().includes(f)).slice(0, 60);
  return (
    <span className="kalk-bm">
      <button className="btn small" onClick={() => setOffen(!offen)} title="Komponente aus den Stammdaten (Betriebsmittel) übernehmen">+ aus Betriebsmitteln …</button>
      {offen && (
        <div className="kalk-bm-liste">
          <input autoFocus placeholder="Suchen …" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ width: '100%' }} onKeyDown={(e) => e.key === 'Escape' && setOffen(false)} />
          {liste === null && <p className="muted small">Lade …</p>}
          {liste?.length === 0 && <p className="muted small">Keine Betriebsmittel. Legen Sie sie unter „Stammdaten“ an.</p>}
          {treffer.map((b) => (
            <button key={b.id} onClick={() => { onWahl(komponenteAusBetriebsmittel(b)); setOffen(false); }}>
              <span className="muted small">{BM_ARTEN[b.art]}</span><span>{b.nr ? `${b.nr} ` : ''}{b.bezeichnung}</span><span>{formatDecimal(b.preis, 2)} €/{b.einheit ?? 'EH'}</span>
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
