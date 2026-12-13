# NoYoutube

Deine abonnierten YouTube Kanäle in einem persönlichen Feed, sortiert nach Kategorien.

## Funktionen

1. Kanäle und Playlists abonnieren und mehreren Kategorien zuordnen.
2. Den Feed nach Kategorie, Quellentyp und Suchbegriff filtern. Die Suche umfasst Titel und Kanalnamen der bereits importierten Videos deiner Abos.
3. Videos in „Später ansehen“ speichern. Die Liste kann zusammen mit Kategorien und Suche verwendet werden.
4. Videos direkt abspielen, den Player ohne Neustart minimieren und während der Wiedergabe zwischen Seiten wechseln.
5. Jedes Video direkt auf YouTube öffnen. Videos werden am Ende automatisch oder per Schaltfläche als gesehen markiert, jeweils mit Datum und Uhrzeit.
6. Ein tägliches Zeitlimit setzen. Bei Erreichen endet die Wiedergabe und die Anwendung pausiert. Die Einstellungen bleiben erreichbar.
7. Benachrichtigungen für ausgewählte Kategorien auf dem jeweiligen Gerät aktivieren.
8. Shorts standardmäßig ausschließen und diese Vorgabe pro Kategorie oder Kanal ändern.
9. Neue Videos durch Herunterziehen am Anfang des Feeds oder über „Aktualisieren“ frisch von YouTube einlesen.
10. Innerhalb einer Kategorie zwischen „Neueste“ und zufälligen „Vorschlägen“ wechseln. „Neue Vorschläge“ mischt die Auswahl erneut.
11. Mehrere Notizen pro Video anlegen und bearbeiten, sowohl direkt an der Videokarte als auch im Player.
12. Auf der Seite „Notizen“ alle eigenen Notizen mit verknüpftem Video durchsuchen und die Videos direkt in der App abspielen.
13. Abonnierte Kanäle und Playlists öffnen und ihre eingelesenen Videos durchsuchen. „Neueste“, „Vorschläge“ und „Später ansehen“ bleiben auf das gewählte Abo beschränkt. Kanalnamen an Videokarten führen ebenfalls zur Kanalansicht.
14. Kanäle nach Namen suchen oder einen @Namen beziehungsweise Link einfügen. Treffer zeigen Kanalbild und Beschreibung sowie vorhandene Abos. Kategorien lassen sich direkt auswählen und anlegen. Beim Abonnieren aus einer Kategorie ist diese vorausgewählt.

## Abonnieren

Der Dialog öffnet sich auf dem Handy am unteren Bildschirmrand. Namen werden mit „Suchen“ oder der Eingabetaste gesucht. Kanaladressen, @Namen und Playlistlinks werden nach einer kurzen Eingabepause automatisch erkannt. Die Suche zeigt mehrere passende Kanäle zur bewussten Auswahl. Sie verwendet den vorhandenen YouTube API Schlüssel auf dem Server. Ohne diesen Schlüssel bleiben direkte Kanaladressen mit Kanal ID über RSS nutzbar.

Ein Abo kann mehreren Kategorien zugeordnet werden. Neue Kategorien lassen sich im selben Dialog erstellen und werden sofort ausgewählt. Die Shorts Vorgabe wird aus den Kategorien übernommen und kann für das Abo angepasst werden. In einer geöffneten Kategorie führt „In dieser Kategorie abonnieren“ direkt zu diesem Ablauf.

Mehrere optionale Titelfilter können schon vor dem Abonnieren und später unter „Abo bearbeiten“ gesetzt werden. Jeder Filter hat ein eigenes Eingabefeld. Mit „Weiteren Filter hinzufügen“ wird ein weiterer Text ergänzt. Für zwei Tagesschau Ausgaben können beispielsweise `20:00 Uhr` und `18:00 Uhr` eingetragen werden. Ein Video wird zugelassen, sobald sein Titel mindestens einen dieser Texte enthält. Diese Regel gilt für den Import, den Feed, die Kanalansicht, die Suche, Vorschläge, „Später ansehen“ und Benachrichtigungen. Großschreibung, zusätzliche Leerzeichen und geschützte Leerzeichen werden beim Vergleich vereinheitlicht. Leere und doppelte Filter werden beim Speichern entfernt. Ohne Filter werden alle Titel zugelassen. Kommas bleiben Teil des jeweiligen Filtertexts.

Vorhandene einzelne Filter bleiben erhalten. Die Filter werden als einzelne Zeilen im bestehenden Textfeld `sources.title_filter` gespeichert. Eine zusätzliche Datenbankänderung ist dafür nicht nötig.

Unter „Importumfang“ lässt sich pro Abo auswählen, wie viele Veröffentlichungen geprüft werden: 15, 50, 100, 250, 500 oder 1000. Diese Auswahl ist schon beim Abonnieren und später unter „Abo bearbeiten“ verfügbar. Bei Kanälen werden die neuesten Veröffentlichungen aus diesem Umfang geprüft, danach greifen Titelfilter und Shortsfilter. 100 Veröffentlichungen mit dem Filter `20:00 Uhr` bedeuten daher höchstens 100 geprüfte Veröffentlichungen, aus denen die passenden Ausgaben übernommen werden. Beim Vergrößern des Umfangs werden beim anschließenden Aktualisieren ältere Videos nachgeladen. Eine Verkleinerung entfernt keine bereits gespeicherten Videos.

Bei Playlists gilt die Reihenfolge der Playlist. Zusätzlich steht „Gesamte Playlist“ zur Verfügung. Vorhandene Kanäle behalten zunächst den bisherigen Umfang von 15 Veröffentlichungen, vorhandene Playlists den vollständigen Import. Die Auswahl wird im neuen Feld `sources.import_limit` gespeichert. Dafür muss das aktuelle `supabase-upgrade.sql` oder, nach den bisherigen Updates, die einzelne Migration `supabase/migrations/20261201055202_subscription_import_limit.sql` ausgeführt werden.

Eine spätere Änderung gilt sofort auch für vorhandene Einträge. Diese bleiben samt Notizen, Gesehen Markierungen und gespeicherten Zuständen erhalten und werden nach Entfernen des Filters wieder angezeigt. Beim Aktualisieren werden geänderte YouTube Titel übernommen. Der Abruf bleibt auf die unter „Aktualisierung und Suche“ beschriebenen verfügbaren Einträge begrenzt.

Das Speichern des Abos und der erste Videoabruf werden getrennt angezeigt. Bei einem fehlgeschlagenen Abruf bleibt das Abo erhalten. „Videos erneut laden“ wiederholt ausschließlich den Abruf. Bereits vorhandene Abos werden erkannt und können direkt geöffnet werden. Nach dem Abonnieren führen Schaltflächen zu den Kanalvideos oder zum Feed. Der Dialog kann anschließend für einen weiteren Kanal verwendet werden.

## Reaktivierung

Das bisher konfigurierte Supabase Projekt ist wieder erreichbar. Die Datenbank benötigt die vorbereiteten Erweiterungen. Der verbundenen Supabase Verwaltung fehlt aktuell der Administrationszugriff auf dieses Projekt. Die ursprünglichen Zugangsdaten in `.env.local` wurden nicht verändert.

1. Node.js ab Version 22 verwenden und `npm ci` ausführen.
2. Eine vorhandene, gültige `.env.local` beibehalten. Falls sie fehlt, `.env.local.example` nach `.env.local` kopieren und gültige Werte eintragen.
3. Bei einer neuen Datenbank zuerst `supabase-schema.sql` im Supabase SQL Editor ausführen.
4. Danach `supabase-upgrade.sql` im SQL Editor des zugehörigen Projekts ausführen. Bei einer bestehenden Datenbank nur dieses Skript ausführen. Es enthält alle Erweiterungen aus `supabase/migrations/` in zeitlicher Reihenfolge. Mit `npm run db:prepare` wird es nach Änderungen an den Migrationen neu erstellt.
5. Im Supabase Dashboard die Anmeldemethode per E Mail und die erlaubten Adressen für die Anwendung konfigurieren.
6. Mit `npm run dev` starten, anmelden, Kategorien anlegen und Kanäle abonnieren.

Die Erweiterung ergänzt Spalten und eine Tabelle. Sie setzt die Datenbank nicht zurück. Bereits gespeicherte Zustände wie „Später ansehen“ werden zwischen mehreren Kopien desselben Videos vereinheitlicht. Bestehende Notizen bleiben erhalten und werden mit der YouTube Video ID verknüpft.

Der öffentliche Supabase Schlüssel darf im Browser verwendet werden. Der Schlüssel mit der Rolle `service_role` bleibt ausschließlich auf dem Server und wird für die automatische Aktualisierung benötigt.

## Shorts

Neue Kategorien blenden Shorts standardmäßig aus. Ein Kanal übernimmt die Vorgabe seiner Kategorien, solange dort keine eigene Auswahl getroffen wurde. Eine ausdrückliche Vorgabe am Kanal hat Vorrang.

Bei einem Kanal in mehreren Kategorien berücksichtigt ein gefilterter Feed die ausgewählte Kategorie. Im gesamten Feed bleibt ein Video sichtbar, wenn mindestens eine zugeordnete Kategorie Shorts erlaubt. Ohne Kategorie gilt die Voreinstellung, Shorts auszuschließen.

Der Filter wirkt beim Import, im Feed, in der Suche und bei Benachrichtigungen. Nach einer Änderung versucht die Anwendung erneut zu synchronisieren. Bereits gespeicherte Videos werden im Feed sofort nach der aktuellen Vorgabe gefiltert.

Die Erkennung ist eine Näherung. YouTube liefert für fremde Videos kein verlässliches öffentliches Shorts Kennzeichen. NoYoutube nutzt `#short`, `#shorts` und bekannte Videolängen bis einschließlich drei Minuten. Dadurch können auch normale kurze Videos ausgeblendet werden. Ohne gültigen YouTube API Schlüssel fehlen meist die Videolängen, dann greift nur die Kennzeichnung. Das ursprüngliche Projekt verwendete bereits einen Filter anhand der Videolänge.

## Aktualisierung und Suche

Während der sichtbaren Nutzung prüft die Anwendung beim Öffnen, bei der Rückkehr in die App und danach alle 15 Minuten, ob die Abos aktualisiert werden sollten. Das gilt auch beim Besuch der Notizenseite. „Aktualisieren“ und Herunterziehen am Anfang des Feeds starten sofort eine neue Anfrage und umgehen den RSS Zwischenspeicher. Gleichzeitige Anfragen werden zusammengefasst.

Die gewählten Kategorien, Suchbegriffe und Filter bleiben beim Aktualisieren erhalten. „Neueste“ sortiert nach Veröffentlichungsdatum. „Vorschläge“ mischt ausschließlich die bereits eingelesenen, passenden Videos. Die Reihenfolge bleibt beim Nachladen weiterer Seiten stabil. „Neue Vorschläge“ startet eine neue Mischung. Dabei gelten die Kategorieauswahl und der Shorts Filter weiter.

Zusätzlich startet der GitHub Actions Workflow `.github/workflows/daily-video-sync.yml` täglich um 04:00 Uhr in der Zeitzone `Europe/Berlin` einen Abruf aller aktiven Abos. Der Zeitplan berücksichtigt Sommerzeit und Winterzeit und funktioniert auch bei geschlossener App oder ausgeschaltetem Handy. GitHub kann den tatsächlichen Start bei hoher Auslastung verzögern. Nach 60 Tagen ohne Repositoryaktivität deaktiviert GitHub Zeitpläne in öffentlichen Repositories, bis der Workflow wieder aktiviert wird. Das entspricht den [dokumentierten Regeln für geplante Workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).

Der tägliche Abruf fragt YouTube ohne den Feed Zwischenspeicher ab. Der pro Abo gewählte Importumfang sowie Titel und Shorts Filter werden dabei angewendet. Bereits gespeicherte Videos, Gesehenmarkierungen, Notizen und Chats bleiben erhalten. „Aktualisieren“ und Herunterziehen funktionieren weiterhin zusätzlich.

Für die Einrichtung einmalig die Repository Secrets `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` und `YOUTUBE_API_KEY` hinterlegen. Die Werte werden nur dem Abrufschritt übergeben und nicht in den Quellcode geschrieben. In GitHub unter Actions kann „Daily video sync“ über „Run workflow“ auch manuell gestartet werden. Fehler einzelner Abos verhindern die Aktualisierung der anderen Abos nicht und führen zu einem fehlgeschlagenen Lauf. Details stehen in den Synchronisierungsprotokollen der App. `npm run sync:all` verwendet denselben Ablauf und liest lokal die vorhandene `.env.local`.

Der Feed entfernt Duplikate vor der Seiteneinteilung. Zustände werden für alle Kopien desselben Videos im jeweiligen Konto gespeichert. Die Suche berücksichtigt alle bereits importierten passenden Videos, auch auf späteren Seiten.

Kanäle mit dem Importumfang 15 verwenden weiterhin den RSS Feed. Für größere Umfänge liest die Anwendung die zugehörige Uploads Playlist über die YouTube API in Seiten mit höchstens 50 Einträgen ein und beendet den Abruf am gewählten Limit oder am Ende des verfügbaren Archivs. Falls die Uploads Playlist bei einem älteren Abo noch fehlt, wird sie zuerst aus den Kanalinformationen ermittelt. Ein fehlgeschlagener größerer Abruf wird als Fehler gemeldet und nicht durch einen unvollständigen RSS Abruf ersetzt. Bereits gespeicherte Videos und die Einstellung bleiben erhalten. „Aktualisieren“ wiederholt den Import. Der Ablauf folgt der [offiziellen YouTube Dokumentation](https://developers.google.com/youtube/data/guides/implementation/videos).

Playlists können mit einem gültigen YouTube API Schlüssel vollständig oder bis zum gewählten Limit eingelesen werden. Beim bisherigen vollständigen Playlistimport bleibt der RSS Ersatz bei fehlender oder nicht erreichbarer API erhalten. Die Suche umfasst weiterhin die tatsächlich importierten Videos. Ein unbegrenzter Import des gesamten Kanalarchivs ist nicht verfügbar.

Für eine korrekte Seiteneinteilung werden die passenden Einträge in Datenbankblöcken eingelesen und anschließend dedupliziert. Für sehr große Archive sollte dieser Schritt später in eine Datenbankabfrage mit serverseitiger Deduplizierung verlegt werden.

## Gesehen und Notizen

Manuell markierte und am Videoende automatisch erkannte Wiedergaben speichern Datum und Uhrzeit in `watched_at`. Die Markierung samt Zeitpunkt erscheint auf der Videokarte. Beim Zurücksetzen auf ungesehen wird der Zeitpunkt entfernt. Historische Markierungen ohne gespeicherten Zeitpunkt erhalten kein erfundenes Datum.

Über das Notizsymbol an der Videokarte oder im Player können mehrere Notizen zu einem Video angelegt, gelesen und bearbeitet werden. Alle Kopien desselben Videos teilen die Zuordnung über die YouTube Video ID. „Alle Notizen“ führt zur eigenen Notizenseite. Dort können Notiztexte, Videotitel und Kanalnamen durchsucht und die verknüpften Videos in der App abgespielt werden.

Die Datenbankerweiterung ergänzt den Videotitel und die Video ID als Momentaufnahme an vorhandenen Notizen. Beim Entfernen eines Abos bleiben diese Notizen mit dem verlinkten Video erhalten.

## KI Chats zu Videos

Das Symbol für die KI Analyse öffnet die Chats zum jeweiligen Video. Beim Start kann ein eigener Prompt angegeben werden, etwa „Fasse die Thesen zu Nvidia zusammen und gib die Quellen an“. Ein leeres Promptfeld startet eine allgemeine Analyse. Anschließend lassen sich Folgenachrichten im selben Chat senden. „Neuer Chat“ beginnt einen unabhängigen Verlauf zum selben Video. Vorhandene Chats können über die Auswahl wieder geöffnet werden. Entwürfe bleiben beim Wechsel zwischen Chats im geöffneten Dialog erhalten.

„Video“ verwendet die direkte Videoeingabe von Gemini. „Titel und Beschreibung“ ist eine ausdrücklich wählbare Alternative und wird im jeweiligen Chat gekennzeichnet. Die Datenbasis bleibt innerhalb eines Chats erhalten. Ein Video muss für die direkte Verarbeitung öffentlich verfügbar sein. Der Ablauf verwendet die [dokumentierte Videoeingabe](https://aistudio.google.com/docs/video-understanding?generate-content=true) und die bestehende [Gemini API](https://aistudio.google.com/api-reference/generate-content). Der konfigurierte Schlüssel und das Modell werden weiterhin nur auf dem Server gelesen. Ohne explizites Modell verwendet die neue Analyse `gemini-3.5-flash-lite`. Die bestehende `.env.local` wird nicht verändert.

Antworten erscheinen als auswählbarer Klartext. „Kopieren“ kopiert eine einzelne Antwort einschließlich der Quellenadressen, „Chat kopieren“ den gesamten Verlauf. Zeitmarken werden zu Videoverweisen, tatsächlich vorhandene Beschreibungslinks zu verlinkten Quellen. Unbekannte Quellenkürzel und Zeitmarken außerhalb der bekannten Videolänge werden nicht als Belege übernommen. Verlinkte Webseiten werden nicht automatisch abgerufen oder unabhängig geprüft.

Chats und Nachrichten werden im eigenen Konto gespeichert und über die YouTube Video ID zusammengeführt, auch wenn dasselbe Video durch mehrere Abos eingelesen wurde. Mehrere Chats desselben Videos bleiben getrennt. Das Speichern einer Frage und Antwort erfolgt gemeinsam. Wiederholte Anfragen mit derselben Nachrichtenkennung erzeugen keine doppelten Einträge. Änderungen durch eine andere Sitzung werden erkannt. Bei einem Fehler bleibt der Prompt erhalten. Wurde eine Antwort erzeugt, konnte aber nicht gespeichert werden, wird sie als ungespeichert angezeigt und lässt sich trotzdem kopieren.

Für die neuen Tabellen und Schreibfunktionen ist das aktuelle `supabase-upgrade.sql` oder nach den bisherigen Updates die Migration `supabase/migrations/20261202061003_video_analysis_chats.sql` nötig. Die Migration übernimmt vorhandene Zusammenfassungen einmalig als „Bisherige Analyse“ mit der Datenbasis „Titel und Beschreibung“. Die ursprünglichen Zusammenfassungen bleiben erhalten. Chats bleiben samt Nachrichten erhalten, wenn ein Abo entfernt wird. Der ältere Endpunkt `/api/summarize` bleibt zur Kompatibilität mit bereits geladenen früheren App Versionen bestehen.

## Player auf dem Handy

Der Player verwendet die offizielle YouTube Einbettung. Er bleibt beim Minimieren erhalten und unterstützt die Wiedergabe innerhalb der Seite. Verhindert ein Browser den automatischen Start, kann die Wiedergabe im Player manuell gestartet werden.

Eine verlässliche Wiedergabe bei gesperrtem Bildschirm wird innerhalb dieser Anwendung nicht angeboten. YouTube untersagt Hintergrundplayer in seinen [Entwicklervorgaben](https://developers.google.com/youtube/terms/developer-policies). Über „Auf YouTube öffnen“ kann das Video an YouTube übergeben werden. Ob die Wiedergabe dort bei gesperrtem Bildschirm verfügbar ist, hängt vom Gerät, Konto und Angebot von YouTube ab.

## Zeitlimit

Das Limit und die verbrauchte Zeit werden pro Konto in diesem Browser gespeichert. Gezählt wird sichtbare Nutzung außerhalb der Einstellungen. Unsichtbare Tabs und längere Ruhezeiten zählen nicht. Mehrere sichtbare Tabs teilen denselben Zähler. Um lokale Mitternacht beginnt ein neuer Tag.

Das ist eine selbst verwaltete Nutzungspause. Die Einstellungen erlauben das Ändern oder Entfernen des Limits. Andere Geräte und Browser haben eigene Zähler. Das Löschen der Websitedaten setzt den lokalen Zähler zurück.

## Benachrichtigungen bei geschlossener Anwendung

Die Zustellung benötigt eine erreichbare Datenbank, HTTPS, die unten genannten Schlüssel und eine regelmäßige Ausführung auf dem Server.

1. `npm run push:keys` einmal ausführen und die ausgegebenen Werte in den Umgebungsvariablen der Installation hinterlegen.
2. `VAPID_SUBJECT` auf die tatsächliche HTTPS Adresse der Anwendung oder eine gültige Kontaktadresse mit `mailto:` setzen.
3. `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` und `VAPID_SUBJECT` auf dem Webserver einrichten. Nach einer Änderung öffentlicher Variablen die Anwendung neu bauen. Für den alternativen Aufruf über `/api/cron/sync` werden dort zusätzlich `CRON_SECRET` und `SUPABASE_SERVICE_ROLE_KEY` benötigt.
4. Für den täglichen GitHub Workflow auch `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` und `VAPID_SUBJECT` als Repository Secrets hinterlegen. Damit werden nach dem Abruf um 04:00 Uhr auch die aktivierten Kategoriebenachrichtigungen zugestellt. Alternativ kann ein eigener Scheduler `GET /api/cron/sync` auf der Installation aufrufen und den Header `Authorization: Bearer <CRON_SECRET>` mitsenden. Dieser alternative Endpunkt benötigt den Service Schlüssel auf dem Webserver. Der GitHub Workflow benötigt keinen `CRON_SECRET` und führt den Import direkt aus.
5. In den Einstellungen die gewünschten Kategorien auswählen und Benachrichtigungen aktivieren.

Gesendet werden neue Veröffentlichungen nach dem Aktivieren der Benachrichtigungen, sobald sie bei einer Aktualisierung gefunden werden. Der erste Import alter Videos erzeugt dadurch keine rückwirkenden Meldungen. Ausgelaufene Geräteabonnements werden entfernt. Bei einer fehlgeschlagenen Zustellung bleibt der Zeitstempel für den nächsten Versuch erhalten.

Auf dem iPhone muss NoYoutube für Web Push zuerst über Safari zum Homebildschirm hinzugefügt und von dort geöffnet werden. Weitere Voraussetzungen beschreibt die [Next.js Dokumentation](https://nextjs.org/docs/app/guides/progressive-web-apps). Beim Abmelden werden Benachrichtigungen für dieses Gerät beendet.

## Umgebungsvariablen

| Variable | Zweck |
| :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | Adresse der erreichbaren Supabase Datenbank |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Öffentlicher Schlüssel |
| `SUPABASE_SERVICE_ROLE_KEY` | Privilegierter Schlüssel für die geplante Aktualisierung |
| `YOUTUBE_API_KEY` | Kanaladressen auflösen, Videolängen laden und Playlists vollständig lesen |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Öffentlicher Schlüssel für Benachrichtigungen |
| `VAPID_PRIVATE_KEY` | Privater Schlüssel für Benachrichtigungen |
| `VAPID_SUBJECT` | Kontaktadresse für den Versand |
| `CRON_SECRET` | Gemeinsames Geheimnis für den Scheduler |
| `GEMINI_API_KEY` | Erforderlich für neue KI Analysen und Folgenachrichten |
| `GEMINI_MODEL` | Optional zur Auswahl des Modells |

## Prüfungen

`npm run lint`, `npm test` und `npm run build` prüfen Code, Regeln und Produktionsbuild.

Die Tests enthalten eine lokale PostgreSQL Instanz mit PGlite und prüfen die Datenbankerweiterung sowie die Zugriffsregeln. Die Originaldatenbank wird dabei nicht angesprochen.

Für eine Browserprüfung mit ausschließlich lokalen Testdaten `node tests/start-preview.mjs` ausführen. Die Vorschau läuft auf `http://localhost:3100`. Auf der Anmeldeseite können `test@noyoutube.local` und ein beliebiges Passwort verwendet werden. Diese Vorschau ist nur ein Testserver und darf nicht veröffentlicht werden.
