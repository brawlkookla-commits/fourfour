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
await pop.goto(`chrome-extension://${id}/src/popup/popup.html`, { waitUntil: 'domcontentloaded' });
await sleep(2200);
await pop.evaluate(() => chrome.storage.local.set({ listen_history: [] }));

const ids = await pop.evaluate(() => [...document.querySelectorAll('#list .track')].map((r) => r.dataset.id));
const play = async (tid) => {
  await pop.evaluate((x) => {
    document.querySelector(`.track[data-id="${x}"]`)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  }, tid);
  await sleep(2400);
};

await play(ids[0]);
await pop.evaluate(async () => {
  const d = await chrome.storage.local.get(['listen_history']);
  const h = d.listen_history || [];
  if (h[0]) h[0].playedAt = Date.now() - 3600000;
  await chrome.storage.local.set({ listen_history: h });
});
await play(ids[1]);
await play(ids[0]);
await sleep(600);

const view = await pop.evaluate(() => ({
  count: document.querySelector('#hist-count')?.textContent,
  rows: [...document.querySelectorAll('#list .track')].map((r) => r.querySelector('.track-meta')?.textContent.replace(/\s+/g, ' ').trim())
}));

// переключаемся на историю мышью, как пользователь
await pop.click('#tab-history');
await sleep(700);
await pop.evaluate(() => document.querySelector('#list-wrap').scrollTo?.(0, 0));
await pop.screenshot({ path: '/root/.hermes/cache/scratch/history_final.png' });

console.log(JSON.stringify(view, null, 2));
await b.disconnect();
