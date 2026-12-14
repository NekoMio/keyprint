// Generate only numeric comparisons from the validated constraints, never user text.
function predicate(rules) {
  const digit = i => `((h[${i >> 3}] >> ${28 - (i & 7) * 4}u) & 15u)`;
  return rules.map(({ tests }) => '(' + (tests.map(([i, value]) =>
    `${digit(i)} == ${value < 16 ? value + 'u' : digit(value - 16)}`
  ).join(' && ') || 'true') + ')').join(' || ');
}

// Constant indices let the shader compiler keep the rolling schedule in registers.
function round(i) {
  const w = n => `w[${(i - n) & 15}]`;
  const word = i < 16 ? `job.words[base + ${i}u]`
    : `rot(${w(3)} ^ ${w(8)} ^ ${w(14)} ^ ${w(16)}, 1u)`;
  const fk = ['(d ^ (b & (c ^ d))) + 0x5a827999u', '(b ^ c ^ d) + 0x6ed9eba1u',
    '((b & c) | (b & d) | (c & d)) + 0x8f1bbcdcu', '(b ^ c ^ d) + 0xca62c1d6u'][Math.floor(i / 20)];
  return `
    ${w(0)} = ${i === 1 ? `select(${word}, job.start - id.x, base == 0u)` : word};
    tmp = rot(a, 5u) + ${fk} + e + ${w(0)};
    e = d; d = c; c = rot(b, 30u); b = a; a = tmp;`;
}

function shader(rules) {
  return `
struct Job { start: u32, count: u32, size: u32, words: array<u32> }
@group(0) @binding(0) var<storage, read> job: Job;
@group(0) @binding(1) var<storage, read_write> result: atomic<u32>;
fn rot(x: u32, n: u32) -> u32 { return (x << n) | (x >> (32u - n)); }
@compute @workgroup_size(128)
fn search(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= job.count) { return; }
  var h = array<u32, 5>(0x67452301u, 0xefcdab89u, 0x98badcfeu, 0x10325476u, 0xc3d2e1f0u);
  for (var base = 0u; base < job.size; base += 16u) {
    var a = h[0]; var b = h[1]; var c = h[2]; var d = h[3]; var e = h[4];
    var w: array<u32, 16>;
    var tmp: u32;
    ${Array.from({length: 80}, (_, i) => round(i)).join('\n')}
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e;
  }
  if (${predicate(rules)}) { atomicMin(&result, id.x); }
}`;
}

export async function createGPU(rules, gpu = navigator.gpu) {
  const adapter = await gpu?.requestAdapter();
  if (!adapter) throw Error('没有可用的 WebGPU 设备');
  const device = await adapter.requestDevice();
  try {
    const module = device.createShaderModule({ code: shader(rules) });
    const pipeline = await device.createComputePipelineAsync({
      layout: 'auto', compute: { module, entryPoint: 'search' }
    });
    const { STORAGE, COPY_DST, COPY_SRC, MAP_READ } = GPUBufferUsage;
    const input = device.createBuffer({ size: 1024, usage: STORAGE | COPY_DST });
    const output = device.createBuffer({ size: 4, usage: STORAGE | COPY_DST | COPY_SRC });
    const readback = device.createBuffer({ size: 4, usage: COPY_DST | MAP_READ });
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [input, output].map((buffer, binding) => ({ binding, resource: { buffer } }))
    });
    return {
      close: () => device.destroy(),
      async search(packet, start, count) {
        device.pushErrorScope('validation');
        device.queue.writeBuffer(input, 0, new Uint32Array([start, count, packet.length]));
        device.queue.writeBuffer(input, 12, packet);
        device.queue.writeBuffer(output, 0, new Uint32Array([count]));
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, group);
        pass.dispatchWorkgroups(Math.ceil(count / 128));
        pass.end();
        encoder.copyBufferToBuffer(output, 0, readback, 0, 4);
        device.queue.submit([encoder.finish()]);
        const error = await device.popErrorScope();
        if (error) throw Error(error.message);
        await readback.mapAsync(GPUMapMode.READ);
        const offset = new Uint32Array(readback.getMappedRange())[0];
        readback.unmap();
        return offset === count ? -1 : offset;
      }
    };
  } catch (error) {
    device.destroy();
    throw error;
  }
}
