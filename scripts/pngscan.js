// Scan a PNG region for pixels close to a target color
// usage: node pngscan.js file.png x0,y0,x1,y1 targetHex
const fs = require('fs');
const zlib = require('zlib');
const file = process.argv[2];
const [x0, y0, x1, y1] = process.argv.slice(3, 7).map(Number);
const target = process.argv[7].replace('#', '');
const buf = fs.readFileSync(file);
let pos = 8, w, h, colorType; const idat = [];
while (pos < buf.length) {
  const len = buf.readUInt32BE(pos); const type = buf.toString('ascii', pos + 4, pos + 8);
  const data = buf.slice(pos + 8, pos + 8 + len);
  if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); colorType = data[9]; }
  if (type === 'IDAT') idat.push(data);
  pos += 12 + len;
}
const raw = zlib.inflateSync(Buffer.concat(idat));
const ch = colorType === 6 ? 4 : 3; const stride = w * ch;
const out = Buffer.alloc(h * stride); let prev = Buffer.alloc(stride);
for (let y = 0; y < h; y++) {
  const f = raw[y * (stride + 1)]; const row = raw.slice(y * (stride + 1) + 1, (y + 1) * (stride + 1));
  const cur = Buffer.alloc(stride);
  for (let x = 0; x < stride; x++) {
    const a = x >= ch ? cur[x - ch] : 0, b = prev[x], c = x >= ch ? prev[x - ch] : 0; let v = row[x];
    if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
    else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
    cur[x] = v & 0xff;
  }
  cur.copy(out, y * stride); prev = cur;
}
const tr = parseInt(target.slice(0, 2), 16), tg = parseInt(target.slice(2, 4), 16), tb = parseInt(target.slice(4, 6), 16);
let count = 0, minX = 1e9, minY = 1e9, maxX = -1, maxY = -1;
for (let y = y0; y < Math.min(y1, h); y++) for (let x = x0; x < Math.min(x1, w); x++) {
  const i = y * stride + x * ch; const r = out[i], g = out[i + 1], b = out[i + 2];
  if (Math.abs(r - tr) < 40 && Math.abs(g - tg) < 40 && Math.abs(b - tb) < 40) {
    count++; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
}
console.log(`target #${target}: ${count} px`, count ? `bbox [${minX},${minY}][${maxX},${maxY}]` : '');
