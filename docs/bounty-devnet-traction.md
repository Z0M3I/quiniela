# Tracción en devnet para el bounty del pm-AMM

## Qué dice el brief, textualmente

> **Traction (biggest weight):** how many users did you actually bring? We judge
> real, on-chain results, not plans or projections: number of users, trades,
> volume, and fees generated on the pm-AMM. Show us the numbers.

El brief **no exige mainnet**. La hackathon principal acepta devnet y el kit del
pm-AMM está pensado para devnet (“Everything here targets Solana devnet: free test
money, nothing has real value”). Pero “real, on-chain results” y “users you
actually brought” sugieren que los jueces van a distinguir entre:

1. transacciones de nuestro propio wallet en devnet, y
2. usuarios reales de Telegram operando con wallets propias, aunque el dinero sea
   de prueba.

## Lo que sí podemos demostrar en devnet

- Firmas verificables en Solscan de cada mercado, swap, resolución y cobro.
- Wallets únicas por usuario de Telegram (no una sola wallet del bot).
- Número de trades, volumen y comisiones generadas por el programa.
- Mercados resueltos y pagos ejecutados de punta a punta.
- Fechas dentro de la ventana del hackathon (4–8 dic 2026).

## Lo que devnet no demuestra

- Que alguien arriesgue dinero real.
- Que el modelo de comisiones sea sostenible con usuarios reales.
- Que la resolución manual sea confiable con dinero real.

## Decisión

**Solo devnet para el MVP.** Razones:

1. El programa pm-AMM en mainnet es un proof of concept **sin auditoría externa**,
   con resolución centralizada y una sola clave de upgrade. No es responsable
   moverle dinero real en 4 días.
2. En Latinoamérica, un producto de apuestas con dinero real tiene riesgos
   regulatorios y legales por jurisdicción. Devnet evita ese problema para el
   hackathon.
3. Con 4 días y una persona, la prioridad es el demo end-to-end y la tracción de
   usuarios, no la infraestructura de mainnet.

## Cómo maximizaremos la métrica

- **Usuarios:** cada miembro del grupo tiene su propia wallet custodial; medimos
  wallets únicas que operaron, no solo la del creador.
- **Trades:** mínimo 3–5 trades por usuario en el demo, no un trade de humo.
- **Volumen:** apuestas de 1, 5 y 10 mUSDC; mostraremos volumen total y por mercado.
- **Comisiones:** 2% de la pata USDC; reportamos la mitad del creador y la mitad
  del DAO, calculadas desde los trades y verificadas contra el vault.
- **Evidencia:** tabla de firmas + links de Solscan en el README y en el video.

## Si el faucet de mUSDC sigue caído

Usaremos **qUSDC** (mint propio, 6 decimales). El programa pm-AMM acepta cualquier
SPL mint como colateral, así que la integración sigue siendo real. Se etiquetará
como “test dollars” en la UI y en el video. La alternativa sería no tener demo,
que es peor para el bounty.

## Qué dirá el envío

No vamos a inflar la tracción. Diremos:

- cuántos usuarios reales de Telegram operaron,
- cuántos trades y qué volumen on-chain,
- cuánto se generó en comisiones,
- que fue devnet por seguridad y plazo,
- y cuál es el camino a mainnet (auditoría, multisig, oráculo/ventana de disputa).
