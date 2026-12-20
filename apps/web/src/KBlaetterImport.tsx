import { useEffect, useMemo, useState } from 'react';
import { allePositionen, formatDecimal, kBlaetterAusLv, kBlaetterImportieren, mittellohn, positionsSchluessel, zuschlagSumme, type KBlaetter, type KImportOptionen, type Leistungsverzeichnis } from '@ausschreibung/core';
import { api, type LvSummary } from './api';
import { LV_ART_TEXT } from './ProjektOeffnen';

/**
 * K-Blätter importieren: K3 (Mittellohn), K6 (Gesamtzuschlag), K7 (Positionskalkulationen) und Kalkulationsvariablen
 * aus einem anderen Projekt dieses Programms oder aus einer K-Blätter-Arbeitsmappe (Excel). K7 wird über die
 * Positionsnummer zugeordnet.
 */
export function KBlaetterImport({ lv, mutate, meldung, onClose }: {
  lv: Leistungsverzeichnis;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  meldung: (text: string, fehler?: boolean) => void;
  onClose: () => void;
}) {
  const [art, setArt] = useState<'projekt' | 'datei'>('projekt');
  const [liste, setListe] = useState<LvSummary[] | null>(null);
  const [quelleId, setQuelleId] = useState('');
  const [kb, setKb] = useState<KBlaetter | null>(null);
  const [laedt, setLaedt] = useState(false);
  const [fehler, setFehler] = useState('');
  const [o, setO] = useState<Required<Pick<KImportOptionen, 'k3' | 'k6' | 'k7' | 'variablen'>>>({ k3: true, k6: true, k7: 'leere', variablen: true });

  useEffect(() => { api.list().then((l) => setListe(l.filter((x) => x.art !== 'leistungsbuch' && x.id !== lv.id))).catch(() => setListe([])); }, [lv.id]);

  const laden = async (f: () => Promise<KBlaetter>) => {
    setLaedt(true); setFehler(''); setKb(null);
    try { setKb(await f()); } catch (e) { setFehler((e as Error).message); } finally { setLaedt(false); }
  };
  const projektWaehlen = (id: string) => {
    setQuelleId(id);
    if (id) void laden(async () => {
      const s = await api.get(id);
      if (!s.lv.kalkulation) throw new Error('Dieses Projekt hat keine Kalkulation.');
      return kBlaetterAusLv(s.lv);
    });
  };

  const ziel = useMemo(() => new Map([...allePositionen(lv)].filter((x) => x.pos.einheit !== undefined).map((x) => [positionsSchluessel(x.nr, x.pos.mfv), x.pos])), [lv]);
  const k7 = kb ? Object.keys(kb.positionen) : [];
  const passend = k7.filter((s) => ziel.has(s));
  const belegt = passend.filter((s) => lv.kalkulation?.positionen[ziel.get(s)!.id]);
  const g = kb?.grundlagen;
  const ml = g?.arbeitskraefte.length ? mittellohn(g) : undefined;

  const uebernehmen = () => {
    if (!kb) return;
    let r: ReturnType<typeof kBlaetterImportieren> | undefined;
    if (!mutate((d) => { r = kBlaetterImportieren(d, kb, o); }) || !r) return;
    const teile = [r.k3 && 'K3', r.k6 && 'K6', r.variablen && `${r.variablen} Variable(n)`, `${r.k7} K7-Blätter`].filter(Boolean).join(', ');
    const hinweise = [r.vorhanden.length && `${r.vorhanden.length} bereits kalkuliert`, r.ohneZiel.length && `${r.ohneZiel.length} ohne passende Position`, r.andereEinheit.length && `${r.andereEinheit.length} mit anderer Einheit (${r.andereEinheit.slice(0, 5).join(', ')})`].filter(Boolean).join(', ');
    meldung(`Aus „${kb.quelle}“ übernommen: ${teile}${hinweise ? `; nicht übernommen: ${hinweise}` : ''}. Rückgängig mit Strg+Z.`);
    onClose();
  };

  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal druck-dialog kblaetter-import" role="dialog" aria-label="K-Blätter importieren">
        <header><strong>K-Blätter importieren (K3, K6, K7)</strong></header>
        <div className="pad">
          <div className="row center">
            <label className="inline"><input type="radio" checked={art === 'projekt'} onChange={() => { setArt('projekt'); setKb(null); }} /> aus anderem Projekt</label>
            <label className="inline"><input type="radio" checked={art === 'datei'} onChange={() => { setArt('datei'); setKb(null); }} /> aus Excel-Datei (K-Blätter)</label>
          </div>
          {art === 'projekt' ? (
            <label className="pd-feld">Projekt / LV
              <select value={quelleId} aria-label="Quellprojekt" onChange={(e) => projektWaehlen(e.target.value)}>
                <option value="">{liste === null ? 'Lade …' : '– Projekt wählen –'}</option>
                {(liste ?? []).map((x) => <option key={x.id} value={x.id}>{[x.vorhaben, x.lvCode, x.lvBezeichnung].filter(Boolean).join(' · ')} ({LV_ART_TEXT[x.art] ?? x.art})</option>)}
              </select>
            </label>
          ) : (
            <label className="pd-feld">Datei (.xlsx, z.B. „K-Blätter (Excel)“ eines anderen Projekts)
              <input type="file" accept=".xlsx" aria-label="K-Blätter-Datei" onChange={(e) => { const f = e.target.files?.[0]; if (f) void laden(() => api.kBlaetterLesen(f)); }} />
            </label>
          )}
          {laedt && <p className="muted small">Lade …</p>}
          {fehler && <p className="fehler small">{fehler}</p>}
          {kb && (
            <>
              <p className="small">Quelle: <b>{kb.quelle}</b></p>
              <fieldset className="pd-schutz">
                <legend>Übernehmen</legend>
                <label className="inline"><input type="checkbox" disabled={!g?.arbeitskraefte.length} checked={o.k3 && !!g?.arbeitskraefte.length} onChange={(e) => setO({ ...o, k3: e.target.checked })} /> K3 Mittellohn{ml ? ` – ${g!.arbeitskraefte.length} Arbeitskräfte, Mittellohnkosten ${formatDecimal(ml.mittellohnkosten, 2)} €/h` : ' (nicht enthalten)'}</label>
                <label className="inline"><input type="checkbox" disabled={!g} checked={o.k6 && !!g} onChange={(e) => setO({ ...o, k6: e.target.checked })} /> K6 Gesamtzuschlag{g ? ` – Lohn ${formatDecimal((Number(zuschlagSumme(g.zuschlagLohn)) / 1e6).toFixed(2))} %, Sonstiges ${formatDecimal((Number(zuschlagSumme(g.zuschlagSonstiges)) / 1e6).toFixed(2))} %` : ' (nicht enthalten)'}</label>
                <label className="inline"><input type="checkbox" disabled={!g?.variablen?.length} checked={o.variablen && !!g?.variablen?.length} onChange={(e) => setO({ ...o, variablen: e.target.checked })} /> Kalkulationsvariablen{g?.variablen?.length ? ` – ${g.variablen.map((v) => v.name).join(', ')}` : ' (keine)'}</label>
                <label className="inline">K7 Positionskalkulationen ({k7.length} in der Quelle, {passend.length} passen zu Positionen dieses LV{belegt.length ? `, ${belegt.length} davon bereits kalkuliert` : ''})
                  <select value={o.k7} aria-label="K7 übernehmen" onChange={(e) => setO({ ...o, k7: e.target.value as typeof o.k7 })}>
                    <option value="leere">nur Positionen ohne Kalkulation</option>
                    <option value="alle">alle passenden (vorhandene überschreiben)</option>
                    <option value="keine">keine</option>
                  </select>
                </label>
              </fieldset>
              <p className="muted small">K7-Blätter werden über die Positionsnummer zugeordnet; Positionen mit anderer Einheit bleiben unverändert. Danach „Preise ins LV übernehmen“, um die Einheitspreise zu setzen.</p>
            </>
          )}
        </div>
        <footer className="row end">
          <button className="btn primary" disabled={!kb} onClick={uebernehmen}>Übernehmen</button>
          <button className="btn" onClick={onClose}>Abbrechen</button>
        </footer>
      </div>
    </div>
  );
}
