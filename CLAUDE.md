# Progetto Specifico: Scadenze & Garanzie Casa

## Configurazione App
- **Nome App:** Scadenze & Garanzie Casa
- **App ID (Package):** `it.ariachiaraweb.scadenzecasa`
- **Versione:** `1.0.0`
- **Librerie locali in `www/js/`:** `jspdf.umd.min.js`, `idb-keyval.js` (copiate da `node_modules` con `npm run copy:libs`)
- **Build:** `npm run sync` (copia librerie + `npx cap sync android`), poi `cd android && ./gradlew assembleDebug`
- `android/local.properties` non è versionato: va creato con `sdk.dir=...`

## Versione (regola obbligatoria)
- La versione si cambia **solo** in `android/app/build.gradle` (`versionName` / `versionCode`).
- `npm run copy:libs` / `npm run sync` eseguono `scripts/sync-version.js`, che genera `www/js/version.js` (non modificarlo a mano) e allinea `package.json`. La UI (Impostazioni) mostra `window.APP_VERSION`.
- Dopo ogni cambio versione: `npm run sync`, poi `gradlew assembleDebug`.

## Modello dati (IndexedDB, uno store per collezione)
`containers`, `items`, `attachments`, `settings` (chiave `main`). Il campo extra `items.completata` e `containers.ripartizione` sono estensioni al modello base.

## Regole Freemium (prodotto `scadenze_pro_lifetime`, 5,99 € una tantum)
- **Free:** 1 contenitore, 10 schede, 1 foto per scheda, PDF solo anteprima interna.
- **PRO:** tutto illimitato + notifiche locali, PDF completo (intestazione + ripartizione condominio), backup/ripristino JSON.
- Paywall via `requirePro()` / `showPaywall()` in `www/js/app.js`. Fuori da Android nativo: selettore Free/PRO nelle Impostazioni e acquisto simulato (debug).

## Compliance Android
- Foto solo con `<input type="file" accept="image/*">`; `READ_MEDIA_IMAGES/VIDEO` rimossi con `tools:node="remove"` (anche `SCHEDULE_EXACT_ALARM`: notifiche inesatte).
- Safe area: `--safe-bottom: max(36px, calc(16px + env(safe-area-inset-bottom)))` su modali, sheet e nav; `safe-area-inset-top` sull'header.
- Calendario: "Aggiungi al Calendario" usa `@capgo/capacitor-calendar` solo per `createEventWithPrompt` (intent `ACTION_INSERT`, editor di sistema). Non chiamare mai le API che leggono/scrivono il calendario: richiederebbero `READ_CALENDAR`/`WRITE_CALENDAR`, rimossi nel manifest con `tools:node="remove"`. Fallback: URL Google Calendar su browser, `.ics` altrimenti.
