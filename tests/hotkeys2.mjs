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
  const win = execSync(`${X} xdotool search --onlyvisible --name "Chrome" | tail -1`).toString().trim();
  execSync(`${X} xdotool windowfocus ${win}`);
  execSync(`${X} xdotool mousemove 640 400`);
  execSync(`${X} xdotool key --clearmodifiers ${combo}`);
};

// два трека в библиотеке
for (const path of ['live.html', 'art6.html']) {
  const pg = await b.newPage();
  await pg.goto(`http://127.0.0.1:8241/${path}`, { waitUntil: 'networkidle2' });
  await sleep(2600);
}

const pop = await b.newPage();
await pop.setViewport({ width: 420, height: 600, deviceScaleFactor: 2 });
await pop.goto(`chrome-extension://${id}/src/popup/popup.html`, { waitUntil: 'domcontentloaded' });
await sleep(2000);

const state = () =>
  pop.evaluate(async () => {
    const s = await chrome.runtime.sendMessage({ target: 'offscreen', action: 'GET_STATE' });
    return s ? { playing: s.isPlaying, title: s.currentTrack?.title || '', t: Math.round(s.currentTime || 0) } : null;
  });

const first = await pop.$('.track');
await first.click();
await sleep(2500);
const started = await state();

key('alt+shift+Right');
await sleep(2500);
const next = await state();

// закрываем окно плеера и проверяем, что клавиши работают без него
await pop.close();
await sleep(800);
key('alt+shift+space');
await sleep(2200);

const pop2 = await b.newPage();
await pop2.setViewport({ width: 260, height: 200 });
await pop2.goto(`chrome-extension://${id}/src/popup/popup.html`, { waitUntil: 'domcontentloaded' });
await sleep(1200);
const closedPause = await pop2.evaluate(async () => {
  const s = await chrome.runtime.sendMessage({ target: 'offscreen', action: 'GET_STATE' });
  return s ? { playing: s.isPlaying, title: s.currentTrack?.title || '', t: Math.round(s.currentTime || 0) } : null;
});

key('alt+shift+space');
await sleep(2000);
const closedResume = await pop2.evaluate(async () => {
  const s = await chrome.runtime.sendMessage({ target: 'offscreen', action: 'GET_STATE' });
  return s ? { playing: s.isPlaying, t: Math.round(s.currentTime || 0) } : null;
});

console.log(JSON.stringify({ started, next, closedPause, closedResume, display }, null, 2));
await b.disconnect();
