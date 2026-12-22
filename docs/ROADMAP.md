# Roadmap und Architektur

Ziel ist ein vollständiges AVA-Programm (Ausschreibung – Vergabe – Abrechnung) für
österreichische Bauleistungen. Der Funktionsumfang orientiert sich an etablierten
AVA-Programmen am österreichischen Markt; Oberfläche, Begriffe und Umsetzung sind eigenständig.

## Technische Grundlage

| Bereich | Entscheidung | Begründung |
| --- | --- | --- |
| Sprache | TypeScript durchgängig | Eine Codebasis für Browser, Server und Desktop; Formate und Berechnung nur einmal implementiert |
| Fachkern | `packages/core`, ohne UI- und Datenbankabhängigkeit | Formate (ONLV, ONLB, GAEB, …) und Rechenlogik sind isoliert testbar |
| Server | Node.js + Fastify, REST-API | Schnell, schlank, gut testbar |
| Datenbank | **PostgreSQL** für den Server, **PGlite** (eingebettetes PostgreSQL) für Einzelplatz/Desktop, Dateiablage ohne Anmeldung | Gleiches SQL überall, Transaktionen, später Volltextsuche über Langtexte |
| Anmeldung | Eigene Benutzerverwaltung (scrypt, Sitzungs-Cookie), Rollen Leser/Bearbeiter/Administrator | Keine externe Abhängigkeit; Anbindung an Firmen-Login (z.B. Microsoft 365) später möglich |
| Zusammenarbeit | Optimistische Sperre je LV + Live-Ereignisse (Server-Sent Events) | Konflikte werden sicher erkannt, Änderungen anderer erscheinen sofort |
| Oberfläche | React + Vite | Große Tabellen/Bäume, breite Bibliotheksauswahl |
| Desktop | **Tauri** (ab Phase 5) mit eingebettetem Server und SQLite | Kleines Installationspaket für Windows/macOS, offline nutzbar |
| Export | exceljs (XLSX), pdfmake (PDF) | Reine JS-Bibliotheken, keine Office-Installation nötig |
| Rechnen | Dezimal-Strings + BigInt | Centgenaue Summen auch bei tausenden Positionen |

Grundsatz für Austauschformate: **verlustfrei**. Unbekannte Elemente einer Importdatei werden
gespeichert und beim Export wieder ausgegeben. Der Round-Trip der Beispiel-ONLV
(AUER Success 7.2, 18 LG, 78 ULG, 572 Positionen) ist inhaltlich identisch; alle 572
Positionen stimmen mit der beigelegten Excel-Ausgabe überein (Nummer, Kurztext, Menge,
Einheit, Eventualposition).

## Phasen

### Phase 1 – Fundament ✅
- Datenmodell, ONLV-Import/-Export (Ausschreibungs-LV)
- LV-Editor im Browser, Projektdaten, Zusammenstellung
- Export XLSX und PDF
- REST-API, Dateiablage, Konflikterkennung beim Speichern

### Phase 2 – Mehrbenutzer und vollständige LV-Erstellung ✅
- ✅ PostgreSQL/PGlite, Benutzer, Rollen, Anmeldung, Ersteinrichtung
- ✅ Gleichzeitiges Arbeiten: Anwesenheit, Live-Aktualisierung, Konflikterkennung, Änderungsprotokoll
- ✅ **ONLB-Import** (auch ZIP, Schema 2015 und 2021) und Übernahme von Positionen ins LV – geprüft mit LB-HB 023 (19.688 Positionen)
- ✅ Projekte (LVs nach Bauvorhaben gruppieren)
- ✅ **ONLB-Export** (eigene Leistungsbücher/Textbausteine), „Als eigenes Leistungsbuch speichern“
- ✅ Formatierter Langtext-Editor mit Ausschreiber-/Bieterlücken
- ✅ Kopieren/Verschieben/Umnummerieren, Rückgängig, LG/ULG mit Vorbemerkung bearbeiten
- ✅ Sperren auf Positionsebene und Zusammenführen paralleler Änderungen
- ✅ Wahlpositionen/Varianten und Aufzahlungen anlegen, Variantenzusammenstellung
- ✅ Beteiligte (Auftraggeber, vergebende Stelle, LV-Ersteller) als Formular
- ✅ ONLV/ONLB-Schemaversionen 2009, 2015 und 2021 lesen und schreiben (Umwandlung zwischen Versionen folgt, sobald eine echte 2021-ONLV als Testdatei vorliegt)
- ✅ **Mandanten** (getrennte Büros/Firmen auf einem Server): Benutzer, Projekte und LVs je Mandant,
  gemeinsame Leistungsbücher nur lesend, Projekte samt LVs zwischen Mandanten verschieben

### Phase 3 – Ausschreibung und Vergabe ✅
- ✅ Bieterverwaltung, Unterlagen für Bieter (ONLV-Datenträger, Excel, PDF)
- ✅ Import der Angebote (ONLV Angebots-LV, Excel), Rechen- und Vollständigkeitsprüfung
- ✅ **Preisspiegel** und Angebotsprüfung (Abweichung vom Median, Spekulationsprüfung, Nachlässe), Ausdruck Excel/PDF
- ✅ Vergabevorschlag, Auftrags-LV
- ✅ **Teilangebote** (Wertung je Leistungsgruppe mit LG-Rang), **Variantenwertung** (Wahlpositionen je ZZ/Variante, Nachlass anteilig)
- ✅ **Vergabevermerk** als PDF und Word (Verfahren, Bieter, Öffnung, Prüfung, Reihung, Varianten, Zuschlag)

### Phase 4 – Kosten und Abrechnung ✅
- ✅ Kostenplan je Projekt nach ÖNORM B 1801-1 (Kostengruppen 0–9, Kostenstufen, Kennwerte je m² BGF)
- ✅ **Preisdatenbank** aus Angeboten und Aufträgen (min/Median/max je Position, Median als EP übernehmen)
- ✅ **Mengenermittlung** mit Rechenansätzen (exakte Bruchrechnung, Klammern, Potenzen, pi, Wurzel, Rundung)
- ✅ **Abrechnung**: Teil- und Schlussrechnungen (kumuliert), Ausmaß je Rechnung, Rechnungsprüfung
  (eingereicht/geprüft), Deckungs- und Haftrücklass, Nachlass, USt., Rechnungs-PDF
- ✅ Regieleistungen und Nachträge (Zusatzangebote, zählen erst nach Beauftragung)
- ✅ Kostenverfolgung: Budget, Kostenberechnung, Auftrag, Abgerechnet, Prognose, Abweichung je Kostengruppe
- ✅ **Ausmaßblätter** als PDF (Mengenermittlung des LV und Ausmaß je Rechnung)
- Abrechnung als ONLV-Datenaustausch (Abrechnungs-LV), Bauzeitplan

### Phase 5 – Weitere Formate und Desktop
- ✅ **GAEB DA XML 3.3**: Import X80–X86 (auch 3.1/3.2 mit englischen Elementnamen), Export X81, X83, X84, X86;
  Angebote als X84 in der Vergabe einlesen; verlustfreier Weg ÖNORM → GAEB → Programm mit echten LVs geprüft
- ✅ **GAEB 90** (D8x/P8x) lesen, IBM-850-Zeichensatz – *vorläufig*: noch ohne echte Beispieldatei geprüft
- ✅ **Word-Export** (DOCX) mit Deckblatt, Inhaltsverzeichnis, Langtexten, Lücken und Zusammenstellung
- ✅ **Fertiges Programmpaket** (nur Node.js nötig, ohne Installation) als Einzelplatz- oder Netzwerkversion;
  wird nach jedem Merge automatisch als Testversion veröffentlicht
- GAEB DA XML 2.x (deutsche Elementnamen), ÖNORM B 2063 (Altformat) – benötigen Beispieldateien bzw. Spezifikation
- Desktop-App mit eigenem Fenster und Abgleich mit dem Server (Tauri) – erfordert signierte Windows-Builds

### Phase 6 – Abgleich mit dem Auer-Funktionsumfang
- ✅ **Kalkulation nach ÖNORM B 2061**: Mittellohnpreis (K3), Gesamtzuschlag (K6), Positionskalkulation (K7) mit Lohn,
  Material, Gerät, Fremdleistung; Übernahme der Einheitspreise mit Preisanteilen Lohn/Sonstiges; K-Blätter als Excel
- ✅ **Bautagebuch** je Projekt: Wetter, Arbeitszeit, Personal je Firma (vom Vortag übernommen), Geräte, Leistungen,
  Vorkommnisse/Behinderungen, Besuche, Lieferungen; Tagesabschluss (danach nur Administratoren), Auswertung, PDF
- ✅ **Projektpartner und Projektkonto**: Beteiligte je Projekt mit Rollen (Auftragnehmer aus den LVs übernehmbar),
  Adressbuch über alle Projekte (auch in der Vergabe), Auftrags-/Rechnungsstand je Auftragnehmer, Zahlungen, Skonto, Abzüge
- ✅ **Aufmaß mit Variablen und Mengenverweisen**: Zeilenvariablen und LV-weite Variablen, Hilfsansätze, Verweise auf
  Mengen anderer Positionen (`[01.12.02A]*0,1`), Zirkelbezugsprüfung, automatische Neuberechnung, auch im Rechnungsausmaß
- Später: Desktop-App (benötigt signierte Windows-Builds)

### Phase 7 – BIM und Altformate
- ✅ **BIM-Mengenermittlung (IFC 2x3/4/4x3)**: IFC-Modell je LV einlesen (eigener STEP-Leser), Bauteile mit Klasse, Typ,
  Geschoß, Material und Eigenschaften; Mengen aus den Mengensätzen oder aus der Geometrie (Tessellierung, Facetten-BREP,
  Extrusion: Volumen, Oberfläche, Grund-/Seitenfläche, Länge/Breite/Höhe, je Schicht über IfcShapeAspect)
- ✅ **Zuordnungsregeln** Bauteilfilter → Position mit Menge, Faktor und Gruppierung (je Bauteil/Geschoß/Typ/Summe);
  Übernahme in die Mengenermittlung oder ins Rechnungsausmaß, erneut übernehmen nach neuem Modellstand; Bauteilliste als Excel
- ✅ **Bauteilauswahl**: Bauteile in Liste oder 3D-Ansicht anhaken (Bereich mit Umschalt, gleiche Typen dazu, nur gewählte zeigen); Summe und
  Übernahme gelten für die angehakten Bauteile, ohne Haken für den Filter; Liste nach jeder Spalte sortierbar
- ✅ **3D-Ansicht** des Modells (three.js): drehen, zoomen, Bauteil per Klick wählen, Färbung nach Filter, Zuordnung oder Bauteilart
- ✅ **Abzug von Öffnungen** (IfcRelVoidsElement) bei Extrusionskörpern: Volumen, Seiten- und Oberfläche netto, Brutto-Werte und Öffnungsfläche zusätzlich
- Offen: IFC-ZIP/IFC-XML, Öffnungsabzug bei Körpern aus Flächenmodellen
- ÖNORM B 2063 (1996, .dtn/.dta) einlesen: Satzaufbau nicht öffentlich, wartet auf Beispieldateien;
  ÖNORM B 2114 (Datenaustausch für Kostenermittlung) ebenso

### Phase 8 – Anbindung an das Projektmanagement
- ✅ **Gemeinsame Anmeldung**: Token des Projektmanagements wird dort geprüft (`/api/me`), Benutzer und Rolle werden übernommen
- ✅ **Einbetten als Projekt-Reiter** (`?einbetten=1`, `postMessage`-Abstimmung, nur erlaubte Seiten per CSP `frame-ancestors`)
- ✅ **Externe IDs** für Projekte und LVs, `PUT /api/projekte/extern/{id}` (idempotent)
- ✅ **Firmen und Kontakte** des Projektmanagements in Vergabe und Projektpartnern
- ✅ **API-Schlüssel** (Bearer), **Webhooks** mit HMAC-Signatur und Wiederholung, **OpenAPI** unter `/api/docs`
- ✅ **Docker-Image** `ghcr.io/stefanskop/ausschreibung` + Compose-Vorlage für die Synology (mit PostgreSQL);
  IFC-Leser liest Massengeometrie bei Bedarf (Speicherbedarf beim Einlesen großer Modelle ca. halbiert)
- Anleitung und Vorschläge für die Gegenseite: [INTEGRATION.md](INTEGRATION.md)
- Offen (im Projektmanagement): Reiter „Ausschreibung“, Webhook-Empfänger für `auftrag.erteilt` → Kostenverfolgung

### Abgleich mit dem vollständigen Funktionsumfang (Programmdokumentation, Dezember 2026)
Ausgewertet: 38 Kapitel mit rund 1.850 Hilfethemen. Umgesetzt wird nach Funktion und Ablauf, nicht nach Text oder Oberfläche.

### Stundenkontrolle nach Bauarbeitsschlüssel ✅
- **BAS je Position** in der Kalkulation (Spalte BAS, „BAS eintragen …“ für alle angezeigten Positionen), BAS-Tabelle mit Tätigkeiten
- **Ist-Stunden** je BAS mit Datum, Leistungszeitraum und Bauteil; Erfassung im Programm oder als CSV (BAS; Datum; Stunden; LZ; Bauteil; Text); Monatsübersicht
- **BAS-Vergleich** Soll/Ist mit Delta und „?“ für Schlüssel nur mit Soll oder nur mit Ist; Filter bis Leistungszeitraum und je Bauteil
- **Stundennachkalkulation** je Position: Ist-Stunden je BAS im Verhältnis der Soll-Stunden verteilt, Stunden ohne Soll auf alle Positionen umgelegt,
  nachkalkulierter Aufwandswert, Hochrechnung auf LV- oder Prognosemenge
- Ausgaben: Kontierungsliste und BAS-Vergleich (PDF), drei zusätzliche Blätter im Controlling-Excel
- **Bautagebuch**: Arbeitsstunden je BAS und Bauteil am Tag erfassen; Übernahme in die Stundenkontrolle des LV (genau einmal,
  Leistungszeitraum aus dem Rechnungszeitraum)

### Gerätekosten nach dem Schema der Baugeräteliste ✅
- Je Gerät (Stammdaten → Betriebsmittel, Art Gerät): mittlerer Neuwert, Abschreibung und Verzinsung sowie Reparatur in %/Monat,
  Einsatzstunden, Ansatz (Abminderung), Motorleistung, Verbrauch, Energiepreis, Schmierstoffe
- Ergebnis Vorhalte- und Betriebskosten je Monat und Stunde; Übernahme als Stundensatz in die Kalkulation

### Mobile Aufmaßerfassung ✅
- Eigene Handy-Ansicht (`?mobil=<LV>`, Aufgabenleiste → Abrechnen → „Aufmaß mobil erfassen“): Blatt wählen oder anlegen,
  Position mit Kurztext und Einheit, Rechenansatz mit Rechentasten und Ergebnisvorschau, Text, Fotos mit der Kamera
- Erfassung wird auf dem Gerät gespeichert und funktioniert ohne Netz; beim Senden (oder automatisch, sobald wieder online)
  werden die Änderungen auf den aktuellen Serverstand angewendet, gleichzeitige Änderungen am Arbeitsplatz bleiben erhalten

### Bedienaufbau nach Arbeitsbereichen ✅
- **Aufgabenleiste** links mit Gruppen Ausschreiben, Abrechnen, Kalkulieren, Controlling, Verwalten, Verknüpfen (im LV) bzw. Projekte,
  Auswerten, Verwalten (Startseite); Gruppen einklappbar, Einträge über „Anpassen“ ausblendbar, Leiste auf Symbolspalte reduzierbar
- **Menüzeile** Projekt, Bearbeiten, Ansicht, Drucken und Datenaustausch statt Reitern; Abrechnungs-Unteransichten direkt anwählbar
- Aufbau und Abläufe orientieren sich an gängigen AVA-Programmen; Gestaltung, Symbole und Texte sind eigenständig

### LV-Tabelle und Quick Info ✅
- **LV bearbeiten** als durchgehende Tabelle: Zeilennr., Pos.Nr., Kurztext, GR (LG/UG/GP/--), P (W/E), ZZ, V, w, H, LV-Menge, EH,
  Lohn, Sonstiges, Einheitspreis, Pos. Betrag, Ü (Übertrag), LT (Leistungsteil), M (Markierung A–Z/0–9), ZA (Nachtrag)
- Aktuelle Zeile direkt bearbeitbar; Pfeiltasten, Enter, Bild auf/ab, Strg+Pos1/Ende; F2/F3 Suchen, F6/F7 Zwischenablage,
  Alt+Einfg/Alt+Entf Position einfügen/löschen, F9 Positionsdetail; Spaltengruppen ein-/ausblendbar; „Nur Preise“/„Nur Mengen“
- Werkzeugleiste mit Datensatz-Navigation (erster/vorheriger/n von N/nächster/letzter), Rückgängig/Wiederherstellen;
  Fußzeile mit „automatisch rechnen“, Knopf **Rechnen** und LV-Summe
- F4 übernimmt den Wert der Zeile darüber; F5/Extras: **Spaltenwerte eintragen/löschen** (ZZ, LT, M, Ü, V, Prognosemenge, EP)
  für gesamtes LV, aktuelle LG/ULG oder Positionen mit Markierung; **LV sortieren**
- **Aufmaßblatt** mit Kopf wie im Formular: AMBL-Nr., Titel, BTCode, LZ, AZ, Abgrenzungsblatt, Firma, Partie, Vorgang, Takt, Geprüft;
  Blattnavigation (erstes/vorheriges/n von N/nächstes/letztes), Zeilennummern, Pos-Nummer und Ansatzformel
- **Menüzeile** Projekt, Bearbeiten, Anzeigen, Rechnen, Drucken, Extras mit Untermenüs (z.B. Bearbeiten › Leistungsverzeichnis,
  Drucken › Preisvergleich, Extras › Datenaustausch)
- **LV drucken** als Dialog: Drucktitel, Mengenbasis (LV/Prognose), Druckumfang (mit/ohne/nur Zusammenstellung, LG-Auswahl),
  Druckmaske (mit/ohne Preise), Deckblatt, Lang-/Kurztext, Sprache, Nr. der ersten Seite, Leer-LV, Mengenberechnung,
  Variantenzusammenstellung, Inhaltsverzeichnis, Seitenumbruch je LG/ULG
- **Rechnung drucken** als Dialog: Rechnung, Gliederung (Positionen oder LV-Gruppen), nur Deckblatt, Rechnungsart, Rechnungsnummer,
  Textzeile, Text für die Endsumme, Nr. der ersten Seite, Zusammenstellung (auf neuer Seite), Preise unterdrücken;
  Ausgabe als PDF, E-Rechnung oder ÖNORM-A2063-Datenträger
- **Bieterdaten** als Dialog: Bieterliste mit Neuer Bieter/Lösche Bieter; Name, Zusatz, Straße, Postfach, PLZ/Ort, Telefon, Telefax,
  E-Mail, zwei Ansprechpersonen, Angebotsdatum, Angebotsort, Form der Abgabe, Skonto, Zahlungsziel, Versanddatum, Notizen
- **Preisvergleich ausdrucken** als Dialog: Umfang (LV oder LG), Vergleichsmenge, Bieterauswahl, Druckvariante (alle quer,
  4 Bieter hoch, 6 Bieter quer), Positionsauswahl von/bis und nach Markierung; mit Mittelwert, theoretischem Billigstbieter,
  eigenem Preis, Anmerkungen und Bieterdaten
- **Leistungsverzeichnis umrechnen** (Rechnen-Menü): Prozent-/Pauschalumrechnung (gesamt, getrennt nach Lohn/Sonstiges,
  Betrag umlegen) und Währungsumrechnung mit Bereich (LV, LGs, Positionen von/bis), Rundung und Vorschau;
  **LV Umrechnungsprotokoll** unter Anzeigen
- **Ausschreibung** (Register Vorlage / Positionen / Optionen): Positionen aus Leistungsbüchern und Vorlageprojekten
  markieren (P), Mengen direkt erfassen, Übernahmeoptionen (Kalkulation, Preise, Menge, Mengenberechnung, Langtexte,
  Stoffgruppen, Lückeninhalte, wesentliche Positionen), LV zusammenfügen; Bearbeiten › Ausschreibung mit
  Fehlerprotokoll, Stoffgruppen generieren und Einheitspreise generieren
- **Prognosemengen erfassen** als eigene Ansicht: Positionskopf (Menge, EH, Lohn, Sonstiges, EP), Spalte Prog.Mg mit
  Enter-Weiterschalten, Menü Übernehmen (LV-Mengen, Faktor, anderes LV, als LV-Menge, löschen)
- **Aufmaßblattverzeichnis**: Tabellendarstellung (AmblNr, Titel, BC, LZ, AZ, Fi, PA, VO, TA, P, Datum, T, A; direkt
  bearbeitbar, Umnummerieren mit Eindeutigkeitsprüfung, Mehrfachmarkierung, F5/F9/Umschalt+F9, P löschen, Aufmaßblatt
  je Position) und Gliederungsdarstellung mit bis zu vier Ebenen
- **ÖNORM A2063 Leistungsverzeichnis exportieren** als Dialog: LV-Art des Datenträgers, Preisanteile, Umfang (alle,
  von/bis, markierte, Zusatzangebot); Extras › Datenaustausch mit den A2063-Befehlen (LB/LV/Abrechnung einlesen und exportieren)
- **Allgemeine Projektdaten A2063** als Dialog mit Baum (Allgemein, Kenndaten, Auftraggeber, Vergebende Stelle,
  LV-Ersteller, Bieter, Nachlässe, LB-Kenndaten): Nummer, Gewerk, Status, Preisanteil-Bezeichnungen, Währung und
  **Änderungsschutz** (Einheitspreise, Nummern/Texte/Einheiten, LV-Mengen, K7-Blätter), der jede Bearbeitung prüft
- **Summenblatt drucken** als Dialog: Auswahlkriterien von/bis (LZ, AZ, Bauteilcode, Position, Aufmaßblatt, Firma,
  Partie, Vorgang, Takt), Umfang (mit/ohne/nur Abgrenzung); Druckoptionen Blattnachweis, mit Preisen, nur Korrekturen
- **Bieterpreise erfassen** (Preisvergleich bearbeiten): Bieter wählen, Lohn/Sonstiges bzw. EP je Position eintippen,
  nicht angeboten (N), Anmerkung (A), Positionspreis und Angebotssumme; „Grundeinstellungen Preisvergleich“ = Bieter/Preisspiegel
- **Preisvergleich-Ausgaben** (Drucken › Preisvergleich): Preisvergleich, Angebotsprotokoll, ABC-Analyse,
  **Abweichungsanalyse** (PDF), Anmerkungen, **Alternative Varianten** (PDF)
- **Abrechnungsmengen übernehmen** (LV-Datenaustausch): geprüfte Aufmaßmengen als LV-Mengen, wahlweise mit den
  Ansätzen als LV-Mengenberechnung
- **Prognosemenge erfassen** als eigene Tabellenansicht; bisherige Baumansicht bleibt als **LV-Explorer**
- Aufgabenleiste mit **Quick Info** je Bereich (Ausschreiben, Abrechnen, Verwalten) und Bereich **Verknüpfen**
  (externe Tabellenkalkulation/Textverarbeitung, GAEB)

### Phase 9 – Vergabe vertiefen ✅
- **Bestbieterermittlung**: Zuschlagskriterien mit Gewicht (Summe 100 %), Preispunkte linear oder nach Abstand zum Billigstpreis,
  Punktevergabe je Bieter, Reihung (Gleichstand → niedrigerer Preis), im Vergabevermerk und als Vorschlag
- **Preisübernahme ins LV** von einem Bieter, Billigst-, Mittel- oder Medianpreisen mit Differenzliste und Auswahl vor dem Übernehmen
- **Prognosemengen** je Position; Preisspiegel, Wertung und ABC-Analyse wahlweise mit LV- oder Prognosemengen
- **ABC-Analyse** (LV-Preise oder Angebot, Grenzen einstellbar) mit Excel
- **Niederschrift über die Angebotsöffnung** (PDF, Word); **Anmerkungen je Bieterpreis** im Preisspiegel

### Phase 10 – Bauabrechnung ✅
- **Aufmaßblätter** mit Kopf (Blattnummer, Bezeichnung, Bauteil/Top/Geschoß, Leistungszeitraum, Abrechnungszeitraum = Rechnung,
  Abgrenzung, Status, aufgestellt/geprüft), Verzeichnis gegliedert nach Bauteil mit Filtern nach Zeitraum und Status
- **Prüfung** je Zeile: Korrekturansatz, Streichen, geprüft-Haken, Prüfvermerk; Ansatz des Auftragnehmers bleibt erhalten
  (PDF: durchgestrichen, Prüfergebnis rot); ungeprüfte Zeilen und Korrekturen werden gezählt
- **Summenblatt** je Abrechnungszeitraum (PDF, Excel mit allen Zeilen und Korrekturprotokoll)
- **Mengen aus Aufmaßblättern** in die Rechnung übernehmen (eingereicht und geprüft), **Prüfpfad** von der Rechnungsmenge zu den Blättern
- **Mengenvergleich** Auftrag – Prognose – Aufmaß – abgerechnet mit Schwellenwert und Mehr-/Minderkosten (Excel)
- **Formelkatalog** (19 Formeln für Flächen, Körper, Längen und Erdbau) und **Skizzen/Fotos** (verkleinert gespeichert, im PDF gedruckt) und **Skizzen-Zeichenwerkzeug** (Linie, Polygon, Rechteck, Kreis, Bemaßung, Text; Maßstab mit Längen-, Flächen- und Umfangsanzeige; nachträglich bearbeitbar)
- Übernahme aus dem Bautagebuch entfällt: das Bautagebuch führt keine Mengen je Position

### Phase 11 – Rechnung ✅
- **Aufschläge/Nachlässe** zusätzlich zum Gesamtnachlass, für alle Positionen oder einzelne Leistungsgruppen; Mehrgrenze
  (Bemessung höchstens Auftragssumme + x %), Mindergrenze (entfällt in der Schlussrechnung bei Unterschreitung um mehr als x %)
- **Preisgleitung**: Indexreihen mit Monatswerten (Einfügen aus Excel), fester Anteil, Schwellenwert, Zuordnung je Leistungsgruppe;
  je Rechnung wird der Leistungszuwachs (nach Gesamtnachlass) mit der wirksamen Indexänderung des Leistungsmonats umgerechnet
- **Haftbriefe** (Deckungs-/Haftrücklass, Vorauszahlung, Erfüllung) mit Status und Ablaufwarnung; Ablöse des Rücklasses je Rechnung
- **Rechnungsangaben** (UID, Auftragsreferenz, Bankverbindung, Zahlungsziel, Skonto), Rechnungsnummer des AN, Eingang, Leistungszeitraum
- **Rechnungsdeckblatt** (PDF) mit Beteiligten, Fristen, Rechnungsaufbau, Preisgleitungsnachweis und Freigabevermerken
- **E-Rechnung ebInterface 6.1**: Periode der kumulierten Rechnung (Mengenzuwachs je Position, Regie, Zu- und Abschläge),
  Betrag stimmt mit dem Rechnungsaufbau überein; Hinweise auf fehlende Pflichtangaben
- **Leistungsmeldung** (Excel): Leistung je Leistungsgruppe und Abrechnungsperiode, kumuliert und in % des Auftrags

### Phase 12 – LV-Werkzeuge ✅
- **Preise umrechnen**: um Prozent, auf eine Zielsumme (Pauschale) oder mit Faktor/Wechselkurs samt Währung; wahlweise je LG,
  Nachkommastellen wählbar, Preisanteile werden mitgerechnet; Vorschau und Protokoll (CSV), Rundungsdifferenz zur Zielsumme
- **Sortieren** der Gliederung nach Nummern; **LV einfügen** (gleiche Gruppen zusammenführen oder als neue LG anhängen) für Sammel-LVs
- **Prüfsummen** (Anzahl, Mengen- und Preissummen, Prüfzahlen über Texte/Mengen und Preise)
- **Mengendifferenzen**: Vergleich mit einem anderen LV-Stand (neu, entfallen, Menge, EP, Text geändert) als PDF und Excel
- **Bieterlücken**: leere Lücken zählen und mit einem Text füllen
- **Zweitsprache**: Texte je Position und Gruppe, Übersetzungstabelle (Excel hin und zurück), LV-Druck in der Zweitsprache
- **Stoffgruppen** je Position mit Auswertung; **Tops** mit Mengen je Position, Aufteilungsschlüssel und Kosten je Top (Excel)
- **Nachtragshistorie** (PDF)

### Phase 13 – Datenaustausch ✅ (Teil 1)
- **Tabellen-Import** (Excel, CSV): Kopfzeile wird erkannt (Pos.-Nr./OZ, Kurztext, Langtext, Menge, EH, EP); ÖNORM-Nummern
  mit oder ohne Punkte, sonst hierarchische Ordnungszahlen; Folgezeilen ohne Nummer ergänzen den Langtext; der eigene Excel-Export
  lässt sich wieder einlesen
- **Teil-LV zum Auspreisen** (ausgewählte LGs, mit oder ohne Preise) als ONLV, z.B. für Nachunternehmer
- **Preise aus Datei übernehmen** (ONLV, GAEB, Excel, CSV) nach Positionsnummer, wahlweise nur leere Preise und mit Aufschlag
- **Datenträger prüfen und betrachten** ohne Speichern: Format, Ersteller, Summen, Prüfmeldungen (doppelte Nummern, fehlende
  Einheiten/Mengen/Preise, Positionspreis ≠ Menge × EP, Preisanteile, Wahlpositionen ohne Normalposition, leere Bieterlücken)
- **Abrechnungsdatei ONRE (ÖNORM A 2063)**: Einlesen als neues LV oder in die Abrechnung eines bestehenden LV (Mengen je
  Leistungszeitraum, Aufmaßblätter mit Rechenansätzen, Rechnungsnummer/-datum, Nachlass; Meldung fehlender Positionen und
  abweichender Einheitspreise); Ausgabe je Teil- oder Schlussrechnung. An einer iTWO-Teilrechnung geprüft: Summen je ULG,
  LG und Gesamt (mit Preisanteilen und Nachlass) sowie alle Aufmaßansätze stimmen nach Ein- und Ausgabe überein.
  Erläuterungen in Hochkommas im Rechenansatz („138,30 'Wanddämmung'“) werden nicht gerechnet.
- **Offen, weil Normtext bzw. Beispieldateien fehlen**: B 2114/REB 23.003,
  Altformate B 2063/B 2062. Mit der Norm oder je einer Beispieldatei lassen sie sich anbinden.

### Phase 14 – Unternehmerseite ✅
Teil 1 ✅ – Stammdaten (projektübergreifend, eigener Bereich „Stammdaten“):
- **Preislisten** aus DATANORM 4 (A-/B-Sätze, Löschsätze, Preiseinheit, Codepage 850), Excel oder CSV; Artikelsuche,
  Rabatte je Rabattgruppe, Nettopreis je Einheit
- **Betriebsmittel** (Lohn, Material, Gerät, Fremdleistung, Sonstiges) aus Preislistenartikeln oder frei; Preiswartung aus den Preislisten
- **Kalkulation**: Komponenten aus Betriebsmitteln wählen, „Preise aus Stammdaten aktualisieren“
- **Lieferanten und Nachunternehmer** mit Gewerken, Sperrvermerk und Beurteilung (Qualität, Termintreue, Preis, Kommunikation)
- **Bauelemente** (Baudatenbank): Positionen mit Mengenfaktor speichern und mit einer Menge in eine ULG einfügen

Teil 2 ✅ – im LV unter „Unternehmer“ und im Bereich „Angebotsbuch“:
- **Nachunternehmer-Anfragen** mit Leistungsumfang, Teil-LV zum Auspreisen, Einlesen des ausgepreisten LV (ONLV, GAEB, Excel),
  Preisspiegel mit Nachlass, Bestpreis und Rang (Excel), Übernahme als Fremdleistung in die Kalkulation (mit eigenem Zuschlag)
- **Stundenvorgabe** aus Aufwandswert × LV-Menge bzw. Leistungsstand, je LG, Arbeitstage der Partie (Excel)
- **Soll-Ist-Vergleich** je LG: Leistung, Soll-Stunden und Soll-Kosten je Kostenart aus der Kalkulation, Ist-Buchungen,
  Abweichung und Ergebnis; Leistungsstand je Position oder aus der letzten Rechnung (Excel)
- **Angebotsbuch** über alle LVs: Status, Abgabe, Bindefrist, Summe, Bestbieter, Abstand, Rang, Trefferquote (Excel)

### Phase 15 – Bruttomittellohn ✅
- **K3-Sätze** in den Stammdaten (beliebig viele, kopierbar): Partie mit Beschäftigungsgruppe, KV-Lohn und Überzahlung;
  Überstunden mit Zuschlag, Zulagen mit Stundenanteil; bezahlte Nichtleistungszeiten (Urlaub, Feiertage, Krankenstand,
  Ausfallstunden) und Sonderzahlungen als Zeitanteil der produktiven Stunden; Abgaben des Dienstgebers auf Bruttolohn
  oder Lohn; lohngebundene Kosten je Stunde oder Arbeitstag → Mittellohnkosten
- **Lohntafeln** mit Gültigkeitsdatum; „Löhne aus Lohntafel“ aktualisiert die Partie nach Gruppe
- **Übernahme in die Kalkulation** eines LV (Partie, Aufzahlungen, Lohnnebenkosten, lohngebundene Kosten); der übernommene
  Stand bleibt im LV gespeichert und erscheint als eigenes Blatt in den K-Blättern (Excel); K3-Satz auch einzeln als Excel
- Neue Sätze enthalten Beispielwerte, die mit dem gültigen Kollektivvertrag zu ersetzen sind

### Phase 16 – Abnahmefälle aus der Programmdokumentation ✅ (Teil 1)
- **Preisanteile im LV bearbeiten**: Lohn und Sonstiges je Position; ein neuer Einheitspreis wird im bisherigen Verhältnis
  aufgeteilt (Lohn auf Cent gerundet, Rest in Sonstiges; ohne bisherige Anteile alles in Sonstiges)
- **Übernahme aus Vorlage-LV** (neben dem Leistungsbuch): Positionen wählen, Schalter für Langtexte, Vorbemerkungen,
  Mengen, Mengenermittlung und Preise; Vorschau der neu angelegten Gruppen vor dem Übernehmen
- **Prüfung vor dem Datenträger-Export** (ONLV, GAEB): Fehler werden vor dem Export gemeldet, das Prüfprotokoll bleibt
  eingeblendet und springt per Klick zur Position (auch in „Datenträger prüfen“ für das eigene LV)

### Phase 17 – Kostenmanagement vertiefen ✅
- **Kostenschätzung über den Gesamtbetrag** oder Kennwert × BGF, verteilt nach Prozentsätzen je Kostengruppe;
  Prozentsätze aus dem Kostenplan eines anderen Projekts übernehmbar; Beträge auf Euro, Summe stimmt exakt
- **Kostenstände festschreiben** (je Kostenstufe) und mit dem aktuellen Kostenplan vergleichen
- **Excel-Ausgabe** (Kostenplan, Kostenverfolgung, Kostenstände) und **Excel/CSV-Einlesen** des Kostenplans
- Auftrags-, Rechnungs- und Zahlungsverwaltung je Auftragnehmer bleibt im Projektkonto

### Phase 18 – Leistungs- und Mittelabflussplanung ✅
- **Planungsdiagramme** mit Zeitraum und Verlauf (gleichmäßig, Anlauf, Auslauf, Glocke), Zuordnung je LG/ULG (Position erbt,
  sonst Standarddiagramm); Planmenge aus Prognose- oder LV-Menge
- **Erstplanung**: Leistung bzw. Mittelabfluss je Monat, kumuliert, Lohnstunden aus der Kalkulation
- **Folgeplanung** zu einem Stichtag: abgerechnete Mengen als Ist im Monat der Rechnung, Restleistung über den verbleibenden
  Diagrammzeitraum (abgelaufene Diagramme: im Folgemonat); Stände festhalten; Excel je Monat und je LG

### Phase 19 – Kleinere Neuerungen laut Versionshinweisen ✅
- **Soll-Ist-Vergleich mit Restaufwand**: Soll-Kosten der noch offenen Menge, Prognose der Endkosten und des Ergebnisses je LG (auch Excel)
- **Summenblatt-Excel** ab dem 2. Abrechnungszeitraum mit „Vorperioden geprüft“ und „dieser Zeitraum“
- **LV-Tabelle**: Kennzeichen „B“ für Mengen aus der Mengenermittlung, Anzahl der Z-Positionen in der Fußzeile
- **Prognosemengen** (Werkzeuge): LV-Menge × Faktor, Übernahme aus einem anderen LV (Prognose-, LV- oder abgerechnete Mengen der
  letzten Rechnung), Prognosemengen als LV-Mengen übernehmen (Positionen mit Mengenermittlung bleiben unverändert)

### Phase 20 – Kalkulation vertiefen ✅
- **Umlagen** (Preisabstimmung): kalkulierte Beträge von Quellpositionen (anteilig) und/oder feste Beträge auf Zielpositionen
  bzw. -LGs verteilen, nach Gesamtpreis, Lohn oder Sonstiges; Eventual- und Wahlpositionen bleiben außen vor; Spalte
  „EP nach Umlage“ mit Änderung, Protokoll mit Rundungsdifferenz; „Preise ins LV übernehmen“ verwendet die umgelegten Preise
- **Betriebsmittel tauschen** in allen Positionen (Mengen bleiben), **ABC-Analyse der Betriebsmittel** inkl. Lohn

Dokumente, Besprechungsprotokolle, Bauzeitplan und Adressen deckt das Projektmanagement ab (Anbindung statt Doppelung).

### Phase 21 – Preisprüfung ✅

- Abweichungsanalyse je Angebot: Einheitspreise gegen Median, Mittelwert oder LV-Preise, frei wählbare Auffälligkeitsgrenze, Auswirkung (Menge × Differenz) und Sortierung nach Wirkung auf die Angebotssumme, Nullpreise und fehlende Preise
- Idente Positionen: gleiche Leistungen (Einheit und Text) in verschiedenen Haupt- und Untergruppen, uneinheitliche Preise je Bieter mit Spanne

### Phase 22 – Haftbriefverwaltung und Termine ✅

- Haftbriefverwaltung über alle Projekte (eigener Bereich): Status aktiv / läuft bald ab / abgelaufen / zurückgegeben, offene Haftungssumme
- Termine als iCalendar-Datei (.ics) für Outlook, Thunderbird oder Google: Ablauf von Haftbriefen, Angebotsabgabe und Ende der Bindefrist aus dem Angebotsbuch, mit Erinnerung

### Phase 23 – Stundenvorgabe für die Baustelle ✅

- Stundenvorgabe nach Aufmaßblättern (geprüfte Blattmengen × Aufwandswert), Hinweis auf Positionen ohne Aufwandswert, eigenes Excel-Blatt
- Vorgabescheine je Aufmaßblatt (PDF) mit Feldern für Ist-Stunden, Differenz und Unterschriften
- Vorgabe-LV (PDF): LV ohne Preise mit Aufwandswerten und Vorgabestunden je LG als Arbeitsunterlage

### Phase 24 – Deckungsbeiträge und Umlageverfolgung ✅

- Deckungsbeitragsliste je Position: EP − Einzelkosten der Kalkulation, DB in % und auf die Auftragsmenge
- Umlageverfolgung: Umlage je Einheit × Leistungsmenge; Rückstellungsbetrag und bereinigte Leistung zum Stichtag (Bauerlösabgrenzung)
- Excel-Ausgabe

### Phase 25 – Ausschreibungslisten und Mengen umrechnen ✅

- Listen als PDF: wesentliche Positionen, Zusatzpositionen (Z), Lückentexte (Ausschreiber-/Bieterlücken mit Inhalt, offene markiert), Schuttmassenberechnung
- Stoffgruppen mit Faktor und Einheit (z.B. 0,25 t je m²) für die Schuttmassen
- Mengen umrechnen um Prozent oder Faktor, mit Nachkommastellen, Aufrunden und LG-Auswahl; Positionen mit Mengenermittlung bleiben unverändert

### Phase 26 – Preisvergleich ergänzt ✅

- Nachlässe und Aufschläge je Leistungsgruppe und Bieter direkt erfassen (z.B. „01: 3; 03: -1,5“), nicht nur aus der Bieterdatei
- Anmerkungen zu Angeboten und Einheitspreisen als Liste (PDF) für das Aufklärungsgespräch

### Phase 27 – Bautagebuchmengen und Aufmaß-Anmerkungen ✅

- Im Bautagebuch je Tag ausgeführte Mengen zu LV-Positionen erfassen (LV des Projekts, Position, Menge oder Ansatz, Text)
- Im Aufmaßblatt „Mengen aus Bautagebuch“: offene Mengen auswählen und als Zeilen übernehmen (mit Datum), übernommene werden nicht erneut angeboten
- Anmerkungen der Aufmaßblätter und Prüfvermerke als fortlaufende Liste (PDF)

### Phase 28 – Leistungsbewertung und Auftragsentwicklung ✅

- Bewertung der Leistung zum Stichtag: abgerechnete Leistung, Abgrenzungsblätter, weitere Abgrenzungen, Vorräte, abzüglich Umlage-Rückstellung; Leistungsgrad
- Auftragsentwicklung: voraussichtliche Umsätze je Monat bis Bauende, erwarteter Endumsatz und Abweichung zum Auftrag
- Blatt „Leistungsbewertung“ im Soll-Ist-Excel

### Phase 29 – Kontrahenten- und Jahresbauverträge ✅

- Tarifrechnungen: Einzelaufträge nach den Tarifpreisen des LV abrechnen (Kopf, Auftrag/Objekt, Leistungszeitraum, Text, Mengen je Position)
- Erhöhungen getrennt nach Lohn und Sonstigem (Preisanteile) für gewählte LG, Zu- und Abschläge auf gewählte LG, Umsatzsteuer
- Rechnung als PDF mit Zusammenstellung; Statistik aller Rechnungsmengen je Position und Rechnungsliste als Excel

## Offene Punkte
- **XSD-Schemas der ÖNORM A 2063**: liegen nicht öffentlich vor (die AUER-Dokumentation nennt nur die Namen,
  auch für onpr/onaek/onpek/onbgs/onix 2015/2021). Mit den Schemadateien kann der Export zusätzlich formal
  validiert werden. Angebots-LVs mit Preisen werden bereits geschrieben und mit echten Angebotsdateien geprüft.
- **ONRE**: der Elementname für die Schlussrechnung ist angenommen; eine echte Schlussrechnungs-ONRE wäre hilfreich.
- **Beispieldateien gesucht**: B 2114 / REB-Abrechnungsdateien, Altformate B 2063/B 2062, echte GAEB-90-Dateien
  (D83/D84), GAEB DA XML anderer Programme.
- **IFC**: IFC-SPF (.ifc) und IFC-ZIP (.ifczip) werden gelesen; IFC-XML noch nicht.
- **ebInterface**: nur Version 6.1; 5.0/6.0 bei Bedarf.
- **K3-Vorgaben** (Bruttomittellohn): Standardwerte sind Beispiele und müssen gegen den aktuellen KV geprüft werden.
- **Baugeräteliste**: das Rechenschema ist umgesetzt; die Tabellenwerte (Neuwert, Sätze) der ÖBGL sind lizenziert und werden je Gerät eingetragen.
- **Noch nicht umgesetzt**: Schnittstelle 123erfasst (Stunden-CSV wird gelesen; Originalformat fehlt), EFB-Blätter (deutsches Vergaberecht), eigene Textverarbeitung
  (Dokumente kommen aus dem PM-Programm).
- Programmrahmen im klassischen Layout: Titelzeile „Ausschreibung - [Fenster]“, Menüzeile mit Zugriffstasten, Aufgabenleiste mit dunklen Gruppenköpfen (Ausschreiben, Abrechnen, Verwalten, Verknüpfen, Quick Info rot) auch in der Projektverwaltung; Befehle öffnen das markierte LV direkt in der gewählten Ansicht; Datenaustausch als eigenes Menü; Tabellen und Schaltflächen in Windows-Optik
- Startfenster „Projekte bearbeiten“ (Neues Projekt anlegen, Bestehendes Projekt öffnen, Projektverwaltung aufrufen), Öffnen-Dialog, Projekt-Menü mit Neues Projekt/Öffnen/Schließen/Projektverwaltung/Projektstadien (LVs desselben Bauvorhabens)
- Menüzeile je Fenster wie im Original: „LV bearbeiten“ mit Bearbeiten (F2–F7, Alt+Entf/Einfg, F5, nur Preise/Mengen, LV sortieren, Strg+P), Tabelle (Spalten ein/aus, Optimale Breite), Datenaustausch (Abrechnungsmengen), Fenster (Hauptmenü), ?; Hauptmenü mit Datenaustausch unter Extras
- Abnahmetests der Erhebung als automatische Tests (A02 Bieterpreise aus Preisanteilen, A03 Preisaufteilung, A05 Gewichtssumme, A08 Abgrenzungsblätter, A16 N und Nullpreis); Bieterpreis aus Preisanteilen exakt (BigInt) im Kern
- Anzeigen › LV Prüfsummen (Prüfsummen LV-Mengen je LG mit „nicht auszuwerfen“, Drucken); Anzeigen-Menü nach Original
- Ausschreibungsfenster mit eigener Menüzeile (Bearbeiten: Markieren F6, Markierungen löschen F5 mit von/bis, Gruppen nachmarkieren; Datenaustausch: LV-Mengen/Abrechnungsmengen aus der Vorlage übernehmen; Ansicht: LV-Langtext F9, Nur markierte Positionen sichtbar; Schablone: Öffnen/Speichern unter, Nummern 000–999)
- Tabelle › Spalten ein/aus wie im Original (PVZZw, Herkunftskennzeichen, Menge + EH, Preisanteile, Übertrag, Markierung, Leistungsteil, Mengenberechnung); Drucken › Ausschreibung mit Fehlerprotokoll, Lückentexten, Schuttmassen, wesentlichen und Zusatzpositionen
- Aufmaßblattverzeichnis („Abrechnungs- und Korrekturmodus“) und AMBL bearbeiten als eigene Fenster mit Menüzeilen wie im Original (Bearbeiten/Suchen/Drucken/Anmerkungen/Datenaustausch bzw. Aufmaßblatt/Bearbeiten/Suchen/Fenster)
- AMBL bearbeiten wie im Original: Blattnavigation statt Blattliste (Liste mit Filtern unter Fenster zuschaltbar), Spaltenfolge Pos-Nummer, Ansatzformel, Beschreibung
- Prognosemengen erfassen (Bearbeiten/Übernehmen/?) und Bieterpreise erfassen (Bearbeiten/Fenster/Datenaustausch/?) mit eigener Fenster-Menüzeile wie im Original
- Preisvergleich ausdrucken im Aufbau des Originals: Fehlende Preise ersetzen (Mittel-/Billigst-/Höchstpreis), Vergleichsbieter, Ausführungsvariante, eigene Kosten, Nachlässe in die EP einrechnen, Drucken/Bildschirm
- Grundeinstellungen Preisvergleich öffnet „Allgemeine Projektdaten“ mit Bieterdaten wie im Original: Baum, Bieterliste, Erforderliche Eingaben (Preisanteile, Positionspreis laut Bieter), Unterlagen/Vergabe, Prüfnotizen Sachlich/Technisch/Wirtschaftlich, Umsatzsteuer, Teilangebote, Telefonliste
- Rechnung drucken im Aufbau des Originals: Druckmaske ein-/zweizeilig, Deckblatt mit/ohne Kopfdaten, Rechnungskopf, Deckungsrücklass nach USt, Korrekturen, Skonto, Projektinfovariablen, Langtexte, Fehlerprotokoll, Abstand vor Mengenposition, Drucker/Bildschirm/E-Rechnung
- Container lässt sich sauber stoppen: SIGTERM/SIGINT beenden den Server (Verbindungen trennen, Datenbank schließen, spätestens nach 8 s), Compose mit init und stop_grace_period
- Haupt- und Obergruppen (HG/OG): Bearbeiten › Ausschreibung › HG/OG Nummern ändern, Zwischensummen in der Zusammenstellung, Prüfung der Zuordnung, Drucken › Preisvergleich › Idente Positionen in HG/OG
- Bearbeiten › Allgemeine Projektdaten als Untermenü (Ausschreibung, Leistungsverzeichnis, Preisvergleich); Ausschreibung: Gruppennummern voranstellen (übernommene LG in OG/HG), HG/OG Nummern ändern aus dem Ausschreibungsfenster
- Rechnungsverwaltung (Projektdokumentation Band 00): bis zu 100 Zusatzzeilen vor USt (K = B/%, der Reihe nach), Skonto/Zahlungsdatum/Rundung/zusätzlicher Text, Listen „Gestellte Rechnungen“ (automatisch beim Druck mit Nummer, letzter Ausdruck gilt) und „Erhaltene Zahlungen“ mit Alt+Einfg/Alt+Entf; Rechnungsdruck „abzüglich“ bisherige Rechnungen, erhaltene Zahlungen, gestellte Rechnungen oder keine; Deckung nach USt neben Haft-/Deckungsrücklass gesperrt
- Direktfaktura (Band 00): AR- und Korrekturmengen je Position direkt erfassen, Position von/bis, F2 Suchen, F5 AR-Spalte null, F6 LV-/AR-/Korrektur-/Prognosemengen übernehmen, automatisch rechnen; gesperrt sobald Aufmaßblätter vorhanden sind. Anzeigen › Rechnung als Kurzansicht (Σ Menge × LV-EP vor Nachlass und USt)
- Rechnungsdruck in den fünf Druckmasken des Originals: Layout 1 einzeilig, 2 zweizeilig, 3 mehrzeilig mit EP-Anteilen, 4 mit Beträgen je Anteil, 5 mit Preisgleitung (Mengen je Preisperiode, Lohn/Sonstiges, Indexgruppe); LG-Überschriften und Gruppensummen; Datenbasis Original/Korrektur/Überarbeitung (Original durchgestrichen unter der Korrektur); Preisunterdrückung nur in Layout 1
- Aufmaßblätter (Band 01): F4 kopiert ein Blatt auf eine freie Nummer (Originalansätze, ungeprüft, sofort einsortiert, doppelte Nummer gesperrt); geprüfte Blätter sind für die Bearbeitung gesperrt; Alt+K erfasst eine Korrektur zur aktuellen Zeile
- Projekt › Versionsverwaltung (Band 03): aktuellen Stand unter eindeutiger Bezeichnung aufnehmen, Version wiederherstellen (aktueller Stand wird vorher automatisch als Version gesichert), „Kopieren nach …“ als neues LV (Stand und Liste bleiben unverändert), Version löschen; Ablage im Stammdatenspeicher (Datei oder PostgreSQL)
- Quick-Menü (Band 04): Extras › Quick-Menü anpassen mit Ja/Nein je Eintrag, Auf/Ab innerhalb der Gruppe, Optionen Quick Menü anzeigen (Einblendsymbol), Immer im Vordergrund, Letztes Projekt laden, Baum-/Symbolliste, Profil laden/speichern; Verknüpfen › Diverse Internetlinks/E-Mailadressen mit je zwei geschützten Einträgen und bis zu 48 eigenen
- E-Rechnung (Band 00): Übertragungsdialog nach der PDF-Erstellung mit Registern Übersicht, Rechnungssteller, Rechnungsempfänger (Kundennummer), Rechnungsdaten, Zahlungsdaten und Log; Änderungen gelten nur für die Ausgabe; „Nur XML-Dateien“ (Einbringung über das USP); Zusatzzeilen der Rechnungsverwaltung als Abschläge im ebInterface
- Preisperioden und Indexgruppen (Band 00): Bearbeiten › Abrechnung › Preisperioden bestimmen (Beginn-LZ, erste Preisperiode 0/1, Indexwert je Periode, Indexgruppe und Anteil Lohn/Sonstiges, Schwellenwert) und Indexgruppen festlegen (Bereich von/bis, Leistungsgruppen); Mengen je Preisperiode aus der LZ-Aufteilung der ONRE-Datei oder dem Leistungsmonat der Rechnung; Layout 5 mit Mengen je PP und IGr, frühere PPs zusammenfassbar
- FIBU-Schnittstelle (Band 00): projektübergreifende XML-Sammeldatei (Rechnungsnummernvergabe mit Startwert und Maske für Serialisierung, Rechnung-Knoten mit Projekt, Währung, USt, Leistungssumme, Rücklass, Netto/USt/Brutto und Infofeldern); Export beim Rechnungsdruck, ausgenommen Rechnungen, die schon in der Rechnungsverwaltung stehen; Schaltfläche für die nächste Rechnungsnummer; Einstellung und Infofelder in den Rechnungseinstellungen
- Aufgabenleiste Abrechnen auf der Startseite: bei markiertem Ausschreibungs-LV wird das Auftrags-/Angebots-LV desselben Bauvorhabens geöffnet; gesperrte Einträge erklären, was fehlt
- Ausschreibung › Vorlage: Leistungsbücher stehen wieder als Vorlageprojekt zur Auswahl (die LV-Liste enthält keine Leistungsbücher)
- Ausschreibung › Positionen: Spalte P zeigt die Markierung (✓), Markieren auch per Doppelklick, Leertaste oder Eingabe eines Zeichens, Bereiche mit Umschalt+Klick bzw. zweitem F6; „Positionen übernehmen“ ohne Markierung übernimmt die aktuelle Position bzw. Gruppe
- Ausschreibung › Positionen: geöffnete LG/ULG und die aktuelle Zeile werden je Vorlageprojekt gemerkt und beim nächsten Öffnen wiederhergestellt
- LV-Tabelle: kein Absatzzeichen (¶) mehr hinter Kurztexten mit Langtext
- A2063 LB-Preisdatenträger (ONPR): Preise aus einem Preisdatenträger über die Positionsnummer einlesen (auch Preisanteile) und eigenen Preisdatenträger exportieren; A2063 Zusatz- bzw. Vertragsanpassungs-LV einlesen: neue Positionen als Nachtrag ins Auftrags-LV, vorhandene werden gemeldet
- Bearbeiten › Langtexte generieren: Langtexte (Grundtext und Folgetext) aus gleichnummerigen Positionen eines Vorlage-LV oder Leistungsbuchs übernehmen, Bereich von/bis Position, nur fehlende oder alle
- Prognosemengen 1 bis 4 je Position (wie Pm1–Pm4): aktive Spalte in „Prognosemengen erfassen“, Übernehmen › Abrechnungsmengen original/geprüft innerhalb der Positionsgrenzen von/bis; Vergleichsmenge in Preisspiegel, Wertung und LV-Druck wählbar (LV-Menge, Prognose 1–4)
- Rechnen › Abrechnung (Abrechnungsmassen rechnen): Auswahlkriterien wie beim Summenblatt (LZ, AZ, Bauteil, Position, Blatt, Firma, Partie, Vorgang, Takt, Umfang), Zielrechnung und „Auf bestehende Massen aufsummieren“ (bei Preisgleitung gesperrt); auch aus dem Rechnungsdruck und den Aufmaßfenstern
- LV-Tabelle, Prognosemengen und Bieterpreise: Spaltenbreiten mit der Maus am Rand der Überschrift ziehbar (Doppelklick = automatisch), je Tabelle gemerkt; „Optimale Breite“ setzt zurück
- Z-Positionen: beim Kopieren/Einfügen, neuer Position, neuer Folgeposition und Umnummerieren werden Grundtext- und Positionsnummern übersprungen, die in einem eingelesenen Standard-Leistungsbuch (ONLB, z.B. LB-HB 023) vergeben sind; Hinweis bei bestehenden Konflikten
- Neues Projekt anlegen: Dialog mit Projektname, LV-Code, Kennzeichnung und „Stamm für neues Projekt“ (Projekte, deren Code/Vorhaben/Bezeichnung mit STAMM beginnt); übernimmt Grundeinstellungen (Beteiligte, Währung, Leistungsbücher, Vergabe-, Abrechnungs- und Kalkulationseinstellungen) ohne Positionen, Bieter, Rechnungen oder Aufmaßblätter
- Spaltenbreiten auch in „Ausschreibung“ (Vorlagen und Positionen) und im Aufmaßblattverzeichnis ziehbar
- Durchgängiger Funktionstest (Projekt → LB-HB → Ausschreibung → Preisvergleich → Auftrags-LV → Aufmaß → Rechnung/FIBU/E-Rechnung → Datenaustausch, alle Menüs): Nummernsuche in „Ausschreibung“ vom Anfang der Nummer; neue Aufmaßblätter übernehmen den AZ und Blätter ohne AZ zählen zur jüngsten Rechnung; E-Rechnung erst nach erfolgreichem Rechnungsdruck; Vergabevorschlag nach Rang sortiert
- Allgemeine Projektdaten vollständig bearbeitbar: Zugelassene Aufschläge/Nachlässe, Umsatzsteuertabelle, Ausschreibungsvarianten, Teilangebote, Zusatzangebote, Kennwerte (LV-Summe je Einheit), Ständige Vorbemerkungen (im LV-Druck), Abrechnung/Rechnung › Kenndaten, Art (Ausschreibungs-/Angebots-LV); „Ausschreibung“: Mehrfachauswahl mit Strg/⌘+Klick und Umschalt+Klick; „Abrechnen“ im Ausschreibungs-LV mit Hinweis und „Auftrags-LV erstellen“ (mit Bieterpreisen oder den Preisen des LV)
- Kalkulation: Variablen (Kalkulations- und Positionsvariablen, vordefiniert MLK/MLP); Std/EH, Menge und Kosten je EH als Rechenansatz (z.B. Dicke*1,05), bei jeder Änderung neu gerechnet; K-Blätter importieren (K3, K6, K7 nach Positionsnummer, Variablen) aus einem anderen Projekt oder aus einer K-Blätter-Arbeitsmappe (Excel, inkl. eingebetteter Daten für verlustfreie Übernahme)
- Abrechnen ohne Umweg: Aufgabenleiste der Projektverwaltung ohne markiertes LV öffnet „Projekt öffnen“ und danach den gewählten Eintrag; das Ausschreibungs-LV findet seine Auftrags-LVs auch ohne Bauvorhaben (ausschreibungId in der LV-Liste); Einträge für das Altformat ÖNORM B 2063 entfernt
- Abrechnung nach Doku „01 Abrechnen“ ergänzt: Korrektur löschen, Tabelleneingabe L×B×T, Multiplikator, Vieleck aus Koordinaten, Positionsübernahme mit Faktor (MgFak), Druckoptionen Summenblatt/AMBL, Leerzustand „Neues Aufmaßblatt“, größerer Abstand zur Navigationsspalte
- AMBL-Eingabezeile nach Doku neu: Pos-Nummer, Ansatzformel, Multiplikator *= als eigene Spalte, Teil/Station, BC/LZ je Zeile (Bearbeiten → Spalten BC+LZ), Var., H, Ergebnis, EH, Kurztext, P; feste Spaltenbreiten
- ÖNORM A 2063:2021 als Standard für alle Datenträger (ONLV, ONLB, ONPR, ONRE), Ausgabe 2015 wählbar; Pflichtelemente, Einheitenliste, ONRE-Korrekturen (p-zeile/zeile, Gestrichen/Ergänzt, korrigiert/ergebniskorrigiert) und Einlesen; Schematests gegen die XSD (laufen, wenn die Schemas vorliegen – nicht im Repo).
- Weitere LV- und Rechnungsarten nach ÖNORM A 2063 (2021 und 2015): Vertrags-, Abrechnungs-, Zusatzangebots- und Vertragsanpassungs-LV im Exportdialog (mit Nummer, Zusatzangebotsliste und Status der Zusatzpositionen) und beim Einlesen; ONRE-Teilschlussrechnung (AR-Nr., Abgrenzung) und Regierechnung als Rechnungsart, auch beim Einlesen.
- Passwort selbst verwalten: Einladungslink statt Startpasswort (per E-Mail oder zum Weitergeben), „Passwort vergessen“ mit Link per E-Mail (SMTP über Umgebungsvariablen), „Passwort ändern“ im Programmkopf (mit bisherigem Passwort, andere Sitzungen enden); Anleitung für die eigene Webadresse (docs/WEBADRESSE.md).
- Sicherheit für den Zugang über die eigene Webadresse: Sperre nach Fehlversuchen (Konto und Adresse, steigend), Ersteinrichtung und Einzelplatz nur aus dem eigenen Netz, ohne Anmeldung nur kleine Anfragen, API-Beschreibung nur angemeldet, Sicherheits-Kopfzeilen (HSTS, nosniff, no-referrer), sichere Cookies über HTTPS, Proxy-Adressen nur aus privaten Netzen; gehärtete Compose-Vorlage und Anleitung (docs/WEBADRESSE.md).
- Start bricht nicht mehr ab, wenn in PM_ORIGIN „http://“ fehlt oder ein Eintrag unlesbar ist.
- Rechte je Projekt: Benutzer auf freigegebene Projekte beschränken, je Projekt Lesen oder Bearbeiten (höchstens mit der eigenen Rolle); selbst angelegte Projekte werden freigegeben; Leistungsbücher bleiben sichtbar. E-Mail-Versand: Status und „Testmail an mich“ in der Benutzerverwaltung, Anleitung für die SMTP-Angaben (docs/WEBADRESSE.md).

### Abgleich mit iTWO und ABK
- ✅ **Teilvergabe**: je Leistungsgruppe ein Auftragnehmer, eigenes Auftrags-LV je Bieter, Vergleich mit der Gesamtvergabe, Abschnitt im Vergabevermerk
- ✅ **Vertiefte Angebotsprüfung**: auffällige und wesentliche Positionen vorschlagen, Fragen an den Bieter, Aufklärungsschreiben (PDF, Word) ohne Vergleichspreise anderer Bieter, Antwort und Beurteilung je Position, Ergebnis im Vergabevermerk
- ✅ **Preisspeicher mit Preisstand**: Preise früherer Angebote und Aufträge über einen Preisindex (Stammdaten › Preisindizes, Werte selbst eintragen) auf den Stichtag umrechnen, nach Alter, Projekt und Herkunft eingrenzen, Preise gesammelt übernehmen
- ✅ **LV aus dem BIM-Modell**: gefilterte Bauteile einem Bauelement zuordnen; Leistungsgruppen, Positionen und Mengen entstehen in einem Schritt und lassen sich bei neuem Modellstand neu rechnen
- ✅ **Abrechnung im 3D-Modell**: Bauteile im Modell anklicken und (auch anteilig) als Zeilen ins Aufmaßblatt übernehmen; abgerechnete Bauteile sind eingefärbt, doppelte Verrechnung wird verhindert
- ✅ **Vergabeeinheiten**: Gesamt-LV auf Pakete aufteilen, je Paket ein Ausschreibungs-LV; Budget, Kostenberechnung, Vergabesumme, Rest und Abrechnung je Paket
- ✅ **Kostensplit**: Rechnungen auf Kostenträger aufteilen (Standard, je Leistungsgruppe, je Position oder nach Top-Mengen), PDF je Rechnung und Excel über alle Rechnungen
- Auftrags- und Paket-LV erhalten eine eigene Kopie der BIM-Modelle; im Auftrags-LV bleiben die beauftragten Mengen bei einem neuen Modellstand unverändert
- Die Preisdatenbank zeigt nur mehr Preise aus Projekten, die der Benutzer sehen darf
