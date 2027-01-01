# Familienkonto

Mobile, deutschsprachige Web-App für offene Zahlungen in einer Familie. Dunkles Design, getrennte Summen („Du zahlst“ / „Du bekommst“), Fälligkeiten, Einzelposten und Serien, Teilzahlungen mit Bestätigung und Verlauf. Die App überweist kein Geld. Ein Supabase-Projekt stellt **genau einen Haushalt** bereit. Kein Cloudflare, kein eigener Server, keine eigene Domain erforderlich.

## 1. Demo lokal testen

ZIP entpacken und den Ordner in VS Code öffnen. Im Terminal aus diesem Ordner:

```sh
python -m http.server 8000
```

Öffne `http://localhost:8000`. Auf Windows geht alternativ `py -m http.server 8000`, auf macOS/Linux ggf. `python3 -m http.server 8000`. Ohne Einträge in `config.js` startet die Demo ohne npm und ohne Supabase. Beispiel: Autoversicherung öffnen → 40,00 € melden → Familie → Demo-Person zu Mama wechseln → Eingang bestätigen. Demo-Änderungen verschwinden nach dem Neuladen. `index.html` nicht direkt doppelklicken (ES-Module benötigen in den meisten Browsern einen lokalen HTTP-Server).

## 2. Vorhandenes Supabase-Projekt vorbereiten

**Wichtig:** Prüfe, ob eine andere App dasselbe Projekt nutzt. Auth-Provider, öffentliche Registrierung, SMTP und Mailvorlagen gelten projektweit. Ändere sie nicht für ein gemeinsam genutztes Projekt, ohne die Auswirkungen zu prüfen; im Zweifel ein separates Projekt nutzen.

1. **SQL Editor → New query**: `supabase/01-schema.sql` komplett einfügen und **einmal** ausführen. Das Skript legt neue `fk_`-Tabellen und Funktionen an und aktiviert RLS. Es löscht keine bestehenden Tabellen. Bei einem Namenskonflikt nicht wahllos vorhandene Objekte löschen.
2. **Authentication → Sign In / Providers**: E-Mail-Anmeldung aktiviert lassen, **Allow new users to sign up** und **Allow anonymous sign-ins** deaktivieren. **Confirm email** aktiviert lassen. Für einen reinen Familienprojektbetrieb weitere nicht benötigte Provider deaktivieren. Die Oberfläche bietet ausschließlich den Einmalcode an; die Auth-Konfiguration ist kein technischer Ausschluss sämtlicher Passwort- und Recovery-APIs.
3. **Authentication → Users → Add user → Create new user**: Lege dich und deine Angehörigen je mit ihrer korrekt geschriebenen E-Mail an. **Auto Confirm User** aktivieren. Falls ein Passwort verlangt wird, pro Konto ein eigenes starkes, zufälliges Passwort setzen und nicht weitergeben. Das Anlegen verschickt keine Einladung. Bereits vorhandene Konten nicht neu anlegen; stelle sicher, dass ihre Adresse bestätigt ist.
4. Kopiere je Konto die **User UID** aus der Nutzerliste. Führe für jedes Konto `supabase/02-mitglieder.sql` mit seiner UID und einem Anzeigenamen aus. Nur für dich `admin`, für andere `member`. Bei Namen mit Apostroph im SQL-Text das Apostroph verdoppeln. Die UUID und echten Namen nie ins öffentliche Repo committen. Gib später den App-Link privat weiter: Jedes eingerichtete Mitglied fordert seinen ersten Code selbst an. Familienmitglieder **nicht** als Supabase-Projektteam einladen.
5. Aus **Connect** bzw. **Project Settings → API Keys** die Standard-Projekt-URL (`https://…supabase.co`) und den **Publishable Key** (`sb_publishable_…`) holen und in `config.js` eintragen. Falls du bisher nur Legacy-Schlüssel benutzt, erstelle/nutze den aktuellen Publishable Key. Nie `service_role`, `sb_secret_…`, DB-Passwort oder Brevo-Schlüssel eintragen. Die URL und der Publishable Key sind im Browser sichtbar; die Datenbankregeln schützen die Inhalte.
6. Optional lokal mit echten Konten testen: **Node.js 22 LTS** installieren. `npm install` und `npm run vendor` ausführen, dann wie oben per HTTP-Server öffnen. `npm install` erstellt `package-lock.json`; beim Push ins Repo mitnehmen. Das Supabase-SDK wird lokal gebündelt; zur Laufzeit kein CDN im Browser.

## 3. Brevo ohne eigene Domain

Der Weg ohne Domain ist eine **Übergangslösung**: Brevo schreibt einen Free-Mail-Absender für Transaktionsmails auf eine eigene Versandadresse um (z. B. `…@…t-sender-sib.com`). Die Mail kann trotzdem im Spam landen oder blockiert werden. Du kannst eine Adresse bei Gmail/Outlook bestätigen, aber deren Domain nicht für dich authentifizieren.

1. In Brevo **Settings → Senders, Domains & IPs → Senders** öffnen, **Add a sender** auswählen. Als Namen `Familienkonto`, als Adresse ein vorhandenes eigenes Postfach eintragen und mit dem Bestätigungscode aus diesem Postfach verifizieren.
2. **Settings → SMTP & API → SMTP**: Den dort angezeigten **Login** kopieren. **Generate a new SMTP key**, z. B. mit dem Namen `Familienkonto-Supabase`; den Schlüssel im Passwortmanager speichern.
3. Im Supabase-Projekt **Authentication → Emails → SMTP Settings** öffnen und **Enable custom SMTP** aktivieren:

   | Feld | Wert |
   |---|---|
   | Sender email | Dein in Brevo bestätigtes Postfach, nicht der SMTP-Login |
   | Sender name | `Familienkonto` |
   | Host | `smtp-relay.brevo.com` |
   | Port | `587` (STARTTLS) |
   | Username | Login aus Brevo → SMTP |
   | Password | Brevo-**SMTP-Schlüssel**, weder API-Key noch Brevo-Passwort |

4. **Authentication → Emails → Templates → Magic link or OTP**: Betreff `Dein Anmeldecode für Familienkonto`. HTML aus `supabase/login-code.html` einfügen. Entscheidend ist `{{ .Token }}` ohne Verifizierungslink. Diese App nimmt nur den eingetippten Code an. Bei dem hier empfohlenen, vorab bestätigten Konto muss die Vorlage **Confirm sign up** nicht geändert werden.
5. Mit einer echten Familienadresse anmelden und den Code eingeben. Bei Fehlern zuerst Supabase **Auth Logs**, dann Brevo **Transactional → Logs**, schließlich Spamordner prüfen. Bei `450 ... not yet activated` Brevo um die Freischaltung von Transaktionsmails bitten. Bei SMTP-Authentifizierungsfehlern den exakten Login und den SMTP-Key prüfen. Falls im Supabase-Projekt ein **Send Email Hook** aktiv ist, prüfe, ob dieser statt SMTP sendet. Ohne funktionierende Mailzustellung ist die Demo weiter nutzbar, der Live-Login aber nicht.

Referenzen: [Supabase SMTP](https://supabase.com/docs/guides/auth/auth-smtp) · [Supabase E-Mail-Templates](https://supabase.com/docs/guides/auth/auth-email-templates) · [Brevo SMTP](https://help.brevo.com/hc/en-us/articles/7924908994450-Send-transactional-emails-using-Brevo-SMTP).

## 4. GitHub Pages veröffentlichen

1. Bei GitHub Free ein **öffentliches** Repo anlegen, z. B. `familienkonto`. Lade die **entpackten Dateien** inklusive `.github/workflows/pages.yml` hoch, nicht bloß die ZIP. `config.js` enthält nur Projekt-URL und Publishable Key. Keine echten Familiennamen/E-Mails, Zahlungsdaten, `.env`-Dateien oder Geheimnisse committen.
2. Repo → **Settings → Pages → Build and deployment → Source: GitHub Actions** auswählen. Unter **Actions → Familienkonto veröffentlichen → Run workflow** auf `main` manuell starten, falls der erste Lauf vor der Pages-Konfiguration fehlgeschlagen ist.
3. Nach dem grünen Lauf steht die Adresse unter **Settings → Pages** (`https://DEIN-GITHUB-NAME.github.io/familienkonto/`). Hinterlege diese exakte Adresse unter **Supabase → Authentication → URL Configuration → Site URL**. Der Code-Login selbst braucht keinen Redirect und keinen Callback. Die Site URL gilt aber für etwaige andere Auth-Mails des Projekts.
4. Auf dem Handy: URL öffnen. iPhone/Safari: **Teilen → Zum Home-Bildschirm**. Android/Chrome: Browsermenü → **App installieren** oder **Zum Startbildschirm hinzufügen**, je nach Browser. Es gibt keinen Offline-Modus; Beträge werden nicht in einem Service-Worker-Cache gespeichert. Auf gemeinsam genutzten Geräten unter **Familie** abmelden.

## Rechte und Funktionsgrenzen

- Aktive Mitglieder sehen nur eigene Posten und zugehörige Zahlungen. Auch die Adminrolle in der App hebt das nicht auf. Das Supabase-Projektteam mit Zugriff auf den SQL Editor hat dagegen technisch Zugriff auf die Datenbank. Alle aktiven Familienmitglieder sehen die Anzeigenamen im Familienbereich.
- Familienadmins können normale Mitgliedskonten in der App sperren/freigeben. Neue Konten und Rollen werden im Supabase-Dashboard eingerichtet. Sperren verhindert neue Datenbankabfragen durch das Mitglied; bereits angezeigte oder kopierte Daten lassen sich nicht zurückholen. Der Zugriff ändert sich bei der nächsten Anfrage; die App hat keine Echtzeit-Synchronisation.
- Posten werden ab Tagesdatum als überfällig markiert; Fälligkeiten sind Kalenderdaten. Eine Teilzahlung wird erst nach Bestätigung abgezogen; pro Posten gibt es höchstens eine offene Zahlungsmeldung. Ein versehentlich angelegter Posten ohne gemeldete/bestätigte Zahlung lässt sich vom Ersteller stornieren.
- Serien erzeugen bei Anlage alle Termine im Voraus (2–24 monatliche bzw. 2–10 jährliche Termine). Bei zu kurzen Monaten wird auf den letzten Kalendertag gekürzt (Folgemonate verwenden wieder den ursprünglichen Tag). Ein Storno betrifft einen Termin. Keine endlosen Serien, Sammelbearbeitung, automatischen Erinnerungen, Kontenanbindung oder Budgets.

## Vor echten Daten einmal prüfen

Mit drei Testkonten (z. B. A und B als Mitglieder, C als Admin) anmelden. A legt einen Posten mit B an. Beide müssen ihn sehen, C darf ihn nicht sehen, obwohl C die beiden Mitglieder verwalten kann. A meldet eine Teilzahlung, B bestätigt den Eingang; der Rest muss sich bei beiden nach **Aktualisieren** ändern. C sperrt A; A klickt in seiner noch angemeldeten Sitzung auf **Aktualisieren** und darf keine Familienposten mehr sehen. Prüfe die E-Mail-Zustellung mindestens mit einem Postfach, das nicht Teil des Supabase-Projektteams ist.
