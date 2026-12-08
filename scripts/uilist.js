// List text nodes with bounds from a uiautomator dump
const fs = require('fs');
const xml = fs.readFileSync(process.argv[2], 'utf8');
const re = /<node[^>]*>/g;
let m;
while ((m = re.exec(xml))) {
  const tag = m[0];
  const text = (tag.match(/text="([^"]*)"/) || [])[1] || '';
  const cd = (tag.match(/content-desc="([^"]*)"/) || [])[1] || '';
  const bounds = (tag.match(/bounds="([^"]*)"/) || [])[1] || '';
  const label = text || cd;
  if (label) console.log(label.padEnd(28), bounds);
}
