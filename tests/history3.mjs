import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
const id = 'kihbcdafibafoejjnbdicjnjgilehmej';

const pids = execSync("pgrep -f 'chrome-linux64/chrome'").toString().trim().split('\n');
let display = ':99';
let xauth = '';
for (const pid of pids) {
  try {
    const env = readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0');
    const d = env.find((e) => e.startsWith('DISPLAY='));
    const x = env.find((e) => e.startsWith('XAUTHORITY='));
    if (d && x) {
      display = d.slice(8);
      xauth = x.slice(11);
      break;
    }
  } catch {}
}
const X = `DISPLAY=${display} XAUTHORITY=${xauth}`;
const key = (combo) => {
  const win = execSync(`${X} xdotool search --onlyvisible --name ".*" | head -2 | tail -1`).toString().trim();
  execSync(`${X} xdotool windowfocus ${win} 2>/dev/null || true`);
  execSync(`${X} xdotool mousemove 640 400`);
  execSync(`${X} xdotool key --clearmodifiers ${combo}`);
};

const pop = await b.newPage();
await pop.setViewport({ width: 420, height: 600, deviceScaleFactor: 2 });
await pop.goto(`chrome-extension://${id}/src/popup/popup.html`, { waitUntil: 'domcontentloaded' });
await sleep(2200);

const ids = await pop.evaluate(() => [...document.querySelectorAll('#list .track')].map((r) => r.dataset.id));
if (ids.length < 2) {
  console.log(JSON.stringify({ error: 'нужно ≥2 трека в библиотеке', ids }));
  await b.disconnect();
  process.exit(0);
}

await pop.evaluate((tid) => {
  document.querySelector(`.track[data-id="${tid}"]`)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}, ids[0]);
await sleep(2400);

const beforeClose = await pop.evaluate(async () => {
  const d = await chrome.storage.local.get(['listen_history']);
  return (d.listen_history || []).map((h) => h.title);
});

// окно плеера закрыли — дальше только фон и хоткей
await pop.close();
await sleep(800);
key('alt+shift+Right');
await sleep(3000);
const stateAfter = await b.newPage();
await stateAfter.goto(`chrome-extension://${id}/src/popup/popup.html`);
await sleep(1500);
const result = await stateAfter.evaluate(async () => {
  const s = await chrome.runtime.sendMessage({ target: 'offscreen', action: 'GET_STATE' });
  const d = await chrome.storage.local.get(['listen_history']);
  return {
    playing: s?.isPlaying,
    title: s?.currentTrack?.title || '',
    history: (d.listen_history || []).map((h) => `${h.title}:${h.plays}`)
  };
});

console.log(JSON.stringify({ beforeClose, display, result }, null, 2));
await b.disconnect();
