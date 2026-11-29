import { readId3Cover } from '../src/services/CoverArt.js';
import { readFile } from 'node:fs/promises';

const buf = await readFile('/root/.hermes/cache/scratch/site/id3.mp3');
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);

const pic = readId3Cover(ab);
const bytes = pic ? new Uint8Array(await pic.arrayBuffer()) : null;

const jpegSig = bytes && bytes[0] === 0xff && bytes[1] === 0xd8;
const results = [];

results.push(['ID3: обложка найдена', Boolean(pic)]);
results.push(['ID3: mime image/*', /^image\//.test(pic?.type || '')]);
results.push(['ID3: размер > 10 КБ', (pic?.size || 0) > 10240]);
results.push(['ID3: валидный JPEG', Boolean(jpegSig)]);

// файл без ID3 не должен давать ложных срабатываний
const plain = await readFile('/root/.hermes/cache/scratch/site/live.mp3');
const plainAb = plain.buffer.slice(plain.byteOffset, plain.byteOffset + plain.byteLength);
results.push(['Без ID3 → null', readId3Cover(plainAb) === null]);

let failed = 0;
for (const [name, ok] of results) {
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
}
console.log(`\n${results.length - failed}/${results.length} ok, cover=${pic?.size || 0} b, ${pic?.type}`);
process.exit(failed ? 1 : 0);
