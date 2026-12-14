import { parsePattern } from './pattern.js';

const $ = id => document.getElementById(id);
const pattern = $('pattern');
const secret = $('passphrase');
const downloads = { privateKey: 'private', publicKey: 'public', revocationCertificate: 'revoke' };
const supported = !!(globalThis.crypto?.subtle && globalThis.Worker);
let worker, timer, started, lastBackend;

function displayFingerprint(value, suffix) {
  const panel = $('fingerprint');
  panel.replaceChildren();
  const boundary = 40 - suffix;
  for (let i = 0; i < 40; i += 4) {
    const group = document.createElement('span');
    const split = Math.min(i + 4, Math.max(i, boundary));
    group.textContent = value.slice(i, split);
    if (split < i + 4) {
      const mark = document.createElement('mark');
      mark.textContent = value.slice(split, i + 4);
      group.append(mark);
    }
    panel.append(group);
  }
}

function preview() {
  $('stats').hidden = true;
  $('status').textContent = '待开始';
  for (const button of $('examples').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.textContent === pattern.value.trim().toUpperCase()));
  }
  try {
    const rules = parsePattern(pattern.value);
    const rule = rules[0];
    displayFingerprint(rule.expanded.padStart(40, '·'), rule.length);
    const average = 16 ** rule.tests.length;
    $('hint').textContent = rules.length > 1 ? `${rules.length} 条规则，满足任一即可 · 预览第一条` :
      `${rule.length} 位 · 平均 ${average > 1e12 ? average.toExponential(2) : average.toLocaleString()} 次`;
    $('hint').classList.remove('text-red-700');
    $('start').disabled = !supported;
  } catch (error) {
    displayFingerprint('·'.repeat(40), 0);
    $('hint').textContent = error.message;
    $('hint').classList.add('text-red-700');
    $('start').disabled = true;
  }
}

function mode(state) {
  $('form').hidden = state === 'done';
  $('settingsGroup').disabled = state !== 'ready';
  if (state === 'running') $('stats').hidden = false;
  $('start').hidden = state !== 'ready';
  $('stop').hidden = state !== 'running';
  $('reset').hidden = $('result').hidden = state !== 'done';
  $('examples').hidden = state === 'done';
  for (const button of $('examples').querySelectorAll('button')) button.disabled = state !== 'ready';
  $('status').classList.toggle('text-highlight', state !== 'ready');
  $('caption').textContent = state === 'done' ? '主密钥指纹' : '指纹预览';
}

function updateTime() {
  const seconds = Math.floor((performance.now() - started) / 1000);
  $('time').textContent = [Math.floor(seconds / 60), seconds % 60].map(x => String(x).padStart(2, '0')).join(':');
}

function showStats({ backend, phase, count, elapsed }) {
  lastBackend = backend;
  $('status').textContent = backend ? `${backend} · ${phase}` : phase;
  const speed = count * 1000 / Math.max(1, elapsed);
  const unit = speed >= 1e9 ? 3 : speed >= 1e6 ? 2 : speed >= 1e3 ? 1 : 0;
  $('speed').textContent = speed ? `${(speed / 1000 ** unit).toFixed(2)} ${['','K','M','G'][unit]}H/s` : '— H/s';
  $('count').textContent = count < 1e9 ? count.toLocaleString() : count.toExponential(3);
}

function end(status, error = '') {
  worker?.terminate();
  worker = null;
  clearInterval(timer);
  updateTime();
  mode('ready');
  $('status').textContent = status;
  $('error').hidden = !error;
  $('error').textContent = error;
}

function success(result) {
  end(`${lastBackend} · 已命中`);
  mode('done');
  $('privateKey').textContent = result.encrypted ? '下载加密私钥' : '下载未加密私钥';
  displayFingerprint(result.fingerprint, result.suffix);
  $('created').textContent = `匹配 ${result.rule} · 主密钥创建于 ${new Date(result.timestamp * 1000).toLocaleString()}`;
  for (const [id, type] of Object.entries(downloads)) {
    $(id).href = URL.createObjectURL(new Blob([result[id]], { type: 'application/pgp-keys' }));
    $(id).download = `${result.fingerprint}-${type}.asc`;
  }
  $('privateKey').focus({ preventScroll: true });
  $('caption').scrollIntoView({ block: 'nearest' });
}

function togglePassword(show) {
  secret.type = show ? 'text' : 'password';
  $('reveal').setAttribute('aria-pressed', String(show));
  $('reveal').setAttribute('aria-label', show ? '隐藏口令' : '显示口令');
}

$('form').onsubmit = event => {
  event.preventDefault();
  if (worker || $('start').disabled || $('start').hidden) return;
  started = performance.now();
  $('error').hidden = true;
  mode('running');
  $('caption').scrollIntoView({ block: 'nearest' });
  showStats({ backend: '准备中', phase: '加载引擎', count: 0, elapsed: 0 });
  updateTime();
  timer = setInterval(updateTime, 500);
  try {
    const task = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker = task;
    task.onerror = () => {
      if (task === worker) end('启动失败', '无法加载计算模块，请检查部署文件和浏览器支持。');
    };
    task.onmessage = ({ data }) => {
      if (task !== worker) return;
      if (data.stats) showStats(data.stats);
      if (data.error) end('生成失败', data.error);
      if (data.result) success(data.result);
    };
    task.postMessage({ pattern: pattern.value, algorithm: $('algorithm').value, engine: $('engine').value,
      name: $('name').value, email: $('email').value, days: $('days').valueAsNumber, passphrase: secret.value });
    secret.value = '';
    togglePassword(false);
  } catch (error) {
    end('启动失败', error.message);
  }
};

$('stop').onclick = () => end('已停止');
$('reset').onclick = () => {
  for (const id of Object.keys(downloads)) {
    URL.revokeObjectURL($(id).href);
    $(id).removeAttribute('href');
    $(id).removeAttribute('download');
  }
  mode('ready');
  preview();
  showStats({ phase: '待开始', count: 0, elapsed: 0 });
  $('created').textContent = '';
  pattern.focus();
  $('time').textContent = '00:00';
};
$('help').onclick = () => $('guide').showModal();
$('reveal').onclick = () => togglePassword(secret.type === 'password');
for (const button of $('examples').querySelectorAll('button')) {
  button.onclick = () => {
    pattern.value = button.textContent;
    preview();
    pattern.focus();
  };
}
function summary() {
  $('summary').textContent = `${$('name').value.trim() ? '已设置' : 'NONAME'} · ${$('days').value} 天`;
}
$('advanced').oninput = summary;
$('advanced').addEventListener('invalid', () => { $('advanced').open = true; }, true);
pattern.oninput = preview;
summary();
preview();
if (!supported) {
  $('error').hidden = false;
  $('error').textContent = '请使用支持 Web Crypto 和 Worker 的现代浏览器，通过 HTTPS 或 localhost 打开。';
}
