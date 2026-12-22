import { useMemo, useState } from 'react';
import {
  abrechnungsstand,
  ausmassSumme,
  rechnungsUmgebung,
  formatDecimal,
  leereAbrechnung,
  mengenAusBlaettern,
  haftbriefWarnungen,
  HAFTBRIEF_ARTEN,
  rechnungsFristen,
  summenblatt,
  nachtragAnlegen,
  nachtragssumme,
  onreUebernehmen,
  type OnreDatei,
  newId,
  normalizeDecimal,
  rechnungAnlegen,
  type Abrechnung as AbrechnungDaten,
  type AusmassZeile,
  type Leistungsverzeichnis,
  type Rechnung,
} from '@ausschreibung/core';
import { versionsParameter } from './a2063Ausgabe';
import { api } from './api';
import { AusmassEditor } from './Ausmass';
import { Aufmassblaetter, Mengenvergleich } from './Aufmassblaetter';
import { AufmassVerzeichnis } from './AufmassVerzeichnis';
import { Kostensplit } from './Kostensplit';
import { Tarifrechnungen } from './Tarif';
import { RechnungsEinstellungen } from './RechnungsEinstellungen';

interface Props {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  meldung: (text: string, fehler?: boolean) => void;
  /** Unteransicht von außen steuern (Aufgabenleiste) */
  ansicht?: AbrechnungAnsicht;
  onAnsicht?: (a: AbrechnungAnsicht) => void;
}
export type AbrechnungAnsicht = 'rechnungen' | 'verzeichnis' | 'blaetter' | 'vergleich' | 'tarif' | 'kostensplit' | 'einstellungen';

const STATUS: Record<Rechnung['status'], string> = { entwurf: 'Entwurf', eingereicht: 'Eingereicht', geprueft: 'Geprüft' };
const dez = (v: string | undefined, d = 2) => (v === undefined || v === '' ? '' : formatDecimal(v, d));
const zahlFeld = (v: string) => normalizeDecimal(v.replace(/\./g, '').replace(',', '.')) ;

export function Abrechnung({ lv, schreibrecht, mutate, meldung, ansicht: ansichtAussen, onAnsicht }: Props) {
  const a = lv.abrechnung ?? leereAbrechnung();
  const stand = useMemo(() => abrechnungsstand(lv), [lv]);
  const sortiert = [...a.rechnungen].sort((x, y) => x.nr - y.nr);
  const [rechnungId, setRechnungId] = useState<string | null>(sortiert.at(-1)?.id ?? null);
  const [ausmassPos, setAusmassPos] = useState<string | null>(null);
  const [nurBelegt, setNurBelegt] = useState(false);
  const [ansichtInnen, setAnsichtInnen] = useState<AbrechnungAnsicht>(lv.kontrahenten?.rechnungen.length && !lv.abrechnung?.rechnungen.length ? 'tarif' : 'rechnungen');
  const ansicht = ansichtAussen ?? ansichtInnen;
  const setAnsicht = (a: AbrechnungAnsicht) => { setAnsichtInnen(a); onAnsicht?.(a); };
  const [blattPosition, setBlattPosition] = useState<string | undefined>();
  const [blattStart, setBlattStart] = useState<{ id: string; korrektur: boolean } | undefined>();
  const hatBlaetter = !!a.aufmassblaetter?.length;
  const warnungen = useMemo(() => haftbriefWarnungen(lv), [lv]);
  const datum = (d?: string) => (d ? d.split('-').reverse().join('.') : '');
  const r = sortiert.find((x) => x.id === rechnungId) ?? sortiert.at(-1);
  const umgebung = useMemo(() => (r ? rechnungsUmgebung(r, lv) : undefined), [r, lv]);
  const idx = r ? sortiert.indexOf(r) : -1;
  const erg = r ? stand.rechnungen.find((x) => x.rechnungId === r.id) : undefined;

  const aendern = (fn: (x: AbrechnungDaten) => void) => mutate((d) => { d.abrechnung ??= leereAbrechnung(); fn(d.abrechnung); });
  const rAendern = (fn: (x: Rechnung) => void) => r && aendern((x) => { const t = x.rechnungen.find((y) => y.id === r.id); if (t) fn(t); });
  const mengeSetzen = (key: string, feld: 'eingereicht' | 'geprueft', wert: string) =>
    rAendern((t) => {
      const m = (t.mengen[key] ??= {});
      const v = zahlFeld(wert);
      if (v === undefined) delete m[feld]; else m[feld] = v;
      if (!m.eingereicht && !m.geprueft && !m.ausmass?.length) delete t.mengen[key];
    });

  const neueRechnung = (art: Rechnung['art']) => {
    let id = '';
    if (mutate((d) => { id = rechnungAnlegen(d, art).id; })) setRechnungId(id);
  };

  /** Abrechnungsdatei (ONRE) des Auftragnehmers einlesen: Mengen, Leistungszeiträume und Aufmaßblätter */
  const onreEinlesen = async (datei: File | undefined) => {
    if (!datei) return;
    try {
      const res = await fetch(`/api/werkzeuge/onre-lesen?dateiname=${encodeURIComponent(datei.name)}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: datei });
      const j = await res.json();
      if (!res.ok) throw new Error(j.fehler ?? `Fehler ${res.status}`);
      const d = j as OnreDatei;
      const vorhanden = lv.abrechnung?.rechnungen.find((x) => x.nr === d.nr);
      if (vorhanden && !confirm(`Rechnung ${d.nr} gibt es bereits. Eingereichte Mengen und Aufmaßblätter aus der Datei übernehmen? Geprüfte Mengen bleiben erhalten.`)) return;
      let u: ReturnType<typeof onreUebernehmen> | undefined;
      if (!mutate((x) => { u = onreUebernehmen(x, d); }) || !u) return;
      setRechnungId(u.rechnung.id);
      const teile = [`${d.art === 'schluss' ? 'Schlussrechnung' : `${d.nr}. Teilrechnung`}: ${u.uebernommen} Positionen und ${u.blaetter} Aufmaßblätter übernommen.`];
      if (u.unbekannt.length) teile.push(`Nicht im LV: ${u.unbekannt.slice(0, 8).join(', ')}${u.unbekannt.length > 8 ? ' …' : ''}.`);
      if (u.preisabweichungen.length) teile.push(`${u.preisabweichungen.length} Einheitspreise weichen vom LV ab (z.B. ${u.preisabweichungen[0]!.key}: LV ${dez(u.preisabweichungen[0]!.lv)}, Datei ${dez(u.preisabweichungen[0]!.datei)}).`);
      meldung(teile.join(' '), !!(u.unbekannt.length || u.preisabweichungen.length));
    } catch (e) { meldung((e as Error).message, true); }
  };

  // Prüfpfad: aus welchen Blättern stammen die Mengen dieser Rechnung?
  const herkunft = useMemo(() => {
    if (!r || !hatBlaetter) return new Map<string, string[]>();
    return new Map(summenblatt(lv, { bisRechnung: r.nr }).zeilen.map((z) => [z.key, z.blaetter.map((b) => b.nr)]));
  }, [lv, r, hatBlaetter]);
  const ausBlaettern = () => {
    if (!r) return;
    const belegt = Object.values(r.mengen).some((m) => m.eingereicht !== undefined || m.geprueft !== undefined || m.ausmass?.length);
    if (belegt && !r.ausBlaettern && !confirm('Die Mengen der Positionen mit Aufmaßblättern werden überschrieben (eingereicht und geprüft). Fortfahren?')) return;
    let n = 0;
    if (mutate((d) => { const t = d.abrechnung?.rechnungen.find((y) => y.id === r.id); if (t) n = mengenAusBlaettern(d, t); })) meldung(`Mengen von ${n} Positionen aus den Aufmaßblättern übernommen.`);
  };

  const positionen = stand.positionen.filter((p) => !nurBelegt || p.mengen[idx] !== undefined || (r?.mengen[p.key] !== undefined));
  const ausmassFuer = ausmassPos && r ? stand.positionen.find((p) => p.key === ausmassPos) : undefined;

  // Aufmaßblattverzeichnis und AMBL bearbeiten sind eigene Fenster wie im Original (ohne Kopf und Register)
  if (ansicht === 'verzeichnis' || ansicht === 'blaetter') return (
    <main className="abrechnung abrechnung-fenster">
      {ansicht === 'verzeichnis' && <AufmassVerzeichnis lv={lv} schreibrecht={schreibrecht} mutate={mutate} meldung={meldung} onOeffnen={(id, korrektur) => { setBlattStart({ id, korrektur }); setBlattPosition(undefined); setAnsicht('blaetter'); }} />}
      {ansicht === 'blaetter' && <Aufmassblaetter key={blattStart ? `${blattStart.id}:${blattStart.korrektur}` : 'alle'} lv={lv} schreibrecht={schreibrecht} mutate={mutate} meldung={meldung} position={blattPosition} onPositionZuruecksetzen={() => setBlattPosition(undefined)} startBlattId={blattStart?.id} korrektur={blattStart?.korrektur} onVerzeichnis={() => setAnsicht('verzeichnis')} />}
    </main>
  );

  return (
    <main className="pad abrechnung">
      <section className="kacheln">
        <div className="kachel"><span className="muted">Auftragssumme netto</span><strong>{dez(stand.auftragssumme)} €</strong>
          {stand.nachtraegeBeauftragt !== '0.00' && <span className="small muted">davon Nachträge {dez(stand.nachtraegeBeauftragt)} €</span>}</div>
        <div className="kachel"><span className="muted">Abgerechnet (kumuliert)</span><strong>{dez(stand.rechnungen.at(-1)?.gesamtleistung ?? '0')} €</strong><span className="small muted">{formatDecimal(stand.abgerechnetProzent, 1)} % des Auftrags</span></div>
        <div className="kachel einstellungen">
          <label>Deckungsrücklass %<input disabled={!schreibrecht} defaultValue={a.deckungsruecklassProzent?.replace('.', ',') ?? ''} placeholder="0" onBlur={(e) => aendern((x) => { x.deckungsruecklassProzent = zahlFeld(e.target.value); })} /></label>
          <label>Haftrücklass %<input disabled={!schreibrecht} defaultValue={a.haftruecklassProzent?.replace('.', ',') ?? ''} placeholder="3" onBlur={(e) => aendern((x) => { x.haftruecklassProzent = zahlFeld(e.target.value); })} /></label>
          <label>USt %<input disabled={!schreibrecht} defaultValue={a.ustProzent?.replace('.', ',') ?? ''} placeholder="20" onBlur={(e) => aendern((x) => { x.ustProzent = zahlFeld(e.target.value); })} /></label>
          <label>Nachlass %<input disabled={!schreibrecht} defaultValue={lv.nachlassProzent?.replace('.', ',') ?? ''} placeholder="0" onBlur={(e) => mutate((d) => { d.nachlassProzent = zahlFeld(e.target.value); })} /></label>
        </div>
      </section>

      <nav className="tabs unteransicht">
        <button className={ansicht === 'rechnungen' ? 'active' : ''} onClick={() => setAnsicht('rechnungen')}>Rechnungen, Regie, Nachträge</button>
        <button onClick={() => setAnsicht('verzeichnis')}>Aufmaßblattverzeichnis{hatBlaetter ? ` (${a.aufmassblaetter!.length})` : ''}</button>
        <button onClick={() => setAnsicht('blaetter')}>Aufmaßblatt bearbeiten</button>
        <button className={ansicht === 'vergleich' ? 'active' : ''} onClick={() => setAnsicht('vergleich')}>Mengenvergleich</button>
        <button className={ansicht === 'tarif' ? 'active' : ''} onClick={() => setAnsicht('tarif')} title="Kontrahenten- und Jahresbauverträge: Einzelaufträge nach Tarifpreisen abrechnen">Tarifrechnungen{lv.kontrahenten?.rechnungen.length ? ` (${lv.kontrahenten.rechnungen.length})` : ''}</button>
        <button className={ansicht === 'kostensplit' ? 'active' : ''} onClick={() => setAnsicht('kostensplit')}>Kostensplit</button>
        <button className={ansicht === 'einstellungen' ? 'active' : ''} onClick={() => setAnsicht('einstellungen')}>Rechnungsangaben, Preisgleitung, Haftbriefe</button>
      </nav>
      {warnungen.length > 0 && (
        <p className="hinweis-box">
          {warnungen.map((w) => `${HAFTBRIEF_ARTEN[w.haftbrief.art]} ${w.haftbrief.bank}${w.haftbrief.nummer ? ` Nr. ${w.haftbrief.nummer}` : ''}: ${w.status === 'abgelaufen' ? `seit ${datum(w.haftbrief.gueltigBis)} abgelaufen` : `läuft am ${datum(w.haftbrief.gueltigBis)} ab`}`).join(' · ')}
        </p>
      )}
      {ansicht === 'kostensplit' && <Kostensplit lv={lv} schreibrecht={schreibrecht} mutate={mutate} />}
      {ansicht === 'einstellungen' && <RechnungsEinstellungen lv={lv} schreibrecht={schreibrecht} mutate={mutate} meldung={meldung} />}

      {ansicht === 'vergleich' && <section><Mengenvergleich lv={lv} /></section>}
      {ansicht === 'tarif' && <Tarifrechnungen lv={lv} schreibrecht={schreibrecht} mutate={mutate} meldung={meldung} />}

      {ansicht === 'rechnungen' && <>
      <section>
        <h3>Rechnungen</h3>
        <div className="row center">
          <nav className="tabs">
            {sortiert.map((x) => (
              <button key={x.id} className={x.id === r?.id ? 'active' : ''} onClick={() => setRechnungId(x.id)}>
                {x.art === 'schluss' ? 'Schlussrechnung' : `${x.nr}. ${x.rechnungsart === 'teilschluss' ? 'TSR' : x.rechnungsart === 'regie' ? 'RR' : 'TR'}`} <span className="badge">{STATUS[x.status]}</span>
              </button>
            ))}
          </nav>
          {schreibrecht && !sortiert.some((x) => x.art === 'schluss') && <>
            <button className="btn small" onClick={() => neueRechnung('teil')}>+ Teilrechnung</button>
            <button className="btn small" onClick={() => neueRechnung('schluss')}>+ Schlussrechnung</button>
          </>}
          {schreibrecht && <label className="btn small" title="Abrechnungsdatei nach ÖNORM A 2063 (ONRE) mit Mengen und Aufmaßblättern einlesen">ONRE einlesen …<input type="file" accept=".onre,.xml" hidden onChange={(e) => { void onreEinlesen(e.target.files?.[0]); e.target.value = ''; }} /></label>}
          <span className="spacer" />
          {sortiert.length > 0 && <a className="btn small" href={api.exportUrl(lv.id, 'leistungsmeldung-xlsx')} title="Leistung je Leistungsgruppe und Abrechnungsperiode">Leistungsmeldung</a>}
        </div>
        {!r && <p className="muted">Noch keine Rechnungen. Legen Sie eine Teilrechnung an und tragen Sie die kumulierten Mengen ein (die Mengen der vorigen Rechnung werden übernommen).</p>}
        {r && erg && (
          <div className="rechnung">
            <div className="row center">
              <label className="inline">Status
                <select disabled={!schreibrecht} value={r.status} onChange={(e) => rAendern((t) => { t.status = e.target.value as Rechnung['status']; })}>
                  {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              {r.art === 'teil' && (
                <label className="inline" title="Art der Teilrechnung laut ÖNORM A 2063 (bestimmt das Element im ONRE-Datenträger)">Rechnungsart
                  <select disabled={!schreibrecht} value={r.rechnungsart ?? 'abschlag'} onChange={(e) => rAendern((t) => {
                    const v = e.target.value as NonNullable<Rechnung['rechnungsart']>;
                    if (v === 'abschlag') delete t.rechnungsart; else t.rechnungsart = v;
                    if (v !== 'teilschluss') delete t.teilschluss;
                  })}>
                    <option value="abschlag">Abschlagsrechnung</option>
                    <option value="teilschluss">Teilschlussrechnung</option>
                    <option value="regie">Regierechnung</option>
                  </select>
                </label>
              )}
              {r.art === 'teil' && r.rechnungsart === 'teilschluss' && (
                <>
                  <label className="inline" title="Nummer der zugehörigen Abschlagsrechnung">AR-Nr.<input className="num w4" disabled={!schreibrecht} defaultValue={r.teilschluss?.arnr ?? ''} key={`${r.id}arnr`} onBlur={(e) => rAendern((t) => { t.teilschluss = { ...t.teilschluss, arnr: Number(e.target.value) || undefined }; })} /></label>
                  <label className="inline" title="Abgrenzung: abgerechnete Positionen von … bis">Abgrenzung Pos.<input className="mono w8" disabled={!schreibrecht} defaultValue={r.teilschluss?.vonPos ?? ''} key={`${r.id}von`} onBlur={(e) => rAendern((t) => { t.teilschluss = { ...t.teilschluss, vonPos: e.target.value.trim() || undefined }; })} /></label>
                  <label className="inline">bis<input className="mono w8" disabled={!schreibrecht} defaultValue={r.teilschluss?.bisPos ?? ''} key={`${r.id}bis`} onBlur={(e) => rAendern((t) => { t.teilschluss = { ...t.teilschluss, bisPos: e.target.value.trim() || undefined }; })} /></label>
                  <label className="inline" title="Abgrenzung: Leistungszeitraum von … bis">LZ<input type="month" disabled={!schreibrecht} value={r.teilschluss?.lzVon ?? ''} onChange={(e) => rAendern((t) => { t.teilschluss = { ...t.teilschluss, lzVon: e.target.value || undefined }; })} /></label>
                  <label className="inline">bis<input type="month" disabled={!schreibrecht} value={r.teilschluss?.lzBis ?? ''} onChange={(e) => rAendern((t) => { t.teilschluss = { ...t.teilschluss, lzBis: e.target.value || undefined }; })} /></label>
                </>
              )}
              <label className="inline">Datum<input type="date" disabled={!schreibrecht} value={r.datum ?? ''} onChange={(e) => rAendern((t) => { t.datum = e.target.value || undefined; })} /></label>
              <label className="inline">Leistung bis<input type="date" disabled={!schreibrecht} value={r.leistungBis ?? ''} onChange={(e) => rAendern((t) => { t.leistungBis = e.target.value || undefined; })} /></label>
              <label className="inline">Rechnungs-Nr. AN<input className="w8" disabled={!schreibrecht} defaultValue={r.rechnungsNrAn ?? ''} key={`${r.id}nr`} onBlur={(e) => rAendern((t) => { t.rechnungsNrAn = e.target.value.trim() || undefined; })} /></label>
              <label className="inline">Eingang<input type="date" disabled={!schreibrecht} value={r.eingangAm ?? ''} onChange={(e) => rAendern((t) => { t.eingangAm = e.target.value || undefined; })} /></label>
              <label className="inline">Leistung von<input type="date" disabled={!schreibrecht} value={r.leistungVon ?? ''} onChange={(e) => rAendern((t) => { t.leistungVon = e.target.value || undefined; })} /></label>
              {a.preisgleitung?.aktiv && <label className="inline" title="Leistungsmonat für die Preisgleitung (sonst aus „Leistung bis“)">Index-Monat<input type="month" disabled={!schreibrecht} value={r.preisgleitungMonat ?? ''} onChange={(e) => rAendern((t) => { t.preisgleitungMonat = e.target.value || undefined; })} /></label>}
              {!!a.haftbriefe?.length && (
                <label className="inline">Rücklass-Ablöse
                  <select disabled={!schreibrecht} value={r.haftbriefId ?? ''} onChange={(e) => rAendern((t) => { t.haftbriefId = e.target.value || undefined; })}>
                    <option value="">kein Haftbrief</option>
                    {a.haftbriefe.filter((h) => !h.zurueckgegeben || h.id === r.haftbriefId).map((h) => <option key={h.id} value={h.id}>{HAFTBRIEF_ARTEN[h.art]} {h.bank} ({dez(h.betrag)} €)</option>)}
                  </select>
                </label>
              )}
              <label className="inline">Betrag netto lt. AN<input className="num w8" disabled={!schreibrecht} defaultValue={r.betragAn?.replace('.', ',') ?? ''} key={r.id} onBlur={(e) => rAendern((t) => { t.betragAn = zahlFeld(e.target.value); })} /></label>
              <span className="spacer" />
              {schreibrecht && hatBlaetter && <button className="btn small" onClick={ausBlaettern} title="Kumulierte Mengen aller Aufmaßblätter bis zu diesem Abrechnungszeitraum übernehmen">Mengen aus Aufmaßblättern</button>}
              {hatBlaetter && <a className="btn small" href={api.exportUrl(lv.id, 'summenblatt-pdf', `?nr=${r.nr}`)} target="_blank" rel="noreferrer">Summenblatt</a>}
              <a className="btn small" href={api.exportUrl(lv.id, 'rechnung-pdf', `?nr=${r.nr}`)} target="_blank" rel="noreferrer">PDF</a>
              <a className="btn small" href={api.exportUrl(lv.id, 'rechnung-pdf', `?nr=${r.nr}&deckblatt=1`)} target="_blank" rel="noreferrer">Deckblatt</a>
              <a className="btn small" href={api.exportUrl(lv.id, 'onre', `?nr=${r.nr}&${versionsParameter()}`)} title="Abrechnungsdatei nach ÖNORM A 2063 mit Mengen je Leistungszeitraum und Aufmaßblättern">ONRE</a>
              <a className="btn small" href={api.exportUrl(lv.id, 'ebinterface', `?nr=${r.nr}`)} title="E-Rechnung im Format ebInterface 6.1 (Periode dieser Rechnung)">E-Rechnung</a>
              <a className="btn small" href={api.exportUrl(lv.id, 'ausmass-pdf', `?nr=${r.nr}`)} target="_blank" rel="noreferrer" title="Ausmaßblätter des Auftragnehmers zu dieser Rechnung">Ausmaßblätter</a>
              {schreibrecht && r.id === sortiert.at(-1)?.id && (
                <button className="btn small danger" onClick={() => { if (confirm('Diese Rechnung löschen?')) { aendern((x) => { x.rechnungen = x.rechnungen.filter((y) => y.id !== r.id); }); setRechnungId(null); } }}>Löschen</button>
              )}
            </div>
            <div className="rechnung-grid">
              <div>
                <label className="inline small"><input type="checkbox" checked={nurBelegt} onChange={(e) => setNurBelegt(e.target.checked)} /> nur Positionen mit Mengen</label>
                <div className="table-wrap ab-wrap">
                  <table className="grid">
                    <thead>
                      <tr><th>Pos.-Nr.</th><th>Kurztext</th><th>EH</th><th className="num">EP</th><th className="num">Auftrag</th><th className="num">bisher</th><th className="num">eingereicht</th><th className="num">geprüft</th><th className="num">Betrag kum.</th></tr>
                    </thead>
                    <tbody>
                      {positionen.map((p) => {
                        const m = r.mengen[p.key];
                        const ausmass = m?.ausmass?.length ? ausmassSumme(m.ausmass, umgebung) : undefined;
                        const menge = p.mengen[idx];
                        const ueber = menge !== undefined && p.auftragsmenge !== undefined && Number(menge) > Number(p.auftragsmenge);
                        return (
                          <tr key={p.key} className={ueber ? 'ueber' : ''}>
                            <td className="mono">{p.nr}{p.nachtrag && <span className="badge">{p.nachtrag}</span>}{p.positionsart === 'eventualposition' && <span className="badge" title="Eventualposition: nicht in der Auftragssumme, wird bei Ausführung abgerechnet">Ev</span>}{p.positionsart === 'wahlposition' && <span className="badge" title="Wahlposition: nicht beauftragt">Wa</span>}</td>
                            <td>{p.stichwort}</td>
                            <td>{p.einheit}</td>
                            <td className="num">{dez(p.ep)}</td>
                            <td className="num">{dez(p.auftragsmenge, 3)}</td>
                            <td className="num muted">{idx > 0 ? dez(p.mengen[idx - 1], 3) : ''}</td>
                            <td className="num">
                              <span className="mengen-feld">
                                <input key={`${r.id}e${p.key}${m?.eingereicht ?? ''}`} className="num w8" disabled={!schreibrecht || !!ausmass} defaultValue={ausmass ? formatDecimal(ausmass, 3) : m?.eingereicht?.replace('.', ',') ?? ''} onBlur={(e) => mengeSetzen(p.key, 'eingereicht', e.target.value)} />
                                <button className={`btn tiny ${ausmass ? 'primary' : ''}`} title="Ausmaß (Rechenansätze)" onClick={() => setAusmassPos(p.key)}>∑</button>
                                {herkunft.get(p.key) && <button className="btn tiny" title={`Aufmaßblätter: ${herkunft.get(p.key)!.join(', ')}`} onClick={() => { setBlattPosition(p.key); setAnsicht('blaetter'); }}>Bl.</button>}
                              </span>
                            </td>
                            <td className="num">
                              <input key={`${r.id}g${p.key}${m?.geprueft ?? ''}`} className="num w8" disabled={!schreibrecht} defaultValue={m?.geprueft?.replace('.', ',') ?? ''} placeholder={r.status === 'geprueft' ? '=' : ''} onBlur={(e) => mengeSetzen(p.key, 'geprueft', e.target.value)} />
                            </td>
                            <td className="num">{menge !== undefined && p.ep ? dez(String((Number(menge) * Number(p.ep)).toFixed(2))) : ''}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
              <table className="grid aufbau">
                <tbody>
                  <tr><td>Leistung LV-Positionen</td><td className="num">{dez(erg.leistungPositionen)}</td></tr>
                  <tr><td>Regieleistungen</td><td className="num">{dez(erg.leistungRegie)}</td></tr>
                  {erg.zuschlaege.map((z) => (
                    <tr key={z.id}><td>{z.bezeichnung} {dez(z.prozent)} %{z.entfallen && <span className="small zero"> entfällt (Mindergrenze)</span>}{z.begrenzt && <span className="small muted"> begrenzt auf {dez(z.basis)}</span>}</td><td className="num">{dez(z.betrag)}</td></tr>
                  ))}
                  <tr><td>Nachlass {dez(erg.nachlassProzent)} %</td><td className="num">{dez(erg.nachlass)}</td></tr>
                  {a.preisgleitung?.aktiv && (
                    <tr title={erg.preisgleitungPerioden.map((p) => `${p.nr}. Periode ${p.monat ?? ''}: ${p.aenderungen.map((x) => `${x.index} ${dez(x.aenderungProzent)} % → wirksam ${dez(x.wirksamProzent)} %`).join(', ')} ${p.fehler.join(', ')}`).join('\n')}>
                      <td>Preisgleitung kumuliert{erg.preisgleitungPerioden.some((p) => p.fehler.length) && <span className="small zero"> (Indexwerte fehlen)</span>}</td><td className="num">{dez(erg.preisgleitung)}</td>
                    </tr>
                  )}
                  <tr className="sum"><td>Gesamtleistung netto</td><td className="num">{dez(erg.gesamtleistung)}</td></tr>
                  <tr><td>{erg.ruecklassArt} {dez(erg.ruecklassProzent)} %{erg.ruecklassAbgeloest && <span className="small muted"> ({dez(erg.ruecklassAbgeloest)} durch Haftbrief abgelöst)</span>}</td><td className="num">{dez(erg.ruecklass)}</td></tr>
                  <tr><td>abzügl. bisherige Rechnungen</td><td className="num">{dez(erg.bisherige)}</td></tr>
                  <tr className="sum"><td>Rechnungsbetrag netto</td><td className="num">{dez(erg.netto)}</td></tr>
                  <tr><td>USt {dez(erg.ustProzent, 0)} %</td><td className="num">{dez(erg.ust)}</td></tr>
                  <tr className="sum"><td>Rechnungsbetrag brutto</td><td className="num">{dez(erg.brutto)}</td></tr>
                  {(() => { const f = rechnungsFristen(a.rechnungsangaben, r); return f.faelligAm ? <tr><td colSpan={2} className="small">Zahlbar bis {datum(f.faelligAm)}{f.skontoBis ? `, ${dez(a.rechnungsangaben?.skontoProzent)} % Skonto bis ${datum(f.skontoBis)}` : ''}</td></tr> : null; })()}
                  {erg.betragAn !== undefined && <tr><td>Differenz zu AN ({dez(erg.betragAn)})</td><td className={`num ${erg.differenzAn?.startsWith('-') ? 'zero' : ''}`}>{dez(erg.differenzAn)}</td></tr>}
                  {erg.mehrmengen.length > 0 && <tr><td colSpan={2} className="zero small">Mehrmengen: {erg.mehrmengen.map((x) => x.pos).join(', ')}</td></tr>}
                  {erg.korrigiert.length > 0 && <tr><td colSpan={2} className="small">Bei der Prüfung korrigiert: {erg.korrigiert.length} Position(en)</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      <section>
        <h3>Regieleistungen</h3>
        <table className="grid">
          <thead><tr><th>Datum</th><th>Beschreibung</th><th className="num">Menge</th><th>EH</th><th className="num">Regiesatz</th><th className="num">Betrag</th><th>abgerechnet mit</th><th>anerkannt</th><th /></tr></thead>
          <tbody>
            {a.regie.map((e) => {
              const set = (fn: (x: typeof e) => void) => aendern((x) => { const t = x.regie.find((y) => y.id === e.id); if (t) fn(t); });
              return (
                <tr key={e.id}>
                  <td><input type="date" disabled={!schreibrecht} value={e.datum ?? ''} onChange={(ev) => set((t) => { t.datum = ev.target.value || undefined; })} /></td>
                  <td><input className="breit" disabled={!schreibrecht} defaultValue={e.beschreibung} onBlur={(ev) => set((t) => { t.beschreibung = ev.target.value; })} /></td>
                  <td className="num"><input className="num w6" disabled={!schreibrecht} defaultValue={e.menge.replace('.', ',')} onBlur={(ev) => set((t) => { t.menge = zahlFeld(ev.target.value) ?? '0'; })} /></td>
                  <td><input className="w4" disabled={!schreibrecht} defaultValue={e.einheit} onBlur={(ev) => set((t) => { t.einheit = ev.target.value; })} /></td>
                  <td className="num"><input className="num w6" disabled={!schreibrecht} defaultValue={e.ep.replace('.', ',')} onBlur={(ev) => set((t) => { t.ep = zahlFeld(ev.target.value) ?? '0'; })} /></td>
                  <td className="num">{dez(String((Number(e.menge) * Number(e.ep)).toFixed(2)))}</td>
                  <td>
                    <select disabled={!schreibrecht} value={e.rechnungNr ?? ''} onChange={(ev) => set((t) => { t.rechnungNr = ev.target.value ? Number(ev.target.value) : undefined; })}>
                      <option value="">– noch nicht –</option>
                      {sortiert.map((x) => <option key={x.id} value={x.nr}>{x.art === 'schluss' ? 'Schlussrechnung' : `${x.nr}. TR`}</option>)}
                    </select>
                  </td>
                  <td><input type="checkbox" disabled={!schreibrecht} checked={e.anerkannt !== false} onChange={(ev) => set((t) => { t.anerkannt = ev.target.checked ? undefined : false; })} /></td>
                  <td>{schreibrecht && <button className="btn small danger" onClick={() => aendern((x) => { x.regie = x.regie.filter((y) => y.id !== e.id); })}>×</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {schreibrecht && <button className="btn small" onClick={() => aendern((x) => { x.regie.push({ id: newId('rg'), datum: new Date().toISOString().slice(0, 10), beschreibung: 'Regiestunden Facharbeiter', menge: '1', einheit: 'h', ep: '0', rechnungNr: sortiert.at(-1)?.nr }); })}>+ Regieleistung</button>}
      </section>

      <section>
        <h3>Nachträge (Zusatzangebote)</h3>
        <p className="muted small">Nachtragspositionen legen Sie im LV wie gewohnt an und ordnen sie in den Positionsdetails dem Nachtrag zu. Sie zählen erst zur Auftragssumme und Abrechnung, wenn der Nachtrag beauftragt ist.</p>
        <table className="grid">
          <thead><tr><th>Nr.</th><th>Bezeichnung</th><th>Datum</th><th>Status</th><th className="num">Betrag lt. AN</th><th className="num">Summe Positionen</th><th /></tr></thead>
          <tbody>
            {a.nachtraege.map((n) => {
              const set = (fn: (x: typeof n) => void) => aendern((x) => { const t = x.nachtraege.find((y) => y.id === n.id); if (t) fn(t); });
              return (
                <tr key={n.id}>
                  <td className="mono">{n.nr}</td>
                  <td><input className="breit" disabled={!schreibrecht} defaultValue={n.bezeichnung} onBlur={(ev) => set((t) => { t.bezeichnung = ev.target.value; })} /></td>
                  <td><input type="date" disabled={!schreibrecht} value={n.datum ?? ''} onChange={(ev) => set((t) => { t.datum = ev.target.value || undefined; })} /></td>
                  <td>
                    <select disabled={!schreibrecht} value={n.status} onChange={(ev) => set((t) => { t.status = ev.target.value as typeof n.status; })}>
                      <option value="eingereicht">eingereicht</option><option value="beauftragt">beauftragt</option><option value="abgelehnt">abgelehnt</option>
                    </select>
                  </td>
                  <td className="num"><input className="num w8" disabled={!schreibrecht} defaultValue={n.betragAn?.replace('.', ',') ?? ''} onBlur={(ev) => set((t) => { t.betragAn = zahlFeld(ev.target.value); })} /></td>
                  <td className="num">{dez(nachtragssumme(lv, n.nr))}</td>
                  <td>{schreibrecht && <button className="btn small danger" onClick={() => { if (confirm(`Nachtrag ${n.nr} löschen? Die Positionen bleiben im LV.`)) aendern((x) => { x.nachtraege = x.nachtraege.filter((y) => y.id !== n.id); }); }}>×</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {schreibrecht && <button className="btn small" onClick={() => { const b = prompt('Bezeichnung des Nachtrags'); if (b) mutate((d) => { nachtragAnlegen(d, b); }); }}>+ Nachtrag</button>}
      </section>

      </>}

      {ausmassFuer && r && (
        <div className="modal-bg" onClick={() => setAusmassPos(null)}>
          <div className="modal medium-modal pad" onClick={(e) => e.stopPropagation()}>
            <h3>Ausmaß {ausmassFuer.nr} – {ausmassFuer.stichwort} <span className="muted small">({r.art === 'schluss' ? 'Schlussrechnung' : `${r.nr}. TR`}, kumuliert)</span></h3>
            <AusmassEditor
              zeilen={r.mengen[ausmassFuer.key]?.ausmass ?? []}
              einheit={ausmassFuer.einheit}
              readOnly={!schreibrecht}
              umgebung={umgebung}
              onChange={(z: AusmassZeile[]) => rAendern((t) => {
                const m = (t.mengen[ausmassFuer.key] ??= {});
                m.ausmass = z.length ? z : undefined;
                if (z.length) delete m.eingereicht;
                if (!m.eingereicht && !m.geprueft && !m.ausmass) delete t.mengen[ausmassFuer.key];
              })}
            />
            <div className="row end"><button className="btn primary" onClick={() => { setAusmassPos(null); meldung('Ausmaß übernommen.'); }}>Fertig</button></div>
          </div>
        </div>
      )}
    </main>
  );
}
