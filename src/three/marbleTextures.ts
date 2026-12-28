import * as THREE from 'three';

const TWO_PI = Math.PI * 2;

// Fixed seeds guarantee identical textures across every visit, browser, and device.
const CARRARA_SEED = 0x48454c4e;
const TRAVERTINE_SEED = 0x54524156;
const ALCOVE_SEED = 0x414c4356;

const LATTICE_SIZE = 256;
const LATTICE_MASK = LATTICE_SIZE - 1;

export interface CarraraMarbleMaps {
  /** Luminous warm Carrara white albedo with delicate dove-taupe and champagne-gold veining (SRGBColorSpace). */
  map: THREE.CanvasTexture;
  /** Fine carved marble micro-relief echoing subtle veining and soft chisel grain (NoColorSpace / linear). */
  bumpMap: THREE.CanvasTexture;
  /** Honed marble roughness mapped to 0.32–0.58 (grayscale 82–148, NoColorSpace / linear). Set material roughness to 1.0. */
  roughnessMap: THREE.CanvasTexture;
  /** Disposes all GPU textures in this bundle. */
  dispose: () => void;
}

export interface TravertinePlinthMaps {
  /** Warm Roman travertine sedimentary albedo (#EEE6DC–#D8CCC0, SRGBColorSpace). */
  map: THREE.CanvasTexture;
  /** Layered travertine bedding and delicate micro-pitting relief (NoColorSpace / linear). */
  bumpMap: THREE.CanvasTexture;
  /** Disposes all GPU textures in this bundle. */
  dispose: () => void;
}

interface OctaveSpec {
  periodX: number;
  periodY: number;
  offsetX: number;
  offsetY: number;
  weight: number;
}

/** Deterministic Mulberry32 PRNG producing floats in [0, 1). */
function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function clampByte(value: number): number {
  return value <= 0 ? 0 : value >= 255 ? 255 : value | 0;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function fadeQuintic(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Periodic integer lattice hash for crisp deterministic single-pixel micro-detail. */
function hash2Periodic(ix: number, iy: number, periodMask: number, seed: number): number {
  const wx = ix & periodMask;
  const wy = iy & periodMask;
  let h = Math.imul(wx, 374761393) + Math.imul(wy, 668265263) + Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

/** Builds a 256×256 tileable value-noise field populated purely via Mulberry32. */
function buildPeriodicLattice(seed: number): Float32Array {
  const rng = createMulberry32(seed);
  const lattice = new Float32Array(LATTICE_SIZE * LATTICE_SIZE);
  for (let i = 0; i < lattice.length; i++) {
    lattice[i] = rng();
  }
  return lattice;
}

/**
 * Tileable bilinear value noise with quintic interpolation.
 * Assumes `periodX` and `periodY` are powers of two <= LATTICE_SIZE.
 */
function samplePeriodicNoise(
  lattice: Float32Array,
  u: number,
  v: number,
  periodX: number,
  periodY: number,
  offsetX: number,
  offsetY: number,
): number {
  const gx = u * periodX;
  const gy = v * periodY;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = fadeQuintic(gx - x0);
  const fy = fadeQuintic(gy - y0);

  const maskX = periodX - 1;
  const maskY = periodY - 1;

  const ix0 = ((x0 & maskX) + offsetX) & LATTICE_MASK;
  const ix1 = (((x0 + 1) & maskX) + offsetX) & LATTICE_MASK;
  const iy0 = (((y0 & maskY) + offsetY) & LATTICE_MASK) * LATTICE_SIZE;
  const iy1 = ((((y0 + 1) & maskY) + offsetY) & LATTICE_MASK) * LATTICE_SIZE;

  const v00 = lattice[iy0 + ix0];
  const v10 = lattice[iy0 + ix1];
  const v01 = lattice[iy1 + ix0];
  const v11 = lattice[iy1 + ix1];

  return lerp(lerp(v00, v10, fx), lerp(v01, v11, fx), fy);
}

function samplePeriodicFbm(
  lattice: Float32Array,
  u: number,
  v: number,
  octaves: readonly OctaveSpec[],
): number {
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves.length; i++) {
    const o = octaves[i];
    sum += o.weight * samplePeriodicNoise(lattice, u, v, o.periodX, o.periodY, o.offsetX, o.offsetY);
    norm += o.weight;
  }
  return norm > 0 ? sum / norm : 0.5;
}

function makeOctaveChain(
  rng: () => number,
  basePeriodX: number,
  basePeriodY: number,
  count: number,
  gain = 0.52,
): OctaveSpec[] {
  const octaves: OctaveSpec[] = [];
  let weight = 1;
  for (let i = 0; i < count; i++) {
    const scale = 1 << i;
    const periodX = Math.min(LATTICE_SIZE, basePeriodX * scale);
    const periodY = Math.min(LATTICE_SIZE, basePeriodY * scale);
    octaves.push({
      periodX,
      periodY,
      offsetX: Math.floor(rng() * LATTICE_SIZE),
      offsetY: Math.floor(rng() * LATTICE_SIZE),
      weight,
    });
    weight *= gain;
  }
  return octaves;
}

function createCanvas(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context for procedural marble texture.');
  }
  return { canvas, ctx };
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  colorSpace: THREE.ColorSpace,
  wrapMode: THREE.Wrapping,
  anisotropy = 4,
): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = colorSpace;
  texture.wrapS = wrapMode;
  texture.wrapT = wrapMode;
  texture.anisotropy = anisotropy;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates seamless 1024×1024 procedural Carrara marble PBR maps using
 * deterministic Mulberry32 seeding and multi-octave domain-warped periodic fBM.
 */
export function createCarraraMarbleMaps(): CarraraMarbleMaps {
  const size = 1024;
  const periodMask = size - 1;
  const rng = createMulberry32(CARRARA_SEED);
  const lattice = buildPeriodicLattice(CARRARA_SEED ^ 0x9e3779b9);

  // Independent deterministic octave stacks for organic non-repeating flow
  const warpXOctaves = makeOctaveChain(rng, 2, 2, 5, 0.54);
  const warpYOctaves = makeOctaveChain(rng, 2, 2, 5, 0.54);
  const domainWarpOctaves = makeOctaveChain(rng, 4, 4, 5, 0.50);
  const maskOctaves = makeOctaveChain(rng, 2, 2, 4, 0.52);
  const cloudOctaves = makeOctaveChain(rng, 4, 4, 5, 0.55);
  const fineVeinOctaves = makeOctaveChain(rng, 4, 4, 5, 0.52);
  const goldMaskOctaves = makeOctaveChain(rng, 2, 2, 3, 0.55);
  const chiselOctaves = makeOctaveChain(rng, 32, 32, 4, 0.50);

  const albedoSurface = createCanvas(size, size);
  const bumpSurface = createCanvas(size, size);
  const roughSurface = createCanvas(size, size);

  const albedoData = albedoSurface.ctx.createImageData(size, size);
  const bumpData = bumpSurface.ctx.createImageData(size, size);
  const roughData = roughSurface.ctx.createImageData(size, size);

  const aPx = albedoData.data;
  const bPx = bumpData.data;
  const rPx = roughData.data;

  // Palette anchors (museum Bianco Carrara / Statuario)
  const baseR = 250; // #FAF7F2
  const baseG = 247;
  const baseB = 242;

  const cloudR = 237; // Soft milky veil (#EDE7DF)
  const cloudG = 231;
  const cloudB = 223;

  const taupeR = 189; // Delicate dove-taupe (#BDB2A8)
  const taupeG = 178;
  const taupeB = 168;

  const hairlineR = 201; // Fine feathered secondary vein (#C9BEB4)
  const hairlineG = 190;
  const hairlineB = 180;

  const goldR = 207; // Whisper-faint warm champagne-gold (#CFC0AC)
  const goldG = 192;
  const goldB = 172;

  // Subtle random global phase offsets so composition feels painterly yet deterministic
  const phasePrimary = rng() * Math.PI;
  const phaseSecondary = rng() * Math.PI;
  const phaseGold = rng() * Math.PI;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;

      // Stage 1: broad periodic vector domain warp (q)
      const qx = samplePeriodicFbm(lattice, u, v, warpXOctaves) - 0.5;
      const qy = samplePeriodicFbm(lattice, u, v, warpYOctaves) - 0.5;

      // Stage 2: metamorphic secondary warp (r) fed by q
      const wu = u + qx * 0.34;
      const wv = v + qy * 0.34;
      const warpField = samplePeriodicFbm(lattice, wu, wv, domainWarpOctaves);
      const secondaryWarp = samplePeriodicFbm(
        lattice,
        u - qy * 0.28 + 0.17,
        v + qx * 0.28 + 0.31,
        fineVeinOctaves,
      );

      // Broad calm Carrara presence masks keep wide luminous white expanses
      const presenceA = smoothstep(0.29, 0.72, samplePeriodicFbm(lattice, wu, wv, maskOctaves));
      const presenceB = smoothstep(
        0.41,
        0.78,
        samplePeriodicFbm(lattice, u + qy * 0.22 + 0.43, v - qx * 0.22 + 0.11, maskOctaves),
      );
      const milkyCloud = samplePeriodicFbm(lattice, u + qx * 0.16, v + qy * 0.16, cloudOctaves);

      // Primary meandering vein system: |sin(π(u + v) + warp)| tiles cleanly with 1 grand sweep
      const dPrimary = Math.abs(
        Math.sin(Math.PI * (u + v) + phasePrimary + (warpField - 0.5) * 4.9 + qx * 1.65),
      );
      // Soft feathered halo diffusion + slender core vein
      const primaryHalo = Math.pow(1 - dPrimary, 3.1) * (0.28 + 0.72 * presenceA);
      const primaryCore = Math.pow(1 - dPrimary, 14.5) * (0.14 + 0.86 * presenceA);

      // Delicate counter-flowing secondary vein system (softer, branching naturally)
      const dSecondary = Math.abs(
        Math.sin(Math.PI * (u - v) + phaseSecondary + (secondaryWarp - 0.5) * 5.2 - qy * 1.5),
      );
      const secondaryHalo = Math.pow(1 - dSecondary, 4.0) * presenceB * 0.55;
      const secondaryCore = Math.pow(1 - dSecondary, 18.0) * presenceB * 0.68;

      // Occasional whisper-fine mineral hairline fracture using domain-warped ridge noise
      const ridgeSample = samplePeriodicFbm(
        lattice,
        u + (warpField - 0.5) * 0.29 + 0.23,
        v + (secondaryWarp - 0.5) * 0.29 + 0.09,
        fineVeinOctaves,
      );
      const hairlineMask = smoothstep(0.47, 0.74, presenceA * 0.7 + presenceB * 0.5);
      const hairline = Math.pow(1 - Math.abs(ridgeSample * 2 - 1), 20.0) * hairlineMask * 0.48;

      // Whisper-faint warm champagne-gold mineral trace nestled near organic flows
      const goldPresence = smoothstep(
        0.42,
        0.78,
        samplePeriodicFbm(lattice, u + qx * 0.25 + 0.51, v + qy * 0.25 + 0.29, goldMaskOctaves),
      );
      const dGold = Math.abs(
        Math.sin(Math.PI * (u + v) + phaseGold + (warpField - 0.5) * 5.05 + secondaryWarp * 1.15),
      );
      const goldVein = Math.pow(1 - dGold, 13.5) * goldPresence * 0.62;
      const goldAura = Math.pow(1 - dGold, 4.2) * goldPresence * 0.24;

      // Blend Carrara albedo softly from luminous white through milky clouds to mineral veins
      const cloudMix = clamp(smoothstep(0.32, 0.88, milkyCloud) * 0.34 + primaryHalo * 0.46 + secondaryHalo * 0.32, 0, 0.68);
      let r = lerp(baseR, cloudR, cloudMix);
      let g = lerp(baseG, cloudG, cloudMix);
      let b = lerp(baseB, cloudB, cloudMix);

      const taupeMix = clamp(primaryCore * 0.72 + secondaryCore * 0.54, 0, 0.76);
      r = lerp(r, taupeR, taupeMix);
      g = lerp(g, taupeG, taupeMix);
      b = lerp(b, taupeB, taupeMix);

      r = lerp(r, hairlineR, hairline);
      g = lerp(g, hairlineG, hairline);
      b = lerp(b, hairlineB, hairline);

      const champagneMix = clamp(goldVein + goldAura, 0, 0.62);
      r = lerp(r, goldR, champagneMix);
      g = lerp(g, goldG, champagneMix);
      b = lerp(b, goldB, champagneMix);

      // Extremely subtle warm-cool calcite micro-grain so large highlights feel alive
      const microGrain = hash2Periodic(x, y, periodMask, CARRARA_SEED ^ 0x51a7);
      const grainTone = (microGrain - 0.5) * 3.0;
      aPx[idx] = clampByte(Math.round(r + grainTone));
      aPx[idx + 1] = clampByte(Math.round(g + grainTone));
      aPx[idx + 2] = clampByte(Math.round(b + grainTone * 0.9));
      aPx[idx + 3] = 255;

      // Bump map: honed marble micro-relief echoing soft veins and delicate chisel grain
      const chisel =
        samplePeriodicFbm(lattice, u + qx * 0.04, v + qy * 0.04, chiselOctaves) - 0.5;
      const periodicSwoosh =
        Math.sin(TWO_PI * (2 * u + v) + warpField * 2.4) * 0.008;
      const veinGroove =
        primaryCore * 0.16 +
        secondaryCore * 0.11 +
        hairline * 0.14 +
        goldVein * 0.06 +
        primaryHalo * 0.045;
      const bumpHeight =
        0.69 +
        (milkyCloud - 0.5) * 0.07 +
        chisel * 0.11 +
        periodicSwoosh +
        (microGrain - 0.5) * 0.028 -
        veinGroove;
      const bumpByte = clampByte(Math.round(bumpHeight * 255));
      bPx[idx] = bumpByte;
      bPx[idx + 1] = bumpByte;
      bPx[idx + 2] = bumpByte;
      bPx[idx + 3] = 255;

      // Roughness map: strictly 0.32–0.58 (grayscale 82–148) with silk-like crystalline shimmer
      const shimmerHash = hash2Periodic(x, y, periodMask, CARRARA_SEED ^ 0x3c6ef372);
      const crystalFacet = shimmerHash > 0.88 ? -0.028 : (shimmerHash - 0.5) * 0.036;
      const roughnessValue = clamp(
        0.368 +
          (milkyCloud - 0.5) * 0.056 +
          primaryHalo * 0.052 +
          primaryCore * 0.118 +
          secondaryHalo * 0.038 +
          secondaryCore * 0.088 +
          hairline * 0.095 +
          goldVein * 0.058 +
          chisel * 0.034 +
          crystalFacet,
        82 / 255,
        148 / 255,
      );
      const roughByte = clamp(Math.round(roughnessValue * 255), 82, 148);
      rPx[idx] = roughByte;
      rPx[idx + 1] = roughByte;
      rPx[idx + 2] = roughByte;
      rPx[idx + 3] = 255;
    }
  }

  albedoSurface.ctx.putImageData(albedoData, 0, 0);
  bumpSurface.ctx.putImageData(bumpData, 0, 0);
  roughSurface.ctx.putImageData(roughData, 0, 0);

  const map = finalizeTexture(albedoSurface.canvas, THREE.SRGBColorSpace, THREE.RepeatWrapping, 4);
  const bumpMap = finalizeTexture(bumpSurface.canvas, THREE.NoColorSpace, THREE.RepeatWrapping, 4);
  const roughnessMap = finalizeTexture(roughSurface.canvas, THREE.NoColorSpace, THREE.RepeatWrapping, 4);

  return {
    map,
    bumpMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Generates seamless 512×512 deterministic Roman travertine stone textures
 * with warm horizontal sedimentary bands (#EEE6DC–#D8CCC0) and subtle micro-pitting.
 */
export function createTravertinePlinthMaps(): TravertinePlinthMaps {
  const size = 512;
  const periodMask = size - 1;
  const rng = createMulberry32(TRAVERTINE_SEED);
  const lattice = buildPeriodicLattice(TRAVERTINE_SEED ^ 0xa5a5a5a5);

  // Horizontally stretched periods naturally evoke sedimentary stone bedding
  const strataWarpOctaves = makeOctaveChain(rng, 2, 4, 4, 0.52);
  const bandDetailOctaves = makeOctaveChain(rng, 4, 32, 4, 0.50);
  const toneCloudOctaves = makeOctaveChain(rng, 4, 8, 4, 0.54);
  const poreFieldOctaves = makeOctaveChain(rng, 16, 64, 3, 0.55);
  const microPitOctaves = makeOctaveChain(rng, 32, 128, 2, 0.52);

  const albedoSurface = createCanvas(size, size);
  const bumpSurface = createCanvas(size, size);

  const albedoData = albedoSurface.ctx.createImageData(size, size);
  const bumpData = bumpSurface.ctx.createImageData(size, size);

  const aPx = albedoData.data;
  const bPx = bumpData.data;

  // Warm Roman travertine palette anchors
  const lightR = 238; // #EEE6DC
  const lightG = 230;
  const lightB = 220;

  const darkR = 216; // #D8CCC0
  const darkG = 204;
  const darkB = 192;

  const pitR = 194; // Subtle recessed sedimentary pore warmth (#C2B3A4)
  const pitG = 179;
  const pitB = 164;

  const phaseA = rng() * TWO_PI;
  const phaseB = rng() * TWO_PI;
  const phaseC = rng() * TWO_PI;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;

      // Gentle organic horizontal waviness across the quarried stone course
      const warp = (samplePeriodicFbm(lattice, u, v, strataWarpOctaves) - 0.5) * 0.072;
      const vw = v + warp;

      const waveBroad = 0.5 + 0.5 * Math.sin(TWO_PI * 2 * vw + phaseA);
      const waveMid = 0.5 + 0.5 * Math.sin(TWO_PI * 5 * vw + phaseB);
      const waveFine = 0.5 + 0.5 * Math.sin(TWO_PI * 11 * vw + phaseC);
      const waveMicro = 0.5 + 0.5 * Math.sin(TWO_PI * 23 * vw + phaseA * 0.7);
      const bandNoise = samplePeriodicFbm(lattice, u, vw, bandDetailOctaves);
      const cloudNoise = samplePeriodicFbm(lattice, u, v, toneCloudOctaves);

      // Sedimentary blend between #EEE6DC and #D8CCC0 with organic non-uniform bedding
      const layerMix = clamp(
        waveBroad * 0.22 + waveMid * 0.15 + waveFine * 0.13 + waveMicro * 0.08 + bandNoise * 0.42,
        0,
        1,
      );
      const toneMix = clamp(lerp(layerMix, cloudNoise, 0.25), 0, 1);

      let r = lerp(lightR, darkR, toneMix);
      let g = lerp(lightG, darkG, toneMix);
      let b = lerp(lightB, darkB, toneMix);

      // Delicate elongated Roman travertine micro-pitting along softer sedimentary seams
      const poreBase = samplePeriodicFbm(lattice, u, vw, poreFieldOctaves);
      const poreFine = samplePeriodicFbm(lattice, u + 0.31, vw + 0.17, microPitOctaves);
      const seamBias = smoothstep(0.32, 0.84, layerMix);
      const poreMetric = poreBase * 0.65 + poreFine * 0.35;
      const pitDepth =
        smoothstep(0.68, 0.83, poreMetric) * seamBias * 0.82 +
        smoothstep(0.77, 0.90, poreFine) * 0.28;
      const clampedPit = clamp(pitDepth, 0, 1);

      r = lerp(r, pitR, clampedPit * 0.78);
      g = lerp(g, pitG, clampedPit * 0.78);
      b = lerp(b, pitB, clampedPit * 0.78);

      // Fine warm mineral stone grain
      const grit = hash2Periodic(x, y, periodMask, TRAVERTINE_SEED ^ 0x7f4a7c15);
      const gritTone = (grit - 0.5) * 4.5;

      aPx[idx] = clampByte(Math.round(r + gritTone));
      aPx[idx + 1] = clampByte(Math.round(g + gritTone * 0.95));
      aPx[idx + 2] = clampByte(Math.round(b + gritTone * 0.88));
      aPx[idx + 3] = 255;

      // Bump height: soft honed bedding undulations + crisp shallow micro-pits
      const bumpHeight =
        0.81 -
        layerMix * 0.11 -
        clampedPit * 0.42 +
        (grit - 0.5) * 0.045;
      const bumpByte = clampByte(Math.round(bumpHeight * 255));
      bPx[idx] = bumpByte;
      bPx[idx + 1] = bumpByte;
      bPx[idx + 2] = bumpByte;
      bPx[idx + 3] = 255;
    }
  }

  albedoSurface.ctx.putImageData(albedoData, 0, 0);
  bumpSurface.ctx.putImageData(bumpData, 0, 0);

  const map = finalizeTexture(albedoSurface.canvas, THREE.SRGBColorSpace, THREE.RepeatWrapping, 4);
  const bumpMap = finalizeTexture(bumpSurface.canvas, THREE.NoColorSpace, THREE.RepeatWrapping, 4);

  return {
    map,
    bumpMap,
    dispose: () => {
      map.dispose();
      bumpMap.dispose();
    },
  };
}

/**
 * Generates a 512×512 soft museum architectural alcove depth-shadow texture (SRGBColorSpace).
 * Transparent outer edges fade cleanly into a warm deep stone-slate oval shadow
 * (alpha up to 0.44, staying ~0.32 behind crown & face for crisp silhouette readability).
 */
export function createAlcoveShadowTexture(): THREE.CanvasTexture {
  const size = 512;
  const periodMask = size - 1;
  const { canvas, ctx } = createCanvas(size, size);
  const imageData = ctx.createImageData(size, size);
  const px = imageData.data;

  // Warm deep museum-stone slate RGB kept uniform across transparent pixels to avoid dark bilinear fringes
  const shadowR = 48;
  const shadowG = 42;
  const shadowB = 38;

  for (let y = 0; y < size; y++) {
    // Three.js flips Canvas Y by default: v = 0 is bottom edge, v = 1 is top edge
    const v = 1 - y / (size - 1);
    const ny = (v - 0.48) / 0.48;

    // Rich vertical weight across full silhouette so crown, face, shoulders & drapery pop clearly
    const verticalWeight = lerp(0.42, 0.32, smoothstep(0.20, 0.82, v));

    for (let x = 0; x < size; x++) {
      const u = x / (size - 1);
      const nx = (u - 0.5) / 0.44;
      const idx = (y * size + x) * 4;

      // Smooth zero-edge oval envelope that cleanly hits zero before every canvas border
      const ovalDist = Math.sqrt(nx * nx + ny * ny);
      const edgeFade = 1 - smoothstep(0.22, 0.94, ovalDist);

      // Subtle grounded center-bottom niche pool so sculpture/plinth reads anchored in 3D depth
      const poolNx = (u - 0.5) / 0.36;
      const poolNy = (v - 0.28) / 0.25;
      const poolDist = Math.sqrt(poolNx * poolNx + poolNy * poolNy);
      const lowerPool = 1 - smoothstep(0.0, 1.0, poolDist);

      const baseAlpha = clamp(
        edgeFade * verticalWeight + lowerPool * 0.06 * edgeFade,
        0,
        0.44,
      );

      // Deterministic sub-LSB anti-banding dither (only inside visible shadow)
      let alphaByte = 0;
      if (ovalDist < 0.98 && baseAlpha > 0.002) {
        const dither = (hash2Periodic(x, y, periodMask, ALCOVE_SEED) - 0.5) * 0.85;
        alphaByte = clampByte(Math.round(baseAlpha * 255 + dither));
      }

      px[idx] = shadowR;
      px[idx + 1] = shadowG;
      px[idx + 2] = shadowB;
      px[idx + 3] = alphaByte;
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return finalizeTexture(canvas, THREE.SRGBColorSpace, THREE.ClampToEdgeWrapping, 4);
}
