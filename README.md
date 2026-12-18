# Rohstoff-Dashboard (privater Prototyp)

Prototyp eines Dashboards für Rohstoffpreise, Wechselkurse und News, als Vorbereitung für Lieferantenverhandlungen.
**Nur öffentliche Daten. Keine PKZ-Daten in diesem Repo oder in der Datenbank.**

## Aufbau

| Teil | Technik | Ort |
|---|---|---|
| Oberfläche | statisches HTML/JS + ECharts, supabase-js (CDN) | `web/`, gehostet auf Vercel |
| Datenbank + Login | Supabase (Postgres, Auth, Row Level Security) | Projekt «Rohstoff Dashboard Prototyp», Region Frankfurt |
| Datenabruf | Supabase Edge Function `ingest` | `supabase/functions/ingest/` |
| Zeitplan | `pg_cron`, täglich 05:15 UTC | Job `ingest-daily` |

## Datenquellen

| Material | Reihe | Quelle | Frequenz |
|---|---|---|---|
| Baumwolle | Cotlook A-Index (IMF) | FRED `PCOTTINDUSDM` | monatlich |
| Merinowolle | Wolle fein 19 Mikron (IMF) | FRED `PWOOLFUSDM` | monatlich |
| Merinowolle | AWEX EMI, RWS-Prämie | manuell | wöchentlich |
| Polyester | Brent-Rohöl (Proxy) | FRED `POILBREUSDM` | monatlich |
| Viskose | US-PPI Zellstoff (Proxy) | FRED `WPU0911` | monatlich |
| Leder | Rinderhäute (IMF) | FRED `PHIDEUSDM` | monatlich |
| Kaschmir, Seide, Leinen, Polyester-/Viskosefaser China | – | manuell erfasst | unregelmässig |
| Wechselkurse | USD/CHF, USD/CNY, CNY/CHF | EZB via [Frankfurter API](https://frankfurter.dev) | täglich |
| Kosten China | Konsumentenpreise China (Jahresteuerung, interpoliert) | IMF WEO DataMapper `PCPIPCH` | jährlich |
| News | Stichwortsuche je Material | Google News RSS (nur Titel, Quelle, Datum, Link) | täglich |

Seefracht ist bewusst nicht enthalten.

## Funktionen

- **Übersicht** mit Kacheln je Material und indexierten Wechselkursen.
- **Zeitraumwahl** (6 M, 1 J, 3 J, 5 J, alles, frei) für alle Charts, wird im Browser gespeichert.
- **Vergleich**: bis zu 8 Reihen indexiert (Beginn Zeitraum = 100).
- **Teuerungsrechner** (Kostentreiber-Korb): Rohstoff, Energie (Brent), Teuerung China, Währung CNY/USD und Franken-Effekt, mit einstellbaren Kostenanteilen und Vergleich zur Forderung des Lieferanten.
  Formel: Beitrag = Anteil × Veränderung; Währungseffekt = (Anteil Löhne × Teuerung + Anteil übrige CNY-Kosten) × (USD/CNY alt ÷ USD/CNY neu − 1); CHF = (1 + USD-Total) × (USD/CHF neu ÷ alt) − 1.
- **PDF-Export** der aktuellen Ansicht über den Druckdialog des Browsers.
- **Manuelle Erfassung** für Reihen ohne freie Datenquelle.

## Sicherheit

- Login über Supabase Auth. Benutzername ohne `@` wird zu `<name>@rohstoff-prototyp.local` ergänzt.
- Lesen und Schreiben nur für Benutzer*innen in `public.app_users` (RLS). Neue Registrierungen erhalten keinen Datenzugriff.
- Manuelle Werte dürfen nur in Reihen mit `kind = 'manual'` geschrieben werden.
- Die Edge Function `ingest` prüft ein Secret aus dem Supabase Vault (`ingest_secret`). Keine Passwörter oder Secrets im Repo.
- `web/config.js` enthält nur die öffentliche Projekt-URL und den Publishable Key.

## Betrieb

- Datenabruf manuell auslösen (SQL-Editor in Supabase): `select private.run_ingest('fx,fred,news');`
- Protokoll: Tabelle `ingest_log`.
- Supabase Free pausiert Projekte nach 7 Tagen ohne Aktivität; der tägliche Job hält das Projekt aktiv.
- Vercel Hobby ist nur für nicht-kommerzielle Nutzung gedacht.

## Lokal ansehen

`web/` mit einem beliebigen statischen Server öffnen, z. B. `npx serve web`.
