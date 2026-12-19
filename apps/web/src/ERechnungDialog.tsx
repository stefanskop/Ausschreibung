import { useMemo, useState } from 'react';
import { beteiligterLesen, formatDecimal, rechnungSummen, type Leistungsverzeichnis } from '@ausschreibung/core';
import { ebPartei, type EbPartei, type EbUeberschreibungen } from '@ausschreibung/core/export/ebinterface';

/**
 * Drucken › Rechnung › E-Rechnung: Übertragungsdialog wie im Original mit den Registern Übersicht,
 * Rechnungssteller, Rechnungsempfänger, Rechnungsdaten, Zahlungsdaten und Log. Änderungen an Adressen oder
 * Zahlungsangaben gelten nur für die aktuelle Ausgabe. Erzeugt wird eine ebInterface-XML-Datei; ein direktes
 * Hochladen an den Webdienst ist nicht angebunden („Nur XML-Dateien“), die Datei wird über das USP eingebracht.
 */
type Register = 'uebersicht' | 'steller' | 'empfaenger' | 'daten' | 'zahlung' | 'log';
const REGISTER: [Register, string][] = [['uebersicht', 'Übersicht'], ['steller', 'Rechnungssteller'], ['empfaenger', 'Rechnungsempfänger'], ['daten', 'Rechnungsdaten'], ['zahlung', 'Zahlungsdaten'], ['log', 'Log']];

export function ERechnungDialog({ lv, nr, rechnungsart, onClose }: { lv: Leistungsverzeichnis; nr: number; rechnungsart?: string; onClose: () => void }) {
  const r = lv.abrechnung?.rechnungen.find((x) => x.nr === nr);
  const ang = lv.abrechnung?.rechnungsangaben ?? {};
  const [reg, setReg] = useState<Register>('uebersicht');
  const [steller, setSteller] = useState<EbPartei>(() => ebPartei(lv.kenndaten.bieter ? beteiligterLesen(lv.kenndaten.bieter) : undefined, ang.uidAuftragnehmer));
  const [empf, setEmpf] = useState<EbPartei>(() => ebPartei(lv.kenndaten.auftraggeber ? beteiligterLesen(lv.kenndaten.auftraggeber) : undefined, ang.uidAuftraggeber));
  const [daten, setDaten] = useState({ rechnungsnummer: r?.rechnungsNrAn ?? String(nr), rechnungsdatum: r?.datum ?? new Date().toISOString().slice(0, 10), leistungVon: r?.leistungVon ?? '', leistungBis: r?.leistungBis ?? '', auftragsreferenz: ang.auftragsreferenz ?? '' });
  const [zahlung, setZahlung] = useState({ bank: ang.bank ?? '', bic: ang.bic ?? '', iban: ang.iban ?? '' });
  const [log, setLog] = useState<string[]>([]);
  const [laeuft, setLaeuft] = useState(false);
  const summen = useMemo(() => { try { return rechnungSummen(lv, nr); } catch { return undefined; } }, [lv, nr]);
  const art = rechnungsart?.trim() || (r?.art === 'schluss' ? 'Schlussrechnung' : `${nr}. Teilrechnung`);
  const zeit = () => new Date().toLocaleTimeString('de-AT');

  const erstellen = async () => {
    setLaeuft(true);
    const body: EbUeberschreibungen & { nr: number } = { nr, steller, empfaenger: empf, ...daten, ...zahlung };
    try {
      const res = await fetch(`/api/lvs/${lv.id}/erechnung`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).fehler ?? `Fehler ${res.status}`);
      const hinweise = decodeURIComponent(res.headers.get('X-Hinweise') ?? '').split(' | ').filter(Boolean);
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `eRechnung ${daten.rechnungsnummer || nr}.xml`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      setLog((l) => [...l, `${zeit()} XML-Datei (ebInterface 6.1) erstellt: ${a.download}`, ...hinweise.map((h) => `${zeit()} Hinweis: ${h}`)]);
      setReg('log');
    } catch (e) {
      setLog((l) => [...l, `${zeit()} Fehler: ${(e as Error).message}`]);
      setReg('log');
    } finally { setLaeuft(false); }
  };

  const parteiFelder = (p: EbPartei, set: (p: EbPartei) => void, empfaenger: boolean) => (
    <div className="er-felder">
      {([['name', 'Name'], ['strasse', 'Straße'], ['land', 'Land'], ['plz', 'PLZ'], ['ort', 'Ort'], ['email', 'E-Mail'], ['uid', 'UID']] as [keyof EbPartei, string][]).map(([k, t]) => (
        <label key={k}>{t}<input aria-label={t} value={p[k] ?? ''} maxLength={k === 'land' ? 2 : 200} onChange={(e) => set({ ...p, [k]: e.target.value })} /></label>
      ))}
      {empfaenger && <label>Kundennummer<input aria-label="Kundennummer" value={p.kundennummer ?? ''} onChange={(e) => set({ ...p, kundennummer: e.target.value })} /></label>}
      <p className="small muted er-hinweis">Änderungen gelten nur für diese Ausgabe; die Projektdaten bleiben unverändert.</p>
    </div>
  );

  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal er-dialog" role="dialog" aria-label="E-Rechnung" onKeyDown={(ev) => ev.key === 'Escape' && onClose()}>
        <header><strong>E-Rechnung</strong><button className="psd-x" aria-label="Schließen" onClick={onClose}>✕</button></header>
        <div className="rv-register" role="tablist">
          {REGISTER.map(([k, t]) => <button key={k} role="tab" aria-selected={reg === k} className={reg === k ? 'active' : ''} onClick={() => setReg(k)}>{t}</button>)}
        </div>
        <div className="er-inhalt">
          {reg === 'uebersicht' && <div className="er-felder">
            <label>Rechnungssteller<input readOnly value={steller.name ?? ''} aria-label="Rechnungssteller" /></label>
            <label>Rechnungsempfänger<input readOnly value={empf.name ?? ''} aria-label="Rechnungsempfänger" /></label>
            <label>Rechnung<input readOnly value={art} aria-label="Rechnung" /></label>
            <label>Leistungen netto<input readOnly className="num" value={summen ? formatDecimal(summen.netto, 2) : ''} aria-label="Leistungen netto" /></label>
            <label>Leistungen brutto<input readOnly className="num" value={summen ? formatDecimal(summen.brutto, 2) : ''} aria-label="Leistungen brutto" /></label>
            <label>ebInterface Version<select aria-label="ebInterface Version" value="6.1" disabled><option value="6.1">6.1</option></select></label>
            <label className="er-haken"><input type="checkbox" checked disabled /> Nur XML-Dateien</label>
            <p className="small muted er-hinweis">Das direkte Hochladen an den Webdienst des Bundes ist nicht angebunden. Die XML-Datei wird über das Unternehmensserviceportal (USP) eingebracht; Beilagen (z.B. Aufmaßblätter als PDF) dort hinzufügen.</p>
          </div>}
          {reg === 'steller' && parteiFelder(steller, setSteller, false)}
          {reg === 'empfaenger' && parteiFelder(empf, setEmpf, true)}
          {reg === 'daten' && <div className="er-felder">
            <label>Rechnungsnummer<input aria-label="Rechnungsnummer" value={daten.rechnungsnummer} maxLength={35} onChange={(e) => setDaten({ ...daten, rechnungsnummer: e.target.value })} /></label>
            <label>Rechnungsdatum<input type="date" aria-label="Rechnungsdatum" value={daten.rechnungsdatum} onChange={(e) => setDaten({ ...daten, rechnungsdatum: e.target.value })} /></label>
            <label>Leistungsbeginn<input type="date" aria-label="Leistungsbeginn" value={daten.leistungVon} onChange={(e) => setDaten({ ...daten, leistungVon: e.target.value })} /></label>
            <label>Leistungsende<input type="date" aria-label="Leistungsende" value={daten.leistungBis} onChange={(e) => setDaten({ ...daten, leistungBis: e.target.value })} /></label>
            <label>Auftragsreferenz<input aria-label="Auftragsreferenz" value={daten.auftragsreferenz} maxLength={50} placeholder="Bestellnummer des Auftraggebers" onChange={(e) => setDaten({ ...daten, auftragsreferenz: e.target.value })} /></label>
            <p className="small muted er-hinweis">Die Rechnungsnummer muss eindeutig und fortlaufend sein.</p>
          </div>}
          {reg === 'zahlung' && <div className="er-felder">
            <label>Bank<input aria-label="Bank" value={zahlung.bank} onChange={(e) => setZahlung({ ...zahlung, bank: e.target.value })} /></label>
            <label>BIC<input aria-label="BIC" value={zahlung.bic} maxLength={11} onChange={(e) => setZahlung({ ...zahlung, bic: e.target.value })} /></label>
            <label>IBAN<input aria-label="IBAN" value={zahlung.iban} maxLength={40} onChange={(e) => setZahlung({ ...zahlung, iban: e.target.value })} /></label>
          </div>}
          {reg === 'log' && <div className="er-log" role="log" aria-label="Log">{log.length ? log.map((l, i) => <div key={i}>{l}</div>) : <span className="muted">Noch keine Ausgabe.</span>}</div>}
        </div>
        <footer>
          <button className="btn primary" disabled={laeuft || !r} onClick={() => void erstellen()}>{laeuft ? 'Erstelle …' : 'XML erstellen'}</button>
          <span className="spacer" />
          <button className="btn" onClick={onClose}>Schließen</button>
        </footer>
      </div>
    </div>
  );
}
