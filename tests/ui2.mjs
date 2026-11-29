import puppeteer from 'puppeteer-core';

const OUT = '/root/.hermes/cache/scratch';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
const targets = await browser.targets();
const sw = targets.find((t) => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'));
const id = sw ? new URL(sw.url()).host : 'kihbcdafibafoejjnbdicjnjgilehmej';
console.log('extension id:', id);

const page = await browser.newPage();
await page.setViewport({ width: 420, height: 600, deviceScaleFactor: 2 });

const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));

await page.goto(`chrome-extension://${id}/src/popup/popup.html`, { waitUntil: 'domcontentloaded' });
await sleep(1500);

const info = await page.evaluate(() => ({
  tracks: document.querySelectorAll('.track').length,
  rows: [...document.querySelectorAll('.track-title .t')].map((n) => n.textContent),
  np: document.querySelector('#np-title')?.textContent,
  sub: document.querySelector('#brand-sub')?.textContent,
  cap: document.querySelector('#cap-count')?.textContent,
  theme: document.documentElement.dataset.theme,
  toast: document.querySelector('#toasts')?.innerText,
  height: document.body.scrollHeight,
  listH: document.querySelector('#list-wrap')?.clientHeight
}));
console.log(JSON.stringify(info, null, 2));
console.log('LOGS:\n' + logs.join('\n'));

await page.screenshot({ path: `${OUT}/ui_main.png` });

// играем первый трек
const first = await page.$('.track');
if (first) {
  await first.click();
  await sleep(2500);
  const st = await page.evaluate(() => ({
    np: document.querySelector('#np-title')?.textContent,
    kicker: document.querySelector('#np-kicker')?.textContent,
    playing: document.querySelector('#player')?.classList.contains('playing'),
    cur: document.querySelector('#t-cur')?.textContent,
    dur: document.querySelector('#t-dur')?.textContent,
    eq: document.querySelectorAll('.eq').length
  }));
  console.log('after play:', JSON.stringify(st));
  await page.screenshot({ path: `${OUT}/ui_play.png` });
}

// плейлисты
await page.click('#tab-playlists');
await sleep(600);
await page.screenshot({ path: `${OUT}/ui_playlists.png` });

// меню строки
await page.click('#tab-captured');
await sleep(400);
const more = await page.$('.track .mini[data-act="menu"]');
if (more) {
  await more.click();
  await sleep(400);
  await page.screenshot({ path: `${OUT}/ui_menu.png` });
  await page.keyboard.press('Escape');
}

// статистика
await page.click('#btn-stats');
await sleep(700);
await page.screenshot({ path: `${OUT}/ui_stats.png` });
await page.keyboard.press('Escape');

// светлая тема
await page.click('#btn-theme');
await sleep(600);
await page.screenshot({ path: `${OUT}/ui_light.png` });

console.log('done');
await page.close();
browser.disconnect();
