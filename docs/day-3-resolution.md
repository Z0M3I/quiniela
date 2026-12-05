# Día 3 — Resolución y pago automático

**Estado: implementado y probado en devnet.** El creador resuelve con `/resolver`;
el bot ejecuta `resolveMarket`, marca el mercado, actualiza la tarjeta y paga a
cada ganador con `claimWinnings`.

## Flujo

1. El creador escribe `/resolver`.
2. El bot lista sus mercados cerrados (`endTs` ya pasó) y sin resolver.
3. El creador elige uno y confirma **SÍ** o **NO**.
4. El bot verifica que sea el creador y que el mercado haya cerrado.
5. `builderClient.send.resolveMarket(market, side)` firma on-chain.
6. Se marca el mercado como resuelto en SQLite.
7. En segundo plano, `settleWinners` recorre a los traders:
   - lee el saldo del token ganador de cada wallet,
   - si tiene saldo, firma `claimWinnings` con la wallet custodial,
   - registra el pago en `claims`,
   - si la wallet no tiene SOL para la fee, le envía 0,005 SOL.
8. La tarjeta se edita al estado resuelto y se anuncia en el grupo:
   “Mercado #X resuelto SÍ. N ganadores pagados · Y qUSDC”.

## Evidencia on-chain

Mercado #3 (`GSZC722C3YTe95DDatRtsvE5RS3D3i2uSmfLJRKu8Apo`), resuelto **SÍ**:

- Resolución: [`3MVA…ma4`](https://solscan.io/tx/3MVAv1hJQFzxfnKDBYdikKCMjDdQmd6CBo3Bqg2DNdGThvVBAoHzSG88KoFYsdTx9caUSuRn3Bqm3x6bK4dCAma4?cluster=devnet)
- Pago al ganador: [`5etJ…5aG`](https://solscan.io/tx/5etJJjGUZfLidn5s8GWjz9x5aCQuvpogsKGmBiYWUebf1bEo6U3ti6giXS58NsCEk9zmHugysjz5wsYWU1AEt5aG?cluster=devnet)
- Pagado: **1,928894 qUSDC** (1 token ganador = 1 qUSDC)
- Saldo del usuario después: **100,928894 qUSDC** (había comprado 1)
- Tarjeta final: SÍ 100,0% · NO 0,0% · “Resuelto: SÍ”

## Modelo de confianza (importante)

- La autoridad on-chain del mercado es la **wallet creadora del bot** (la misma
  que creó el mercado).
- El bot impone por fuera que solo el **creador de Telegram** pueda resolver,
  comparando `markets.creator_user_id` con el `telegram_id` que pulsa el botón.
- Esto es aceptable para devnet, pero **no es descentralizado**: si la wallet del
  bot se compromete, cualquiera con esa clave puede resolver cualquier mercado.
- Para mainnet haría falta: multisig (Squads), oráculo para resultados deportivos
  o una ventana de disputa. El pm-AMM no trae oráculo; la resolución es manual.

## Errores y decisiones

1. **La prueba esperaba 8 s y el claim tardó ~12 s.** El pago se ejecuta en
   segundo plano y cada ganador es una transacción. Se cambió la prueba a polling
   de hasta 30 s. En el bot real no bloquea la respuesta del callback.
2. **Claims secuenciales.** Con 10–20 ganadores tarda decenas de segundos. Para el
   demo está bien; si hay muchos usuarios, se puede paralelizar con un límite o
   usar una cola.
3. **Si un claim falla**, se cuenta como pendiente y se puede reintentar. No se
   pierde el saldo: los tokens siguen en la wallet del usuario.
4. **La resolución es irreversible.** Por eso hay una pantalla de confirmación con
   SÍ/NO y un botón de cancelar.

## Pendiente

- Probar `/resolver` con un token real y un grupo real.
- Hosting 24/7.
- Prueba con 3–5 grupos y métricas.
- Video de 2 minutos y texto de envío.
- Opcional: botón de venta antes del cierre.
