import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
const id = 'kihbcdafibafoejjnbdicjnjgilehmej';

// берём DISPLAY/XAUTHORITY у процесса Chrome, а не у обёртки xvfb-run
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

// страница с аудио → трек ловится сниффером
const site = await b.newPage();
await site.goto('http://127.0.0.1:8241/live.html', { waitUntil: 'networkidle2' });
await sleep(3000);

const pop = await b.newPage();
await pop.setViewport({ width: 420, height: 600, deviceScaleFactor: 2 });
const errs = [];
pop.on('pageerror', (e) => errs.push(String(e.message)));
await pop.goto(`chrome-extension://${id}/src/popup/popup.html`, { waitUntil: 'domcontentloaded' });
await sleep(2200);

const state = () =>
  pop.evaluate(async () => {
    const s = await chrome.runtime.sendMessage({ target: 'offscreen', action: 'GET_STATE' });
    return s ? { playing: s.isPlaying, title: s.currentTrack?.title || '', t: Math.round(s.currentTime || 0) } : null;
  });

// клик мышью по первой строке — запуск воспроизведения
const row = await pop.$('.track');
if (row) await row.click();
await sleep(2800);
const before = await state();

const key = (combo) => {
  const win = execSync(`DISPLAY=${display} XAUTHORITY=${xauth} xdotool search --onlyvisible --name "Chrome" | tail -1`).toString().trim();
  execSync(`DISPLAY=${display} XAUTHORITY=${xauth} xdotool windowfocus ${win}`);
  execSync(`DISPLAY=${display} XAUTHORITY=${xauth} xdotool mousemove 640 400`);
  execSync(`DISPLAY=${display} XAUTHORITY=${xauth} xdotool key --clearmodifiers ${combo}`);
};

// Alt+Shift+Space → пауза
key('alt+shift+space');
await sleep(2000);
const paused = await state();

// ещё раз → продолжить
key('alt+shift+space');
await sleep(2200);
const resumed = await state();

// Alt+Shift+Right → следующий трек (в очереди один, поэтому допускаем повтор)
const beforeNext = await state();
key('alt+shift+Right');
await sleep(2000);
const afterNext = await state();

// «?» открывает справку
await pop.keyboard.press('?');
await sleep(700);
const help = await pop.evaluate(() => {
  const m = document.querySelector('.modal');
  return { open: Boolean(m), rows: document.querySelectorAll('.kbd-row').length };
});
await pop.screenshot({ path: '/root/.hermes/cache/scratch/hotkeys.png' });

console.log(JSON.stringify({ display, before, paused, resumed, beforeNext, afterNext, help, errs }, null, 2));
await b.disconnect();
