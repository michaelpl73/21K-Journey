# 21K-Journey

Web-App, die ein Laufband über Bluetooth (FTMS) steuert und durch einen Trainingsplan führt.
Läuft in Chrome auf Android und in Edge oder Chrome auf Windows. Trainingsdaten bleiben auf dem Gerät.

**Sicherheit:** Immer den Sicherheitsclip tragen. Bei einem Verbindungsabbruch kann das Band weiterlaufen.

## Veröffentlichen
Alle Dateien in die oberste Ebene des Repositorys laden, dann Settings > Pages > Deploy from a branch > main, / (root).

## Versionen
- **1.6.0** (28.12.2026): Löschen korrigiert den Wochenstand, Startknopf ohne Scrollen sichtbar, Sicherungshinweis auf „Heute“, unterbrochenes Training fortsetzen, Einheiten mit Datum nachtragen
- **1.5.2** (28.12.2026): Feinschliff an Abständen, Schriftgrößen und Tasten, Fortschritt zeigt nur erledigte Einheiten als voll
- **1.5.1** (28.12.2026): Deutlichere Tasten und Felder, Training im Querformat, bessere Bedienung mit Vorlesefunktion und Tastatur
- **1.5.0** (28.12.2026): Neues Aussehen mit Startnummer, großen Ziffern und Countdown im Training
- **1.4.0** (26.12.2026): Kompletter Plan über 66 Wochen bis zum Halbmarathon, Pufferwochen, Lauftempo anpassbar
- **1.3.1** (26.12.2026): Die letzten 10 Sekunden vor einem Tempowechsel zählen einzeln herunter
- **1.3.0** (26.12.2026): Eigene Einheiten mit Intervallen, Wochensummen, Gewichtseintrag
- **1.2.0** (26.12.2026): Vorwarnung 30, 20 und 10 Sekunden vor Tempowechseln, weniger und größere Tempostufen, Datum zu jeder Planwoche
- **1.1.1** (26.12.2026): Neue Versionen kommen beim nächsten Öffnen sofort an
- **1.1.0** (26.12.2026): Mehrere Verbindungsversuche, Hinweis bei Auswahl des Lautsprechers, Versionsnummer unter „Mehr“
- **1.0.0** (26.12.2026): Erste Version mit den Wochen 1 bis 8

## Schriften
Big Shoulders und Instrument Sans, beide unter der SIL Open Font License (Lizenztexte in `fonts/`).

## Tests
`node --test tests/`
