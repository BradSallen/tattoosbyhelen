/**
 * Step 2.4: Quantize & Meshopt-encode /tmp/statue_qem_final.bin into compact TBH3 format
 * at public/models/alabaster-figure.bin, and self-test decoding against Three.js's
 * bundled MeshoptDecoder (0.18).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptEncoder } from 'meshoptimizer';
import { MeshoptDecoder } from '../node_modules/three/examples/jsm/libs/meshopt_decoder.module.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const IN_PATH = process.argv[2] || '/tmp/statue_qem_final.bin';
const OUT_PATH = process.argv[3] || path.join(ROOT, 'public/models/alabaster-figure.bin');

const TBH3_MAGIC = 0x54424833; // "TBH3"
const FLAG_MESHOPT_VERTS = 1 << 0;
const FLAG_MESHOPT_INDICES = 1 << 1;
const VERTEX_STRIDE = 16; // 3*int16 pos + 3*int16 norm + 4*uint8 srgb

function clampInt16(val) {
  const r = Math.round(val);
  return r < -32767 ? -32767 : r > 32767 ? 32767 : r;
}

function buffersEqual(a, b) {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function trianglesCyclicEqual(orig, decoded) {
  if (orig.length !== decoded.length) return false;
  for (let t = 0; t < orig.length; t += 3) {
    const a = orig[t], b = orig[t + 1], c = orig[t + 2];
    const x = decoded[t], y = decoded[t + 1], z = decoded[t + 2];
    const ok =
      (a === x && b === y && c === z) ||
      (a === y && b === z && c === x) ||
      (a === z && b === x && c === y);
    if (!ok) return false;
  }
  return true;
}

async function main() {
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);

  const raw = fs.readFileSync(IN_PATH);
  const base = raw.byteOffset;
  const hU32 = new Uint32Array(raw.buffer, base, 2);
  const vertexCount = hU32[0];
  const indexCount = hU32[1];

  let off = 8;
  const bmin = new Float32Array(raw.buffer.slice(base + off, base + off + 12));
  off += 12;
  const bmax = new Float32Array(raw.buffer.slice(base + off, base + off + 12));
  off += 12;

  const posBytes = vertexCount * 3 * 4;
  const normBytes = vertexCount * 3 * 4;
  const colBytes = vertexCount * 3;

  const positions = new Float32Array(raw.buffer.slice(base + off, base + off + posBytes));
  off += posBytes;
  const normals = new Float32Array(raw.buffer.slice(base + off, base + off + normBytes));
  off += normBytes;
  const srgbColors = new Uint8Array(raw.buffer.slice(base + off, base + off + colBytes));
  off += colBytes;
  let indices = new Uint32Array(raw.buffer.slice(base + off, base + off + indexCount * 4));

  console.log(`Encoding TBH3: ${vertexCount.toLocaleString()} verts, ${(indexCount / 3).toLocaleString()} tris`);

  // Pack interleaved 16-byte vertex buffer
  const rawVerts = new Uint8Array(vertexCount * VERTEX_STRIDE);
  const rawVertView = new DataView(rawVerts.buffer);

  const spanX = Math.max(bmax[0] - bmin[0], 1e-6);
  const spanY = Math.max(bmax[1] - bmin[1], 1e-6);
  const spanZ = Math.max(bmax[2] - bmin[2], 1e-6);

  for (let i = 0; i < vertexCount; i++) {
    const px = positions[i * 3];
    const py = positions[i * 3 + 1];
    const pz = positions[i * 3 + 2];

    const qx = clampInt16(((px - bmin[0]) / spanX) * 65534 - 32767);
    const qy = clampInt16(((py - bmin[1]) / spanY) * 65534 - 32767);
    const qz = clampInt16(((pz - bmin[2]) / spanZ) * 65534 - 32767);

    const nx = clampInt16(normals[i * 3] * 32767);
    const ny = clampInt16(normals[i * 3 + 1] * 32767);
    const nz = clampInt16(normals[i * 3 + 2] * 32767);

    const o = i * VERTEX_STRIDE;
    rawVertView.setInt16(o + 0, qx, true);
    rawVertView.setInt16(o + 2, qy, true);
    rawVertView.setInt16(o + 4, qz, true);
    rawVertView.setInt16(o + 6, nx, true);
    rawVertView.setInt16(o + 8, ny, true);
    rawVertView.setInt16(o + 10, nz, true);
    rawVerts[o + 12] = srgbColors[i * 3];
    rawVerts[o + 13] = srgbColors[i * 3 + 1];
    rawVerts[o + 14] = srgbColors[i * 3 + 2];
    rawVerts[o + 15] = 255;
  }

  // Reorder mesh for optimal cache & compression ratio if exported
  let packedVerts = rawVerts;
  let finalVertexCount = vertexCount;
  if (typeof MeshoptEncoder.reorderMesh === 'function') {
    const [remap, unique] = MeshoptEncoder.reorderMesh(indices, true, true);
    finalVertexCount = unique;
    const reordered = new Uint8Array(unique * VERTEX_STRIDE);
    const missing = 0xffffffff;
    for (let oldIdx = 0; oldIdx < vertexCount; oldIdx++) {
      const newIdx = remap[oldIdx];
      if (newIdx !== missing && newIdx < unique) {
        reordered.set(
          rawVerts.subarray(oldIdx * VERTEX_STRIDE, (oldIdx + 1) * VERTEX_STRIDE),
          newIdx * VERTEX_STRIDE,
        );
      }
    }
    packedVerts = reordered;
    console.log(`Reordered mesh: ${vertexCount.toLocaleString()} -> ${unique.toLocaleString()} unique verts`);
  }

  const indexBytes = new Uint8Array(indices.buffer, indices.byteOffset, indices.byteLength);

  // Try version 0 first for compatibility with Three.js 0.174.0 bundled MeshoptDecoder (0.18),
  // then fall back to default encodeVertexBuffer if v0 is rejected, then uncompressed if incompatible.
  let flags = 0;
  let vertPayload = packedVerts;
  let idxPayload = indexBytes;

  const vertCandidates = [
    {
      label: 'v0 level 2',
      fn: () => MeshoptEncoder.encodeVertexBufferLevel(packedVerts, finalVertexCount, VERTEX_STRIDE, 2, 0),
    },
    {
      label: 'default encodeVertexBuffer',
      fn: () => MeshoptEncoder.encodeVertexBuffer(packedVerts, finalVertexCount, VERTEX_STRIDE),
    },
  ];

  for (const cand of vertCandidates) {
    try {
      const enc = cand.fn();
      const testOut = new Uint8Array(finalVertexCount * VERTEX_STRIDE);
      MeshoptDecoder.decodeVertexBuffer(testOut, finalVertexCount, VERTEX_STRIDE, enc);
      if (buffersEqual(testOut, packedVerts)) {
        vertPayload = enc;
        flags |= FLAG_MESHOPT_VERTS;
        console.log(
          `Vertex Meshopt (${cand.label}) OK: ${(packedVerts.byteLength / 1024 / 1024).toFixed(2)} MB -> ${(enc.byteLength / 1024 / 1024).toFixed(2)} MB (byte-exact verified!)`,
        );
        break;
      } else {
        console.warn(`Vertex Meshopt (${cand.label}) decoded mismatch — skipping`);
      }
    } catch (err) {
      console.warn(`Vertex Meshopt (${cand.label}) incompatible with Three.js 0.174 decoder: ${err.message}`);
    }
  }

  if ((flags & FLAG_MESHOPT_VERTS) === 0) {
    console.warn('Storing uncompressed quantized 16-byte vertex records for 100% decoder compatibility');
  }

  try {
    const encIdx = MeshoptEncoder.encodeIndexBuffer(indexBytes, indices.length, 4);
    const testIdx = new Uint8Array(indices.byteLength);
    MeshoptDecoder.decodeIndexBuffer(testIdx, indices.length, 4, encIdx);
    const decU32 = new Uint32Array(testIdx.buffer, testIdx.byteOffset, indices.length);
    if (trianglesCyclicEqual(indices, decU32)) {
      idxPayload = encIdx;
      flags |= FLAG_MESHOPT_INDICES;
      console.log(
        `Index Meshopt OK: ${(indexBytes.byteLength / 1024 / 1024).toFixed(2)} MB -> ${(encIdx.byteLength / 1024 / 1024).toFixed(2)} MB (winding-exact verified!)`,
      );
    } else {
      console.warn('Index Meshopt decoded mismatch — storing raw Uint32 indices');
    }
  } catch (err) {
    console.warn(`Index Meshopt incompatible with Three.js 0.174 decoder: ${err.message}`);
  }

  // 48-byte TBH3 header: 6 uint32 + 3 float32 bmin + 3 float32 bmax
  const headerBuf = new ArrayBuffer(48);
  const hv = new DataView(headerBuf);
  hv.setUint32(0, TBH3_MAGIC, true);
  hv.setUint32(4, flags, true);
  hv.setUint32(8, finalVertexCount, true);
  hv.setUint32(12, indices.length, true);
  hv.setUint32(16, vertPayload.byteLength, true);
  hv.setUint32(20, idxPayload.byteLength, true);
  hv.setFloat32(24, bmin[0], true);
  hv.setFloat32(28, bmin[1], true);
  hv.setFloat32(32, bmin[2], true);
  hv.setFloat32(36, bmax[0], true);
  hv.setFloat32(40, bmax[1], true);
  hv.setFloat32(44, bmax[2], true);

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  const outBuf = Buffer.concat([
    Buffer.from(headerBuf),
    Buffer.from(vertPayload.buffer, vertPayload.byteOffset, vertPayload.byteLength),
    Buffer.from(idxPayload.buffer, idxPayload.byteOffset, idxPayload.byteLength),
  ]);
  fs.writeFileSync(OUT_PATH, outBuf);

  const mb = outBuf.byteLength / (1024 * 1024);
  console.log(`Wrote ${OUT_PATH}: ${mb.toFixed(2)} MB (${outBuf.byteLength.toLocaleString()} bytes), flags=${flags}`);
  if (mb >= 5.5) {
    console.warn(`WARNING: Output file ${mb.toFixed(2)} MB exceeds 5.5 MB target!`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
