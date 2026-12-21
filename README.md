# Hutba Live

Web-App, die eine Freitagspredigt live übersetzt auf die Handys der Zuhörer bringt. In fünf Sprachen, ohne App und ohne Anmeldung.

**Ausprobieren:** [hutba-live.onrender.com/live](https://hutba-live.onrender.com/live) (der kostenlose Server braucht nach einer Pause etwa 30 Sekunden zum Aufwachen)

![Zwei Handys auf Deutsch und Arabisch, daneben das Steuerpult](docs/screenshot.png)

## Das Problem

Die Predigt wird auf Türkisch gehalten, aber nicht alle Zuhörer verstehen Türkisch. Mit Hutba Live scannen sie einen QR-Code, wählen ihre Sprache und lesen Satz für Satz mit. Auf Wunsch liest eine Stimme die Übersetzung über Kopfhörer vor.

Sprachen: Deutsch, Englisch, Arabisch, Kurdisch, Türkisch.

## So funktioniert es

1. **Vorbereiten:** Der Predigttext wird im Steuerpult eingefügt. Eine KI zerlegt ihn in Sätze und übersetzt sie. Jede Übersetzung lässt sich von Hand korrigieren.
2. **Mithören:** Während der Predigt erkennt der Browser am Laptop die gesprochenen Wörter und findet die passende Stelle im Text.
3. **Verteilen:** Der Server schickt die aktuelle Position in Echtzeit an alle Handys.

```
Mikrofon → Steuerpult (Chrome) → Server (Node.js) → Handys der Zuhörer
            Spracherkennung       Socket.IO          Text in 5 Sprachen,
            Textabgleich          Stimme erzeugen    auf Wunsch Stimme
```

## Technik

| Bereich | Eingesetzt |
|---|---|
| Server | Node.js, Express, Socket.IO |
| Oberfläche | HTML, CSS, JavaScript ohne Framework |
| Übersetzung | Gemini API, alternativ Claude API |
| Spracherkennung | Web Speech API (Chrome) |
| Vorlesestimme | Google Cloud Text-to-Speech (Deutsch, Englisch, Arabisch), sonst die Stimme des Handys |
| Hosting | Render, neue Version bei jedem Push auf `main` |

## Interessante Stellen im Code

- **Dem Sprecher folgen** (`public/admin.html`, `step`): Erkannte Wörter werden unscharf mit dem Text verglichen (Levenshtein-Distanz), denn die Spracherkennung macht Fehler. Passt mehrmals nichts, sucht die App die Stelle anhand der letzten Wörter neu.
- **Alle hören dasselbe** (`server.js`, `strandStart`): Der Server legt pro Sprache fest, welcher Satz gerade läuft. Wer später dazukommt, steigt mitten im Satz ein.
- **Tempo anpassen** (`server.js`, `pickRate`): Die App schätzt das Sprechtempo und spielt die Stimme bis zu 1,9-mal so schnell ab, damit sie nicht zurückfällt.
- **Ausfälle abfangen** (`server.js`, `viaGemini`): Ist ein KI-Modell überlastet, versucht es der Server erneut und wechselt dann zum nächsten Modell.

## Lokal starten

Benötigt Node.js ab Version 20.

```bash
npm install
cp .env.example .env   # Passwort und API-Schlüssel setzen
npm start
```

Zuhörerseite: `http://localhost:3000/live`, Steuerpult: `http://localhost:3000/admin`

Der Verlauf aller Versionen steht im [CHANGELOG](CHANGELOG.md).

## Über das Projekt

Ein Projekt von Veli Yildiz, Informatikstudent an der Technischen Hochschule Mannheim. Entwickelt mit KI-Unterstützung (Claude Code).
