import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
const sw = (await b.targets()).find((t) => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'));
const id = sw ? new URL(sw.url()).host : 'kihbcdafibafoejjnbdicjnjgilehmej';

const site = await b.newPage();
await site.goto('http://127.0.0.1:8241/live.html', { waitUntil: 'networkidle2' });
await sleep(2000);

const page = await b.newPage();
await page.setViewport({ width: 420, height: 600, deviceScaleFactor: 2 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`chrome-extension://${id}/src/popup/popup.html`, { waitUntil: 'domcontentloaded' });
await sleep(1800);

// выбрать трек «Живой спектр — демо»
const picked = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.track')];
  const row = rows.find((r) => r.textContent.includes('Живой спектр')) || rows[0];
  if (!row) return null;
  row.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  return row.querySelector('.track-title .t')?.textContent || 'row';
});
await sleep(2600);

const data = await page.evaluate(() => new Promise((res) => {
  const arr = [];
  const l = (m) => {
    if (m && m.type === 'SPECTRUM') {
      arr.push(m.data.reduce((a, b) => a + b, 0));
      if (arr.length >= 8) { chrome.runtime.onMessage.removeListener(l); res(arr); }
    }
  };
  chrome.runtime.onMessage.addListener(l);
  chrome.runtime.sendMessage({ target: 'offscreen', action: 'SUBSCRIBE_SPECTRUM' });
  setTimeout(() => res(arr), 4000);
}));

const st = await page.evaluate(() => new Promise((r) =>
  chrome.runtime.sendMessage({ target: 'offscreen', action: 'GET_STATE' }, r)));

console.log(JSON.stringify({
  picked,
  playing: st?.isPlaying,
  time: st?.currentTime,
  dur: st?.duration,
  frames: data.length,
  avg: Math.round(data.reduce((a, b) => a + b, 0) / Math.max(1, data.length)),
  verdict: data.filter((s) => s > 200).length >= 5 ? 'REAL SPECTRUM OK' : 'WEAK',
  errors: errs
}, null, 2));

await page.screenshot({ path: '/root/.hermes/cache/scratch/eq_live.png' });
await b.disconnect();
