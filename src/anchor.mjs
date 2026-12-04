// Live anchor and verify helpers for Qstamp on Midnight.
// These drive the compiled contract in contract/managed/QStamp through
// midnight-js. deploy publishes the anchor contract, anchor records a Merkle
// root commitment on chain through the anchor circuit, and verify reads the
// public contract state back from the indexer and checks the stored root
// against the root recomputed from the content. Only the root is ever
// published, never the content.
//
// Each function takes a providers object assembled in src/providers.mjs and
// built with a funded wallet and a running proof server. scripts/run-preview.mjs
// wires those together and runs an end to end anchor and verify.
import { deployContract, submitCallTx } from '@midnight-ntwrk/midnight-js-contracts';
import { ContractState } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-runtime';
import { CompiledQStampContract, ledger } from '../contract/index.mjs';
import { commitmentRoot } from './commitment.mjs';

export const ANCHOR_CIRCUIT = 'anchor';
export const DOMAIN_TAG = 'QSTAMP/ANCHOR/V1';
export const PRIVATE_STATE_ID = 'qstampPrivateState';

// Reduce content digests to the 32 byte root the anchor circuit takes.
export const buildAnchorInput = (digests, { kind = 1, opts } = {}) => {
  const root = commitmentRoot(digests, opts);
  return { kind: BigInt(kind), size: BigInt(digests.length), root };
};

// Decode the public ledger state returned by queryContractState. midnight-js 5
// tags the state with the ledger era that wrote it; the anchor contract is
// deployed on ledger 9, so a ledger 9 decoder is used.
const ledgerState = (read) => {
  if (read == null) throw new Error('contract state not found at address');
  if (read.contractState.era !== 'v9') throw new Error('expected a ledger 9 contract state');
  return ledger(read.contractState.deserialize({ v9: ContractState }).data);
};

// Deploy the anchor contract and return the deployed handle and its address.
export const deploy = async (providers) => {
  const deployed = await deployContract(providers, {
    compiledContract: CompiledQStampContract,
    privateStateId: PRIVATE_STATE_ID,
    initialPrivateState: {},
  });
  return { deployed, address: deployed.deployTxData.public.contractAddress };
};

// Anchor a set of content digests at an already deployed contract. Computes the
// root and calls the anchor circuit, returning the transaction identity.
export const anchor = async (providers, contractAddress, digests, { kind = 1, opts } = {}) => {
  const { kind: k, size, root } = buildAnchorInput(digests, { kind, opts });
  // The circuit takes Bytes<32>, a 32 byte Uint8Array.
  const rootArg = Uint8Array.from(root);
  const result = await submitCallTx(providers, {
    compiledContract: CompiledQStampContract,
    contractAddress,
    privateStateId: PRIVATE_STATE_ID,
    circuitId: ANCHOR_CIRCUIT,
    args: [k, size, rootArg],
  });
  const pub = result.public ?? {};
  return { txHash: pub.txHash, txId: pub.txId, blockHeight: pub.blockHeight, root, kind: k, size };
};

// Read the anchor count from the public contract state.
export const anchorCount = async (providers, contractAddress) => {
  const read = await providers.publicDataProvider.queryContractState(contractAddress);
  return ledgerState(read).anchorCount;
};

// Verify an anchoring. Recomputes the root from the content and confirms a
// stored record carries that exact root.
export const verify = async (providers, contractAddress, digests, { opts } = {}) => {
  const root = Buffer.from(commitmentRoot(digests, opts));
  const read = await providers.publicDataProvider.queryContractState(contractAddress);
  if (read == null) return { found: false, root, reason: 'no contract state at address' };
  const state = ledgerState(read);
  for (const [commitment, record] of state.anchors) {
    if (Buffer.from(record.root).equals(root)) {
      return {
        found: true,
        commitment,
        root,
        record: { kind: record.kind, size: record.size, seq: record.seq },
        anchorCount: state.anchorCount,
      };
    }
  }
  return { found: false, root, anchorCount: state.anchorCount };
};
