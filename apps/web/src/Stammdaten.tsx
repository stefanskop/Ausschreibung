import { Fragment, useEffect, useState } from 'react';
import {
  artikelNettopreis, betriebsmittelAusArtikel, betriebsmittelAusPreislisten, formatDecimal, geraetekosten, indexwerteEinlesen, lieferantBewerten, newId, normalizeDecimal,
  type Artikel, type Bauelement, type Betriebsmittel, type Beurteilung, type Geraetedaten, type Lieferant, type Preisindex,
} from '@ausschreibung/core';
import { stammdaten, type PreislisteKopf } from './api';
import { darfBearbeiten, useBenutzer } from './App';
import { Bruttomittellohn } from './Mittellohn';

type Tab = 'preislisten' | 'betriebsmittel' | 'mittellohn' | 'lieferanten' | 'bauelemente' | 'preisindizes';
const TABS: Record<Tab, string> = { preislisten: 'Preislisten', betriebsmittel: 'Betriebsmittel', mittellohn: 'Bruttomittellohn', lieferanten: 'Lieferanten und Nachunternehmer', bauelemente: 'Bauelemente', preisindizes: 'Preisindizes' };
export const BM_ARTEN: Record<Betriebsmittel['art'], string> = { lohn: 'Lohn', material: 'Material', geraet: 'Gerät', fremdleistung: 'Fremdleistung', sonstiges: 'Sonstiges' };
const LF_ARTEN: Record<Lieferant['art'], string> = { lieferant: 'Lieferant', nachunternehmer: 'Nachunternehmer', beides: 'Lieferant und NU' };
const dez = (v: string | undefined, d = 2) => (v === undefined || v === '' ? '' : formatDecimal(v, d));
const zahl = (v: string) => normalizeDecimal(v.trim().replace(/\./g, '').replace(',', '.'));
const heute = () => new Date().toISOString().slice(0, 10);

/** Projektübergreifende Stammdaten der Unternehmerseite */
export function Stammdaten() {
  const [tab, setTab] = useState<Tab>('preislisten');
  const [meldung, setMeldung] = useState<{ text: string; fehler?: boolean } | null>(null);
  const melde = (text: string, fehler = false) => setMeldung({ text, fehler });
  const darf = darfBearbeiten(useBenutzer());
  return (
    <main className="start-main stammdaten">
      <div className="row center">
        <nav className="projekt-tabs">
          {(Object.keys(TABS) as Tab[]).map((t) => <button key={t} className={tab === t ? 'active' : ''} onClick={() => { setTab(t); setMeldung(null); }}>{TABS[t]}</button>)}
        </nav>
        <span className="spacer" />
        {meldung && <span className={meldung.fehler ? 'error-text' : 'muted'}>{meldung.text}</span>}
      </div>
      {tab === 'preislisten' && <Preislisten darf={darf} melde={melde} />}
      {tab === 'betriebsmittel' && <BetriebsmittelListe darf={darf} melde={melde} />}
      {tab === 'mittellohn' && <Bruttomittellohn darf={darf} melde={melde} />}
      {tab === 'lieferanten' && <Lieferanten darf={darf} melde={melde} />}
      {tab === 'bauelemente' && <Bauelemente darf={darf} melde={melde} />}
      {tab === 'preisindizes' && <Preisindizes darf={darf} melde={melde} />}
    </main>
  );
}

interface TeilProps { darf: boolean; melde: (t: string, f?: boolean) => void }

function Preislisten({ darf, melde }: TeilProps) {
  const [listen, setListen] = useState<PreislisteKopf[]>([]);
  const [aktiv, setAktiv] = useState<string | null>(null);
  const [suche, setSuche] = useState('');
  const [treffer, setTreffer] = useState<Artikel[]>([]);
  const laden = () => stammdaten.preislisten().then(setListen).catch((e) => melde(e.message, true));
  useEffect(() => { void laden(); }, []);
  const liste = listen.find((l) => l.id === aktiv);
  useEffect(() => {
    if (!aktiv) { setTreffer([]); return; }
    const t = setTimeout(() => stammdaten.suche(aktiv, suche).then(setTreffer).catch(() => setTreffer([])), 200);
    return () => clearTimeout(t);
  }, [aktiv, suche]);

  const einlesen = async (f: File | undefined) => {
    if (!f) return;
    try {
      const r = await stammdaten.preislisteImport(f);
      melde(`${r.name}: ${r.anzahl} Artikel eingelesen.${r.hinweise.length ? ` ${r.hinweise.join(' ')}` : ''}`);
      await laden();
      setAktiv(r.id);
    } catch (e) { melde((e as Error).message, true); }
  };
  const kopfAendern = async (fn: (l: PreislisteKopf) => void) => {
    if (!liste) return;
    try {
      const voll = await stammdaten.get('preisliste', liste.id);
      fn(voll as unknown as PreislisteKopf);
      await stammdaten.speichern('preisliste', voll);
      await laden();
    } catch (e) { melde((e as Error).message, true); }
  };
  const rabatteText = (r?: Record<string, string>) => Object.entries(r ?? {}).map(([k, v]) => `${k}=${v.replace('.', ',')}`).join('; ');
  const rabatteLesen = (t: string) => {
    const r: Record<string, string> = {};
    for (const teil of t.split(/[;\n]/)) {
      const [k, v] = teil.split('=').map((x) => x?.trim());
      const z = v ? zahl(v) : undefined;
      if (k && z) r[k] = z;
    }
    return r;
  };
  const zuBetriebsmittel = async (a: Artikel) => {
    if (!liste) return;
    try {
      const b = betriebsmittelAusArtikel({ ...liste, artikel: [] }, a);
      await stammdaten.speichern('betriebsmittel', b);
      melde(`„${b.bezeichnung}“ als Betriebsmittel angelegt (${dez(b.preis, 2)} € je ${b.einheit ?? 'Einheit'}).`);
    } catch (e) { melde((e as Error).message, true); }
  };

  return (
    <div className="stamm-zwei">
      <section>
        <div className="row center">
          <h3>Preislisten</h3>
          <span className="spacer" />
          {darf && <label className="btn small" title="DATANORM 4 (z.B. .001), Excel oder CSV mit Artikelnummer, Bezeichnung und Preis">Preisliste einlesen …<input type="file" hidden accept=".001,.002,.003,.dat,.txt,.csv,.xlsx" onChange={(e) => { void einlesen(e.target.files?.[0]); e.target.value = ''; }} /></label>}
        </div>
        {!listen.length && <p className="muted">Noch keine Preislisten. Lesen Sie eine DATANORM-Datei oder eine Excel-/CSV-Tabelle des Lieferanten ein.</p>}
        <table className="grid">
          <tbody>
            {listen.map((l) => (
              <tr key={l.id} className={l.id === aktiv ? 'selected' : ''} onClick={() => setAktiv(l.id)}>
                <td>{l.name}</td><td className="muted">{l.lieferant ?? ''}</td><td className="num">{l.anzahl}</td>
                <td>{darf && <button className="btn small danger" onClick={async (e) => { e.stopPropagation(); if (!confirm(`Preisliste „${l.name}“ löschen?`)) return; await stammdaten.loeschen('preisliste', l.id); if (aktiv === l.id) setAktiv(null); await laden(); }}>×</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section>
        {!liste ? <p className="muted">Preisliste wählen, um Artikel zu suchen.</p> : (
          <>
            <div className="row center">
              <label className="inline">Name<input key={`${liste.id}n`} disabled={!darf} defaultValue={liste.name} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== liste.name) void kopfAendern((l) => { l.name = v; }); }} /></label>
              <label className="inline">Gültig ab<input type="date" disabled={!darf} value={liste.gueltigAb ?? ''} onChange={(e) => void kopfAendern((l) => { l.gueltigAb = e.target.value || undefined; })} /></label>
              <label className="inline" title="Rabatt in % je Rabattgruppe, z.B. „R1=20; R2=15; *=5“ (* = alle übrigen). Gilt für Listenpreise.">Rabatte<input key={`${liste.id}r`} className="w16" disabled={!darf} defaultValue={rabatteText(liste.rabatte)} placeholder="R1=20; *=5" onBlur={(e) => { const r = rabatteLesen(e.target.value); if (rabatteText(r) !== rabatteText(liste.rabatte)) void kopfAendern((l) => { l.rabatte = r; }); }} /></label>
            </div>
            <input className="suche" placeholder="Artikel suchen (Nummer, Text, EAN) …" value={suche} onChange={(e) => setSuche(e.target.value)} />
            <div className="table-wrap">
              <table className="grid">
                <thead><tr><th>Art.-Nr.</th><th>Bezeichnung</th><th>EH</th><th className="num">Preis</th><th className="num">PE</th><th>RG</th><th className="num">netto je EH</th><th /></tr></thead>
                <tbody>
                  {treffer.map((a) => (
                    <tr key={a.nr}>
                      <td>{a.nr}</td><td>{a.text}{a.text2 ? <span className="muted"> {a.text2}</span> : null}</td><td>{a.einheit ?? ''}</td>
                      <td className="num">{dez(a.preis)}{a.preisart === 'netto' ? '' : <span className="muted small"> L</span>}</td><td className="num">{a.preiseinheit ?? 1}</td><td>{a.rabattgruppe ?? ''}</td>
                      <td className="num">{dez(artikelNettopreis(a, liste), 4)}</td>
                      <td>{darf && <button className="btn small" title="Als Betriebsmittel für die Kalkulation übernehmen" onClick={() => void zuBetriebsmittel(a)}>→ BM</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted small">L = Listenpreis (Rabatt der Rabattgruppe wird abgezogen). Angezeigt werden höchstens 100 Treffer.</p>
          </>
        )}
      </section>
    </div>
  );
}

function BetriebsmittelListe({ darf, melde }: TeilProps) {
  const [liste, setListe] = useState<Betriebsmittel[]>([]);
  const [geraet, setGeraet] = useState<Betriebsmittel | null>(null);
  const [filter, setFilter] = useState('');
  const laden = () => stammdaten.liste('betriebsmittel').then((l) => setListe(l.sort((a, b) => `${a.art}${a.nr ?? ''}${a.bezeichnung}`.localeCompare(`${b.art}${b.nr ?? ''}${b.bezeichnung}`)))).catch((e) => melde(e.message, true));
  useEffect(() => { void laden(); }, []);
  const speichern = async (b: Betriebsmittel) => {
    try { await stammdaten.speichern('betriebsmittel', b); setListe((l) => l.map((x) => (x.id === b.id ? b : x))); } catch (e) { melde((e as Error).message, true); }
  };
  const neu = async () => {
    const b: Betriebsmittel = { id: newId('bm'), art: 'material', bezeichnung: 'Neues Betriebsmittel', preis: '0' };
    await stammdaten.speichern('betriebsmittel', b);
    setListe((l) => [...l, b]);
  };
  const ausPreislisten = async () => {
    try {
      const ids = [...new Set(liste.map((b) => b.preislisteId).filter((x): x is string => !!x))];
      const listen = await Promise.all(ids.map((id) => stammdaten.get('preisliste', id).catch(() => undefined)));
      const geaendert = betriebsmittelAusPreislisten(liste, listen.filter((x) => !!x));
      for (const b of geaendert) await stammdaten.speichern('betriebsmittel', b);
      melde(`${geaendert.length} Preise aus den Preislisten aktualisiert.`);
      await laden();
    } catch (e) { melde((e as Error).message, true); }
  };
  const f = filter.trim().toLowerCase();
  const sichtbar = f ? liste.filter((b) => `${b.nr ?? ''} ${b.bezeichnung} ${b.gruppe ?? ''}`.toLowerCase().includes(f)) : liste;
  const feld = (b: Betriebsmittel, k: 'nr' | 'bezeichnung' | 'einheit' | 'gruppe', cls = '') => (
    <input key={`${b.id}${k}${b[k] ?? ''}`} className={cls} disabled={!darf} defaultValue={b[k] ?? ''} onBlur={(e) => { const v = e.target.value.trim(); if (v !== (b[k] ?? '')) void speichern({ ...b, [k]: k === 'bezeichnung' ? v : v || undefined }); }} />
  );
  return (
    <section>
      <div className="row center">
        <input className="suche" placeholder="Filtern …" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <span className="spacer" />
        {darf && <button className="btn small" onClick={() => void ausPreislisten()} title="Preise der Betriebsmittel, die aus einer Preisliste stammen, neu bewerten">Preise aus Preislisten aktualisieren</button>}
        {darf && <button className="btn small" onClick={() => void neu()}>+ Betriebsmittel</button>}
      </div>
      <p className="muted small">Betriebsmittel stehen in der Kalkulation als Komponenten zur Auswahl. Ändert sich ein Preis, übernimmt „Preise aus Stammdaten aktualisieren“ in der Kalkulation den neuen Wert.</p>
      <table className="grid">
        <thead><tr><th>Art</th><th>Nr.</th><th>Bezeichnung</th><th>EH</th><th className="num">Kosten je EH</th><th>Gruppe</th><th>Herkunft</th><th /></tr></thead>
        <tbody>
          {sichtbar.map((b) => (
            <tr key={b.id}>
              <td><select disabled={!darf} value={b.art} onChange={(e) => void speichern({ ...b, art: e.target.value as Betriebsmittel['art'] })}>{Object.entries(BM_ARTEN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
              <td>{feld(b, 'nr', 'w8')}</td><td>{feld(b, 'bezeichnung', 'w24')}</td><td>{feld(b, 'einheit', 'w4')}</td>
              <td><input key={`${b.id}p${b.preis}`} className="num w8" disabled={!darf} defaultValue={dez(b.preis, 2)} onBlur={(e) => { const v = zahl(e.target.value); if (v !== undefined && v !== b.preis) void speichern({ ...b, preis: v }); }} /></td>
              <td>{feld(b, 'gruppe', 'w8')}</td>
              <td className="muted small">
                {b.preislisteId ? `Preisliste, Art. ${b.artikelNr}` : ''}
                {b.art === 'geraet' && <button className="btn tiny" title="Stundensatz aus Neuwert, Abschreibung, Verzinsung, Reparatur und Betriebskosten" onClick={() => setGeraet(b)}>{b.geraet ? `Gerätekosten${b.geraet.listenNr ? ` ${b.geraet.listenNr}` : ''}` : 'Gerätekosten …'}</button>}
              </td>
              <td>{darf && <button className="btn small danger" onClick={async () => { if (!confirm(`„${b.bezeichnung}“ löschen?`)) return; await stammdaten.loeschen('betriebsmittel', b.id); setListe((l) => l.filter((x) => x.id !== b.id)); }}>×</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {geraet && <GeraeteDialog b={geraet} darf={darf} onClose={() => setGeraet(null)} onSpeichern={async (b) => { await speichern(b); setGeraet(null); melde(`Stundensatz für „${b.bezeichnung}“: ${dez(b.preis, 2)} €/h.`); }} />}
    </section>
  );
}

/** Gerätekostenansatz nach dem Schema der Baugeräteliste */
function GeraeteDialog({ b, darf, onClose, onSpeichern }: { b: Betriebsmittel; darf: boolean; onClose: () => void; onSpeichern: (b: Betriebsmittel) => void }) {
  const [g, setG] = useState<Geraetedaten>(b.geraet ?? { neuwert: '', avProzent: '', reparaturProzent: '', stundenJeMonat: '170', ansatzProzent: '100' });
  const k = geraetekosten(g);
  const feld = (key: keyof Geraetedaten, titel: string, hinweis?: string) => (
    <label>{titel}
      <input disabled={!darf} defaultValue={key === 'listenNr' ? g[key] ?? '' : dez(g[key], 4).replace(/,?0+$/, '')} placeholder={hinweis}
        onBlur={(e) => setG({ ...g, [key]: key === 'listenNr' ? e.target.value.trim() || undefined : zahl(e.target.value) ?? (key === 'neuwert' || key === 'avProzent' || key === 'reparaturProzent' ? '' : undefined) })} />
    </label>
  );
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal medium-modal">
        <header><strong>Gerätekosten: {b.bezeichnung}</strong></header>
        <div className="pad">
          <p className="muted small">Werte aus der Baugeräteliste (z.B. ÖBGL) eintragen. Vorhaltekosten je Monat = mittlerer Neuwert × (Abschreibung und Verzinsung + Reparatur) × Ansatz; je Stunde geteilt durch die Einsatzstunden. Betriebskosten = Leistung × Verbrauch × Preis zuzüglich Schmierstoffe. Bedienung kommt über den Lohn der Kalkulation.</p>
          <div className="formgrid">
            {feld('listenNr', 'Nr. in der Geräteliste')}
            {feld('neuwert', 'Mittlerer Neuwert €')}
            {feld('avProzent', 'Abschreibung + Verzinsung %/Monat')}
            {feld('reparaturProzent', 'Reparatur %/Monat')}
            {feld('stundenJeMonat', 'Einsatzstunden je Monat', '170')}
            {feld('ansatzProzent', 'Ansatz der Sätze %', '100')}
            {feld('leistungKw', 'Motorleistung kW')}
            {feld('verbrauchLiterJeKwh', 'Verbrauch l je kWh', 'z.B. 0,15')}
            {feld('energiepreis', 'Treibstoff-/Strompreis €')}
            {feld('schmierstoffProzent', 'Schmierstoffe % vom Treibstoff')}
          </div>
          <table className="grid narrow">
            <tbody>
              <tr><td>Abschreibung und Verzinsung je Monat</td><td className="num">{dez(k.abschreibungVerzinsungMonat, 2)}</td></tr>
              <tr><td>Reparatur je Monat</td><td className="num">{dez(k.reparaturMonat, 2)}</td></tr>
              <tr className="summe"><td>Vorhaltekosten je Monat</td><td className="num">{dez(k.vorhaltungMonat, 2)}</td></tr>
              <tr><td>Vorhaltekosten je Stunde</td><td className="num">{dez(k.vorhaltungStunde, 2)}</td></tr>
              <tr><td>Betriebskosten je Stunde</td><td className="num">{dez(k.betriebStunde, 2)}</td></tr>
              <tr className="summe"><td>Gerätekosten je Einsatzstunde</td><td className="num">{dez(k.gesamtStunde, 2)}</td></tr>
            </tbody>
          </table>
        </div>
        <footer>
          <button className="btn" onClick={onClose}>Abbrechen</button>
          {darf && <button className="btn primary" disabled={!g.neuwert} onClick={() => onSpeichern({ ...b, geraet: g, preis: k.gesamtStunde, einheit: 'h' })}>Als Stundensatz übernehmen</button>}
        </footer>
      </div>
    </div>
  );
}

function Lieferanten({ darf, melde }: TeilProps) {
  const [liste, setListe] = useState<Lieferant[]>([]);
  const [aktiv, setAktiv] = useState<string | null>(null);
  const [entwurf, setEntwurf] = useState<Lieferant | null>(null);
  const laden = () => stammdaten.liste('lieferant').then((l) => setListe(l.sort((a, b) => a.name.localeCompare(b.name)))).catch((e) => melde(e.message, true));
  useEffect(() => { void laden(); }, []);
  useEffect(() => { setEntwurf(structuredClone(liste.find((l) => l.id === aktiv) ?? null)); }, [aktiv, liste]);
  const aendern = (fn: (l: Lieferant) => void) => setEntwurf((e) => { if (!e) return e; const n = structuredClone(e); fn(n); return n; });
  const speichern = async () => {
    if (!entwurf) return;
    try { await stammdaten.speichern('lieferant', entwurf); melde(`${entwurf.name} gespeichert.`); await laden(); } catch (e) { melde((e as Error).message, true); }
  };
  const neu = async () => {
    const l: Lieferant = { id: newId('lf'), name: 'Neuer Lieferant', art: 'lieferant' };
    await stammdaten.speichern('lieferant', l);
    await laden();
    setAktiv(l.id);
  };
  const feld = (k: 'name' | 'ansprechpartner' | 'strasse' | 'plz' | 'ort' | 'telefon' | 'email' | 'uid' | 'anmerkung', titel: string, cls = '') => entwurf && (
    <label className="inline">{titel}<input className={cls} disabled={!darf} value={entwurf[k] ?? ''} onChange={(e) => aendern((l) => { (l as unknown as Record<string, string | undefined>)[k] = e.target.value || undefined; if (k === 'name') l.name = e.target.value; })} /></label>
  );
  const note = (b: Beurteilung, k: 'qualitaet' | 'termintreue' | 'preis' | 'kommunikation') => (
    <select disabled={!darf} value={b[k] ?? ''} onChange={(e) => aendern((l) => { const t = l.beurteilungen!.find((x) => x.id === b.id)!; t[k] = e.target.value ? Number(e.target.value) : undefined; })}>
      <option value="">–</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
    </select>
  );
  const bew = entwurf ? lieferantBewerten(entwurf) : undefined;
  return (
    <div className="stamm-zwei">
      <section>
        <div className="row center"><h3>Firmen</h3><span className="spacer" />{darf && <button className="btn small" onClick={() => void neu()}>+ Firma</button>}</div>
        <table className="grid">
          <tbody>
            {liste.map((l) => {
              const g = lieferantBewerten(l).gesamt;
              return (
                <tr key={l.id} className={l.id === aktiv ? 'selected' : ''} onClick={() => setAktiv(l.id)}>
                  <td>{l.gesperrt ? <s>{l.name}</s> : l.name}</td><td className="muted small">{LF_ARTEN[l.art]}</td><td className="muted small">{l.gewerke?.join(', ')}</td>
                  <td className="num" title="Durchschnittsnote (1 = sehr gut)">{g ? g.replace('.', ',') : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <section>
        {!entwurf ? <p className="muted">Firma wählen oder anlegen.</p> : (
          <>
            <div className="row center wrap">
              {feld('name', 'Name', 'w24')}
              <label className="inline">Art<select disabled={!darf} value={entwurf.art} onChange={(e) => aendern((l) => { l.art = e.target.value as Lieferant['art']; })}>{Object.entries(LF_ARTEN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label className="inline">Gewerke<input className="w16" disabled={!darf} value={entwurf.gewerke?.join(', ') ?? ''} placeholder="z.B. Dachdecker, Spengler" onChange={(e) => aendern((l) => { const g = e.target.value.split(',').map((x) => x.trim()).filter(Boolean); l.gewerke = g.length ? g : undefined; })} /></label>
              <label className="inline"><input type="checkbox" disabled={!darf} checked={!!entwurf.gesperrt} onChange={(e) => aendern((l) => { l.gesperrt = e.target.checked || undefined; })} /> gesperrt</label>
            </div>
            <div className="row center wrap">
              {feld('ansprechpartner', 'Ansprechpartner')}{feld('strasse', 'Straße')}{feld('plz', 'PLZ', 'w4')}{feld('ort', 'Ort')}
            </div>
            <div className="row center wrap">{feld('telefon', 'Telefon')}{feld('email', 'E-Mail', 'w16')}{feld('uid', 'UID')}{feld('anmerkung', 'Anmerkung', 'w24')}</div>
            <h4>Beurteilung {bew?.gesamt && <span className="muted">· Durchschnitt {bew.gesamt.replace('.', ',')} aus {bew.anzahl}</span>}</h4>
            <table className="grid">
              <thead><tr><th>Datum</th><th>Projekt</th><th>Qualität</th><th>Termintreue</th><th>Preis</th><th>Kommunikation</th><th>Anmerkung</th><th /></tr></thead>
              <tbody>
                {(entwurf.beurteilungen ?? []).map((b) => (
                  <tr key={b.id}>
                    <td><input type="date" disabled={!darf} value={b.datum} onChange={(e) => aendern((l) => { l.beurteilungen!.find((x) => x.id === b.id)!.datum = e.target.value; })} /></td>
                    <td><input disabled={!darf} value={b.projekt ?? ''} onChange={(e) => aendern((l) => { l.beurteilungen!.find((x) => x.id === b.id)!.projekt = e.target.value || undefined; })} /></td>
                    <td>{note(b, 'qualitaet')}</td><td>{note(b, 'termintreue')}</td><td>{note(b, 'preis')}</td><td>{note(b, 'kommunikation')}</td>
                    <td><input disabled={!darf} value={b.anmerkung ?? ''} onChange={(e) => aendern((l) => { l.beurteilungen!.find((x) => x.id === b.id)!.anmerkung = e.target.value || undefined; })} /></td>
                    <td>{darf && <button className="btn small danger" onClick={() => aendern((l) => { l.beurteilungen = l.beurteilungen!.filter((x) => x.id !== b.id); })}>×</button>}</td>
                  </tr>
                ))}
                {bew && bew.anzahl > 0 && <tr className="summe"><td colSpan={2}>Durchschnitt</td><td>{bew.qualitaet?.replace('.', ',')}</td><td>{bew.termintreue?.replace('.', ',')}</td><td>{bew.preis?.replace('.', ',')}</td><td>{bew.kommunikation?.replace('.', ',')}</td><td colSpan={2} /></tr>}
              </tbody>
            </table>
            <p className="muted small">Noten 1 (sehr gut) bis 5 (ungenügend).</p>
            {darf && (
              <div className="row">
                <button className="btn small" onClick={() => aendern((l) => { (l.beurteilungen ??= []).push({ id: newId('bu'), datum: heute() }); })}>+ Beurteilung</button>
                <span className="spacer" />
                <button className="btn small danger" onClick={async () => { if (!confirm(`„${entwurf.name}“ löschen?`)) return; await stammdaten.loeschen('lieferant', entwurf.id); setAktiv(null); await laden(); }}>Löschen</button>
                <button className="btn primary" onClick={() => void speichern()}>Speichern</button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

function Bauelemente({ darf, melde }: TeilProps) {
  const [liste, setListe] = useState<Bauelement[]>([]);
  const [offen, setOffen] = useState<string | null>(null);
  const laden = () => stammdaten.liste('bauelement').then((l) => setListe(l.sort((a, b) => a.name.localeCompare(b.name)))).catch((e) => melde(e.message, true));
  useEffect(() => { void laden(); }, []);
  return (
    <section>
      <p className="muted small">Bauelemente fassen mehrere Positionen mit Mengenfaktor zusammen (z.B. „Innenwand 12 cm“ je m²). Sie werden im LV unter „Werkzeuge“ aus markierten Positionen gespeichert und dort mit einer Menge eingefügt.</p>
      {!liste.length && <p className="muted">Noch keine Bauelemente.</p>}
      <table className="grid">
        <thead><tr><th>Bezeichnung</th><th>EH</th><th>Gruppe</th><th className="num">Teile</th><th /></tr></thead>
        <tbody>
          {liste.map((e) => (
            <Fragment key={e.id}>
              <tr onClick={() => setOffen(offen === e.id ? null : e.id)} className={offen === e.id ? 'selected' : ''}>
                <td>{e.name}</td><td>{e.einheit}</td><td>{e.gruppe ?? ''}</td><td className="num">{e.teile.length}</td>
                <td>{darf && <button className="btn small danger" onClick={async (ev) => { ev.stopPropagation(); if (!confirm(`„${e.name}“ löschen?`)) return; await stammdaten.loeschen('bauelement', e.id); await laden(); }}>×</button>}</td>
              </tr>
              {offen === e.id && e.teile.map((t, i) => (
                <tr key={`${e.id}-${i}`} className="unterzeile">
                  <td colSpan={2}>· {t.position.stichwort ?? t.position.stichwortKurz ?? ''}</td><td>{t.position.einheit}</td><td className="num">{dez(t.faktor, 4)} je {e.einheit}</td><td />
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** Baupreis- und Baukostenindizes: rechnen Preise aus dem Preisspeicher auf den heutigen Preisstand um */
function Preisindizes({ darf, melde }: TeilProps) {
  const [liste, setListe] = useState<Preisindex[]>([]);
  const [aktiv, setAktiv] = useState<string | null>(null);
  const [text, setText] = useState('');
  const laden = () => stammdaten.liste('preisindex').then((l) => setListe(l.sort((a, b) => a.name.localeCompare(b.name)))).catch((e) => melde(e.message, true));
  useEffect(() => { void laden(); }, []);
  const idx = liste.find((x) => x.id === aktiv);
  const speichern = async (x: Preisindex) => {
    try { await stammdaten.speichern('preisindex', x); await laden(); setAktiv(x.id); } catch (e) { melde((e as Error).message, true); }
  };
  const monate = Object.keys(idx?.werte ?? {}).sort().reverse();
  return (
    <div className="stamm-zwei">
      <section>
        <div className="row center"><h3>Preisindizes</h3><span className="spacer" />
          {darf && <button className="btn small" onClick={() => { const name = prompt('Bezeichnung des Index, z.B. „Baupreisindex Hochbau (2020 = 100)“')?.trim(); if (name) void speichern({ id: newId('pix'), name, werte: {} }); }}>+ Index</button>}
        </div>
        <p className="muted small">Mit einem Index rechnet der Preisspeicher ältere Preise auf den gewählten Preisstand um. Die Werte veröffentlicht z.B. die Statistik Austria (Baupreisindex je Quartal, Baukostenindex je Monat).</p>
        {!liste.length && <p className="muted">Noch keine Indizes.</p>}
        <table className="grid"><tbody>
          {liste.map((x) => {
            const letzter = Object.keys(x.werte).sort().at(-1);
            return (
              <tr key={x.id} className={x.id === aktiv ? 'selected' : ''} onClick={() => setAktiv(x.id)}>
                <td>{x.name}</td><td className="muted">{letzter ? `bis ${letzter.slice(5)}.${letzter.slice(0, 4)}` : 'keine Werte'}</td>
                <td>{darf && <button className="btn small danger" onClick={async (e) => { e.stopPropagation(); if (!confirm(`Index „${x.name}“ löschen?`)) return; try { await stammdaten.loeschen('preisindex', x.id); await laden(); } catch (f) { melde((f as Error).message, true); } }}>×</button>}</td>
              </tr>
            );
          })}
        </tbody></table>
      </section>
      <section>
        {!idx ? <p className="muted">Index wählen, um Werte einzutragen.</p> : <>
          <label>Bezeichnung<input key={idx.id} disabled={!darf} defaultValue={idx.name} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== idx.name) void speichern({ ...idx, name: v }); }} /></label>
          {darf && <>
            <label>Werte einfügen, je Zeile Monat und Wert (bei Quartalswerten der erste Monat des Quartals)
              <textarea rows={5} value={text} placeholder={'2025-01; 128,4\n04.2025 129,1'} onChange={(e) => setText(e.target.value)} />
            </label>
            <button className="btn small primary" disabled={!text.trim()} onClick={() => {
              const w = indexwerteEinlesen(text);
              const n = Object.keys(w).length;
              if (!n) return melde('Keine Werte erkannt. Erwartet wird z.B. „2025-01; 128,4“.', true);
              void speichern({ ...idx, werte: { ...idx.werte, ...w } }); setText(''); melde(`${n} Indexwerte übernommen.`);
            }}>Werte übernehmen</button>
          </>}
          <table className="grid narrow"><thead><tr><th>Monat</th><th className="num">Wert</th><th /></tr></thead><tbody>
            {monate.map((m) => <tr key={m}><td>{m.slice(5)}.{m.slice(0, 4)}</td><td className="num">{idx.werte[m]!.replace('.', ',')}</td><td>{darf && <button className="btn tiny danger" title="Wert löschen" onClick={() => { const { [m]: _weg, ...rest } = idx.werte; void speichern({ ...idx, werte: rest }); }}>×</button>}</td></tr>)}
          </tbody></table>
        </>}
      </section>
    </div>
  );
}
