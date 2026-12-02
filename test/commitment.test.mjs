import { leafHash, merkleRoot, commitmentRoot } from '../src/commitment.mjs';
import { createHash } from 'node:crypto';
import assert from 'node:assert';

const d = (s) => createHash('sha3-256').update(s).digest();
let pass = 0;

// 1. deterministic
const a = commitmentRoot([d('alpha'), d('beta'), d('gamma')]);
const b = commitmentRoot([d('alpha'), d('beta'), d('gamma')]);
assert.ok(a.equals(b) && a.length === 32, 'root deterministic 32 bytes'); pass++;

// 2. order sensitive
const c = commitmentRoot([d('beta'), d('alpha'), d('gamma')]);
assert.ok(!a.equals(c), 'root is order sensitive'); pass++;

// 3. content sensitive
const e = commitmentRoot([d('alpha'), d('beta'), d('gammaX')]);
assert.ok(!a.equals(e), 'root changes with content'); pass++;

// 4. odd leaf promotion vs even differ
const single = commitmentRoot([d('only')]);
assert.ok(single.equals(leafHash(d('only'))), 'single leaf root equals its leaf'); pass++;

// 5. empty
assert.ok(commitmentRoot([]).length === 32, 'empty root is 32 bytes'); pass++;

console.log(`commitment self-test: ${pass}/5 passed`);
console.log('sample root:', a.toString('hex'));
