import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
const pages = await b.pages();
const pop = pages.find((p) => p.url().includes('popup.html'));
if (!pop) {
  console.log('no popup page; pages:', pages.map((p) => p.url()));
  await b.disconnect();
  process.exit(0);
}
const rows = [];
for (let i = 0; i < 6; i++) {
  const r = await pop.evaluate(async () => {
    const st = await new Promise((res) => chrome.runtime.sendMessage({ target: 'offscreen', action: 'GET_STATE' }, res));
    return {
      dom: { cur: document.querySelector('#t-cur')?.textContent, dur: document.querySelector('#t-dur')?.textContent },
      st: { time: Number((st?.currentTime || 0).toFixed(2)), playing: st?.isPlaying, dur: st?.duration }
    };
  });
  rows.push(r);
  await sleep(700);
}
console.log(JSON.stringify(rows, null, 1));
await b.disconnect();
