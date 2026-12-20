import { useEffect, useMemo, useRef, useState } from 'react';
import { useSpaltenbreiten } from './spaltenbreiten';
import { createPortal } from 'react-dom';
import { Menuezeile } from './Aufgabenleiste';
import { blaetterJePosition, blattKopieren, blattUmnummerieren, neuesAufmassblatt, type Aufmassblatt, type Leistungsverzeichnis } from '@ausschreibung/core';
import { api } from './api';

/**
 * Aufmaßblattverzeichnis: 1 - Tabellendarstellung (Liste aller Blätter, direkt bearbeitbar) und
 * 2 - Gliederungsdarstellung (Baum mit bis zu vier frei wählbaren Ebenen).
 */
type Props = {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  meldung: (text: string, fehler?: boolean) => void;
  /** Blatt zur Bearbeitung (F9) bzw. Korrektur (Umschalt+F9) öffnen */
  onOeffnen: (blattId: string, korrektur: boolean) => void;
};

type Ebene = '' | 'bauteil' | 'lz' | 'az' | 'firma' | 'partie' | 'vorgang' | 'takt' | 'status';
const EBENEN: Record<Exclude<Ebene, ''>, string> = { bauteil: 'Bauteilcode', lz: 'LeistZR', az: 'AbrZR', firma: 'Firma', partie: 'Partie', vorgang: 'Vorgang', takt: 'Takt', status: 'Geprüft' };
const GLIEDERUNG = 'ausschreibung.amblgliederung';
const STANDARD: Ebene[] = ['bauteil', '', '', ''];
const az = (b: Aufmassblatt) => (b.abgrenzung ? '' : b.rechnungNr ? String(b.rechnungNr).padStart(3, '0') : '');
const wert = (b: Aufmassblatt, e: Exclude<Ebene, ''>) => (e === 'az' ? az(b) : e === 'status' ? (b.status === 'geprueft' ? 'geprüft' : 'nicht geprüft') : (b[e] ?? '')) || '(ohne)';
const datum = (d?: string) => (d ? d.split('-').reverse().join('.') : '');

export function AufmassVerzeichnis({ lv, schreibrecht, mutate, meldung, onOeffnen }: Props) {
  const blaetter = lv.abrechnung?.aufmassblaetter ?? [];
  const tabelleBox = useRef<HTMLDivElement>(null);
  useSpaltenbreiten(tabelleBox, 'aufmassverzeichnis');
  const rechnungen = [...(lv.abrechnung?.rechnungen ?? [])].sort((a, b) => a.nr - b.nr);
  const [register, setRegister] = useState<1 | 2>(1);
  const [akt, setAkt] = useState(0);
  const [markiert, setMarkiert] = useState<Set<string>>(new Set());
  const [suche, setSuche] = useState('');
  const [kopieNr, setKopieNr] = useState<string | null>(null);
  const [ebenen, setEbenen] = useState<Ebene[]>(() => { try { return JSON.parse(localStorage.getItem(GLIEDERUNG) ?? 'null') ?? STANDARD; } catch { return STANDARD; } });
  const [aufgebaut, setAufgebaut] = useState<Ebene[]>(ebenen);
  const [offen, setOffen] = useState<Set<string>>(new Set(['']));
  const ro = !schreibrecht;
  const b = blaetter[Math.min(akt, blaetter.length - 1)];

  const aendern = (id: string, fn: (x: Aufmassblatt) => void) => mutate((d) => { const x = d.abrechnung?.aufmassblaetter?.find((y) => y.id === id); if (x) fn(x); });
  const neu = () => { let i = 0; if (mutate((d) => { neuesAufmassblatt(d, { bauteil: b?.bauteil, lz: b?.lz, rechnungNr: b && !b.abgrenzung ? b.rechnungNr : rechnungen.at(-1)?.nr }); i = d.abrechnung!.aufmassblaetter!.length - 1; })) setAkt(i); };
  const loeschen = () => {
    const ids = markiert.size ? [...markiert] : b ? [b.id] : [];
    if (!ids.length) return;
    const n = ids.length;
    if (!confirm(n === 1 ? `Aufmaßblatt ${blaetter.find((x) => x.id === ids[0])?.nr} löschen?` : `${n} markierte Aufmaßblätter löschen?`)) return;
    mutate((d) => { d.abrechnung!.aufmassblaetter = d.abrechnung!.aufmassblaetter!.filter((x) => !ids.includes(x.id)); });
    setMarkiert(new Set());
    meldung(`${n} Aufmaßblatt${n === 1 ? '' : 'blätter'} gelöscht. Rückgängig mit Strg+Z.`);
  };
  const umnummerieren = (id: string, nr: string): boolean => {
    if (!nr.trim()) return confirm('Leere Nummer: Aufmaßblatt löschen?') && mutate((d) => { d.abrechnung!.aufmassblaetter = d.abrechnung!.aufmassblaetter!.filter((x) => x.id !== id); });
    try {
      const probe = structuredClone(lv); blattUmnummerieren(probe, id, nr); // Fehler vorab melden
      const ok = mutate((d) => blattUmnummerieren(d, id, nr));
      if (ok) setAkt(Math.max(0, probe.abrechnung!.aufmassblaetter!.findIndex((x) => x.id === id)));
      return ok;
    } catch (e) { meldung((e as Error).message, true); return false; }
  };
  const freieNummer = () => {
    const max = Math.max(0, ...blaetter.map((x) => Number(x.nr.replace(/\D/g, '')) || 0));
    return String(max + 1).padStart(4, '0');
  };
  const kopieren = () => {
    if (!b || kopieNr === null) return;
    try {
      const probe = structuredClone(lv); const k = blattKopieren(probe, b.id, kopieNr);
      if (mutate((d) => { blattKopieren(d, b.id, kopieNr); })) {
        setAkt(Math.max(0, probe.abrechnung!.aufmassblaetter!.findIndex((x) => x.nr === k.nr)));
        meldung(`Aufmaßblatt ${b.nr} nach ${k.nr} kopiert.`);
      }
      setKopieNr(null);
    } catch (e) { meldung((e as Error).message, true); }
  };
  const suchen = () => {
    const q = suche.trim().toLowerCase();
    if (!q) return;
    for (let j = 1; j <= blaetter.length; j++) {
      const i = (akt + j) % blaetter.length;
      const x = blaetter[i]!;
      if (`${x.nr} ${x.bezeichnung ?? ''} ${x.bauteil ?? ''} ${x.firma ?? ''}`.toLowerCase().includes(q)) { setAkt(i); setRegister(1); return; }
    }
    meldung(`„${suche}“ nicht gefunden.`, true);
  };
  const tasten = (e: React.KeyboardEvent) => {
    const imFeld = (e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'SELECT';
    if (e.key === 'F9' && b) { e.preventDefault(); onOeffnen(b.id, e.shiftKey); }
    else if (e.key === 'F5' && e.shiftKey && !ro) { e.preventDefault(); pLoeschen(); }
    else if ((e.key === 'F5' || (e.key === 'Delete' && e.altKey)) && !ro) { e.preventDefault(); loeschen(); }
    else if (e.key === 'F4' && b && !ro) { e.preventDefault(); setKopieNr(freieNummer()); }
    else if (e.key === 'F2') { e.preventDefault(); document.querySelector<HTMLInputElement>('.ambv-suche')?.focus(); }
    else if (e.key === 'F3') { e.preventDefault(); suchen(); }
    else if (!imFeld && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const n = Math.max(0, Math.min(blaetter.length - 1, akt + (e.key === 'ArrowDown' ? 1 : -1)));
      if (e.shiftKey && b) setMarkiert((m) => new Set([...m, b.id, blaetter[n]!.id]));
      setAkt(n);
    } else if (e.key === 'Escape') setMarkiert(new Set());
  };
  const pLoeschen = () => {
    if (!confirm('Alle Markierungen in Spalte „Geprüft (P)“ löschen?')) return;
    mutate((d) => { for (const x of d.abrechnung?.aufmassblaetter ?? []) if (x.status === 'geprueft') { x.status = 'eingereicht'; delete x.geprueftAm; delete x.geprueftVon; } });
  };
  const jePosition = () => {
    if (!confirm('Für jede Position des LV ein eigenes Aufmaßblatt anlegen?')) return;
    let n = 0;
    if (mutate((d) => { n = blaetterJePosition(d, { bauteil: b?.bauteil, lz: b?.lz }); })) meldung(`${n} Aufmaßblätter angelegt.`);
  };

  const zelle = (x: Aufmassblatt, feld: 'bezeichnung' | 'bauteil' | 'lz' | 'firma' | 'partie' | 'vorgang' | 'takt', cls = '', max?: number) => (
    <td className={cls}>
      <input key={`${x.id}:${x[feld] ?? ''}`} defaultValue={x[feld] ?? ''} disabled={ro} maxLength={max} aria-label={`${feld} ${x.nr}`}
        onBlur={(e) => { const v = e.target.value.trim(); if (v !== (x[feld] ?? '')) aendern(x.id, (y) => { y[feld] = v || undefined; }); }}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
    </td>
  );

  // Gliederungsdarstellung
  type Knoten = { key: string; titel: string; kinder: Knoten[]; blaetter: Aufmassblatt[] };
  const baum = useMemo(() => {
    const aktiv = aufgebaut.slice(0, (aufgebaut.indexOf('') + 1 || 5) - 1) as Exclude<Ebene, ''>[];
    const bau = (liste: Aufmassblatt[], tiefe: number, pfad: string): Knoten[] => {
      const e = aktiv[tiefe];
      if (!e) return [];
      const gruppen = new Map<string, Aufmassblatt[]>();
      for (const x of liste) { const w = wert(x, e); gruppen.set(w, [...(gruppen.get(w) ?? []), x]); }
      return [...gruppen].sort(([a], [c]) => a.localeCompare(c, 'de', { numeric: true })).map(([w, l]) => {
        const key = `${pfad}/${w}`;
        const kinder = bau(l, tiefe + 1, key);
        return { key, titel: `${w}${e === 'bauteil' ? bauteilText(lv, w) : ''}`, kinder, blaetter: kinder.length ? [] : l };
      });
    };
    return { kinder: bau(blaetter, 0, ''), ohne: aktiv.length ? [] : blaetter };
  }, [blaetter, aufgebaut, lv]);
  const klappen = (k: string) => setOffen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const knotenAnzeigen = (k: Knoten): React.ReactNode => (
    <li key={k.key}>
      <button className="baum-knopf" onClick={() => klappen(k.key)} aria-expanded={offen.has(k.key)}>{offen.has(k.key) ? '⊟' : '⊞'}</button>
      <span className="baum-titel">{k.titel}</span> <span className="muted small">({zaehle(k)})</span>
      {offen.has(k.key) && <ul>{k.kinder.map(knotenAnzeigen)}{k.blaetter.map(blattKnoten)}</ul>}
    </li>
  );
  const blattKnoten = (x: Aufmassblatt) => (
    <li key={x.id} className="baum-blatt">
      <button className={x.id === b?.id ? 'aktiv' : ''} onClick={() => setAkt(blaetter.indexOf(x))} onDoubleClick={() => onOeffnen(x.id, false)} title="Doppelklick oder F9: Aufmaßblatt bearbeiten">
        <span className="mono">{x.nr}</span> {x.bezeichnung ?? ''}
      </button>
    </li>
  );

  const befehl = (id: string) => () => window.dispatchEvent(new CustomEvent('lveditor:befehl', { detail: id }));
  const fensterMenues = [
    { titel: 'Bearbeiten', punkte: [
      { text: 'Neues Aufmaßblatt', gesperrt: ro, onClick: neu },
      { text: 'Aufmaßblatt löschen', kurz: 'F5', gesperrt: ro || !b, onClick: loeschen },
      { text: 'Aufmaßblatt kopieren', kurz: 'F4', gesperrt: ro || !b, onClick: () => setKopieNr(freieNummer()) },
      { text: 'Aufmaßblatt bearbeiten', kurz: 'F9', trenner: true, gesperrt: !b, onClick: () => b && onOeffnen(b.id, false) },
      { text: 'Aufmaßblatt korrigieren', kurz: 'Umschalt+F9', gesperrt: !b, onClick: () => b && onOeffnen(b.id, true) },
      { text: 'Markierung Geprüft (P) löschen', kurz: 'Umschalt+F5', trenner: true, gesperrt: ro, onClick: pLoeschen },
      { text: 'Aufmaßblatt je Position anlegen', gesperrt: ro, onClick: jePosition },
    ] },
    { titel: 'Suchen', punkte: [
      { text: 'Aufmaßblatt suchen', kurz: 'F2', onClick: () => document.querySelector<HTMLInputElement>('.ambv-suche')?.focus() },
      { text: 'Weitersuchen', kurz: 'F3', gesperrt: !suche.trim(), onClick: suchen },
    ] },
    { titel: 'Rechnen', punkte: [
      { text: 'Abrechnung …', gesperrt: ro || !blaetter.length, onClick: befehl('massen-rechnen') },
    ] },
    { titel: 'Drucken', punkte: [
      { text: 'Aufmaßblätter', onClick: () => window.open(api.exportUrl(lv.id, 'aufmassblaetter-pdf'), '_blank') },
      { text: 'Summenblatt …', onClick: befehl('summenblatt') },
      { text: 'Rechnung …', onClick: befehl('rechnung-druck') },
    ] },
    { titel: 'Anmerkungen', punkte: [
      { text: 'Anmerkungen drucken', onClick: () => window.open(api.exportUrl(lv.id, 'liste-pdf', '?art=aufmass'), '_blank') },
    ] },
    { titel: 'Datenaustausch', punkte: [
      { text: 'Abrechnungsmengen übernehmen', gesperrt: ro || !blaetter.length, onClick: befehl('abr-mengen') },
      { text: 'Abrechnungsmengen in LV-Mengenberechnung übernehmen', gesperrt: ro || !blaetter.length, onClick: befehl('abr-mengen-mb') },
      { text: 'A2063 Abrechnungsdatenträger exportieren', trenner: true, gesperrt: !rechnungen.length, onClick: befehl('onre') },
    ] },
    { titel: '?', punkte: [
      { text: 'Aufmaßblattverzeichnis', onClick: () => meldung('Aufmaßblattverzeichnis: F9 bearbeitet, Umschalt+F9 korrigiert das markierte Blatt; F5 löscht, F2/F3 sucht. Die Gliederungsdarstellung ordnet die Blätter nach Bauteil, LZ, AZ …') },
    ] },
  ];
  const [menueSlot, setMenueSlot] = useState<HTMLElement | null>(null);
  useEffect(() => { setMenueSlot(document.getElementById('fenster-menue')); }, []);

  return (
    <div className="ambv" tabIndex={-1} onKeyDown={tasten}>
      {menueSlot && createPortal(<Menuezeile menues={fensterMenues} />, menueSlot)}
      <div className="ausschr-werkzeug">
        {!ro && <button className="btn tiny" title="Neues Aufmaßblatt" onClick={neu}>＋ Neu</button>}
        {!ro && <button className="btn tiny" title="Aufmaßblatt löschen (F5, Alt+Entf)" disabled={!b} onClick={loeschen}>✕</button>}
        {!ro && <button className="btn tiny" title="Aufmaßblatt auf freie Nummer kopieren (F4)" disabled={!b} onClick={() => setKopieNr(freieNummer())}>Kopieren</button>}
        {kopieNr !== null && b && <span className="ambv-kopie" role="group" aria-label="Aufmaßblatt kopieren">
          {b.nr} nach <input autoFocus aria-label="Neue Aufmaßblattnummer" value={kopieNr} maxLength={8} onChange={(e) => setKopieNr(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') kopieren(); if (e.key === 'Escape') { e.stopPropagation(); setKopieNr(null); } }} />
          <button className="btn tiny" onClick={kopieren}>OK</button><button className="btn tiny" onClick={() => setKopieNr(null)}>Abbrechen</button>
        </span>}
        <button className="btn tiny" title="Aufmaßblatt bearbeiten (F9)" disabled={!b} onClick={() => b && onOeffnen(b.id, false)}>Bearbeiten</button>
        <button className="btn tiny" title="Aufmaßblatt korrigieren (Umschalt+F9)" disabled={!b} onClick={() => b && onOeffnen(b.id, true)}>Korrigieren</button>
        <span className="trenner" />
        <input className="ausschr-suche ambv-suche" value={suche} onChange={(e) => setSuche(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') suchen(); }} placeholder="Suchen (F2/F3)" aria-label="Aufmaßblatt suchen" />
        <span className="trenner" />
        <a className="btn tiny" href={api.exportUrl(lv.id, 'aufmassblaetter-pdf')} target="_blank" rel="noreferrer" title="Aufmaßblätter drucken">Drucken</a>
        {!ro && <button className="btn tiny" onClick={pLoeschen} title="Markierung in Spalte Geprüft (P) löschen (Umschalt+F5)">P löschen</button>}
        {!ro && <button className="btn tiny" onClick={jePosition}>Aufmaßblatt je Position anlegen</button>}
        <span className="muted small prog-summe">{blaetter.length} Aufmaßblätter{markiert.size ? `, ${markiert.size} markiert` : ''}</span>
      </div>
      <div className="ausschr-register">
        <button className={register === 1 ? 'aktiv' : ''} onClick={() => setRegister(1)}><u>1</u>-Tabellendarstellung</button>
        <button className={register === 2 ? 'aktiv' : ''} onClick={() => setRegister(2)}><u>2</u>-Gliederungsdarstellung</button>
      </div>

      {register === 1 && (
        <div className="lvt-box" ref={tabelleBox}>
          <table className="lvt ambv-tabelle">
            <thead><tr>
              <th className="lvt-nr" /><th>AmblNr</th><th>Aufmaßblatt-Titel</th><th title="Bauteilcode">BC</th><th title="Leistungszeitraum">LZ</th><th title="Abrechnungszeitraum">AZ</th>
              <th title="Firma">Fi</th><th title="Partie">PA</th><th title="Vorgang">VO</th><th title="Takt">TA</th><th title="Geprüft">P</th><th>Datum</th><th title="Anmerkung vorhanden">T</th><th title="Abgrenzungsblatt">A</th>
            </tr></thead>
            <tbody>
              {blaetter.map((x, i) => (
                <tr key={x.id} className={`${i === akt ? 'aktiv' : ''}${markiert.has(x.id) ? ' markiert' : ''}`}
                  onClick={(e) => { if (e.shiftKey && b) setMarkiert((m) => { const n = new Set(m); const [a, c] = [Math.min(akt, i), Math.max(akt, i)]; for (let j = a; j <= c; j++) n.add(blaetter[j]!.id); return n; }); setAkt(i); }}
                  onDoubleClick={() => onOeffnen(x.id, false)}>
                  <td className="lvt-nr">{i + 1}</td>
                  <td className="ambv-nr">
                    <input key={`${x.id}:${x.nr}`} defaultValue={x.nr} disabled={ro} aria-label={`Nummer ${x.nr}`} className="mono"
                      onBlur={(e) => { if (e.target.value.trim() !== x.nr && !umnummerieren(x.id, e.target.value)) e.target.value = x.nr; }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                  </td>
                  {zelle(x, 'bezeichnung', 'ambv-titel')}
                  {zelle(x, 'bauteil', 'ambv-kurz', 10)}
                  {zelle(x, 'lz', 'ambv-kurz', 3)}
                  <td className="ambv-kurz">
                    <select value={x.abgrenzung ? '' : x.rechnungNr ?? ''} disabled={ro || x.abgrenzung} aria-label={`AZ ${x.nr}`} onChange={(e) => aendern(x.id, (y) => { y.rechnungNr = e.target.value ? Number(e.target.value) : undefined; })}>
                      <option value="" />
                      {rechnungen.map((r) => <option key={r.id} value={r.nr}>{String(r.nr).padStart(3, '0')}</option>)}
                    </select>
                  </td>
                  {zelle(x, 'firma', 'ambv-kurz')}
                  {zelle(x, 'partie', 'ambv-kurz')}
                  {zelle(x, 'vorgang', 'ambv-kurz')}
                  {zelle(x, 'takt', 'ambv-kurz')}
                  <td className="mitte ambv-haken"><input type="checkbox" disabled={ro} checked={x.status === 'geprueft'} aria-label={`Geprüft ${x.nr}`}
                    onChange={(e) => aendern(x.id, (y) => { y.status = e.target.checked ? 'geprueft' : 'eingereicht'; if (e.target.checked) y.geprueftAm = new Date().toISOString().slice(0, 10); else delete y.geprueftAm; })} /></td>
                  <td className="ambv-datum">
                    <input type="date" value={x.datum ?? ''} disabled={ro} aria-label={`Datum ${x.nr}`} onChange={(e) => aendern(x.id, (y) => { y.datum = e.target.value || undefined; })} title={datum(x.datum)} />
                  </td>
                  <td className="mitte">{x.anmerkung ? 'X' : ''}</td>
                  <td className="mitte ambv-haken"><input type="checkbox" disabled={ro} checked={!!x.abgrenzung} aria-label={`Abgrenzung ${x.nr}`}
                    onChange={(e) => aendern(x.id, (y) => { y.abgrenzung = e.target.checked || undefined; if (e.target.checked) delete y.rechnungNr; })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!blaetter.length && <p className="pad muted">Noch keine Aufmaßblätter. {schreibrecht && 'Mit „＋ Neu“ oder „Aufmaßblatt je Position anlegen“ beginnen.'}</p>}
        </div>
      )}

      {register === 2 && (
        <div className="ambv-gliederung">
          <div className="ambv-baum">
            <ul>
              <li>
                <button className="baum-knopf" onClick={() => klappen('')}>{offen.has('') ? '⊟' : '⊞'}</button>
                <span className="baum-titel">Projekt: {[lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung, lv.kenndaten.vorhaben].filter(Boolean).join(' ')}</span>
                {offen.has('') && <ul>{baum.kinder.map(knotenAnzeigen)}{baum.ohne.map(blattKnoten)}</ul>}
              </li>
            </ul>
          </div>
          <fieldset className="ambv-ebenen">
            <legend>Gliederung</legend>
            {[0, 1, 2, 3].map((i) => (
              <label key={i}>{i + 1}. Ebene:
                <select value={ebenen[i] ?? ''} disabled={i > 0 && !ebenen[i - 1]} onChange={(e) => { const n = [...ebenen]; n[i] = e.target.value as Ebene; for (let j = i + 1; j < 4; j++) if (!n[i]) n[j] = ''; setEbenen(n); }}>
                  <option value="">k e i n e</option>
                  {Object.entries(EBENEN).filter(([k]) => !ebenen.slice(0, i).includes(k as Ebene)).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                </select>
              </label>
            ))}
            <button className="btn" onClick={() => { setAufgebaut(ebenen); setOffen(new Set([''])); localStorage.setItem(GLIEDERUNG, JSON.stringify(ebenen)); }}><u>G</u>liederung aufbauen</button>
            <button className="btn" onClick={() => { setEbenen(STANDARD); setAufgebaut(STANDARD); localStorage.removeItem(GLIEDERUNG); }}>G<u>r</u>undeinstellung</button>
          </fieldset>
        </div>
      )}
    </div>
  );
}

const zaehle = (k: { kinder: { kinder: unknown[]; blaetter: unknown[] }[]; blaetter: unknown[] }): number =>
  k.blaetter.length + k.kinder.reduce((s, c) => s + zaehle(c as Parameters<typeof zaehle>[0]), 0);

/** Bezeichnung zum Bauteilcode aus dem Bauteilverzeichnis des LV, falls vorhanden */
function bauteilText(lv: Leistungsverzeichnis, code: string): string {
  const t = (lv.abrechnung as { bauteile?: { code: string; bezeichnung?: string }[] } | undefined)?.bauteile?.find((x) => x.code === code)?.bezeichnung;
  return t ? ` ${t}` : '';
}
