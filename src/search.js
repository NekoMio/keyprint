import { generateKey, reformatKey, readPrivateKey } from './openpgp.min.mjs';
import { parsePattern, match } from './pattern.js';
import { pad, cpuSearch } from './cpu.js';
import { createGPU } from './gpu.js';

const algorithms = {
  ed25519: { type: 'ecc', curve: 'curve25519Legacy' },
  nistP256: { type: 'ecc', curve: 'nistP256' },
  nistP384: { type: 'ecc', curve: 'nistP384' },
  nistP521: { type: 'ecc', curve: 'nistP521' },
  rsa2048: { type: 'rsa', rsaBits: 2048 },
  rsa3072: { type: 'rsa', rsaBits: 3072 },
  rsa4096: { type: 'rsa', rsaBits: 4096 }
};

async function finish(key, timestamp, rules, userIDs, passphrase) {
  // Changing the creation date invalidates the old UID signature, key ID and
  // subkey binding. Reissue all of them, then check the serialized result.
  const packet = key.keyPacket;
  packet.created = new Date(timestamp * 1000);
  await packet.computeFingerprintAndKeyID();
  const digest = new DataView(await crypto.subtle.digest('SHA-1', packet.writeForHash(4)));
  const words = Uint32Array.from({ length: 5 }, (_, i) => digest.getUint32(i * 4));
  const rule = match(words, rules);
  if (!rule) throw Error('指纹复核失败，请切换到 CPU 重试');
  const fingerprint = Array.from(words, word => word.toString(16).padStart(8, '0')).join('');
  const encrypted = Boolean(passphrase);
  const result = await reformatKey({ privateKey: key, userIDs, passphrase: passphrase || undefined });
  const saved = await readPrivateKey({ armoredKey: result.privateKey });
  if (saved.getFingerprint() !== fingerprint || saved.getKeys().some(k => k.keyPacket.isDecrypted() !== !encrypted)) {
    throw Error('私钥导出校验失败');
  }
  await saved.verifyPrimaryKey();
  await saved.getEncryptionKey();
  return { ...result, encrypted, fingerprint: fingerprint.toUpperCase(), timestamp, suffix: rule.length, rule: rule.text };
}

export async function search({ pattern, algorithm, name, email, passphrase, days, engine }, report) {
  const rules = parsePattern(pattern);
  if (!Object.hasOwn(algorithms, algorithm) || !Number.isInteger(days) || days < 1 || days > 365) {
    throw Error('算法或时间范围无效');
  }
  if (passphrase && !passphrase.trim()) throw Error('私钥口令不能只包含空白字符');
  const userIDs = [{ name: name.trim() || 'NONAME', email: email.trim() || undefined }];
  const started = performance.now();
  let last = -Infinity, count = 0, keys = 0, gpu;
  let backend = engine === 'cpu' ? 'CPU' : '检测中';
  function progress(phase) {
    const elapsed = performance.now() - started;
    if (!phase && elapsed - last < 150) return;
    last = elapsed;
    report({ phase: phase || '搜索中', backend, count, keys, elapsed });
  }
  try {
    if (engine !== 'cpu') {
      progress('初始化 WebGPU');
      try {
        gpu = await createGPU(rules);
        backend = 'WebGPU';
      } catch {
        backend = 'CPU · 回退';
      }
    }
    for (;;) {
      keys++;
      progress('生成密钥对');
      const { privateKey } = await generateKey({ ...algorithms[algorithm], userIDs, format: 'object' });
      const primary = privateKey.keyPacket;
      if (primary.version !== 4) throw Error('仅支持 OpenPGP v4');
      const start = primary.created.getTime() / 1000;
      const packet = pad(primary.writeForHash(4));
      const windowSize = days * 86400;
      for (let i = 0; i < windowSize;) {
        const size = Math.min(windowSize - i, gpu ? 262144 : 8192);
        let offset;
        if (gpu) {
          try {
            offset = await gpu.search(packet, start - i, size);
          } catch {
            gpu.close();
            gpu = null;
            backend = 'CPU · 回退';
            continue; // Retry the same range without counting the failed dispatch.
          }
        } else {
          offset = cpuSearch(packet, rules, start - i, size);
        }
        count += gpu || offset === -1 ? size : offset + 1;
        if (offset !== -1) {
          progress(passphrase ? '复核并加密' : '复核并导出');
          return await finish(privateKey, start - i - offset, rules, userIDs, passphrase);
        }
        i += size;
        progress();
      }
    }
  } finally {
    gpu?.close();
  }
}
