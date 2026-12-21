# Versionen

Schema: **Hauptversion.Funktion.Korrektur**. Kleine Korrektur: 1.0.0 → 1.0.1. Neue Funktion: → 1.1.0. Großer Umbau: → 2.0.0.
Die aktuelle Version steht unten rechts im Steuerpult.

## 1.4.3
- README neu: kurze Vorstellung des Projekts mit Bild und Technik. Die Einrichtungsanleitung liegt jetzt in `docs/ANLEITUNG.md`.

## 1.4.2
- Behoben: Bei der Vorlesestimme fehlten am Satzanfang die ersten Buchstaben. Vor jedem Satz steht jetzt eine Viertelsekunde Stille, und das Handy springt nur noch vor, wenn man mitten in einen Satz einsteigt.

## 1.4.1
- Handy: Abschlussnachricht auf Deutsch richtig übersetzt („Möge Allah mit euch zufrieden sein.“); jede Sprache hat ihre eigene.
- Handy: „verbunden“ steht jetzt oben neben „Cuma Hutbesi“; unten „Bei Fragen: veliosyildiz@gmail.com“ in der jeweiligen Sprache.

## 1.4.0
- Anleitung im Steuerpult: Knopf in der Mitte der Kopfzeile, je nach Reiter „Anleitung · Vorbereiten“ oder „Anleitung · Live“ (auf Deutsch und Türkisch), mit markierten Bildern vom Steuerpult.

## 1.3.0
- Steuerpult erscheint erst nach dem Anmelden (vorher war die Oberfläche hinter dem Anmeldefeld sichtbar).
- Aufgeräumt: „Test als Zuhörer“, Tempo-Regler und Hinweistexte entfernt; Mikrofon-Bereich schlanker.
- Vorlesestimme wird bei Bedarf automatisch bis fast doppelt so schnell (1,9×).
- Zuhörer pro Sprache ohne Lautsprecher-Symbol.
- Handy: Fortschrittsbalken unter der Kopfzeile.

## 1.2.1
- Kopfhörer-Hinweis: unter „Verstanden“ kann man sich umentscheiden („Doch ohne Ton“).
- Einheitliches Sprach-Symbol (Weltkugel) überall, wo man die Sprache ändert: Handy, Startfenster, Steuerpult, Handy-Vorschau.
- Kein Emoji mehr bei „Handy-Vorschau“; Startfenster auf dem Handy mit dunklem Hintergrund.

## 1.2.0
- Handy-Vorschau im Steuerpult: kleines Handyfenster, Sprache per Knopf umschalten (zählt nicht als Zuhörer).
- Handy: großer Ton-Knopf direkt neben der Sprache; Kopfhörer-Hinweis nur beim Einschalten.
- Behoben: „[object Object]“ statt Anzahl der Handys (alte Seite aus dem Zwischenspeicher). Seiten werden jetzt nach jedem Update frisch geladen.

## 1.1.0
- Steuerpult auf Deutsch oder Türkisch (oben rechts umschalten, Standard Deutsch).
- Handy: Beim Öffnen zuerst die Sprache wählen; alle Texte auf dem Handy in der gewählten Sprache.
- Reihenfolge der Sprachen: Deutsch, العربية, Kurdî, Türkçe, English.
- Bei „Mit Ton“: Kopfhörer-Hinweis mit großem Ausrufezeichen, in der eigenen Sprache, dann Deutsch, dann Türkisch.
- Vorlesestimme passt ihr Tempo automatisch an den Imam an (bis +0,4); Grundtempo im Steuerpult einstellbar.
- Fehlermeldungen beim Übersetzen auf Deutsch oder Türkisch.

## 1.0.0
Erste fertige Version:
- Steuerpult: Hutba vorbereiten und mit KI übersetzen (Gemini), QR-Code, Live-Steuerung mit Mikrofon, Test als Zuhörer.
- Zuhörer-Seite: Deutsch, English, العربية, Kurdî, Türkçe; Verse und Hadithe ohne Doppelungen.
- Natürliche Google-Stimmen, ein synchroner Vorlese-Strang pro Sprache.
- Zuhörer pro Sprache im Steuerpult, Versionsnummer unten rechts.
