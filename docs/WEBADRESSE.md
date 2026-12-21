# Ausschreibung über eine eigene Webadresse (Synology)

Wie beim Projektmanagement: Die NAS hat eine DDNS-Adresse mit Let's-Encrypt-Zertifikat,
der Reverse Proxy der NAS leitet einen eigenen HTTPS-Port an den Container weiter.
Im Folgenden ist `firma.synology.me` die vorhandene DDNS-Adresse und `8444` der neue Port
(das Projektmanagement verwendet bereits `8443`).

Von außen ist danach **nur** das Programm über HTTPS erreichbar. Die DSM-Oberfläche, die
Freigaben und die Datenbank bleiben im eigenen Netz. Der Container sieht von der NAS nur
seinen eigenen Ordner `data`.

## Vorher
- Die Ausschreibung läuft im **Mehrbenutzerbetrieb** (nicht `EINZELPLATZ=1`) und das
  Administratorkonto ist angelegt. Die Ersteinrichtung ist über die öffentliche Adresse gesperrt.
- Im Compose-Projekt die Härtung aus `deploy/docker-compose.yml` übernehmen
  (`security_opt`, `cap_drop`, `cap_add`) und ein eigenes Datenbank-Passwort verwenden.

## 1. Reverse Proxy
Systemsteuerung → **Anmeldeportal → Erweitert → Reverse Proxy → Erstellen**

| | Quelle | Ziel |
|---|---|---|
| Protokoll | HTTPS | HTTP |
| Hostname | `firma.synology.me` | `localhost` |
| Port | `8444` | `8090` |

HSTS aktivieren. Unter **Benutzerdefinierte Kopfzeile → Erstellen**:

| Name | Wert |
|---|---|
| `X-Forwarded-For` | `$proxy_add_x_forwarded_for` |
| `X-Forwarded-Proto` | `$scheme` |

Damit kennt das Programm die echte Adresse (für die Sperre nach Fehlversuchen) und setzt
das Anmelde-Cookie nur für HTTPS.

## 2. Zertifikat
Systemsteuerung → **Sicherheit → Zertifikat → Einstellungen**: dem Dienst
`firma.synology.me:8444` das Let's-Encrypt-Zertifikat zuweisen.

## 3. Router
Portweiterleitung **8444 → NAS:8444** anlegen. Sonst keine Ports weiterleiten
(insbesondere nicht 5000/5001 der DSM, 8090 oder 5432). UPnP im Router ausschalten.

## 4. Schutz der NAS
- Systemsteuerung → **Sicherheit → Schutz → Automatische Blockierung** aktivieren
  (z. B. 10 Versuche in 5 Minuten, Ablauf nach 30 Tagen) und **DoS-Schutz** einschalten.
- Systemsteuerung → **Externer Zugriff → QuickConnect** ausschalten, falls nicht benötigt.
- Systemsteuerung → **Sicherheit → Firewall** aktivieren: erlauben aus dem eigenen Netz
  (z. B. 192.168.1.0/24) alles, aus dem Internet nur 8443 und 8444, sonst verweigern.
- DSM-Konten mit Zwei-Faktor-Anmeldung, Standardkonto `admin` deaktiviert, DSM und
  Container Manager aktuell halten.

## 5. Container-Einstellungen
In der Compose-Datei ergänzen und das Projekt neu erstellen:

```yaml
      - OEFFENTLICHE_URL=https://firma.synology.me:8444
      # Wenn die Ausschreibung als Reiter im Projektmanagement erscheint:
      - PM_ORIGIN=http://192.168.1.10:8080,https://firma.synology.me:8443
```

Für „Passwort vergessen“ und Einladungen per E-Mail zusätzlich das Postfach eintragen
(`SMTP_HOST`, `SMTP_PORT`, `SMTP_BENUTZER`, `SMTP_PASSWORT`, `SMTP_ABSENDER`). Ohne Postfach
zeigt die Benutzerverwaltung den Einladungslink zum Weitergeben an.

`SECURE_COOKIES=1` ist nicht nötig: Über HTTPS setzt das Programm sichere Cookies selbst,
im Büro funktioniert der Aufruf über `http://<NAS>:8090` weiterhin.

## Schutz im Programm
- Anmeldung: nach 5 Fehlversuchen je Konto oder Adresse 15 Minuten Sperre, jede weitere
  doppelt so lang (bis 24 Stunden); je Adresse höchstens 30 Fehlversuche pro Stunde.
- Passwörter mit scrypt gespeichert, Sitzungen als HttpOnly-Cookie (SameSite, über HTTPS „Secure“).
- Ohne Anmeldung nur kleine Anfragen (Anmeldung, Passwort-Links); API-Beschreibung nur angemeldet.
- Ersteinrichtung und Einzelplatzbetrieb nur aus dem eigenen Netz.
- Kopfzeilen: HSTS, `nosniff`, `Referrer-Policy: no-referrer`, Einbetten nur durch das Projektmanagement.

Danach ist das Programm unter `https://firma.synology.me:8444` erreichbar.
