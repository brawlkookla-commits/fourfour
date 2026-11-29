import puppeteer from 'puppeteer-core';
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const b=await puppeteer.connect({browserURL:'http://127.0.0.1:9222',defaultViewport:null});
const p=(await b.pages()).find(x=>x.url().includes('popup.html'));
await p.evaluate(()=>document.querySelector('.track')?.scrollIntoView({block:'center'}));
await sleep(1500);
const rows=await p.evaluate(()=>[...document.querySelectorAll('.track')].map(r=>{
  const img=r.querySelector('img.art-img');
  return {t:r.textContent.trim().slice(0,18), art:img?`${img.naturalWidth}x${img.naturalHeight}`:'—'};
}));
console.log(JSON.stringify(rows,null,1));
await b.disconnect();
