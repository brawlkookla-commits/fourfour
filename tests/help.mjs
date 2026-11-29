import puppeteer from 'puppeteer-core';
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const b=await puppeteer.connect({browserURL:'http://127.0.0.1:9222',defaultViewport:null});
const p=await b.newPage();
await p.setViewport({width:420,height:600,deviceScaleFactor:2});
await p.goto('chrome-extension://kihbcdafibafoejjnbdicjnjgilehmej/src/popup/popup.html');
await sleep(1500);
await p.keyboard.press('?');
await sleep(700);
const info=await p.evaluate(()=>{
  const m=document.querySelector('.modal'), body=document.querySelector('.modal-body');
  return {h:m.getBoundingClientRect().height, scroll:body.scrollHeight, client:body.clientHeight, rows:[...document.querySelectorAll('.kbd-key')].map(k=>k.textContent)};
});
console.log(JSON.stringify(info));
await p.screenshot({path:'/root/.hermes/cache/scratch/hotkeys2.png'});
await b.disconnect();
