import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addFolgeposition,
  addLeistungsgruppe,
  addPosition,
  addUnterleistungsgruppe,
  allePositionen,
  findPosition,
  formatDecimal,
  fromPlainText,
  lgSumme,
  normalizeDecimal,
  positionsbetrag,
  removePosition,
  toPlainText,
  ulgSumme,
  zaehltZurSumme,
  zusammenstellung,
  type Leistungsverzeichnis,
  type Position,
} from '@ausschreibung/core';
import { api, ApiError, VERBINDUNG, type LvEvent } from './api';
import { RichTextView } from './RichTextView';
import { darfBearbeiten, useBenutzer } from './App';
import { LeistungsbuchDialog } from './LeistungsbuchDialog';

type Auswahl = { lg?: string; ulg?: string };

const PZ_KURZ: Record<string, string> = { normalposition: '', eventualposition: 'E', wahlposition: 'W', grundposition: 'G' };

export function LvEditor({ id, onClose, onOpen }: { id: string; onClose: () => void; onOpen: (id: string) => void }) {
  const benutzer = useBenutzer();
  const [lv, setLv] = useState<Leistungsverzeichnis | null>(null);
  const [anwesend, setAnwesend] = useState<{ verbindung: string; name: string }[]>([]);
  const [fremdGespeichert, setFremdGespeichert] = useState<{ von?: string; version: number } | null>(null);
  const [lbDialog, setLbDialog] = useState(false);
  const [version, setVersion] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [meldung, setMeldung] = useState<{ text: string; fehler?: boolean } | null>(null);
  const [auswahl, setAuswahl] = useState<Auswahl>({});
  const [posId, setPosId] = useState<string | null>(null);
  const [ansicht, setAnsicht] = useState<'lv' | 'kenndaten' | 'zusammenstellung'>('lv');
  const [suche, setSuche] = useState('');

  const neuLaden = useCallback(async () => {
    const s = await api.get(id);
    setLv(s.lv);
    setVersion(s.version);
    setDirty(false);
    setFremdGespeichert(null);
  }, [id]);

  useEffect(() => {
    neuLaden().catch((e) => setMeldung({ text: e.message, fehler: true }));
  }, [neuLaden]);

  // Live: Anwesenheit und Speichern durch andere
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const versionRef = useRef(version);
  versionRef.current = version;
  useEffect(() => {
    const es = api.events(id);
    es.onmessage = (m) => {
      const ev = JSON.parse(m.data) as LvEvent;
      if (ev.typ === 'anwesend') setAnwesend(ev.teilnehmer.filter((t) => t.verbindung !== VERBINDUNG));
      else if (ev.typ === 'gespeichert' && ev.verbindung !== VERBINDUNG && ev.version > versionRef.current) {
        if (!dirtyRef.current) {
          neuLaden().then(() => setMeldung({ text: `${ev.von ?? 'Jemand'} hat das LV gespeichert – aktualisiert.` }));
        } else setFremdGespeichert({ von: ev.von, version: ev.version });
      } else if (ev.typ === 'geloescht') setMeldung({ text: `${ev.von ?? 'Jemand'} hat dieses LV gelöscht.`, fehler: true });
    };
    return () => es.close();
  }, [id, neuLaden]);

  /** Änderung auf einer Kopie ausführen (unveränderliche Zustände für React). */
  const mutate = useCallback((fn: (draft: Leistungsverzeichnis) => void) => {
    setLv((cur) => {
      if (!cur) return cur;
      const draft = structuredClone(cur);
      fn(draft);
      return draft;
    });
    setDirty(true);
  }, []);

  const speichern = useCallback(async () => {
    if (!lv) return;
    try {
      const s = await api.save(lv, version);
      setVersion(s.version);
      setDirty(false);
      setMeldung({ text: 'Gespeichert' });
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setFremdGespeichert({ version: Number(e.body.version) });
      setMeldung({ text: (e as Error).message, fehler: true });
    }
  }, [lv, version]);
  const schreibrecht = darfBearbeiten(benutzer);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); speichern(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [speichern]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const zeilen = useMemo(() => {
    if (!lv) return [];
    const q = suche.trim().toLowerCase();
    return [...allePositionen(lv)].filter((k) => {
      if (auswahl.ulg && k.ulg.id !== auswahl.ulg) return false;
      if (auswahl.lg && k.lg.id !== auswahl.lg) return false;
      if (q) {
        const hay = `${k.nr} ${k.pos.stichwort ?? ''} ${k.pos.stichwortKurz ?? ''} ${toPlainText(k.pos.langtext)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [lv, auswahl, suche]);

  if (!lv) return <div className="start-main">{meldung ? <div className="error">{meldung.text}</div> : 'Lade …'}</div>;

  const aktuell = posId ? findPosition(lv, posId) : undefined;
  const zs = zusammenstellung(lv);
  const exp = (f: 'onlv' | 'xlsx' | 'pdf', q = '') => {
    if (dirty) setMeldung({ text: 'Hinweis: Export verwendet den zuletzt gespeicherten Stand.', fehler: true });
    window.open(api.exportUrl(lv.id, f, q), '_blank');
  };

  const updatePos = (patch: Partial<Position>) => posId && mutate((d) => { const k = findPosition(d, posId); if (k) Object.assign(k.pos, patch); });

  const ulgAktiv = auswahl.ulg ? lv.leistungsgruppen.flatMap((l) => l.ulgs).find((u) => u.id === auswahl.ulg) : undefined;

  return (
    <div className="editor">
      <header className="topbar">
        <button className="btn small" onClick={() => { if (!dirty || confirm('Ungespeicherte Änderungen verwerfen?')) onClose(); }}>← Übersicht</button>
        <strong>{lv.kenndaten.lvCode} {lv.kenndaten.lvBezeichnung}</strong>
        <span className="muted">{lv.kenndaten.vorhaben}</span>
        <span className="spacer" />
        <nav className="tabs">
          <button className={ansicht === 'lv' ? 'active' : ''} onClick={() => setAnsicht('lv')}>LV</button>
          <button className={ansicht === 'kenndaten' ? 'active' : ''} onClick={() => setAnsicht('kenndaten')}>Projektdaten</button>
          <button className={ansicht === 'zusammenstellung' ? 'active' : ''} onClick={() => setAnsicht('zusammenstellung')}>Zusammenstellung</button>
        </nav>
        <span className="spacer" />
        {anwesend.length > 0 && (
          <span className="presence" title="Hat dieses LV ebenfalls geöffnet">
            {[...new Map(anwesend.map((a) => [a.name, a])).values()].map((a) => <span key={a.verbindung} className="chip">{a.name}</span>)}
          </span>
        )}
        {schreibrecht ? (
          <button className={`btn ${dirty ? 'primary' : ''}`} onClick={speichern} title="Strg+S">{dirty ? 'Speichern*' : 'Gespeichert'}</button>
        ) : (
          <span className="badge">nur Lesen</span>
        )}
        <div className="dropdown">
          <button className="btn">Export ▾</button>
          <div className="menu">
            <button onClick={() => exp('onlv')}>ONLV (ÖNORM A 2063)</button>
            <button onClick={() => exp('xlsx')}>Excel (XLSX)</button>
            <button onClick={() => exp('pdf')}>PDF Langtext</button>
            <button onClick={() => exp('pdf', '?kurz=1')}>PDF Kurztext</button>
            <button onClick={() => exp('pdf', '?preise=1')}>PDF mit Preisen</button>
          </div>
        </div>
      </header>
      {meldung && <div className={meldung.fehler ? 'error banner' : 'ok banner'} onClick={() => setMeldung(null)}>{meldung.text}</div>}
      {fremdGespeichert && (
        <div className="warn">
          {fremdGespeichert.von ?? 'Jemand anderer'} hat eine neuere Version gespeichert (Version {fremdGespeichert.version}). Ihre ungespeicherten Änderungen können so nicht gespeichert werden.
          <button className="btn small" onClick={() => { if (confirm('Eigene Änderungen verwerfen und neu laden?')) neuLaden(); }}>Neu laden</button>
          <button className="btn small" onClick={() => exp('onlv')}>Eigenen Stand sichern? Erst ONLV exportieren</button>
        </div>
      )}
      {lbDialog && (
        <LeistungsbuchDialog
          lv={lv}
          onClose={() => setLbDialog(false)}
          onUebernehmen={async (lbId, auswahl) => {
            let v = version;
            if (dirty) { const s = await api.save(lv, version); v = s.version; }
            const r = await api.uebernahme(lv.id, lbId, auswahl, v);
            setLv(r.lv); setVersion(r.version); setDirty(false);
            setMeldung({ text: `${r.ergebnis.neuePositionen.length} Position(en) übernommen${r.ergebnis.bereitsVorhanden.length ? `, ${r.ergebnis.bereitsVorhanden.length} waren bereits vorhanden` : ''}. Bitte Mengen eintragen.` });
            setLbDialog(false);
          }}
        />
      )}

      {ansicht === 'kenndaten' && <fieldset className="plain" disabled={!schreibrecht}><Kenndaten lv={lv} mutate={mutate} /></fieldset>}
      {ansicht === 'zusammenstellung' && (
        <main className="pad">
          <table className="grid narrow">
            <thead><tr><th>LG</th><th>Bezeichnung</th><th className="num">Summe EUR</th></tr></thead>
            <tbody>
              {zs.leistungsgruppen.map((l) => <tr key={l.nr}><td>{l.nr}</td><td>{l.ueberschrift}</td><td className="num">{formatDecimal(l.summe)}</td></tr>)}
              <tr className="sum"><td /><td>Leistungssumme</td><td className="num">{formatDecimal(zs.leistungssumme)}</td></tr>
              <tr><td /><td>Umsatzsteuer {zs.ustProzent} %</td><td className="num">{formatDecimal(zs.ust)}</td></tr>
              <tr className="sum"><td /><td>Angebotspreis brutto</td><td className="num">{formatDecimal(zs.angebotspreisBrutto)}</td></tr>
            </tbody>
          </table>
        </main>
      )}

      {ansicht === 'lv' && (
        <div className="lv-layout">
          <aside className="tree">
            <div className={`node ${!auswahl.lg && !auswahl.ulg ? 'sel' : ''}`} onClick={() => setAuswahl({})}>Gesamtes LV</div>
            {lv.leistungsgruppen.map((lg) => (
              <div key={lg.id}>
                <div className={`node lg ${auswahl.lg === lg.id ? 'sel' : ''}`} onClick={() => setAuswahl({ lg: lg.id })}>
                  <span className="nr">{lg.nr}</span> {lg.ueberschrift}
                  <span className="sum">{formatDecimal(lgSumme(lg))}</span>
                </div>
                {lg.ulgs.map((u) => (
                  <div key={u.id} className={`node ulg ${auswahl.ulg === u.id ? 'sel' : ''}`} onClick={() => setAuswahl({ ulg: u.id })}>
                    <span className="nr">{lg.nr}{u.nr}</span> {u.ueberschrift}
                    <span className="sum">{formatDecimal(ulgSumme(u))}</span>
                  </div>
                ))}
              </div>
            ))}
            {lv.art !== 'leistungsbuch' && schreibrecht && <div className="tree-actions">
              <button className="btn small" onClick={() => {
                const t = prompt('Überschrift der neuen Leistungsgruppe'); if (!t) return;
                const nr = prompt('LG-Nummer (2-stellig, leer = automatisch)') || undefined;
                mutate((d) => { addLeistungsgruppe(d, t, nr); });
              }}>+ LG</button>
              <button className="btn small" disabled={!auswahl.lg && !auswahl.ulg} onClick={() => {
                const t = prompt('Überschrift der neuen Unterleistungsgruppe'); if (!t) return;
                const lgId = auswahl.lg ?? lv.leistungsgruppen.find((l) => l.ulgs.some((u) => u.id === auswahl.ulg))?.id;
                mutate((d) => { const lg = d.leistungsgruppen.find((l) => l.id === lgId); if (lg) addUnterleistungsgruppe(lg, t); });
              }}>+ ULG</button>
              <button className="btn small" onClick={() => setLbDialog(true)}>Aus Leistungsbuch …</button>
            </div>}
          </aside>

          <section className="positions">
            <div className="toolbar">
              <input className="search" placeholder="Suchen (Pos.-Nr., Stichwort, Langtext)" value={suche} onChange={(e) => setSuche(e.target.value)} />
              {schreibrecht && lv.art !== 'leistungsbuch' && <>
              <button className="btn small" disabled={!ulgAktiv} title={ulgAktiv ? '' : 'Zuerst eine ULG auswählen'} onClick={() => {
                let neu = '';
                mutate((d) => { const u = d.leistungsgruppen.flatMap((l) => l.ulgs).find((x) => x.id === auswahl.ulg); if (u) neu = addPosition(u).pos.id; });
                setTimeout(() => setPosId(neu));
              }}>+ Position</button>
              <button className="btn small" disabled={!aktuell} onClick={() => {
                let neu = '';
                mutate((d) => { const k = posId && findPosition(d, posId); if (k) neu = addFolgeposition(k.gt).id; });
                setTimeout(() => setPosId(neu));
              }}>+ Folgeposition</button>
              <button className="btn small danger" disabled={!aktuell} onClick={() => {
                if (posId && confirm('Position löschen?')) { mutate((d) => { removePosition(d, posId); }); setPosId(null); }
              }}>Löschen</button>
              </>}
              <span className="muted">{zeilen.length} Positionen</span>
            </div>
            <div className="table-wrap">
              <table className="grid">
                <thead>
                  <tr><th>Pos.-Nr.</th><th>Stichwort</th><th>PZ</th><th className="num">Menge</th><th>EH</th><th className="num">EP</th><th className="num">GB</th></tr>
                </thead>
                <tbody>
                  {zeilen.map(({ pos, nr }) => {
                    const gb = positionsbetrag(pos);
                    return (
                      <tr key={pos.id} className={`clickable ${pos.id === posId ? 'sel' : ''} ${pos.einheit === undefined ? 'textpos' : ''}`} onClick={() => setPosId(pos.id)}>
                        <td className="mono">{nr}{pos.mfv}</td>
                        <td>{pos.stichwort ?? `${pos.stichwortKurz ?? ''} ${pos.stichwortLuecke ?? ''}`}</td>
                        <td>{PZ_KURZ[pos.positionsart ?? ''] ?? ''}</td>
                        <td className={`num ${pos.einheit !== undefined && Number(pos.menge ?? 0) === 0 && lv.art !== 'leistungsbuch' ? 'zero' : ''}`}>{formatDecimal(pos.menge)}</td>
                        <td>{pos.einheit}</td>
                        <td className="num">{formatDecimal(pos.einheitspreis)}</td>
                        <td className={`num ${!zaehltZurSumme(pos) ? 'muted' : ''}`}>{gb ? formatDecimal(gb) : ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <footer className="sumbar">
              Leistungssumme netto: <strong>{formatDecimal(zs.leistungssumme)} EUR</strong>
            </footer>
          </section>

          <aside className="detail">
            {aktuell ? (
              <PositionDetail key={aktuell.pos.id} nr={aktuell.nr} pos={aktuell.pos} grundtext={aktuell.gt.grundtext?.langtext} update={updatePos} readOnly={!schreibrecht} />
            ) : (
              <div className="muted pad">Position auswählen</div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

function PositionDetail({ nr, pos, grundtext, update, readOnly }: { nr: string; pos: Position; grundtext?: Position['langtext']; update: (p: Partial<Position>) => void; readOnly: boolean }) {
  const [langtextEdit, setLangtextEdit] = useState(false);
  const istMenge = pos.einheit !== undefined;
  return (
    <fieldset className="pad plain" disabled={readOnly}>
      <h3 className="mono">{nr}{pos.mfv} {pos.herkunftskennzeichen && <span className="badge">{pos.herkunftskennzeichen}</span>} {pos.vorbemerkungskennzeichen && <span className="badge">{pos.vorbemerkungskennzeichen}</span>}</h3>
      <label>Stichwort
        <input value={pos.stichwort ?? pos.stichwortKurz ?? ''} onChange={(e) => update(pos.stichwortKurz !== undefined ? { stichwortKurz: e.target.value } : { stichwort: e.target.value })} />
      </label>
      {istMenge && (
        <div className="row">
          <label>Menge<input className="num" defaultValue={pos.menge?.replace(".", ",")} onBlur={(e) => update({ menge: normalizeDecimal(e.target.value) })} /></label>
          <label>EH<input value={pos.einheit ?? ''} onChange={(e) => update({ einheit: e.target.value })} /></label>
          <label>Positionsart
            <select value={pos.positionsart ?? 'normalposition'} onChange={(e) => update({ positionsart: e.target.value })}>
              <option value="normalposition">Normalposition</option>
              <option value="eventualposition">Eventualposition</option>
              <option value="wahlposition">Wahlposition</option>
              <option value="grundposition">Grundposition</option>
            </select>
          </label>
        </div>
      )}
      {istMenge && (
        <div className="row">
          <label>Einheitspreis (EUR)<input className="num" defaultValue={pos.einheitspreis?.replace(".", ",")} onBlur={(e) => update({ einheitspreis: normalizeDecimal(e.target.value) })} /></label>
          <label>Gesamtbetrag<input className="num" readOnly value={formatDecimal(positionsbetrag(pos))} /></label>
        </div>
      )}
      {grundtext && grundtext.length > 0 && (
        <>
          <div className="section-title">Grundtext</div>
          <RichTextView value={grundtext} />
        </>
      )}
      <div className="section-title">
        Langtext{' '}
        <button className="btn small" onClick={() => setLangtextEdit(!langtextEdit)}>{langtextEdit ? 'Vorschau' : 'Bearbeiten'}</button>
      </div>
      {langtextEdit ? (
        <>
          <textarea rows={12} defaultValue={toPlainText(pos.langtext)} onBlur={(e) => update({ langtext: fromPlainText(e.target.value) })} />
          <p className="muted small">Hinweis: Die Bearbeitung als Klartext entfernt Formatierungen und Lücken-Kennzeichnungen. Ein Formatierungs-Editor folgt.</p>
        </>
      ) : (
        <RichTextView value={pos.langtext} />
      )}
    </fieldset>
  );
}

function Kenndaten({ lv, mutate }: { lv: Leistungsverzeichnis; mutate: (fn: (d: Leistungsverzeichnis) => void) => void }) {
  const k = lv.kenndaten;
  const feld = (label: string, key: keyof typeof k, typ = 'text') => (
    <label>{label}
      <input type={typ} value={(k[key] as string) ?? ''} onChange={(e) => mutate((d) => { (d.kenndaten as Record<string, unknown>)[key] = e.target.value; })} />
    </label>
  );
  return (
    <main className="pad form">
      {feld('LV-Code (Gewerk)', 'lvCode')}
      {feld('Vorhaben', 'vorhaben')}
      {feld('LV-Bezeichnung', 'lvBezeichnung')}
      {feld('Bearbeitungsstand', 'bearbeitungsstand', 'date')}
      {feld('Preisbasis', 'preisbasis', 'date')}
      {feld('Währung', 'waehrung')}
      <p className="muted small">Quelle: {lv.quelle?.format} {lv.quelle?.dateiname} {lv.quelle?.programmsystem && `(${lv.quelle.programmsystem})`}</p>
    </main>
  );
}
