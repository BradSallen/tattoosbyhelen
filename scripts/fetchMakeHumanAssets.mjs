/**
 * Step 1: Download official CC0 MakeHuman (hm08) base mesh, skeleton, skin weights,
 * and female morph targets into /tmp/mh_assets/.
 */

import fs from 'node:fs';
import path from 'node:path';

const BASE_URL = 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data';
const OUT_DIR = '/tmp/mh_assets';

const ASSETS = [
  '3dobjs/base.obj',
  'rigs/default.mhskel',
  'rigs/default_weights.mhw',
  'targets/macrodetails/universal-female-young-averagemuscle-averageweight.target',
  'targets/macrodetails/caucasian-female-young.target',
  'targets/macrodetails/proportions/female-young-averagemuscle-averageweight-idealproportions.target',
  'targets/bodyshapes/bodyshapes-elvs-fem-neat-hourglass.target',
  'targets/head/head-oval.target',
  'targets/mouth/mouth-angles-up.target',
];

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const rel of ASSETS) {
    const dest = path.join(OUT_DIR, path.basename(rel));
    if (fs.existsSync(dest) && fs.statSync(dest).size > 100) {
      console.log(`CACHED ${path.basename(rel)} (${(fs.statSync(dest).size / 1024).toFixed(1)} KB)`);
      continue;
    }
    const url = `${BASE_URL}/${rel}`;
    const res = await fetch(url, { headers: { 'User-Agent': 'node' } });
    if (!res.ok) {
      throw new Error(`Failed to download ${url}: HTTP ${res.status}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength < 100) {
      throw new Error(`Downloaded file too small: ${url} (${buf.byteLength} bytes)`);
    }
    fs.writeFileSync(dest, buf);
    console.log(`DOWNLOADED ${path.basename(rel)} (${(buf.byteLength / 1024).toFixed(1)} KB)`);
  }
  console.log('All MakeHuman CC0 assets ready in', OUT_DIR);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
