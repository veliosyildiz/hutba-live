# Hutba Live

Live-Übersetzung der Freitagspredigt im Browser.

- **Cemaat:** scannt den QR-Code an der Wand, wählt die Sprache (Deutsch, English, العربية, Kurdî, Türkçe) und liest mit. Wer will, hört die Übersetzung mit Kopfhörern. Keine App, keine Anmeldung.
- **Steuerpult (Laptop mit Chrome):** Hutba der Woche einfügen, mit KI übersetzen lassen, am Freitag auf „Hutba starten“. Das Mikrofon hört den Imam, die Seite folgt ihm im Text, und alle Handys springen mit.

| Seite | Adresse |
|---|---|
| Zuhörer (für den QR-Code) | `https://DEIN-NAME.onrender.com/live` |
| Steuerpult (mit Passwort) | `https://DEIN-NAME.onrender.com/admin` |

---

## Einmalig einrichten (ca. 30 Minuten)

Du brauchst drei kostenlose Konten. Kosten fallen nur für die KI-Übersetzung an: etwa 1 € im Monat.

### 1. GitHub: hier liegt der Code

1. Auf [github.com](https://github.com) ein Konto anlegen (falls noch nicht vorhanden).
2. Den Code in ein eigenes Repository legen (das übernimmt Claude für dich, wenn du ihm Zugriff gibst).

### 2. Anthropic: Schlüssel für die KI-Übersetzung

1. Auf [console.anthropic.com](https://console.anthropic.com) ein Konto anlegen. Das ist getrennt vom Claude-Abo.
2. **Billing:** Guthaben aufladen (der kleinste Betrag reicht für viele Monate).
3. **Limits:** ein Monatslimit setzen, z. B. 5 $. Dann kann nie mehr abgebucht werden.
4. **API Keys → Create Key:** Name z. B. „Hutba“. Den Schlüssel (`sk-ant-…`) kopieren. Er wird nur einmal angezeigt.

### 3. Render: hier läuft die Seite

1. Auf [render.com](https://render.com) mit dem GitHub-Konto anmelden.
2. **New → Blueprint** wählen und das Repository `hutba-live` auswählen. Render liest die Datei `render.yaml` und richtet alles ein (kostenloser Tarif).
3. Render fragt nach den Werten:
   - `ADMIN_PASSWORD`: ein Passwort für das Steuerpult, frei wählen.
   - `ANTHROPIC_API_KEY`: der Schlüssel aus Schritt 2.
   - `GOOGLE_TTS_KEY`: leer lassen (siehe unten, optional).
4. **Apply** klicken. Nach 2–3 Minuten steht oben die Adresse, z. B. `https://hutba-live.onrender.com`.
   Ist der Name schon vergeben, hängt Render etwas an. Die Adresse bleibt danach für immer gleich.
5. `…/admin` öffnen, mit dem Passwort anmelden, Reiter **QR-Code → Drucken**. Den Ausdruck aufhängen.

### 4. Optional: schönere Stimme (Google Text-to-Speech)

Ohne diesen Schritt lesen die Handys mit ihrer eingebauten Gerätestimme vor. Das funktioniert, klingt aber je nach Handy unterschiedlich. Mit Google klingt es auf allen Handys gleich und natürlich.

1. Auf [console.cloud.google.com](https://console.cloud.google.com) ein Projekt anlegen.
2. Ein Rechnungskonto verknüpfen (Kreditkarte nötig; die Hutba liegt weit unter dem kostenlosen Kontingent). Unter **Budgets** ein Budget von 1 € mit Warnung setzen.
3. **APIs & Dienste → Bibliothek → „Cloud Text-to-Speech API“ → Aktivieren.**
4. **APIs & Dienste → Anmeldedaten → API-Schlüssel erstellen.** Den Schlüssel auf „Cloud Text-to-Speech API“ beschränken.
5. In Render unter **Environment** bei `GOOGLE_TTS_KEY` eintragen und speichern. Render startet neu.

Hinweis: Ein Gemini-Abo hilft hier nicht, das ist ein anderes Produkt. Kurdisch bietet Google nicht als Stimme an: Kurdisch gibt es als Text.

---

## Jede Woche

**Vorbereiten (z. B. Donnerstag):**

1. `…/admin` öffnen, Reiter **Vorbereiten**.
2. Den türkischen Text der IGMG einfügen, mit den arabischen Versen.
3. Gibt es eine offizielle deutsche Fassung, rechts einfügen. Dann wird sie wörtlich übernommen.
4. **Übersetzen** klicken. Nach 1–3 Minuten steht die Tabelle da. Jede Zelle lässt sich anklicken und ändern.

**Freitag:**

1. 5–10 Minuten vorher `…/admin` öffnen. Der kostenlose Server schläft, wenn niemand ihn benutzt, und braucht ca. 30 Sekunden zum Aufwachen.
2. Laptop mit dem Mischpult verbinden (Line-Out des Mischpults → Mikrofon-/Line-Eingang des Laptops) oder ein Mikrofon nah an einen Lautsprecher stellen.
   In Chrome unter `chrome://settings/content/microphone` das richtige Eingangsgerät wählen.
3. Wenn der Imam beginnt: **Hutba starten**. Beim ersten Mal fragt Chrome nach dem Mikrofon: erlauben.
4. Die Seite folgt dem Imam automatisch. Hakt es, mit **Weiter / Zurück** oder den Pfeiltasten nachhelfen, oder einen Satz anklicken.
5. Am Ende: **Hutba beenden**. Die Handys zeigen eine Abschlussnachricht.

**Probelauf ohne Imam:** Im Reiter Live ganz unten „Test als Zuhörer“. Eine Computerstimme liest die Hutba vor; auf dem Handy `…/live` öffnen und zuhören.

---

## Gut zu wissen

- **Server vergisst nach dem Einschlafen alles?** Kein Problem: Das Steuerpult merkt sich den Text der Woche und stellt ihn beim Öffnen wieder her. Darum immer denselben Laptop und Browser für das Steuerpult nehmen.
- **Mikrofon nur in Chrome oder Edge.** Firefox und Safari haben keine Spracherkennung. Die Erkennung läuft über Google und braucht Internet.
- **Verse und Hadithe:** Während der arabischen Rezitation steht auf den Handys schon die Übersetzung (bei Arabisch nur der arabische Text). Die türkische Bedeutung danach wird nicht doppelt vorgelesen.
- **Hängt die Stimme hinterher**, springt sie zum aktuellen Satz, statt immer weiter zurückzufallen.
- **Kosten im Blick:** console.anthropic.com → Usage. In den Render-Logs steht nach jeder Übersetzung, wie viele Tokens sie gebraucht hat.

## Am eigenen Computer ausprobieren (für Technik-Interessierte)

```bash
npm install
cp .env.example .env   # Werte eintragen
npm start              # dann http://localhost:3000/admin
```
