// End to end anchor and verify against a Midnight network.
// Builds a wallet from MIDNIGHT_WALLET_SEED, syncs it, waits until it is funded
// on a remote network, deploys the anchor contract (or reattaches to
// MIDNIGHT_CONTRACT_ADDRESS), anchors the SHA3-256 digest of a piece of
// content, then reads the public state back and verifies the stored root.
// Defaults target the Preview network and a local proof server on port 6300.
//
// Required environment:
//   MIDNIGHT_WALLET_SEED        32 byte hex seed of a funded wallet
// Optional:
//   MIDNIGHT_NETWORK            preview (default) or local
//   MIDNIGHT_CONTRACT_ADDRESS   reuse an existing deployment instead of deploying
//   MIDNIGHT_PROOF_SERVER       proof server url (default http://127.0.0.1:6300)
//   MIDNIGHT_NODE, MIDNIGHT_INDEXER, MIDNIGHT_INDEXER_WS, MIDNIGHT_NODE_WS
//
// Prepare a proof server first:
//   docker run -d --name proof-server -p 127.0.0.1:6300:6300 midnightntwrk/proof-server:9.0.2
//
// Run:
//   MIDNIGHT_WALLET_SEED=<hex> npm run anchor:preview -- "any content to timestamp"
import { createHash } from 'node:crypto';
import { WebSocket } from 'ws';
import pino from 'pino';
import { MidnightWalletProvider, syncWallet, logger as testkitLogger } from '@midnight-ntwrk/testkit-js';
import { getConfig, buildProviders } from '../src/providers.mjs';
import { deploy, anchor, verify } from '../src/anchor.mjs';
import { zkConfigPath } from '../contract/index.mjs';
import { waitForFunding } from './wallet.mjs';

// midnight-js uses GraphQL subscriptions, which need a WebSocket global in Node.
globalThis.WebSocket = WebSocket;

process.on('unhandledRejection', (reason) => {
  console.error('UNHANDLED REJECTION:', reason);
  process.exit(1);
});
process.on('uncaughtException', (err) => {
  console.error('UNCAUGHT EXCEPTION:', err);
  process.exit(1);
});

const toHex = (u8) => Buffer.from(u8).toString('hex');

const main = async () => {
  const logger = pino({ level: process.env.LOG_LEVEL || 'info', transport: { target: 'pino-pretty' } });
  const cfg = getConfig();
  const isRemote = cfg.network !== 'local';
  const seed = process.env.MIDNIGHT_WALLET_SEED;
  if (!seed && isRemote) {
    console.error('Set MIDNIGHT_WALLET_SEED to a funded Preview wallet seed (32 byte hex).');
    process.exit(2);
  }

  const content = process.argv[2] || `Qstamp sample content ${new Date().toISOString()}`;
  const digest = createHash('sha3-256').update(content).digest();
  const digests = [digest];

  const env = {
    walletNetworkId: cfg.networkId,
    networkId: cfg.networkId,
    indexer: cfg.indexer,
    indexerWS: cfg.indexerWS,
    node: cfg.node,
    nodeWS: cfg.nodeWS,
    faucet: cfg.faucet,
    proofServer: cfg.proofServer,
  };

  console.log(`network        ${cfg.network} (${cfg.networkId})`);
  console.log(`node           ${cfg.node}`);
  console.log(`indexer        ${cfg.indexer}`);
  console.log(`proof server   ${cfg.proofServer}`);
  console.log(`content        ${JSON.stringify(content)}`);
  console.log(`content digest ${toHex(digest)}`);

  // Keep the testkit and wallet sync chatter (and its seed log line) quiet.
  try { testkitLogger.level = 'warn'; } catch (e) {}

  const syncTimeout = Number(process.env.MIDNIGHT_SYNC_TIMEOUT_MS ?? (isRemote ? 90 * 60_000 : 10 * 60_000));
  // A bare script has no test runner holding the event loop open, and the
  // wallet's own handles can drain between sync and funding, which exits the
  // process silently. This ref'd timer keeps the loop alive until finally.
  const keepAlive = setInterval(() => {}, 1 << 30);
  const wallet = await MidnightWalletProvider.build(logger, env, seed);
  try {
    await wallet.start(false);
    const walletAddress = String(wallet.unshieldedKeystore.getBech32Address());
    console.log(`\nwallet address ${walletAddress}`);

    if (isRemote) {
      console.log(`\n>>> FUND THIS WALLET with test NIGHT, then the run continues automatically`);
      console.log(`>>> address ${walletAddress}`);
      console.log(`>>> faucet  ${cfg.faucet}\n`);
      // waitForFunding drives its own sync: it waits for NIGHT to arrive,
      // registers it for DUST, and waits for spendable DUST.
      await waitForFunding(logger, wallet.wallet, wallet.unshieldedKeystore, env, { label: 'qstamp wallet' });
    } else {
      console.log('syncing wallet ...');
      await syncWallet(wallet.wallet, 2_000, syncTimeout);
    }

    const providers = buildProviders(wallet, zkConfigPath, cfg);

    const since = (t) => `${((Date.now() - t) / 1000).toFixed(1)}s`;
    let deployMs = 0;
    let address = process.env.MIDNIGHT_CONTRACT_ADDRESS || '';
    if (address) {
      console.log(`\nusing existing contract ${address}`);
    } else {
      console.log('\ndeploying anchor contract ...');
      const t0 = Date.now();
      const d = await deploy(providers);
      deployMs = Date.now() - t0;
      address = d.address;
      console.log(`contract address ${address}   (deploy ${since(t0)})`);
    }

    console.log('\nanchoring root ...');
    const t1 = Date.now();
    const res = await anchor(providers, address, digests, { kind: 1 });
    const anchorMs = Date.now() - t1;
    const txHash = res.txHash ?? res.txId;
    console.log(`root        ${toHex(res.root)}`);
    console.log(`tx hash     ${txHash}`);
    console.log(`block       ${res.blockHeight}   (anchor ${since(t1)})`);

    console.log('\nverifying from public state ...');
    const t2 = Date.now();
    const v = await verify(providers, address, digests);
    const verifyMs = Date.now() - t2;
    if (v.found) {
      console.log('VERIFIED  stored root matches recomputed root');
      console.log(`commitment ${toHex(v.commitment)}  kind ${v.record.kind}  size ${v.record.size}  seq ${v.record.seq}`);
      console.log(`anchor count ${v.anchorCount}`);
      console.log(`\n--- proof summary ---`);
      console.log(`network        ${cfg.network} (${cfg.networkId})`);
      console.log(`contract       ${address}`);
      console.log(`anchor tx      ${txHash}`);
      console.log(`block          ${res.blockHeight}`);
      console.log(`content digest ${toHex(digest)}`);
      console.log(`merkle root    ${toHex(res.root)}`);
      console.log(`commitment     ${toHex(v.commitment)}`);
      console.log(`timings        deploy ${(deployMs / 1000).toFixed(1)}s | anchor ${(anchorMs / 1000).toFixed(1)}s | verify ${(verifyMs / 1000).toFixed(2)}s`);
    } else {
      console.log('NOT VERIFIED  no stored record carries the recomputed root');
      process.exitCode = 1;
    }
  } finally {
    clearInterval(keepAlive);
    await wallet.stop();
  }
};

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
