import puppeteer from 'puppeteer-core';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
const id = 'kihbcdafibafoejjnbdicjnjgilehmej';

const pop = await b.newPage();
await pop.setViewport({ width: 420, height: 600, deviceScaleFactor: 2 });
const errs = [];
pop.on('pageerror', (e) => errs.push(String(e.message)));
await pop.goto(`chrome-extension://${id}/src/popup/popup.html`, { waitUntil: 'domcontentloaded' });
await sleep(2200);

const hist = () =>
  pop.evaluate(async () => {
    const d = await chrome.storage.local.get(['listen_history']);
    return (d.listen_history || []).map((h) => `${h.title}:${h.plays}`);
  });

const ids = await pop.evaluate(() =>
  [...document.querySelectorAll('#list .track')].map((r) => r.dataset.id)
);

const play = async (tid) => {
  await pop.evaluate((x) => {
    const el = document.querySelector(`.track[data-id="${x}"]`);
    el?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  }, tid);
  await sleep(2400);
};

// A → состарим запись → B → снова A: у A должно стать plays=2
await play(ids[0]);
await pop.evaluate(async () => {
  const d = await chrome.storage.local.get(['listen_history']);
  const h = d.listen_history || [];
  if (h[0]) h[0].playedAt = Date.now() - 60000;
  await chrome.storage.local.set({ listen_history: h });
});
await play(ids[1]);
await play(ids[0]);
await sleep(1000);

const afterRepeat = await hist();

// пауза/продолжить не должны добавлять запись
await pop.evaluate(async () => {
  await chrome.runtime.sendMessage({ target: 'offscreen', action: 'TOGGLE' });
  await chrome.runtime.sendMessage({ target: 'offscreen', action: 'TOGGLE' });
});
await sleep(1800);
const afterToggle = await hist();

// очистка истории через интерфейс
await pop.click('#tab-history');
await sleep(400);
await pop.click('#btn-clear-hist');
await sleep(500);
const modalText = await pop.evaluate(() => document.querySelector('.modal')?.textContent.replace(/\s+/g, ' ').trim());
await pop.evaluate(() => document.querySelector('.modal [data-ok]')?.click());
await sleep(800);

const afterClear = await pop.evaluate(() => ({
  count: document.querySelector('#hist-count')?.textContent,
  empty: document.querySelector('#list .empty-title')?.textContent || '',
  stored: 0
}));
const stored = await hist();
await pop.screenshot({ path: '/root/.hermes/cache/scratch/history_empty.png' });

console.log(JSON.stringify({ afterRepeat, afterToggle, modalText, afterClear, stored, errs }, null, 2));
await b.disconnect();
