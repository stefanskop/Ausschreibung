import { useEffect, useMemo, useState } from 'react';
import {
  allePositionen,
  bautagebuchAuswerten,
  positionsSchluessel,
  leeresBautagebuch,
  newId,
  tagAnlegen,
  WETTER,
  type Bautagebuch,
  type BautagebuchEintrag,
} from '@ausschreibung/core';
import { api, type LvSummary, type Projekt } from './api';
import { darfBearbeiten, useBenutzer } from './App';

const TAGE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const datum = (iso: string) => `${TAGE[new Date(`${iso}T00:00:00Z`).getUTCDay()]} ${iso.split('-').reverse().join('.')}`;
const heute = () => new Date().toISOString().slice(0, 10);

/** Bautagebuch eines Projekts */
export function BautagebuchSeite({ projektId, onClose }: { projektId: string; onClose: () => void }) {
  const ich = useBenutzer();
  const darf = darfBearbeiten(ich);
  const admin = !ich || ich.rolle === 'admin';
  const [projekt, setProjekt] = useState<Projekt | null>(null);
  const [tb, setTb] = useState<Bautagebuch>(leeresBautagebuch());
  const [aktivId, setAktivId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [meldung, setMeldung] = useState<{ text: string; fehler?: boolean } | null>(null);
  const [neuesDatum, setNeuesDatum] = useState(heute());

  const laden = () => api.projekt(projektId).then((p) => {
    setProjekt(p);
    const t = (p.bautagebuch?.eintraege ? p.bautagebuch : leeresBautagebuch()) as Bautagebuch;
    setTb(t);
    setAktivId((alt) => alt ?? t.eintraege.at(-1)?.id ?? null);
    setDirty(false);
  }).catch((e) => setFehler(String(e.message ?? e)));
  useEffect(() => { laden(); }, [projektId]);
  const auswertung = useMemo(() => bautagebuchAuswerten(tb), [tb]);

  if (fehler) return <main className="pad"><div className="error">{fehler}</div><button className="btn" onClick={onClose}>Zurück</button></main>;
  if (!projekt) return <main className="pad muted">Lade …</main>;

  const aendern = (fn: (t: Bautagebuch) => void) => { const n = structuredClone(tb); fn(n); setTb(n); setDirty(true); };
  const e = tb.eintraege.find((x) => x.id === aktivId);
  const gesperrt = !darf || !!e?.abgeschlossenAm;
  const eAendern = (fn: (x: BautagebuchEintrag) => void) => e && aendern((t) => { const x = t.eintraege.find((y) => y.id === e.id); if (x) fn(x); });
  const speichern = async () => {
    try { await api.modulSpeichern(projektId, 'bautagebuch', tb); setDirty(false); setMeldung({ text: 'Bautagebuch gespeichert.' }); }
    catch (err) { setMeldung({ text: (err as Error).message, fehler: true }); }
  };
  const text = (feld: 'geraete' | 'leistungen' | 'vorkommnisse' | 'besuche' | 'lieferungen', titel: string, zeilen = 3, ph?: string) => e && (
    <label className="breit">{titel}
      <textarea key={`${e.id}-${feld}`} rows={zeilen} disabled={gesperrt} defaultValue={e[feld] ?? ''} placeholder={ph}
        onBlur={(ev) => { const v = ev.target.value.trim() || undefined; if (v !== e[feld]) eAendern((x) => { x[feld] = v; }); }} />
    </label>
  );

  return (
    <main className="pad bautagebuch">
      <div className="row center">
        <button className="btn small" onClick={onClose}>← Zurück</button>
        <h2 style={{ margin: 0 }}>Bautagebuch · {projekt.nummer ? `${projekt.nummer} ` : ''}{projekt.name}</h2>
        <span className="spacer" />
        {meldung && <span className={meldung.fehler ? 'error-text' : 'muted'}>{meldung.text}</span>}
        {tb.eintraege.length > 0 && !dirty && <a className="btn small" href={`/api/projekte/${projektId}/bautagebuch.pdf`} target="_blank" rel="noreferrer">PDF</a>}
        {darf && <button className="btn primary" disabled={!dirty} onClick={speichern}>Speichern</button>}
      </div>

      <div className="bt-layout">
        <aside className="bt-liste">
          {darf && (
            <div className="row">
              <input type="date" value={neuesDatum} onChange={(ev) => setNeuesDatum(ev.target.value)} />
              <button className="btn small primary" onClick={() => {
                try {
                  let id = '';
                  aendern((t) => { id = tagAnlegen(t, neuesDatum, ich?.name).id; });
                  setAktivId(id);
                } catch (err) { setMeldung({ text: (err as Error).message, fehler: true }); }
              }}>+ Tag</button>
            </div>
          )}
          <ul>
            {[...tb.eintraege].reverse().map((x) => (
              <li key={x.id} className={x.id === aktivId ? 'aktiv' : ''} onClick={() => setAktivId(x.id)}>
                <span>{datum(x.datum)}</span>
                <span className="muted small">{x.personal.reduce((s, p) => s + (Number(p.anzahl) || 0), 0)} AK</span>
                {x.behinderung && <span className="badge warnbadge">Behinderung</span>}
                {x.abgeschlossenAm ? <span title="abgeschlossen">🔒</span> : <span className="badge">Entwurf</span>}
              </li>
            ))}
          </ul>
          {tb.eintraege.length > 0 && (
            <div className="muted small bt-auswertung">
              {auswertung.tage} Tage · {auswertung.personentage} Personentage<br />
              {auswertung.behinderungstage.length} Behinderungstage · {auswertung.schlechtwettertage.length} Schlechtwettertage
              {auswertung.jeFirma.length > 0 && <ul>{auswertung.jeFirma.map((f) => <li key={f.firma}>{f.firma}: {f.personentage} PT</li>)}</ul>}
            </div>
          )}
        </aside>

        {e ? (
          <section className="bt-eintrag">
            <div className="row center">
              <h3 style={{ margin: 0 }}>{datum(e.datum)}</h3>
              {e.abgeschlossenAm && <span className="muted small">abgeschlossen {e.abgeschlossenAm.slice(0, 10).split('-').reverse().join('.')}{e.abgeschlossenVon ? ` von ${e.abgeschlossenVon}` : ''}</span>}
              <span className="spacer" />
              {darf && !e.abgeschlossenAm && <button className="btn small" onClick={() => { if (confirm('Tag abschließen? Danach können nur noch Administratoren Änderungen vornehmen.')) eAendern((x) => { x.abgeschlossenAm = new Date().toISOString(); x.abgeschlossenVon = ich?.name; }); }}>Tag abschließen</button>}
              {admin && darf && e.abgeschlossenAm && <button className="btn small" onClick={() => { if (confirm('Abschluss aufheben?')) eAendern((x) => { delete x.abgeschlossenAm; delete x.abgeschlossenVon; }); }}>Abschluss aufheben</button>}
              {darf && !e.abgeschlossenAm && <button className="btn small danger" onClick={() => { if (confirm('Eintrag löschen?')) { aendern((t) => { t.eintraege = t.eintraege.filter((y) => y.id !== e.id); }); setAktivId(null); } }}>Löschen</button>}
            </div>
            <div className="formgrid">
              <label>Wetter
                <select disabled={gesperrt} value={e.wetter ?? ''} onChange={(ev) => eAendern((x) => { x.wetter = ev.target.value || undefined; })}>
                  <option value="">–</option>
                  {WETTER.map((w) => <option key={w}>{w}</option>)}
                </select>
              </label>
              <label>Temperatur min / max °C
                <span className="row">
                  <input key={`${e.id}-tmin`} className="num w4" disabled={gesperrt} defaultValue={e.temperaturMin ?? ''} onBlur={(ev) => eAendern((x) => { x.temperaturMin = ev.target.value.trim() || undefined; })} />
                  <input key={`${e.id}-tmax`} className="num w4" disabled={gesperrt} defaultValue={e.temperaturMax ?? ''} onBlur={(ev) => eAendern((x) => { x.temperaturMax = ev.target.value.trim() || undefined; })} />
                </span>
              </label>
              <label>Arbeitszeit
                <span className="row">
                  <input type="time" disabled={gesperrt} value={e.arbeitszeitVon ?? ''} onChange={(ev) => eAendern((x) => { x.arbeitszeitVon = ev.target.value || undefined; })} />
                  <input type="time" disabled={gesperrt} value={e.arbeitszeitBis ?? ''} onChange={(ev) => eAendern((x) => { x.arbeitszeitBis = ev.target.value || undefined; })} />
                </span>
              </label>
              <label>Verfasser
                <input key={`${e.id}-v`} disabled={gesperrt} defaultValue={e.verfasser ?? ''} onBlur={(ev) => eAendern((x) => { x.verfasser = ev.target.value.trim() || undefined; })} />
              </label>
            </div>

            <h4>Personal</h4>
            <table className="grid">
              <thead><tr><th>Firma / Gewerk</th><th className="num">Anzahl</th><th>Anmerkung</th><th /></tr></thead>
              <tbody>
                {e.personal.map((p) => (
                  <tr key={p.id}>
                    <td><input key={`${p.id}-f`} list="bt-firmen" disabled={gesperrt} defaultValue={p.firma} onBlur={(ev) => eAendern((x) => { const t = x.personal.find((y) => y.id === p.id); if (t) t.firma = ev.target.value.trim(); })} /></td>
                    <td className="num"><input key={`${p.id}-a${p.anzahl}`} className="num w4" disabled={gesperrt} defaultValue={p.anzahl} onBlur={(ev) => eAendern((x) => { const t = x.personal.find((y) => y.id === p.id); if (t) t.anzahl = Math.max(0, Math.round(Number(ev.target.value) || 0)); })} /></td>
                    <td><input key={`${p.id}-n`} disabled={gesperrt} defaultValue={p.anmerkung ?? ''} onBlur={(ev) => eAendern((x) => { const t = x.personal.find((y) => y.id === p.id); if (t) t.anmerkung = ev.target.value.trim() || undefined; })} /></td>
                    <td>{!gesperrt && <button className="btn tiny" onClick={() => eAendern((x) => { x.personal = x.personal.filter((y) => y.id !== p.id); })}>×</button>}</td>
                  </tr>
                ))}
                <tr className="sum"><td>Gesamt</td><td className="num">{e.personal.reduce((s, p) => s + (Number(p.anzahl) || 0), 0)}</td><td colSpan={2} /></tr>
              </tbody>
            </table>
            <datalist id="bt-firmen">{auswertung.jeFirma.map((f) => <option key={f.firma} value={f.firma} />)}</datalist>
            {!gesperrt && <button className="btn small" onClick={() => eAendern((x) => { x.personal.push({ id: newId('bp'), firma: '', anzahl: 1 }); })}>+ Firma</button>}

            <div className="formgrid">
              {text('leistungen', 'Ausgeführte Leistungen', 4, 'z.B. Fundamente Achse A–C betoniert, Schalung Wände EG')}
              <MengenErfassung eintrag={e} projektId={projektId} gesperrt={gesperrt} aendern={eAendern} />
              <StundenErfassung eintrag={e} projektId={projektId} gesperrt={gesperrt} aendern={eAendern} />
              {text('vorkommnisse', 'Vorkommnisse, Behinderungen, Anordnungen, Mängel', 3)}
              <label className="inline breit"><input type="checkbox" disabled={gesperrt} checked={!!e.behinderung} onChange={(ev) => eAendern((x) => { x.behinderung = ev.target.checked || undefined; })} /> Behinderung (für Auswertung und Behinderungsanzeige)</label>
              {text('geraete', 'Geräte', 2, 'z.B. Bagger 20 t, Turmdrehkran')}
              {text('besuche', 'Besuche, Besprechungen', 2)}
              {text('lieferungen', 'Lieferungen', 2)}
            </div>
          </section>
        ) : (
          <section className="bt-eintrag muted">{tb.eintraege.length ? 'Tag links auswählen.' : 'Noch keine Einträge. Legen Sie links den ersten Tag an.'}</section>
        )}
      </div>
    </main>
  );
}

/** Ausgeführte Mengen je LV-Position: werden in der Abrechnung ins Aufmaßblatt übernommen */
function MengenErfassung({ eintrag, projektId, gesperrt, aendern }: { eintrag: BautagebuchEintrag; projektId: string; gesperrt: boolean; aendern: (fn: (x: BautagebuchEintrag) => void) => void }) {
  const [lvs, setLvs] = useState<LvSummary[]>([]);
  const [positionen, setPositionen] = useState<Record<string, { key: string; text: string }[]>>({});
  useEffect(() => { api.list(undefined, projektId).then(setLvs).catch(() => setLvs([])); }, [projektId]);
  const ladePositionen = (lvId: string) => {
    if (positionen[lvId]) return;
    api.get(lvId).then((s) => setPositionen((alt) => ({ ...alt, [lvId]: [...allePositionen(s.lv)].filter((k) => k.pos.einheit !== undefined).map((k) => ({ key: positionsSchluessel(k.nr, k.pos.mfv), text: `${k.pos.stichwort ?? k.pos.stichwortKurz ?? ''} (${k.pos.einheit})` })) }))).catch(() => undefined);
  };
  const mengen = eintrag.mengen ?? [];
  useEffect(() => { for (const m of mengen) ladePositionen(m.lvId); }, [eintrag.id]);
  const mAendern = (id: string, fn: (m: NonNullable<BautagebuchEintrag['mengen']>[number]) => void) => aendern((x) => { const m = x.mengen?.find((y) => y.id === id); if (m) fn(m); });
  const lvName = (l: LvSummary) => [l.lvCode, l.lvBezeichnung].filter(Boolean).join(' ') || l.id;
  if (!lvs.length && !mengen.length) return null;
  return (
    <div className="breit bt-mengen">
      <strong className="small">Ausgeführte Mengen (für das Aufmaß)</strong>
      {mengen.length > 0 && (
        <table className="grid kompakt">
          <thead><tr><th>LV</th><th>Position</th><th>Menge / Ansatz</th><th>Text</th><th /></tr></thead>
          <tbody>
            {mengen.map((m) => (
              <tr key={m.id}>
                <td><select disabled={gesperrt} value={m.lvId} onChange={(ev) => { ladePositionen(ev.target.value); mAendern(m.id, (t) => { t.lvId = ev.target.value; }); }}>{lvs.map((l) => <option key={l.id} value={l.id}>{lvName(l)}</option>)}</select></td>
                <td><input key={`${m.id}p${m.position}`} className="w8 mono" list={`btp-${m.lvId}`} disabled={gesperrt} defaultValue={m.position} aria-label="Position" onBlur={(ev) => mAendern(m.id, (t) => { t.position = ev.target.value.trim().toUpperCase(); })} /></td>
                <td><input key={`${m.id}m${m.menge}`} className="w8 mono" disabled={gesperrt} defaultValue={m.menge} aria-label="Menge" onBlur={(ev) => mAendern(m.id, (t) => { t.menge = ev.target.value.trim(); })} /></td>
                <td><input key={`${m.id}t`} disabled={gesperrt} defaultValue={m.text ?? ''} placeholder="z.B. Achse A–C" aria-label="Mengentext" onBlur={(ev) => mAendern(m.id, (t) => { t.text = ev.target.value.trim() || undefined; })} /></td>
                <td>{!gesperrt && <button className="btn tiny" onClick={() => aendern((x) => { x.mengen = x.mengen?.filter((y) => y.id !== m.id); if (!x.mengen?.length) x.mengen = undefined; })}>×</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {Object.entries(positionen).map(([id, ps]) => <datalist key={id} id={`btp-${id}`}>{ps.map((p) => <option key={p.key} value={p.key}>{p.text}</option>)}</datalist>)}
      {!gesperrt && lvs.length > 0 && <button className="btn small" onClick={() => { const lvId = mengen.at(-1)?.lvId ?? lvs[0]!.id; ladePositionen(lvId); aendern((x) => { (x.mengen ??= []).push({ id: newId('bm'), lvId, position: '', menge: '' }); }); }}>+ Menge</button>}
    </div>
  );
}

/** Arbeitsstunden je Bauarbeitsschlüssel: werden in der Stundenkontrolle des LV übernommen */
function StundenErfassung({ eintrag, projektId, gesperrt, aendern }: { eintrag: BautagebuchEintrag; projektId: string; gesperrt: boolean; aendern: (fn: (x: BautagebuchEintrag) => void) => void }) {
  const [lvs, setLvs] = useState<LvSummary[]>([]);
  const [basListe, setBasListe] = useState<Record<string, { nr: string; bezeichnung: string }[]>>({});
  useEffect(() => { api.list(undefined, projektId).then((l) => setLvs(l.filter((x) => x.art !== 'leistungsbuch'))).catch(() => setLvs([])); }, [projektId]);
  const ladeBas = (lvId: string) => {
    if (basListe[lvId]) return;
    api.get(lvId).then((s) => setBasListe((alt) => ({ ...alt, [lvId]: s.lv.controlling?.basTabelle ?? [] }))).catch(() => undefined);
  };
  const stunden = eintrag.stunden ?? [];
  useEffect(() => { for (const m of stunden) ladeBas(m.lvId); }, [eintrag.id]);
  const sAendern = (id: string, fn: (m: NonNullable<BautagebuchEintrag['stunden']>[number]) => void) => aendern((x) => { const m = x.stunden?.find((y) => y.id === id); if (m) fn(m); });
  const lvName = (l: LvSummary) => [l.lvCode, l.lvBezeichnung].filter(Boolean).join(' ') || l.id;
  const summe = stunden.reduce((a, m) => a + (Number(m.stunden.replace(',', '.')) || 0), 0);
  if (!lvs.length && !stunden.length) return null;
  return (
    <div className="breit bt-mengen">
      <strong className="small">Arbeitsstunden nach Bauarbeitsschlüssel (für die Stundenkontrolle)</strong>
      {stunden.length > 0 && (
        <table className="grid kompakt">
          <thead><tr><th>LV</th><th>BAS</th><th>Stunden</th><th>Bauteil</th><th>Text</th><th /></tr></thead>
          <tbody>
            {stunden.map((m) => (
              <tr key={m.id}>
                <td><select disabled={gesperrt} value={m.lvId} onChange={(ev) => { ladeBas(ev.target.value); sAendern(m.id, (t) => { t.lvId = ev.target.value; }); }}>{lvs.map((l) => <option key={l.id} value={l.id}>{lvName(l)}</option>)}</select></td>
                <td><input key={`${m.id}b${m.bas}`} className="w4 mono" list={`btbas-${m.lvId}`} disabled={gesperrt} defaultValue={m.bas} aria-label="BAS" onBlur={(ev) => sAendern(m.id, (t) => { t.bas = ev.target.value.trim(); })} /></td>
                <td><input key={`${m.id}h${m.stunden}`} className="w4 mono" disabled={gesperrt} defaultValue={m.stunden} aria-label="Stunden" onBlur={(ev) => sAendern(m.id, (t) => { t.stunden = ev.target.value.trim(); })} /></td>
                <td><input key={`${m.id}bt`} className="w6" disabled={gesperrt} defaultValue={m.bauteil ?? ''} aria-label="Bauteil" onBlur={(ev) => sAendern(m.id, (t) => { t.bauteil = ev.target.value.trim() || undefined; })} /></td>
                <td><input key={`${m.id}t`} disabled={gesperrt} defaultValue={m.text ?? ''} placeholder="z.B. Kolonne Huber" aria-label="Stundentext" onBlur={(ev) => sAendern(m.id, (t) => { t.text = ev.target.value.trim() || undefined; })} /></td>
                <td>{!gesperrt && <button className="btn tiny" onClick={() => aendern((x) => { x.stunden = x.stunden?.filter((y) => y.id !== m.id); if (!x.stunden?.length) x.stunden = undefined; })}>×</button>}</td>
              </tr>
            ))}
            <tr className="sum"><td>Summe</td><td /><td className="mono">{summe.toLocaleString('de-AT', { maximumFractionDigits: 2 })}</td><td colSpan={3} /></tr>
          </tbody>
        </table>
      )}
      {Object.entries(basListe).map(([id, bs]) => <datalist key={id} id={`btbas-${id}`}>{bs.map((b) => <option key={b.nr} value={b.nr}>{b.bezeichnung}</option>)}</datalist>)}
      {!gesperrt && lvs.length > 0 && <button className="btn small" onClick={() => { const lvId = stunden.at(-1)?.lvId ?? lvs[0]!.id; ladeBas(lvId); aendern((x) => { (x.stunden ??= []).push({ id: newId('bs'), lvId, bas: '', stunden: '' }); }); }}>+ Stunden</button>}
    </div>
  );
}
