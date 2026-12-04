// Compiled contract wrapper for midnight-js.
// Wraps the Compact output in contract/managed/QStamp as a CompiledContract that
// deployContract and submitCallTx take, and exposes the path to the compiled
// keys and zkir so the zk config provider can load them.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CompiledContract } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-js';

export { Contract, ledger } from './managed/QStamp/contract/index.js';
import { Contract } from './managed/QStamp/contract/index.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
export const zkConfigPath = path.resolve(currentDir, 'managed', 'QStamp');

// The anchor contract has no witnesses, so vacant witnesses are supplied.
export const CompiledQStampContract = CompiledContract.make('QStampContract', Contract).pipe(
  CompiledContract.withVacantWitnesses,
  CompiledContract.withCompiledFileAssets(zkConfigPath),
);
