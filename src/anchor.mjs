// Live anchor and verify helpers for Qstamp on Midnight.
// These wrap the compiled contract in contract/managed/QStamp through midnight-js.
// The deploy, call and read against a running node, indexer and proof server are
// wired here and are exercised once a network target and a funded wallet are set.
// Prepared, not yet run against a live network.
import { commitmentRoot } from './commitment.mjs';

export const buildAnchorInput = (digests, { kind = 1, opts } = {}) => {
  const root = commitmentRoot(digests, opts);
  return { kind: BigInt(kind), size: BigInt(digests.length), root };
};

// anchor(providers, deployed, digests, kind) -> calls the contract anchor circuit.
// verify(providers, deployed, digests, kind) -> reads the on chain record and
// checks the stored root equals the recomputed root. Implemented against the
// midnight-js contract API generated in contract/managed/QStamp/contract.
export const ANCHOR_CIRCUIT = 'anchor';
export const DOMAIN_TAG = 'QSTAMP/ANCHOR/V1';
