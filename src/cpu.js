import { match } from './pattern.js';

// OpenPGP v4 fingerprints use SHA-1 over the public packet, not the UID or secret.
export function pad(packet) {
  const bytes = new Uint8Array(Math.ceil((packet.length + 9) / 64) * 64);
  bytes.set(packet);
  bytes[packet.length] = 0x80;
  const view = new DataView(bytes.buffer);
  view.setUint32(bytes.length - 4, packet.length * 8);
  return Uint32Array.from({ length: bytes.length / 4 }, (_, i) => view.getUint32(i * 4));
}

const initial = new Uint32Array([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0]);
const rotate = (x, n) => (x << n) | (x >>> (32 - n));

// Reuse scratch storage across timestamps. Word 1 is the creation time.
export function cpuSearch(packet, rules, start, count) {
  const w = new Uint32Array(80);
  const h = new Uint32Array(5);
  for (let offset = 0; offset < count; offset++) {
    h.set(initial);
    for (let base = 0; base < packet.length; base += 16) {
      for (let i = 0; i < 16; i++) w[i] = packet[base + i];
      if (!base) w[1] = start - offset;
      let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4];
      for (let i = 0; i < 80; i++) {
        if (i >= 16) w[i] = rotate(w[i-3] ^ w[i-8] ^ w[i-14] ^ w[i-16], 1);
        let fk;
        if (i < 20) fk = (d ^ (b & (c ^ d))) + 0x5a827999;
        else if (i < 40) fk = (b ^ c ^ d) + 0x6ed9eba1;
        else if (i < 60) fk = ((b & c) | (b & d) | (c & d)) + 0x8f1bbcdc;
        else fk = (b ^ c ^ d) + 0xca62c1d6;
        const next = (rotate(a, 5) + fk + e + w[i]) >>> 0;
        e = d; d = c; c = rotate(b, 30); b = a; a = next;
      }
      h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e;
    }
    if (match(h, rules)) return offset;
  }
  return -1;
}
