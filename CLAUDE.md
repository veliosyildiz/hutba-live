# Hinweise für Änderungen an diesem Projekt

- **Version bei jeder Änderung erhöhen**, bevor committet wird: in `package.json` (`version`) und als neuer Eintrag oben in `CHANGELOG.md`.
  - Kleine Korrektur: letzte Stelle (1.0.0 → 1.0.1)
  - Neue Funktion: mittlere Stelle (1.0.1 → 1.1.0)
  - Großer Umbau: erste Stelle (→ 2.0.0)
  Das Steuerpult zeigt die Version unten rechts an (`/api/version`).
- Commits ohne Co-Autor- oder Sitzungs-Zeilen; Autor „Hutba Live“.
- Push auf `main` löst auf Render automatisch einen neuen Deploy aus.
- Texte für Nutzer auf Deutsch, einfach formuliert.
