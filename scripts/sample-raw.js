// Sample pixels from a raw RGBA screencap: adb exec-out screencap > raw.bin
// usage: node sample-raw.js raw.bin [w h]
const fs = require('fs');
const file = process.argv[2];
const buf = fs.readFileSync(file);
const w = parseInt(process.argv[3] || '1080', 10);
const h = parseInt(process.argv[4] || '2400', 10);
const px = (x, y) => {
  const i = (y * w + x) * 4;
  return '#' + [buf[i], buf[i + 1], buf[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
};
const pts = {
  topleft: [5, 5],
  header: [Math.floor(w / 2), 120],
  searchbar: [Math.floor(w / 2), 210],
  mid: [Math.floor(w / 2), Math.floor(h / 2)],
  fab: [w - 80, h - 110],
  br: [w - 10, h - 10],
};
console.log('size', w, 'x', h);
for (const [k, [x, y]] of Object.entries(pts)) console.log(k, px(x, y));
