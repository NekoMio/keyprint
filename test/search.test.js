import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { match, parsePattern } from '../dist/pattern.js';
import { pad, cpuSearch } from '../dist/cpu.js';
import { search } from '../dist/search.js';
import { readKey, readPrivateKey, decryptKey, revokeKey } from '../dist/openpgp.min.mjs';

function matches(hex, pattern) {
  const words = hex.padStart(40, '0').match(/.{8}/g).map(s => parseInt(s, 16));
  return !!match(words, parsePattern(pattern));
}

test('suffix, case, alternatives and repeated variables across word boundaries', () => {
  assert.ok(matches('1DeAdBeEf', 'abc|deadbeef'));
  assert.ok(!matches('deadbeef0', 'deadbeef'));
  assert.ok(matches('1111AAAA', 'xXxxa{4}'));
  assert.ok(!matches('1211AAAA', 'xxxxa{4}'));
  assert.ok(matches('abcabcabcabc', '(xyz){4}'));
  assert.ok(matches('aaaa', '(xy){2}'));
  assert.ok(!matches('abcabcabcabd', '(xyz){4}'));
  assert.ok(matches('cafecafe', '(ca){1}fe(cafe)'));
  assert.ok(matches('F'.repeat(40), 'x{40}'));
});

test('reject malformed and oversized patterns before expansion', () => {
  for (const s of ['', 'AA|', '|AA', '()','(x', 'x)', '((x))', '{1}', 'x{}', 'x{0}',
    'x{1}{2}', 'x{99999999999}', '(xy){21}', 'A B', 'x$','x|'.repeat(16)+'x']) {
    assert.throws(() => parsePattern(s));
  }
});

test('CPU agrees with independent SHA-1 for every nibble, block boundaries and final offset', () => {
  for (const length of [54, 55, 56, 64, 86, 119, 120, 272, 529]) {
    const packet = Buffer.alloc(length, 0xbb);
    packet.writeUInt32BE(1700000000 - 128, 4);
    const digest = createHash('sha1').update(packet).digest('hex');
    const rules = parsePattern(digest);
    assert.equal(cpuSearch(pad(packet), rules, 1700000000, 128), -1);
    assert.equal(cpuSearch(pad(packet), rules, 1700000000, 129), 128);
  }
});

test('blank passphrase exports an unlocked primary key and subkey', async () => {
  const options = { algorithm: 'ed25519', pattern: 'CA', days: 1, name: '', email: '', engine: 'cpu' };
  await assert.rejects(search({ ...options, passphrase: ' ' }, () => {}), /空白字符/);
  const result = await search({ ...options, passphrase: '' }, () => {});
  assert.equal(result.encrypted, false);
  const key = await readPrivateKey({ armoredKey: result.privateKey });
  assert.ok(key.getKeys().every(k => k.keyPacket.isDecrypted()));
  assert.equal(key.getFingerprint().toUpperCase(), result.fingerprint);
  await key.verifyPrimaryKey();
  await key.getEncryptionKey();
});

for (const algorithm of ['ed25519', 'nistP256', 'nistP384', 'nistP521', 'rsa2048', 'rsa3072', 'rsa4096']) {
  test(`${algorithm}: encrypted export, self-certification, encryption subkey and revocation`, async () => {
    const passphrase = algorithm === 'ed25519' ? 'a' : randomUUID();
    const result = await search({ algorithm, pattern: 'CA', days: 1, name: '测试', email: 'test@example.org',
      engine: 'cpu', passphrase }, () => {});
    assert.equal(result.encrypted, true);
    assert.match(result.fingerprint, /^[0-9A-F]{38}CA$/);
    const pub = await readKey({ armoredKey: result.publicKey });
    assert.equal(pub.getFingerprint().toUpperCase(), result.fingerprint);
    assert.equal(pub.getCreationTime().getTime(), result.timestamp * 1000);
    assert.deepEqual(pub.getUserIDs(), ['测试 <test@example.org>']);
    await pub.verifyPrimaryKey();
    await pub.getEncryptionKey();
    const priv = await readPrivateKey({ armoredKey: result.privateKey });
    assert.ok(priv.getKeys().every(key => !key.keyPacket.isDecrypted()));
    const unlocked = await decryptKey({ privateKey: priv, passphrase });
    assert.equal(unlocked.getFingerprint(), pub.getFingerprint());
    const revoked = await revokeKey({ key: pub, revocationCertificate: result.revocationCertificate, format: 'object' });
    assert.ok(await revoked.publicKey.isRevoked());
  });
}
