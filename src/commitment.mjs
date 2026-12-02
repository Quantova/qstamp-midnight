// Qstamp commitment construction for Midnight.
// Content is hashed into RFC 9162 style Merkle leaves with domain separation,
// folded into a root, and that root is what the Compact anchor records on chain.
// SHA3-256 throughout, matching the Qstamp leaf and root domain tags.
import { createHash } from 'node:crypto';

const LEAF_TAG = Buffer.from('QSTAMP/LEAF/V1');
const NODE_TAG = Buffer.from('QSTAMP/NODE/V1');

const sha3 = (...parts) => {
  const h = createHash('sha3-256');
  for (const p of parts) h.update(p);
  return h.digest();
};

// leaf = SHA3(0x00 || LEAF_TAG || alg || digest || salt)
export const leafHash = (digest, { alg = 0x01, salt = Buffer.alloc(32) } = {}) =>
  sha3(Buffer.from([0x00]), LEAF_TAG, Buffer.from([alg]), digest, salt);

// internal node = SHA3(0x01 || NODE_TAG || left || right)
const nodeHash = (left, right) =>
  sha3(Buffer.from([0x01]), NODE_TAG, left, right);

// RFC 9162 Merkle root over an ordered list of leaf hashes (odd nodes promote).
export const merkleRoot = (leaves) => {
  if (leaves.length === 0) return sha3(Buffer.from([0x00]), LEAF_TAG);
  let level = leaves.slice();
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      next.push(i + 1 < level.length ? nodeHash(level[i], level[i + 1]) : level[i]);
    }
    level = next;
  }
  return level[0];
};

// Build the 32 byte root the anchor circuit takes, from content digests.
export const commitmentRoot = (digests, opts) =>
  merkleRoot(digests.map((d) => leafHash(d, opts)));
