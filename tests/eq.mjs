import puppeteer from 'puppeteer-core';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
const targets = await browser.targets();
const sw = targets.find((t) => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'));
const id = sw ? new URL(sw.url()).host : 'kihbcdafibafoejjnbdicjnjgilehmej';

// 1. страница с музыкой (сервер отдаёт CORS)
const site = await browser.newPage();
await site.goto('http://127.0.0.1:8241/demo2.html', { waitUntil: 'networkidle2' });
await sleep(1500);

// 2. popup
const page = await browser.newPage();
await page.setViewport({ width: 420, height: 600, deviceScaleFactor: 2 });
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
await page.goto(`chrome-extension://${id}/src/popup/popup.html`, { waitUntil: 'domcontentloaded' });
await sleep(1800);

const before = await page.evaluate(() => new Promise((r) =>
  chrome.runtime.sendMessage({ target: 'offscreen', action: 'GET_STATE' }, r)));

// клик по первому треку
await page.evaluate(() => {
  const t = document.querySelector('.track');
  if (t) t.dispatchEvent(new MouseEvent('click', { bubbles: true }));
});
await sleep(3000);

const after = await page.evaluate(() => new Promise((r) =>
  chrome.runtime.sendMessage({ target: 'offscreen', action: 'GET_STATE' }, r)));

// собираем 10 кадров спектра
const samples = await page.evaluate(() => new Promise((res) => {
  const arr = [];
  const listener = (m) => {
    if (!m || m.type !== 'SPECTRUM') return;
    const sum = m.data.reduce((a, b) => a + b, 0);
    arr.push({ sum, max: Math.max(...m.data), silent: m.silent });
    if (arr.length >= 10) {
      chrome.runtime.onMessage.removeListener(listener);
      res(arr);
    }
  };
  chrome.runtime.onMessage.addListener(listener);
  chrome.runtime.sendMessage({ target: 'offscreen', action: 'SUBSCRIBE_SPECTRUM' });
  setTimeout(() => res(arr), 5000);
}));

const spectralFrames = samples.filter((s) => s.sum > 0).length;
console.log(JSON.stringify({
  stateBefore: { playing: before?.isPlaying, title: before?.currentTrack?.title },
  stateAfter: { playing: after?.isPlaying, time: after?.currentTime, dur: after?.duration },
  frames: samples.length,
  spectralFrames,
  sums: samples.map((s) => s.sum),
  maxBin: Math.max(0, ...samples.map((s) => s.max)),
  verdict: spectralFrames >= 5 ? 'REAL SPECTRUM OK' : 'NO SPECTRUM'
}, null, 2));

await page.screenshot({ path: '/root/.hermes/cache/scratch/eq_play.png' });
if (logs.length) console.log('LOGS:\n' + logs.join('\n'));
await browser.disconnect();
