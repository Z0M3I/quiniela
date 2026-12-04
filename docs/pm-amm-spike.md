# Spike pm-AMM en devnet — Día 1

**Estado:** el harness está escrito y compila, pero **todavía no hay mercado on-chain**.
El faucet de pm-AMM está en su tope diario y el faucet del RPC público está cerrado.
La wallet creadora tiene 0 SOL. Ver “Bloqueo” abajo.

Objetivo del spike: probar el ciclo completo contra el programa real
(`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`) antes de escribir el bot:

1. crear un mint de colateral de prueba (qUSDC, 6 decimales),
2. crear un mercado binario con 50 qUSDC de liquidez,
3. comprar SÍ, comprar NO y vender SÍ desde una wallet distinta a la creadora,
4. esperar el cierre, resolver y cobrar.

---

## 1. Verificado ejecutando (no leído)

| Check | Comando / endpoint | Resultado |
|---|---|---|
| Dependencias instaladas | `npm install` en `spike/` | 81 paquetes, sin errores |
| TypeScript compila | `npx tsc` | exit 0, genera `dist/` |
| Wallet creadora | `node dist/e2e-create.js` | `bB59pEqLifxg4drMDHVf83A4Cy2FXrX8oeBZDRebod1` |
| Wallet trader | mismo script | `HyCA2dr1xWQ1c3LS3oZ87ZqeuzKZX5VKpD2m5ME7hheR` |
| Airdrop del RPC público | `connection.requestAirdrop(..., 1 SOL)` | **HTTP 410**: “The RPC faucet is closed on this cluster” |
| Faucet de pm-AMM | `POST https://pm-amm-devnet.vercel.app/api/faucet` | **HTTP 429**: “The faucet hit its daily cap”, `retry-after: 5415` s |
| Mint mUSDC oficial | `getParsedAccountInfo(3WQ8…MEWZ)` | decimals 6, supply 4.889.455, mint authority `EftrgEw3B744jSihxjrWcX7pW7Y6WTxBJw7RhrGbU2vi` |
| Saldo de la wallet | `getBalance(builder)` | 0 SOL |

Conclusión de esta sección: **la integración no se ejecutó todavía**. Lo único
verificado en runtime es el entorno, la generación de wallets y el bloqueo de fondos.

---

## 2. Leído en documentación y fuente (no ejecutado)

- **Curva:** `P = Φ((y−x)/L_eff)`; valor del pool `V(P) = L·φ(Φ⁻¹(P))`.
- **Liquidez dinámica:** `L_t = L₀·√(T−t)`. La liquidez se retira al acercarse el
  vencimiento para que la pérdida esperada del LP sea uniforme en el tiempo.
- **Comisión:** 2% sobre la pata USDC, 50% al DAO del protocolo y 50% al creador
  del mercado. `YES↔NO` no paga comisión. `send.swap` la maneja.
- **Settlement:** 1 token ganador = 1 unidad de colateral; `YES + NO` se redime 1:1.
- **Resolución:** manual por la autoridad del mercado, después de `endTs`. No hay
  oráculo ni disputa. `winningSide`: 0 = sin resolver, 1 = YES, 2 = NO.
- **Duración mínima:** 300 s. La condición on-chain es `endTs > now + 300`, así que
  el spike usa 330 s.
- **Colateral:** el programa acepta **cualquier mint SPL** de 6 decimales. Está
  escrito en el comentario de `initialize_market.rs`:
  “The collateral mint — ANY SPL mint. The YES/NO mints below are created with the
  SAME decimals, so ‘1 collateral unit = 1 winning token’ holds”.
- **Fees del DAO:** el ATA del DAO (`PROTOCOL_DAO = 4qXycz…QEph`) para el mint de
  colateral debe existir; cualquiera puede crearlo. Sin él, el swap falla.
- **Unidades:** `createMarket` y `depositLiquidity` usan unidades humanas;
  `send.swap` y `send.redeemPair` usan micro-unidades raw de 6 decimales.
- **Quotes:** hay que usar `quoteSwap` + `minOutput` del helper oficial. Los
  reserves guardados son de `lastAccrualTs`; cotizar contra el `L_eff` de hoy
  sobreestima y el swap falla con `SlippageExceeded (6007)`.
- **Gotchas:** Node ESM puro falla con `BN`; el SDK se usa con `require`/CJS.
  `ix.swap` necesita los dos ATAs (YES y NO); `send.swap` los crea.
- **Bounty:** ver [`bounty-devnet-traction.md`](bounty-devnet-traction.md).

---

## 3. Bloqueo y desbloqueo

**Dirección a fondear (devnet):**

```
bB59pEqLifxg4drMDHVf83A4Cy2FXrX8oeBZDRebod1
```

Se necesitan **0.1 SOL** para el spike (rent de mint + mercado + ATAs + fees).
Para la demo con 50 wallets de usuarios conviene **1 SOL** (0.01–0.02 SOL por wallet).

Opciones, en orden:

1. **faucet.solana.com** — 2 SOL cada 8 h, con login de GitHub. Es la vía más rápida.
2. **Phantom en devnet** — enviar 0.2–1 SOL a la dirección de arriba.
3. **Esperar al faucet de pm-AMM** — el `retry-after` era 5.415 s desde las
   16:36 UTC, o sea ~18:06 UTC. Además de SOL, ese faucet da 1.000 mUSDC y crea
   el ATA. Es la mejor opción si ya pasó la hora.

Una vez fondeada:

```bash
cd spike
node dist/e2e-create.js    # mercado + 3 trades, imprime firmas
node dist/e2e-resolve.js   # espera, resuelve YES, cobra y reclama residuals
```

El spike imprime un link de Solscan por cada firma y guarda el estado en
`spike/.state.json` (ignorado por git).

---

## 4. Decisión de colateral: qUSDC vs mUSDC

El programa acepta cualquier SPL mint, así que podemos crear **qUSDC** propio y
mintear fondos sin depender del faucet. Es una ventaja para devnet: el faucet de
pm-AMM tiene un tope global de 500 requests/día y ya se agotó.

Pero la documentación y la app de referencia usan **mUSDC**. Si usamos qUSDC:

- el mercado funciona igual contra el mismo programa pm-AMM;
- la app de referencia no mostrará el mercado (está cableada a mUSDC);
- los jueces no podrán fondear su propia wallet con mUSDC si el faucet sigue topado.

**Plan:** intentar mUSDC primero cuando el faucet resetee. Si vuelve a fallar,
usar qUSDC y decirlo explícitamente en el README y en el video: “test dollars de
Quiniela en devnet, mismo programa pm-AMM, sin valor real”. Para el bounty, la
tracción se mide por firmas on-chain, no por el nombre del token.

---

## 5. Qué falta para cerrar el spike

- [ ] Fondeer la wallet con SOL.
- [ ] Ejecutar `e2e-create.js` y guardar las firmas.
- [ ] Ejecutar `e2e-resolve.js` y guardar las firmas.
- [ ] Verificar en Solscan: mercado, 3 swaps, resolución, claim, LP residual.
- [ ] Medir tiempos reales (crear, swap, resolver, cobrar).
- [ ] Actualizar este documento con la sección “verificado ejecutando” completa.
