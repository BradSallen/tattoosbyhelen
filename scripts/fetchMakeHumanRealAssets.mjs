import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT_DIR = '/tmp/mh_real';

const PACKS = [
  {
    url: 'https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip',
    prefixes: [
      'skins/young_caucasian_female/',
      'skins/young_caucasian_female2/',
      'hair/ponytail01/',
      'hair/short04/',
      'eyebrows/eyebrow002/',
      'eyebrows/eyebrow004/',
      'eyelashes/eyelashes01/',
      'eyelashes/eyelashes02/',
      'clothes/female_sportsuit01/',
    ],
  },
  {
    url: 'https://files.makehumancommunity.org/asset_packs/underwear02/underwear02_cc0.zip',
    prefixes: [
      'punkduck_sport_bra/',
      'elvs_crude_bootyshorts/',
      'punkduck_sport_briefs/',
    ],
  },
  {
    url: 'https://files.makehumancommunity.org/asset_packs/hair01/hair01_cc0.zip',
    prefixes: [
      'rehmanpolanski_hair_bun_brown/',
      'elvs_reverse_french_braid_bun/',
      'toigo_inverted_bob/',
      'toigo_inverted_bob_with_bangs/',
    ],
  },
  {
    url: 'https://files.makehumancommunity.org/asset_packs/skins01/skins01_cc0.zip',
    prefixes: [
      'skins/nyloseth_zoeyskin/',
      'skins/toigo_light_skin_female_freckles/',
      'skins/toigo_light_skin_with_natural_makeup/',
      'skins/callharvey3d_midtoned_female/',
    ],
  },
  {
    url: 'https://files.makehumancommunity.org/asset_packs/skins02/skins02_cc0.zip',
    prefixes: [
      'skins/mindfront_aksel_skin/',
    ],
  },
  {
    url: 'https://files.makehumancommunity.org/asset_packs/eyebrows01/eyebrows01_cc0.zip',
    prefixes: [
      'mindfront_eyebrows_01/',
      'mindfront_eyebrows_04/',
      'mindfront_eyebrows_06/',
    ],
  },
  {
    url: 'https://files.makehumancommunity.org/asset_packs/faceunits01/faceunits01.zip',
    prefixes: ['faceunits/'],
  },
];

const GITHUB_EXTRAS = [
  {
    url: 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/eyes/materials/brown_eye.png',
    out: 'eyes/brown_eye.png',
  },
  {
    url: 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/eyes/high-poly/high-poly.obj',
    out: 'eyes/high-poly.obj',
  },
  {
    url: 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/eyes/high-poly/high-poly.mhclo',
    out: 'eyes/high-poly.mhclo',
  },
  {
    url: 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/targets/forehead/forehead-scale-vert-decr.target',
    out: 'face_targets/forehead-scale-vert-decr.target',
  },
  {
    url: 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/targets/cheek/l-cheek-bones-incr.target',
    out: 'face_targets/l-cheek-bones-incr.target',
  },
  {
    url: 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/targets/cheek/r-cheek-bones-incr.target',
    out: 'face_targets/r-cheek-bones-incr.target',
  },
  {
    url: 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/targets/nose/nose-width2-decr.target',
    out: 'face_targets/nose-width2-decr.target',
  },
  {
    url: 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/targets/nose/nose-point-up.target',
    out: 'face_targets/nose-point-up.target',
  },
  {
    url: 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/targets/mouth/mouth-lowerlip-volume-incr.target',
    out: 'face_targets/mouth-lowerlip-volume-incr.target',
  },
  {
    url: 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/targets/mouth/mouth-upperlip-volume-incr.target',
    out: 'face_targets/mouth-upperlip-volume-incr.target',
  },
  {
    url: 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/targets/mouth/mouth-cupidsbow-incr.target',
    out: 'face_targets/mouth-cupidsbow-incr.target',
  },
  {
    url: 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/targets/chin/chin-width-decr.target',
    out: 'face_targets/chin-width-decr.target',
  },
  {
    url: 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/targets/chin/chin-height-decr.target',
    out: 'face_targets/chin-height-decr.target',
  },
  {
    url: 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/targets/eyes/l-eye-corner2-up.target',
    out: 'face_targets/l-eye-corner2-up.target',
  },
  {
    url: 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/targets/eyes/r-eye-corner2-up.target',
    out: 'face_targets/r-eye-corner2-up.target',
  },
  {
    url: 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/targets/eyes/l-eye-scale-incr.target',
    out: 'face_targets/l-eye-scale-incr.target',
  },
  {
    url: 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/targets/eyes/r-eye-scale-incr.target',
    out: 'face_targets/r-eye-scale-incr.target',
  },
];

async function fetchRange(url, start, end) {
  const res = await fetch(url, { headers: { Range: `bytes=${start}-${end}` } });
  if (!res.ok && res.status !== 206) {
    throw new Error(`Range ${start}-${end} on ${url} failed: HTTP ${res.status}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

async function fetchPackEntries(pack) {
  const head = await fetch(pack.url, { method: 'HEAD' });
  if (!head.ok) {
    console.warn(`SKIP ${pack.url} (HTTP ${head.status})`);
    return;
  }
  const total = Number(head.headers.get('content-length'));
  const tailSize = Math.min(total, 512 * 1024);
  const tail = await fetchRange(pack.url, total - tailSize, total - 1);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error(`EOCD not found in ${pack.url}`);
  const cdSize = tail.readUInt32LE(eocd + 12);
  const cdOffset = tail.readUInt32LE(eocd + 16);
  const cdBuf =
    cdOffset >= total - tailSize
      ? tail.subarray(cdOffset - (total - tailSize), cdOffset - (total - tailSize) + cdSize)
      : await fetchRange(pack.url, cdOffset, cdOffset + cdSize - 1);

  const entries = [];
  let p = 0;
  while (p < cdBuf.length) {
    if (cdBuf.readUInt32LE(p) !== 0x02014b50) break;
    const method = cdBuf.readUInt16LE(p + 10);
    const compSize = cdBuf.readUInt32LE(p + 20);
    const uncompSize = cdBuf.readUInt32LE(p + 24);
    const nameLen = cdBuf.readUInt16LE(p + 28);
    const extraLen = cdBuf.readUInt16LE(p + 30);
    const commLen = cdBuf.readUInt16LE(p + 32);
    const localOff = cdBuf.readUInt32LE(p + 42);
    const name = cdBuf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    entries.push({ name, method, compSize, uncompSize, localOff });
    p += 46 + nameLen + extraLen + commLen;
  }

  const wanted = entries.filter(
    (e) => !e.name.endsWith('/') && pack.prefixes.some((pref) => e.name.includes(pref)),
  );
  console.log(`\nPack ${path.basename(pack.url)}: ${wanted.length} wanted files (${(wanted.reduce((s, e) => s + e.compSize, 0) / 1024 / 1024).toFixed(2)} MB)`);

  for (let i = 0; i < wanted.length; i += 6) {
    const batch = wanted.slice(i, i + 6);
    await Promise.all(
      batch.map(async (e) => {
        let rel = e.name;
        for (const pref of pack.prefixes) {
          const idx = e.name.indexOf(pref);
          if (idx >= 0) {
            rel = e.name.slice(idx);
            break;
          }
        }
        const dest = path.join(OUT_DIR, rel);
        if (fs.existsSync(dest) && fs.statSync(dest).size === e.uncompSize) {
          return;
        }
        const raw = await fetchRange(
          pack.url,
          e.localOff,
          Math.min(total - 1, e.localOff + 30 + e.name.length + 256 + e.compSize),
        );
        if (raw.readUInt32LE(0) !== 0x04034b50) {
          throw new Error(`Invalid local header for ${e.name}`);
        }
        const lnLen = raw.readUInt16LE(26);
        const leLen = raw.readUInt16LE(28);
        const dataStart = 30 + lnLen + leLen;
        const comp = raw.subarray(dataStart, dataStart + e.compSize);
        const outBuf = e.method === 0 ? comp : zlib.inflateRawSync(comp);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, outBuf);
        console.log(`  [fetched] ${rel} (${(outBuf.length / 1024).toFixed(1)} KB)`);
      }),
    );
  }
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const pack of PACKS) {
    await fetchPackEntries(pack);
  }
  for (const item of GITHUB_EXTRAS) {
    const dest = path.join(OUT_DIR, item.out);
    if (fs.existsSync(dest) && fs.statSync(dest).size > 100) continue;
    const r = await fetch(item.url);
    if (!r.ok) throw new Error(`Failed ${item.url}: ${r.status}`);
    const b = Buffer.from(await r.arrayBuffer());
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, b);
    console.log(`  [fetched] ${item.out} (${(b.length / 1024).toFixed(1)} KB)`);
  }
  console.log('All CC0 MakeHuman assets ready in /tmp/mh_real!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
