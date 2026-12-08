// Coarse ASCII map of a raw RGBA screencap (16-byte header skipped)
// usage: node rawmap.js raw.bin w h [step]
const fs = require('fs');
const [file, w, h, step] = [process.argv[2], +process.argv[3], +process.argv[4], +(process.argv[5] || 60)];
const buf = fs.readFileSync(file);
const px = (x, y) => {
  const i = 16 + (y * w + x) * 4;
  const r = buf[i], g = buf[i + 1], b = buf[i + 2];
  if (r > 245 && g > 245 && b > 245) return '.'; // white
  if (r < 30 && g < 30 && b < 30) return '#'; // black
  if (Math.abs(r - 0xef) < 12 && Math.abs(g - 0xef) < 12 && Math.abs(b - 0xf1) < 12) return 'g'; // search gray
  if (b > 180 && b > r + 40 && g > 100) return 'B'; // blue accent
  if (r > 200 && g < 100 && b < 100) return 'R'; // red
  const lum = (r + g + b) / 3;
  return lum > 200 ? '-' : lum > 120 ? '+' : lum > 60 ? '*' : '#';
};
console.log('   ' + Array.from({ length: Math.ceil(w / step) }, (_, i) => String((i * step) % 1000).padStart(3, ' ')).join(''));
for (let y = 0; y < h; y += step) {
  let row = '';
  for (let x = 0; x < w; x += step) row += px(x, y);
  console.log(String(y).padStart(4) + ' ' + row);
}
