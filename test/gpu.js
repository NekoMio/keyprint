// Optional integration check with a local Dawn/WebGPU adapter.
import assert from 'node:assert/strict';
import { create, globals } from 'webgpu';
import { createGPU } from '../dist/gpu.js';
import { pad, cpuSearch } from '../dist/cpu.js';
import { parsePattern } from '../dist/pattern.js';
import { search } from '../dist/search.js';

Object.assign(globalThis, globals);
Object.defineProperty(navigator, 'gpu', { value: create([]), configurable: true });
const rules = parsePattern('AABB|(XY){3}|X{5}');
const device = await createGPU(rules);
try {
  for (const length of [54, 86, 272, 529]) {
    const packet = pad(new Uint8Array(length));
    const start = 200000;
    const expected = cpuSearch(packet, rules, start, 100000);
    assert.ok(expected > 0);
    assert.equal(await device.search(packet, start, expected), -1);
    assert.equal(await device.search(packet, start, expected + 1), expected);
    assert.equal(await device.search(packet, start, 100000), expected);
  }
} finally {
  device.close();
}
let backend;
const result = await search({ algorithm: 'ed25519', pattern: 'CAFE', passphrase: crypto.randomUUID(),
  days: 1, name: '', email: '', engine: 'auto' }, stats => { backend = stats.backend; });
assert.equal(backend, 'WebGPU');
assert.ok(result.fingerprint.endsWith('CAFE'));
delete navigator.gpu;
console.log('WebGPU/CPU parity and key export OK');
