# Spike pm-AMM en devnet — Día 1

**Estado: completado.** El 4 de diciembre de 2026 se ejecutó el ciclo completo
contra el programa real de pm-AMM en devnet: crear mercado, comprar SÍ, comprar
NO, vender SÍ, resolver y cobrar. Todas las transacciones están verificadas en
Solscan.

Objetivo: probar la integración antes de escribir el bot. No es un mock: es el
programa `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` en devnet.

---

## 1. Verificado ejecutando

### Mercado

| Campo | Valor |
|---|---|
| Market PDA | `7zAKnNs6sAwTqwFB27cenARjBxPsLLrLkxumDBSpQPgk` |
| Mint de colateral (qUSDC) | `8dr1yHbsYgNqdticFZPZpxAY44C5igD6gtAhG8eDCBCa` |
| Nombre | `Quiniela spike 2026-12-04T16:50` |
| Inicio / cierre | 16:50:14 UTC / 16:55:43 UTC |
| Resolución | `winningSide = 1` (YES) |
| Explorador | https://solscan.io/account/7zAKnNs6sAwTqwFB27cenARjBxPsLLrLkxumDBSpQPgk?cluster=devnet |

### Transacciones

| Paso | Block time (UTC) | Slot | CU | Fee | Resultado | Firma |
|---|---|---|---|---|---|---|
| Crear mercado + seed 50 qUSDC | 16:50:15 | 529449250 | 552.202 | 0.000005 SOL | ok | [`2vSL…Gnr`](https://solscan.io/tx/2vSLXmyUM3wS8cSh1KxbPpGXtTLLhooXgx3CaBeR9qYujmQaSh9Q8mgNzVU2UrqYjPj7NVmRsKLoqCedtL9BXGnr?cluster=devnet) |
| Comprar YES con 5 qUSDC | 16:50:20 | 529449274 | 482.118 | 0.000005 SOL | ok | [`2uNR…vqLp`](https://solscan.io/tx/2uNR7cEoTYthVHho85g8D845nDcRfhPx62QNb457G2ZAZPib7qkSVMzy1sJ5gX84Sv5J2Naa5fmtr6JnoNebvqLp?cluster=devnet) |
| Comprar NO con 2 qUSDC | 16:50:27 | 529449303 | 513.289 | 0.000005 SOL | ok | [`5jpC…9Hcv`](https://solscan.io/tx/5jpC6gLd8Dg77udQK3AjUP1FKbMemFsJkGVvHJxVkeDvoDKZdoZ3GhU8EqCZvpKnbmBnFbwMkG5nyi6XoLTf9Hcv?cluster=devnet) |
| Vender 1 YES | 16:50:34 | 529449329 | 407.889 | 0.000005 SOL | ok | [`28tZ…9eg`](https://solscan.io/tx/28tZie5VBVbwuf6td7xxaSRP4inu2YdVczNu61CnunsYHCMrHZmMHkF5wD52z1Fsnxri3SQWMejW5wTXgkAaw9eg?cluster=devnet) |
| Resolver YES | 16:55:48 | 529450642 | 9.077 | 0.000005 SOL | ok | [`2RC1…iyt`](https://solscan.io/tx/2RC1zuWMJu5Abj8Vn2vjPLUbGqGHGwrL47WyLiQYgpsNznWjigVSVWt5huKn1tSDniHqovAnsQL2prQE1hiv4iyt?cluster=devnet) |
| Cobrar winnings | 16:56:13 | 529450750 | 21.963 | 0.000005 SOL | ok | [`JSTp…vji`](https://solscan.io/tx/JSTp5QoBfVC1D1HeVHk5KFmgWUtMgtjqzwFp9rjyRzEiZ4ARs4rNToRBCoLAr9HjsZu2o7y8vDKe6t59v9pCvji?cluster=devnet) |
| Reclamar residual LP | 16:56:18 | 529450769 | 52.659 | 0.000005 SOL | ok | [`D87u…Qjj`](https://solscan.io/tx/D87u7iCnczSFV4ZFMHg5mQc7oYDw4THMFWoEmLPXNHbiCHWEKf3PCqimXoX4WDJkwLRcPHoQFgupHtNhJdQ7Qjj?cluster=devnet) |

### Tiempos reales

- Crear mercado → primer trade: **5 s**.
- Crear mercado → tercer trade: **19 s**.
- Cierre (`endTs`) → resolución: **5 s**.
- Resolución → cobro del ganador: **25 s**.
- Ciclo completo (crear → residual LP): **6 min 03 s**.
- Fee de red por transacción: **0.000005 SOL** (5.000 lamports).

### Números del spike

| Métrica | Valor |
|---|---|
| Trades | 3 |
| Volumen de compra (pata USDC) | 7.000000 qUSDC |
| Producido por la venta | 0.505231 qUSDC |
| Comisión total (2% pata USDC) | 0.150310 qUSDC |
| Mitad creador | 0.075155 qUSDC |
| Mitad DAO | 0.075155 qUSDC |

### Saldos finales

| Wallet | qUSDC | SOL |
|---|---|---|
| Creadora | 9.850,075155 | 9,946522 |
| Trader | 102,014850 | 0,019980 |

El trader empezó con 100 qUSDC, gastó 7, recibió 0,505231 por la venta y cobró
8,509619 por sus YES ganadores: 100 − 7 + 0,505231 + 8,509619 = 102,014850.
Los ATAs de YES/NO se cerraron al reclamar, como corresponde.

La creadora sembró 50 qUSDC de liquidez y envió 100 al trader; su saldo incluye
0,075155 de comisión de creador. El principal de LP sigue en la posición de LP
(no se retiró); `claimLpResiduals` se ejecutó sin error y no había surplus extra
que reclamar en este caso.

### Verificaciones de comportamiento

- El mercado arrancó en **50,00%** y terminó en **51,39%** después de tres trades.
- `quoteSwap` + `minOutput` funcionaron; no hubo `SlippageExceeded`.
- La compra de YES pagó 9,510883 YES por 5 qUSDC (precio medio ~0,526), consistente
  con la curva: a 50% un dólar compra ~2 YES, no 1.
- La compra de NO pagó 4,116526 NO por 2 qUSDC.
- La venta de 1 YES devolvió 0,505231 qUSDC.
- La resolución y el cobro se ejecutaron después del `endTs`.
- El ATA del DAO se creó sin tener su clave privada (es una dirección off-curve).

---

## 2. Leído en documentación y fuente (no ejecutado)

- **Curva:** `P = Φ((y−x)/L_eff)`; valor del pool `V(P) = L·φ(Φ⁻¹(P))`.
- **Liquidez dinámica:** `L_t = L₀·√(T−t)`. La liquidez se retira al acercarse el
  vencimiento para que la pérdida esperada del LP sea uniforme en el tiempo.
- **Comisión:** 2% sobre la pata USDC, 50% al DAO del protocolo y 50% al creador
  del mercado. `YES↔NO` no paga comisión.
- **Settlement:** 1 token ganador = 1 unidad de colateral; `YES + NO` se redime 1:1.
- **Resolución:** manual por la autoridad del mercado, después de `endTs`. No hay
  oráculo ni disputa. `winningSide`: 0 = sin resolver, 1 = YES, 2 = NO.
- **Duración mínima:** 300 s. La condición on-chain es `endTs > now + 300`.
- **Colateral:** el programa acepta **cualquier mint SPL**. Está escrito en el
  comentario de `initialize_market.rs`: “The collateral mint — ANY SPL mint. The
  YES/NO mints below are created with the SAME decimals, so ‘1 collateral unit =
  1 winning token’ holds”. Por eso el spike pudo usar qUSDC.
- **Fees del DAO:** el ATA del DAO (`PROTOCOL_DAO = 4qXycz…QEph`) para el mint de
  colateral debe existir; cualquiera puede crearlo. Sin él, el swap falla.
- **Unidades:** `createMarket` y `depositLiquidity` usan unidades humanas;
  `send.swap` y `send.redeemPair` usan micro-unidades raw de 6 decimales.
- **Quotes:** hay que usar `quoteSwap` + `minOutput` del helper oficial. Los
  reserves guardados son de `lastAccrualTs`; cotizar contra el `L_eff` de hoy
  sobreestima y el swap falla con `SlippageExceeded (6007)`.
- **Gotchas:** Node ESM puro falla con `BN`; el SDK se usa con `require`/CJS.
  `ix.swap` necesita los dos ATAs (YES y NO); `send.swap` los crea.

---

## 3. Errores encontrados y correcciones

1. **Faucet de pm-AMM en 429** (“daily cap”, `retry-after: 5415` s) y **RPC
   público en 410** (“faucet is closed”). La wallet quedó con 0 SOL.
   **Solución:** el usuario fondeó la wallet con 10 SOL de devnet.
2. **`TokenOwnerOffCurveError`** al crear el ATA del DAO. La dirección del DAO es
   off-curve, así que `getOrCreateAssociatedTokenAccount` necesita
   `allowOwnerOffCurve = true`. **Corregido** en `e2e-create.ts`.
3. **Crash al leer el saldo de YES después del claim.** `claimWinnings` cierra
   los ATAs de YES/NO; el script intentaba leerlos y fallaba. **Corregido**:
   ahora guarda el estado antes de formatear saldos y usa un helper tolerante a
   cuentas cerradas.
4. **Primer mint qUSDC huérfano.** El fallo del ATA del DAO ocurrió después de
   crear el mint `DJum…`, que quedó sin uso. El segundo intento creó el mint
   definitivo `8dr1…`. No afecta al producto; solo costó ~0,0015 SOL de rent.
5. **Aviso `bigint: Failed to load bindings`.** El SDK cae a JS puro; es un warning,
   no un error. Se puede eliminar con `npm rebuild bigint-buffer`, pero no bloquea.

---

## 4. Decisiones

### qUSDC en vez de mUSDC

El programa acepta cualquier SPL mint, así que el spike usó **qUSDC** (mint propio,
6 decimales) para no depender del faucet de mUSDC, que estaba topado. Es el mismo
programa pm-AMM, con las mismas curvas, fees y settlement.

Para el bot hay dos opciones:

- **qUSDC:** onboarding sin faucet, mint y fondeo controlados por nosotros. Ideal
  para devnet y para que los jueces prueben sin pedir tokens.
- **mUSDC:** alineado con la app de referencia y la documentación. Depende del
  faucet global (500 requests/día), que ya se agotó una vez.

**Recomendación:** construir el bot con `COLLATERAL_MINT` configurable y usar
qUSDC para el demo, etiquetado como “saldo de prueba”. Si el faucet de mUSDC
vuelve, crear un mercado de demostración con mUSDC y mostrar que el mismo código
funciona con ambos. La integración pm-AMM no cambia.

### Solo devnet

El programa en mainnet no está auditado, tiene resolución centralizada y una sola
clave de upgrade. Con 4 días y una persona, mainnet no es responsable. Ver
[`bounty-devnet-traction.md`](bounty-devnet-traction.md) para el análisis de cómo
cuenta la tracción de devnet en el bounty.

---

## 5. Reproducir

```bash
cd spike
npm install
export WALLET="$HOME/.config/quiniela/devnet-wallet.json"
npx tsc
node dist/e2e-create.js    # crea qUSDC + mercado + 3 trades
node dist/e2e-resolve.js   # espera, resuelve YES, cobra, reclama LP
node report.cjs            # tabla de firmas, tiempos, fees y saldos
```

El spike usa `~/.config/quiniela/devnet-wallet.json` y `trader-wallet.json`,
fuera del repo. `spike/.state.json` guarda el mercado y las firmas; está ignorado
por git.

## 6. Qué sigue

El spike ya no bloquea nada. El siguiente paso es el bot de Telegram:

- onboarding con wallet custodial por usuario,
- `/crear` guiado (pregunta, cierre, regla, fuente),
- tarjeta con probabilidad y botones SÍ/NO,
- compras con `quoteSwap` + `minOutput`,
- resolución por el admin del grupo,
- `/posiciones` y `/ranking`.

Antes de escribir el bot hay que decidir el modelo de gas: cada wallet de usuario
necesita ~0.01 SOL para fees y ATAs. Con 9,94 SOL en la creadora hay margen para
~500 wallets; el bot debe fondearlas y limitar el abuso.
