import puppeteer from 'puppeteer-core';

const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
const extId = 'kihbcdafibafoejjnbdicjnjgilehmej';
const page = await browser.newPage();
await page.goto(`chrome-extension://${extId}/src/popup/popup.html`, { waitUntil: 'load' });
await page.evaluate(() => new Promise((r) => chrome.runtime.sendMessage({ type: 'WAKE' }, () => r())));
await new Promise((r) => setTimeout(r, 500));

const sw = browser.targets().find((t) => t.type() === 'service_worker');
console.log('sw target:', !!sw);
const cdp = await sw.createCDPSession();
await cdp.send('Runtime.enable');
cdp.on('Runtime.exceptionThrown', (e) => console.log('SW EXC:', e.exceptionDetails.exception?.description || e.exceptionDetails.text));
cdp.on('Runtime.consoleAPICalled', (e) => console.log('SW LOG:', e.type, e.args.map((a) => a.value ?? a.description).join(' ')));

const evalIn = async (expr) => {
  const r = await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  return r.result?.value ?? r.exceptionDetails?.text;
};
console.log('manifest bg:', await evalIn('JSON.stringify(chrome.runtime.getManifest().background)'));
console.log('webRequest api:', await evalIn('typeof chrome.webRequest'));
console.log('onBeforeRequest listeners:', await evalIn('chrome.webRequest.onBeforeRequest.hasListeners()'));
console.log('onHeadersReceived listeners:', await evalIn('chrome.webRequest.onHeadersReceived.hasListeners()'));
console.log('webRequest perm:', await evalIn('chrome.runtime.getManifest().permissions.join(",")'));
console.log('offscreen ctx:', await evalIn('chrome.runtime.getContexts({contextTypes:["OFFSCREEN_DOCUMENT"]}).then(c=>c.length)'));

// Живой тест: сам SW запрашивает mp3 у тестового сервера и смотрит, приходят ли события
await evalIn(`(async () => {
  window.__events = 0;
  chrome.webRequest.onBeforeRequest.addListener((d) => { if (d.url.includes('live-probe')) window.__events++; }, { urls: ['<all_urls>'] });
  await fetch('http://127.0.0.1:8099/live-probe.mp3').catch(() => {});
  await new Promise(r => setTimeout(r, 1000));
  return 'probe events: ' + window.__events;
})()`).then((v) => console.log(v));

// Проверяем, что происходит при реальном запросе из вкладки
await evalIn(`(async () => {
  const before = (await chrome.storage.local.get('captured_tracks')).captured_tracks || [];
  return 'tracks now: ' + before.length;
})()`).then((v) => console.log(v));
