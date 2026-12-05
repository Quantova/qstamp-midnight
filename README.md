# Qstamp for Midnight

This project extends the Midnight Network with additional developer tooling.

Qstamp anchors a post quantum timestamp of off chain content on the Midnight network. Content is reduced to a Merkle root with domain separated SHA3-256 leaves following RFC 9162, and a Compact contract records that root on chain as public state. Later anyone can recompute the root from the content and prove it existed at the anchoring block and is unchanged. Only the root is published, never the content.

## Contract

`contract/QStamp.compact` holds a public map from commitment to an anchor record of kind, size, root and sequence. The `anchor` circuit computes the commitment with the domain tag `QSTAMP/ANCHOR/V1`, rejects a repeat, stores the record and returns the commitment. It compiles with Compact compiler 0.36.1 and language version 0.28.

## SDK

`src/commitment.mjs` builds the Merkle root from content digests. `src/anchor.mjs` deploys the contract, anchors a root through the `anchor` circuit and verifies an anchoring by reading the public state back from the indexer and checking the stored root against the recomputed root. `src/providers.mjs` assembles the wallet and the midnight-js providers. `test/commitment.test.mjs` self tests the commitment core, and `test/anchor.sim.test.mjs` runs the anchor circuit in the compact runtime simulator and checks that it stores the recomputed root, rejects a repeat and verifies, with no network. Run both with `npm test`.

## Run the live anchor and verify

The run needs a local proof server and a funded wallet. The proof server builds the zero knowledge proof for each transaction and runs on the machine, so witness data never leaves it.

1. Start a proof server for the ledger 9 networks.

   ```
   docker run -d --name proof-server -p 127.0.0.1:6300:6300 midnightntwrk/proof-server:9.0.2
   ```

2. Install dependencies.

   ```
   npm install
   ```

3. Set a funded wallet seed and run against Preview. A Preview wallet holds test tokens from the Midnight faucet, which the run prints the address and the faucet page for if the wallet is empty.

   ```
   export MIDNIGHT_WALLET_SEED=<32 byte hex seed of a Preview wallet>
   npm run anchor:preview -- "any content to timestamp"
   ```

The script builds the wallet, syncs it, waits until it is funded, deploys the anchor contract, anchors the SHA3-256 digest of the content, then reads the public state back and confirms the stored root matches the recomputed root. It prints the contract address and the anchoring transaction hash. Set `MIDNIGHT_NETWORK=local` with a local node, indexer and proof server to run against a local devnet instead, or set `MIDNIGHT_CONTRACT_ADDRESS` to reuse an existing deployment.

## Status

The contract compiles, the commitment core and the anchor circuit pass offline self tests, and the live anchor and verify path has run end to end on the public Preview network. A sample run deployed the anchor contract at `1d9f0efb2f7648ae2fdc779b9864ebecec7183c2e780d3c8875d95241bcb5347`, anchored the Merkle root `4c1a0564e32e3edd3d75eea0b2cea71a3e63ddcc633a15ab50d0a093f0e864ff` in transaction `27df559720292c22181db6c8b9f2e4ca5ebd2adca94f629d4f7742a6ab4236f5` at block 402342, then read the public state back from the indexer and confirmed the stored root matches, with commitment `a3949f9f130498e822a21c295af9f34d8297340429d3a30d23024718d8be0ff1`. It ran with proof server 9.0.2 and the compiled keys in `contract/managed/QStamp/keys`.

Copyright 2026 Quantova Inc. Licensed under Apache-2.0.
