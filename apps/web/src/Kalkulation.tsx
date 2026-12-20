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
  betriebsmittelAbc,
  komponentenTauschen,
  neueUmlage,
  umlagenRechnen,
  type Umlage,
  type AusmassVariable,
  istReineZahl,
  kalkulationFormelnRechnen,
  kalkulationsVariablen,
  newAusmassVariable,
  variablenWerte,
} from '@ausschreibung/core';
import { KBlaetterImport } from './KBlaetterImport';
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

/**
 * Zahl oder Rechenansatz mit Variablen (z.B. „Dicke*1,05“ oder „=0,5/MLP“). Ein Ansatz wird gespeichert und
 * bei jeder Änderung der Kalkulation neu gerechnet; das Feld zeigt den Ansatz, der Tooltip das Ergebnis.
 */
function ZahlFormel({ wert, formel, onChange, disabled, className = 'num w6', placeholder, label }: {
  wert?: string; formel?: string; onChange: (wert: string | undefined, formel: string | undefined) => void; disabled?: boolean; className?: string; placeholder?: string; label?: string;
}) {
  return (
    <input key={`${formel ?? ''}|${wert ?? ''}`} className={`${className}${formel ? ' kalk-formel' : ''}`} disabled={disabled} defaultValue={formel ?? anzeigen(wert)} placeholder={placeholder} aria-label={label}
      title={formel ? `${formel} = ${formatDecimal(wert, 4)}` : 'Zahl oder Rechenansatz mit Variablen, z.B. Dicke*1,05'}
      onBlur={(e) => {
        const t = e.target.value.trim().replace(/^=/, '');
        if (!t) { if (wert !== undefined || formel) onChange(undefined, undefined); return; }
        if (istReineZahl(t)) { const v = zahl(t); if (v !== wert || formel) onChange(v, undefined); return; }
        if (t !== formel) onChange(wert, t);
      }} />
  );
}

/** Variablenliste (Kalkulation oder Position) mit berechneten Werten */
function VariablenTabelle({ variablen, alle, disabled, aendern, titel }: { variablen: AusmassVariable[]; alle: AusmassVariable[]; disabled: boolean; aendern: (fn: (l: AusmassVariable[]) => void) => void; titel: string }) {
  const werte = variablenWerte({ variablen: alle });
  const set = (id: string, fn: (v: AusmassVariable) => void) => aendern((l) => { const v = l.find((x) => x.id === id); if (v) fn(v); });
  return (
    <div className="kalk-variablen">
      <table className="grid">
        <thead><tr><th>Name</th><th>Ansatz</th><th>Beschreibung</th><th className="num">Wert</th><th /></tr></thead>
        <tbody>
          {variablen.map((v) => (
            <tr key={v.id}>
              <td><input className="w8 mono" disabled={disabled} defaultValue={v.name} aria-label={`${titel} Name`} onBlur={(e) => e.target.value.trim() !== v.name && set(v.id, (x) => { x.name = e.target.value.trim(); })} /></td>
              <td><input className="w12 mono" disabled={disabled} defaultValue={v.formel} aria-label={`${titel} ${v.name || 'neu'} Ansatz`} onBlur={(e) => e.target.value.trim() !== v.formel && set(v.id, (x) => { x.formel = e.target.value.trim(); })} /></td>
              <td><input disabled={disabled} defaultValue={v.text ?? ''} onBlur={(e) => (e.target.value.trim() || undefined) !== v.text && set(v.id, (x) => { x.text = e.target.value.trim() || undefined; })} /></td>
              <td className={`num${werte[v.id]?.fehler ? ' warn' : ''}`} title={werte[v.id]?.fehler}>{werte[v.id]?.fehler ? '!' : formatDecimal(werte[v.id]?.wert, 3)}</td>
              <td>{!disabled && <button className="btn small" title="Entfernen" onClick={() => aendern((l) => { const i = l.findIndex((x) => x.id === v.id); if (i >= 0) l.splice(i, 1); })}>×</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!disabled && <button className="btn small" onClick={() => aendern((l) => { l.push(newAusmassVariable(`V${l.length + 1}`, '0')); })}>+ Variable</button>}
    </div>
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

  const [importOffen, setImportOffen] = useState(false);
  // Nach jeder Änderung die Rechenansätze (Variablen) neu rechnen
  const aendern = (fn: (x: KalkulationDaten) => void) => mutate((d) => { d.kalkulation ??= leereKalkulation(); fn(d.kalkulation); kalkulationFormelnRechnen(d.kalkulation); });
  const formelFehler = useMemo(() => (k ? kalkulationFormelnRechnen(structuredClone(k)) : []), [k]);
  const importDialog = importOffen && <KBlaetterImport lv={lv} mutate={mutate} meldung={meldung} onClose={() => setImportOffen(false)} />;
  const posAendern = (id: string, fn: (p: PositionsKalkulation) => void) => aendern((x) => { const p = (x.positionen[id] ??= { komponenten: [] }); fn(p); });

  if (!k || !ml) {
    return (
      <main className="pad">
        <h3>Kalkulation nach ÖNORM B 2061</h3>
        <p className="muted">Ermitteln Sie Einheitspreise aus Mittellohnpreis (K3), Gesamtzuschlag (K6) und Aufwandswerten, Material, Geräten und Fremdleistungen je Position (K7).
          Die Preise lassen sich anschließend ins LV übernehmen, auf Wunsch mit den Preisanteilen Lohn und Sonstiges.</p>
        <div className="row">
          {schreibrecht && <button className="btn primary" onClick={() => mutate((d) => { d.kalkulation = leereKalkulation(); })}>Kalkulation anlegen</button>}
          {schreibrecht && <button className="btn" onClick={() => setImportOffen(true)}>K-Blätter importieren …</button>}
        </div>
        {importDialog}
      </main>
    );
  }

  const g = k.grundlagen;
  const ergebnisse = new Map(positionen.map((x) => [x.pos.id, k.positionen[x.pos.id] ? positionsPreis(g, k.positionen[x.pos.id]!, ml) : undefined]));
  const liste = nurKalkuliert ? positionen.filter((x) => k.positionen[x.pos.id]) : positionen;
  const aktuell = posId ? positionen.find((x) => x.pos.id === posId) : undefined;
  const pk = aktuell ? k.positionen[aktuell.pos.id] : undefined;
  const erg = aktuell ? ergebnisse.get(aktuell.pos.id) : undefined;
  const umg = k.umlagen?.length ? umlagenRechnen(lv) : undefined;
  const zielEp = (id: string) => umg?.preise.get(id)?.ep ?? ergebnisse.get(id)?.ep;
  const abweichend = positionen.filter((x) => { const e = zielEp(x.pos.id); return e && e !== x.pos.einheitspreis; }).length;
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
        {schreibrecht && <button className="btn small" title="K3, K6, K7 und Variablen aus einem anderen Projekt oder einer K-Blätter-Datei übernehmen" onClick={() => setImportOffen(true)}>K-Blätter importieren …</button>}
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

        <section className="kalk-var">
          <h4>Variablen</h4>
          <VariablenTabelle titel="Variable" variablen={g.variablen ?? []} alle={kalkulationsVariablen(k)} disabled={!schreibrecht}
            aendern={(fn) => aendern((x) => { const l = (x.grundlagen.variablen ??= []); fn(l); if (!l.length) delete x.grundlagen.variablen; })} />
          <p className="muted small">In Std/EH, Menge und Kosten je EH statt einer Zahl einen Ansatz eingeben, z.B. <span className="mono">Dicke*1,05</span>. Vordefiniert: <span className="mono">MLK</span> (Mittellohnkosten), <span className="mono">MLP</span> (Mittellohnpreis). Positionsvariablen im K7-Blatt der Position.</p>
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

      {formelFehler.length > 0 && (
        <p className="fehler small">Fehlerhafte Rechenansätze (letzter Wert bleibt): {formelFehler.slice(0, 6).map((f) => {
          const x = positionen.find((y) => y.pos.id === f.posId);
          return `${x ? positionsSchluessel(x.nr, x.pos.mfv) : '?'} ${f.feld}: ${f.meldung}`;
        }).join('; ')}{formelFehler.length > 6 ? ' …' : ''}</p>
      )}
      {importDialog}
      <section>
        <div className="row center">
          <h4 style={{ margin: 0 }}>K7 – Preisermittlung je Position</h4>
          <label className="inline"><input type="checkbox" checked={nurKalkuliert} onChange={(e) => setNurKalkuliert(e.target.checked)} /> nur kalkulierte</label>
          {schreibrecht && (
            <button className="btn small" title="Bauarbeitsschlüssel für alle angezeigten Positionen eintragen" onClick={() => {
              const bas = prompt(`BAS für ${liste.length} angezeigte Positionen (leer = Zuordnung entfernen)`);
              if (bas === null) return;
              mutate((d) => { d.kalkulation ??= leereKalkulation(); for (const x of liste) { const q = (d.kalkulation.positionen[x.pos.id] ??= { komponenten: [] }); q.bas = bas.trim() || undefined; } });
              meldung(`BAS ${bas.trim() || '(leer)'} bei ${liste.length} Positionen eingetragen.`);
            }}>BAS eintragen …</button>
          )}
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
                <th>Pos.-Nr.</th><th>Kurztext</th><th>EH</th><th className="num">Menge</th><th className="num">Std/EH</th><th title="Bauarbeitsschlüssel für die Stundenkontrolle">BAS</th>
                <th className="num">Lohn</th><th className="num">Sonstiges</th><th className="num">EP kalkuliert</th>{umg && <th className="num" title="Einheitspreis nach Umlagen">EP nach Umlage</th>}<th className="num">EP im LV</th>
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
                      <ZahlFormel disabled={!schreibrecht} wert={p?.aufwandswert} formel={p?.aufwandswertFormel} placeholder="–" label={`Std/EH ${positionsSchluessel(x.nr, x.pos.mfv)}`} onChange={(v, f) => posAendern(x.pos.id, (q) => { q.aufwandswert = v; q.aufwandswertFormel = f; })} />
                    </td>
                    <td onClick={(ev) => ev.stopPropagation()}>
                      <input className="bas-feld" disabled={!schreibrecht} defaultValue={p?.bas ?? ''} key={p?.bas ?? ''} placeholder="–" aria-label={`BAS ${positionsSchluessel(x.nr, x.pos.mfv)}`}
                        onBlur={(ev) => { const v = ev.target.value.trim() || undefined; if (v !== p?.bas) posAendern(x.pos.id, (q) => { q.bas = v; }); }} />
                    </td>
                    <td className="num">{e ? formatDecimal(e.lohn) : ''}</td>
                    <td className="num">{e ? formatDecimal(e.sonstiges) : ''}{p?.komponenten.length ? <span className="muted small"> ({p.komponenten.length})</span> : null}</td>
                    <td className="num"><strong>{e ? formatDecimal(e.ep) : ''}</strong></td>
                    {umg && <td className="num">{umg.preise.get(x.pos.id) ? <>{formatDecimal(umg.preise.get(x.pos.id)!.ep)}{Number(umg.preise.get(x.pos.id)!.delta) !== 0 && <span className="muted small"> ({Number(umg.preise.get(x.pos.id)!.delta) > 0 ? '+' : ''}{formatDecimal(umg.preise.get(x.pos.id)!.delta)})</span>}</> : ''}</td>}
                    <td className={`num ${e && zielEp(x.pos.id) !== x.pos.einheitspreis ? 'warn' : 'muted'}`}>{formatDecimal(x.pos.einheitspreis)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="muted small">Lohn = Aufwandswert × Mittellohnpreis. Sonstiges = Summe aus Material, Geräten, Fremdleistungen und Sonstigem je Einheit, jeweils mit dem Gesamtzuschlag Sonstiges (oder einem eigenen Zuschlag). Zeile anklicken, um die Komponenten zu erfassen.</p>
      </section>

      <Umlagen lv={lv} umlagen={k.umlagen ?? []} protokoll={umg?.protokoll ?? []} schreibrecht={schreibrecht} positionen={positionen.filter((x) => k.positionen[x.pos.id])}
        aendern={(fn) => aendern((x) => { x.umlagen ??= []; fn(x.umlagen); if (!x.umlagen.length) delete x.umlagen; })} />

      <BetriebsmittelWerkzeuge lv={lv} schreibrecht={schreibrecht} mutate={mutate} meldung={meldung} />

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
                    <td className="num"><ZahlFormel disabled={!schreibrecht} wert={c.menge} formel={c.mengeFormel} label={`Menge ${c.bezeichnung}`} onChange={(v, f) => setze((t) => { t.menge = v ?? '0'; t.mengeFormel = f; })} /></td>
                    <td><input key={c.einheit ?? ''} className="w4" disabled={!schreibrecht} defaultValue={c.einheit ?? ''} onBlur={(e) => setze((t) => { t.einheit = e.target.value.trim() || undefined; })} /></td>
                    <td className="num"><ZahlFormel disabled={!schreibrecht} wert={c.preis} formel={c.preisFormel} label={`Kosten je EH ${c.bezeichnung}`} onChange={(v, f) => setze((t) => { t.preis = v ?? '0'; t.preisFormel = f; })} /></td>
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
          <details className="kalk-posvar" open={!!pk?.variablen?.length}>
            <summary>Variablen dieser Position{pk?.variablen?.length ? ` (${pk.variablen.length})` : ''}</summary>
            <VariablenTabelle titel="Positionsvariable" variablen={pk?.variablen ?? []} alle={kalkulationsVariablen(k, pk)} disabled={!schreibrecht}
              aendern={(fn) => posAendern(aktuell.pos.id, (q) => { const l = (q.variablen ??= []); fn(l); if (!l.length) delete q.variablen; })} />
          </details>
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

/** Umlagen (Preisabstimmung): Quellpositionen bzw. feste Beträge auf Zielpositionen verteilen */
function Umlagen({ lv, umlagen, protokoll, schreibrecht, positionen, aendern }: {
  lv: Leistungsverzeichnis; umlagen: Umlage[]; protokoll: ReturnType<typeof umlagenRechnen>['protokoll']; schreibrecht: boolean;
  positionen: ReturnType<typeof allePositionen> extends Iterable<infer T> ? T[] : never;
  aendern: (fn: (u: Umlage[]) => void) => void;
}) {
  const setze = (id: string, fn: (u: Umlage) => void) => aendern((l) => { const u = l.find((x) => x.id === id); if (u) fn(u); });
  const name = (id: string) => { const x = positionen.find((p) => p.pos.id === id); return x ? positionsSchluessel(x.nr, x.pos.mfv) : '?'; };
  return (
    <section className="kalk-umlagen">
      <div className="row center">
        <h4 style={{ margin: 0 }}>Umlagen</h4>
        <span className="muted small">Kalkulierte Beträge (z.B. Baustellengemeinkosten) oder feste Beträge auf andere Positionen verteilen. „Preise ins LV übernehmen“ verwendet dann die Preise nach Umlage.</span>
        <span className="spacer" />
        {schreibrecht && <button className="btn small" onClick={() => aendern((l) => { l.push(neueUmlage()); })}>+ Umlage</button>}
      </div>
      {umlagen.map((u) => {
        const p = protokoll.find((x) => x.id === u.id);
        return (
          <fieldset key={u.id} className="plain umlage" disabled={!schreibrecht}>
            <div className="row center wrap">
              <input className="w24" value={u.bezeichnung} onChange={(e) => setze(u.id, (x) => { x.bezeichnung = e.target.value; })} />
              <label className="inline">Anteil %<Zahl className="num w4" wert={u.anteilProzent} placeholder="100" onChange={(v) => setze(u.id, (x) => { x.anteilProzent = v; })} /></label>
              <label className="inline" title="Zusätzlicher fester Betrag, z.B. nicht ausgeschriebene Gemeinkosten">+ Betrag €<Zahl className="num w8" wert={u.betrag} placeholder="0" onChange={(v) => setze(u.id, (x) => { x.betrag = v; })} /></label>
              <label className="inline">verteilen nach
                <select value={u.basis} onChange={(e) => setze(u.id, (x) => { x.basis = e.target.value as Umlage['basis']; })}>
                  <option value="gesamt">Gesamtpreis</option><option value="lohn">Lohn</option><option value="sonstiges">Sonstiges</option>
                </select>
              </label>
              <span className="spacer" />
              <button className="btn tiny danger" onClick={() => aendern((l) => { const i = l.findIndex((x) => x.id === u.id); if (i >= 0) l.splice(i, 1); })}>×</button>
            </div>
            <div className="row center wrap">
              <span className="muted small">Quellen:</span>
              {u.quellen.map((q) => <span key={q} className="chip mono">{name(q)}<button className="btn tiny" onClick={() => setze(u.id, (x) => { x.quellen = x.quellen.filter((y) => y !== q); })}>×</button></span>)}
              <select value="" onChange={(e) => e.target.value && setze(u.id, (x) => { if (!x.quellen.includes(e.target.value)) x.quellen.push(e.target.value); })}>
                <option value="">+ Position …</option>
                {positionen.filter((x) => !u.quellen.includes(x.pos.id)).map((x) => <option key={x.pos.id} value={x.pos.id}>{positionsSchluessel(x.nr, x.pos.mfv)} {x.pos.stichwort ?? x.pos.stichwortKurz ?? ''}</option>)}
              </select>
              <span className="muted small" style={{ marginLeft: 12 }}>Ziel:</span>
              {lv.leistungsgruppen.map((lg) => (
                <label key={lg.id} className="inline small" title={lg.ueberschrift}><input type="checkbox" checked={!!u.zielLgs?.includes(lg.nr)} onChange={(e) => setze(u.id, (x) => {
                  const s = new Set(x.zielLgs ?? []); if (e.target.checked) s.add(lg.nr); else s.delete(lg.nr);
                  x.zielLgs = s.size ? [...s].sort() : undefined;
                })} /> LG {lg.nr}</label>
              ))}
              {!u.zielLgs?.length && <span className="muted small">(alle übrigen Positionen)</span>}
            </div>
            {p && <p className="muted small">Umgelegt {formatDecimal(p.umgelegt)} € auf {p.zielPositionen} Positionen (Basis {formatDecimal(p.basis)} €){Number(p.rundungsdifferenz) !== 0 && `, Rundungsdifferenz ${formatDecimal(p.rundungsdifferenz)} €`}.</p>}
          </fieldset>
        );
      })}
    </section>
  );
}

/** Betriebsmittel in der Kalkulation tauschen und ABC-Analyse der Betriebsmittel */
function BetriebsmittelWerkzeuge({ lv, schreibrecht, mutate, meldung }: Pick<Props, 'lv' | 'schreibrecht' | 'mutate' | 'meldung'>) {
  const [offen, setOffen] = useState(false);
  const katalog = komponentenKatalog(lv.kalkulation);
  const [alt, setAlt] = useState('');
  const [neuName, setNeuName] = useState('');
  const [neuPreis, setNeuPreis] = useState('');
  const abc = useMemo(() => (offen ? betriebsmittelAbc(lv) : []), [offen, lv]);
  const altK = katalog.find((c) => `${c.art}|${c.bezeichnung}` === alt);
  return (
    <section className="kalk-bm">
      <div className="row center">
        <h4 style={{ margin: 0 }}>Betriebsmittel</h4>
        <span className="spacer" />
        <button className="btn small" onClick={() => setOffen((x) => !x)}>{offen ? 'ABC-Analyse ausblenden' : 'ABC-Analyse der Betriebsmittel'}</button>
      </div>
      {schreibrecht && katalog.length > 0 && (
        <div className="row center wrap">
          <label className="inline">Tauschen
            <select value={alt} onChange={(e) => { setAlt(e.target.value); const c = katalog.find((x) => `${x.art}|${x.bezeichnung}` === e.target.value); setNeuName(c?.bezeichnung ?? ''); setNeuPreis(c?.preis.replace('.', ',') ?? ''); }}>
              <option value="">Komponente wählen …</option>
              {katalog.map((c) => <option key={`${c.art}|${c.bezeichnung}`} value={`${c.art}|${c.bezeichnung}`}>{c.bezeichnung} ({KOMPONENTEN_ARTEN.find((a) => a.art === c.art)?.titel})</option>)}
            </select>
          </label>
          <label className="inline">durch<input className="w16" value={neuName} onChange={(e) => setNeuName(e.target.value)} /></label>
          <label className="inline">Kosten je EH<input className="num w6" value={neuPreis} onChange={(e) => setNeuPreis(e.target.value)} /></label>
          <button className="btn small" disabled={!altK || !neuName.trim() || !zahl(neuPreis)} onClick={() => {
            let r = { komponenten: 0, positionen: 0 };
            mutate((d) => { r = komponentenTauschen(d, { art: altK!.art, bezeichnung: altK!.bezeichnung }, { art: altK!.art, bezeichnung: neuName.trim(), preis: zahl(neuPreis)!, einheit: altK!.einheit }); });
            meldung(`${r.komponenten} Komponenten in ${r.positionen} Positionen ersetzt.`);
            setAlt('');
          }}>In allen Positionen ersetzen</button>
        </div>
      )}
      {offen && (
        <table className="grid">
          <thead><tr><th>Klasse</th><th>Art</th><th>Betriebsmittel</th><th className="num">Menge</th><th>EH</th><th className="num">Kosten €</th><th className="num">Anteil %</th><th className="num">kumuliert %</th></tr></thead>
          <tbody>
            {abc.map((z, i) => (
              <tr key={i}>
                <td><span className={`badge abc-${z.klasse}`}>{z.klasse}</span></td>
                <td>{z.art === 'lohn' ? 'Lohn' : KOMPONENTEN_ARTEN.find((a) => a.art === z.art)?.titel}</td>
                <td>{z.bezeichnung}</td>
                <td className="num">{formatDecimal(z.menge, 3)}</td><td>{z.einheit}</td>
                <td className="num">{formatDecimal(z.kosten)}</td><td className="num">{formatDecimal(z.anteil)}</td><td className="num">{formatDecimal(z.kumuliert)}</td>
              </tr>
            ))}
            {!abc.length && <tr><td colSpan={8} className="muted">Keine Kosten kalkuliert.</td></tr>}
          </tbody>
        </table>
      )}
    </section>
  );
}
