/**
 * Обложки треков: чтение картинки из ID3v2 (APIC) и blob → data URL.
 * Работает офлайн, без внешних библиотек.
 */

function synchsafe(bytes, offset) {
  return ((bytes[offset] & 0x7f) << 21) | ((bytes[offset + 1] & 0x7f) << 14) |
    ((bytes[offset + 2] & 0x7f) << 7) | (bytes[offset + 3] & 0x7f);
}

/** Достаёт встроенную обложку из mp3 (ID3v2.2–2.4). Возвращает Blob или null. */
export function readId3Cover(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  if (bytes.length < 10) return null;
  if (bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return null; // "ID3"

  const major = bytes[3];
  if (major < 2 || major > 4) return null;

  const tagSize = synchsafe(bytes, 6);
  const end = Math.min(bytes.length, 10 + tagSize);
  const idLen = major === 2 ? 3 : 4;
  const headerLen = major === 2 ? 6 : 10;
  let p = 10;

  while (p + headerLen <= end) {
    const id = String.fromCharCode(...bytes.subarray(p, p + idLen));
    if (!/^[A-Z0-9]{3,4}$/.test(id)) break;

    let size;
    if (major === 2) size = (bytes[p + 3] << 16) | (bytes[p + 4] << 8) | bytes[p + 5];
    else if (major === 4) size = synchsafe(bytes, p + 4);
    else size = ((bytes[p + 4] << 24) | (bytes[p + 5] << 16) | (bytes[p + 6] << 8) | bytes[p + 7]) >>> 0;

    const bodyStart = p + headerLen;
    if (size <= 0 || bodyStart + size > end) break;

    if (id === 'APIC' || id === 'PIC') {
      const picture = _readApic(bytes, bodyStart, bodyStart + size, major === 2);
      if (picture) return picture;
    }

    p = bodyStart + size;
  }

  return null;
}

function _readApic(bytes, start, end, v22) {
  let q = start;
  const encoding = bytes[q++];
  let mime = '';

  if (v22) {
    const fmt = String.fromCharCode(bytes[q], bytes[q + 1], bytes[q + 2]).toLowerCase();
    q += 3;
    mime = fmt === 'jpg' ? 'image/jpeg' : `image/${fmt || 'jpeg'}`;
  } else {
    while (q < end && bytes[q] !== 0) mime += String.fromCharCode(bytes[q++]);
    q += 1;
    if (!mime) mime = 'image/jpeg';
  }

  q += 1; // тип картинки (front cover и т.п.)

  // описание: UTF-16 (с BOM) или однобайтовая строка
  if (encoding === 1 || encoding === 2) {
    while (q + 1 < end && !(bytes[q] === 0 && bytes[q + 1] === 0)) q += 2;
    q += 2;
  } else {
    while (q < end && bytes[q] !== 0) q += 1;
    q += 1;
  }

  const data = bytes.subarray(q, end);
  if (data.length < 1024) return null;
  return new Blob([data], { type: mime.startsWith('image/') ? mime : 'image/jpeg' });
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('read failed'));
    reader.readAsDataURL(blob);
  });
}

/** Обложка из файла: null, если её нет или она слишком тяжёлая для хранилища. */
export async function coverFromAudioBlob(blob, limitBytes = 400 * 1024) {
  try {
    const head = await blob.slice(0, Math.min(blob.size, 2 * 1024 * 1024)).arrayBuffer();
    const pic = readId3Cover(head);
    if (!pic || pic.size > limitBytes) return null;
    const url = await blobToDataUrl(pic);
    return url.length > 360000 ? null : url;
  } catch {
    return null;
  }
}
