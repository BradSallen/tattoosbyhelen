/**
 * Step 2.2: Head-prioritized normal-aware QEM simplification via meshoptimizer.
 * Reads /tmp/statue_raw_welded.bin and writes /tmp/statue_qem_raw.bin.
 */

import fs from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';

const IN_PATH = process.argv[2] || '/tmp/statue_raw_welded.bin';
const OUT_PATH = process.argv[3] || '/tmp/statue_qem_raw.bin';
const TARGET_TRIS = 250_000;
const MIN_TRIS = 220_000;
const MAX_TRIS = 270_000;
const MIN_HEAD_TRIS = 60_000;

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function countHeadTris(positions, indices, yCut = 1.35) {
  let head = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const y0 = positions[indices[i] * 3 + 1];
    const y1 = positions[indices[i + 1] * 3 + 1];
    const y2 = positions[indices[i + 2] * 3 + 1];
    if ((y0 + y1 + y2) / 3 >= yCut) head++;
  }
  return head;
}

function compactIndexedMesh(positions, indices) {
  const vCount = positions.length / 3;
  const remap = new Int32Array(vCount).fill(-1);
  let next = 0;
  for (let i = 0; i < indices.length; i++) {
    const v = indices[i];
    if (remap[v] === -1) {
      remap[v] = next++;
    }
  }
  const outPos = new Float32Array(next * 3);
  for (let v = 0; v < vCount; v++) {
    const nv = remap[v];
    if (nv !== -1) {
      outPos[nv * 3] = positions[v * 3];
      outPos[nv * 3 + 1] = positions[v * 3 + 1];
      outPos[nv * 3 + 2] = positions[v * 3 + 2];
    }
  }
  const outIdx = new Uint32Array(indices.length);
  for (let i = 0; i < indices.length; i++) {
    outIdx[i] = remap[indices[i]];
  }
  return { positions: outPos, indices: outIdx, vertexCount: next };
}

async function main() {
  const t0 = performance.now();
  await MeshoptSimplifier.ready;

  const buf = fs.readFileSync(IN_PATH);
  const view = new Uint32Array(buf.buffer, buf.byteOffset, 2);
  const vertexCount = view[0];
  const indexCount = view[1];

  let offset = 8;
  const posBytes = vertexCount * 3 * 4;
  const normBytes = vertexCount * 3 * 4;
  const positions = new Float32Array(buf.buffer.slice(buf.byteOffset + offset, buf.byteOffset + offset + posBytes));
  offset += posBytes;
  const normals = new Float32Array(buf.buffer.slice(buf.byteOffset + offset, buf.byteOffset + offset + normBytes));
  offset += normBytes;
  const indices = new Uint32Array(buf.buffer.slice(buf.byteOffset + offset, buf.byteOffset + offset + indexCount * 4));

  console.log(`Loaded raw welded mesh: ${vertexCount.toLocaleString()} verts, ${(indexCount / 3).toLocaleString()} tris`);

  // Weight vertex normals smoothly upward so head, face, crown & hand receive high squared QEM error priority
  const weightedAttrs = new Float32Array(vertexCount * 3);
  for (let i = 0; i < vertexCount; i++) {
    const y = positions[i * 3 + 1];
    const w = 1.0 + 3.0 * smoothstep(1.18, 1.34, y);
    weightedAttrs[i * 3] = normals[i * 3] * w;
    weightedAttrs[i * 3 + 1] = normals[i * 3 + 1] * w;
    weightedAttrs[i * 3 + 2] = normals[i * 3 + 2] * w;
  }

  const targetIndexCount = TARGET_TRIS * 3;
  const attempts = [
    { targetError: 0.015, weight: 0.55 },
    { targetError: 0.025, weight: 0.55 },
    { targetError: 0.03, weight: 0.55 },
    { targetError: 0.03, weight: 0.35 },
    { targetError: 0.045, weight: 0.35 },
  ];

  let chosen = null;
  for (const cfg of attempts) {
    const [simpIdx, error] = MeshoptSimplifier.simplifyWithAttributes(
      indices,
      positions,
      3,
      weightedAttrs,
      3,
      [cfg.weight, cfg.weight, cfg.weight],
      null,
      targetIndexCount,
      cfg.targetError,
    );
    const tris = simpIdx.length / 3;
    const headTris = countHeadTris(positions, simpIdx, 1.35);
    console.log(
      `Attempt (targetError=${cfg.targetError}, attrW=${cfg.weight}): ${tris.toLocaleString()} tris, head(y>=1.35)=${headTris.toLocaleString()} tris, error=${error.toFixed(6)}`,
    );
    if (!chosen || (tris >= MIN_TRIS && tris <= MAX_TRIS && headTris > chosen.headTris)) {
      chosen = { simpIdx, error, tris, headTris, cfg };
    }
    if (tris >= MIN_TRIS && tris <= MAX_TRIS && headTris >= MIN_HEAD_TRIS) {
      break;
    }
  }

  if (!chosen) throw new Error('No simplification result produced');

  const compact = compactIndexedMesh(positions, chosen.simpIdx);
  const finalTris = compact.indices.length / 3;
  const finalHeadTris = countHeadTris(compact.positions, compact.indices, 1.35);

  console.log(
    `Selected QEM mesh: ${compact.vertexCount.toLocaleString()} verts, ${finalTris.toLocaleString()} tris, head(y>=1.35)=${finalHeadTris.toLocaleString()} tris, error=${chosen.error.toFixed(6)}`,
  );

  if (finalTris < MIN_TRIS || finalTris > MAX_TRIS) {
    console.warn(`WARNING: Triangle count ${finalTris} outside [${MIN_TRIS}, ${MAX_TRIS}]`);
  }
  if (finalHeadTris < MIN_HEAD_TRIS) {
    console.warn(`WARNING: Head triangle count ${finalHeadTris} below ${MIN_HEAD_TRIS}`);
  }

  const outHeader = new Uint32Array([compact.vertexCount, compact.indices.length]);
  const outBuf = Buffer.concat([
    Buffer.from(outHeader.buffer),
    Buffer.from(compact.positions.buffer),
    Buffer.from(compact.indices.buffer),
  ]);
  fs.writeFileSync(OUT_PATH, outBuf);
  console.log(`Wrote ${OUT_PATH} (${(outBuf.byteLength / (1024 * 1024)).toFixed(2)} MB) in ${((performance.now() - t0) / 1000).toFixed(2)}s`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
