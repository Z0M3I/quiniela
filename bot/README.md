# Quiniela — bot de Telegram

Bot en TypeScript (grammY) para crear y operar mercados binarios dentro de grupos,
con el pm-AMM real de Solana devnet.

## Estado

- `/crear` guiado: pregunta → duración → regla → fuente → confirmación.
- Tarjeta con probabilidad, volumen, regla, fuente y botones SÍ/NO de 1, 5 y 10 qUSDC.
- Compra desde el botón: quote exacto, `minOutput`, swap on-chain y actualización de la tarjeta.
- Wallet custodial por usuario, cifrada con AES-256-GCM.
- Fondeo automático: 0.02 SOL + 100 qUSDC de prueba por usuario nuevo.
- `/saldo`, `/mercados`, `/posiciones` (PnL), `/ranking` (por volumen), `/ayuda`.
- Prueba end-to-end con API de Telegram falsa (`npm run e2e:telegram`): crea un
  mercado real y compra desde un botón sin necesitar token.
- Resolución y pago automático: `/resolver` (solo creador), `resolveMarket` y
  `claimWinnings` para cada ganador. Probado en devnet con el mercado #3.
- Próximo: prueba con token real y usuarios.

## Requisitos

- Node.js 22+ (usa `node:sqlite`; probado en Node 26).
- Un bot de Telegram creado con [@BotFather](https://t.me/BotFather).
- La wallet creadora del Día 1 en `~/.config/quiniela/devnet-wallet.json`.
- El mint qUSDC del Día 1 (`8dr1yHbsYgNqdticFZPZpxAY44C5igD6gtAhG8eDCBCa`), cuya
  autoridad de mint es la wallet creadora.

## Configuración

```bash
cd bot
npm install
cp ../.env.example ../.env      # si no existe
# edita ../.env:
#   TELEGRAM_BOT_TOKEN=...
#   WALLET_MASTER_KEY=...        # openssl rand -base64 32
npm run build
npm run selftest                # crea wallet, mercado y compra de prueba
npm run e2e:telegram            # handlers + fake API + compra real
npm start
```

El `.env` vive en la raíz del repo y está en `.gitignore`. **Nunca lo commitees.**

### BotFather

1. `/newbot` → nombre y username.
2. Copia el token a `TELEGRAM_BOT_TOKEN`.
3. `/setprivacy` → elige el bot → **Disable**. Sin esto, el bot no recibe el texto
   libre del wizard en grupos (solo comandos y callbacks).
4. Agrega el bot al grupo. Para que los botones funcionen no necesita admin; para
   fijar la tarjeta o borrar mensajes, sí.

## Probar en Telegram

1. Agrega el bot al grupo.
2. Escribe `/crear@TuBot` (o `/crear` si desactivaste privacy).
3. Responde la pregunta, elige duración, escribe la regla y la fuente.
4. Confirma con **✅ Crear mercado**.
5. Toca **SÍ 1** con otra cuenta. La tarjeta debe actualizar la probabilidad.
6. `/posiciones` y `/ranking` en el grupo.

Para una prueba rápida, elige **5 min (prueba)** como duración.

## Arquitectura

```
src/
  config.ts        env, rutas, límites
  db.ts            SQLite (node:sqlite): users, markets, trades, claims
  wallet.ts        cifrado AES-256-GCM de claves custodiales
  solana.ts        connection, builder, clientes pm-AMM, fondeo
  markets.ts       crear mercado, quote, comprar, posiciones, ranking
  pm-amm-helpers.ts quote exacto y estado actual (copiado del kit oficial)
  ui.ts            tarjetas, barras, teclados, formato español
  bot.ts           comandos, wizard, callbacks
  index.ts         arranque y long polling
  selftest.ts      prueba end-to-end sin Telegram
```

### Flujo de una compra

1. El usuario toca `SÍ 5` → callback `q:buy:<id>:yes:5`.
2. `MarketService.buy` crea/fondea la wallet si es nueva.
3. `quoteSwap` calcula el output exacto con la comisión del 2%.
4. `send.swap` firma con la wallet custodial y espera confirmación.
5. Se guarda el trade en SQLite y se actualiza la tarjeta con la nueva probabilidad.

### Modelo de gas

Cada wallet de usuario necesita SOL para fees y ATAs. El bot envía 0.02 SOL al
crear la wallet. Con ~9,9 SOL en la creadora hay margen para ~400–500 usuarios.
Si el saldo de la creadora baja, el bot avisa al arrancar y los trades nuevos fallan
con un error claro.

## Seguridad y límites

- **Solo devnet.** qUSDC es un dólar de prueba; no tiene valor real.
- La wallet es **custodial**: el servidor puede firmar por el usuario. Si la
  `WALLET_MASTER_KEY` o el servidor se comprometen, se pierden los fondos de todos.
  En mainnet esto exigiría KMS, auditoría, límites y migración a autocustodia.
- Las claves se guardan cifradas con AES-256-GCM y AAD ligado al `telegram_id`.
- Límite por trade: `MAX_TRADE_USDC` (10 por defecto).
- Límite diario por usuario: `DAILY_USER_LIMIT_USDC` (200 por defecto).
- El bot no loguea claves ni secretos.
- Los montos se validan en el servidor; los botones no son confiables.

## Limitaciones actuales

- No hay botón de venta; solo compra y settlement.
- La resolución es la siguiente tarea.
- `/ranking` ordena por volumen, no por PnL (se mejora en la tarea 4).
- `/posiciones` consulta el estado on-chain por mercado; con muchos mercados puede
  tardar. Para el demo alcanza.
- La tarjeta se actualiza con debounce para respetar los límites de Telegram.
