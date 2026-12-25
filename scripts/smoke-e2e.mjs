#!/usr/bin/env node
/**
 * GrassSky 端到端冒烟（M5）：pnpm test:e2e
 * 流程：起 vite 开发服务器(5199) → 起无头 Chromium(9334，全新用户目录) → CDP 加载页面 →
 *       首启引导出现并可选档开始 → 场景运行无异常 → Esc 设置页可开/关 → F3 面板出现 → 截图存档到 docs/acceptance/screens。
 * 环境变量：E2E_PORT(5199) E2E_WAIT_MS(14000) E2E_CHROME(可指定浏览器路径) E2E_HEADFUL=1(有头模式) E2E_SOFTWARE=0(关闭 Linux 软件渲染参数)
 * 退出码：0 全部通过；1 断言失败；2 环境/启动失败。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCREENS = path.join(ROOT, 'docs', 'acceptance', 'screens');
const PORT = Number(process.env.E2E_PORT || 5199);
const DEBUG_PORT = Number(process.env.E2E_DEBUG_PORT || 9334);
const WAIT_MS = Number(process.env.E2E_WAIT_MS || 14000);
const HEADFUL = process.env.E2E_HEADFUL === '1';
const BASE_URL = `http://127.0.0.1:${PORT}/?backend=webgl2&autodegrade=0`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('[e2e]', ...a);

function findChrome() {
  const env = process.env.E2E_CHROME;
  if (env && fs.existsSync(env)) return env;
  const names =
    process.platform === 'win32'
      ? ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe']
      : process.platform === 'darwin'
        ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium']
        : ['/usr/local/bin/chromium', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'];
  for (const c of names) if (fs.existsSync(c)) return c;
  for (const n of ['chromium', 'chromium-browser', 'google-chrome', 'chrome']) {
    const r = spawnSyncWhich(n);
    if (r) return r;
  }
  return null;
}
function spawnSyncWhich(bin) {
  try {
    const dirs = (process.env.PATH || '').split(path.delimiter);
    const exts = process.platform === 'win32' ? ['.exe', '.cmd', ''] : [''];
    for (const d of dirs) for (const e of exts) if (d && fs.existsSync(path.join(d, bin + e))) return path.join(d, bin + e);
  } catch {}
  return null;
}

async function waitFor(url, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return r;
    } catch {}
    await sleep(300);
  }
  throw new Error(`等待 ${label} 超时：${url}`);
}

async function main() {
  fs.mkdirSync(SCREENS, { recursive: true });
  const chromePath = findChrome();
  if (!chromePath) throw new Error('未找到 Chrome/Chromium，可用 E2E_CHROME 指定路径');

  const isWin = process.platform === 'win32';
  const env = { ...process.env, CI: '1' };
  const viteLog = path.join(os.tmpdir(), `grasssky-e2e-vite-${process.pid}.log`);
  const viteFd = fs.openSync(viteLog, 'w');
  // --bypass-lock：允许与开发者已打开的 5173 dev server 并存（vite 8 默认同一项目只允许一个 dev 进程）
  const vite = spawn(
    isWin ? 'pnpm.cmd' : 'pnpm',
    ['exec', 'vite', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort', '--bypass-lock'],
    { cwd: ROOT, env, shell: isWin, stdio: ['ignore', viteFd, viteFd], detached: !isWin },
  );
  let chrome;
  let ws;
  let exitCode = 0;
  try {
    await waitFor(`http://127.0.0.1:${PORT}/`, 30000, 'vite');
    log('vite 已就绪', PORT);
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'grasssky-e2e-'));
    const flags = [
      `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
      '--disable-extensions', '--ignore-gpu-blocklist', '--enable-webgl', '--window-size=1280,720', '--hide-scrollbars',
      '--disable-dev-shm-usage', '--no-sandbox',
    ];
    if (!HEADFUL) flags.unshift('--headless=new');
    if (process.platform === 'linux' && process.env.E2E_SOFTWARE !== '0') {
      flags.push('--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox');
    }
    chrome = spawn(chromePath, [...flags, 'about:blank'], { stdio: 'ignore', detached: !isWin });
    const ver = await waitForJson(`http://127.0.0.1:${DEBUG_PORT}/json/version`, 25000);
    ws = new WebSocket(ver.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

    let mid = 0;
    const pending = new Map();
    const events = [];
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
      else if (msg.method) events.push(msg);
    };
    const send = (method, params = {}, sessionId) =>
      new Promise((resolve) => { const id = ++mid; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params, sessionId })); });

    const { result: tgt } = await send('Target.createTarget', { url: 'about:blank' });
    const { result: att } = await send('Target.attachToTarget', { targetId: tgt.targetId, flatten: true });
    const sid = att.sessionId;
    for (const m of ['Page.enable', 'Runtime.enable', 'Log.enable']) await send(m, {}, sid);
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false }, sid);
    const evalJS = async (expr) => {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, sid);
      if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.text || 'evaluate failed');
      return r.result?.result?.value;
    };
    const key = async (code, k, vk) => {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key: k, windowsVirtualKeyCode: vk }, sid);
      await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: k, windowsVirtualKeyCode: vk }, sid);
    };
    const shot = async (name) => {
      const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 84 }, sid);
      const p = path.join(SCREENS, name);
      fs.writeFileSync(p, Buffer.from(r.result.data, 'base64'));
      log('截图', path.relative(ROOT, p));
    };

    const checks = [];
    const check = (name, ok, detail = '') => {
      checks.push({ name, ok, detail });
      log(ok ? 'PASS' : 'FAIL', name, detail ? `— ${detail}` : '');
    };

    await send('Page.navigate', { url: BASE_URL }, sid);
    await sleep(WAIT_MS);

    const boot = JSON.parse(await evalJS(`JSON.stringify({
      bootVisible: !!document.getElementById('boot'),
      bootError: document.getElementById('boot-error')?.hidden === false ? document.getElementById('boot-error').textContent : null,
      onboarding: !!document.querySelector('.gs-onboarding'),
      canvas: (() => { const c = document.getElementById('view'); return c ? { w: c.width, h: c.height } : null; })(),
      hud: !!document.querySelector('.gs-hud'),
    })`));
    check('启动进入可玩状态（boot 层已移除）', boot.bootVisible === false);
    check('无启动错误层', boot.bootError === null, boot.bootError ?? '');
    check('画布已创建且非零尺寸', !!boot.canvas && boot.canvas.w > 0 && boot.canvas.h > 0, JSON.stringify(boot.canvas));
    check('HUD 已挂载', boot.hud === true);
    check('首次启动显示引导页', boot.onboarding === true);
    await shot('m5-e2e-onboarding.jpg');

    // 选"中"档并开始漫游
    await evalJS(`(() => {
      const btns = [...document.querySelectorAll('.gs-onboarding button')];
      const b = btns.find((x) => x.textContent.trim() === '中');
      if (b) b.click();
      const s = btns.find((x) => x.textContent.includes('开始漫游'));
      if (s) s.click();
      return !!(b && s);
    })()`);
    await sleep(6000);
    const afterStart = JSON.parse(await evalJS(`JSON.stringify({
      onboarding: !!document.querySelector('.gs-onboarding'),
      seen: localStorage.getItem('grasssky.onboarding.v1'),
      saved: JSON.parse(localStorage.getItem('grasssky.settings.v1') || 'null'),
    })`));
    check('引导开始后关闭并写入已看过标记', afterStart.onboarding === false && afterStart.seen === 'seen');
    check('初始画质写入持久化配置（medium）', afterStart.saved?.quality === 'medium', String(afterStart.saved?.quality));
    await shot('m5-e2e-scene.jpg');

    // Esc 设置页：打开 → 关闭
    await key('Escape', 'Escape', 27);
    await sleep(700);
    const opened = await evalJS(`(() => { const e = document.querySelector('.gs-settings'); return !!e && getComputedStyle(e).display !== 'none'; })()`);
    check('Esc 打开拟物设置页', opened === true);
    await shot('m5-e2e-settings.jpg');
    await key('Escape', 'Escape', 27);
    await sleep(500);
    const closed = await evalJS(`(() => { const e = document.querySelector('.gs-settings'); return !e || getComputedStyle(e).display === 'none'; })()`);
    check('再次 Esc 关闭设置页', closed === true);

    // F3 面板
    await key('F3', 'F3', 114);
    await sleep(1200);
    const panelText = await evalJS(`document.querySelector('.gs-panel')?.innerText ?? ''`);
    check('F3 打开调试面板并含关键读数', panelText.includes('帧率') && panelText.includes('太阳高度角') && panelText.includes('水域瓦片'));
    await shot('m5-e2e-panel.jpg');

    const errors = events.filter(
      (e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error'),
    );
    check('无未捕获异常 / console.error', errors.length === 0, errors.slice(0, 2).map((e) => JSON.stringify(e.params).slice(0, 200)).join(' | '));

    const failed = checks.filter((c) => !c.ok);
    log(`结果：${checks.length - failed.length}/${checks.length} 通过`);
    if (failed.length) exitCode = 1;
    await send('Target.closeTarget', { targetId: tgt.targetId }).catch(() => {});
  } catch (err) {
    console.error('[e2e] 环境/启动失败：', err?.message ?? err);
    try { console.error('[e2e] vite 日志：', fs.readFileSync(viteLog, 'utf8').slice(-600)); } catch {}
    exitCode = 2;
  } finally {
    try { ws?.close(); } catch {}
    for (const proc of [chrome, vite]) {
      if (!proc) continue;
      try { if (!isWin && proc.pid) process.kill(-proc.pid, 'SIGTERM'); else proc.kill(); } catch {}
    }
    await sleep(400);
  }
  process.exit(exitCode);
}

function waitForJson(url, timeoutMs) {
  const t0 = Date.now();
  return new Promise((resolve, reject) => {
    (async function poll() {
      if (Date.now() - t0 > timeoutMs) return reject(new Error('timeout'));
      try {
        const r = await fetch(url);
        if (r.ok) return resolve(await r.json());
      } catch {}
      setTimeout(poll, 300);
    })();
  });
}

main();