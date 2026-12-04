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
import { MidnightWalletProvider, syncWallet, waitForFunds } from '@midnight-ntwrk/testkit-js';
import { getConfig, buildProviders } from '../src/providers.mjs';
import { deploy, anchor, verify } from '../src/anchor.mjs';
import { zkConfigPath } from '../contract/index.mjs';

// midnight-js uses GraphQL subscriptions, which need a WebSocket global in Node.
globalThis.WebSocket = WebSocket;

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

  const syncTimeout = Number(process.env.MIDNIGHT_SYNC_TIMEOUT_MS ?? (isRemote ? 90 * 60_000 : 10 * 60_000));
  const wallet = await MidnightWalletProvider.build(logger, env, seed);
  try {
    await wallet.start(false);
    console.log(`wallet address ${wallet.unshieldedKeystore.getBech32Address()}`);
    console.log('\nsyncing wallet ...');
    await syncWallet(wallet.wallet, 0, syncTimeout);

    if (isRemote) {
      console.log(`\nwaiting for funds. If the wallet is empty, fund it with test tokens at ${cfg.faucet}`);
      await waitForFunds(wallet.wallet, env, true, wallet.unshieldedKeystore);
    }

    const providers = buildProviders(wallet, zkConfigPath, cfg);

    let address = process.env.MIDNIGHT_CONTRACT_ADDRESS || '';
    if (address) {
      console.log(`\nusing existing contract ${address}`);
    } else {
      console.log('\ndeploying anchor contract ...');
      const d = await deploy(providers);
      address = d.address;
      console.log(`contract address ${address}`);
    }

    console.log('\nanchoring root ...');
    const res = await anchor(providers, address, digests, { kind: 1 });
    console.log(`root        ${toHex(res.root)}`);
    console.log(`tx hash     ${res.txHash}`);
    console.log(`block       ${res.blockHeight}`);

    console.log('\nverifying from public state ...');
    const v = await verify(providers, address, digests);
    if (v.found) {
      console.log('VERIFIED  stored root matches recomputed root');
      console.log(`commitment ${toHex(v.commitment)}  kind ${v.record.kind}  size ${v.record.size}  seq ${v.record.seq}`);
      console.log(`anchor count ${v.anchorCount}`);
      console.log(`\ncontract address  ${address}`);
      console.log(`anchor tx hash    ${res.txHash}`);
    } else {
      console.log('NOT VERIFIED  no stored record carries the recomputed root');
      process.exitCode = 1;
    }
  } finally {
    await wallet.stop();
  }
};

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
