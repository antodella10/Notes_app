#!/usr/bin/env node
// Genera le icone PNG di apps/mobile/assets/ senza dipendenze esterne:
// scrive i chunk PNG a mano (IHDR/IDAT/IEND) comprimendo con zlib di Node.
// Sfondo #3b7ded con una "N" stilizzata bianca disegnata pixel per pixel
// (font bitmap 5x7 scalato).
//
// Uso: node scripts/generate-icons.mjs
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'apps', 'mobile', 'assets');

const BG = [0x3b, 0x7d, 0xed, 0xff]; // #3b7ded
const FG = [0xff, 0xff, 0xff, 0xff]; // bianco

// font bitmap 5x7 della "N"
const N_FONT = [
  'X...X',
  'XX..X',
  'XX..X',
  'X.X.X',
  'X..XX',
  'X..XX',
  'X...X',
];

function crc32(buf) {
  let table = crc32.table;
  if (!table) {
    table = crc32.table = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

/** Scrive un PNG RGBA 8-bit. pixels: Uint8Array width*height*4. */
function writePng(file, width, height, pixels) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    Buffer.from(pixels.buffer, y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  fs.writeFileSync(file, Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]));
  console.log('  scritto', path.relative(root, file), `${width}x${height}`);
}

/** Canvas RGBA w*h riempito di bg + "N" bianca centrata (scala = frazione di min(w,h)). */
function makeCanvas(w, h, nFraction) {
  const px = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) px.set(BG, i * 4);
  const cell = Math.max(1, Math.floor((Math.min(w, h) * nFraction) / 7)); // 7 righe del font
  const gw = 5 * cell;
  const gh = 7 * cell;
  const ox = Math.floor((w - gw) / 2);
  const oy = Math.floor((h - gh) / 2);
  for (let row = 0; row < 7; row++) {
    for (let col = 0; col < 5; col++) {
      if (N_FONT[row][col] !== 'X') continue;
      for (let dy = 0; dy < cell; dy++) {
        for (let dx = 0; dx < cell; dx++) {
          const x = ox + col * cell + dx;
          const y = oy + row * cell + dy;
          if (x >= 0 && x < w && y >= 0 && y < h) px.set(FG, (y * w + x) * 4);
        }
      }
    }
  }
  return px;
}

fs.mkdirSync(outDir, { recursive: true });
console.log('Generazione icone in', path.relative(root, outDir));
writePng(path.join(outDir, 'icon.png'), 1024, 1024, makeCanvas(1024, 1024, 0.62));
writePng(path.join(outDir, 'adaptive-icon.png'), 1024, 1024, makeCanvas(1024, 1024, 0.62));
writePng(path.join(outDir, 'splash.png'), 1284, 2778, makeCanvas(1284, 2778, 0.34));
writePng(path.join(outDir, 'favicon.png'), 48, 48, makeCanvas(48, 48, 0.66));
console.log('Fatto.');
