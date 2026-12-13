import { useEffect, useMemo, useState } from 'react';
import {
  datumPlus,
  kalendertage,
  leererTerminplan,
  neuerVorgang,
  terminplanBerechnen,
  vorgaengerParsen,
  vorgaengerText,
  vorgangsNummern,
  type Terminplan,
  type Vorgang,
} from '@ausschreibung/core';
import { api, type LvSummary, type Projekt } from './api';
import { darfBearbeiten, useBenutzer } from './App';

const kurz = (iso?: string) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(2, 4)}` : '');
const wochentag = (iso: string) => (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
function kw(iso: string): number {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - wochentag(iso) + 3);
  const jan4 = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d.getTime() - jan4.getTime()) / 86_400_000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
}

/** Terminplan (Balkenplan) eines Projekts */
export function TerminplanSeite({ projektId, onClose }: { projektId: string; onClose: () => void }) {
  const darf = darfBearbeiten(useBenutzer());
  const [projekt, setProjekt] = useState<Projekt | null>(null);
  const [tp, setTp] = useState<Terminplan | null>(null);
  const [dirty, setDirty] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [meldung, setMeldung] = useState<{ text: string; fehler?: boolean } | null>(null);
  const [zoom, setZoom] = useState(8);
  const [lvs, setLvs] = useState<LvSummary[]>([]);

  const laden = () => api.projekt(projektId).then((p) => { setProjekt(p); setTp(p.terminplan?.vorgaenge ? p.terminplan : null); setDirty(false); }).catch((e) => setFehler(String(e.message ?? e)));
  useEffect(() => { laden(); api.list(undefined, projektId).then(setLvs).catch(() => setLvs([])); }, [projektId]);

  const erg = useMemo(() => (tp ? terminplanBerechnen(tp) : null), [tp]);
  const nummern = useMemo(() => (tp ? vorgangsNummern(tp) : new Map<string, number>()), [tp]);

  if (fehler) return <main className="pad"><div className="error">{fehler}</div><button className="btn" onClick={onClose}>Zurück</button></main>;
  if (!projekt) return <main className="pad muted">Lade …</main>;

  const titel = `${projekt.nummer ? `${projekt.nummer} ` : ''}${projekt.name}`;
  const aendern = (fn: (t: Terminplan) => void) => { const n = structuredClone(tp ?? leererTerminplan()); fn(n); setTp(n); setDirty(true); };
  const vAendern = (id: string, fn: (v: Vorgang) => void) => aendern((t) => { const v = t.vorgaenge.find((x) => x.id === id); if (v) fn(v); });
  const speichern = async () => {
    try { await api.modulSpeichern(projektId, 'terminplan', tp); setDirty(false); setMeldung({ text: 'Terminplan gespeichert.' }); }
    catch (e) { setMeldung({ text: (e as Error).message, fehler: true }); }
  };

  const kopf = (
    <div className="row center">
      <button className="btn small" onClick={onClose}>← Zurück</button>
      <h2 style={{ margin: 0 }}>Terminplan · {titel}</h2>
      <span className="spacer" />
      {meldung && <span className={meldung.fehler ? 'error-text' : 'muted'}>{meldung.text}</span>}
      {tp && !dirty && <a className="btn small" href={`/api/projekte/${projektId}/terminplan.pdf`} target="_blank" rel="noreferrer">PDF</a>}
      {darf && tp && <button className="btn primary" disabled={!dirty} onClick={speichern}>Speichern</button>}
    </div>
  );

  if (!tp || !erg) {
    return (
      <main className="pad">
        {kopf}
        <p className="muted">Planen Sie die Bauzeit als Balkenplan: Vorgänge mit Dauer in Arbeitstagen, Abhängigkeiten (Ende–Anfang, Anfang–Anfang, Ende–Ende) mit Abstand,
          Meilensteine und Gruppen. Feiertage in Österreich werden berücksichtigt, der kritische Weg wird rot markiert.</p>
        {darf && <button className="btn primary" onClick={() => aendern((t) => {
          if (lvs.length) for (const l of lvs.filter((x) => x.art !== 'leistungsbuch')) t.vorgaenge.push(neuerVorgang({ name: l.lvBezeichnung ?? l.lvCode ?? 'Gewerk', lvId: l.id, dauer: 10 }));
        })}>Terminplan anlegen{lvs.length ? ` (mit ${lvs.length} Gewerken aus den LVs)` : ''}</button>}
      </main>
    );
  }

  // Zeitachse
  const lagen = [...erg.lagen.values()];
  const von0 = [tp.beginn, ...lagen.map((l) => l.start)].sort()[0]!;
  const bis0 = [erg.ende, ...lagen.map((l) => l.ende), ...[...erg.gruppen.values()].map((g) => g.ende)].sort().at(-1)!;
  const von = datumPlus(von0, -wochentag(von0));
  const bis = datumPlus(bis0, 13 - wochentag(bis0));
  const tage = kalendertage(von, bis) + 1;
  const x = (iso: string) => kalendertage(von, iso) * zoom;
  const wochen: string[] = [];
  for (let d = von; d <= bis; d = datumPlus(d, 7)) wochen.push(d);
  const heute = new Date().toISOString().slice(0, 10);

  const verschieben = (i: number, r: -1 | 1) => aendern((t) => { const j = i + r; if (j < 0 || j >= t.vorgaenge.length) return; [t.vorgaenge[i], t.vorgaenge[j]] = [t.vorgaenge[j]!, t.vorgaenge[i]!]; });

  return (
    <main className="pad terminplan">
      {kopf}
      <div className="row center">
        <label className="inline">Projektbeginn <input type="date" disabled={!darf} value={tp.beginn} onChange={(e) => e.target.value && aendern((t) => { t.beginn = e.target.value; })} /></label>
        <label className="inline"><input type="checkbox" disabled={!darf} checked={!!tp.samstagArbeitstag} onChange={(e) => aendern((t) => { t.samstagArbeitstag = e.target.checked || undefined; })} /> Samstag ist Arbeitstag</label>
        <label className="inline"><input type="checkbox" disabled={!darf} checked={!tp.ohneFeiertage} onChange={(e) => aendern((t) => { t.ohneFeiertage = !e.target.checked || undefined; })} /> Feiertage (AT) arbeitsfrei</label>
        <span className="spacer" />
        <span className="muted">Ende {kurz(erg.ende)} · {erg.dauer} Arbeitstage</span>
        <label className="inline">Zoom
          <select value={zoom} onChange={(e) => setZoom(Number(e.target.value))}>
            <option value={4}>Monate</option><option value={8}>Wochen</option><option value={18}>Tage</option>
          </select>
        </label>
      </div>
      {erg.zyklus.length > 0 && <div className="error">Abhängigkeiten im Kreis bei Vorgang {erg.zyklus.map((id) => nummern.get(id)).join(', ')} – bitte Vorgänger prüfen.</div>}

      <div className="tp-wrap">
        <table className="grid tp-tabelle">
          <thead>
            <tr>
              <th>Nr.</th><th>Vorgang</th><th className="num" title="Dauer in Arbeitstagen; 0 = Meilenstein">AT</th><th title="z.B. 3; 5AA+2; 7EE-1">Vorgänger</th>
              <th>Beginn</th><th>Ende</th><th className="num" title="Gesamtpuffer in Arbeitstagen">Puffer</th><th className="num">%</th><th />
              <th className="tp-achse" style={{ minWidth: tage * zoom }}>
                <div className="tp-zeitachse" style={{ width: tage * zoom }}>
                  {wochen.map((w) => <span key={w} style={{ left: x(w), width: 7 * zoom }}>{zoom >= 8 || kw(w) % 4 === 1 ? `KW ${kw(w)}` : ''}</span>)}
                </div>
              </th>
            </tr>
          </thead>
          <tbody>
            {tp.vorgaenge.map((v, i) => {
              const l = erg.lagen.get(v.id);
              const g = v.gruppe ? erg.gruppen.get(v.id) : undefined;
              const ms = !v.gruppe && Math.round(v.dauer) <= 0;
              return (
                <tr key={v.id} className={v.gruppe ? 'tp-gruppe' : l?.kritisch ? 'tp-kritisch' : ''}>
                  <td className="muted">{v.gruppe ? '' : nummern.get(v.id)}</td>
                  <td><input key={v.name} className="tp-name" disabled={!darf} defaultValue={v.name} placeholder={v.gruppe ? 'Gruppe' : 'Vorgang'} onBlur={(e) => e.target.value !== v.name && vAendern(v.id, (t) => { t.name = e.target.value; })} /></td>
                  {v.gruppe ? <td colSpan={2} /> : <>
                    <td className="num"><input key={v.dauer} className="num w4" disabled={!darf} defaultValue={v.dauer} onBlur={(e) => { const d = Math.max(0, Math.round(Number(e.target.value.replace(',', '.')) || 0)); if (d !== v.dauer) vAendern(v.id, (t) => { t.dauer = d; }); }} /></td>
                    <td><input key={vorgaengerText(tp, v, nummern)} className="w6" disabled={!darf} defaultValue={vorgaengerText(tp, v, nummern)} onBlur={(e) => {
                      try {
                        const a = vorgaengerParsen(tp, e.target.value, v.id);
                        if (vorgaengerText(tp, { ...v, abhaengigkeiten: a }, nummern) !== vorgaengerText(tp, v, nummern)) vAendern(v.id, (t) => { t.abhaengigkeiten = a; });
                        setMeldung(null);
                      } catch (err) { setMeldung({ text: (err as Error).message, fehler: true }); }
                    }} /></td>
                  </>}
                  <td className="nowrap">
                    {v.gruppe ? <strong>{kurz(g?.start)}</strong> : (
                      <span title={v.startFest ? `Fester Beginn ${kurz(v.startFest)}` : 'Doppelklick: festen Beginn setzen'} onDoubleClick={() => {
                        if (!darf) return;
                        const d = prompt('Fester frühester Beginn (TT.MM.JJJJ), leer = keiner', v.startFest ? kurz(v.startFest) : '');
                        if (d === null) return;
                        const m = /^(\d{1,2})\.(\d{1,2})\.(\d{2,4})$/.exec(d.trim());
                        vAendern(v.id, (t) => { t.startFest = m ? `${m[3]!.length === 2 ? `20${m[3]}` : m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : undefined; });
                      }}>{kurz(l?.start)}{v.startFest ? ' 📌' : ''}</span>
                    )}
                  </td>
                  <td className="nowrap">{v.gruppe ? <strong>{kurz(g?.ende)}</strong> : kurz(l?.ende)}</td>
                  <td className="num">{v.gruppe || !l ? '' : l.puffer}</td>
                  <td className="num">{v.gruppe || ms ? '' : <input key={v.fortschritt ?? 0} className="num w4" disabled={!darf} defaultValue={v.fortschritt ?? ''} placeholder="0" onBlur={(e) => { const f = Math.min(100, Math.max(0, Math.round(Number(e.target.value) || 0))); if (f !== (v.fortschritt ?? 0)) vAendern(v.id, (t) => { t.fortschritt = f || undefined; }); }} />}</td>
                  <td className="nowrap">
                    {darf && <>
                      <button className="btn tiny" title="Nach oben" onClick={() => verschieben(i, -1)}>↑</button>
                      <button className="btn tiny" title="Nach unten" onClick={() => verschieben(i, 1)}>↓</button>
                      <button className="btn tiny" title="Entfernen" onClick={() => aendern((t) => {
                        t.vorgaenge = t.vorgaenge.filter((y) => y.id !== v.id);
                        for (const y of t.vorgaenge) y.abhaengigkeiten = y.abhaengigkeiten.filter((a) => a.vorgaengerId !== v.id);
                      })}>×</button>
                    </>}
                  </td>
                  <td className="tp-balkenzelle">
                    <div className="tp-balkenfeld" style={{ width: tage * zoom }}>
                      {wochen.map((w) => <i key={w} className="tp-raster" style={{ left: x(w) }} />)}
                      {heute >= von && heute <= bis && <i className="tp-heute" style={{ left: x(heute) }} />}
                      {g && <div className="tp-gruppenbalken" style={{ left: x(g.start), width: Math.max(4, x(datumPlus(g.ende, 1)) - x(g.start)) }} />}
                      {l && !ms && (
                        <div className={`tp-balken ${l.kritisch ? 'kritisch' : ''}`} style={{ left: x(l.start), width: Math.max(3, x(datumPlus(l.ende, 1)) - x(l.start)) }} title={`${v.name}: ${kurz(l.start)} – ${kurz(l.ende)}, Puffer ${l.puffer} AT`}>
                          {v.fortschritt ? <div className="tp-fortschritt" style={{ width: `${v.fortschritt}%` }} /> : null}
                        </div>
                      )}
                      {l && ms && <div className="tp-meilenstein" style={{ left: x(l.start) - 6 }} title={`${v.name}: ${kurz(l.start)}`} />}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {darf && (
        <div className="row">
          <button className="btn small" onClick={() => aendern((t) => {
            const letzte = [...t.vorgaenge].reverse().find((y) => !y.gruppe);
            t.vorgaenge.push(neuerVorgang({ abhaengigkeiten: letzte ? [{ vorgaengerId: letzte.id, art: 'EA' }] : [] }));
          })}>+ Vorgang</button>
          <button className="btn small" onClick={() => aendern((t) => { t.vorgaenge.push(neuerVorgang({ name: 'Meilenstein', dauer: 0 })); })}>+ Meilenstein</button>
          <button className="btn small" onClick={() => aendern((t) => { t.vorgaenge.push(neuerVorgang({ name: 'Neue Gruppe', gruppe: true, dauer: 0 })); })}>+ Gruppe</button>
          {lvs.some((l) => !tp.vorgaenge.some((v) => v.lvId === l.id)) && (
            <button className="btn small" onClick={() => aendern((t) => {
              for (const l of lvs.filter((y) => !t.vorgaenge.some((v) => v.lvId === y.id))) t.vorgaenge.push(neuerVorgang({ name: l.lvBezeichnung ?? l.lvCode ?? 'Gewerk', lvId: l.id, dauer: 10 }));
            })}>Gewerke aus LVs ergänzen</button>
          )}
          <span className="spacer" />
          {darf && <button className="btn small danger" onClick={() => { if (confirm('Terminplan löschen?')) { setTp(null); setDirty(false); api.modulSpeichern(projektId, 'terminplan', {}).then(() => laden()); } }}>Terminplan löschen</button>}
        </div>
      )}
      <p className="muted small">Vorgänger: Nummer des Vorgangs, optional Beziehung und Abstand in Arbeitstagen, z.B. „3“ (Ende–Anfang), „5AA+2“ (Anfang–Anfang mit 2 Tagen Versatz), „7EE-1“. Doppelklick auf den Beginn setzt einen festen Termin. Rot = kritischer Weg.</p>
    </main>
  );
}
