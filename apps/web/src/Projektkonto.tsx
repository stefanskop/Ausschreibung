import { useEffect, useState } from 'react';
import { formatDecimal, newId, normalizeDecimal, type KontoAuswertung, type Projektkonto, type Zahlung } from '@ausschreibung/core';
import { api, type Projekt } from './api';
import { darfBearbeiten, useBenutzer } from './App';

const d = (v?: string) => (v === undefined ? '' : formatDecimal(v));
const datum = (iso?: string) => (iso ? iso.split('-').reverse().join('.') : '');
const zahl = (v: string) => normalizeDecimal(v.trim().includes(',') ? v.replace(/\./g, '').replace(',', '.') : v.trim());
const ART: Record<Zahlung['art'], string> = { zahlung: 'Zahlung', skonto: 'Skonto', abzug: 'Abzug' };

/** Projektkonto: Aufträge, geprüfte Rechnungen, Zahlungen, offene Beträge */
export function ProjektkontoSeite({ projektId, onClose, onOpen }: { projektId: string; onClose: () => void; onOpen: (lvId: string) => void }) {
  const darf = darfBearbeiten(useBenutzer());
  const [projekt, setProjekt] = useState<Projekt | null>(null);
  const [konto, setKonto] = useState<Projektkonto | null>(null);
  const [ausw, setAusw] = useState<KontoAuswertung | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [meldung, setMeldung] = useState<{ text: string; fehler?: boolean } | null>(null);
  const [neu, setNeu] = useState<Partial<Zahlung>>({ art: 'zahlung', datum: new Date().toISOString().slice(0, 10) });

  const laden = async () => {
    try {
      const [p, k] = await Promise.all([api.projekt(projektId), api.konto(projektId)]);
      setProjekt(p); setKonto(k.konto); setAusw(k.auswertung);
    } catch (e) { setFehler(String((e as Error).message ?? e)); }
  };
  useEffect(() => { laden(); }, [projektId]);

  if (fehler) return <main className="pad"><div className="error">{fehler}</div><button className="btn" onClick={onClose}>Zurück</button></main>;
  if (!projekt || !konto || !ausw) return <main className="pad muted">Lade …</main>;

  const speichern = async (k: Projektkonto, text: string) => {
    try { await api.modulSpeichern(projektId, 'konto', k); setMeldung({ text }); await laden(); }
    catch (e) { setMeldung({ text: (e as Error).message, fehler: true }); }
  };
  const lvZeile = ausw.zeilen.find((z) => z.lvId === neu.lvId);
  const buchen = () => {
    const betrag = zahl(neu.betrag ?? '');
    if (!neu.lvId || !betrag || !neu.datum) return setMeldung({ text: 'Bitte Auftrag, Datum und Betrag angeben.', fehler: true });
    const z: Zahlung = { id: newId('za'), datum: neu.datum, lvId: neu.lvId, rechnungNr: neu.rechnungNr, betrag, art: neu.art ?? 'zahlung', anmerkung: neu.anmerkung?.trim() || undefined };
    speichern({ zahlungen: [...konto.zahlungen, z] }, 'Zahlung gebucht.');
    setNeu({ ...neu, betrag: '', anmerkung: '' });
  };

  return (
    <main className="pad konto">
      <div className="row center">
        <button className="btn small" onClick={onClose}>← Zurück</button>
        <h2 style={{ margin: 0 }}>Projektkonto · {projekt.nummer ? `${projekt.nummer} ` : ''}{projekt.name}</h2>
        <span className="spacer" />
        {meldung && <span className={meldung.fehler ? 'error-text' : 'muted'}>{meldung.text}</span>}
      </div>
      <p className="muted small">Je Auftrag: Auftragssumme, geprüfte Rechnungen (brutto, zur Zahlung freigegeben), Zahlungen und offener Betrag. Rechnungen prüfen Sie im Auftrags-LV unter „Abrechnung“.</p>

      <table className="grid">
        <thead><tr><th>Auftrag</th><th>Auftragnehmer</th><th className="num">Auftrag netto</th><th className="num">Freigegeben brutto</th><th className="num">Gezahlt</th><th className="num">Offen</th><th /></tr></thead>
        <tbody>
          {ausw.zeilen.map((z) => [
            <tr key={z.lvId} className="konto-auftrag">
              <td><a href="#" onClick={(e) => { e.preventDefault(); onOpen(z.lvId); }}>{z.bezeichnung}</a></td>
              <td>{z.auftragnehmer}</td>
              <td className="num">{d(z.auftragNetto)}</td>
              <td className="num">{d(z.freigegeben)}</td>
              <td className="num">{d(z.gezahlt)}</td>
              <td className={`num ${Number(z.offen) > 0 ? 'warn' : ''}`}><strong>{d(z.offen)}</strong></td>
              <td className="small muted">{z.ungeprueft ? `${z.ungeprueft} Rechnung(en) ungeprüft` : ''}</td>
            </tr>,
            ...z.rechnungen.map((r) => (
              <tr key={`${z.lvId}-${r.nr}`} className="konto-rechnung">
                <td colSpan={2}>{r.art === 'schluss' ? 'Schlussrechnung' : `${r.nr}. Teilrechnung`} {datum(r.datum)} {!r.geprueft && <span className="badge">{r.status === 'eingereicht' ? 'eingereicht' : 'Entwurf'}</span>}</td>
                <td />
                <td className="num">{r.geprueft ? d(r.brutto) : <span className="muted">({d(r.brutto)})</span>}</td>
                <td className="num">{d(r.gezahlt)}</td>
                <td className="num">{r.geprueft ? d(r.offen) : ''}</td>
                <td />
              </tr>
            )),
          ])}
          {!ausw.zeilen.length && <tr><td colSpan={7} className="muted">Noch keine Aufträge in diesem Projekt. Aufträge entstehen im Vergabe-Reiter eines LV über „Auftrags-LV erstellen“.</td></tr>}
          {ausw.zeilen.length > 0 && <tr className="sum"><td colSpan={2}>Summe</td><td className="num">{d(ausw.summe.auftragNetto)}</td><td className="num">{d(ausw.summe.freigegeben)}</td><td className="num">{d(ausw.summe.gezahlt)}</td><td className="num">{d(ausw.summe.offen)}</td><td /></tr>}
        </tbody>
      </table>

      <h3>Zahlungen</h3>
      {darf && ausw.zeilen.length > 0 && (
        <div className="row center konto-buchen">
          <select value={neu.lvId ?? ''} onChange={(e) => setNeu({ ...neu, lvId: e.target.value || undefined, rechnungNr: undefined })}>
            <option value="">Auftrag wählen …</option>
            {ausw.zeilen.map((z) => <option key={z.lvId} value={z.lvId}>{z.bezeichnung}{z.auftragnehmer ? ` – ${z.auftragnehmer}` : ''}</option>)}
          </select>
          <select value={neu.rechnungNr ?? ''} onChange={(e) => setNeu({ ...neu, rechnungNr: e.target.value ? Number(e.target.value) : undefined })} disabled={!lvZeile}>
            <option value="">ohne Rechnung (Anzahlung)</option>
            {lvZeile?.rechnungen.map((r) => <option key={r.nr} value={r.nr}>{r.art === 'schluss' ? 'Schlussrechnung' : `${r.nr}. TR`}{r.geprueft ? ` – offen ${d(r.offen)}` : ' (ungeprüft)'}</option>)}
          </select>
          <input type="date" value={neu.datum ?? ''} onChange={(e) => setNeu({ ...neu, datum: e.target.value })} />
          <select value={neu.art} onChange={(e) => setNeu({ ...neu, art: e.target.value as Zahlung['art'] })}>
            {Object.entries(ART).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
          </select>
          <input className="num w8" placeholder="Betrag brutto" value={neu.betrag ?? ''} onChange={(e) => setNeu({ ...neu, betrag: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && buchen()} />
          {neu.rechnungNr !== undefined && lvZeile && <button className="btn small" onClick={() => setNeu({ ...neu, betrag: formatDecimal(lvZeile.rechnungen.find((r) => r.nr === neu.rechnungNr)?.offen ?? '0') })}>offenen Betrag</button>}
          <input placeholder="Anmerkung" value={neu.anmerkung ?? ''} onChange={(e) => setNeu({ ...neu, anmerkung: e.target.value })} />
          <button className="btn small primary" onClick={buchen}>Buchen</button>
        </div>
      )}
      <table className="grid">
        <thead><tr><th>Datum</th><th>Auftrag</th><th>Rechnung</th><th>Art</th><th className="num">Betrag</th><th>Anmerkung</th><th /></tr></thead>
        <tbody>
          {[...konto.zahlungen].sort((a, b) => b.datum.localeCompare(a.datum)).map((z) => (
            <tr key={z.id}>
              <td>{datum(z.datum)}</td>
              <td>{ausw.zeilen.find((x) => x.lvId === z.lvId)?.bezeichnung ?? <span className="muted">(LV entfernt)</span>}</td>
              <td>{z.rechnungNr ? `${z.rechnungNr}.` : '–'}</td>
              <td>{ART[z.art]}</td>
              <td className="num">{d(z.betrag)}</td>
              <td>{z.anmerkung}</td>
              <td>{darf && <button className="btn tiny" title="Stornieren" onClick={() => { if (confirm('Zahlung löschen?')) speichern({ zahlungen: konto.zahlungen.filter((y) => y.id !== z.id) }, 'Zahlung gelöscht.'); }}>×</button>}</td>
            </tr>
          ))}
          {!konto.zahlungen.length && <tr><td colSpan={7} className="muted">Noch keine Zahlungen gebucht.</td></tr>}
        </tbody>
      </table>
    </main>
  );
}
