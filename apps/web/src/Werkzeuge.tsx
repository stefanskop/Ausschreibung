import { useEffect, useMemo, useState } from 'react';
import { a2063Ausgabe } from './a2063Ausgabe';
import {
  allePositionen, bauelementAusLv, bauelementEinfuegen, bieterlueckenFuellen, positionsSchluessel, type Bauelement, datentraegerPruefen, preiseAusLv, type DatentraegerBericht, formatDecimal, lvEinfuegen, lvSortieren, lvVergleichen, mengeNachSchluessel, normalizeDecimal,
  offeneBieterluecken, preiseUmrechnen, prognoseAlsLvMenge, prognoseAusLv, prognoseBerechnen, rechnungsMenge, type PrognoseQuelle, pruefsummen, stoffgruppenAuswertung, topAuswertung, uebersetzungenUebernehmen,
  type Leistungsverzeichnis, type UmrechnenOptionen, type UmrechnenProtokoll,
} from '@ausschreibung/core';
import { api, stammdaten, type LvSummary } from './api';
import { Ausschreibungslisten } from './Listen';

interface Props {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  meldung: (text: string, fehler?: boolean) => void;
  /** Zur Position springen (Schlüssel wie „011202A“) */
  springen?: (ort: string) => void;
}

const zahl = (v: string) => normalizeDecimal(v.trim().replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
const d2 = (v?: string) => (v === undefined ? '' : formatDecimal(v, 2));
const d3 = (v?: string) => (v === undefined ? '' : formatDecimal(v, 3));
const lgListe = (t: string) => t.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);

function csvSpeichern(name: string, zeilen: (string | undefined)[][]) {
  const text = '﻿' + zeilen.map((z) => z.map((c) => `"${(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function Werkzeuge({ lv, schreibrecht, mutate, meldung, springen }: Props) {
  const ro = !schreibrecht;
  const [andere, setAndere] = useState<LvSummary[]>([]);
  useEffect(() => { api.list().then((l) => setAndere(l.filter((x) => x.id !== lv.id && x.art !== 'leistungsbuch'))).catch(() => setAndere([])); }, [lv.id]);
  const lvName = (x: LvSummary) => [x.lvCode, x.lvBezeichnung, x.vorhaben && `(${x.vorhaben})`].filter(Boolean).join(' ') || x.id;

  // Prognosemengen
  const [pFaktor, setPFaktor] = useState('1,10');
  const [pNurLeere, setPNurLeere] = useState(true);
  const [pQuelle, setPQuelle] = useState('');
  const [pAus, setPAus] = useState<PrognoseQuelle>('abgerechnet');
  const prognoseUebernehmen = async () => {
    try {
      const q = (await api.get(pQuelle)).lv;
      const letzte = [...(q.abrechnung?.rechnungen ?? [])].sort((a, b) => b.nr - a.nr)[0];
      if (pAus === 'abgerechnet' && !letzte) { meldung('Das gewählte LV hat keine Rechnung.', true); return; }
      let r = { uebernommen: 0, nichtGefunden: [] as string[] };
      mutate((d) => { r = prognoseAusLv(d, q, { aus: pAus, nurLeere: pNurLeere, mengeAus: (k) => (letzte ? rechnungsMenge(letzte, k, q) : undefined) }); });
      meldung(`${r.uebernommen} Prognosemengen übernommen${r.nichtGefunden.length ? `, ${r.nichtGefunden.length} Positionen dort nicht vorhanden` : ''}.`);
    } catch (e) { meldung((e as Error).message, true); }
  };

  // Umrechnen
  const [art, setArt] = useState<UmrechnenOptionen['art']>('prozent');
  const [wert, setWert] = useState('');
  const [stellen, setStellen] = useState(2);
  const [lgs, setLgs] = useState('');
  const [waehrung, setWaehrung] = useState('');
  const [protokoll, setProtokoll] = useState<UmrechnenProtokoll | null>(null);
  const optionen = (): UmrechnenOptionen => ({ art, wert: zahl(wert) ?? '', stellen, lgs: lgListe(lgs), waehrung: art === 'faktor' && waehrung.trim() ? waehrung.trim() : undefined });
  const vorschau = () => {
    try { setProtokoll(preiseUmrechnen(structuredClone(lv), optionen())); } catch (e) { meldung((e as Error).message, true); }
  };
  const anwenden = () => {
    let p: UmrechnenProtokoll | undefined;
    try {
      if (mutate((d) => { p = preiseUmrechnen(d, optionen()); })) { setProtokoll(p!); meldung(`${p!.zeilen.length} Einheitspreise umgerechnet (Faktor ${formatDecimal(p!.faktor, 6)}). Rückgängig mit Strg+Z.`); }
    } catch (e) { meldung((e as Error).message, true); }
  };

  // Zusammenfügen und Vergleich
  const [quelle, setQuelle] = useState('');
  const [modus, setModus] = useState<'zusammenfuehren' | 'anhaengen'>('zusammenfuehren');
  const [vergleichMit, setVergleichMit] = useState('');
  const [vergleich, setVergleich] = useState<ReturnType<typeof lvVergleichen> | null>(null);
  const einfuegen = async () => {
    try {
      const q = (await api.get(quelle)).lv;
      let e: ReturnType<typeof lvEinfuegen> | undefined;
      if (mutate((d) => { e = lvEinfuegen(d, q, modus); })) {
        const um = Object.entries(e!.umnummeriert).map(([a, b]) => `${a}→${b}`).join(', ');
        meldung(`${e!.positionen} Positionen übernommen${e!.lgs ? `, ${e!.lgs} Leistungsgruppen neu` : ''}${um ? ` (umnummeriert ${um})` : ''}${e!.konflikte.length ? `; ${e!.konflikte.length} schon vorhanden und nicht übernommen: ${e!.konflikte.slice(0, 8).join(', ')}${e!.konflikte.length > 8 ? ' …' : ''}` : ''}.`);
      }
    } catch (err) { meldung((err as Error).message, true); }
  };
  useEffect(() => {
    setVergleich(null);
    if (vergleichMit) api.get(vergleichMit).then((s) => setVergleich(lvVergleichen(s.lv, lv))).catch(() => setVergleich(null));
  }, [vergleichMit, lv]);

  const summen = useMemo(() => pruefsummen(lv), [lv]);
  const luecken = useMemo(() => offeneBieterluecken(lv), [lv]);
  const [lueckenText, setLueckenText] = useState('lt. Angebot');
  const [nurPflicht, setNurPflicht] = useState(true);
  const stoff = useMemo(() => stoffgruppenAuswertung(lv), [lv]);
  const tops = useMemo(() => topAuswertung(lv), [lv]);
  const [schluessel, setSchluessel] = useState('');
  const [schluesselLgs, setSchluesselLgs] = useState('');
  const hatNachtraege = !!lv.abrechnung?.nachtraege.length;

  // Datenaustausch
  const [teilLgs, setTeilLgs] = useState('');
  const [teilPreise, setTeilPreise] = useState(false);
  const [nurLeere, setNurLeere] = useState(false);
  const [aufschlag, setAufschlag] = useState('');
  const [bericht, setBericht] = useState<DatentraegerBericht | null>(null);
  const [berichtEigen, setBerichtEigen] = useState(false);
  const dateiLesen = async (datei: File) => {
    const r = await fetch(`/api/werkzeuge/lesen?dateiname=${encodeURIComponent(datei.name)}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: datei });
    const j = await r.json();
    if (!r.ok) throw new Error(j.fehler ?? `Fehler ${r.status}`);
    return j as { lv: Leistungsverzeichnis; bericht: DatentraegerBericht; hinweise: string[] };
  };
  const preiseEinlesen = async (datei: File | undefined) => {
    if (!datei) return;
    try {
      const { lv: q } = await dateiLesen(datei);
      let e: ReturnType<typeof preiseAusLv> | undefined;
      if (mutate((d) => { e = preiseAusLv(d, q, { nurLeere, aufschlagProzent: zahl(aufschlag) }); })) {
        meldung(`${e!.uebernommen} Preise übernommen, ${e!.unveraendert} unverändert${e!.nichtGefunden.length ? `, ${e!.nichtGefunden.length} Positionen nicht im LV (${e!.nichtGefunden.slice(0, 5).join(', ')}${e!.nichtGefunden.length > 5 ? ' …' : ''})` : ''}${e!.einheitAbweichend.length ? `, ${e!.einheitAbweichend.length} mit anderer Einheit übersprungen` : ''}.`);
      }
    } catch (err) { meldung((err as Error).message, true); }
  };
  const pruefenDatei = async (datei: File | undefined) => {
    if (!datei) return;
    try { setBericht((await dateiLesen(datei)).bericht); setBerichtEigen(false); } catch (err) { meldung((err as Error).message, true); }
  };

  const schluesselAnwenden = () => {
    const anteile: Record<string, string> = {};
    for (const teil of schluessel.split(/[;\n]+/)) {
      const m = /^\s*(.+?)\s*[=:]\s*([\d.,]+)\s*$/.exec(teil);
      if (m) anteile[m[1]!] = zahl(m[2]!) ?? '0';
    }
    const unbekannt = Object.keys(anteile).filter((t) => !(lv.tops ?? []).includes(t));
    if (!Object.keys(anteile).length) return meldung('Bitte Anteile angeben, z.B. „Top 1 = 62,5; Top 2 = 48“.', true);
    if (unbekannt.length) return meldung(`Unbekannte Tops: ${unbekannt.join(', ')}`, true);
    let n = 0;
    const bereich = lgListe(schluesselLgs);
    mutate((d) => {
      for (const k of allePositionen(d)) {
        if (k.pos.einheit === undefined || !k.pos.menge || (bereich.length && !bereich.includes(k.lg.nr)) || (k.pos.topMengen && Object.keys(k.pos.topMengen).length)) continue;
        mengeNachSchluessel(k.pos, anteile);
        n++;
      }
    });
    meldung(`Mengen von ${n} Positionen nach Schlüssel aufgeteilt (Positionen mit vorhandener Aufteilung bleiben unverändert).`);
  };

  const uebersetzungLesen = async (datei: File | undefined) => {
    if (!datei) return;
    try {
      const r = await fetch('/api/werkzeuge/uebersetzung-lesen', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: datei });
      const j = await r.json();
      if (!r.ok) throw new Error(j.fehler ?? `Fehler ${r.status}`);
      let n = 0;
      mutate((d) => { n = uebersetzungenUebernehmen(d, j.zeilen); });
      meldung(`${n} Übersetzungen übernommen.`);
    } catch (e) { meldung((e as Error).message, true); }
  };

  return (
    <main className="pad werkzeuge">
      <p className="muted small">Änderungen hier lassen sich wie jede Bearbeitung mit Strg+Z rückgängig machen. Ausgaben (PDF, Excel) zeigen den gespeicherten Stand.</p>

      <section>
        <h3>Preise umrechnen</h3>
        <div className="row center">
          <select value={art} onChange={(e) => { setArt(e.target.value as UmrechnenOptionen['art']); setProtokoll(null); }} aria-label="Art der Umrechnung">
            <option value="prozent">um Prozent ändern</option>
            <option value="zielsumme">auf Zielsumme (Pauschale) umlegen</option>
            <option value="faktor">mit Faktor / Wechselkurs</option>
          </select>
          <label className="inline">{art === 'prozent' ? 'Prozent' : art === 'zielsumme' ? 'Zielsumme netto' : 'Faktor'}<input className="num w8" value={wert} onChange={(e) => setWert(e.target.value)} placeholder={art === 'prozent' ? 'z.B. -3' : ''} /></label>
          <label className="inline">Nachkommastellen<select value={stellen} onChange={(e) => setStellen(Number(e.target.value))}>{[0, 1, 2, 3].map((x) => <option key={x}>{x}</option>)}</select></label>
          <label className="inline">nur LG<input className="w8" value={lgs} onChange={(e) => setLgs(e.target.value)} placeholder="alle" title="z.B. 01, 03" /></label>
          {art === 'faktor' && <label className="inline">neue Währung<input className="w6" value={waehrung} onChange={(e) => setWaehrung(e.target.value)} placeholder={lv.kenndaten.waehrung ?? 'EUR'} /></label>}
          <button className="btn small" disabled={!zahl(wert)} onClick={vorschau}>Vorschau</button>
          {schreibrecht && <button className="btn small primary" disabled={!zahl(wert)} onClick={anwenden}>Umrechnen</button>}
        </div>
        {protokoll && (
          <div className="protokoll">
            <p className="small">Faktor {formatDecimal(protokoll.faktor, 6)} · Summe {d2(protokoll.summeAlt)} → {d2(protokoll.summeNeu)}{protokoll.rundungsdifferenz !== undefined && ` · Rundungsdifferenz zur Zielsumme ${d2(protokoll.rundungsdifferenz)}`}
              {' '}<button className="btn tiny" onClick={() => csvSpeichern('Umrechnungsprotokoll.csv', [['Pos.-Nr.', 'Kurztext', 'Menge', 'EP alt', 'EP neu', 'Betrag alt', 'Betrag neu'], ...protokoll.zeilen.map((z) => [z.key, z.stichwort, d3(z.menge), d2(z.alt), d2(z.neu), d2(z.altGb), d2(z.neuGb)])])}>Protokoll als CSV</button></p>
            <div className="table-wrap kurz">
              <table className="grid">
                <thead><tr><th>Pos.-Nr.</th><th>Kurztext</th><th className="num">EP alt</th><th className="num">EP neu</th><th className="num">Betrag alt</th><th className="num">Betrag neu</th></tr></thead>
                <tbody>{protokoll.zeilen.map((z) => <tr key={z.key}><td className="mono">{z.key}</td><td>{z.stichwort}</td><td className="num">{d2(z.alt)}</td><td className="num">{d2(z.neu)}</td><td className="num">{d2(z.altGb)}</td><td className="num">{d2(z.neuGb)}</td></tr>)}</tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      <Ausschreibungslisten lv={lv} ro={!schreibrecht} mutate={mutate} meldung={meldung} />

      <section>
        <h3>Gliederung und Sammel-LV</h3>
        <div className="row center">
          {schreibrecht && <button className="btn small" onClick={() => { let n = 0; mutate((d) => { n = lvSortieren(d); }); meldung(n ? 'Gliederung nach Nummern sortiert.' : 'Die Gliederung war bereits sortiert.'); }}>Nach Nummern sortieren</button>}
        </div>
        {schreibrecht && (
          <div className="row center">
            <label className="inline">LV einfügen
              <select value={quelle} onChange={(e) => setQuelle(e.target.value)}>
                <option value="">– LV wählen –</option>
                {andere.map((x) => <option key={x.id} value={x.id}>{lvName(x)}</option>)}
              </select>
            </label>
            <select value={modus} onChange={(e) => setModus(e.target.value as typeof modus)} aria-label="Modus">
              <option value="zusammenfuehren">gleiche Gruppen zusammenführen</option>
              <option value="anhaengen">als neue Leistungsgruppen anhängen</option>
            </select>
            <button className="btn small" disabled={!quelle} onClick={() => void einfuegen()}>Einfügen</button>
          </div>
        )}
        <p className="muted small">Für ein Sammel-LV legen Sie ein neues LV an und fügen die Gewerke-LVs nacheinander ein. Schon vorhandene Positionen werden nicht überschrieben.</p>
      </section>

      <section>
        <h3>Datenaustausch</h3>
        <div className="row center">
          <label className="inline">Teil-LV zum Auspreisen, LG<input className="w8" value={teilLgs} onChange={(e) => setTeilLgs(e.target.value)} placeholder="alle" title="z.B. 03, 05" /></label>
          <label className="inline"><input type="checkbox" checked={teilPreise} onChange={(e) => setTeilPreise(e.target.checked)} /> mit Preisen</label>
          <a className="btn small" href={api.exportUrl(lv.id, 'teil-onlv', `?${new URLSearchParams({ ...(lgListe(teilLgs).length ? { lgs: lgListe(teilLgs).join(',') } : {}), ...(teilPreise ? { preise: '1' } : {}), version: a2063Ausgabe() })}`)}>ONLV erstellen</a>
        </div>
        {schreibrecht && (
          <div className="row center">
            <label className="btn small">Preise aus Datei übernehmen<input type="file" hidden accept=".onlv,.xml,.x83,.x84,.x86,.d84,.p84,.xlsx,.csv" onChange={(e) => { void preiseEinlesen(e.target.files?.[0]); e.target.value = ''; }} /></label>
            <label className="inline"><input type="checkbox" checked={nurLeere} onChange={(e) => setNurLeere(e.target.checked)} /> nur Positionen ohne Preis</label>
            <label className="inline">Aufschlag %<input className="num w6" value={aufschlag} onChange={(e) => setAufschlag(e.target.value)} placeholder="0" /></label>
          </div>
        )}
        <div className="row center">
          <label className="btn small">Datei prüfen …<input type="file" hidden accept=".onlv,.onlb,.xml,.x81,.x83,.x84,.x86,.d81,.d83,.d84,.p83,.p84,.xlsx,.csv,.zip" onChange={(e) => { void pruefenDatei(e.target.files?.[0]); e.target.value = ''; }} /></label>
          <button className="btn small" onClick={() => { setBericht(datentraegerPruefen(lv)); setBerichtEigen(true); }}>Dieses LV prüfen</button>
        </div>
        <p className="muted small">Ausgepreiste Teil-LVs (ONLV, GAEB, Excel) werden nach Positionsnummer zugeordnet; abweichende Einheiten werden nicht übernommen. Excel- und CSV-Listen lassen sich auch in der Übersicht als neues LV einlesen.</p>
        {bericht && (
          <div className="bericht">
            <p className="small"><strong>{bericht.dateiname ?? 'aktuelles LV'}</strong> · {bericht.format ?? ''} · {bericht.art}{bericht.programm ? ` · erstellt mit ${bericht.programm}` : ''} · {bericht.summen.positionen} Positionen · Summe {d2(bericht.summen.gesamtsumme)} {bericht.kenndaten.waehrung ?? ''}
              {' '}<button className="btn tiny" onClick={() => setBericht(null)}>schließen</button></p>
            {bericht.meldungen.length ? (
              <div className="table-wrap kurz">
                <table className="grid">
                  <thead><tr><th>Stufe</th><th>Ort</th><th>Meldung</th></tr></thead>
                  <tbody>{bericht.meldungen.map((m, i) => <tr key={i} className={m.stufe === 'fehler' ? 'warnung' : ''}><td>{m.stufe}</td><td className="mono">{m.ort && springen && berichtEigen ? <button className="link mono" onClick={() => springen(m.ort!)}>{m.ort}</button> : m.ort}</td><td>{m.text}</td></tr>)}</tbody>
                </table>
              </div>
            ) : <p className="small">Keine Auffälligkeiten.</p>}
          </div>
        )}
      </section>

      <section>
        <h3>Prüfsummen und Mengendifferenzen</h3>
        <table className="grid kompakt">
          <tbody>
            <tr><td>Leistungsgruppen / Unterleistungsgruppen / Positionen</td><td className="num">{summen.leistungsgruppen} / {summen.unterleistungsgruppen} / {summen.positionen}</td></tr>
            <tr><td>Summe der Mengen</td><td className="num">{d3(summen.summeMengen)}</td></tr>
            <tr><td>Summe der Einheitspreise</td><td className="num">{d2(summen.summeEinheitspreise)}</td></tr>
            <tr><td>Gesamtsumme netto</td><td className="num">{d2(summen.gesamtsumme)}</td></tr>
            <tr><td title="Über Nummern, Texte, Einheiten und Mengen">Prüfzahl Texte und Mengen</td><td className="num mono">{summen.textPruefzahl}</td></tr>
            <tr><td title="Über Nummern und Einheitspreise">Prüfzahl Preise</td><td className="num mono">{summen.preisPruefzahl}</td></tr>
          </tbody>
        </table>
        <div className="row center">
          <label className="inline">Vergleichen mit (älterer Stand)
            <select value={vergleichMit} onChange={(e) => setVergleichMit(e.target.value)}>
              <option value="">– LV wählen –</option>
              {andere.map((x) => <option key={x.id} value={x.id}>{lvName(x)}</option>)}
            </select>
          </label>
          {vergleichMit && <>
            <a className="btn small" href={api.exportUrl(lv.id, 'vergleich-pdf', `?mit=${vergleichMit}`)} target="_blank" rel="noreferrer">Mengendifferenzen PDF</a>
            <a className="btn small" href={api.exportUrl(lv.id, 'vergleich-xlsx', `?mit=${vergleichMit}`)}>Excel</a>
          </>}
        </div>
        {vergleich && (
          <p className="small">
            {vergleich.zeilen.filter((z) => z.art === 'neu').length} neu, {vergleich.zeilen.filter((z) => z.art === 'entfallen').length} entfallen,{' '}
            {vergleich.zeilen.filter((z) => z.art === 'geaendert').length} geändert · Summe {d2(vergleich.summeAlt)} → {d2(vergleich.summeNeu)}
          </p>
        )}
      </section>

      <section>
        <h3>Bieterlücken</h3>
        <p className="small">{luecken.length ? `${luecken.reduce((s, l) => s + l.pflicht, 0)} Pflicht- und ${luecken.reduce((s, l) => s + l.optional, 0)} optionale Lücken in ${luecken.length} Positionen sind leer.` : 'Keine leeren Bieterlücken.'}</p>
        {schreibrecht && luecken.length > 0 && (
          <div className="row center">
            <label className="inline">Text<input value={lueckenText} onChange={(e) => setLueckenText(e.target.value)} /></label>
            <label className="inline"><input type="checkbox" checked={nurPflicht} onChange={(e) => setNurPflicht(e.target.checked)} /> nur Pflichtlücken</label>
            <button className="btn small" disabled={!lueckenText.trim()} onClick={() => { let n = 0; mutate((d) => { n = bieterlueckenFuellen(d, lueckenText.trim(), { nurPflicht }); }); meldung(`${n} Lücken gefüllt.`); }}>Leere Lücken füllen</button>
          </div>
        )}
      </section>

      <section>
        <h3>Prognosemengen</h3>
        <p className="muted small">Die Prognosemenge ist die erwartete tatsächliche Menge (Preisspiegel und Planung mit Prognosemengen).</p>
        <fieldset className="plain" disabled={ro}>
          <div className="row center wrap">
            <label className="inline">LV-Menge ×<input className="num w6" value={pFaktor} onChange={(e) => setPFaktor(e.target.value)} /></label>
            <button className="btn small" onClick={() => { const f = normalizeDecimal(pFaktor); if (!f) return; let n = 0; mutate((d) => { n = prognoseBerechnen(d, { faktor: f, nurLeere: pNurLeere }); }); meldung(`${n} Prognosemengen berechnet.`); }}>Berechnen</button>
            <label className="inline"><input type="checkbox" checked={pNurLeere} onChange={(e) => setPNurLeere(e.target.checked)} /> nur leere Prognosemengen</label>
          </div>
          <div className="row center wrap">
            <label className="inline">Aus LV<select value={pQuelle} onChange={(e) => setPQuelle(e.target.value)}><option value="">wählen …</option>{andere.map((x) => <option key={x.id} value={x.id}>{lvName(x)}</option>)}</select></label>
            <select value={pAus} onChange={(e) => setPAus(e.target.value as PrognoseQuelle)}>
              <option value="abgerechnet">abgerechnete Mengen (letzte Rechnung)</option><option value="prognose">Prognosemengen</option><option value="menge">LV-Mengen</option>
            </select>
            <button className="btn small" disabled={!pQuelle} onClick={() => void prognoseUebernehmen()}>Übernehmen</button>
          </div>
          <div className="row center">
            <button className="btn small" onClick={() => {
              if (!confirm('Prognosemengen als LV-Mengen übernehmen? Positionen mit Mengenermittlung bleiben unverändert. (Rückgängig mit ↶)')) return;
              let r = { geaendert: 0, mitMengenermittlung: [] as string[] };
              mutate((d) => { r = prognoseAlsLvMenge(d); });
              meldung(`${r.geaendert} LV-Mengen geändert${r.mitMengenermittlung.length ? `; ${r.mitMengenermittlung.length} Positionen mit Mengenermittlung ausgelassen` : ''}.`);
            }}>Prognosemengen als LV-Mengen übernehmen</button>
          </div>
        </fieldset>
      </section>

      <section>
        <h3>Zweitsprache</h3>
        <div className="row center">
          <label className="inline">Sprache<input className="w6" disabled={ro} key={lv.zweitsprache ?? ''} defaultValue={lv.zweitsprache ?? ''} placeholder="z.B. en" onBlur={(e) => mutate((d) => { d.zweitsprache = e.target.value.trim() || undefined; })} /></label>
          {lv.zweitsprache && <>
            <a className="btn small" href={api.exportUrl(lv.id, 'uebersetzung-xlsx')}>Übersetzungstabelle (Excel)</a>
            {schreibrecht && <label className="btn small">Übersetzung einlesen<input type="file" accept=".xlsx" hidden onChange={(e) => { void uebersetzungLesen(e.target.files?.[0]); e.target.value = ''; }} /></label>}
            <a className="btn small" href={api.exportUrl(lv.id, 'pdf', '?sprache=2')} target="_blank" rel="noreferrer">LV-PDF in der Zweitsprache</a>
          </>}
        </div>
        <p className="muted small">Texte der Zweitsprache stehen in den Positionsdetails oder kommen über die Übersetzungstabelle (Spalten D und E ausfüllen). Im Druck ersetzen sie die deutschen Texte, wo vorhanden.</p>
      </section>

      <section>
        <h3>Stoffgruppen und Tops</h3>
        <div className="row center">
          <label className="inline">Tops<input className="breit" disabled={ro} key={(lv.tops ?? []).join(';')} defaultValue={(lv.tops ?? []).join('; ')} placeholder="z.B. Top 1; Top 2; Allgemein" onBlur={(e) => mutate((d) => { const t = e.target.value.split(';').map((x) => x.trim()).filter(Boolean); d.tops = t.length ? [...new Set(t)] : undefined; })} /></label>
          <a className="btn small" href={api.exportUrl(lv.id, 'tops-xlsx')}>Excel (Tops und Stoffgruppen)</a>
        </div>
        {schreibrecht && !!lv.tops?.length && (
          <div className="row center">
            <label className="inline">Aufteilungsschlüssel<input className="breit" value={schluessel} onChange={(e) => setSchluessel(e.target.value)} placeholder={`${lv.tops[0]} = 62,5; ${lv.tops[1] ?? lv.tops[0]} = 48`} /></label>
            <label className="inline">nur LG<input className="w8" value={schluesselLgs} onChange={(e) => setSchluesselLgs(e.target.value)} placeholder="alle" /></label>
            <button className="btn small" onClick={schluesselAnwenden}>Mengen aufteilen</button>
          </div>
        )}
        <div className="zwei-spalten">
          <table className="grid kompakt">
            <thead><tr><th>Stoffgruppe</th><th className="num">Positionen</th><th className="num">Summe</th><th className="num">%</th></tr></thead>
            <tbody>{stoff.map((s) => <tr key={s.stoffgruppe}><td>{s.stoffgruppe}</td><td className="num">{s.positionen}</td><td className="num">{d2(s.summe)}</td><td className="num">{d2(s.anteil)}</td></tr>)}</tbody>
          </table>
          {!!tops.tops.length && (
            <table className="grid kompakt">
              <thead><tr><th>Top</th><th className="num">Kosten netto</th></tr></thead>
              <tbody>
                {tops.tops.map((t) => <tr key={t}><td>{t}</td><td className="num">{d2(tops.summen[t])}</td></tr>)}
                <tr><td className="muted">nicht zugeordnet</td><td className="num muted">{d2(tops.nichtZugeordnet)}</td></tr>
              </tbody>
            </table>
          )}
        </div>
        <p className="muted small">Stoffgruppe und Topmengen tragen Sie in den Positionsdetails ein („Stoffgruppe, Tops“).</p>
      </section>

      <BauelementeWerkzeug lv={lv} ro={ro} mutate={mutate} meldung={meldung} />

      {hatNachtraege && (
        <section>
          <h3>Nachtragshistorie</h3>
          <a className="btn small" href={api.exportUrl(lv.id, 'nachtraege-pdf')} target="_blank" rel="noreferrer">Nachtragshistorie (PDF)</a>
        </section>
      )}
    </main>
  );
}

/** Bauelemente (Baudatenbank): Positionen als Element speichern bzw. ein Element mit Menge einfügen */
function BauelementeWerkzeug({ lv, ro, mutate, meldung }: { lv: Leistungsverzeichnis; ro: boolean; mutate: Props['mutate']; meldung: Props['meldung'] }) {
  const [elemente, setElemente] = useState<Bauelement[]>([]);
  const [auswahl, setAuswahl] = useState('');
  const [name, setName] = useState('');
  const [einheit, setEinheit] = useState('m2');
  const [bezugsmenge, setBezugsmenge] = useState('1');
  const [elementId, setElementId] = useState('');
  const [ulgId, setUlgId] = useState('');
  const [menge, setMenge] = useState('');
  const laden = () => stammdaten.liste('bauelement').then(setElemente).catch(() => setElemente([]));
  useEffect(() => { void laden(); }, []);
  const praefixe = lgListe(auswahl.replace(/\./g, ''));
  const gewaehlt = praefixe.length ? [...allePositionen(lv)].filter((k) => k.pos.einheit !== undefined && praefixe.some((p) => positionsSchluessel(k.nr, k.pos.mfv).startsWith(p))) : [];
  const ulgs = lv.leistungsgruppen.flatMap((lg) => lg.ulgs.map((u) => ({ id: u.id, titel: `${lg.nr}${u.nr} ${u.ueberschrift ?? ''}` })));
  const speichern = async () => {
    try {
      const e = bauelementAusLv(lv, gewaehlt.map((k) => k.pos.id), { name: name.trim(), einheit: einheit.trim() || 'Stk', menge: zahl(bezugsmenge) ?? '1' });
      await stammdaten.speichern('bauelement', e);
      meldung(`Bauelement „${e.name}“ mit ${e.teile.length} Positionen gespeichert.`);
      setName(''); setAuswahl('');
      await laden();
    } catch (e) { meldung((e as Error).message, true); }
  };
  const einfuegen = () => {
    const e = elemente.find((x) => x.id === elementId);
    const m = zahl(menge);
    if (!e || !m || !ulgId) return;
    let n = 0;
    try {
      mutate((d) => { const u = d.leistungsgruppen.flatMap((lg) => lg.ulgs).find((x) => x.id === ulgId); if (u) n = bauelementEinfuegen(d, u, e, m).length; });
      meldung(`${n} Positionen aus „${e.name}“ eingefügt.`);
    } catch (err) { meldung((err as Error).message, true); }
  };
  return (
    <section>
      <h3>Bauelemente</h3>
      <p className="muted small">Ein Bauelement fasst Positionen mit Mengenfaktor zusammen (z.B. alle Positionen eines Wandaufbaus je m²). Die Faktoren ergeben sich aus den Positionsmengen geteilt durch die Bezugsmenge.</p>
      {!ro && (
        <div className="row center wrap">
          <label className="inline" title="Positionsnummern oder deren Anfang, z.B. „0122 0133“ für alle Positionen dieser Unterleistungsgruppen">Positionen<input className="w16" value={auswahl} onChange={(e) => setAuswahl(e.target.value)} placeholder="z.B. 012202A 0133" /></label>
          <span className="muted small">{gewaehlt.length} gewählt</span>
          <label className="inline">Name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="inline">EH<input className="w4" value={einheit} onChange={(e) => setEinheit(e.target.value)} /></label>
          <label className="inline" title="Menge des Elements, zu der die Positionsmengen gehören">Bezugsmenge<input className="w4" value={bezugsmenge} onChange={(e) => setBezugsmenge(e.target.value)} /></label>
          <button className="btn small" disabled={!gewaehlt.length || !name.trim()} onClick={() => void speichern()}>Als Bauelement speichern</button>
        </div>
      )}
      {!ro && elemente.length > 0 && (
        <div className="row center wrap">
          <label className="inline">Element<select value={elementId} onChange={(e) => setElementId(e.target.value)}><option value="">wählen …</option>{elemente.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.teile.length} Pos., je {e.einheit})</option>)}</select></label>
          <label className="inline">Menge<input className="w8" value={menge} onChange={(e) => setMenge(e.target.value)} /></label>
          <label className="inline">in ULG<select value={ulgId} onChange={(e) => setUlgId(e.target.value)}><option value="">wählen …</option>{ulgs.map((u) => <option key={u.id} value={u.id}>{u.titel}</option>)}</select></label>
          <button className="btn small" disabled={!elementId || !ulgId || !zahl(menge)} onClick={einfuegen}>Einfügen</button>
        </div>
      )}
    </section>
  );
}
