import { useEffect, useState } from 'react';
import {
  formatDecimal, k3InKalkulation, k3LoehneAktualisieren, k3Rechnen, neueLohntafel, neuerK3Satz, newId, normalizeDecimal,
  type K3Satz, type Kalkulationsgrundlagen, type Lohntafel,
} from '@ausschreibung/core';
import { stammdaten } from './api';

const zahl = (v: string): string | undefined => {
  const t = v.trim();
  if (!t) return undefined;
  return normalizeDecimal(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
};
const anzeigen = (v: string | undefined) => (v === undefined || v === '' ? '' : v.replace('.', ','));
const dez = (v: string | undefined, d = 2) => (v === undefined || v === '' ? '' : formatDecimal(v, d));

function Zahl({ wert, onChange, disabled, className = 'num w6', placeholder }: { wert?: string; onChange: (v: string | undefined) => void; disabled?: boolean; className?: string; placeholder?: string }) {
  return (
    <input key={wert ?? ''} className={className} disabled={disabled} defaultValue={anzeigen(wert)} placeholder={placeholder}
      onBlur={(e) => { const v = zahl(e.target.value); if (v !== wert) onChange(v); }} />
  );
}

interface TeilProps { darf: boolean; melde: (t: string, f?: boolean) => void }

/** Stammdaten-Bereich „Bruttomittellohn“: Lohntafeln und K3-Sätze */
export function Bruttomittellohn({ darf, melde }: TeilProps) {
  const [saetze, setSaetze] = useState<K3Satz[]>([]);
  const [tafeln, setTafeln] = useState<Lohntafel[]>([]);
  const [aktiv, setAktiv] = useState<{ art: 'k3satz' | 'lohntafel'; id: string } | null>(null);
  const laden = async () => {
    try {
      const [s, t] = await Promise.all([stammdaten.liste('k3satz'), stammdaten.liste('lohntafel')]);
      setSaetze(s.sort((a, b) => a.name.localeCompare(b.name)));
      setTafeln(t.sort((a, b) => a.name.localeCompare(b.name)));
    } catch (e) { melde((e as Error).message, true); }
  };
  useEffect(() => { void laden(); }, []);
  const neu = async (art: 'k3satz' | 'lohntafel') => {
    try {
      if (art === 'k3satz') { const s = neuerK3Satz('Neuer K3-Satz'); await stammdaten.speichern('k3satz', s); await laden(); setAktiv({ art, id: s.id }); }
      else { const t = neueLohntafel('Neue Lohntafel'); await stammdaten.speichern('lohntafel', t); await laden(); setAktiv({ art, id: t.id }); }
    } catch (e) { melde((e as Error).message, true); }
  };
  const satz = aktiv?.art === 'k3satz' ? saetze.find((s) => s.id === aktiv.id) : undefined;
  const tafel = aktiv?.art === 'lohntafel' ? tafeln.find((t) => t.id === aktiv.id) : undefined;
  return (
    <div className="stamm-zwei">
      <section>
        <div className="row center"><h3>K3-Sätze</h3><span className="spacer" />{darf && <button className="btn small" onClick={() => void neu('k3satz')}>+ K3-Satz</button>}</div>
        <table className="grid">
          <tbody>
            {saetze.map((s) => {
              const e = k3Rechnen(s);
              return (
                <tr key={s.id} className={aktiv?.id === s.id ? 'selected' : ''} onClick={() => setAktiv({ art: 'k3satz', id: s.id })}>
                  <td>{s.name}</td><td className="num" title="Mittellohnkosten je Stunde">{dez(e.mittellohnkosten, 2)} €/h</td>
                </tr>
              );
            })}
            {!saetze.length && <tr><td className="muted">Noch kein K3-Satz.</td></tr>}
          </tbody>
        </table>
        <div className="row center" style={{ marginTop: 16 }}><h3>Lohntafeln</h3><span className="spacer" />{darf && <button className="btn small" onClick={() => void neu('lohntafel')}>+ Lohntafel</button>}</div>
        <table className="grid">
          <tbody>
            {tafeln.map((t) => (
              <tr key={t.id} className={aktiv?.id === t.id ? 'selected' : ''} onClick={() => setAktiv({ art: 'lohntafel', id: t.id })}>
                <td>{t.name}</td><td className="muted small">{t.gueltigAb ? `ab ${t.gueltigAb.split('-').reverse().join('.')}` : ''}</td>
              </tr>
            ))}
            {!tafeln.length && <tr><td className="muted">Noch keine Lohntafel.</td></tr>}
          </tbody>
        </table>
        <p className="muted small">Neue Sätze und Lohntafeln enthalten Beispielwerte. Bitte mit dem gültigen Kollektivvertrag und den eigenen Betriebswerten ersetzen.</p>
      </section>
      <section>
        {satz && <K3Editor key={satz.id} satz={satz} tafeln={tafeln} darf={darf} melde={melde} gespeichert={() => void laden()} geloescht={() => { setAktiv(null); void laden(); }} />}
        {tafel && <LohntafelEditor key={tafel.id} tafel={tafel} darf={darf} melde={melde} gespeichert={() => void laden()} geloescht={() => { setAktiv(null); void laden(); }} />}
        {!satz && !tafel && <p className="muted">K3-Satz oder Lohntafel wählen oder anlegen. Ein K3-Satz lässt sich in der Kalkulation jedes LV übernehmen.</p>}
      </section>
    </div>
  );
}

interface EditorProps { darf: boolean; melde: (t: string, f?: boolean) => void; gespeichert: () => void; geloescht: () => void }

function K3Editor({ satz, tafeln, darf, melde, gespeichert, geloescht }: EditorProps & { satz: K3Satz; tafeln: Lohntafel[] }) {
  const [s, setS] = useState<K3Satz>(() => structuredClone(satz));
  const [geaendert, setGeaendert] = useState(false);
  const aendern = (fn: (x: K3Satz) => void) => { setS((alt) => { const n = structuredClone(alt); fn(n); return n; }); setGeaendert(true); };
  const e = k3Rechnen(s);
  const speichern = async () => {
    try { await stammdaten.speichern('k3satz', s); setGeaendert(false); melde(`${s.name} gespeichert.`); gespeichert(); } catch (err) { melde((err as Error).message, true); }
  };
  const tafel = tafeln.find((t) => t.id === s.lohntafelId);
  const zeile = <T extends { id: string }>(liste: (x: K3Satz) => T[], id: string, fn: (t: T) => void) => aendern((x) => { const t = liste(x).find((y) => y.id === id); if (t) fn(t); });
  const pz = (v: string) => `${dez(v, 2)} %`;
  return (
    <div className="k3-editor">
      <div className="row center wrap">
        <label className="inline">Bezeichnung<input className="w24" disabled={!darf} value={s.name} onChange={(ev) => aendern((x) => { x.name = ev.target.value; })} /></label>
        <label className="inline">Lohntafel
          <select disabled={!darf} value={s.lohntafelId ?? ''} onChange={(ev) => aendern((x) => { x.lohntafelId = ev.target.value || undefined; })}>
            <option value="">–</option>{tafeln.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        {darf && tafel && <button className="btn small" title="KV-Löhne der Partie nach Beschäftigungsgruppe aus der Lohntafel übernehmen" onClick={() => {
          let r = { geaendert: 0, fehlend: [] as string[] };
          aendern((x) => { r = k3LoehneAktualisieren(x, tafel); });
          melde(`${r.geaendert} Löhne aktualisiert${r.fehlend.length ? `; nicht in der Lohntafel: ${r.fehlend.join(', ')}` : ''}.`, r.fehlend.length > 0);
        }}>Löhne aus Lohntafel</button>}
        <span className="spacer" />
        <a className="btn small" href={`/api/stammdaten/k3satz/${encodeURIComponent(s.id)}/xlsx`} target="_blank" rel="noreferrer">Excel</a>
      </div>

      <h4>1. Partie</h4>
      <table className="grid">
        <thead><tr><th>Arbeitskraft</th><th>Gruppe</th><th className="num">Anzahl</th><th className="num">KV-Lohn €/h</th><th className="num">Überzahlung %</th><th /></tr></thead>
        <tbody>
          {s.partie.map((p) => (
            <tr key={p.id}>
              <td><input disabled={!darf} value={p.bezeichnung} onChange={(ev) => zeile((x) => x.partie, p.id, (t) => { t.bezeichnung = ev.target.value; })} /></td>
              <td>
                {tafel ? (
                  <select disabled={!darf} value={p.gruppe ?? ''} onChange={(ev) => zeile((x) => x.partie, p.id, (t) => { t.gruppe = ev.target.value || undefined; const g = tafel.gruppen.find((y) => y.gruppe === ev.target.value); if (g) t.kvLohn = g.kvLohn; })}>
                    <option value="">–</option>{tafel.gruppen.map((g) => <option key={g.id} value={g.gruppe}>{g.gruppe}{g.bezeichnung ? ` – ${g.bezeichnung}` : ''}</option>)}
                  </select>
                ) : <input className="w4" disabled={!darf} value={p.gruppe ?? ''} onChange={(ev) => zeile((x) => x.partie, p.id, (t) => { t.gruppe = ev.target.value || undefined; })} />}
              </td>
              <td className="num"><Zahl disabled={!darf} wert={p.anzahl} onChange={(v) => zeile((x) => x.partie, p.id, (t) => { t.anzahl = v ?? '0'; })} /></td>
              <td className="num"><Zahl disabled={!darf} wert={p.kvLohn} onChange={(v) => zeile((x) => x.partie, p.id, (t) => { t.kvLohn = v ?? '0'; })} /></td>
              <td className="num"><Zahl disabled={!darf} wert={p.ueberzahlungProzent} placeholder="0" onChange={(v) => zeile((x) => x.partie, p.id, (t) => { t.ueberzahlungProzent = v; })} /></td>
              <td>{darf && <button className="btn small" onClick={() => aendern((x) => { x.partie = x.partie.filter((y) => y.id !== p.id); })}>×</button>}</td>
            </tr>
          ))}
          <tr className="summe"><td colSpan={2}>Mittellohn (gewichtet)</td><td className="num">{dez(e.anzahl, 2)}</td><td className="num">{dez(e.mittellohn, 4)}</td><td colSpan={2} /></tr>
        </tbody>
      </table>
      {darf && <button className="btn small" onClick={() => aendern((x) => { x.partie.push({ id: newId('kp'), bezeichnung: 'Facharbeiter', anzahl: '1', kvLohn: '0' }); })}>+ Arbeitskraft</button>}

      <h4>2. Aufzahlungen</h4>
      <div className="formgrid kompakt">
        <label>Wochenstunden<Zahl className="num" disabled={!darf} wert={s.arbeitszeit.wochenstunden} onChange={(v) => aendern((x) => { x.arbeitszeit.wochenstunden = v ?? '0'; })} /></label>
        <label>Arbeitstage je Woche<Zahl className="num" disabled={!darf} wert={s.arbeitszeit.tageJeWoche} onChange={(v) => aendern((x) => { x.arbeitszeit.tageJeWoche = v ?? '0'; })} /></label>
        <label>Überstunden je Woche<Zahl className="num" disabled={!darf} wert={s.arbeitszeit.ueberstundenJeWoche} placeholder="0" onChange={(v) => aendern((x) => { x.arbeitszeit.ueberstundenJeWoche = v; })} /></label>
        <label>Überstundenzuschlag %<Zahl className="num" disabled={!darf} wert={s.arbeitszeit.ueberstundenZuschlagProzent} placeholder="0" onChange={(v) => aendern((x) => { x.arbeitszeit.ueberstundenZuschlagProzent = v; })} /></label>
        <label>Weitere Aufzahlungen %<Zahl className="num" disabled={!darf} wert={s.aufzahlungenProzent} placeholder="0" onChange={(v) => aendern((x) => { x.aufzahlungenProzent = v; })} /></label>
      </div>
      <table className="grid">
        <thead><tr><th>Zulage</th><th className="num">€ je Stunde</th><th className="num">für % der Stunden</th><th /></tr></thead>
        <tbody>
          {s.zulagen.map((zl) => (
            <tr key={zl.id}>
              <td><input disabled={!darf} value={zl.bezeichnung} onChange={(ev) => zeile((x) => x.zulagen, zl.id, (t) => { t.bezeichnung = ev.target.value; })} /></td>
              <td className="num"><Zahl disabled={!darf} wert={zl.betragJeStunde} onChange={(v) => zeile((x) => x.zulagen, zl.id, (t) => { t.betragJeStunde = v ?? '0'; })} /></td>
              <td className="num"><Zahl disabled={!darf} wert={zl.anteilProzent} onChange={(v) => zeile((x) => x.zulagen, zl.id, (t) => { t.anteilProzent = v ?? '0'; })} /></td>
              <td>{darf && <button className="btn small" onClick={() => aendern((x) => { x.zulagen = x.zulagen.filter((y) => y.id !== zl.id); })}>×</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {darf && <button className="btn small" onClick={() => aendern((x) => { x.zulagen.push({ id: newId('kz'), bezeichnung: 'Zulage', betragJeStunde: '0', anteilProzent: '100' }); })}>+ Zulage</button>}
      <p className="muted small">Überstunden {pz(e.ueberstundenProzent)} + Zulagen {pz(e.zulagenProzent)} + weitere = <b>{pz(e.aufzahlungenProzent)}</b> vom Mittellohn ({dez(e.aufzahlungen, 4)} €/h)</p>

      <h4>3. Umgelegte Lohnnebenkosten</h4>
      <div className="formgrid kompakt">
        <label>Urlaubstage<Zahl className="num" disabled={!darf} wert={s.zeiten.urlaubstage} placeholder="0" onChange={(v) => aendern((x) => { x.zeiten.urlaubstage = v; })} /></label>
        <label>Feiertage<Zahl className="num" disabled={!darf} wert={s.zeiten.feiertage} placeholder="0" onChange={(v) => aendern((x) => { x.zeiten.feiertage = v; })} /></label>
        <label>Krankenstandstage<Zahl className="num" disabled={!darf} wert={s.zeiten.krankenstandstage} placeholder="0" onChange={(v) => aendern((x) => { x.zeiten.krankenstandstage = v; })} /></label>
        <label>Sonstige bezahlte Tage<Zahl className="num" disabled={!darf} wert={s.zeiten.sonstigeTage} placeholder="0" onChange={(v) => aendern((x) => { x.zeiten.sonstigeTage = v; })} /></label>
        <label title="z.B. Schlechtwetter, soweit vom Dienstgeber getragen">Ausfallstunden je Jahr<Zahl className="num" disabled={!darf} wert={s.zeiten.ausfallstunden} placeholder="0" onChange={(v) => aendern((x) => { x.zeiten.ausfallstunden = v; })} /></label>
        <label title="Urlaubszuschuss und Weihnachtsremuneration in Monatslöhnen">Sonderzahlungen (Monate)<Zahl className="num" disabled={!darf} wert={s.zeiten.sonderzahlungenMonate} placeholder="0" onChange={(v) => aendern((x) => { x.zeiten.sonderzahlungenMonate = v; })} /></label>
      </div>
      <p className="muted small">
        Bezahlte Stunden {dez(e.bezahlteStunden, 2)} − Nichtleistungsstunden {dez(e.nichtleistungsStunden, 2)} = produktive Stunden {dez(e.produktiveStunden, 2)};
        Sonderzahlungen {dez(e.sonderzahlungsStunden, 2)} Std. → Zeitanteil <b>{pz(e.zeitanteilProzent)}</b>
      </p>
      <table className="grid">
        <thead><tr><th>Abgabe des Dienstgebers</th><th className="num">%</th><th>Bemessung</th><th /></tr></thead>
        <tbody>
          {s.abgaben.map((a) => (
            <tr key={a.id}>
              <td><input className="w24" disabled={!darf} value={a.bezeichnung} onChange={(ev) => zeile((x) => x.abgaben, a.id, (t) => { t.bezeichnung = ev.target.value; })} /></td>
              <td className="num"><Zahl disabled={!darf} wert={a.prozent} onChange={(v) => zeile((x) => x.abgaben, a.id, (t) => { t.prozent = v ?? '0'; })} /></td>
              <td>
                <select disabled={!darf} value={a.basis} onChange={(ev) => zeile((x) => x.abgaben, a.id, (t) => { t.basis = ev.target.value as 'brutto' | 'lohn'; })}>
                  <option value="brutto">Bruttolohn (inkl. Nichtleistungszeiten)</option><option value="lohn">Lohn der produktiven Stunden</option>
                </select>
              </td>
              <td>{darf && <button className="btn small" onClick={() => aendern((x) => { x.abgaben = x.abgaben.filter((y) => y.id !== a.id); })}>×</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {darf && <button className="btn small" onClick={() => aendern((x) => { x.abgaben.push({ id: newId('ka'), bezeichnung: 'Abgabe', prozent: '0', basis: 'brutto' }); })}>+ Abgabe</button>}
      <p className="muted small">Zeitanteil {pz(e.zeitanteilProzent)} + Abgaben auf Bruttolohn {pz(e.abgabenBruttoProzent)} × (1 + Zeitanteil) + Abgaben auf Lohn {pz(e.abgabenLohnProzent)} = <b>{pz(e.lohnnebenkostenProzent)}</b></p>

      <h4>4. Lohngebundene Kosten</h4>
      <table className="grid">
        <thead><tr><th>Kosten</th><th className="num">Betrag €</th><th>je</th><th /></tr></thead>
        <tbody>
          {s.lohngebunden.map((k) => (
            <tr key={k.id}>
              <td><input className="w24" disabled={!darf} value={k.bezeichnung} onChange={(ev) => zeile((x) => x.lohngebunden, k.id, (t) => { t.bezeichnung = ev.target.value; })} /></td>
              <td className="num"><Zahl disabled={!darf} wert={k.betrag} onChange={(v) => zeile((x) => x.lohngebunden, k.id, (t) => { t.betrag = v ?? '0'; })} /></td>
              <td><select disabled={!darf} value={k.je} onChange={(ev) => zeile((x) => x.lohngebunden, k.id, (t) => { t.je = ev.target.value as 'tag' | 'stunde'; })}><option value="stunde">Stunde</option><option value="tag">Arbeitstag</option></select></td>
              <td>{darf && <button className="btn small" onClick={() => aendern((x) => { x.lohngebunden = x.lohngebunden.filter((y) => y.id !== k.id); })}>×</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {darf && <button className="btn small" onClick={() => aendern((x) => { x.lohngebunden.push({ id: newId('kl'), bezeichnung: 'Kosten', betrag: '0', je: 'stunde' }); })}>+ Kosten</button>}

      <h4>5. Ergebnis je Stunde</h4>
      <table className="grid k3-ergebnis">
        <tbody>
          <tr><td>Mittellohn</td><td className="num">{dez(e.mittellohn, 4)}</td></tr>
          <tr><td>Aufzahlungen {pz(e.aufzahlungenProzent)}</td><td className="num">{dez(e.aufzahlungen, 4)}</td></tr>
          <tr><td>Umgelegte Lohnnebenkosten {pz(e.lohnnebenkostenProzent)}</td><td className="num">{dez(e.lohnnebenkosten, 4)}</td></tr>
          <tr><td>Lohngebundene Kosten</td><td className="num">{dez(e.lohngebundenJeStunde, 4)}</td></tr>
          <tr className="summe"><td>Mittellohnkosten €/h</td><td className="num">{dez(e.mittellohnkosten, 4)}</td></tr>
        </tbody>
      </table>
      {e.hinweise.map((h) => <p key={h} className="error-text small">{h}</p>)}
      <p className="muted small">Der Gesamtzuschlag (K6) und damit der Mittellohnpreis werden je LV in der Kalkulation festgelegt.</p>
      {darf && (
        <div className="row">
          <button className="btn small danger" onClick={async () => { if (!confirm(`„${s.name}“ löschen?`)) return; await stammdaten.loeschen('k3satz', s.id); geloescht(); }}>Löschen</button>
          <button className="btn small" onClick={async () => { const kopie = { ...structuredClone(s), id: newId('k3'), name: `${s.name} (Kopie)` }; await stammdaten.speichern('k3satz', kopie); melde('Kopie angelegt.'); gespeichert(); }}>Kopieren</button>
          <span className="spacer" />
          {geaendert && <span className="muted small">nicht gespeichert</span>}
          <button className="btn primary" disabled={!geaendert} onClick={() => void speichern()}>Speichern</button>
        </div>
      )}
    </div>
  );
}

function LohntafelEditor({ tafel, darf, melde, gespeichert, geloescht }: EditorProps & { tafel: Lohntafel }) {
  const [t, setT] = useState<Lohntafel>(() => structuredClone(tafel));
  const [geaendert, setGeaendert] = useState(false);
  const aendern = (fn: (x: Lohntafel) => void) => { setT((alt) => { const n = structuredClone(alt); fn(n); return n; }); setGeaendert(true); };
  const gruppe = (id: string, fn: (g: Lohntafel['gruppen'][number]) => void) => aendern((x) => { const g = x.gruppen.find((y) => y.id === id); if (g) fn(g); });
  return (
    <div>
      <div className="row center wrap">
        <label className="inline">Bezeichnung<input className="w24" disabled={!darf} value={t.name} onChange={(ev) => aendern((x) => { x.name = ev.target.value; })} /></label>
        <label className="inline">gültig ab<input type="date" disabled={!darf} value={t.gueltigAb ?? ''} onChange={(ev) => aendern((x) => { x.gueltigAb = ev.target.value || undefined; })} /></label>
      </div>
      <table className="grid">
        <thead><tr><th>Gruppe</th><th>Bezeichnung</th><th className="num">KV-Lohn €/h</th><th /></tr></thead>
        <tbody>
          {t.gruppen.map((g) => (
            <tr key={g.id}>
              <td><input className="w4" disabled={!darf} value={g.gruppe} onChange={(ev) => gruppe(g.id, (y) => { y.gruppe = ev.target.value; })} /></td>
              <td><input className="w24" disabled={!darf} value={g.bezeichnung ?? ''} onChange={(ev) => gruppe(g.id, (y) => { y.bezeichnung = ev.target.value || undefined; })} /></td>
              <td className="num"><Zahl disabled={!darf} wert={g.kvLohn} onChange={(v) => gruppe(g.id, (y) => { y.kvLohn = v ?? '0'; })} /></td>
              <td>{darf && <button className="btn small" onClick={() => aendern((x) => { x.gruppen = x.gruppen.filter((y) => y.id !== g.id); })}>×</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {darf && (
        <div className="row">
          <button className="btn small" onClick={() => aendern((x) => { x.gruppen.push({ id: newId('lg'), gruppe: '', kvLohn: '0' }); })}>+ Gruppe</button>
          <button className="btn small danger" onClick={async () => { if (!confirm(`„${t.name}“ löschen?`)) return; await stammdaten.loeschen('lohntafel', t.id); geloescht(); }}>Löschen</button>
          <span className="spacer" />
          {geaendert && <span className="muted small">nicht gespeichert</span>}
          <button className="btn primary" disabled={!geaendert} onClick={async () => {
            try { await stammdaten.speichern('lohntafel', t); setGeaendert(false); melde(`${t.name} gespeichert.`); gespeichert(); } catch (e) { melde((e as Error).message, true); }
          }}>Speichern</button>
        </div>
      )}
      <p className="muted small">In einem K3-Satz übernimmt „Löhne aus Lohntafel“ die KV-Löhne nach Gruppe.</p>
    </div>
  );
}

/** Kalkulation: Mittellohn aus einem K3-Satz übernehmen */
export function K3Uebernahme({ grundlagen, schreibrecht, aendern, meldung }: {
  grundlagen: Kalkulationsgrundlagen; schreibrecht: boolean;
  aendern: (fn: (g: Kalkulationsgrundlagen) => void) => void; meldung: (t: string, f?: boolean) => void;
}) {
  const [saetze, setSaetze] = useState<K3Satz[] | null>(null);
  const [wahl, setWahl] = useState('');
  const laden = () => stammdaten.liste('k3satz').then((s) => { setSaetze(s); setWahl((w) => w || grundlagen.k3?.satzId || s[0]?.id || ''); }).catch((e) => meldung(e.message, true));
  const k3 = grundlagen.k3;
  return (
    <div className="k3-uebernahme">
      {k3 && <p className="muted small">Aus K3-Satz „{k3.name}“ vom {new Date(k3.am).toLocaleDateString('de-AT')} (Mittellohnkosten {dez(k3.ergebnis.mittellohnkosten, 2)} €/h).</p>}
      {schreibrecht && (saetze === null ? (
        <button className="btn small" onClick={() => void laden()}>Aus K3-Satz übernehmen …</button>
      ) : saetze.length === 0 ? (
        <p className="muted small">Noch keine K3-Sätze. Anlegen unter Stammdaten → Bruttomittellohn.</p>
      ) : (
        <div className="row center">
          <select value={wahl} onChange={(e) => setWahl(e.target.value)}>{saetze.map((s) => <option key={s.id} value={s.id}>{s.name} – {dez(k3Rechnen(s).mittellohnkosten, 2)} €/h</option>)}</select>
          <button className="btn small primary" onClick={() => {
            const s = saetze.find((x) => x.id === wahl);
            if (!s) return;
            if (!confirm(`Partie, Aufzahlungen, Lohnnebenkosten und lohngebundene Kosten aus „${s.name}“ übernehmen? Die bisherigen Werte im K3 werden ersetzt.`)) return;
            aendern((g) => { k3InKalkulation(g, s); });
            meldung(`K3-Satz „${s.name}“ übernommen.`);
            setSaetze(null);
          }}>Übernehmen</button>
          <button className="btn small" onClick={() => setSaetze(null)}>Abbrechen</button>
        </div>
      ))}
    </div>
  );
}
