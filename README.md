# Quiniela

Mercados de predicción binarios dentro de grupos de Telegram, en español, sobre Solana.

> **Estado:** Día 1 completado — el ciclo pm-AMM se ejecutó en devnet con un mercado
> real, 3 trades, resolución y cobro. El bot todavía no existe. Todo lo de este repo
> se construyó durante el hackathon *Perps and Prediction Markets* de Solana Foundation
> (diciembre 2026).

## Resultado del Día 1 (devnet)

- Mercado: [`7zAKnNs6…QPgk`](https://solscan.io/account/7zAKnNs6sAwTqwFB27cenARjBxPsLLrLkxumDBSpQPgk?cluster=devnet)
- 3 trades reales contra el pm-AMM: comprar SÍ, comprar NO y vender SÍ.
- Resuelto YES; el trader cobró 8,509619 qUSDC por sus tokens ganadores.
- 7 transacciones, todas `ok`, con un costo de red de 0,000005 SOL cada una.
- Comisión generada: 0,150310 qUSDC; 50% creador / 50% DAO.
- Detalle, firmas y tiempos: [`docs/pm-amm-spike.md`](docs/pm-amm-spike.md).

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
- SQLite para usuarios, mercados, trades y posiciones.
- `@pm-amm/sdk` + `@solana/web3.js` para toda la parte on-chain.
- Sin Rust, sin programa propio, sin web app en el MVP.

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

- **Solo devnet.** El dinero de prueba (mUSDC) no tiene valor real.
- Las claves privadas viven fuera del repo (`~/.config/quiniela/`) o cifradas en la base de datos con `WALLET_MASTER_KEY`.
- `.env`, wallets y estado local están en `.gitignore`. Nunca se commitea una clave.
- La wallet custodial implica que el servidor puede firmar por los usuarios. En mainnet esto exigiría auditoría, cifrado KMS, límites y un plan de migración a autocustodia.

## Licencia

MIT.
