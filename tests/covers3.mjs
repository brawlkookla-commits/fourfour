import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
const id = 'kihbcdafibafoejjnbdicjnjgilehmej';

const art = await b.newPage();
await art.setViewport({ width: 420, height: 600, deviceScaleFactor: 2 });
await art.goto(`chrome-extension://${id}/src/popup/popup.html`, { waitUntil: 'domcontentloaded' });
await sleep(2000);

// 1. og:image — обложка уже в хранилище
const og = await art.evaluate(async () => {
  const row = [...document.querySelectorAll('.track')].find((r) => /art\s?demo2/i.test(r.textContent));
  const img = row?.querySelector('img.art-img');
  await new Promise((r) => setTimeout(r, 900));
  const img2 = [...document.querySelectorAll('.track')].find((r) => /art\s?demo2/i.test(r.textContent))?.querySelector('img.art-img');
  const d = await chrome.storage.local.get(['captured_tracks']);
  const t = (d.captured_tracks || []).find((x) => x.url.includes('art_demo2'));
  return {
    artUrl: t?.artUrl || '',
    img: img2?.getAttribute('src') || '',
    loaded: img2 ? img2.complete && img2.naturalWidth > 0 : false,
    size: img2 ? `${img2.naturalWidth}x${img2.naturalHeight}` : '',
    srcForImg: Boolean(img)
  };
});

// 2. ID3-обложка из скачанного файла
const site = await b.newPage();
await site.goto('http://127.0.0.1:8241/id3b.html', { waitUntil: 'networkidle2' });
await sleep(3000);
await art.reload({ waitUntil: 'domcontentloaded' });
await sleep(2200);

const id3 = await art.evaluate(async () => {
  const rows = [...document.querySelectorAll('.track')];
  const row = rows.find((r) => /id3b/i.test(r.textContent));
  if (!row) return { clicked: false, titles: rows.map((r) => r.textContent.trim().slice(0, 22)) };
  const btn = row.querySelector('[data-act="download"]');
  btn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 3000));
  const d = await chrome.storage.local.get(['captured_tracks']);
  const t = (d.captured_tracks || []).find((x) => x.url.includes('id3b'));
  const fresh = [...document.querySelectorAll('.track')].find((r) => /id3b/i.test(r.textContent));
  const img = fresh?.querySelector('img.art-img');
  return {
    clicked: Boolean(btn),
    artDataLen: (t?.artData || '').length,
    artDataKind: (t?.artData || '').slice(0, 16),
    loaded: img ? img.complete && img.naturalWidth > 0 : false,
    size: img ? `${img.naturalWidth}x${img.naturalHeight}` : '',
    hasArtClass: fresh?.querySelector('.track-art')?.classList.contains('has-art') || false
  };
});

console.log(JSON.stringify({ og, id3 }, null, 2));

await art.evaluate(() => {
  const rows = [...document.querySelectorAll('.track')];
  const withArt = rows.find((r) => r.querySelector('img.art-img'));
  withArt?.scrollIntoView({ block: 'center' });
});
await sleep(400);
await art.screenshot({ path: '/root/.hermes/cache/scratch/covers.png' });
await b.disconnect();
