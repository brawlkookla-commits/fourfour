import puppeteer from 'puppeteer-core';
const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
const extId = 'kihbcdafibafoejjnbdicjnjgilehmej';
const page = await browser.newPage();
await page.goto(`chrome-extension://${extId}/src/popup/popup.html`, { waitUntil: 'load' });
await page.evaluate(() => new Promise((r) => chrome.runtime.sendMessage({ type: 'WAKE' }, () => r())));
const sw = browser.targets().find((t) => t.type() === 'service_worker');
const cdp = await sw.createCDPSession();
await cdp.send('Runtime.enable');
cdp.on('Runtime.exceptionThrown', (e) => console.log('SW EXC:', (e.exceptionDetails.exception?.description || e.exceptionDetails.text).slice(0, 400)));
const evalIn = async (expression) => {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  return r.exceptionDetails ? 'EXC:' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text).slice(0,200) : JSON.stringify(r.result?.value);
};
console.log(await evalIn(`(globalThis.__msgs=[], chrome.runtime.onMessage.addListener((m,s)=>{ globalThis.__msgs.push({type:m.type, tab:s.tab?.id, title:m.title}) }), 'listener ok')`));
const site = await browser.newPage();
await site.goto('http://127.0.0.1:8231/demo.html?n=' + Date.now(), { waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 2500));
console.log('msgs:', await evalIn('JSON.stringify(globalThis.__msgs)'));
