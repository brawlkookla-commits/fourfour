import puppeteer from 'puppeteer-core';

const OUT = '/root/.hermes/cache/scratch';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
const targets = await browser.targets();
const sw = targets.find((t) => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'));
const id = sw ? new URL(sw.url()).host : 'kihbcdafibafoejjnbdicjnjgilehmej';

const page = await browser.newPage();
await page.setViewport({ width: 420, height: 600, deviceScaleFactor: 2 });
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));

const url = `chrome-extension://${id}/src/popup/popup.html`;
await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.evaluate(() => chrome.storage.local.set({ ff_theme: 'dark' }));
await page.reload({ waitUntil: 'domcontentloaded' });
await sleep(1500);

const probe = () => page.evaluate(() => ({
  rows: document.querySelectorAll('.track').length,
  np: document.querySelector('#np-title')?.textContent,
  theme: document.documentElement.dataset.theme,
  menu: document.querySelectorAll('.menu').length,
  modal: document.querySelectorAll('.modal').length,
  toast: document.querySelector('#toasts')?.innerText?.replace(/\n/g, ' | '),
  sel: document.querySelector('#selbar')?.hidden
}));

console.log('start:', JSON.stringify(await probe()));
await page.screenshot({ path: `${OUT}/ui_dark.png` });

// play
await page.click('.track');
await sleep(2200);
console.log('play:', JSON.stringify(await probe()));
await page.screenshot({ path: `${OUT}/ui_dark_play.png` });

// menu open + Escape
const more = await page.$('.track .mini[data-act="menu"]');
await more.click();
await sleep(350);
await page.screenshot({ path: `${OUT}/ui_menu2.png` });
await page.keyboard.press('Escape');
await sleep(300);
console.log('after esc (menu should be 0):', JSON.stringify(await probe()));

// stats modal
await page.click('#btn-stats');
await sleep(600);
console.log('stats:', JSON.stringify(await probe()));
await page.screenshot({ path: `${OUT}/ui_stats2.png` });
await page.keyboard.press('Escape');
await sleep(300);

// playlists
await page.click('#tab-playlists');
await sleep(500);
console.log('playlists:', JSON.stringify(await probe()));
await page.screenshot({ path: `${OUT}/ui_pl2.png` });

// new playlist modal
await page.click('#btn-new-pl');
await sleep(500);
await page.screenshot({ path: `${OUT}/ui_modal.png` });
await page.keyboard.press('Escape');
await sleep(300);

// select mode
await page.click('#tab-captured');
await sleep(300);
await page.click('#btn-select');
await sleep(300);
await page.click('.track');
await sleep(300);
console.log('select:', JSON.stringify(await probe()));
await page.screenshot({ path: `${OUT}/ui_select.png` });
await page.keyboard.press('Escape');
await sleep(300);

// light theme
await page.click('#btn-theme');
await sleep(500);
await page.screenshot({ path: `${OUT}/ui_light2.png` });
console.log('end:', JSON.stringify(await probe()));
console.log('LOGS:\n' + logs.join('\n'));
await page.close();
browser.disconnect();
