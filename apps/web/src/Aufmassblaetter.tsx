import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Menuezeile } from './Aufgabenleiste';
import {
  allePositionen, bautagebuchMengenOffen, bautagebuchMengenUebernehmen, blattAuswerten, formatDecimal, FORMELKATALOG, katalogAnsatz, korrekturprotokoll, leereAbrechnung, mengenvergleich,
  neueBlattZeile, neuesAufmassblatt, newId, normalizeDecimal, positionsSchluessel, summenblatt, ungepruefteZeilen,
  type Aufmassblatt, type AufmassblattZeile, type Bautagebuch, type OffeneBautagebuchMenge, type BlattStatus, type Leistungsverzeichnis, type Zeichnung,
} from '@ausschreibung/core';
import { api } from './api';
import { SkizzenEditor, zeichnungPng } from './SkizzenEditor';

interface Props {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  meldung: (text: string, fehler?: boolean) => void;
  /** Vorauswahl: nur Blätter mit dieser Position */
  position?: string;
  onPositionZuruecksetzen?: () => void;
  /** Dieses Blatt beim Öffnen wählen (aus dem Verzeichnis), wahlweise im Korrekturmodus */
  startBlattId?: string;
  korrektur?: boolean;
  /** Fenster › Aufmaßblattverzeichnis */
  onVerzeichnis?: () => void;
}

const STATUS: Record<BlattStatus, string> = { offen: 'offen', eingereicht: 'eingereicht', geprueft: 'geprüft' };
const d3 = (v?: string) => (v === undefined ? '' : formatDecimal(v, 3));
const d2 = (v?: string) => (v === undefined ? '' : formatDecimal(v, 2));
const zahlFeld = (v: string) => normalizeDecimal(v.replace(/\./g, '').replace(',', '.'));
const zeitraum = (b: Aufmassblatt) => (b.abgrenzung ? 'Abgrenzung' : b.rechnungNr === undefined ? 'nicht zugeordnet' : `${b.rechnungNr}. Rechnung`);

function usePositionen(lv: Leistungsverzeichnis) {
  return useMemo(() => {
    const m = new Map<string, { stichwort: string; einheit: string; menge?: string }>();
    for (const k of allePositionen(lv)) {
      if (k.pos.einheit === undefined) continue;
      m.set(positionsSchluessel(k.nr, k.pos.mfv), { stichwort: k.pos.stichwort ?? [k.pos.stichwortKurz, k.pos.stichwortLuecke].filter(Boolean).join(' '), einheit: k.pos.einheit, menge: k.pos.menge });
    }
    return m;
  }, [lv]);
}

/** Bild verkleinern (längste Seite ≤ 1600 px) und als JPEG speichern, damit das LV schlank bleibt */
async function bildVerkleinern(datei: File): Promise<string> {
  const url = URL.createObjectURL(datei);
  try {
    const img = await new Promise<HTMLImageElement>((ok, fehler) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => fehler(new Error('Bild kann nicht gelesen werden')); i.src = url; });
    const f = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * f);
    c.height = Math.round(img.height * f);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function Aufmassblaetter({ lv, schreibrecht, mutate, meldung, position, onPositionZuruecksetzen, startBlattId, korrektur, onVerzeichnis }: Props) {
  const blaetter = lv.abrechnung?.aufmassblaetter ?? [];
  const rechnungen = [...(lv.abrechnung?.rechnungen ?? [])].sort((a, b) => a.nr - b.nr);
  const positionen = usePositionen(lv);
  const [fBauteil, setFBauteil] = useState('');
  const [fZeitraum, setFZeitraum] = useState('');
  const [fStatus, setFStatus] = useState('');
  const [blattId, setBlattId] = useState<string | null>(startBlattId ?? null);
  const [listeAn, setListeAn] = useState(() => localStorage.getItem('ausschreibung.ambl.liste') === '1');
  const [bcLz, setBcLz] = useState(() => localStorage.getItem('ausschreibung.ambl.bclz') === '1');
  const bcLzUmschalten = () => { localStorage.setItem('ausschreibung.ambl.bclz', bcLz ? '0' : '1'); setBcLz(!bcLz); };
  const listeUmschalten = () => { localStorage.setItem('ausschreibung.ambl.liste', listeAn ? '0' : '1'); setListeAn(!listeAn); };

  const bauteile = [...new Set(blaetter.map((b) => b.bauteil ?? ''))].sort();
  const zeitraeume = [...new Set(blaetter.map(zeitraum))];
  const gefiltert = blaetter.filter((b) => (!fBauteil || (b.bauteil ?? '') === (fBauteil === '–' ? '' : fBauteil))
    && (!fZeitraum || zeitraum(b) === fZeitraum) && (!fStatus || b.status === fStatus)
    && (!position || b.zeilen.some((z) => z.position === position)));
  const gruppen = new Map<string, Aufmassblatt[]>();
  for (const b of gefiltert) gruppen.set(b.bauteil ?? '', [...(gruppen.get(b.bauteil ?? '') ?? []), b]);
  const blatt = blaetter.find((b) => b.id === blattId) ?? gefiltert[0];
  const offen = useMemo(() => ungepruefteZeilen(lv).length, [lv]);
  const korrekturen = useMemo(() => korrekturprotokoll(lv).length, [lv]);

  const neu = () => {
    let id = '';
    if (mutate((d) => { id = neuesAufmassblatt(d, { bauteil: fBauteil && fBauteil !== '–' ? fBauteil : blatt?.bauteil, rechnungNr: rechnungen.at(-1)?.status === 'entwurf' ? rechnungen.at(-1)!.nr : undefined }).id; })) setBlattId(id);
  };
  const idx = blatt ? gefiltert.indexOf(blatt) : -1;
  const gehe = (i: number) => { const x = gefiltert[Math.max(0, Math.min(gefiltert.length - 1, i))]; if (x) setBlattId(x.id); };
  const befehl = (id: string) => () => window.dispatchEvent(new CustomEvent('lveditor:befehl', { detail: id }));
  const blattLoeschen = () => {
    if (!blatt || !confirm(`Aufmaßblatt ${blatt.nr} löschen?`)) return;
    mutate((d) => { if (d.abrechnung?.aufmassblaetter) d.abrechnung.aufmassblaetter = d.abrechnung.aufmassblaetter.filter((x) => x.id !== blatt.id); });
    setBlattId(null);
  };
  const fensterMenues = [
    { titel: 'Aufmaßblatt', punkte: [
      { text: 'Neu', gesperrt: !schreibrecht, onClick: neu },
      { text: 'Löschen', gesperrt: !schreibrecht || !blatt, onClick: blattLoeschen },
      { text: 'Erstes Aufmaßblatt', trenner: true, gesperrt: idx <= 0, onClick: () => gehe(0) },
      { text: 'Voriges Aufmaßblatt', gesperrt: idx <= 0, onClick: () => gehe(idx - 1) },
      { text: 'Nächstes Aufmaßblatt', gesperrt: idx < 0 || idx >= gefiltert.length - 1, onClick: () => gehe(idx + 1) },
      { text: 'Letztes Aufmaßblatt', gesperrt: idx < 0 || idx >= gefiltert.length - 1, onClick: () => gehe(gefiltert.length - 1) },
      { text: 'Alle Blätter drucken', trenner: true, onClick: () => window.open(api.exportUrl(lv.id, 'aufmassblaetter-pdf'), '_blank') },
      { text: 'Summenblatt …', onClick: befehl('summenblatt') },
      { text: 'Summenblatt als Excel', onClick: () => window.open(api.exportUrl(lv.id, 'summenblatt-xlsx'), '_blank') },
      { text: 'Anmerkungen drucken', onClick: () => window.open(api.exportUrl(lv.id, 'liste-pdf', '?art=aufmass'), '_blank') },
    ] },
    { titel: 'Bearbeiten', punkte: [
      { text: 'Rückgängig', kurz: 'Strg+Z', gesperrt: !schreibrecht, onClick: befehl('rueckgaengig') },
      { text: 'Wiederherstellen', kurz: 'Strg+Y', gesperrt: !schreibrecht, onClick: befehl('wiederherstellen') },
      { text: `${bcLz ? '✓ ' : ''}Spalten BC+LZ ein/aus`, trenner: true, onClick: bcLzUmschalten },
      { text: 'Abrechnungsmengen ins LV übernehmen', trenner: true, gesperrt: !schreibrecht || !blaetter.length, onClick: befehl('abr-mengen') },
    ] },
    { titel: 'Suchen', punkte: [
      { text: 'Blätter mit Position …', onClick: () => document.querySelector<HTMLInputElement>('.blatt-liste select')?.focus() },
      ...bauteile.map((bt) => ({ text: `Bauteil ${bt || '(ohne)'}`, onClick: () => setFBauteil(bt || '–') })),
      { text: 'Alle Blätter', trenner: true, onClick: () => { setFBauteil(''); setFZeitraum(''); setFStatus(''); onPositionZuruecksetzen?.(); } },
    ] },
    { titel: 'Rechnen', punkte: [
      { text: 'Abrechnung …', gesperrt: !schreibrecht || !blaetter.length, onClick: befehl('massen-rechnen') },
    ] },
    { titel: 'Fenster', punkte: [
      { text: 'Aufmaßblattverzeichnis', gesperrt: !onVerzeichnis, onClick: () => onVerzeichnis?.() },
      { text: `${listeAn ? '✓ ' : ''}Blattliste mit Filtern`, trenner: true, onClick: listeUmschalten },
    ] },
    { titel: '?', punkte: [
      { text: 'AMBL bearbeiten', onClick: () => meldung('AMBL bearbeiten: links die Blätter (nach Bauteil gruppiert), rechts der Blattkopf und die Ansätze. Korrekturen werden rot, ausgeschiedene Ansätze durchgestrichen angezeigt.') },
    ] },
  ];
  const [menueSlot, setMenueSlot] = useState<HTMLElement | null>(null);
  useEffect(() => { setMenueSlot(document.getElementById('fenster-menue')); }, []);

  return (
    <div className="blaetter">
      {menueSlot && createPortal(<Menuezeile menues={fensterMenues} />, menueSlot)}
      <div className="row center">
        <span className="muted small">{blaetter.length} Blätter{offen ? `, ${offen} Zeilen ungeprüft` : ''}{korrekturen ? `, ${korrekturen} Korrekturen` : ''}</span>
      </div>
      <div className={`blatt-grid${listeAn ? '' : ' ohne-liste'}`}>
        {listeAn && <aside className="blatt-liste">
          <div className="filter">
            <select value={fBauteil} onChange={(e) => setFBauteil(e.target.value)} aria-label="Bauteil">
              <option value="">alle Bauteile</option>
              {bauteile.map((b) => <option key={b} value={b || '–'}>{b || '(ohne Bauteil)'}</option>)}
            </select>
            <select value={fZeitraum} onChange={(e) => setFZeitraum(e.target.value)} aria-label="Abrechnungszeitraum">
              <option value="">alle Zeiträume</option>
              {zeitraeume.map((z) => <option key={z}>{z}</option>)}
            </select>
            <select value={fStatus} onChange={(e) => setFStatus(e.target.value)} aria-label="Status">
              <option value="">jeder Status</option>
              {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          {position && <p className="small">Blätter mit Position <span className="mono">{position}</span> <button className="btn tiny" onClick={onPositionZuruecksetzen}>alle zeigen</button></p>}
          {!gefiltert.length && <p className="muted small">Keine Aufmaßblätter{blaetter.length ? ' für diese Auswahl' : ''}.</p>}
          {[...gruppen].map(([bt, liste]) => (
            <div key={bt}>
              <div className="gruppe">{bt || '(ohne Bauteil)'}</div>
              {liste.map((b) => {
                const u = b.status === 'geprueft' ? 0 : b.zeilen.filter((z) => !z.geprueft).length;
                return (
                  <button key={b.id} className={`blatt-eintrag ${b.id === blatt?.id ? 'active' : ''}`} onClick={() => setBlattId(b.id)}>
                    <span className="mono">{b.nr}</span> {b.bezeichnung ?? ''}
                    <span className="small muted"> · {zeitraum(b)} · {b.zeilen.length} Z.</span>
                    <span className={`badge status-${b.status}`}>{STATUS[b.status]}</span>
                    {u > 0 && b.status !== 'offen' && <span className="badge" title="ungeprüfte Zeilen">{u} offen</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </aside>}
        {blatt ? <BlattEditor key={blatt.id} lv={lv} blatt={blatt} positionen={positionen} schreibrecht={schreibrecht} mutate={mutate} meldung={meldung}
          bauteile={bauteile.filter(Boolean)} zeitraeume={[...new Set(blaetter.flatMap((b) => [b.lz, ...b.zeilen.map((z) => z.lz)]).filter((x): x is string => !!x))].sort()} bcLz={bcLz} hervorheben={position} korrektur={blatt.id === startBlattId ? korrektur : undefined} onGeloescht={() => setBlattId(null)}
          nav={{ index: Math.max(0, gefiltert.findIndex((b) => b.id === blatt.id)), anzahl: gefiltert.length, gehe: (i) => { const b = gefiltert[Math.max(0, Math.min(gefiltert.length - 1, i))]; if (b) setBlattId(b.id); } }} />
          : <div className="ambl-leer">
              <h3>{blaetter.length ? 'Kein Aufmaßblatt für diese Auswahl' : 'Noch keine Aufmaßblätter'}</h3>
              <p>Ein Aufmaßblatt nimmt die Rechenansätze je Position auf (z. B. <span className="mono">2*4,50*0,30</span>). Die Summe aller geprüften Blätter ergibt die Abrechnungsmenge für Summenblatt und Rechnung.</p>
              <div className="row">
                <button className="btn primary" disabled={!schreibrecht} onClick={neu}>Neues Aufmaßblatt anlegen</button>
                {onVerzeichnis && <button className="btn" onClick={onVerzeichnis}>Aufmaßblattverzeichnis</button>}
                {blaetter.length > 0 && <button className="btn" onClick={() => { setFBauteil(''); setFZeitraum(''); setFStatus(''); onPositionZuruecksetzen?.(); }}>Filter aufheben</button>}
              </div>
              {!schreibrecht && <p className="muted small">Nur Lesezugriff: Blätter können nicht angelegt werden.</p>}
            </div>}
      </div>
    </div>
  );
}

function BlattEditor({ lv, blatt, positionen, schreibrecht, mutate, meldung, bauteile, zeitraeume, bcLz, hervorheben, onGeloescht, nav, korrektur }: {
  korrektur?: boolean;
  lv: Leistungsverzeichnis;
  blatt: Aufmassblatt;
  positionen: Map<string, { stichwort: string; einheit: string; menge?: string }>;
  schreibrecht: boolean;
  mutate: Props['mutate'];
  meldung: Props['meldung'];
  bauteile: string[];
  zeitraeume: string[];
  /** Spalten BC und LZ je Zeile anzeigen */
  bcLz: boolean;
  hervorheben?: string;
  onGeloescht: () => void;
  /** Blattnavigation wie Datensatz-Navigation: Position in der (gefilterten) Liste */
  nav: { index: number; anzahl: number; gehe: (i: number) => void };
}) {
  const [pruefung, setPruefung] = useState(korrektur ?? blatt.status !== 'offen');
  const [neuPos, setNeuPos] = useState(blatt.zeilen.at(-1)?.position ?? '');
  const [neuText, setNeuText] = useState('');
  const [neuFormel, setNeuFormel] = useState('');
  const [katalog, setKatalog] = useState(false);
  /** Multiplikator „*=“ und Tabelleneingabe (Länge/Breite/Tiefe nach Einheit) der neuen Zeile */
  const [neuFaktor, setNeuFaktor] = useState('');
  const [tabelle, setTabelle] = useState(false);
  const [masse, setMasse] = useState<{ l?: string; b?: string; t?: string }>({});
  const [neuBc, setNeuBc] = useState('');
  const [neuLz, setNeuLz] = useState('');
  const [uebernahme, setUebernahme] = useState(false);
  const [btb, setBtb] = useState(false);
  const auswertung = useMemo(() => blattAuswerten(lv, blatt), [lv, blatt]);
  const rechnungen = [...(lv.abrechnung?.rechnungen ?? [])].sort((a, b) => a.nr - b.nr);
  const naechste = (rechnungen.at(-1)?.nr ?? 0) + 1;
  const ro = !schreibrecht;
  // Geprüfte Blätter sind wie im Original für die Bearbeitung gesperrt (Häkchen „Geprüft“ entfernen hebt die Sperre auf)
  const gesperrt = ro || blatt.status === 'geprueft';

  const aendern = (fn: (b: Aufmassblatt) => void) => mutate((d) => { d.abrechnung ??= leereAbrechnung(); const b = d.abrechnung.aufmassblaetter?.find((x) => x.id === blatt.id); if (b) fn(b); });
  const zeile = (id: string, patch: Partial<AufmassblattZeile>) => aendern((b) => { const z = b.zeilen.find((x) => x.id === id); if (z) Object.assign(z, patch); });
  const einheitNeu = positionen.get(neuPos.trim())?.einheit ?? '';
  const dims = /3|³/.test(einheitNeu) ? 3 : /2|²/.test(einheitNeu) ? 2 : 1;
  const basisAnsatz = () => tabelle
    ? [masse.l, masse.b, masse.t].slice(0, dims).map((x) => x?.trim()).filter(Boolean).join('*')
    : neuFormel.trim();
  const hinzu = () => {
    const pos = neuPos.trim();
    const basis = basisAnsatz();
    if (!pos || !basis) return;
    const f = neuFaktor.trim().replace(/^\*=?\s*/, '');
    aendern((b) => { b.zeilen.push({ ...neueBlattZeile(pos, basis, neuText.trim() || undefined), ...(f && f !== '1' ? { faktor: f } : {}), ...(neuBc.trim() ? { bauteil: neuBc.trim() } : {}), ...(neuLz.trim() ? { lz: neuLz.trim() } : {}) }); });
    setNeuFormel('');
    setNeuText('');
    setMasse({});
    setNeuFaktor('');
  };
  const skizzeHinzu = async (dateien: FileList | null) => {
    for (const f of [...(dateien ?? [])]) {
      try {
        const bild = await bildVerkleinern(f);
        aendern((b) => { (b.skizzen ??= []).push({ id: newId('sk'), titel: f.name.replace(/\.[^.]+$/, ''), bild }); });
      } catch (e) {
        meldung((e as Error).message, true);
      }
    }
  };
  const [zeichnen, setZeichnen] = useState<{ id?: string } | null>(null);
  const zeichnungSpeichern = async (z: Zeichnung, titel: string) => {
    const id = zeichnen?.id;
    setZeichnen(null);
    try {
      const bild = await zeichnungPng(z);
      aendern((b) => {
        const vorhanden = id ? b.skizzen?.find((x) => x.id === id) : undefined;
        if (vorhanden) Object.assign(vorhanden, { titel, bild, zeichnung: z });
        else (b.skizzen ??= []).push({ id: newId('sk'), titel, bild, zeichnung: z });
      });
    } catch (e) {
      meldung((e as Error).message, true);
    }
  };
  const unbekannt = (p: string) => !positionen.has(p);

  return (
    <div className="blatt">
      <div className="row center">
        <h3 style={{ margin: 0 }}>Aufmaßblatt {blatt.nr}</h3>
        <span className="wz-trenner" />
        <button className="wz" title="Erstes Blatt" disabled={nav.index <= 0} onClick={() => nav.gehe(0)}>⏮</button>
        <button className="wz" title="Vorheriges Blatt" disabled={nav.index <= 0} onClick={() => nav.gehe(nav.index - 1)}>◀</button>
        <span className="wz-zaehler" aria-label="Blatt">{nav.index + 1}/{nav.anzahl}</span>
        <button className="wz" title="Nächstes Blatt" disabled={nav.index >= nav.anzahl - 1} onClick={() => nav.gehe(nav.index + 1)}>▶</button>
        <button className="wz" title="Letztes Blatt" disabled={nav.index >= nav.anzahl - 1} onClick={() => nav.gehe(nav.anzahl - 1)}>⏭</button>
        <span className="spacer" />
        <label className="inline small"><input type="checkbox" checked={pruefung} onChange={(e) => setPruefung(e.target.checked)} /> Prüfspalten</label>
        {!ro && lv.projektId && <button className="btn small" onClick={() => setBtb(!btb)}>Mengen aus Bautagebuch</button>}
        <a className="btn small" href={api.exportUrl(lv.id, 'aufmassblaetter-pdf', `?blatt=${blatt.id}`)} target="_blank" rel="noreferrer">PDF</a>
        {schreibrecht && <button className="btn small danger" onClick={() => { if (confirm(`Aufmaßblatt ${blatt.nr} löschen?`)) { mutate((d) => { if (d.abrechnung?.aufmassblaetter) d.abrechnung.aufmassblaetter = d.abrechnung.aufmassblaetter.filter((x) => x.id !== blatt.id); }); onGeloescht(); } }}>Löschen</button>}
      </div>
      {btb && lv.projektId && <BautagebuchMengen lv={lv} projektId={lv.projektId} onUebernehmen={(m) => { aendern((b) => { bautagebuchMengenUebernehmen(b, m); }); meldung(`${m.length} Mengen aus dem Bautagebuch übernommen.`); setBtb(false); }} />}
      <div className="ambl-kopf">
        <label>AMBL-Nr.<input className="w5 mono" disabled={ro} defaultValue={blatt.nr} onBlur={(e) => e.target.value.trim() && aendern((b) => { b.nr = e.target.value.trim(); })} /></label>
        <label className="titel">Titel<input disabled={ro} defaultValue={blatt.bezeichnung ?? ''} placeholder="z.B. Fundamente Achse 1–4" onBlur={(e) => aendern((b) => { b.bezeichnung = e.target.value.trim() || undefined; })} /></label>
        <label title="Bauteil-Code: Bauteil, Geschoß, Top, Achse">BTCode<input className="w5" disabled={ro} list="bauteile" defaultValue={blatt.bauteil ?? ''} placeholder="EG" onBlur={(e) => aendern((b) => { b.bauteil = e.target.value.trim() || undefined; })} /></label>
        <datalist id="bauteile">{bauteile.map((b) => <option key={b} value={b} />)}</datalist>
        <label title="Leistungszeitraum">LZ<input className="w3 mono" disabled={ro} defaultValue={blatt.lz ?? ''} placeholder="001" onBlur={(e) => aendern((b) => { b.lz = e.target.value.trim() || undefined; })} /></label>
        <label title="Abrechnungszeitraum: mit welcher Rechnung das Blatt abgerechnet wird">AZ
          <select disabled={ro || !!blatt.abgrenzung} value={blatt.abgrenzung ? '' : blatt.rechnungNr ?? ''} onChange={(e) => aendern((b) => { b.rechnungNr = e.target.value ? Number(e.target.value) : undefined; })}>
            <option value="">–</option>
            {rechnungen.map((r) => <option key={r.id} value={r.nr}>{String(r.nr).padStart(3, '0')} {r.art === 'schluss' ? 'SR' : 'TR'}</option>)}
            {!rechnungen.some((r) => r.art === 'schluss') && <option value={naechste}>{String(naechste).padStart(3, '0')} (neu)</option>}
          </select>
        </label>
        <span className="umbruch" />
        <label className="haken" title="Leistung erbracht, aber (noch) nicht abrechenbar">Abgrenzungsblatt<input type="checkbox" disabled={ro} checked={!!blatt.abgrenzung} onChange={(e) => aendern((b) => { b.abgrenzung = e.target.checked || undefined; if (e.target.checked) b.rechnungNr = undefined; })} /></label>
        <label>Firma<input className="w7" disabled={ro} defaultValue={blatt.firma ?? ''} onBlur={(e) => aendern((b) => { b.firma = e.target.value.trim() || undefined; })} /></label>
        <label>Partie<input className="w5" disabled={ro} defaultValue={blatt.partie ?? ''} onBlur={(e) => aendern((b) => { b.partie = e.target.value.trim() || undefined; })} /></label>
        <label>Vorgang<input className="w5" disabled={ro} defaultValue={blatt.vorgang ?? ''} onBlur={(e) => aendern((b) => { b.vorgang = e.target.value.trim() || undefined; })} /></label>
        <label>Takt<input className="w5" disabled={ro} defaultValue={blatt.takt ?? ''} onBlur={(e) => aendern((b) => { b.takt = e.target.value.trim() || undefined; })} /></label>
        <label className="haken">Geprüft<input type="checkbox" disabled={ro} checked={blatt.status === 'geprueft'} onChange={(e) => aendern((b) => {
          b.status = e.target.checked ? 'geprueft' : 'eingereicht';
          if (e.target.checked) b.geprueftAm ??= new Date().toISOString().slice(0, 10);
        })} /></label>
      </div>
      <details className="ambl-weitere">
        <summary>Weitere Angaben{blatt.leistungVon || blatt.leistungBis ? ` · Leistung ${blatt.leistungVon ?? ''} – ${blatt.leistungBis ?? ''}` : ''} · Status {STATUS[blatt.status]}</summary>
        <div className="blatt-kopf">
          <label>Leistung von<input type="date" disabled={ro} value={blatt.leistungVon ?? ''} onChange={(e) => aendern((b) => { b.leistungVon = e.target.value || undefined; })} /></label>
          <label>bis<input type="date" disabled={ro} value={blatt.leistungBis ?? ''} onChange={(e) => aendern((b) => { b.leistungBis = e.target.value || undefined; })} /></label>
          <label>Status
            <select disabled={ro} value={blatt.status} onChange={(e) => aendern((b) => {
              b.status = e.target.value as BlattStatus;
              if (b.status === 'geprueft') b.geprueftAm ??= new Date().toISOString().slice(0, 10);
            })}>
              {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label>Aufgestellt von<input disabled={ro} defaultValue={blatt.aufgestelltVon ?? ''} onBlur={(e) => aendern((b) => { b.aufgestelltVon = e.target.value.trim() || undefined; })} /></label>
          <label>Geprüft von<input disabled={ro} defaultValue={blatt.geprueftVon ?? ''} onBlur={(e) => aendern((b) => { b.geprueftVon = e.target.value.trim() || undefined; })} /></label>
          <label>Geprüft am<input type="date" disabled={ro} value={blatt.geprueftAm ?? ''} onChange={(e) => aendern((b) => { b.geprueftAm = e.target.value || undefined; })} /></label>
        </div>
      </details>
      {blatt.status === 'geprueft' && !ro && <p className="small muted blatt-gesperrt">Das Blatt ist geprüft und für die Bearbeitung gesperrt. Zum Ändern das Häkchen „Geprüft“ entfernen. Alt+K erfasst eine Korrektur zur aktuellen Zeile.</p>}

      <div className="table-wrap">
        <table className={`grid blatt-tabelle${pruefung ? ' mit-pruefung' : ''}`}>
          <colgroup>
            <col style={{ width: 30 }} /><col style={{ width: 96 }} /><col style={{ minWidth: '14em' }} /><col style={{ width: 52 }} /><col style={{ width: pruefung ? '7%' : '13%' }} />
            {bcLz && <><col style={{ width: 64 }} /><col style={{ width: 52 }} /></>}
            <col style={{ width: 62 }} /><col style={{ width: 24 }} /><col style={{ width: 92 }} /><col style={{ width: 38 }} /><col style={{ width: pruefung ? '8%' : '15%' }} /><col style={{ width: 24 }} />
            {pruefung && <><col /><col style={{ width: 84 }} /><col style={{ width: 30 }} /><col style={{ width: '7%' }} /></>}
            <col style={{ width: 28 }} />
          </colgroup>
          <thead>
            <tr>
              <th className="lvt-nr" title="Zeile" /><th>Pos-Nummer</th><th>Ansatzformel</th><th title="Multiplikator (ohne Eingabe 1)">*=</th><th>Teil / Station</th>
              {bcLz && <><th title="Bauteil-Code der Zeile (leer: aus dem Blattkopf)">BC</th><th title="Leistungszeitraum der Zeile (leer: aus dem Blattkopf)">LZ</th></>}
              <th title="Variable">Var.</th><th title="Hilfsansatz (zählt nicht zur Menge)">H</th><th className="num">Ergebnis</th><th>EH</th><th>Kurztext</th><th title="Zeile geprüft (Einzelprüfung per Klick)">P</th>
              {pruefung && <><th>Korrektur</th><th className="num">geprüft</th><th title="Zeile streichen">Str.</th><th>Prüfvermerk</th></>}
              <th />
            </tr>
          </thead>
          <tbody>
            {blatt.zeilen.map((z, zi) => {
              const e = auswertung.zeilen[z.id];
              const p = positionen.get(z.position);
              const korr = !!z.korrektur?.trim() || z.gestrichen;
              return (
                <tr key={z.id} data-zeile={z.id} onKeyDown={(ev) => {
                  // Alt+K: Korrektur zur Zeile erfassen (Korrekturansatz mit dem Original vorbelegen)
                  if (!ev.altKey || ev.key.toLowerCase() !== 'k' || gesperrt) return;
                  ev.preventDefault();
                  setPruefung(true);
                  setTimeout(() => {
                    const f = document.querySelector<HTMLInputElement>(`tr[data-zeile="${z.id}"] input.korrektur`);
                    if (!f) return;
                    if (!f.value) f.value = z.formel;
                    f.focus(); f.select();
                  }, 0);
                }} className={`${z.hilfe ? 'hilfsansatz' : ''} ${z.gestrichen ? 'gestrichen' : ''} ${hervorheben === z.position ? 'markiert' : ''}`}>
                  <td className="lvt-nr">{zi + 1}</td>
                  <td><input className={`breit mono ${unbekannt(z.position) ? 'fehlerhaft' : ''}`} list="blatt-positionen" disabled={gesperrt} defaultValue={z.position} title={p ? `${p.stichwort} (${p.einheit})` : 'Position nicht im LV'} aria-label={`Position Zeile ${zi + 1}`} onBlur={(ev) => ev.target.value.trim() && zeile(z.id, { position: ev.target.value.trim() })} /></td>
                  <td><input className={`breit mono ${e?.original.fehler ? 'fehlerhaft' : ''} ${korr ? 'durchgestrichen' : ''}`} disabled={gesperrt} defaultValue={z.formel} title={e?.original.fehler} aria-label={`Ansatz Zeile ${zi + 1}`} onBlur={(ev) => zeile(z.id, { formel: ev.target.value })} /></td>
                  <td><input className="breit mono num" disabled={gesperrt} defaultValue={z.faktor ?? ''} placeholder="1" aria-label={`Multiplikator Zeile ${zi + 1}`} onBlur={(ev) => { const f = ev.target.value.trim().replace(/^\*=?\s*/, ''); zeile(z.id, { faktor: f && f !== '1' ? f : undefined }); }} /></td>
                  <td><input className="breit" disabled={gesperrt} defaultValue={z.text ?? ''} aria-label={`Teil / Station Zeile ${zi + 1}`} onBlur={(ev) => zeile(z.id, { text: ev.target.value || undefined })} /></td>
                  {bcLz && <>
                    <td><input className="breit mono" list="bauteile" disabled={gesperrt} defaultValue={z.bauteil ?? ''} placeholder={blatt.bauteil ?? ''} aria-label={`BC Zeile ${zi + 1}`} onBlur={(ev) => zeile(z.id, { bauteil: ev.target.value.trim() || undefined })} /></td>
                    <td><input className="breit mono" list="blatt-lz" disabled={gesperrt} defaultValue={z.lz ?? ''} placeholder={blatt.lz ?? ''} aria-label={`LZ Zeile ${zi + 1}`} onBlur={(ev) => zeile(z.id, { lz: ev.target.value.trim() || undefined })} /></td>
                  </>}
                  <td><input className="breit mono" disabled={gesperrt} defaultValue={z.variable ?? ''} placeholder="–" aria-label={`Variable Zeile ${zi + 1}`} onBlur={(ev) => zeile(z.id, { variable: ev.target.value.trim() || undefined })} /></td>
                  <td className="zentriert"><input type="checkbox" disabled={gesperrt} checked={!!z.hilfe} aria-label={`Hilfsansatz Zeile ${zi + 1}`} onChange={(ev) => zeile(z.id, { hilfe: ev.target.checked || undefined })} /></td>
                  <td className={`num mono ${korr ? 'durchgestrichen muted' : ''}`}>{e?.original.fehler ? <span className="fehlertext" title={e.original.fehler}>Fehler</span> : z.hilfe ? `(${d3(e?.original.wert)})` : d3(e?.original.wert)}</td>
                  <td className="muted">{p?.einheit}</td>
                  <td className="kurztext" title={p?.stichwort}>{p?.stichwort ?? <span className="fehlertext">nicht im LV</span>}</td>
                  <td className="zentriert"><input type="checkbox" disabled={gesperrt} checked={!!z.geprueft || blatt.status === 'geprueft'} aria-label={`Geprüft Zeile ${zi + 1}`} onChange={(ev) => zeile(z.id, { geprueft: ev.target.checked || undefined })} /></td>
                  {pruefung && <>
                    <td><span className="mengen-feld"><input key={z.korrektur ?? ''} className={`breit mono korrektur ${e?.geprueft.fehler ? 'fehlerhaft' : ''}`} disabled={gesperrt} defaultValue={z.korrektur ?? ''} placeholder="–" title={e?.geprueft.fehler} onBlur={(ev) => zeile(z.id, { korrektur: ev.target.value.trim() || undefined, ...(ev.target.value.trim() ? { geprueft: true } : {}) })} />
                      {korr && !gesperrt && <button className="btn tiny" title="Korrektur löschen: Original gilt wieder" aria-label={`Korrektur löschen Zeile ${zi + 1}`} onClick={() => zeile(z.id, { korrektur: undefined, gestrichen: undefined })}>⟲</button>}</span></td>
                    <td className={`num mono ${korr ? 'korrigiert' : ''}`}>{e?.geprueft.fehler ? <span className="fehlertext">Fehler</span> : d3(e?.geprueft.wert)}</td>
                    <td className="zentriert"><input type="checkbox" disabled={gesperrt} checked={!!z.gestrichen} onChange={(ev) => zeile(z.id, { gestrichen: ev.target.checked || undefined, ...(ev.target.checked ? { geprueft: true } : {}) })} /></td>
                    <td><input className="breit" disabled={gesperrt} defaultValue={z.vermerk ?? ''} onBlur={(ev) => zeile(z.id, { vermerk: ev.target.value.trim() || undefined })} /></td>
                  </>}
                  <td>{!gesperrt && <button className="btn tiny danger" title="Zeile löschen" onClick={() => aendern((b) => { b.zeilen = b.zeilen.filter((x) => x.id !== z.id); })}>×</button>}</td>
                </tr>
              );
            })}
            {!gesperrt && (
              <tr className="neue-zeile">
                <td className="lvt-nr">{blatt.zeilen.length + 1}</td>
                <td><input className={`breit mono ${neuPos && unbekannt(neuPos) ? 'fehlerhaft' : ''}`} list="blatt-positionen" value={neuPos} placeholder="Pos." aria-label="Position der neuen Zeile" onChange={(e) => setNeuPos(e.target.value)} /></td>
                <td>
                  <span className="mengen-feld">
                    {tabelle
                      ? (['l', 'b', 't'] as const).slice(0, dims).map((k) => (
                        <input key={k} className="breit mono" value={masse[k] ?? ''} placeholder={{ l: 'Länge', b: 'Breite', t: 'Tiefe' }[k]} aria-label={`${{ l: 'Länge', b: 'Breite', t: 'Tiefe' }[k]} der neuen Zeile`}
                          onChange={(e) => setMasse({ ...masse, [k]: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') hinzu(); }} />
                      ))
                      : <input className="breit mono" value={neuFormel} placeholder="z.B. 2*4,50*0,30" aria-label="Rechenansatz der neuen Zeile" onChange={(e) => setNeuFormel(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') hinzu(); }} />}
                    <button className={`btn tiny ${tabelle ? 'primary' : ''}`} title={`Tabelleneingabe: Maße je Einheit (${einheitNeu || 'EH'})`} onClick={() => setTabelle(!tabelle)}>L×B</button>
                    <button className={`btn tiny ${katalog ? 'primary' : ''}`} title="Formelkatalog (Fixformeln, Vieleck @120)" onClick={() => setKatalog(!katalog)}>ƒ</button>
                  </span>
                </td>
                <td><input className="breit mono num" value={neuFaktor} placeholder="1" title="Multiplikator (ohne Eingabe 1)" aria-label="Multiplikator der neuen Zeile" onChange={(e) => setNeuFaktor(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') hinzu(); }} /></td>
                <td><input className="breit" value={neuText} placeholder="z.B. Feld A" aria-label="Teil / Station der neuen Zeile" onChange={(e) => setNeuText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') hinzu(); }} /></td>
                {bcLz && <>
                  <td><input className="breit mono" list="bauteile" value={neuBc} placeholder={blatt.bauteil ?? ''} aria-label="BC der neuen Zeile" onChange={(e) => setNeuBc(e.target.value)} /></td>
                  <td><input className="breit mono" list="blatt-lz" value={neuLz} placeholder={blatt.lz ?? ''} aria-label="LZ der neuen Zeile" onChange={(e) => setNeuLz(e.target.value)} /></td>
                </>}
                <td colSpan={2} />
                <td colSpan={2}><button className="btn tiny primary" disabled={!neuPos.trim() || !basisAnsatz()} onClick={hinzu}>+ Zeile</button></td>
                <td className="kurztext muted">{positionen.get(neuPos.trim())?.stichwort ?? ''}</td>
                <td colSpan={pruefung ? 6 : 2} />
              </tr>
            )}
          </tbody>
        </table>
        <div className="row ambl-werkzeuge">
          {!gesperrt && <button className="btn tiny" title="Mehrere LV-Positionen ins Blatt übernehmen, wahlweise mit LV-Menge und Faktor" onClick={() => setUebernahme(!uebernahme)}>Positionen übernehmen …</button>}
          <span className="muted small">Enter fügt die Zeile ein · L×B: Tabelleneingabe je Einheit · ƒ: Formelkatalog · Alt+K: Korrektur</span>
        </div>
        <datalist id="blatt-lz">{zeitraeume.map((x) => <option key={x} value={x} />)}</datalist>
        <datalist id="blatt-positionen">{[...positionen].map(([k, p]) => <option key={k} value={k}>{p.stichwort}</option>)}</datalist>
      </div>
      {katalog && <Formelkatalog onEinfuegen={(f) => { setNeuFormel(f); setTabelle(false); setKatalog(false); }} />}
      {uebernahme && !gesperrt && <PositionenUebernahme positionen={positionen} onAbbrechen={() => setUebernahme(false)} onUebernehmen={(keys, mitMenge, faktor) => {
        const f = faktor && faktor !== '1' ? faktor : undefined;
        aendern((b) => {
          if (f && mitMenge) {
            const v = b.zeilen.find((x) => x.variable?.trim().toLowerCase() === 'mgfak');
            if (v) v.formel = f;
            else b.zeilen.unshift({ ...neueBlattZeile(keys[0]!, f, 'Mengenfaktor der Übernahme'), variable: 'MgFak', hilfe: true });
          }
          for (const k of keys) {
            const m = positionen.get(k)?.menge;
            b.zeilen.push(neueBlattZeile(k, mitMenge && m ? (f ? `${m.replace('.', ',')}*MgFak` : m.replace('.', ',')) : '0'));
          }
        });
        meldung(`${keys.length} Position(en) ins Blatt übernommen${f && mitMenge ? ` (Faktor ${f} als Variable MgFak)` : ''}.`);
        setUebernahme(false);
      }} />}
      {auswertung.fehlerhaft && <p className="fehlertext">Fehlerhafte Ansätze zählen nicht zur Summe.</p>}

      <table className="grid blatt-summen">
        <thead><tr><th>Pos.</th><th>Kurztext</th><th className="num">eingereicht</th><th className="num">geprüft</th><th>EH</th></tr></thead>
        <tbody>
          {Object.entries(auswertung.positionen).map(([k, s]) => (
            <tr key={k} className={unbekannt(k) ? 'fehlerhaft' : ''}>
              <td className="mono">{k}</td><td>{positionen.get(k)?.stichwort ?? 'Position nicht im LV'}</td>
              <td className="num">{d3(s.original)}</td><td className={`num ${s.original !== s.geprueft ? 'korrigiert' : ''}`}>{d3(s.geprueft)}</td><td>{positionen.get(k)?.einheit}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <label className="block">Anmerkung<textarea disabled={ro} rows={2} defaultValue={blatt.anmerkung ?? ''} onBlur={(e) => aendern((b) => { b.anmerkung = e.target.value.trim() || undefined; })} /></label>

      <div className="skizzen">
        <div className="row center"><strong>Skizzen</strong>
          {!ro && <label className="btn small">Bild hinzufügen<input type="file" accept="image/*" multiple hidden onChange={(e) => { void skizzeHinzu(e.target.files); e.target.value = ''; }} /></label>}
          {!ro && <button className="btn small" onClick={() => setZeichnen({})}>Skizze zeichnen</button>}
        </div>
        <div className="skizzen-liste">
          {(blatt.skizzen ?? []).map((s) => (
            <figure key={s.id}>
              <a href={s.bild} target="_blank" rel="noreferrer"><img src={s.bild} alt={s.titel ?? 'Skizze'} /></a>
              <figcaption>
                <input disabled={ro} defaultValue={s.titel ?? ''} placeholder="Titel" onBlur={(e) => aendern((b) => { const t = b.skizzen?.find((x) => x.id === s.id); if (t) t.titel = e.target.value.trim() || undefined; })} />
                {!ro && s.zeichnung && <button className="btn tiny" title="Zeichnung bearbeiten" onClick={() => setZeichnen({ id: s.id })}>✎</button>}
                {!ro && <button className="btn tiny danger" onClick={() => aendern((b) => { b.skizzen = b.skizzen?.filter((x) => x.id !== s.id); })}>×</button>}
              </figcaption>
            </figure>
          ))}
          {!blatt.skizzen?.length && <span className="muted small">Keine Skizzen. Fotos, Pläne und gezeichnete Skizzen werden im Blatt gespeichert und im PDF mitgedruckt.</span>}
        </div>
      </div>
      {zeichnen && (() => {
        const s = zeichnen.id ? blatt.skizzen?.find((x) => x.id === zeichnen.id) : undefined;
        return <SkizzenEditor titel={s?.titel} zeichnung={s?.zeichnung} onClose={() => setZeichnen(null)} onSpeichern={(z, t) => void zeichnungSpeichern(z, t)} />;
      })()}
    </div>
  );
}

/** Mehrere LV-Positionen ins Aufmaßblatt übernehmen (Mehrfachauswahl), optional mit LV-Menge × Faktor */
function PositionenUebernahme({ positionen, onUebernehmen, onAbbrechen }: {
  positionen: Map<string, { stichwort: string; einheit: string; menge?: string }>;
  onUebernehmen: (keys: string[], mitMenge: boolean, faktor?: string) => void;
  onAbbrechen: () => void;
}) {
  const [filter, setFilter] = useState('');
  const [wahl, setWahl] = useState<Set<string>>(new Set());
  const [mitMenge, setMitMenge] = useState(true);
  const [faktor, setFaktor] = useState('1');
  const f = filter.trim().toLowerCase();
  const liste = [...positionen].filter(([k, p]) => !f || k.toLowerCase().startsWith(f) || p.stichwort.toLowerCase().includes(f)).slice(0, 400);
  return (
    <div className="ambl-uebernahme">
      <div className="row center">
        <input placeholder="Suchen: Nummer oder Text" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Position suchen" />
        <button className="btn tiny" onClick={() => setWahl(new Set([...wahl, ...liste.map(([k]) => k)]))}>alle angezeigten</button>
        <label className="inline small"><input type="checkbox" checked={mitMenge} onChange={(e) => setMitMenge(e.target.checked)} /> mit LV-Menge</label>
        <label className="inline small">Faktor<input className="w4 num" value={faktor} aria-label="Faktor" onChange={(e) => setFaktor(e.target.value)} /></label>
        <span className="spacer" />
        <button className="btn tiny primary" disabled={!wahl.size} onClick={() => onUebernehmen([...positionen.keys()].filter((k) => wahl.has(k)), mitMenge, faktor.trim() || undefined)}>{wahl.size} übernehmen</button>
        <button className="btn tiny" onClick={onAbbrechen}>Abbrechen</button>
      </div>
      <div className="ambl-uebernahme-liste">
        <table className="grid kompakt">
          <tbody>{liste.map(([k, p]) => (
            <tr key={k} className={wahl.has(k) ? 'selected' : ''} onClick={() => { const n = new Set(wahl); if (n.has(k)) n.delete(k); else n.add(k); setWahl(n); }}>
              <td><input type="checkbox" readOnly checked={wahl.has(k)} aria-label={`${k} wählen`} /></td><td className="mono">{k}</td><td>{p.stichwort}</td><td className="num">{formatDecimal(p.menge, 3)}</td><td>{p.einheit}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}

function Formelkatalog({ onEinfuegen }: { onEinfuegen: (ansatz: string) => void }) {
  const [id, setId] = useState(FORMELKATALOG[0]!.id);
  const [werte, setWerte] = useState<Record<string, string>>({});
  const f = FORMELKATALOG.find((x) => x.id === id)!;
  let ansatz = '';
  let fehler = '';
  try { ansatz = katalogAnsatz(f, werte); } catch (e) { fehler = (e as Error).message; }
  const gruppen = [...new Set(FORMELKATALOG.map((x) => x.gruppe))];
  return (
    <div className="formelkatalog">
      <select value={id} onChange={(e) => { setId(e.target.value); setWerte({}); }} aria-label="Formel">
        {gruppen.map((g) => <optgroup key={g} label={g}>{FORMELKATALOG.filter((x) => x.gruppe === g).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>)}
      </select>
      {f.parameter.map((p) => (
        <label key={p.name} className="inline small">{p.text}
          <input className={`${p.name === 'punkte' ? 'w24' : 'w6'} mono`} placeholder={p.name === 'punkte' ? '0/0; 4/0; 4/3; 0/3' : undefined} value={werte[p.name] ?? ''} onChange={(e) => setWerte({ ...werte, [p.name]: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter' && ansatz) onEinfuegen(ansatz); }} />
        </label>
      ))}
      <span className="mono small">{ansatz || <span className="muted">{fehler}</span>}</span>
      <button className="btn tiny primary" disabled={!ansatz} onClick={() => onEinfuegen(ansatz)}>Übernehmen</button>
    </div>
  );
}

/** Mengenvergleich Auftrag – Prognose – Aufmaß – abgerechnet */
export function Mengenvergleich({ lv }: { lv: Leistungsverzeichnis }) {
  const [schwelle, setSchwelle] = useState('20');
  const [nurUeber, setNurUeber] = useState(false);
  const [nurMitMengen, setNurMitMengen] = useState(true);
  const v = useMemo(() => mengenvergleich(lv, { schwelleProzent: zahlFeld(schwelle) ?? '20' }), [lv, schwelle]);
  const zeilen = v.zeilen.filter((z) => (!nurUeber || z.ueberSchwelle) && (!nurMitMengen || z.aufmass !== undefined || z.abgerechnet !== undefined));
  const s = useMemo(() => summenblatt(lv, { mitAbgrenzung: true }), [lv]);
  return (
    <div>
      <div className="row center">
        <label className="inline small">Schwellenwert %<input className="num w4" value={schwelle} onChange={(e) => setSchwelle(e.target.value)} /></label>
        <label className="inline small"><input type="checkbox" checked={nurUeber} onChange={(e) => setNurUeber(e.target.checked)} /> nur über Schwelle</label>
        <label className="inline small"><input type="checkbox" checked={nurMitMengen} onChange={(e) => setNurMitMengen(e.target.checked)} /> nur Positionen mit Aufmaß oder Abrechnung</label>
        <span className="spacer" />
        <span className="small">Mehrkosten <strong>{d2(v.mehrkosten)} €</strong> · Minderkosten <strong>{d2(v.minderkosten)} €</strong></span>
        <a className="btn small" href={api.exportUrl(lv.id, 'mengenvergleich-xlsx', `?schwelle=${zahlFeld(schwelle) ?? '20'}`)}>Excel</a>
      </div>
      <p className="muted small">Aufmaß = geprüfte Mengen aller Aufmaßblätter einschließlich Abgrenzung ({s.blaetter.length} Blätter); ohne Blätter gilt die zuletzt abgerechnete Menge. Markiert sind Mengenänderungen über dem Schwellenwert, etwa als Hinweis auf eine mögliche Preisanpassung.</p>
      <div className="table-wrap ab-wrap">
        <table className="grid">
          <thead><tr><th>Pos.-Nr.</th><th>Kurztext</th><th>EH</th><th className="num">EP</th><th className="num">Auftrag</th><th className="num">Prognose</th><th className="num">Aufmaß</th><th className="num">abgerechnet</th><th className="num">Differenz</th><th className="num">%</th><th className="num">Mehr-/Minderkosten</th></tr></thead>
          <tbody>
            {zeilen.map((z) => (
              <tr key={z.key} className={z.ueberSchwelle ? 'ueber' : ''}>
                <td className="mono">{z.key}</td><td>{z.stichwort}</td><td>{z.einheit}</td><td className="num">{d2(z.ep)}</td>
                <td className="num">{d3(z.auftrag)}</td><td className="num muted">{d3(z.prognose)}</td><td className="num">{d3(z.aufmass)}</td><td className="num">{d3(z.abgerechnet)}</td>
                <td className="num">{d3(z.differenz)}</td><td className="num">{d2(z.differenzProzent)}</td><td className="num">{d2(z.differenzBetrag)}</td>
              </tr>
            ))}
            {!zeilen.length && <tr><td colSpan={11} className="muted">Keine Positionen für diese Auswahl.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Offene Mengen aus dem Bautagebuch des Projekts zur Übernahme in das Blatt */
function BautagebuchMengen({ lv, projektId, onUebernehmen }: { lv: Leistungsverzeichnis; projektId: string; onUebernehmen: (m: OffeneBautagebuchMenge[]) => void }) {
  const [tb, setTb] = useState<Bautagebuch | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [wahl, setWahl] = useState<Set<string>>(new Set());
  useEffect(() => { api.projekt(projektId).then((p) => setTb((p.bautagebuch as Bautagebuch | undefined) ?? { eintraege: [] })).catch((e) => setFehler(e.message)); }, [projektId]);
  const offen = useMemo(() => bautagebuchMengenOffen(tb ?? undefined, lv), [tb, lv]);
  useEffect(() => { setWahl(new Set(offen.map((m) => m.id))); }, [offen]);
  if (fehler) return <div className="error small">{fehler}</div>;
  if (!tb) return <p className="muted small">Lade Bautagebuch …</p>;
  return (
    <div className="btb-mengen">
      {!offen.length ? <p className="muted small">Keine offenen Mengen zu diesem LV im Bautagebuch (Bautagebuch → Tag → Ausgeführte Mengen).</p> : (
        <>
          <table className="grid kompakt">
            <thead><tr><th /><th>Datum</th><th>Pos.-Nr.</th><th>Menge / Ansatz</th><th>Text</th></tr></thead>
            <tbody>
              {offen.map((m) => (
                <tr key={m.id}>
                  <td><input type="checkbox" checked={wahl.has(m.id)} onChange={(e) => { const n = new Set(wahl); if (e.target.checked) n.add(m.id); else n.delete(m.id); setWahl(n); }} aria-label={`Übernehmen ${m.position} ${m.datum}`} /></td>
                  <td>{m.datum.split('-').reverse().join('.')}</td><td className="mono">{m.position}</td><td className="mono">{m.menge}</td><td>{m.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="btn small primary" disabled={!wahl.size} onClick={() => onUebernehmen(offen.filter((m) => wahl.has(m.id)))}>{wahl.size} Mengen ins Blatt übernehmen</button>
        </>
      )}
    </div>
  );
}
