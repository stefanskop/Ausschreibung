import { useEffect, useMemo, useState } from 'react';
import { allePositionen, formatDecimal, toPlainText, type LbAuswahl, type Leistungsverzeichnis, type UebernahmeOptionen } from '@ausschreibung/core';
import { api, type LvSummary } from './api';
import { RichTextView } from './RichTextView';

/** Auswahl von Positionen aus einem Leistungsbuch oder einem Vorlage-LV zur Übernahme ins LV. */
export function LeistungsbuchDialog({
  lv,
  onClose,
  onUebernehmen,
}: {
  lv: Leistungsverzeichnis;
  onClose: () => void;
  onUebernehmen: (lbId: string, auswahl: LbAuswahl[], optionen: UebernahmeOptionen) => Promise<void>;
}) {
  const [quelle, setQuelle] = useState<'leistungsbuch' | 'lv'>('leistungsbuch');
  const [optionen, setOptionen] = useState<UebernahmeOptionen>({ langtexte: true, vorbemerkungen: true });
  const [liste, setListe] = useState<LvSummary[] | null>(null);
  const [lb, setLb] = useState<Leistungsverzeichnis | null>(null);
  const [ulgId, setUlgId] = useState<string | null>(null);
  const [suche, setSuche] = useState('');
  const [gewaehlt, setGewaehlt] = useState<Map<string, Set<string>>>(new Map());
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setListe(null); setLb(null); setGewaehlt(new Map()); setUlgId(null);
    const p = quelle === 'leistungsbuch' ? api.list('leistungsbuch') : api.list().then((l) => l.filter((x) => x.art !== 'leistungsbuch' && x.id !== lv.id));
    p.then((l) => {
      setListe(l);
      if (l.length === 1) laden(l[0]!.id);
    }).catch((e) => setFehler(e.message));
  }, [quelle]);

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
  /** Vorschau: Gruppen, die im LV neu angelegt werden */
  const neueGruppen = useMemo(() => {
    if (!lb) return [];
    const out = new Set<string>();
    for (const gtId of gewaehlt.keys())
      for (const lg of lb.leistungsgruppen)
        for (const u of lg.ulgs)
          if (u.grundtexte.some((g) => g.id === gtId)) {
            const lgZ = lv.leistungsgruppen.find((l) => l.nr === lg.nr);
            if (!lgZ) out.add(`LG ${lg.nr}`);
            if (!lgZ?.ulgs.some((x) => x.nr === u.nr)) out.add(`ULG ${lg.nr}${u.nr}`);
          }
    return [...out];
  }, [gewaehlt, lb, lv]);

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <header>
          <strong>Übernehmen aus</strong>
          <select value={quelle} onChange={(e) => setQuelle(e.target.value as 'leistungsbuch' | 'lv')}>
            <option value="leistungsbuch">Leistungsbuch</option>
            <option value="lv">anderem LV (Vorlage)</option>
          </select>
          <select value={lb?.id ?? ''} onChange={(e) => laden(e.target.value)}>
            <option value="" disabled>{quelle === 'leistungsbuch' ? 'Leistungsbuch' : 'LV'} wählen …</option>
            {liste?.map((l) => <option key={l.id} value={l.id}>{l.lvCode} {l.lvBezeichnung} {l.vorhaben && `(${l.vorhaben})`}</option>)}
          </select>
          <input className="search" placeholder="Suchen" value={suche} onChange={(e) => setSuche(e.target.value)} />
          <span className="spacer" />
          <button className="btn small" onClick={onClose}>Schließen</button>
        </header>
        {fehler && <div className="error">{fehler}</div>}
        {liste?.length === 0 && quelle === 'lv' && <div className="pad muted">Es gibt kein weiteres LV, das als Vorlage dienen kann.</div>}
        {liste?.length === 0 && quelle === 'leistungsbuch' && <div className="pad muted">Noch kein Leistungsbuch importiert. Importieren Sie eine ONLB-Datei (oder das ZIP) auf der Startseite unter „Leistungsbücher“.</div>}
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
                      {quelle === 'lv' && p.einheit !== undefined && <span className="muted small">{p.menge ? formatDecimal(p.menge, 2) : ''}{p.einheitspreis ? ` · EP ${formatDecimal(p.einheitspreis)}` : ''}</span>}
                      {vorhanden && <span className="badge">im LV</span>}
                    </label>
                  );
                })}
              </div>
            ))}
          </section>
        </div>
        <footer>
          <span className="muted">{anzahl} Position(en) ausgewählt{neueGruppen.length ? ` · neu angelegt werden: ${neueGruppen.join(', ')}` : ''}</span>
          <span className="spacer" />
          <label className="inline small"><input type="checkbox" checked={optionen.langtexte !== false} onChange={(e) => setOptionen((o) => ({ ...o, langtexte: e.target.checked }))} /> Langtexte</label>
          <label className="inline small" title="Vorbemerkungen der neu angelegten Leistungs- und Unterleistungsgruppen"><input type="checkbox" checked={optionen.vorbemerkungen !== false} onChange={(e) => setOptionen((o) => ({ ...o, vorbemerkungen: e.target.checked }))} /> Vorbemerkungen</label>
          {quelle === 'lv' && <>
            <label className="inline small"><input type="checkbox" checked={!!optionen.mengen} onChange={(e) => setOptionen((o) => ({ ...o, mengen: e.target.checked }))} /> Mengen</label>
            <label className="inline small"><input type="checkbox" checked={!!optionen.mengenermittlung} onChange={(e) => setOptionen((o) => ({ ...o, mengenermittlung: e.target.checked }))} /> Mengenermittlung</label>
            <label className="inline small"><input type="checkbox" checked={!!optionen.preise} onChange={(e) => setOptionen((o) => ({ ...o, preise: e.target.checked }))} /> Preise</label>
          </>}
          <button className="btn primary" disabled={!lb || anzahl === 0 || busy} onClick={async () => {
            setBusy(true);
            try {
              await onUebernehmen(lb!.id, [...gewaehlt].map(([grundtextId, ids]) => ({ grundtextId, positionIds: [...ids] })), quelle === 'lv' ? optionen : { langtexte: optionen.langtexte, vorbemerkungen: optionen.vorbemerkungen });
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
