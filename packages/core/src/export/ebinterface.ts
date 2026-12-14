/**
 * E-Rechnung im österreichischen Format ebInterface 6.1 (z.B. für die Einbringung über das USP / e-rechnung.gv.at).
 *
 * Kumulative Rechnungen werden als Periodenrechnung ausgegeben: Positionen mit dem Mengenzuwachs gegenüber
 * der vorigen Rechnung, Nachlass, Aufschläge, Preisgleitung und Rücklass als Zu- bzw. Abschläge der Periode.
 * Der Rechnungsbetrag entspricht damit genau dem Rechnungsbetrag des Rechnungsaufbaus.
 */
import { abrechenbar, abrechnungsstand, rechnungsMenge } from '../abrechnung.js';
import { beteiligterLesen, type Beteiligter } from '../beteiligte.js';
import { allePositionen } from '../lv-ops.js';
import type { Leistungsverzeichnis } from '../model.js';
import { rechnungsFristen } from '../rechnungswesen.js';
import { betrag, fromScaled, normalizeDecimal, toScaled } from '../util/decimal.js';
import { positionsSchluessel } from '../vergabe.js';
import { escapeText } from '../xml/tree.js';

export const EBINTERFACE_NS = 'http://www.ebinterface.at/schema/6p1/';

const LAND: Record<string, string> = { AUT: 'AT', DEU: 'DE', CHE: 'CH', ITA: 'IT', SVN: 'SI', HUN: 'HU', CZE: 'CZ', SVK: 'SK', HRV: 'HR', LIE: 'LI' };
const LANDNAME: Record<string, string> = { AT: 'Österreich', DE: 'Deutschland', CH: 'Schweiz', IT: 'Italien', SI: 'Slowenien', HU: 'Ungarn', CZ: 'Tschechien', SK: 'Slowakei', HR: 'Kroatien', LI: 'Liechtenstein' };

/** Mengeneinheit → UN/ECE-Rec-20-Code */
export function einheitCode(e?: string): string {
  const x = (e ?? '').trim().toLowerCase().replace('²', '2').replace('³', '3').replace(/\.$/, '');
  const map: Record<string, string> = {
    m: 'MTR', lfm: 'MTR', lm: 'MTR', m2: 'MTK', qm: 'MTK', m3: 'MTQ', cbm: 'MTQ', stk: 'H87', st: 'H87', stück: 'H87',
    kg: 'KGM', t: 'TNE', to: 'TNE', h: 'HUR', std: 'HUR', l: 'LTR', d: 'DAY', tag: 'DAY', wo: 'WEE', mo: 'MON', pa: 'C62', psch: 'C62', ls: 'C62', pau: 'C62',
  };
  return map[x] ?? 'C62';
}

const e = (name: string, inhalt: string | undefined, attrs = '') => (inhalt === undefined || inhalt === '' ? '' : `<${name}${attrs}>${escapeText(inhalt)}</${name}>`);
const fix = (v: bigint, s = 2) => fromScaled(v, s);

function adresse(b: Beteiligter | undefined): string {
  if (!b) return '';
  const name = b.art === 'firma' ? b.name : [b.vorname, b.nachname].filter(Boolean).join(' ');
  if (!name || !b.ort || !b.plz) return '';
  const land = LAND[b.land ?? 'AUT'] ?? (b.land?.length === 2 ? b.land : 'AT');
  return `<Address>${e('Name', name)}${e('Street', b.strasse)}${e('Town', b.ort)}${e('ZIP', b.plz)}<Country CountryCode="${land}">${escapeText(LANDNAME[land] ?? land)}</Country>${e('Phone', b.telefon)}${e('Email', b.email)}</Address>`;
}

export interface EbInterfaceErgebnis {
  xml: string;
  /** Hinweise auf fehlende Pflichtangaben (die Datei wird trotzdem erzeugt) */
  hinweise: string[];
}

export function exportEbInterface(lv: Leistungsverzeichnis, nr: number): EbInterfaceErgebnis {
  const a = lv.abrechnung;
  const r = a?.rechnungen.find((x) => x.nr === nr);
  if (!a || !r) throw new Error(`Rechnung ${nr} nicht gefunden`);
  const stand = abrechnungsstand(lv);
  const idx = stand.rechnungen.findIndex((x) => x.nr === nr);
  const erg = stand.rechnungen[idx]!;
  const vorErg = idx > 0 ? stand.rechnungen[idx - 1] : undefined;
  const vorR = idx > 0 ? [...a.rechnungen].sort((x, y) => x.nr - y.nr)[idx - 1] : undefined;
  const ang = a.rechnungsangaben ?? {};
  const hinweise: string[] = [];
  if (!ang.uidAuftragnehmer) hinweise.push('UID des Auftragnehmers fehlt (Platzhalter ATU00000000).');
  if (!ang.auftragsreferenz) hinweise.push('Auftragsreferenz fehlt (bei öffentlichen Auftraggebern Pflicht).');
  if (!ang.iban) hinweise.push('Bankverbindung (IBAN) fehlt.');
  const ustP = normalizeDecimal(erg.ustProzent) ?? '20';
  const ust = (netto: bigint): bigint => {
    if (netto < 0n) return -ust(-netto);
    return (toScaled(ustP, 3) * netto * 2n + 100_000n) / 200_000n;
  };
  const taxItem = (netto: bigint) => `<TaxItem><TaxableAmount>${fix(netto)}</TaxableAmount><TaxPercent TaxCategoryCode="S">${ustP}</TaxPercent><TaxAmount>${fix(ust(netto))}</TaxAmount></TaxItem>`;

  // Positionen: Mengenzuwachs der Periode
  const zeilen: string[] = [];
  let summeZeilen = 0n;
  let posNr = 0;
  for (const k of allePositionen(lv)) {
    if (k.pos.einheit === undefined || !abrechenbar(lv, k.pos)) continue;
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    const jetzt = rechnungsMenge(r, key, lv);
    const vorher = vorR ? rechnungsMenge(vorR, key, lv) : undefined;
    const dq = toScaled(jetzt ?? '0', 3) - toScaled(vorher ?? '0', 3);
    if (dq === 0n) continue;
    const ep = k.pos.einheitspreis ?? '0';
    const b = toScaled(betrag(jetzt ?? '0', ep), 2) - toScaled(betrag(vorher ?? '0', ep), 2);
    summeZeilen += b;
    posNr++;
    const text = k.pos.stichwort ?? [k.pos.stichwortKurz, k.pos.stichwortLuecke].filter(Boolean).join(' ');
    zeilen.push(`<ListLineItem><PositionNumber>${posNr}</PositionNumber>${e('Description', `${k.nr}${k.pos.mfv ?? ''} ${text}`.trim())}`
      + `<ArticleNumber ArticleNumberType="BillersArticleNumber">${escapeText(key)}</ArticleNumber>`
      + `<Quantity Unit="${einheitCode(k.pos.einheit)}">${fix(dq, 3)}</Quantity><UnitPrice>${normalizeDecimal(ep)}</UnitPrice>`
      + `${taxItem(b)}<LineItemAmount>${fix(b)}</LineItemAmount></ListLineItem>`);
  }
  // Regie der Periode
  for (const g of a.regie) {
    if (g.rechnungNr !== r.nr || (r.status === 'geprueft' && g.anerkannt === false)) continue;
    const b = toScaled(betrag(g.menge, g.ep), 2);
    summeZeilen += b;
    posNr++;
    zeilen.push(`<ListLineItem><PositionNumber>${posNr}</PositionNumber>${e('Description', `Regie: ${g.beschreibung}${g.datum ? ` (${g.datum.split('-').reverse().join('.')})` : ''}`)}`
      + `<Quantity Unit="${einheitCode(g.einheit)}">${normalizeDecimal(g.menge)}</Quantity><UnitPrice>${normalizeDecimal(g.ep)}</UnitPrice>`
      + `${taxItem(b)}<LineItemAmount>${fix(b)}</LineItemAmount></ListLineItem>`);
  }

  // Zu- und Abschläge der Periode (Differenz der kumulierten Werte)
  const d = (jetzt: string | undefined, vorher: string | undefined) => toScaled(jetzt ?? '0', 2) - toScaled(vorher ?? '0', 2);
  const posten: { text: string; betrag: bigint; prozent?: string }[] = [];
  for (const z of erg.zuschlaege) posten.push({ text: z.bezeichnung, betrag: d(z.betrag, vorErg?.zuschlaege.find((x) => x.id === z.id)?.betrag), prozent: z.prozent.replace('-', '') });
  posten.push({ text: `Nachlass ${erg.nachlassProzent} %`, betrag: d(erg.nachlass, vorErg?.nachlass), prozent: normalizeDecimal(erg.nachlassProzent) });
  posten.push({ text: 'Preisgleitung', betrag: d(erg.preisgleitung, vorErg?.preisgleitung) });
  const gesamtDiff = d(erg.gesamtleistung, vorErg?.gesamtleistung);
  const rest = gesamtDiff - summeZeilen - posten.reduce((s, p) => s + p.betrag, 0n);
  if (rest !== 0n) posten.push({ text: 'Ausgleich aus kumulierter Abrechnung (Korrekturen früherer Rechnungen, Rundung)', betrag: rest });
  posten.push({ text: `${erg.ruecklassArt} ${erg.ruecklassProzent} %`, betrag: d(erg.ruecklass, vorErg?.ruecklass) });
  const zuAb = posten.filter((p) => p.betrag !== 0n).map((p) => {
    const tag = p.betrag < 0n ? 'Reduction' : 'Surcharge';
    const betragAbs = p.betrag < 0n ? -p.betrag : p.betrag;
    return `<${tag}><BaseAmount>${fix(summeZeilen < 0n ? -summeZeilen : summeZeilen)}</BaseAmount><Amount>${fix(betragAbs)}</Amount>${e('Comment', p.text)}${taxItem(betragAbs)}</${tag}>`;
  });

  const netto = toScaled(erg.netto, 2);
  const fristen = rechnungsFristen(ang, r);
  const ag = lv.kenndaten.auftraggeber ? beteiligterLesen(lv.kenndaten.auftraggeber) : undefined;
  const an = lv.kenndaten.bieter ? beteiligterLesen(lv.kenndaten.bieter) : undefined;
  if (!an?.name && !an?.nachname) hinweise.push('Auftragnehmer (Rechnungsleger) fehlt in den Projektdaten.');
  const datum = r.datum ?? new Date().toISOString().slice(0, 10);
  const lieferung = r.leistungVon && r.leistungBis
    ? `<Delivery><Period><FromDate>${r.leistungVon}</FromDate><ToDate>${r.leistungBis}</ToDate></Period></Delivery>`
    : `<Delivery><Date>${r.leistungBis ?? datum}</Date></Delivery>`;
  const zahlung = ang.iban
    ? `<PaymentMethod><UniversalBankTransaction><BeneficiaryAccount>${e('BankName', ang.bank)}${e('BIC', ang.bic)}${e('IBAN', ang.iban.replace(/\s+/g, ''))}${e('BankAccountOwner', ang.kontoinhaber?.slice(0, 70))}</BeneficiaryAccount></UniversalBankTransaction></PaymentMethod>`
    : '';
  const bedingungen = fristen.faelligAm || fristen.skontoBis
    ? `<PaymentConditions>${e('DueDate', fristen.faelligAm)}${fristen.skontoBis ? `<Discount><PaymentDate>${fristen.skontoBis}</PaymentDate><Percentage>${normalizeDecimal(ang.skontoProzent)}</Percentage></Discount>` : ''}</PaymentConditions>`
    : '';
  const titel = r.art === 'schluss' ? 'Schlussrechnung' : `${r.nr}. Teilrechnung`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n`
    + `<Invoice xmlns="${EBINTERFACE_NS}" GeneratingSystem="Ausschreibung" DocumentType="${r.art === 'schluss' ? 'FinalSettlement' : 'InvoiceForPartialDelivery'}" InvoiceCurrency="EUR" DocumentTitle="${escapeText(titel)}">`
    + `${e('InvoiceNumber', r.rechnungsNrAn ?? String(r.nr))}<InvoiceDate>${datum}</InvoiceDate>${lieferung}`
    + `<Biller>${e('VATIdentificationNumber', ang.uidAuftragnehmer ?? 'ATU00000000')}${adresse(an)}</Biller>`
    + `<InvoiceRecipient>${e('VATIdentificationNumber', ang.uidAuftraggeber ?? '00000000')}<OrderReference>${e('OrderID', ang.auftragsreferenz ?? lv.kenndaten.lvCode ?? '-')}${e('ReferenceDate', ang.auftragsdatum)}${e('Description', [lv.kenndaten.vorhaben, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' – ') || undefined)}</OrderReference>${adresse(ag)}</InvoiceRecipient>`
    + `<Details>${e('HeaderDescription', `${titel} (kumulierte Abrechnung, hier der Zuwachs dieser Rechnung)`)}<ItemList>${zeilen.join('') || '<ListLineItem><Description>Keine Leistung in dieser Periode</Description><Quantity Unit="C62">0</Quantity><UnitPrice>0</UnitPrice>' + taxItem(0n) + '<LineItemAmount>0.00</LineItemAmount></ListLineItem>'}</ItemList></Details>`
    + (zuAb.length ? `<ReductionAndSurchargeDetails>${zuAb.join('')}</ReductionAndSurchargeDetails>` : '')
    + `<Tax>${taxItem(netto).replace(`<TaxAmount>${fix(ust(netto))}</TaxAmount>`, `<TaxAmount>${erg.ust}</TaxAmount>`)}</Tax>`
    + `<TotalGrossAmount>${erg.brutto}</TotalGrossAmount><PayableAmount>${erg.brutto}</PayableAmount>${zahlung}${bedingungen}`
    + `</Invoice>\n`;
  return { xml, hinweise };
}
