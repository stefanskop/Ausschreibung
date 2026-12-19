import { useRef, useState } from 'react';
import type { LeistenGruppe } from './Aufgabenleiste';

/**
 * Quick-Menü wie im Original (Extras › Quick-Menü anpassen, Verknüpfen › Diverse Internetlinks/E-Mailadressen):
 * - je Eintrag Ja/Nein für die Sichtbarkeit, „Auf“/„Ab“ für die Reihenfolge innerhalb der Gruppe,
 * - allgemeine Optionen: Quick-Menü anzeigen, Immer im Vordergrund, Letztes Projekt laden, Ansicht Baum-/Symbolliste,
 * - Profil laden und speichern (Datei mit allen Quick-Menü-Einstellungen),
 * - zwei Adresslisten mit je zwei geschützten Einträgen und bis zu 48 eigenen (zusammen 50).
 * Eigene Ebenen oder frei erfundene Programmaufrufe lassen sich – wie im Original – nicht hinzufügen.
 */
export interface LeistenEinstellung { zu: string[]; versteckt: string[]; schmal: boolean; reihenfolge?: Record<string, string[]> }
export interface QmOptionen { anzeigen: boolean; vordergrund: boolean; letztesProjekt: boolean; ansicht: 'baum' | 'symbol' }
export const QM_STANDARD: QmOptionen = { anzeigen: true, vordergrund: true, letztesProjekt: false, ansicht: 'baum' };
const QM_SCHLUESSEL = 'ausschreibung.qm';
export const LEISTEN_SCHLUESSEL = (s: string) => `ausschreibung.leiste.${s}`;
export const QM_EREIGNIS = 'ausschreibung:qm-geaendert';

export function qmLesen(): QmOptionen {
  try { return { ...QM_STANDARD, ...JSON.parse(localStorage.getItem(QM_SCHLUESSEL) ?? '{}') }; } catch { return QM_STANDARD; }
}
export function qmSchreiben(o: QmOptionen) { localStorage.setItem(QM_SCHLUESSEL, JSON.stringify(o)); window.dispatchEvent(new CustomEvent(QM_EREIGNIS)); }

/** Einträge einer Gruppe in der gespeicherten Reihenfolge (neue Einträge hinten) */
export function sortiert<T extends { id: string }>(eintraege: T[], reihenfolge?: string[]): T[] {
  if (!reihenfolge?.length) return eintraege;
  const pos = (id: string) => { const i = reihenfolge.indexOf(id); return i < 0 ? reihenfolge.length + eintraege.findIndex((x) => x.id === id) : i; };
  return [...eintraege].sort((a, b) => pos(a.id) - pos(b.id));
}

// --- Adresslisten -------------------------------------------------------------
export type AdresslistenArt = 'internet' | 'email';
export interface Adresseintrag { id: string; text: string; ziel: string; geschuetzt?: boolean }
export const MAX_EIGENE_ADRESSEN = 48;
const VORGABEN: Record<AdresslistenArt, Adresseintrag[]> = {
  internet: [
    { id: 'ris', text: 'Rechtsinformationssystem des Bundes (Vergaberecht)', ziel: 'https://www.ris.bka.gv.at/', geschuetzt: true },
    { id: 'usp', text: 'E-Rechnung an den Bund (Unternehmensserviceportal)', ziel: 'https://www.usp.gv.at/', geschuetzt: true },
  ],
  email: [
    { id: 'neu', text: 'Neue Nachricht', ziel: '', geschuetzt: true },
    { id: 'ag', text: 'Auftraggeber laut Projektdaten', ziel: '{Auftraggeber}', geschuetzt: true },
  ],
};
const ADR_SCHLUESSEL = (a: AdresslistenArt) => `ausschreibung.adressen.${a}`;
export function adressenLesen(a: AdresslistenArt): Adresseintrag[] {
  let eigene: Adresseintrag[] = [];
  try { eigene = (JSON.parse(localStorage.getItem(ADR_SCHLUESSEL(a)) ?? '[]') as Adresseintrag[]).filter((x) => !x.geschuetzt).slice(0, MAX_EIGENE_ADRESSEN); } catch { /* leer */ }
  return [...VORGABEN[a], ...eigene];
}
const adressenSchreiben = (a: AdresslistenArt, liste: Adresseintrag[]) => localStorage.setItem(ADR_SCHLUESSEL(a), JSON.stringify(liste.filter((x) => !x.geschuetzt)));

const T = ({ t, i }: { t: string; i: number }) => <>{t.slice(0, i)}<u>{t[i]}</u>{t.slice(i + 1)}</>;

export function AdresslistenDialog({ art, auftraggeberMail, onClose }: { art: AdresslistenArt; auftraggeberMail?: string; onClose: () => void }) {
  const [liste, setListe] = useState(() => adressenLesen(art));
  const [sel, setSel] = useState(0);
  const [text, setText] = useState('');
  const [ziel, setZiel] = useState('');
  const [fehler, setFehler] = useState<string | null>(null);
  const titel = art === 'internet' ? 'Diverse Internetlinks' : 'Diverse E-Mailadressen';
  const eigene = liste.filter((x) => !x.geschuetzt).length;
  const e = liste[sel];
  const pruefen = (z: string) => {
    if (art === 'internet') { try { const u = new URL(z); if (!/^https?:$/.test(u.protocol)) throw new Error(); return true; } catch { setFehler('Bitte eine vollständige Internetadresse mit https:// eingeben.'); return false; } }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(z)) { setFehler('Bitte eine gültige E-Mail-Adresse eingeben.'); return false; }
    return true;
  };
  const speichern = (neu: Adresseintrag[]) => { setListe(neu); adressenSchreiben(art, neu); };
  const hinzufuegen = () => {
    setFehler(null);
    if (eigene >= MAX_EIGENE_ADRESSEN) { setFehler(`Es sind höchstens ${MAX_EIGENE_ADRESSEN} eigene Einträge möglich (zusammen mit den zwei vorgegebenen 50).`); return; }
    if (!pruefen(ziel.trim())) return;
    speichern([...liste, { id: `a${Date.now().toString(36)}`, text: text.trim() || ziel.trim(), ziel: ziel.trim() }]);
    setSel(liste.length); setText(''); setZiel('');
  };
  const aendern = () => {
    setFehler(null);
    if (!e || e.geschuetzt) return;
    if (!pruefen(ziel.trim())) return;
    speichern(liste.map((x, i) => (i === sel ? { ...x, text: text.trim() || ziel.trim(), ziel: ziel.trim() } : x)));
  };
  const loeschen = () => { if (!e || e.geschuetzt) return; speichern(liste.filter((_, i) => i !== sel)); setSel(Math.max(0, sel - 1)); };
  const aufrufen = () => {
    if (!e) return;
    if (art === 'internet') { window.open(e.ziel, '_blank', 'noopener'); return; }
    const an = e.ziel === '{Auftraggeber}' ? auftraggeberMail ?? '' : e.ziel;
    if (e.ziel === '{Auftraggeber}' && !an) { setFehler('In den Projektdaten ist keine E-Mail-Adresse des Auftraggebers eingetragen.'); return; }
    window.location.href = `mailto:${an}`;
  };
  const waehlen = (i: number) => { setSel(i); const x = liste[i]; setFehler(null); if (x && !x.geschuetzt) { setText(x.text); setZiel(x.ziel); } else { setText(''); setZiel(''); } };

  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal qm-dialog" role="dialog" aria-label={titel} onKeyDown={(ev) => ev.key === 'Escape' && onClose()}>
        <header><strong>{titel}</strong><button className="psd-x" aria-label="Schließen" onClick={onClose}>✕</button></header>
        <div className="qm-inhalt">
          <div className="qm-liste" role="listbox" aria-label={titel}>
            {liste.map((x, i) => (
              <div key={x.id} role="option" aria-selected={i === sel} className={`${i === sel ? 'sel' : ''}${x.geschuetzt ? ' geschuetzt' : ''}`} onClick={() => waehlen(i)} onDoubleClick={aufrufen}>
                {x.geschuetzt && <span aria-label="geschützt" title="Vorgegebener Eintrag: nicht änderbar, nicht löschbar">🔒 </span>}{x.text}<span className="muted small"> {x.ziel && x.ziel !== '{Auftraggeber}' ? x.ziel : ''}</span>
              </div>
            ))}
          </div>
          <div className="qm-felder">
            <label>Bezeichnung<input aria-label="Bezeichnung" value={text} onChange={(ev) => setText(ev.target.value)} maxLength={80} /></label>
            <label>{art === 'internet' ? 'Internetadresse' : 'E-Mail-Adresse'}<input aria-label={art === 'internet' ? 'Internetadresse' : 'E-Mail-Adresse'} value={ziel} onChange={(ev) => setZiel(ev.target.value)} maxLength={300} placeholder={art === 'internet' ? 'https://' : 'name@firma.at'} /></label>
            <p className="small muted">{eigene} von {MAX_EIGENE_ADRESSEN} eigenen Einträgen. Die zwei vorgegebenen Einträge lassen sich weder ändern noch löschen.</p>
            {fehler && <p className="small warn" role="alert">{fehler}</p>}
          </div>
        </div>
        <footer>
          <button className="btn primary" disabled={!e} onClick={aufrufen}>{art === 'internet' ? <T t="Aufrufen" i={1} /> : <T t="Nachricht erstellen" i={0} />}</button>
          <span className="spacer" />
          <button className="btn" onClick={hinzufuegen}><T t="Speichern als neu" i={0} /></button>
          <button className="btn" disabled={!e || e.geschuetzt} onClick={aendern}><T t="Ändern" i={0} /></button>
          <button className="btn" disabled={!e || e.geschuetzt} onClick={loeschen}><T t="Löschen" i={0} /></button>
          <button className="btn" onClick={onClose}>Schließen</button>
        </footer>
      </div>
    </div>
  );
}

// --- Quick-Menü anpassen ----------------------------------------------------------
export function QuickMenueDialog({ gruppen, schluessel, einstellung, setzen, onClose }: {
  gruppen: LeistenGruppe[]; schluessel: string; einstellung: LeistenEinstellung; setzen: (e: LeistenEinstellung) => void; onClose: () => void;
}) {
  const [gid, setGid] = useState(gruppen[0]?.id ?? '');
  const [sel, setSel] = useState<string | null>(null);
  const [o, setO] = useState<QmOptionen>(qmLesen);
  const [meldung, setMeldung] = useState<{ t: string; fehler?: boolean } | null>(null);
  const datei = useRef<HTMLInputElement>(null);
  const g = gruppen.find((x) => x.id === gid);
  const eintraege = g ? sortiert(g.eintraege, einstellung.reihenfolge?.[g.id]) : [];
  const opt = (n: Partial<QmOptionen>) => { const x = { ...o, ...n }; setO(x); qmSchreiben(x); };
  const sichtbar = (id: string) => !einstellung.versteckt.includes(`${gid}/${id}`);
  const umschalten = (id: string, ja: boolean) => {
    const k = `${gid}/${id}`;
    setzen({ ...einstellung, versteckt: ja ? einstellung.versteckt.filter((x) => x !== k) : [...einstellung.versteckt.filter((x) => x !== k), k] });
  };
  const verschieben = (d: -1 | 1) => {
    if (!g || !sel) return;
    const ids = eintraege.map((x) => x.id);
    const i = ids.indexOf(sel), j = i + d;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    setzen({ ...einstellung, reihenfolge: { ...einstellung.reihenfolge, [g.id]: ids } });
  };
  const profilSpeichern = () => {
    const leisten: Record<string, unknown> = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!;
      if (k.startsWith('ausschreibung.leiste.')) { try { leisten[k.slice('ausschreibung.leiste.'.length)] = JSON.parse(localStorage.getItem(k)!); } catch { /* übergehen */ } }
    }
    leisten[schluessel] = einstellung;
    const profil = { typ: 'quickmenue-profil', version: 1, optionen: o, leisten, adressen: { internet: adressenLesen('internet').filter((x) => !x.geschuetzt), email: adressenLesen('email').filter((x) => !x.geschuetzt) } };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(profil, null, 2)], { type: 'application/json' }));
    a.download = 'Quickmenue-Profil.qmprofil.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    setMeldung({ t: 'Profil gespeichert.' });
  };
  const profilLaden = async (f: File) => {
    try {
      const p = JSON.parse(await f.text()) as { typ?: string; optionen?: Partial<QmOptionen>; leisten?: Record<string, LeistenEinstellung>; adressen?: Partial<Record<AdresslistenArt, Adresseintrag[]>> };
      if (p.typ !== 'quickmenue-profil') throw new Error('Die Datei ist kein Quick-Menü-Profil.');
      const neu = { ...QM_STANDARD, ...p.optionen };
      for (const [k, v] of Object.entries(p.leisten ?? {})) if (/^[\w-]+$/.test(k) && v && Array.isArray(v.versteckt)) localStorage.setItem(LEISTEN_SCHLUESSEL(k), JSON.stringify(v));
      for (const a of ['internet', 'email'] as const) if (Array.isArray(p.adressen?.[a])) adressenSchreiben(a, p.adressen![a]!.filter((x) => typeof x?.ziel === 'string').slice(0, MAX_EIGENE_ADRESSEN));
      const eig = p.leisten?.[schluessel];
      if (eig && Array.isArray(eig.versteckt)) setzen({ ...einstellung, ...eig });
      setO(neu); qmSchreiben(neu);
      setMeldung({ t: `Profil „${f.name}“ geladen.` });
    } catch (e) { setMeldung({ t: (e as Error).message || 'Profil konnte nicht gelesen werden.', fehler: true }); }
  };
  const janein = (wert: boolean, set: (v: boolean) => void, label: string) => (
    <select aria-label={label} value={wert ? 'ja' : 'nein'} onChange={(ev) => set(ev.target.value === 'ja')}><option value="ja">Ja</option><option value="nein">Nein</option></select>
  );

  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal qm-dialog qm-anpassen" role="dialog" aria-label="Quick-Menü anpassen" onKeyDown={(ev) => ev.key === 'Escape' && onClose()}>
        <header><strong>Quick-Menü anpassen</strong><button className="psd-x" aria-label="Schließen" onClick={onClose}>✕</button></header>
        <div className="qm-inhalt">
          <fieldset className="rd-gruppe qm-eintraege">
            <legend>Verknüpfungen</legend>
            <label>Gruppe<select aria-label="Gruppe" value={gid} onChange={(ev) => { setGid(ev.target.value); setSel(null); }}>
              {gruppen.map((x) => <option key={x.id} value={x.id}>{x.titel}</option>)}
            </select></label>
            <div className="qm-liste" role="listbox" aria-label="Verknüpfungen">
              {eintraege.map((x) => (
                <div key={x.id} role="option" aria-selected={sel === x.id} className={sel === x.id ? 'sel' : ''} onClick={() => setSel(x.id)}>
                  <span className="qm-text">{x.text}</span>
                  {janein(sichtbar(x.id), (v) => umschalten(x.id, v), `${x.text} sichtbar`)}
                </div>
              ))}
            </div>
            <div className="row"><button className="btn" disabled={!sel} onClick={() => verschieben(-1)}><T t="Auf" i={0} /></button><button className="btn" disabled={!sel} onClick={() => verschieben(1)}><T t="Ab" i={1} /></button></div>
          </fieldset>
          <fieldset className="rd-gruppe qm-optionen">
            <legend>Optionen</legend>
            <label>Quick Menü anzeigen{janein(o.anzeigen, (v) => opt({ anzeigen: v }), 'Quick Menü anzeigen')}</label>
            <label>Immer im Vordergrund{janein(o.vordergrund, (v) => opt({ vordergrund: v }), 'Immer im Vordergrund')}</label>
            <label>Letztes Projekt laden{janein(o.letztesProjekt, (v) => opt({ letztesProjekt: v }), 'Letztes Projekt laden')}</label>
            <label>Ansicht<select aria-label="Ansicht" value={o.ansicht} onChange={(ev) => opt({ ansicht: ev.target.value as QmOptionen['ansicht'] })}><option value="baum">Baumliste</option><option value="symbol">Symbolliste</option></select></label>
            <div className="row qm-profil">
              <button className="btn" onClick={() => datei.current?.click()}><T t="Profil laden …" i={7} /></button>
              <button className="btn" onClick={profilSpeichern}><T t="Profil speichern …" i={7} /></button>
              <input ref={datei} type="file" accept=".json,application/json" hidden aria-label="Profildatei" onChange={(ev) => { const f = ev.target.files?.[0]; if (f) void profilLaden(f); ev.target.value = ''; }} />
            </div>
            {meldung && <p className={`small ${meldung.fehler ? 'warn' : 'muted'}`} role="status">{meldung.t}</p>}
          </fieldset>
        </div>
        <footer><span className="small muted">Eigene Ebenen oder Programmaufrufe lassen sich nicht hinzufügen.</span><span className="spacer" /><button className="btn primary" onClick={onClose}>OK</button></footer>
      </div>
    </div>
  );
}
