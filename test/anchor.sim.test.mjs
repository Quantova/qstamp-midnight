// Offline self test of the anchor circuit and the verify helper.
// Runs the compiled contract in the compact runtime simulator, with no network,
// proof server or wallet. It proves that the anchor circuit computes the
// commitment, stores a record whose root is the recomputed Merkle root, rejects
// a repeat, and that the verify helper reads the public state back and matches
// the recomputed root.
import { createHash } from 'node:crypto';
import {
  createConstructorContext,
  createCircuitContext,
  encodeCoinPublicKey,
  sampleContractAddress,
} from '@midnight-ntwrk/compact-runtime';
import { Contract, ledger } from '../contract/index.mjs';
import { commitmentRoot } from '../src/commitment.mjs';
import { verify } from '../src/anchor.mjs';

let pass = 0;
let fail = 0;
const check = (name, cond) => {
  if (cond) {
    pass += 1;
  } else {
    fail += 1;
    console.error(`  FAIL ${name}`);
  }
};

const coinPublicKey = encodeCoinPublicKey('0'.repeat(64));
const address = sampleContractAddress();
const contract = new Contract({});

// Deploy, in the simulator, to an initial empty state.
const ctor = await contract.initialState(createConstructorContext({}, coinPublicKey));

// Anchor one piece of content.
const content = 'hello qstamp';
const digest = createHash('sha3-256').update(content).digest();
const root = Uint8Array.from(commitmentRoot([digest]));

const callContext = createCircuitContext({
  circuitId: 'anchor',
  contractAddress: address,
  coinPublicKeyOrZswapState: coinPublicKey,
  contractState: ctor.currentContractState,
  privateState: ctor.currentPrivateState,
});
const result = await contract.impureCircuits.anchor(callContext, 1n, 1n, root);
const state = result.context.queryContexts[address].state;
const book = ledger(state);

check('anchor count is one', book.anchorCount === 1n);
check('one record stored', book.anchors.size() === 1n);

let storedRoot = null;
let storedKey = null;
let record = null;
for (const [key, value] of book.anchors) {
  storedKey = Buffer.from(key);
  storedRoot = Buffer.from(value.root);
  record = value;
}
check('circuit returned the commitment that keys the record', storedKey.equals(Buffer.from(result.result)));
check('stored root equals the recomputed root', storedRoot.equals(Buffer.from(root)));
check('commitment differs from the root', !Buffer.from(result.result).equals(Buffer.from(root)));
check('record kind is one', record.kind === 1n);
check('record size is one', record.size === 1n);
check('record sequence is zero', record.seq === 0n);

// Anchoring the same root again must be rejected by the circuit.
let rejected = false;
try {
  const repeatContext = createCircuitContext({
    circuitId: 'anchor',
    contractAddress: address,
    coinPublicKeyOrZswapState: coinPublicKey,
    contractState: state,
    privateState: result.context.queryContexts[address].privateState ?? ctor.currentPrivateState,
  });
  await contract.impureCircuits.anchor(repeatContext, 1n, 1n, root);
} catch {
  rejected = true;
}
check('a repeat anchor of the same root is rejected', rejected);

// The verify helper reads the public state back and matches the root. A fake
// public data provider returns the simulated state tagged as ledger 9.
const providers = {
  publicDataProvider: {
    queryContractState: async () => ({ contractState: { era: 'v9', deserialize: () => ({ data: state }) } }),
  },
};
const found = await verify(providers, address, [digest]);
check('verify finds the anchored root', found.found === true);
check('verify reports the record kind', found.found && found.record.kind === 1n);

const other = await verify(providers, address, [createHash('sha3-256').update('not anchored').digest()]);
check('verify does not match unrelated content', other.found === false);

console.log(`anchor simulation self-test: ${pass}/${pass + fail} passed`);
if (fail > 0) process.exit(1);
