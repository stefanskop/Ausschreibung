import { useEffect, useMemo, useRef, useState } from 'react';
import {
  allePositionen, aufmassblaetter, aufmassOperationenAnwenden, blattAuswerten, formatDecimal, newId, positionsSchluessel,
  type AufmassOperation, type Leistungsverzeichnis,
} from '@ausschreibung/core';
import { api, ApiError } from './api';

/**
 * Mobile Aufmaßerfassung für die Baustelle: Blatt wählen oder anlegen, Zeilen mit Position und Rechenansatz
 * erfassen, Fotos aufnehmen. Änderungen werden lokal gesammelt (auch ohne Netz) und beim Senden auf den
 * aktuellen Serverstand angewendet.
 */
interface Puffer { ops: AufmassOperation[]; blattId?: string }
const schluessel = (id: string) => `ausschreibung.mobil.${id}`;
const lesen = (id: string): Puffer => { try { return JSON.parse(localStorage.getItem(schluessel(id)) ?? '') as Puffer; } catch { return { ops: [] }; } };

async function fotoVerkleinern(datei: File): Promise<string> {
  const url = URL.createObjectURL(datei);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const f = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * f); c.height = Math.round(img.height * f);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.8);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function MobilAufmass({ id, onDesktop }: { id: string; onDesktop: () => void }) {
  const [server, setServer] = useState<{ lv: Leistungsverzeichnis; version: number } | null>(null);
  const [puffer, setPufferState] = useState<Puffer>(() => lesen(id));
  const [status, setStatus] = useState<{ text: string; fehler?: boolean } | null>(null);
  const [sendet, setSendet] = useState(false);
  const [pos, setPos] = useState('');
  const [formel, setFormel] = useState('');
  const [text, setText] = useState('');
  const [neuesBlatt, setNeuesBlatt] = useState<{ bezeichnung: string; bauteil: string } | null>(null);
  const senden = useRef<() => Promise<void>>(async () => undefined);

  const setPuffer = (p: Puffer) => { setPufferState(p); localStorage.setItem(schluessel(id), JSON.stringify(p)); };
  const laden = () => api.get(id).then((s) => setServer({ lv: s.lv, version: s.version })).catch((e) => setStatus({ text: `Laden nicht möglich: ${(e as Error).message}`, fehler: true }));
  useEffect(() => { void laden(); }, [id]);

  // Anzeige: Serverstand mit den noch nicht gesendeten Änderungen
  const lv = useMemo(() => {
    if (!server) return null;
    const d = structuredClone(server.lv);
    aufmassOperationenAnwenden(d, puffer.ops);
    return d;
  }, [server, puffer.ops]);
  const blaetter = lv ? aufmassblaetter(lv).filter((b) => b.status !== 'geprueft') : [];
  const blatt = blaetter.find((b) => b.id === puffer.blattId) ?? blaetter.at(-1);
  const positionen = useMemo(() => (lv ? [...allePositionen(lv)].filter((k) => k.pos.einheit !== undefined).map((k) => ({
    key: positionsSchluessel(k.nr, k.pos.mfv), text: k.pos.stichwort ?? [k.pos.stichwortKurz, k.pos.stichwortLuecke].filter(Boolean).join(' '), einheit: k.pos.einheit!,
  })) : []), [server]);
  const auswertung = useMemo(() => (lv && blatt ? blattAuswerten(lv, blatt) : undefined), [lv, blatt]);
  const vorschau = useMemo(() => {
    if (!lv || !blatt || !formel.trim()) return undefined;
    const probe = { ...blatt, zeilen: [...blatt.zeilen, { id: 'vorschau', position: pos.trim().toUpperCase(), formel }] };
    return blattAuswerten(lv, probe).zeilen.vorschau?.original;
  }, [lv, blatt, pos, formel]);
  const posInfo = positionen.find((p) => p.key === pos.trim().toUpperCase());
  const eigene = new Set(puffer.ops.flatMap((o) => (o.typ === 'zeile' ? [o.zeile.id] : [])));

  senden.current = async () => {
    if (!puffer.ops.length || sendet) return;
    setSendet(true);
    try {
      for (let versuch = 0; versuch < 3; versuch++) {
        const frisch = await api.get(id);
        const r = aufmassOperationenAnwenden(frisch.lv, puffer.ops);
        try {
          const neu = await api.save(frisch.lv, frisch.version);
          setServer({ lv: neu.lv, version: neu.version });
          setPuffer({ ...puffer, ops: [] });
          setStatus({ text: `Übertragen (${r.angewendet} Änderungen)${r.uebersprungen.length ? `. Nicht übernommen: ${r.uebersprungen.join('; ')}` : ''}.`, fehler: r.uebersprungen.length > 0 });
          return;
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 409)) throw e; // anderer Stand gespeichert: neu laden und erneut anwenden
        }
      }
      setStatus({ text: 'Das LV wird gerade stark bearbeitet. Bitte später erneut senden.', fehler: true });
    } catch (e) {
      setStatus({ text: `Offline oder Fehler: ${(e as Error).message}. Die Erfassung bleibt auf diesem Gerät gespeichert.`, fehler: true });
    } finally {
      setSendet(false);
    }
  };
  // automatisch senden, sobald wieder Netz da ist
  useEffect(() => { const f = () => void senden.current(); window.addEventListener('online', f); return () => window.removeEventListener('online', f); }, []);

  const op = (o: AufmassOperation, blattId = puffer.blattId) => { const p = { blattId, ops: [...puffer.ops, o] }; setPuffer(p); };
  const zeileHinzu = () => {
    if (!blatt) return;
    const position = pos.trim().toUpperCase();
    if (!position || !formel.trim()) { setStatus({ text: 'Position und Rechenansatz angeben.', fehler: true }); return; }
    op({ typ: 'zeile', blattId: blatt.id, zeile: { id: newId('az'), position, formel: formel.trim(), ...(text.trim() ? { text: text.trim() } : {}) } }, blatt.id);
    setFormel(''); setText('');
    setStatus(null);
  };

  if (!lv) return <div className="mobil"><header className="mobil-kopf"><strong>Aufmaß</strong></header><p className="pad">{status?.text ?? 'Lade …'}</p></div>;
  if (lv.art !== 'angebots-lv') {
    return <div className="mobil"><header className="mobil-kopf"><strong>Aufmaß</strong></header><p className="pad">Aufmaßblätter gibt es nur bei Angebots- bzw. Auftrags-LVs.</p><button className="btn" onClick={onDesktop}>Zum LV</button></div>;
  }

  return (
    <div className="mobil">
      <header className="mobil-kopf">
        <div><strong>Aufmaß</strong> <span className="muted small">{[lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' ')}</span></div>
        <button className={`btn small${puffer.ops.length ? ' primary' : ''}`} disabled={!puffer.ops.length || sendet} onClick={() => void senden.current()}>
          {sendet ? 'Sende …' : puffer.ops.length ? `Senden (${puffer.ops.length})` : 'Gesendet'}
        </button>
      </header>
      {status && <div className={status.fehler ? 'error banner' : 'ok banner'} onClick={() => setStatus(null)}>{status.text}</div>}

      <section className="mobil-karte">
        <label>Aufmaßblatt
          <select value={blatt?.id ?? ''} onChange={(e) => setPuffer({ ...puffer, blattId: e.target.value })}>
            {!blaetter.length && <option value="">– kein offenes Blatt –</option>}
            {blaetter.map((b) => <option key={b.id} value={b.id}>{b.nr} {b.bezeichnung ?? ''}{b.bauteil ? ` · ${b.bauteil}` : ''}</option>)}
          </select>
        </label>
        {neuesBlatt ? (
          <div className="mobil-zeile">
            <input placeholder="Bezeichnung" aria-label="Bezeichnung des neuen Blatts" value={neuesBlatt.bezeichnung} onChange={(e) => setNeuesBlatt({ ...neuesBlatt, bezeichnung: e.target.value })} />
            <input placeholder="Bauteil" aria-label="Bauteil des neuen Blatts" value={neuesBlatt.bauteil} onChange={(e) => setNeuesBlatt({ ...neuesBlatt, bauteil: e.target.value })} />
            <button className="btn primary" onClick={() => {
              const bid = newId('ab');
              op({ typ: 'blatt', blatt: { id: bid, datum: new Date().toISOString().slice(0, 10), ...(neuesBlatt.bezeichnung.trim() ? { bezeichnung: neuesBlatt.bezeichnung.trim() } : {}), ...(neuesBlatt.bauteil.trim() ? { bauteil: neuesBlatt.bauteil.trim() } : {}) } }, bid);
              setNeuesBlatt(null);
            }}>Anlegen</button>
          </div>
        ) : <button className="btn" onClick={() => setNeuesBlatt({ bezeichnung: '', bauteil: blatt?.bauteil ?? '' })}>+ Neues Blatt</button>}
      </section>

      {blatt && (
        <section className="mobil-karte">
          <label>Position
            <input list="mobil-positionen" autoCapitalize="characters" value={pos} onChange={(e) => setPos(e.target.value)} placeholder="z.B. 011202B" aria-label="Position" />
          </label>
          <datalist id="mobil-positionen">{positionen.map((p) => <option key={p.key} value={p.key}>{p.text} ({p.einheit})</option>)}</datalist>
          {pos.trim() && <div className={`small ${posInfo ? 'muted' : 'error'}`}>{posInfo ? `${posInfo.text} · ${posInfo.einheit}` : 'Position nicht im LV'}</div>}
          <label>Rechenansatz
            <input value={formel} onChange={(e) => setFormel(e.target.value)} placeholder="z.B. 4,5*2,1" aria-label="Rechenansatz" inputMode="decimal" onKeyDown={(e) => e.key === 'Enter' && zeileHinzu()} />
          </label>
          <div className="mobil-tasten" aria-label="Rechenzeichen">
            {['*', '+', '-', '/', '(', ')'].map((t) => <button key={t} className="btn" onClick={() => setFormel(formel + t)}>{t === '*' ? '×' : t === '/' ? '÷' : t}</button>)}
          </div>
          <label>Text<input value={text} onChange={(e) => setText(e.target.value)} placeholder="z.B. Achse A–C" aria-label="Text" /></label>
          <div className="mobil-zeile">
            <span className="mobil-ergebnis">{vorschau?.fehler ? <span className="error small">{vorschau.fehler}</span> : vorschau?.wert !== undefined ? <>= <strong>{formatDecimal(vorschau.wert, 3)}</strong> {posInfo?.einheit}</> : ''}</span>
            <button className="btn primary gross" onClick={zeileHinzu}>Zeile hinzufügen</button>
          </div>
        </section>
      )}

      {blatt && (
        <section className="mobil-karte">
          <div className="mobil-zeile">
            <strong>Blatt {blatt.nr}{blatt.bezeichnung ? ` · ${blatt.bezeichnung}` : ''}</strong>
            <label className="btn small">Foto<input type="file" accept="image/*" capture="environment" hidden onChange={async (e) => {
              const f = e.target.files?.[0]; e.target.value = '';
              if (!f) return;
              try { op({ typ: 'skizze', blattId: blatt.id, skizze: { id: newId('sk'), titel: `Foto ${new Date().toLocaleString('de-AT')}`, bild: await fotoVerkleinern(f) } }, blatt.id); }
              catch (err) { setStatus({ text: (err as Error).message, fehler: true }); }
            }} /></label>
          </div>
          {[...blatt.zeilen].reverse().map((z) => {
            const erg = auswertung?.zeilen[z.id]?.original;
            return (
              <div key={z.id} className={`mobil-eintrag${eigene.has(z.id) ? ' neu' : ''}`}>
                <div><span className="mono">{z.position}</span> <span className="mono muted">{z.formel}</span>{z.text && <div className="small muted">{z.text}</div>}</div>
                <div className="num">{erg?.fehler ? <span className="error small">Fehler</span> : erg?.wert !== undefined ? formatDecimal(erg.wert, 3) : ''}</div>
                {eigene.has(z.id) && <button className="btn tiny danger" aria-label="Zeile entfernen" onClick={() => setPuffer({ ...puffer, ops: puffer.ops.filter((o) => !(o.typ === 'zeile' && o.zeile.id === z.id)) })}>×</button>}
              </div>
            );
          })}
          {!blatt.zeilen.length && <p className="muted small">Noch keine Zeilen.</p>}
          {(blatt.skizzen?.length ?? 0) > 0 && <div className="mobil-fotos">{blatt.skizzen!.map((s) => <img key={s.id} src={s.bild} alt={s.titel ?? 'Foto'} />)}</div>}
          {auswertung && Object.keys(auswertung.positionen).length > 0 && (
            <table className="grid kompakt">
              <thead><tr><th>Position</th><th className="num">Summe</th></tr></thead>
              <tbody>{Object.entries(auswertung.positionen).map(([k, v]) => <tr key={k}><td className="mono">{k}</td><td className="num">{formatDecimal(v.original, 3)} {positionen.find((p) => p.key === k)?.einheit}</td></tr>)}</tbody>
            </table>
          )}
        </section>
      )}
      <p className="pad small muted">Erfasste Zeilen bleiben auf diesem Gerät gespeichert, bis sie gesendet sind. Prüfen und Korrigieren erfolgt im LV am Arbeitsplatz. <button className="link" onClick={onDesktop}>Zum LV</button></p>
    </div>
  );
}
