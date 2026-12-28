import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { edgeTable, triTable } from 'three/examples/jsm/objects/MarchingCubes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const BIN_OUT = path.join(ROOT, 'public/models/alabaster-figure.bin');
const META_OUT = path.join(ROOT, 'src/three/sculptureMeta.json');

// ========================
// ANALYTICAL SDF PRIMITIVES
// ========================
function smin(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0.0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function smax(a, b, k) {
  return -smin(-a, -b, k);
}

function sdEllipsoid(px, py, pz, cx, cy, cz, rx, ry, rz) {
  const dx = (px - cx) / rx;
  const dy = (py - cy) / ry;
  const dz = (pz - cz) / rz;
  const k0 = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (k0 < 1e-8) return -Math.min(rx, ry, rz);
  const k1 = Math.sqrt((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) + (dz * dz) / (rz * rz));
  return (k0 * (k0 - 1.0)) / Math.max(k1, 1e-8);
}

function sdRoundCone(px, py, pz, ax, ay, az, bx, by, bz, r1, r2) {
  const bax = bx - ax;
  const bay = by - ay;
  const baz = bz - az;
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = r1 - r2;
  const a2 = l2 - rr * rr;
  const il2 = 1.0 / l2;

  const pax = px - ax;
  const pay = py - ay;
  const paz = pz - az;

  const y = pax * bax + pay * bay + paz * baz;
  const z = y - l2;

  const xox = pax * l2 - bax * y;
  const xoy = pay * l2 - bay * y;
  const xoz = paz * l2 - baz * y;
  const x2 = xox * xox + xoy * xoy + xoz * xoz;
  const y2 = y * y * l2;
  const z2 = z * z * l2;

  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(z) * a2 * z2 > k) {
    return Math.sqrt(x2 + z2) * il2 - r2;
  }
  if (Math.sign(y) * a2 * y2 < k) {
    return Math.sqrt(x2 + y2) * il2 - r1;
  }
  return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
}

function sdRotatedEllipsoid(px, py, pz, cx, cy, cz, rx, ry, rz, yaw, pitch, roll) {
  let x = px - cx;
  let y = py - cy;
  let z = pz - cz;
  if (yaw) {
    const c = Math.cos(-yaw), s = Math.sin(-yaw);
    const nx = x * c + z * s;
    const nz = -x * s + z * c;
    x = nx; z = nz;
  }
  if (pitch) {
    const c = Math.cos(-pitch), s = Math.sin(-pitch);
    const ny = y * c - z * s;
    const nz = y * s + z * c;
    y = ny; z = nz;
  }
  if (roll) {
    const c = Math.cos(-roll), s = Math.sin(-roll);
    const nx = x * c - y * s;
    const ny = x * s + y * c;
    x = nx; y = ny;
  }
  return sdEllipsoid(x, y, z, 0, 0, 0, rx, ry, rz);
}

// Transform into tilted serene classical head coordinates
// Pivot at top of neck (0, 1.535, 0.004): gentle downward gaze + slight poetic turn
const HEAD_YAW = 0.16;
const HEAD_PITCH = 0.13;
const HEAD_CY = Math.cos(-HEAD_YAW), HEAD_SY = Math.sin(-HEAD_YAW);
const HEAD_CP = Math.cos(-HEAD_PITCH), HEAD_SP = Math.sin(-HEAD_PITCH);

function toHeadLocal(x, y, z) {
  let lx = x;
  let ly = y - 1.545;
  let lz = z - 0.006;
  // Yaw around Y
  const tx = lx * HEAD_CY + lz * HEAD_SY;
  const tz = -lx * HEAD_SY + lz * HEAD_CY;
  lx = tx; lz = tz;
  // Pitch gently downward (positive pitch tilts +Z front slightly downward toward -Y)
  const ty = ly * HEAD_CP - lz * HEAD_SP;
  const tz2 = ly * HEAD_SP + lz * HEAD_CP;
  return [lx, ty, tz2];
}

// ========================
// GRACEFUL CLASSICAL PORCELAIN STATUE SDF
// Serene museum Venus poise with sculpted parted hair & low chignon bun
// Facing +Z, flat grounded soles resting on y ≈ 0.003
// ========================
function sdf(x, y, z) {
  // --- POETIC TILTED HEAD WITH CLASSICAL SCULPTED HAIR & CHIGNON BUN ---
  const [hx, hy, hz] = toHeadLocal(x, y, z);

  // Delicate serene oval face & cranium
  const cranium = sdEllipsoid(hx, hy, hz, 0, 0.095, -0.004, 0.068, 0.090, 0.080);
  const chin = sdRoundCone(hx, hy, hz, 0, 0.072, 0.012, 0, 0.004, 0.025, 0.050, 0.024);
  const cheekL = sdEllipsoid(hx, hy, hz, 0.036, 0.062, 0.028, 0.032, 0.032, 0.032);
  const cheekR = sdEllipsoid(hx, hy, hz, -0.036, 0.062, 0.028, 0.032, 0.032, 0.032);
  let head = smin(cranium, chin, 0.030);
  head = smin(head, smin(cheekL, cheekR, 0.024), 0.022);

  // Soft sculpted classical nose bridge suggestion (minimal, serene — zero uncanny eyes/mouth!)
  const nose = sdRoundCone(hx, hy, hz, 0, 0.085, 0.068, 0, 0.052, 0.080, 0.007, 0.0085);
  head = smin(head, nose, 0.012);

  // Flowing centre-parted classical hair waves framing forehead & temples
  const hairCrown = sdEllipsoid(hx, hy, hz, 0, 0.112, -0.014, 0.079, 0.086, 0.088);
  const hairBack = sdEllipsoid(hx, hy, hz, 0, 0.082, -0.042, 0.075, 0.072, 0.066);
  const waveL1 = sdRoundCone(hx, hy, hz, 0.018, 0.166, 0.038, 0.072, 0.102, 0.014, 0.028, 0.030);
  const waveR1 = sdRoundCone(hx, hy, hz, -0.018, 0.166, 0.038, -0.072, 0.102, 0.014, 0.028, 0.030);
  const waveL2 = sdRoundCone(hx, hy, hz, 0.072, 0.102, 0.014, 0.056, 0.038, -0.064, 0.030, 0.032);
  const waveR2 = sdRoundCone(hx, hy, hz, -0.072, 0.102, 0.014, -0.056, 0.038, -0.064, 0.030, 0.032);
  // Subtle forehead center-part groove for extra sculptural elegance
  const partGroove = sdRoundCone(hx, hy, hz, 0, 0.184, 0.036, 0, 0.145, 0.074, 0.008, 0.007);

  let hair = smin(hairCrown, hairBack, 0.028);
  hair = smin(hair, smin(waveL1, waveR1, 0.016), 0.022);
  hair = smin(hair, smin(waveL2, waveR2, 0.018), 0.024);
  hair = smax(hair, -partGroove, 0.010);

  // Graceful low classical chignon bun resting softly at the nape of the neck
  const bunCore = sdRotatedEllipsoid(hx, hy, hz, 0, 0.034, -0.108, 0.048, 0.044, 0.044, 0, 0.2, 0);
  const bunTwist = sdRoundCone(hx, hy, hz, -0.040, 0.048, -0.095, 0.038, 0.018, -0.118, 0.020, 0.018);
  hair = smin(hair, smin(bunCore, bunTwist, 0.016), 0.024);

  head = smin(head, hair, 0.014);

  // Slender elegant neck flowing smoothly into shoulders & collarbone
  const neck = sdRoundCone(x, y, z, 0, 1.545, 0.004, 0, 1.404, -0.006, 0.039, 0.047);
  let d = smin(head, neck, 0.022);

  // Graceful sloped shoulders & trapezius
  const trapL = sdRoundCone(x, y, z, 0.024, 1.434, -0.006, 0.136, 1.352, -0.008, 0.038, 0.043);
  const trapR = sdRoundCone(x, y, z, -0.024, 1.434, -0.006, -0.136, 1.352, -0.008, 0.038, 0.043);
  d = smin(d, smin(trapL, trapR, 0.028), 0.046);

  // --- REFINED, SLENDER-GRACEFUL TORSO (seamless, organic hourglass flow) ---
  const chestCore = sdEllipsoid(x, y, z, 0, 1.258, -0.004, 0.128, 0.128, 0.083);
  const shoulderBar = sdRoundCone(x, y, z, -0.140, 1.334, -0.008, 0.140, 1.334, -0.008, 0.046, 0.046);
  let torso = smin(chestCore, shoulderBar, 0.046);

  // Ribcage tapering softly to slender natural waist
  const ribWaist = sdRoundCone(x, y, z, 0, 1.245, 0.002, 0, 1.062, 0.008, 0.110, 0.088);
  torso = smin(torso, ribWaist, 0.056);

  // Gentle elongated waist flowing smoothly into poised hips (no abrupt hip shelf!)
  const waistHip = sdRoundCone(x, y, z, 0, 1.062, 0.008, 0, 0.902, -0.006, 0.088, 0.118);
  torso = smin(torso, waistHip, 0.068);

  const pelvis = sdEllipsoid(x, y, z, 0, 0.906, -0.008, 0.144, 0.106, 0.089);
  torso = smin(torso, pelvis, 0.062);

  // Gentle lower abdomen contour
  const abdomen = sdEllipsoid(x, y, z, 0, 0.985, 0.032, 0.086, 0.078, 0.050);
  torso = smin(torso, abdomen, 0.058);

  // Delicate classical bust contour
  const bustL = sdRotatedEllipsoid(x, y, z, 0.059, 1.216, 0.048, 0.056, 0.054, 0.051, -0.18, 0.18, 0);
  const bustR = sdRotatedEllipsoid(x, y, z, -0.059, 1.216, 0.048, 0.056, 0.054, 0.051, 0.18, 0.18, 0);
  torso = smin(torso, smin(bustL, bustR, 0.036), 0.048);

  // Soft shoulder blades
  const scapL = sdEllipsoid(x, y, z, 0.068, 1.278, -0.060, 0.052, 0.066, 0.030);
  const scapR = sdEllipsoid(x, y, z, -0.068, 1.278, -0.060, 0.052, 0.066, 0.030);
  torso = smin(torso, smin(scapL, scapR, 0.032), 0.046);

  // Subtle delicate clavicles
  const clavL = sdRoundCone(x, y, z, 0.015, 1.352, 0.044, 0.118, 1.346, 0.028, 0.010, 0.009);
  const clavR = sdRoundCone(x, y, z, -0.015, 1.352, 0.044, -0.118, 1.346, 0.028, 0.010, 0.009);
  torso = smin(torso, smin(clavL, clavR, 0.018), 0.022);

  // Smooth classical glutes transitioning seamlessly into thighs
  const gluteL = sdEllipsoid(x, y, z, 0.067, 0.888, -0.042, 0.072, 0.084, 0.066);
  const gluteR = sdEllipsoid(x, y, z, -0.067, 0.888, -0.042, 0.072, 0.084, 0.066);
  torso = smin(torso, smin(gluteL, gluteR, 0.028), 0.054);

  // Whisper-soft upper back spinal furrow ending smoothly at y = 1.04 (zero sacrum dimple!)
  const spineGroove = sdRoundCone(x, y, z, 0, 1.355, -0.106, 0, 1.045, -0.104, 0.016, 0.012);
  torso = smax(torso, -spineGroove, 0.026);

  d = smin(d, torso, 0.048);

  // --- LEFT ARM (+X): graceful dancer curve angled outward & forward ---
  const lDeltoid = sdRoundCone(x, y, z, 0.138, 1.334, -0.008, 0.188, 1.292, -0.002, 0.047, 0.043);
  const lUpper = sdRoundCone(x, y, z, 0.188, 1.292, -0.002, 0.244, 1.092, 0.024, 0.040, 0.031);
  const lForearm = sdRoundCone(x, y, z, 0.244, 1.092, 0.024, 0.294, 0.900, 0.106, 0.031, 0.019);
  const lPalm = sdRotatedEllipsoid(x, y, z, 0.303, 0.850, 0.128, 0.022, 0.046, 0.014, 0.45, 0.28, -0.14);
  const lFingers = sdRoundCone(x, y, z, 0.306, 0.824, 0.138, 0.304, 0.786, 0.156, 0.016, 0.008);
  const lThumb = sdRoundCone(x, y, z, 0.285, 0.870, 0.126, 0.273, 0.838, 0.142, 0.0095, 0.006);
  let leftArm = smin(lDeltoid, lUpper, 0.028);
  leftArm = smin(leftArm, lForearm, 0.024);
  leftArm = smin(leftArm, lPalm, 0.016);
  leftArm = smin(leftArm, lFingers, 0.013);
  leftArm = smin(leftArm, lThumb, 0.009);
  d = smin(d, leftArm, 0.042);

  // --- RIGHT ARM (-X): softer asymmetric poise curved subtly toward upper thigh ---
  const rDeltoid = sdRoundCone(x, y, z, -0.138, 1.334, -0.008, -0.182, 1.290, -0.006, 0.047, 0.043);
  const rUpper = sdRoundCone(x, y, z, -0.182, 1.290, -0.006, -0.224, 1.084, 0.016, 0.040, 0.031);
  const rForearm = sdRoundCone(x, y, z, -0.224, 1.084, 0.016, -0.246, 0.892, 0.094, 0.031, 0.019);
  const rPalm = sdRotatedEllipsoid(x, y, z, -0.244, 0.844, 0.114, 0.022, 0.046, 0.014, -0.32, 0.24, 0.14);
  const rFingers = sdRoundCone(x, y, z, -0.240, 0.820, 0.122, -0.232, 0.784, 0.138, 0.016, 0.008);
  const rThumb = sdRoundCone(x, y, z, -0.226, 0.862, 0.110, -0.214, 0.832, 0.124, 0.0095, 0.006);
  let rightArm = smin(rDeltoid, rUpper, 0.028);
  rightArm = smin(rightArm, rForearm, 0.024);
  rightArm = smin(rightArm, rPalm, 0.016);
  rightArm = smin(rightArm, rFingers, 0.013);
  rightArm = smin(rightArm, rThumb, 0.009);
  d = smin(d, rightArm, 0.042);

  // --- SLEEK GRACEFUL LEGS (subtle smooth knees — zero bulbous knobs!) ---
  // Left leg (+X): delicately stepped forward
  const lThigh = sdRoundCone(x, y, z, 0.082, 0.908, -0.004, 0.084, 0.494, 0.026, 0.074, 0.046);
  const lKnee = sdEllipsoid(x, y, z, 0.084, 0.478, 0.030, 0.040, 0.044, 0.041);
  const lCalfUpper = sdRoundCone(x, y, z, 0.084, 0.472, 0.020, 0.083, 0.325, -0.006, 0.043, 0.044);
  const lCalfMuscle = sdEllipsoid(x, y, z, 0.083, 0.336, -0.022, 0.042, 0.084, 0.040);
  const lShin = sdRoundCone(x, y, z, 0.083, 0.325, -0.002, 0.081, 0.072, 0.000, 0.041, 0.025);
  const lHeel = sdEllipsoid(x, y, z, 0.081, 0.031, -0.014, 0.027, 0.031, 0.033);
  const lFoot = sdRoundCone(x, y, z, 0.081, 0.025, -0.010, 0.086, 0.021, 0.082, 0.028, 0.023);
  let leftLeg = smin(lThigh, lKnee, 0.032);
  leftLeg = smin(leftLeg, lCalfUpper, 0.030);
  leftLeg = smin(leftLeg, lCalfMuscle, 0.034);
  leftLeg = smin(leftLeg, lShin, 0.032);
  leftLeg = smin(leftLeg, lHeel, 0.022);
  leftLeg = smin(leftLeg, lFoot, 0.022);
  d = smin(d, leftLeg, 0.058);

  // Right leg (-X): slender supporting pillar leg
  const rThigh = sdRoundCone(x, y, z, -0.082, 0.908, -0.006, -0.080, 0.492, 0.006, 0.074, 0.046);
  const rKnee = sdEllipsoid(x, y, z, -0.080, 0.476, 0.010, 0.040, 0.044, 0.041);
  const rCalfUpper = sdRoundCone(x, y, z, -0.080, 0.470, 0.002, -0.079, 0.323, -0.016, 0.043, 0.044);
  const rCalfMuscle = sdEllipsoid(x, y, z, -0.079, 0.334, -0.032, 0.042, 0.084, 0.040);
  const rShin = sdRoundCone(x, y, z, -0.079, 0.323, -0.012, -0.077, 0.072, -0.008, 0.041, 0.025);
  const rHeel = sdEllipsoid(x, y, z, -0.077, 0.031, -0.022, 0.027, 0.031, 0.033);
  const rFoot = sdRoundCone(x, y, z, -0.077, 0.025, -0.018, -0.081, 0.021, 0.074, 0.028, 0.023);
  let rightLeg = smin(rThigh, rKnee, 0.032);
  rightLeg = smin(rightLeg, rCalfUpper, 0.030);
  rightLeg = smin(rightLeg, rCalfMuscle, 0.034);
  rightLeg = smin(rightLeg, rShin, 0.032);
  rightLeg = smin(rightLeg, rHeel, 0.022);
  rightLeg = smin(rightLeg, rFoot, 0.022);
  d = smin(d, rightLeg, 0.058);

  // Subtle flat-bottomed sole plane so feet rest squarely ON TOP of plinth (y = 0.000)
  d = smax(d, -(y - 0.003), 0.006);

  return d;
}

function sdfGrad(x, y, z) {
  const e = 0.0012;
  const gx = sdf(x + e, y, z) - sdf(x - e, y, z);
  const gy = sdf(x, y + e, z) - sdf(x, y - e, z);
  const gz = sdf(x, y, z + e) - sdf(x, y, z - e);
  const len = Math.hypot(gx, gy, gz) || 1;
  return [gx / len, gy / len, gz / len];
}

function raymarchToSurface(ox, oy, oz, tx, ty, tz) {
  const dx0 = tx - ox, dy0 = ty - oy, dz0 = tz - oz;
  const len = Math.hypot(dx0, dy0, dz0);
  const dx = dx0 / len, dy = dy0 / len, dz = dz0 / len;
  let t = 0;
  for (let i = 0; i < 80; i++) {
    const px = ox + dx * t;
    const py = oy + dy * t;
    const pz = oz + dz * t;
    const dist = sdf(px, py, pz);
    if (dist < 0.0004 || t > len) {
      const n = sdfGrad(px, py, pz);
      return {
        position: [Number(px.toFixed(5)), Number(py.toFixed(5)), Number(pz.toFixed(5))],
        normal: [Number(n[0].toFixed(5)), Number(n[1].toFixed(5)), Number(n[2].toFixed(5))],
      };
    }
    t += Math.max(dist * 0.85, 0.001);
  }
  throw new Error(`Raymarch missed surface from ${[ox, oy, oz]} to ${[tx, ty, tz]}`);
}

// ========================
// MARCHING CUBES EXTRACTION
// ========================
console.log('Sampling graceful classical SDF grid (96 × 200 × 68)…');
const nx = 96, ny = 200, nz = 68;
const xMin = -0.42, xMax = 0.42;
const yMin = -0.02, yMax = 1.79;
const zMin = -0.28, zMax = 0.30;
const dx = (xMax - xMin) / (nx - 1);
const dy = (yMax - yMin) / (ny - 1);
const dz = (zMax - zMin) / (nz - 1);

const field = new Float32Array(nx * ny * nz);
const idxAt = (ix, iy, iz) => (iz * ny + iy) * nx + ix;

for (let iz = 0; iz < nz; iz++) {
  const z = zMin + iz * dz;
  for (let iy = 0; iy < ny; iy++) {
    const y = yMin + iy * dy;
    const base = (iz * ny + iy) * nx;
    for (let ix = 0; ix < nx; ix++) {
      const x = xMin + ix * dx;
      field[base + ix] = sdf(x, y, z);
    }
  }
}

console.log('Polygonizing isosurface via Marching Cubes…');
function interp(ax, ay, az, bx, by, bz, va, vb) {
  const denom = vb - va;
  const t = Math.abs(denom) < 1e-8 ? 0.5 : -va / denom;
  return [ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t];
}

const vertMap = new Map();
const vertices = [];
const indices = [];

function getVertexId(p) {
  const key = `${Math.round(p[0] * 10000)},${Math.round(p[1] * 10000)},${Math.round(p[2] * 10000)}`;
  let id = vertMap.get(key);
  if (id === undefined) {
    id = vertices.length / 3;
    vertices.push(p[0], p[1], p[2]);
    vertMap.set(key, id);
  }
  return id;
}

const vEdge = new Array(12);
for (let iz = 0; iz < nz - 1; iz++) {
  const z0 = zMin + iz * dz;
  const z1 = z0 + dz;
  for (let iy = 0; iy < ny - 1; iy++) {
    const y0 = yMin + iy * dy;
    const y1 = y0 + dy;
    for (let ix = 0; ix < nx - 1; ix++) {
      const f0 = field[idxAt(ix, iy, iz)];
      const f1 = field[idxAt(ix + 1, iy, iz)];
      const f2 = field[idxAt(ix, iy + 1, iz)];
      const f3 = field[idxAt(ix + 1, iy + 1, iz)];
      const f4 = field[idxAt(ix, iy, iz + 1)];
      const f5 = field[idxAt(ix + 1, iy, iz + 1)];
      const f6 = field[idxAt(ix, iy + 1, iz + 1)];
      const f7 = field[idxAt(ix + 1, iy + 1, iz + 1)];

      let cubeindex = 0;
      if (f0 < 0) cubeindex |= 1;
      if (f1 < 0) cubeindex |= 2;
      if (f2 < 0) cubeindex |= 8;
      if (f3 < 0) cubeindex |= 4;
      if (f4 < 0) cubeindex |= 16;
      if (f5 < 0) cubeindex |= 32;
      if (f6 < 0) cubeindex |= 128;
      if (f7 < 0) cubeindex |= 64;

      const bits = edgeTable[cubeindex];
      if (bits === 0) continue;

      const x0 = xMin + ix * dx;
      const x1 = x0 + dx;

      if (bits & 1) vEdge[0] = interp(x0, y0, z0, x1, y0, z0, f0, f1);
      if (bits & 2) vEdge[1] = interp(x1, y0, z0, x1, y1, z0, f1, f3);
      if (bits & 4) vEdge[2] = interp(x0, y1, z0, x1, y1, z0, f2, f3);
      if (bits & 8) vEdge[3] = interp(x0, y0, z0, x0, y1, z0, f0, f2);
      if (bits & 16) vEdge[4] = interp(x0, y0, z1, x1, y0, z1, f4, f5);
      if (bits & 32) vEdge[5] = interp(x1, y0, z1, x1, y1, z1, f5, f7);
      if (bits & 64) vEdge[6] = interp(x0, y1, z1, x1, y1, z1, f6, f7);
      if (bits & 128) vEdge[7] = interp(x0, y0, z1, x0, y1, z1, f4, f6);
      if (bits & 256) vEdge[8] = interp(x0, y0, z0, x0, y0, z1, f0, f4);
      if (bits & 512) vEdge[9] = interp(x1, y0, z0, x1, y0, z1, f1, f5);
      if (bits & 1024) vEdge[10] = interp(x1, y1, z0, x1, y1, z1, f3, f7);
      if (bits & 2048) vEdge[11] = interp(x0, y1, z0, x0, y1, z1, f2, f6);

      const triBase = cubeindex * 16;
      for (let i = 0; triTable[triBase + i] !== -1; i += 3) {
        const pa = vEdge[triTable[triBase + i]];
        const pb = vEdge[triTable[triBase + i + 1]];
        const pc = vEdge[triTable[triBase + i + 2]];

        const ia = getVertexId(pa);
        const ib = getVertexId(pb);
        const ic = getVertexId(pc);
        if (ia === ib || ib === ic || ia === ic) continue;

        const e1x = pb[0] - pa[0], e1y = pb[1] - pa[1], e1z = pb[2] - pa[2];
        const e2x = pc[0] - pa[0], e2y = pc[1] - pa[1], e2z = pc[2] - pa[2];
        const nxG = e1y * e2z - e1z * e2y;
        const nyG = e1z * e2x - e1x * e2z;
        const nzG = e1x * e2y - e1y * e2x;

        const cx = (pa[0] + pb[0] + pc[0]) / 3;
        const cy = (pa[1] + pb[1] + pc[1]) / 3;
        const cz = (pa[2] + pb[2] + pc[2]) / 3;
        const g = sdfGrad(cx, cy, cz);
        if (nxG * g[0] + nyG * g[1] + nzG * g[2] < 0) {
          indices.push(ia, ic, ib);
        } else {
          indices.push(ia, ib, ic);
        }
      }
    }
  }
}

const vCount = vertices.length / 3;
console.log(`Extracted ${vCount} welded vertices, ${indices.length / 3} triangles.`);

const neighbors = Array.from({ length: vCount }, () => []);
for (let i = 0; i < indices.length; i += 3) {
  const a = indices[i], b = indices[i + 1], c = indices[i + 2];
  neighbors[a].push(b, c);
  neighbors[b].push(a, c);
  neighbors[c].push(a, b);
}

const pos = new Float32Array(vertices);
const tmp = new Float32Array(vertices.length);

function smoothStep(factor) {
  tmp.set(pos);
  for (let i = 0; i < vCount; i++) {
    const nb = neighbors[i];
    if (nb.length === 0) continue;
    let sx = 0, sy = 0, sz = 0;
    for (let j = 0; j < nb.length; j++) {
      const k = nb[j] * 3;
      sx += tmp[k]; sy += tmp[k + 1]; sz += tmp[k + 2];
    }
    const inv = 1 / nb.length;
    const i3 = i * 3;
    pos[i3] = tmp[i3] + factor * (sx * inv - tmp[i3]);
    pos[i3 + 1] = tmp[i3 + 1] + factor * (sy * inv - tmp[i3 + 1]);
    pos[i3 + 2] = tmp[i3 + 2] + factor * (sz * inv - tmp[i3 + 2]);
  }
}

for (let pass = 0; pass < 3; pass++) {
  smoothStep(0.45);
  smoothStep(-0.47);
}

const normals = new Float32Array(vCount * 3);
let minY = Infinity, maxY = -Infinity;
for (let i = 0; i < vCount; i++) {
  const i3 = i * 3;
  let x = pos[i3], y = pos[i3 + 1], z = pos[i3 + 2];
  const dist = sdf(x, y, z);
  const g = sdfGrad(x, y, z);
  x -= dist * 0.75 * g[0];
  y -= dist * 0.75 * g[1];
  z -= dist * 0.75 * g[2];
  if (y < 0.002) y = 0.002;
  pos[i3] = x; pos[i3 + 1] = y; pos[i3 + 2] = z;
  if (y < minY) minY = y;
  if (y > maxY) maxY = y;

  const gn = sdfGrad(x, y, z);
  normals[i3] = gn[0]; normals[i3 + 1] = gn[1]; normals[i3 + 2] = gn[2];
}

fs.mkdirSync(path.dirname(BIN_OUT), { recursive: true });
const header = new Uint32Array([vCount, indices.length]);
const idxArr = new Uint32Array(indices);
const binBuf = Buffer.concat([
  Buffer.from(header.buffer),
  Buffer.from(pos.buffer),
  Buffer.from(normals.buffer),
  Buffer.from(idxArr.buffer),
]);
fs.writeFileSync(BIN_OUT, binBuf);
console.log(`Wrote ${BIN_OUT} (${(binBuf.byteLength / 1024).toFixed(1)} KB), y ∈ [${minY.toFixed(4)}, ${maxY.toFixed(4)}]`);

// ========================
// EXACT RAYMARCHED PLACEMENT ANCHORS
// ========================
const anchors = {
  spine: {
    ...raymarchToSurface(0, 1.275, -0.35, 0, 1.275, 0),
    preferredYaw: Math.PI,
    cameraHeight: 1.24,
    cameraDistance: 1.54,
  },
  'forearm-botanical': {
    ...raymarchToSurface(0.42, 0.995, 0.30, 0.270, 0.995, 0.068),
    preferredYaw: -0.52,
    cameraHeight: 1.01,
    cameraDistance: 1.48,
  },
  'forearm-keepsake': {
    ...raymarchToSurface(-0.42, 0.985, 0.28, -0.236, 0.985, 0.056),
    preferredYaw: 0.54,
    cameraHeight: 1.00,
    cameraDistance: 1.48,
  },
  wrist: {
    ...raymarchToSurface(0.44, 0.902, 0.30, 0.292, 0.902, 0.104),
    preferredYaw: -0.62,
    cameraHeight: 0.92,
    cameraDistance: 1.28,
  },
  thigh: {
    ...raymarchToSurface(-0.45, 0.655, 0.12, -0.082, 0.655, 0.002),
    preferredYaw: 1.02,
    cameraHeight: 0.67,
    cameraDistance: 1.58,
  },
  'lower-leg': {
    ...raymarchToSurface(0.40, 0.320, 0.20, 0.083, 0.320, 0.002),
    preferredYaw: -0.66,
    cameraHeight: 0.38,
    cameraDistance: 1.58,
  },
};

console.log('Placement Anchors:');
for (const [k, a] of Object.entries(anchors)) {
  console.log(`  ${k}: pos=${JSON.stringify(a.position)} norm=${JSON.stringify(a.normal)}`);
}

if (anchors.thigh.position[0] > -0.12 || anchors.thigh.normal[0] > -0.6) {
  throw new Error(`Thigh anchor is not on outer right thigh: ${JSON.stringify(anchors.thigh)}`);
}

// ========================
// WIDER NON-GRAZING ORBITAL INK RIBBON
// Smooth halo spiraling gracefully around statue with generous clearance (>= 0.074)
// ========================
function offsetPt(a, lift) {
  return [
    a.position[0] + a.normal[0] * lift,
    a.position[1] + a.normal[1] * lift,
    a.position[2] + a.normal[2] * lift,
  ];
}

const seedWaypoints = [
  [-0.12, 1.46, -0.20],
  offsetPt(anchors.spine, 0.082),
  [0.28, 1.24, -0.18],
  [0.42, 1.13, 0.06],
  offsetPt(anchors['forearm-botanical'], 0.080),
  offsetPt(anchors.wrist, 0.076),
  [0.28, 0.80, 0.26],
  [0.02, 0.90, 0.24],
  [-0.22, 0.98, 0.23],
  offsetPt(anchors['forearm-keepsake'], 0.080),
  [-0.38, 0.80, 0.14],
  offsetPt(anchors.thigh, 0.084),
  [-0.20, 0.50, 0.24],
  [0.06, 0.42, 0.25],
  [0.22, 0.36, 0.19],
  offsetPt(anchors['lower-leg'], 0.080),
  [0.22, 0.20, 0.18],
];

function sampleCatmullRom(pts, totalSamples) {
  const out = [];
  const n = pts.length;
  for (let s = 0; s < totalSamples; s++) {
    const u = (s / (totalSamples - 1)) * (n - 1);
    const i = Math.min(n - 2, Math.floor(u));
    const t = u - i;
    const t2 = t * t, t3 = t2 * t;
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(n - 1, i + 2)];
    const pt = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      pt[c] = 0.5 * (
        2 * p1[c] +
        (-p0[c] + p2[c]) * t +
        (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 +
        (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3
      );
    }
    out.push(pt);
  }
  return out;
}

let ribbonPts = sampleCatmullRom(seedWaypoints, 128);

for (let pass = 0; pass < 6; pass++) {
  for (let i = 0; i < ribbonPts.length; i++) {
    const p = ribbonPts[i];
    const dist = sdf(p[0], p[1], p[2]);
    const minClear = 0.074;
    if (dist < minClear) {
      const g = sdfGrad(p[0], p[1], p[2]);
      const push = 0.082 - dist;
      p[0] += g[0] * push;
      p[1] += g[1] * push;
      p[2] += g[2] * push;
    }
    if (p[1] < 0.16) p[1] = 0.16;
  }
  const copy = ribbonPts.map((p) => [...p]);
  for (let i = 1; i < ribbonPts.length - 1; i++) {
    for (let c = 0; c < 3; c++) {
      ribbonPts[i][c] = copy[i][c] * 0.56 + (copy[i - 1][c] + copy[i + 1][c]) * 0.22;
    }
  }
}

let ribbonMinSdf = Infinity;
let ribbonMinY = Infinity;
for (let i = 0; i < ribbonPts.length; i++) {
  const p = ribbonPts[i];
  const dist = sdf(p[0], p[1], p[2]);
  if (dist < ribbonMinSdf) ribbonMinSdf = dist;
  if (p[1] < ribbonMinY) ribbonMinY = p[1];
}
console.log(`Ink ribbon verified: ${ribbonPts.length} pts, minSdf=${ribbonMinSdf.toFixed(4)}, minY=${ribbonMinY.toFixed(4)}`);
if (ribbonMinSdf < 0.065 || ribbonMinY < 0.12) {
  throw new Error(`Ink ribbon clearance check failed! minSdf=${ribbonMinSdf}, minY=${ribbonMinY}`);
}

const compactRibbon = [];
for (let i = 0; i < ribbonPts.length; i += 2) {
  const p = ribbonPts[i];
  compactRibbon.push([Number(p[0].toFixed(4)), Number(p[1].toFixed(4)), Number(p[2].toFixed(4))]);
}
const lastPt = ribbonPts[ribbonPts.length - 1];
compactRibbon.push([Number(lastPt[0].toFixed(4)), Number(lastPt[1].toFixed(4)), Number(lastPt[2].toFixed(4))]);

fs.mkdirSync(path.dirname(META_OUT), { recursive: true });
fs.writeFileSync(META_OUT, JSON.stringify({ anchors, ribbonPoints: compactRibbon }, null, 2));
console.log(`Wrote ${META_OUT}`);
