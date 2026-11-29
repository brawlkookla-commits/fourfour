import puppeteer from 'puppeteer-core';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
const id = 'kihbcdafibafoejjnbdicjnjgilehmej';

for (const path of ['live.html', 'art6.html', 'id3c.html']) {
  const pg = await b.newPage();
  await pg.goto(`http://127.0.0.1:8241/${path}`, { waitUntil: 'networkidle2' });
  await sleep(2400);
}

const pop = await b.newPage();
await pop.setViewport({ width: 420, height: 600, deviceScaleFactor: 2 });
const errs = [];
pop.on('pageerror', (e) => errs.push(String(e.message)));
await pop.goto(`chrome-extension://${id}/src/popup/popup.html`, { waitUntil: 'domcontentloaded' });
await sleep(2200);

const st = () =>
  pop.evaluate(async () => {
    const s = await chrome.runtime.sendMessage({ target: 'offscreen', action: 'GET_STATE' });
    return s ? { playing: s.isPlaying, title: s.currentTrack?.title || '' } : null;
  });

// играем первый, потом переключаем на следующий — две записи истории
await (await pop.$('.track')).click();
await sleep(2500);
const first = await st();
await pop.evaluate(async () => {
  await chrome.runtime.sendMessage({ target: 'offscreen', action: 'NEXT_TRACK' });
});
await sleep(2600);
const second = await st();

await sleep(1200);
const raw = await pop.evaluate(async () => {
  const d = await chrome.storage.local.get(['listen_history']);
  return (d.listen_history || []).map((h) => `${h.title} | plays=${h.plays} | ${new Date(h.playedAt).toLocaleTimeString('ru-RU')}`);
});

// вкладка «История»
await pop.click('#tab-history');
await sleep(600);
const view = await pop.evaluate(() => ({
  count: document.querySelector('#hist-count')?.textContent,
  rows: document.querySelectorAll('#list .track').length,
  labels: [...document.querySelectorAll('#list .group-label')].map((e) => e.textContent),
  meta: [...document.querySelectorAll('#list .track-meta')].slice(0, 3).map((e) => e.textContent.replace(/\s+/g, ' ').trim()),
  clearVisible: !document.querySelector('#btn-clear-hist')?.hidden
}));
await pop.screenshot({ path: '/root/.hermes/cache/scratch/history.png' });

console.log(JSON.stringify({ first, second, raw, view, errs }, null, 2));
await b.disconnect();
