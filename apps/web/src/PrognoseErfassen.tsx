import { useEffect, useMemo, useRef, useState } from 'react';
import { useSpaltenbreiten } from './spaltenbreiten';
import { FensterMenue } from './Aufgabenleiste';
import {
  allePositionen, formatDecimal, kurztextVon, normalizeDecimal, positionsSchluessel, prognoseAlsLvMenge, prognoseAusAbrechnung, prognoseAusLv, prognoseBerechnen,
  prognoseSetzen, prognoseVon, rechnungsMenge, summenblatt, type Leistungsverzeichnis, type Position, type PrognoseNr, type PrognoseQuelle,
} from '@ausschreibung/core';
import { api, type LvSummary } from './api';

/**
 * „Prognosemengen erfassen“: nur Positionen, Kopf mit der aktuellen Position (Nummer, Kurztext, LV-Menge, Einheit,
 * Lohn, Sonstiges, Einheitspreis) und eine Spalte „Prog.Mg“ zum schnellen Eintippen; Enter springt zur nächsten Zeile.
 * Es gibt vier Prognosemengen je Position; die aktive Spalte (Prognose 1–4) wird in der Werkzeugleiste gewählt.
 */
const SPALTE = 'prognose.spalte';
const zahl = (v: string) => normalizeDecimal(v.trim().replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
const d = (v: string | undefined, n = 2) => (v === undefined ? '' : formatDecimal(v, n));
const lvName = (x: LvSummary) => [x.lvCode, x.lvBezeichnung, x.vorhaben && `(${x.vorhaben})`].filter(Boolean).join(' ') || x.id;

type Props = {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  meldung: (text: string, fehler?: boolean) => void;
};

export function PrognoseErfassen({ lv, schreibrecht, mutate, meldung }: Props) {
  const zeilen = useMemo(() => [...allePositionen(lv)].filter((k) => k.pos.einheit !== undefined)
    .map((k) => ({ id: k.pos.id, nr: positionsSchluessel(k.nr, k.pos.mfv), pos: k.pos })), [lv]);
  const [akt, setAkt] = useState(0);
  const [suche, setSuche] = useState('');
  const [menue, setMenue] = useState(false);
  const [dialog, setDialog] = useState<null | 'faktor' | 'lv' | 'original' | 'geprueft'>(null);
  const [spalte, setSpalteRoh] = useState<PrognoseNr>(() => { const n = Number(localStorage.getItem(SPALTE)); return n >= 1 && n <= 4 ? n as PrognoseNr : 1; });
  const setSpalte = (n: PrognoseNr) => { setSpalteRoh(n); localStorage.setItem(SPALTE, String(n)); };
  const pm = (p: Position) => prognoseVon(p, spalte);
  const hatAufmass = !!lv.abrechnung?.aufmassblaetter?.length;
  const box = useRef<HTMLDivElement>(null);
  useSpaltenbreiten(box, 'prognose');
  const z = zeilen[Math.min(akt, zeilen.length - 1)];

  const geheZu = (i: number, fokus = true) => {
    const n = Math.max(0, Math.min(zeilen.length - 1, i));
    setAkt(n);
    requestAnimationFrame(() => {
      const tr = box.current?.querySelector<HTMLTableRowElement>(`tr[data-zeile="${n}"]`);
      tr?.scrollIntoView({ block: 'nearest' });
      if (fokus) tr?.querySelector<HTMLInputElement>('input')?.focus();
    });
  };
  const setzen = (id: string, v: string) => {
    const n = v.trim() ? zahl(v) : undefined;
    if (v.trim() && n === undefined) { meldung(`„${v}“ ist keine gültige Zahl.`, true); return; }
    mutate((dr) => { for (const k of allePositionen(dr)) if (k.pos.id === id) prognoseSetzen(k.pos, spalte, n); });
  };
  const suchen = () => {
    const q = suche.trim().toLowerCase();
    if (!q) return;
    const start = akt + 1;
    for (let j = 0; j < zeilen.length; j++) {
      const i = (start + j) % zeilen.length;
      const x = zeilen[i]!;
      if (`${x.nr} ${kurztextVon(x.pos)}`.toLowerCase().includes(q)) { geheZu(i); return; }
    }
    meldung(`„${suche}“ nicht gefunden.`, true);
  };
  useEffect(() => { if (akt >= zeilen.length && zeilen.length) setAkt(zeilen.length - 1); }, [zeilen.length, akt]);

  const uebernehmen = (art: 'lv' | 'leeren' | 'alsLv') => {
    setMenue(false);
    if (art === 'lv') { let n = 0; mutate((dr) => { n = prognoseBerechnen(dr, { faktor: '1', spalte }); }); meldung(`${n} LV-Mengen als Prognose ${spalte} übernommen.`); }
    if (art === 'leeren') { if (!confirm(`Alle Mengen der Spalte Prognose ${spalte} löschen?`)) return; mutate((dr) => { for (const k of allePositionen(dr)) prognoseSetzen(k.pos, spalte, undefined); }); meldung(`Prognose ${spalte} gelöscht.`); }
    if (art === 'alsLv') {
      if (!confirm(`Prognose ${spalte} als LV-Mengen übernehmen? Die bisherigen LV-Mengen werden überschrieben.`)) return;
      let r: ReturnType<typeof prognoseAlsLvMenge> | undefined;
      mutate((dr) => { r = prognoseAlsLvMenge(dr, spalte); });
      meldung(`${r!.geaendert} LV-Mengen geändert${r!.mitMengenermittlung.length ? `; ${r!.mitMengenermittlung.length} Positionen mit Mengenberechnung blieben unverändert` : ''}.`);
    }
  };

  const summe = useMemo(() => zeilen.reduce((s, x) => {
    const m = prognoseVon(x.pos, spalte) ?? x.pos.menge, ep = x.pos.einheitspreis;
    return m && ep ? s + Number(m) * Number(ep) : s;
  }, 0), [zeilen, spalte]);

  const befehl = (id: string) => () => window.dispatchEvent(new CustomEvent('lveditor:befehl', { detail: id }));
  const fensterMenues = [
    { titel: 'Bearbeiten', punkte: [
      { text: 'Position suchen', kurz: 'F2', onClick: () => document.querySelector<HTMLInputElement>('.prognose-erfassen input[aria-label*="uche"], .prognose-erfassen .ausschr-suche')?.focus() },
      { text: 'Erste Position', trenner: true, onClick: () => geheZu(0) },
      { text: 'Vorige Position', onClick: () => geheZu(akt - 1) },
      { text: 'Nächste Position', onClick: () => geheZu(akt + 1) },
      { text: 'Letzte Position', onClick: () => geheZu(zeilen.length - 1) },
      { text: 'Rückgängig', kurz: 'Strg+Z', trenner: true, gesperrt: !schreibrecht, onClick: befehl('rueckgaengig') },
      { text: 'Wiederherstellen', kurz: 'Strg+Y', gesperrt: !schreibrecht, onClick: befehl('wiederherstellen') },
    ] },
    { titel: 'Übernehmen', punkte: [
      { text: 'LV-Mengen als Prognosemengen', gesperrt: !schreibrecht, onClick: () => uebernehmen('lv') },
      { text: 'LV-Mengen mit Faktor …', gesperrt: !schreibrecht, onClick: () => setDialog('faktor') },
      { text: 'Aus anderem LV …', gesperrt: !schreibrecht, onClick: () => setDialog('lv') },
      { text: 'Abrechnungsmengen original …', trenner: true, gesperrt: !schreibrecht || !hatAufmass, onClick: () => setDialog('original') },
      { text: 'Abrechnungsmengen geprüft …', gesperrt: !schreibrecht || !hatAufmass, onClick: () => setDialog('geprueft') },
      { text: 'Prognosemengen als LV-Mengen', trenner: true, gesperrt: !schreibrecht, onClick: () => uebernehmen('alsLv') },
      { text: 'Prognosemengen löschen', gesperrt: !schreibrecht, onClick: () => uebernehmen('leeren') },
    ] },
    { titel: '?', punkte: [
      { text: 'Prognosemengen erfassen', onClick: () => meldung('Prognosemengen sind die erwarteten Mengen für Preisspiegel und Kostenprognose. Je Position gibt es vier Prognosemengen; die aktive Spalte wählen Sie in der Werkzeugleiste. Eingabe in der Spalte Prog.Mg, Übernehmen-Menü für Sammelfunktionen.') },
    ] },
  ];

  return (
    <>
    <FensterMenue menues={fensterMenues} />
    <main className="prognose-erfassen">
      <div className="ausschr-werkzeug">
        <span className="trenner" />
        <input className="ausschr-suche" value={suche} onChange={(e) => setSuche(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && suchen()} placeholder="Suchen: Nummer oder Text" aria-label="Position suchen" />
        <span className="trenner" />
        <button className="btn tiny" title="Erste Position" onClick={() => geheZu(0)}>⏮</button>
        <button className="btn tiny" title="Vorige Position" onClick={() => geheZu(akt - 1)}>◀</button>
        <span className="muted small prog-zaehler">{zeilen.length ? `${akt + 1}/${zeilen.length}` : '0/0'}</span>
        <button className="btn tiny" title="Nächste Position" onClick={() => geheZu(akt + 1)}>▶</button>
        <button className="btn tiny" title="Letzte Position" onClick={() => geheZu(zeilen.length - 1)}>⏭</button>
        <span className="trenner" />
        <select className="prog-spalte" aria-label="Aktive Prognosespalte" title="Aktive Prognosemenge" value={spalte} onChange={(e) => setSpalte(Number(e.target.value) as PrognoseNr)}>
          {([1, 2, 3, 4] as const).map((n) => <option key={n} value={n}>Prognose {n}</option>)}
        </select>
        <span className="muted small prog-summe">Prognosesumme netto <strong>{formatDecimal(summe.toFixed(2), 2)}</strong></span>
      </div>
      {z && (
        <div className="prog-kopf">
          <div className="zeile">
            <span className="feld mono w-nr">{z.nr}</span>
            <span className="feld breit">{kurztextVon(z.pos)}</span>
            <span className="feld num w-betrag" title="LV-Menge">{d(z.pos.menge, 2)}</span>
            <span className="feld w-eh">{z.pos.einheit}</span>
          </div>
          <div className="zeile">
            <span className="w-nr" />
            <span className="feld num w-betrag" title="Lohn">{d(z.pos.preisanteilLohn)}</span>
            <span className="feld num w-betrag" title="Sonstiges">{d(z.pos.preisanteilSonstiges)}</span>
            <span className="breit" />
            <span className="feld num w-betrag" title="Einheitspreis">{d(z.pos.einheitspreis)}</span>
            <span className="w-eh" />
          </div>
        </div>
      )}
      <div className="lvt-box" ref={box}>
        <table className="lvt prog-tabelle">
          <thead><tr><th className="lvt-nr" /><th className="lvt-posnr">Pos.Nr.</th><th>Kurztext</th><th className="num">{spalte === 1 ? 'Prog.Mg' : `Prog.Mg ${spalte}`}</th></tr></thead>
          <tbody>
            {zeilen.map((x, i) => (
              <tr key={x.id} data-zeile={i} className={i === akt ? 'aktiv' : ''} onClick={() => setAkt(i)}>
                <td className="lvt-nr">{i + 1}</td>
                <td className="lvt-posnr mono">{x.nr}</td>
                <td className="lvt-kurz">{kurztextVon(x.pos)}</td>
                <td className="num prog-zelle">
                  <input key={`${x.id}:${spalte}:${pm(x.pos) ?? ''}`} defaultValue={d(pm(x.pos), 3)} disabled={!schreibrecht} aria-label={`Prognosemenge ${x.nr}`}
                    onFocus={(e) => { setAkt(i); e.currentTarget.select(); }}
                    onBlur={(e) => { if (e.target.value !== d(pm(x.pos), 3)) setzen(x.id, e.target.value); }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); e.currentTarget.blur(); geheZu(i + 1); }
                      else if (e.key === 'ArrowUp') { e.preventDefault(); e.currentTarget.blur(); geheZu(i - 1); }
                      else if (e.key === 'Escape') { e.currentTarget.value = d(pm(x.pos), 3); e.currentTarget.blur(); }
                    }} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!zeilen.length && <p className="pad muted">Das LV enthält noch keine Positionen.</p>}
      </div>
      {dialog && <PrognoseUebernahmeDialog art={dialog} spalte={spalte} lv={lv} mutate={mutate} meldung={meldung} onClose={() => setDialog(null)} />}
    </main>
    </>
  );
}

function PrognoseUebernahmeDialog({ art, spalte, lv, mutate, meldung, onClose }: Omit<Props, 'schreibrecht'> & { art: 'faktor' | 'lv' | 'original' | 'geprueft'; spalte: PrognoseNr; onClose: () => void }) {
  const [von, setVon] = useState('');
  const [bis, setBis] = useState('');
  const [faktor, setFaktor] = useState('1,10');
  const [nurLeere, setNurLeere] = useState(art !== 'original' && art !== 'geprueft');
  const [liste, setListe] = useState<LvSummary[]>([]);
  const [quelle, setQuelle] = useState('');
  const [aus, setAus] = useState<PrognoseQuelle>('abgerechnet');
  useEffect(() => { if (art === 'lv') api.list().then((l) => setListe(l.filter((x) => x.id !== lv.id && x.art !== 'leistungsbuch'))).catch(() => setListe([])); }, [art, lv.id]);
  const los = async () => {
    try {
      if (art === 'faktor') {
        const f = zahl(faktor);
        if (!f) return;
        let n = 0;
        mutate((dr) => { n = prognoseBerechnen(dr, { faktor: f, nurLeere, spalte }); });
        meldung(`${n} Mengen in Prognose ${spalte} berechnet (LV-Menge × ${faktor}).`);
      } else if (art === 'original' || art === 'geprueft') {
        const mengen = new Map(summenblatt(lv).zeilen.map((z) => [z.key, z]));
        let r = { uebernommen: 0, ohneAufmass: 0 };
        mutate((dr) => { r = prognoseAusAbrechnung(dr, mengen, { art, spalte, von, bis, nurLeere }); });
        meldung(`${r.uebernommen} ${art === 'original' ? 'Original-' : 'geprüfte '}Abrechnungsmengen in Prognose ${spalte} übernommen${r.ohneAufmass ? `; ${r.ohneAufmass} Positionen im Bereich ohne Aufmaß blieben unverändert` : ''}.`);
      } else {
        const q = (await api.get(quelle)).lv;
        const letzte = [...(q.abrechnung?.rechnungen ?? [])].sort((a, b) => b.nr - a.nr)[0];
        if (aus === 'abgerechnet' && !letzte) { meldung('Das gewählte LV hat keine Rechnung.', true); return; }
        let r = { uebernommen: 0, nichtGefunden: [] as string[] };
        mutate((dr) => { r = prognoseAusLv(dr, q, { aus, nurLeere, spalte, mengeAus: (k) => (letzte ? rechnungsMenge(letzte, k, q) : undefined) }); });
        meldung(`${r.uebernommen} Prognosemengen übernommen${r.nichtGefunden.length ? `, ${r.nichtGefunden.length} Positionen dort nicht vorhanden` : ''}.`);
      }
      onClose();
    } catch (e) { meldung((e as Error).message, true); }
  };
  const titel = art === 'faktor' ? `Prognose ${spalte} aus LV-Mengen` : art === 'lv' ? `Prognose ${spalte} aus anderem LV`
    : `${art === 'original' ? 'Original-' : 'Geprüfte '}Abrechnungsmengen in Prognose ${spalte} übernehmen`;
  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal druck-dialog klein" role="dialog" aria-label={titel}>
        <header><strong>{titel}</strong></header>
        <div className="pad stack">
          {art === 'original' || art === 'geprueft' ? <>
            <p className="muted small">Summe der {art === 'original' ? 'eingereichten (Original-)' : 'geprüften'} Mengen aller Aufmaßblätter je Position. Leere Grenzen = ganzes LV.</p>
            <div className="row">
              <label>Position von<input className="mono" aria-label="Position von" value={von} onChange={(e) => setVon(e.target.value)} placeholder="z.B. 0301" /></label>
              <label>bis<input className="mono" aria-label="Position bis" value={bis} onChange={(e) => setBis(e.target.value)} placeholder="z.B. 0302" /></label>
            </div>
          </> : art === 'faktor' ? <label>Faktor (LV-Menge × …)<input className="num" value={faktor} onChange={(e) => setFaktor(e.target.value)} /></label> : <>
            <label>Leistungsverzeichnis<select value={quelle} onChange={(e) => setQuelle(e.target.value)}>
              <option value="">– LV wählen –</option>
              {liste.map((x) => <option key={x.id} value={x.id}>{lvName(x)}</option>)}
            </select></label>
            <label>Übernehmen<select value={aus} onChange={(e) => setAus(e.target.value as PrognoseQuelle)}>
              <option value="abgerechnet">abgerechnete Mengen (letzte Rechnung)</option><option value="prognose">Prognosemengen</option><option value="menge">LV-Mengen</option>
            </select></label>
          </>}
          <label className="inline"><input type="checkbox" checked={nurLeere} onChange={(e) => setNurLeere(e.target.checked)} /> nur Positionen ohne Prognose {spalte}</label>
        </div>
        <footer className="row end">
          <button className="btn" onClick={onClose}>Abbrechen</button>
          <button className="btn primary" disabled={art === 'lv' && !quelle} onClick={() => void los()}>Übernehmen</button>
        </footer>
      </div>
    </div>
  );
}
