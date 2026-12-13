import { useEffect, useMemo, useState } from 'react';
import { allePositionen, toPlainText, type LbAuswahl, type Leistungsverzeichnis } from '@ausschreibung/core';
import { api, type LvSummary } from './api';
import { RichTextView } from './RichTextView';

/** Auswahl von Positionen aus einem Leistungsbuch zur Übernahme ins LV. */
export function LeistungsbuchDialog({
  lv,
  onClose,
  onUebernehmen,
}: {
  lv: Leistungsverzeichnis;
  onClose: () => void;
  onUebernehmen: (lbId: string, auswahl: LbAuswahl[]) => Promise<void>;
}) {
  const [liste, setListe] = useState<LvSummary[] | null>(null);
  const [lb, setLb] = useState<Leistungsverzeichnis | null>(null);
  const [ulgId, setUlgId] = useState<string | null>(null);
  const [suche, setSuche] = useState('');
  const [gewaehlt, setGewaehlt] = useState<Map<string, Set<string>>>(new Map());
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.list('leistungsbuch').then((l) => {
      setListe(l);
      if (l.length === 1) laden(l[0]!.id);
    }).catch((e) => setFehler(e.message));
  }, []);

  const laden = (id: string) => {
    setLb(null);
    setGewaehlt(new Map());
    api.get(id).then((s) => setLb(s.lv)).catch((e) => setFehler(e.message));
  };

  const imLv = useMemo(() => new Set([...allePositionen(lv)].map((k) => k.nr)), [lv]);

  /** Angezeigte Grundtexte: gewählte ULG oder Suchtreffer im ganzen LB */
  const grundtexte = useMemo(() => {
    if (!lb) return [];
    const q = suche.trim().toLowerCase();
    const out: { lgNr: string; ulgNr: string; gt: Leistungsverzeichnis['leistungsgruppen'][number]['ulgs'][number]['grundtexte'][number] }[] = [];
    for (const lg of lb.leistungsgruppen)
      for (const ulg of lg.ulgs)
        for (const gt of ulg.grundtexte) {
          if (q) {
            const hay = `${lg.nr}${ulg.nr}${gt.nr} ${toPlainText(gt.grundtext?.langtext)} ${gt.positionen.map((p) => p.stichwort ?? p.stichwortKurz ?? '').join(' ')}`.toLowerCase();
            if (!hay.includes(q)) continue;
          } else if (ulg.id !== ulgId) continue;
          out.push({ lgNr: lg.nr, ulgNr: ulg.nr, gt });
          if (out.length >= 150) return out;
        }
    return out;
  }, [lb, ulgId, suche]);

  const toggle = (gtId: string, posId: string) => {
    setGewaehlt((cur) => {
      const next = new Map(cur);
      const set = new Set(next.get(gtId) ?? []);
      if (set.has(posId)) set.delete(posId); else set.add(posId);
      if (set.size) next.set(gtId, set); else next.delete(gtId);
      return next;
    });
  };
  const anzahl = [...gewaehlt.values()].reduce((a, s) => a + s.size, 0);

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <header>
          <strong>Aus Leistungsbuch übernehmen</strong>
          <select value={lb?.id ?? ''} onChange={(e) => laden(e.target.value)}>
            <option value="" disabled>Leistungsbuch wählen …</option>
            {liste?.map((l) => <option key={l.id} value={l.id}>{l.lvCode} {l.lvBezeichnung} {l.vorhaben && `(${l.vorhaben})`}</option>)}
          </select>
          <input className="search" placeholder="Im Leistungsbuch suchen" value={suche} onChange={(e) => setSuche(e.target.value)} />
          <span className="spacer" />
          <button className="btn small" onClick={onClose}>Schließen</button>
        </header>
        {fehler && <div className="error">{fehler}</div>}
        {liste?.length === 0 && <div className="pad muted">Noch kein Leistungsbuch importiert. Importieren Sie eine ONLB-Datei (oder das ZIP) auf der Startseite unter „Leistungsbücher“.</div>}
        <div className="body">
          <aside className="tree">
            {lb?.leistungsgruppen.map((lg) => (
              <div key={lg.id}>
                <div className="node lg"><span className="nr">{lg.nr}</span> {lg.ueberschrift}</div>
                {lg.ulgs.map((u) => (
                  <div key={u.id} className={`node ulg ${ulgId === u.id && !suche ? 'sel' : ''}`} onClick={() => { setUlgId(u.id); setSuche(''); }}>
                    <span className="nr">{lg.nr}{u.nr}</span> {u.ueberschrift}
                  </div>
                ))}
              </div>
            ))}
          </aside>
          <section>
            {lb && grundtexte.length === 0 && <div className="pad muted">{suche ? 'Keine Treffer.' : 'Unterleistungsgruppe links auswählen oder suchen.'}</div>}
            {grundtexte.map(({ lgNr, ulgNr, gt }) => (
              <div key={gt.id} className="gt-card">
                <div className="mono"><strong>{lgNr}{ulgNr}{gt.nr}</strong></div>
                <RichTextView value={gt.grundtext?.langtext} />
                {gt.positionen.map((p) => {
                  const nr = `${lgNr}${ulgNr}${gt.nr}${p.ftnr ?? ''}`;
                  const vorhanden = imLv.has(nr);
                  return (
                    <label key={p.id} className={`pos ${vorhanden ? 'vorhanden' : ''}`} title={toPlainText(p.langtext)}>
                      <input type="checkbox" disabled={vorhanden} checked={gewaehlt.get(gt.id)?.has(p.id) ?? false} onChange={() => toggle(gt.id, p.id)} />
                      <span className="mono">{nr}</span>
                      <span>{p.stichwort ?? `${p.stichwortKurz ?? ''} ${p.stichwortLuecke ?? ''}`}</span>
                      <span className="muted">{p.einheit}</span>
                      {vorhanden && <span className="badge">im LV</span>}
                    </label>
                  );
                })}
              </div>
            ))}
          </section>
        </div>
        <footer>
          <span className="muted">{anzahl} Position(en) ausgewählt</span>
          <button className="btn primary" disabled={!lb || anzahl === 0 || busy} onClick={async () => {
            setBusy(true);
            try {
              await onUebernehmen(lb!.id, [...gewaehlt].map(([grundtextId, ids]) => ({ grundtextId, positionIds: [...ids] })));
            } catch (e) {
              setFehler((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}>Übernehmen</button>
        </footer>
      </div>
    </div>
  );
}
