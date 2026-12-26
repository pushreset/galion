// Quick match, two browsers against a local copy of the service (Boudoir, cloned next to this repo: BOUDOIR=path/to/server.mjs otherwise): node qa/quick.mjs
// The service alone is tested in its own repo (node test.mjs there).
// Same needs as qa/e2e.mjs: `python3 -m http.server 8765` in this repo, network access (PeerJS signalling), playwright-core.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || '../../ttrpg-online-platform/node_modules/playwright-core');
const URL = process.env.URL || 'http://127.0.0.1:8765/', PORT = 3123;

// the service on PORT, letting the test page's origin in, its leaderboards in a folder of their own
const DATA = mkdtempSync(`${tmpdir()}/galion-`);
const ice = spawn(process.execPath, [process.env.BOUDOIR || fileURLToPath(new globalThis.URL('../../boudoir/server.mjs', import.meta.url))], { env: { ...process.env, PORT, DATA, ORIGIN: new globalThis.URL(URL).origin, TURN_SECRET: 'x', TURN_HOST: 'x' }, stdio: 'inherit' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await sleep(500);

let browser; // launched inside the try: a failed launch must not leave the service on PORT
const errors = [];
async function open(name) {
  const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/WebSocket|ERR_|CORS/.test(m.text()) && errors.push(`${name}: ${m.text()}`));
  await page.addInitScript((captain) => { localStorage.setItem('broadside.name', JSON.stringify(captain)); localStorage.setItem('broadside.lang', '"en"'); sessionStorage.setItem('broadside.boot', 'online'); }, name.split(' ')[1].toUpperCase()); // straight to the online hub, named HOST or GUEST
  await page.goto(`${URL}?ice=http://127.0.0.1:${PORT}/`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  return page;
}
// the lobby screen is open and its text matches
const lobby = (page, re) => page.waitForFunction((s) => __game.ui.top() === 'lobby' && new RegExp(s).test(document.getElementById('ui-screen').textContent.replace(/\s+/g, ' ')), re.source, { timeout: 30000 });

try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--ignore-gpu-blocklist', '--use-angle=metal'] });
  // 1. PvP: the first player hosts, the second joins the same room, the match starts on its own (the idle host sails its last ship)
  {
    const H = await open('pvp host'), G = await open('pvp guest');
    await H.click('[data-f=q-pvp]');
    await lobby(H, /QUICK MATCH PVP · ROOM [A-Z]{4} · 1\/4 PIRATES.*WAITING FOR PIRATES…/);
    // the host looks at another tab while it waits: it stays listed, is called back when the guest arrives, and its game goes on
    // without frames (like a real hidden tab: rAF is held back until the tab is shown again)
    const vis = (hidden) => H.evaluate((h) => {
      Object.defineProperty(document, 'hidden', { get: () => h, configurable: true });
      if (h) { window.__raf = requestAnimationFrame; window.requestAnimationFrame = (f) => { window.__held = f; return 0; }; }
      else { window.requestAnimationFrame = window.__raf; window.__raf(window.__held); }
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    await vis(true);
    await G.click('[data-f=q-pvp]');
    await lobby(G, /SETTING SAIL IN \d+/); // the hidden host counts down, and the guest reads its clock in the lobby
    assert.equal(await H.title(), 'A PIRATE JOINED · COME BACK');
    await G.keyboard.press('Digit1');
    await lobby(G, /GUESTWASP/);
    assert.ok(await G.evaluate(async () => { // the guest's countdown must not blink between two seconds
      for (let i = 0; i < 15; i++) { if (!/SETTING SAIL IN\s*\d+/.test(document.getElementById('ui-screen').textContent)) return false; await new Promise((r) => setTimeout(r, 100)); }
      return true;
    }), 'the countdown stays on screen on the guest');
    await vis(false);
    assert.equal(await H.title(), 'Broadside');
    await H.waitForFunction(() => __game.state.mode === 'pvp', null, { timeout: 25000 });
    assert.deepEqual(await H.evaluate(() => __game.players.map((p) => `${p.tag}:${p.name}`)), ['HOST:Corsair', 'GUEST:Wasp'], 'host (its last ship) and guest (the one picked) both sail');
    await G.waitForFunction(() => __game.player && !__game.ui.top(), null, { timeout: 10000 });
    await Promise.all([H.close(), G.close()]);
  }
  // 2. co-op convoy: its own queue, each pirate picks a ship in the lobby, wave 1 sets sail when the clock runs out
  {
    const H = await open('coop host'), G = await open('coop guest');
    await H.click('[data-f=q-coop-convoy]');
    await lobby(H, /QUICK MATCH CONVOY · ROOM/);
    await H.keyboard.press('Digit2');
    await G.click('[data-f=q-coop-convoy]');
    await lobby(G, /QUICK MATCH CONVOY · ROOM [A-Z]{4} · 2\/4 PIRATES/);
    await G.keyboard.press('Digit3');
    await G.click('[data-f=ready]');
    await H.waitForFunction(() => __game.state.wave === 1, null, { timeout: 40000 });
    assert.deepEqual(await H.evaluate(() => __game.players.map((p) => p.name)), ['Corsair', 'Leviathan'], 'both pirates in the convoy run');
    // sunk together: the guest's end screen names the guest's own style, from the count the host kept and sent
    await H.evaluate(() => { __game.players[1].dealt = { gun: 100, board: 300 }; for (const p of __game.players) Object.assign(p, { hp: 0, alive: false }); });
    await G.waitForFunction(() => __game.ui.top() === 'gameover', null, { timeout: 15000 });
    assert.match(await G.evaluate(() => document.getElementById('ui-screen').textContent), /STYLE · BOARDER\s*BOARDING 75% · GUNS 25%/);
  }
  assert.deepEqual(errors, [], 'page errors');
  console.log('quick match ok');
} finally {
  await browser?.close();
  ice.kill();
  rmSync(DATA, { recursive: true, force: true });
}
