# Quiniela

Mercados de predicción binarios dentro de grupos de Telegram, en español, sobre Solana.

**Bot en devnet:** [@Quiniela_Sol_Bot](https://t.me/Quiniela_Sol_Bot) (privacy mode desactivado).

> **Estado:** Días 1–3 completados — ciclo pm-AMM real, bot con `/crear` + tarjeta +
> compras, y resolución con pago automático. Probado de punta a punta en devnet con
> una API de Telegram falsa. Falta la prueba con token real, hosting y usuarios.
> Todo lo de este repo se construyó durante el hackathon *Perps and Prediction Markets*
> de Solana Foundation (diciembre 2026).

## Resultado del Día 1 (devnet)

- Mercado: [`7zAKnNs6…QPgk`](https://solscan.io/account/7zAKnNs6sAwTqwFB27cenARjBxPsLLrLkxumDBSpQPgk?cluster=devnet)
- 3 trades reales contra el pm-AMM: comprar SÍ, comprar NO y vender SÍ.
- Resuelto YES; el trader cobró 8,509619 qUSDC por sus tokens ganadores.
- 7 transacciones, todas `ok`, con un costo de red de 0,000005 SOL cada una.
- Comisión generada: 0,150310 qUSDC; 50% creador / 50% DAO.
- Detalle, firmas y tiempos: [`docs/pm-amm-spike.md`](docs/pm-amm-spike.md).

## Resultado del Día 2 (bot, devnet)

- Bot con `/crear` guiado, tarjeta de probabilidad y botones SÍ/NO de 1, 5 y 10 qUSDC.
- Compra real desde un botón, con wallet custodial cifrada y actualización de la tarjeta.
- Prueba end-to-end con API de Telegram falsa + pm-AMM real: mercado
  [`GSZC…8Apo`](https://solscan.io/account/GSZC722C3YTe95DDatRtsvE5RS3D3i2uSmfLJRKu8Apo?cluster=devnet)
  y compra de 1 qUSDC → 1,928894 YES.
- Detalle y errores corregidos: [`docs/day-2-bot.md`](docs/day-2-bot.md).

## Resultado del Día 3 (resolución, devnet)

- `/resolver` para el creador, con confirmación SÍ/NO y `resolveMarket` on-chain.
- Pago automático a cada ganador con `claimWinnings`; el mercado #3 pagó
  1,928894 qUSDC por 1,928894 YES.
- Tarjeta actualizada a “Resuelto: SÍ” y aviso en el grupo.
- Firma de resolución: [`3MVA…ma4`](https://solscan.io/tx/3MVAv1hJQFzxfnKDBYdikKCMjDdQmd6CBo3Bqg2DNdGThvVBAoHzSG88KoFYsdTx9caUSuRn3Bqm3x6bK4dCAma4?cluster=devnet)
- Firma de pago: [`5etJ…5aG`](https://solscan.io/tx/5etJJjGUZfLidn5s8GWjz9x5aCQuvpogsKGmBiYWUebf1bEo6U3ti6giXS58NsCEk9zmHugysjz5wsYWU1AEt5aG?cluster=devnet)
- Detalle y modelo de confianza: [`docs/day-3-resolution.md`](docs/day-3-resolution.md).

## Qué es

Quiniela convierte un grupo de Telegram en un mercado de predicción:

1. El admin del grupo crea un mercado binario (ej. "¿Gana Bolivia el domingo?").
2. El bot publica una tarjeta con la probabilidad actual y botones SÍ / NO.
3. Los miembros compran con un tap, sin instalar wallet (wallet custodial de devnet).
4. Al cerrar, el creador resuelve y el bot paga a los ganadores.
5. `/posiciones` y `/ranking` muestran el resultado del grupo.

## Por qué Solana

- Liquidación en segundos y comisiones de fracciones de centavo: hace viables apuestas de 1–10 USDC.
- El programa pm-AMM ya está desplegado y es open source: no necesitamos escribir Rust.
- Cada swap deja una firma verificable: la tracción se puede auditar on-chain.

## Por qué pm-AMM

El pm-AMM de Paradigm está diseñado para tokens de resultado (pagan 1 o 0). A diferencia de un order book, un LMSR o un AMM de producto constante, mantiene liquidez instantánea alrededor del 50%, retira liquidez de forma dinámica al acercarse el vencimiento y produce una pérdida esperada uniforme para los LPs. Ver [`docs/pm-amm-spike.md`](docs/pm-amm-spike.md).

## Stack

- TypeScript + Node.js (CommonJS para evitar el bug de `BN` del SDK).
- grammY para el bot de Telegram.
- SQLite nativo de Node (`node:sqlite`) para usuarios, mercados, trades y claims.
- `@pm-amm/sdk` + `@solana/web3.js` para toda la parte on-chain.
- Sin Rust, sin programa propio, sin web app en el MVP.

## Bot de Telegram

```bash
cd bot
npm install
npm run build
npm run selftest     # wallet + mercado + compra, sin Telegram
npm start            # requiere TELEGRAM_BOT_TOKEN en ../.env
```

El bot usa wallets custodiales de devnet, cifradas con AES-256-GCM. Cada usuario
nuevo recibe 0.02 SOL y 100 qUSDC de prueba. El flujo completo, la configuración
de @BotFather (privacy mode) y los límites están en
[`bot/README.md`](bot/README.md).

Comandos: `/crear`, `/mercados`, `/posiciones`, `/ranking`, `/saldo`, `/ayuda`.
La tarjeta tiene botones SÍ/NO de 1, 5 y 10 qUSDC y se actualiza después de cada
trade con la probabilidad real del pm-AMM.

## Cómo correr el spike (devnet)

```bash
cd spike
npm install
export WALLET="$HOME/.config/quiniela/devnet-wallet.json"
npx tsc                          # compila el spike tipado
node dist/e2e-create.js          # crea qUSDC + mercado de 5 min y opera SÍ/NO
node dist/e2e-resolve.js         # espera el cierre, resuelve y cobra
node report.cjs                  # firmas, tiempos, fees y saldos
```

`quickstart.cjs` es el ejemplo oficial de pm-AMM. Se puede correr si el faucet de
mUSDC está disponible (`node quickstart.cjs`), pero el spike usa un mint qUSDC
propio para no depender del tope diario del faucet.

El detalle de lo verificado está en [`docs/pm-amm-spike.md`](docs/pm-amm-spike.md)
y la nota sobre tracción en devnet en
[`docs/bounty-devnet-traction.md`](docs/bounty-devnet-traction.md).

## Seguridad

- **Solo devnet.** El dinero de prueba (qUSDC) no tiene valor real.
- Las claves privadas viven fuera del repo (`~/.config/quiniela/`) o cifradas en la base de datos con `WALLET_MASTER_KEY`.
- `.env`, wallets y estado local están en `.gitignore`. Nunca se commitea una clave.
- La wallet custodial implica que el servidor puede firmar por los usuarios. En mainnet esto exigiría auditoría, cifrado KMS, límites y un plan de migración a autocustodia.

## Licencia

MIT.
