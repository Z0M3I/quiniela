# Día 2 — Bot de Telegram

**Estado: funcional en la capa de servicio y en la capa de Telegram (con API falsa).**
Falta probarlo con un token real y agregar la resolución/pago automático.

## Lo que ya funciona

- `/crear` guiado en 4 pasos: pregunta → duración → regla → fuente → confirmación.
- Creación real de mercado en el pm-AMM con 20 qUSDC de liquidez inicial.
- Tarjeta con probabilidad, barras, volumen, regla, fuente y último trade.
- Botones SÍ/NO de 1, 5 y 10 qUSDC.
- Compra real: wallet custodial, quote exacto, `minOutput`, swap on-chain y
  actualización de la tarjeta.
- `/saldo`, `/mercados`, `/posiciones` (PnL por cash-flow) y `/ranking` (volumen).
- Wallet custodial cifrada con AES-256-GCM; 0.02 SOL + 100 qUSDC por usuario nuevo.
- Límites: 10 qUSDC por trade y 200 qUSDC por usuario/día.

## Evidencia de la prueba end-to-end

La prueba `npm run e2e:telegram` maneja los handlers reales de grammY con una API
de Telegram falsa (sin token) y ejecuta transacciones reales en devnet.

- Mercado #3: `GSZC722C3YTe95DDatRtsvE5RS3D3i2uSmfLJRKu8Apo`
- Compra: 1 qUSDC → 1,928894 YES, fee 0,02 qUSDC
- Firma: [`24FL…MKcmz`](https://solscan.io/tx/24FL22ABy2x7Fc8TMEXYKwL9pjNsQvdscvcY9rtjJAwBh6bFgn9BCXaPwG7ZBth2a671FXVdWpgxfoc1wzrMKcmz?cluster=devnet)

Tarjeta generada:

```
🟨 Quiniela #3
¿Gana el test automatizado?

SÍ  ▓▓▓▓▓▓▓▓▓▓░░░░░░░░░░ 51.6%
NO  ▓▓▓▓▓▓▓▓▓░░░░░░░░░░░ 48.4%

🕒 Cierra: 4 dic, 13:31 (Bolivia) · en 4m
💧 20 qUSDC de liquidez · 1 trades · 1 qUSDC de volumen
📜 Gana el equipo local en los 90 minutos reglamentarios.

🕒 Último: @selftest compró 1,93 SÍ por 1 qUSDC
```

Salida de `/posiciones`:

```
#3 ¿Gana el test automatizado?
  1,93 SÍ · 0 NO · 51.6% SÍ
  invertido 1 qUSDC · valor 1 · PnL -0 qUSDC
```

## Errores encontrados y corregidos

1. **`ctx.editMessageText` dentro de un callback** fallaba con
   “Missing information for API call to editMessageText”. En un callback no
   siempre hay `ctx.chat`; la solución es usar explícitamente
   `ctx.api.editMessageText(cb.message.chat.id, cb.message.message_id, …)`.
   Se corrigió en los pasos de duración, cancelación y confirmación.
2. **Barras de probabilidad**: con 10 bloques, 51,6% y 48,4% se veían iguales.
   Ahora son 20 bloques con `floor`, para que SÍ y NO se diferencien.
3. **`node:sqlite`** devuelve filas con prototipo nulo; TypeScript exige
   `as unknown as T[]`. Corregido en las consultas.
4. **El bot no arranca sin token**: `index.ts` falla con un mensaje claro que
   indica crear el bot en @BotFather. Es intencional.

## Pendiente para cerrar el demo

- Token real de @BotFather en `.env` y **privacy mode desactivado** en el grupo.
- `/resolver` con pago automático (`resolveMarket` + `claimWinnings`).
- Botón de venta (opcional; el MVP puede quedarse en compra + settlement).
- `/ranking` por PnL en vez de volumen.
- Hosting 24/7 (Fly.io o VPS) y prueba con 3–5 grupos.
- Video de 2 minutos y texto de envío.

## Cómo correr

```bash
cd bot
npm install
npm run build
npm run selftest        # servicio: wallet + mercado + compra
npm run e2e:telegram    # handlers + fake API + compra real
npm start               # requiere TELEGRAM_BOT_TOKEN
```

El detalle de configuración, privacy mode y seguridad está en
[`bot/README.md`](../bot/README.md).
