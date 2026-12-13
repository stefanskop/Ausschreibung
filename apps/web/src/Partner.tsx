import { useEffect, useState } from 'react';
import { neuerPartner, partnerName, PARTNER_ROLLEN, type Partner, type Projektpartner } from '@ausschreibung/core';
import { api, type LvSummary, type Projekt } from './api';
import { darfBearbeiten, useBenutzer } from './App';

type Feld = 'firma' | 'ansprechpartner' | 'strasse' | 'plz' | 'ort' | 'telefon' | 'email' | 'anmerkung';

/** Projektpartner (Adressen der Beteiligten) eines Projekts */
export function PartnerSeite({ projektId, onClose }: { projektId: string; onClose: () => void }) {
  const darf = darfBearbeiten(useBenutzer());
  const [projekt, setProjekt] = useState<Projekt | null>(null);
  const [pp, setPp] = useState<Projektpartner>({ partner: [] });
  const [vorschlaege, setVorschlaege] = useState<Partner[]>([]);
  const [adressbuch, setAdressbuch] = useState<(Partner & { projekt: string })[]>([]);
  const [lvs, setLvs] = useState<LvSummary[]>([]);
  const [dirty, setDirty] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [meldung, setMeldung] = useState<{ text: string; fehler?: boolean } | null>(null);
  const [suche, setSuche] = useState('');

  const laden = async () => {
    try {
      const p = await api.projekt(projektId);
      setProjekt(p);
      setPp(p.partner?.partner ? p.partner : { partner: [] });
      setVorschlaege((await api.konto(projektId)).partnerVorschlaege);
      setDirty(false);
    } catch (e) { setFehler(String((e as Error).message ?? e)); }
  };
  useEffect(() => {
    laden();
    api.adressbuchMitPm().then(setAdressbuch).catch(() => setAdressbuch([]));
    api.list(undefined, projektId).then(setLvs).catch(() => setLvs([]));
  }, [projektId]);

  if (fehler) return <main className="pad"><div className="error">{fehler}</div><button className="btn" onClick={onClose}>Zurück</button></main>;
  if (!projekt) return <main className="pad muted">Lade …</main>;

  const aendern = (fn: (x: Projektpartner) => void) => { const n = structuredClone(pp); fn(n); setPp(n); setDirty(true); };
  const pAendern = (id: string, fn: (x: Partner) => void) => aendern((x) => { const t = x.partner.find((y) => y.id === id); if (t) fn(t); });
  const speichern = async () => {
    try { await api.modulSpeichern(projektId, 'partner', pp); setMeldung({ text: 'Projektpartner gespeichert.' }); await laden(); }
    catch (e) { setMeldung({ text: (e as Error).message, fehler: true }); }
  };
  const offen = vorschlaege.filter((v) => !pp.partner.some((p) => p.lvIds?.some((id) => v.lvIds?.includes(id))));
  const treffer = suche.trim().length >= 2 ? adressbuch.filter((a) => `${a.firma ?? ''} ${a.ansprechpartner ?? ''} ${a.ort ?? ''}`.toLowerCase().includes(suche.trim().toLowerCase())).slice(0, 8) : [];
  const feld = (p: Partner, f: Feld, ph?: string, cls = '') => (
    <input key={`${p.id}-${f}-${p[f] ?? ''}`} className={cls} disabled={!darf} placeholder={ph} defaultValue={p[f] ?? ''}
      onBlur={(e) => { const v = e.target.value.trim() || undefined; if (v !== p[f]) pAendern(p.id, (t) => { t[f] = v; }); }} />
  );

  return (
    <main className="pad partner">
      <div className="row center">
        <button className="btn small" onClick={onClose}>← Zurück</button>
        <h2 style={{ margin: 0 }}>Projektpartner · {projekt.nummer ? `${projekt.nummer} ` : ''}{projekt.name}</h2>
        <span className="spacer" />
        {meldung && <span className={meldung.fehler ? 'error-text' : 'muted'}>{meldung.text}</span>}
        {darf && <button className="btn primary" disabled={!dirty} onClick={speichern}>Speichern</button>}
      </div>

      {darf && (
        <div className="row center" style={{ margin: '10px 0' }}>
          <button className="btn small" onClick={() => aendern((x) => { x.partner.push(neuerPartner()); })}>+ Partner</button>
          {offen.length > 0 && <button className="btn small" onClick={() => aendern((x) => { x.partner.push(...offen); })}>Auftragnehmer aus den Aufträgen übernehmen ({offen.length})</button>}
          <span className="spacer" />
          <div className="ab-suche">
            <input placeholder="Aus anderen Projekten übernehmen: Name suchen …" value={suche} onChange={(e) => setSuche(e.target.value)} />
            {treffer.length > 0 && (
              <ul>
                {treffer.map((a) => (
                  <li key={a.id} onClick={() => { const { projekt: _, ...rest } = a; aendern((x) => { x.partner.push({ ...rest, id: neuerPartner().id, lvIds: undefined }); }); setSuche(''); }}>
                    <strong>{partnerName(a)}</strong> <span className="muted small">{[a.rolle, a.ort, `aus „${a.projekt}“`].filter(Boolean).join(' · ')}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <table className="grid partner-tabelle">
        <thead><tr><th>Rolle</th><th>Firma</th><th>Ansprechpartner</th><th>Adresse</th><th>Telefon</th><th>E-Mail</th><th>Aufträge</th><th>Anmerkung</th><th /></tr></thead>
        <tbody>
          {pp.partner.map((p) => (
            <tr key={p.id}>
              <td>
                <select disabled={!darf} value={p.rolle} onChange={(e) => pAendern(p.id, (t) => { t.rolle = e.target.value; })}>
                  {[...PARTNER_ROLLEN, ...(PARTNER_ROLLEN.includes(p.rolle as never) ? [] : [p.rolle])].map((r) => <option key={r}>{r}</option>)}
                </select>
              </td>
              <td>{feld(p, 'firma', 'Firma')}</td>
              <td>{feld(p, 'ansprechpartner', 'Name')}</td>
              <td className="nowrap">{feld(p, 'strasse', 'Straße')}<br />{feld(p, 'plz', 'PLZ', 'w4')} {feld(p, 'ort', 'Ort', 'w8')}</td>
              <td>{feld(p, 'telefon', 'Telefon')}</td>
              <td>{feld(p, 'email', 'E-Mail')}{p.email && <a className="small" href={`mailto:${p.email}`}> ✉</a>}</td>
              <td className="small">{(p.lvIds ?? []).map((id) => lvs.find((l) => l.id === id)).filter(Boolean).map((l) => <div key={l!.id}>{[l!.lvCode, l!.lvBezeichnung].filter(Boolean).join(' ')}</div>)}</td>
              <td>{feld(p, 'anmerkung')}</td>
              <td>{darf && <button className="btn tiny" title="Entfernen" onClick={() => { if (confirm(`${partnerName(p)} entfernen?`)) aendern((x) => { x.partner = x.partner.filter((y) => y.id !== p.id); }); }}>×</button>}</td>
            </tr>
          ))}
          {!pp.partner.length && <tr><td colSpan={9} className="muted">Noch keine Projektpartner erfasst.</td></tr>}
        </tbody>
      </table>
    </main>
  );
}
