import puppeteer from 'puppeteer-core';

const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
const log = [];

const targets = browser.targets().map((t) => ({ type: t.type(), url: t.url() }));
console.log('TARGETS:');
targets.forEach((t) => console.log(' ', t.type, '|', t.url.slice(0, 120)));

const extTarget = targets.find((t) => t.url.startsWith('chrome-extension://'));
if (!extTarget) { console.log('EXTENSION NOT LOADED'); process.exit(2); }
const extId = new URL(extTarget.url).host;
console.log('EXT ID:', extId);

// Слушаем ошибки service worker
const swTarget = browser.targets().find((t) => t.type() === 'service_worker' && t.url().includes(extId));
if (swTarget) {
  const cdp = await swTarget.createCDPSession();
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  cdp.on('Runtime.exceptionThrown', (e) => log.push('SW EXCEPTION: ' + (e.exceptionDetails.exception?.description || e.exceptionDetails.text)));
  cdp.on('Runtime.consoleAPICalled', (e) => log.push('SW CONSOLE ' + e.type + ': ' + e.args.map((a) => a.value ?? a.description).join(' ')));
  console.log('SW attached');
} else {
  console.log('NO SW TARGET');
}

const page = await browser.newPage();
await page.setViewport({ width: 380, height: 700, deviceScaleFactor: 2 });
page.on('pageerror', (e) => log.push('POPUP PAGEERROR: ' + e.message));
page.on('console', (m) => log.push('POPUP CONSOLE ' + m.type() + ': ' + m.text()));

await page.goto(`chrome-extension://${extId}/src/popup/popup.html`, { waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 1200));

const info = await page.evaluate(() => ({
  title: document.title,
  bodyText: document.body.innerText.replace(/\s+/g, ' ').slice(0, 400),
  hasPrompt: typeof window.prompt,
  hasConfirm: typeof window.confirm,
  brand: getComputedStyle(document.querySelector('.brand-logo')).backgroundImage.slice(0, 80),
  width: document.documentElement.scrollWidth,
  overflowX: document.documentElement.scrollWidth > window.innerWidth,
  trackItems: document.querySelectorAll('.track-item').length
}));
console.log('POPUP:', JSON.stringify(info, null, 1));
await page.screenshot({ path: '/root/.hermes/cache/scratch/popup_empty.png' });

// Тестовая страница: плеер отдаёт mp3, content-script ловит заголовок
const site = await browser.newPage();
await site.goto('http://127.0.0.1:8099/index.html', { waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 3500));

await page.reload({ waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 1500));
const captured = await page.evaluate(() => ({
  count: document.querySelectorAll('.track-item').length,
  titles: [...document.querySelectorAll('.track-title')].map((e) => e.textContent)
}));
console.log('CAPTURED:', JSON.stringify(captured));
await page.screenshot({ path: '/root/.hermes/cache/scratch/popup_captured.png' });

// Клик по «Плейлисты» и проверка переключения вкладки
await page.click('#tab-playlists');
await new Promise((r) => setTimeout(r, 500));
const plTab = await page.evaluate(() => ({
  options: [...document.querySelectorAll('#playlist-select option')].map((o) => o.textContent),
  empty: document.querySelector('.empty-state')?.textContent || '',
  visible: !document.getElementById('playlist-controls').classList.contains('hidden')
}));
console.log('PLAYLISTS TAB:', JSON.stringify(plTab));
await page.screenshot({ path: '/root/.hermes/cache/scratch/popup_playlists.png' });

console.log('LOG:');
log.forEach((l) => console.log(' ', l));
await browser.disconnect();
