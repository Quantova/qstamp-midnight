// Provider assembly for running Qstamp against a Midnight network.
// buildProviders turns a wallet provider, the compiled key path and a network
// config into the midnight-js provider set that deployContract and submitCallTx
// take. The wallet provider serves as both the wallet provider and the midnight
// provider, so it balances, proves and submits transactions. The proof provider
// reaches a local proof server, which builds the zero knowledge proof on the
// machine so witness data never leaves it.
import { indexerPublicDataProvider } from '@midnight-ntwrk/midnight-js-indexer-public-data-provider';
import { httpClientProofProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { NodeZkConfigProvider } from '@midnight-ntwrk/midnight-js-node-zk-config-provider';
import { levelPrivateStateProvider } from '@midnight-ntwrk/midnight-js-level-private-state-provider';

// How long a built transaction stays valid, in seconds.
const TX_TTL_SECONDS = Number(process.env.MIDNIGHT_TX_TTL_SECONDS ?? 3600);

export const buildProviders = (wallet, zkConfigPath, config) => {
  const zkConfigProvider = new NodeZkConfigProvider(zkConfigPath);
  return {
    privateStateProvider: levelPrivateStateProvider({
      privateStateStoreName: `qstamp-${Date.now()}`,
      privateStoragePasswordProvider: () => 'qstamp-local-private-state',
      accountId: wallet.getCoinPublicKey(),
    }),
    publicDataProvider: indexerPublicDataProvider(config.indexer, config.indexerWS),
    zkConfigProvider,
    proofProvider: httpClientProofProvider(config.proofServer, zkConfigProvider),
    walletProvider: wallet,
    midnightProvider: wallet,
    config: { networkId: config.networkId, ttlSeconds: TX_TTL_SECONDS },
  };
};

// Network settings, Preview by default. Endpoints can be overridden from the
// environment. The proof server runs locally on port 6300.
export const getConfig = (env = process.env) => {
  const network = env.MIDNIGHT_NETWORK || 'preview';
  const presets = {
    preview: {
      networkId: 'preview',
      node: 'https://rpc.preview.midnight.network',
      nodeWS: 'wss://rpc.preview.midnight.network',
      indexer: 'https://indexer.preview.midnight.network/api/v4/graphql',
      indexerWS: 'wss://indexer.preview.midnight.network/api/v4/graphql/ws',
      faucet: 'https://midnight-tmnight-preview.nethermind.dev/',
    },
    local: {
      networkId: 'undeployed',
      node: 'http://127.0.0.1:9944',
      nodeWS: 'ws://127.0.0.1:9944',
      indexer: 'http://127.0.0.1:8088/api/v4/graphql',
      indexerWS: 'ws://127.0.0.1:8088/api/v4/graphql/ws',
      faucet: '',
    },
  };
  const base = presets[network] || presets.preview;
  return {
    network,
    networkId: env.MIDNIGHT_NETWORK_ID || base.networkId,
    node: env.MIDNIGHT_NODE || base.node,
    nodeWS: env.MIDNIGHT_NODE_WS || base.nodeWS,
    indexer: env.MIDNIGHT_INDEXER || base.indexer,
    indexerWS: env.MIDNIGHT_INDEXER_WS || base.indexerWS,
    proofServer: env.MIDNIGHT_PROOF_SERVER || 'http://127.0.0.1:6300',
    faucet: env.MIDNIGHT_FAUCET || base.faucet,
  };
};
