// Funding gate for a remote Midnight run, ported from the Midnight example
// suites. "Synced" is not "funded": a fresh wallet sits at chain tip with no
// coins. waitForFunding blocks until the wallet holds NIGHT (asking the
// operator to use the faucet), registers that NIGHT for DUST generation, and
// waits until spendable DUST has accrued, which is what pays transaction fees
// on ledger 9. Without this a deploy fails with "could not balance dust".
import { unshieldedToken } from '@midnight-ntwrk/midnight-js-protocol/v9';
import * as Rx from 'rxjs';

// How long to wait for a human to visit the faucet, and for DUST to accrue.
const FUND_TIMEOUT_MS = Number(process.env.MIDNIGHT_FUND_TIMEOUT_MS ?? 30 * 60_000);

const hasNight = (s) => Object.values(s.unshielded.balances).some((v) => v > 0n);

// The indexer's latest block time, or undefined while it can't be read.
const latestBlockTime = async (indexerHttpUrl, timeoutMs) => {
  try {
    const res = await fetch(indexerHttpUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: '{ block { timestamp } }' }),
      signal: AbortSignal.timeout(Math.max(1, timeoutMs)),
    });
    const body = await res.json();
    const ts = body?.data?.block?.timestamp;
    return typeof ts === 'number' ? new Date(ts) : undefined;
  } catch {
    return undefined;
  }
};

// 1 DUST is 10^15 Specks.
const SPECKS_PER_DUST = 10n ** 15n;
// The DUST a wallet must hold before it transacts, enough to pay for a deploy.
const MIN_DUST_SPECKS =
  BigInt(Math.round(Number(process.env.MIDNIGHT_MIN_DUST ?? '60') * 1e6)) * (SPECKS_PER_DUST / 10n ** 6n);

const formatDust = (specks) =>
  `${specks / SPECKS_PER_DUST}.${(specks % SPECKS_PER_DUST).toString().padStart(15, '0').slice(0, 6)}`;

// Wait until the wallet holds a spendable DUST coin worth enough to pay a fee.
// DUST accrues after registration, so a freshly registered wallet holds a coin
// worth almost nothing until a few blocks have passed.
const waitForDust = async (logger, wallet, minCoins, timeoutMs, indexerHttpUrl) => {
  const deadline = Date.now() + timeoutMs;
  logger.info(`Waiting for >=${minCoins} spendable DUST coin(s) (timeout ${timeoutMs}ms)...`);
  const state = await Rx.firstValueFrom(
    wallet.state().pipe(
      Rx.filter((s) => s.dust.availableCoins.length >= minCoins),
      Rx.take(1),
      Rx.timeout({
        each: timeoutMs,
        with: () => Rx.throwError(() => new Error(`No spendable DUST coin within ${timeoutMs}ms`)),
      }),
    ),
  );
  if (indexerHttpUrl) {
    logger.info(`Waiting for >=${formatDust(MIN_DUST_SPECKS)} DUST at the latest block...`);
    let latest = state;
    let lastLogged = 0;
    for (;;) {
      const blockTime = await latestBlockTime(indexerHttpUrl, Math.min(10_000, deadline - Date.now()));
      const balance = blockTime ? latest.dust.balance(blockTime) : 0n;
      if (balance >= MIN_DUST_SPECKS) break;
      if (Date.now() > deadline) {
        throw new Error(`DUST at ${formatDust(balance)}, below ${formatDust(MIN_DUST_SPECKS)}, after ${timeoutMs}ms`);
      }
      if (Date.now() - lastLogged >= 60_000) {
        logger.info(`  DUST ${formatDust(balance)} / ${formatDust(MIN_DUST_SPECKS)}`);
        lastLogged = Date.now();
      }
      await new Promise((r) => setTimeout(r, 5_000));
      latest = await Rx.firstValueFrom(wallet.state());
    }
  }
  logger.info('DUST ready.');
};

const DUST_REGISTRATION_RETRY_ATTEMPTS = 10;
const DUST_REGISTRATION_RETRY_DELAY_MS = 2_000;
const PROTOCOL_VERSION_MISMATCH_TAG =
  '@midnightntwrk/wallet-sdk-abstractions/WalletTransaction/ProtocolVersionMismatchError';

const isProtocolVersionMismatchError = (err) =>
  err != null && typeof err === 'object' && err._tag === PROTOCOL_VERSION_MISMATCH_TAG;

// Registration can hit ProtocolVersionMismatchError if it lands while the
// wallet is still crossing a protocol boundary, so retry over a few blocks.
const registerRetrying = async (logger, label, register) => {
  let lastError;
  for (let attempt = 1; attempt <= DUST_REGISTRATION_RETRY_ATTEMPTS; attempt += 1) {
    try {
      return await register();
    } catch (err) {
      lastError = err;
      if (!isProtocolVersionMismatchError(err) || attempt === DUST_REGISTRATION_RETRY_ATTEMPTS) throw err;
      logger.warn(
        `${label}: DUST registration hit a protocol version mismatch (attempt ${attempt}/${DUST_REGISTRATION_RETRY_ATTEMPTS}); retrying in ${DUST_REGISTRATION_RETRY_DELAY_MS}ms`,
      );
      await new Promise((r) => setTimeout(r, DUST_REGISTRATION_RETRY_DELAY_MS));
    }
  }
  throw lastError;
};

// Hold until the wallet can pay for transactions. Returns at once when it
// already can, so only a new wallet sees the faucet prompt.
export const waitForFunding = async (logger, wallet, keystore, env, { label = 'wallet' } = {}) => {
  const address = String(keystore.getBech32Address());
  const current = await Rx.firstValueFrom(
    wallet.state().pipe(
      Rx.timeout({ each: 30_000, with: () => Rx.of(null) }),
      Rx.catchError(() => Rx.of(null)),
    ),
  );
  if (current === null || !hasNight(current)) {
    logger.info(`Fund ${label} with test NIGHT at ${env.faucet}; the run continues once it arrives.`);
    logger.info(`  address: ${address}`);
    await Rx.firstValueFrom(
      wallet.state().pipe(
        Rx.filter(hasNight),
        Rx.take(1),
        Rx.timeout({
          each: FUND_TIMEOUT_MS,
          with: () => Rx.throwError(() => new Error(`No NIGHT at ${address} within ${FUND_TIMEOUT_MS}ms`)),
        }),
      ),
    );
  }

  // Registration needs the wallet settled on one side of a protocol boundary.
  let lastProtocol;
  const state = await Rx.firstValueFrom(
    wallet.state().pipe(
      Rx.tap((s) => {
        lastProtocol = s.protocol;
      }),
      Rx.filter((s) => s.protocol._tag === 'Settled'),
      Rx.timeout({
        first: FUND_TIMEOUT_MS,
        with: () =>
          Rx.throwError(() => {
            const p = lastProtocol;
            const behind = p?._tag === 'Crossing' ? ` (${p.behind.join(', ')} behind)` : '';
            return new Error(`${label}: wallet still crossing a protocol boundary after ${FUND_TIMEOUT_MS}ms${behind}`);
          }),
      }),
    ),
  );

  const night = unshieldedToken().raw;
  const unregistered = state.unshielded.availableCoins.filter(
    (coin) => coin.utxo.type === night && !coin.meta.registeredForDustGeneration,
  );
  if (state.dust.balance(new Date()) === 0n && unregistered.length > 0) {
    logger.info(`${label}: registering ${unregistered.length} NIGHT UTXO(s) for DUST generation...`);
    const recipe = await registerRetrying(logger, label, () =>
      wallet.registerNightUtxosForDustGeneration(unregistered, keystore.getPublicKey(), async (payload) =>
        keystore.signData(payload),
      ),
    );
    const txId = await wallet.submitTransaction(await wallet.finalizeRecipe(recipe));
    logger.info(`${label}: DUST registration submitted (${txId}).`);
  }
  await waitForDust(logger, wallet, 1, FUND_TIMEOUT_MS, env.indexer);
  logger.info(`${label}: funded and ready.`);
};
