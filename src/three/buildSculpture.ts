import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { PlacementId } from '../types';
import { createTravertinePlinthMaps } from './marbleTextures';
import sculptureMeta from './sculptureMeta.json';

export interface PlacementAnchorData {
  id: PlacementId;
  position: THREE.Vector3;
  normal: THREE.Vector3;
  preferredYaw: number;
  cameraHeight: number;
  cameraDistance: number;
}

export interface PinRig {
  id: PlacementId;
  group: THREE.Group;
  coreMesh: THREE.Mesh;
  innerRing: THREE.Mesh;
  outerHalo: THREE.Mesh;
  hitMesh: THREE.Mesh;
}

export interface SculptureBundle {
  root: THREE.Group;
  figureGroup: THREE.Group;
  anchors: Record<PlacementId, PlacementAnchorData>;
  pinRigs: PinRig[];
  hitTargets: THREE.Mesh[];
  inkRibbonMesh: THREE.Mesh;
  inkRibbonTotalIndices: number;
  dispose: () => void;
}

function buildFlutedPlinth(
  marbleMat: THREE.Material,
  plinthMat: THREE.Material,
  trimMat: THREE.Material,
): THREE.Group {
  const group = new THREE.Group();

  // Top platform surface sits strictly at y = 0.000 (figure soles rest at y >= 0.002)
  const topDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.465, 0.048, 72), marbleMat);
  topDisc.position.y = -0.024;
  topDisc.receiveShadow = true;
  group.add(topDisc);

  // Double antique brushed-gold trim inlay rings
  const inlayTop = new THREE.Mesh(new THREE.TorusGeometry(0.453, 0.0034, 12, 96), trimMat);
  inlayTop.rotation.x = Math.PI / 2;
  inlayTop.position.y = -0.004;
  group.add(inlayTop);

  const inlayLower = new THREE.Mesh(new THREE.TorusGeometry(0.462, 0.0024, 10, 96), trimMat);
  inlayLower.rotation.x = Math.PI / 2;
  inlayLower.position.y = -0.046;
  group.add(inlayLower);

  const baseBody = new THREE.Mesh(new THREE.CylinderGeometry(0.422, 0.438, 0.16, 64), plinthMat);
  baseBody.position.y = -0.128;
  baseBody.receiveShadow = true;
  group.add(baseBody);

  const fluteCount = 36;
  const fluteGeom = new THREE.CylinderGeometry(0.011, 0.011, 0.145, 8);
  for (let i = 0; i < fluteCount; i++) {
    const a = (i / fluteCount) * Math.PI * 2;
    const flute = new THREE.Mesh(fluteGeom, marbleMat);
    flute.position.set(Math.cos(a) * 0.43, -0.128, Math.sin(a) * 0.43);
    group.add(flute);
  }

  const footing = new THREE.Mesh(new THREE.CylinderGeometry(0.488, 0.505, 0.032, 72), plinthMat);
  footing.position.y = -0.224;
  footing.receiveShadow = true;
  group.add(footing);

  return group;
}

function buildTaperedRibbonGeometry(
  curve: THREE.CatmullRomCurve3,
  tubularSegments = 260,
  radius = 0.0018,
  radialSegments = 10,
): THREE.BufferGeometry {
  const geom = new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
  const posAttr = geom.getAttribute('position') as THREE.BufferAttribute;
  const vertsPerRing = radialSegments + 1;
  const ringCount = tubularSegments + 1;
  const center = new THREE.Vector3();
  const pt = new THREE.Vector3();
  const taperFrac = 0.08;

  for (let r = 0; r < ringCount; r++) {
    const t = r / tubularSegments;
    let scale = 1.0;
    if (t < taperFrac) {
      const u = t / taperFrac;
      scale = u * u * (3 - 2 * u);
    } else if (t > 1 - taperFrac) {
      const u = (1 - t) / taperFrac;
      scale = u * u * (3 - 2 * u);
    }
    if (scale >= 0.999) continue;

    curve.getPointAt(t, center);
    for (let s = 0; s < vertsPerRing; s++) {
      const idx = r * vertsPerRing + s;
      pt.fromBufferAttribute(posAttr, idx);
      pt.sub(center).multiplyScalar(scale).add(center);
      posAttr.setXYZ(idx, pt.x, pt.y, pt.z);
    }
  }
  posAttr.needsUpdate = true;
  geom.computeVertexNormals();
  return geom;
}

function createPorcelainGlazeBump(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      // Ultra-subtle tileable kiln-fired ceramic glaze undulation (breaks sterile digital flatness)
      const wave =
        Math.sin(u * 2 + v * 1) * 0.25 +
        Math.cos(u * 3 - v * 2) * 0.18 +
        Math.sin(u * 5 + v * 4) * 0.10 +
        Math.cos(u * 9 - v * 7) * 0.05;
      const val = Math.max(0, Math.min(255, Math.round(128 + wave * 34)));
      const i = (y * size + x) * 4;
      data[i] = val;
      data[i + 1] = val;
      data[i + 2] = val;
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.needsUpdate = true;
  return tex;
}

function createBisqueGrainMap(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < size * size; i++) {
    const fine = (rand() - 0.5) * 44;
    const val = Math.max(0, Math.min(255, Math.round(128 + fine)));
    const idx = i * 4;
    data[idx] = val;
    data[idx + 1] = val;
    data[idx + 2] = val;
    data[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.needsUpdate = true;
  return tex;
}

export async function loadSculpture(): Promise<SculptureBundle> {
  const gltfLoader = new GLTFLoader();
  const gltf = await gltfLoader.loadAsync('/models/studio-figure.glb?v=porcelain1');

  const glazeBump = createPorcelainGlazeBump();
  const bisqueGrain = createBisqueGrainMap();

  // 1. Glazed Warm Bone-China Porcelain (PorcelainBody & PorcelainEyes)
  const porcelainBodyMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#EDE3D5'),
    vertexColors: true,
    roughness: 0.24,
    metalness: 0.0,
    clearcoat: 0.92,
    clearcoatRoughness: 0.09,
    ior: 1.52,
    sheen: 0.18,
    sheenColor: new THREE.Color('#F7E7DA'),
    sheenRoughness: 0.55,
    envMapIntensity: 0.68,
    bumpMap: glazeBump,
    bumpScale: 0.00035,
  });
  porcelainBodyMat.customProgramCacheKey = () => 'tbh-porcelain-bonechina-v1';
  porcelainBodyMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_physical_pars_fragment>',
      THREE.ShaderChunk.lights_physical_pars_fragment.replace(
        'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
        `float rawNL = dot( geometryNormal, directLight.direction );
\tfloat sssWrap = clamp( ( rawNL + 0.30 ) / 1.30, 0.0, 1.0 );
\tfloat sssScatter = smoothstep( 0.0, 0.72, 1.0 - max( rawNL, 0.0 ) ) * sssWrap;
\tvec3 sssTint = vec3( 1.0, 0.87, 0.77 );
\tvec3 ceramicIrradiance = irradiance + directLight.color * sssTint * ( sssScatter * 0.11 );
\treflectedLight.directDiffuse += ceramicIrradiance * BRDF_Lambert( material.diffuseColor );`,
      ),
    );
  };

  // 2. Satin Champagne-Bisque Hair (sculpted waves & chignon bun)
  const bisqueHairMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#D4C2AE'),
    vertexColors: true,
    roughness: 0.56,
    metalness: 0.0,
    clearcoat: 0.14,
    clearcoatRoughness: 0.36,
    sheen: 0.28,
    sheenColor: new THREE.Color('#F4ECE2'),
    sheenRoughness: 0.65,
    envMapIntensity: 0.42,
    bumpMap: bisqueGrain,
    bumpScale: 0.0008,
  });

  // 3. Refined Matte Warm Stone-Taupe Bisque Activewear (contrasts cleanly against glossy bare skin!)
  const bisqueActivewearMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#A8988B'),
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.82,
    metalness: 0.0,
    clearcoat: 0.0,
    sheen: 0.22,
    sheenColor: new THREE.Color('#DDD3C8'),
    sheenRoughness: 0.78,
    envMapIntensity: 0.28,
    bumpMap: bisqueGrain,
    bumpScale: 0.0012,
  });

  const travertineMaps = createTravertinePlinthMaps();

  const plinthMarbleMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#F8F4EE'),
    map: travertineMaps.map,
    bumpMap: travertineMaps.bumpMap,
    bumpScale: 0.003,
    roughness: 0.62,
    metalness: 0.02,
  });

  const plinthDrumMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#EAE1D6'),
    map: travertineMaps.map,
    bumpMap: travertineMaps.bumpMap,
    bumpScale: 0.004,
    roughness: 0.72,
    metalness: 0.02,
  });

  // 4. Shared Antique-Gold Collar & Plinth Trim
  const antiqueGoldMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#C6A476'),
    roughness: 0.26,
    metalness: 0.76,
    envMapIntensity: 1.05,
  });

  const disposables: Array<{ dispose: () => void }> = [
    glazeBump,
    bisqueGrain,
    travertineMaps,
    porcelainBodyMat,
    bisqueHairMat,
    bisqueActivewearMat,
    plinthMarbleMat,
    plinthDrumMat,
    antiqueGoldMat,
  ];

  const materialMap: Record<string, THREE.Material> = {
    PorcelainBody: porcelainBodyMat,
    PorcelainEyes: porcelainBodyMat,
    BisqueHair: bisqueHairMat,
    GoldHairRing: antiqueGoldMat,
    BisqueBra: bisqueActivewearMat,
    BisqueShorts: bisqueActivewearMat,
  };

  gltf.scene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      const key = materialMap[obj.name] ? obj.name : obj.parent?.name || '';
      const assigned = materialMap[key];
      if (assigned) {
        obj.material = assigned;
      }
      obj.castShadow = key !== 'PorcelainEyes';
      obj.receiveShadow = true;
      disposables.push(obj.geometry);
    }
  });

  const root = new THREE.Group();
  const figureGroup = new THREE.Group();
  root.add(figureGroup);

  // 1. Photorealistic CC0 studio figure (clean skin — placement markers indicate tattoo spots!)
  figureGroup.add(gltf.scene);

  // 2. Roman travertine fluted pedestal plinth with double antique gold inlay
  const plinth = buildFlutedPlinth(plinthMarbleMat, plinthDrumMat, antiqueGoldMat);
  figureGroup.add(plinth);
  plinth.traverse((obj) => {
    if (obj instanceof THREE.Mesh) disposables.push(obj.geometry);
  });

  // 3. Exact surface-snapped placement anchors from buildStudioFigure.py
  const rawAnchors = sculptureMeta.anchors as Record<
    PlacementId,
    {
      position: [number, number, number];
      normal: [number, number, number];
      preferredYaw: number;
      cameraHeight: number;
      cameraDistance: number;
    }
  >;

  const anchors = {} as Record<PlacementId, PlacementAnchorData>;
  (Object.keys(rawAnchors) as PlacementId[]).forEach((id) => {
    const a = rawAnchors[id];
    anchors[id] = {
      id,
      position: new THREE.Vector3(a.position[0], a.position[1], a.position[2]),
      normal: new THREE.Vector3(a.normal[0], a.normal[1], a.normal[2]).normalize(),
      preferredYaw: a.preferredYaw,
      cameraHeight: a.cameraHeight,
      cameraDistance: a.cameraDistance,
    };
  });

  // 4. Tapered Calligraphic Ink Ribbon (hidden on active chapter focus & 360° orbit so pins stay pure)
  const ribbonVectors = (sculptureMeta.ribbonPoints as Array<[number, number, number]>).map(
    (p) => new THREE.Vector3(p[0], p[1], p[2]),
  );
  const ribbonCurve = new THREE.CatmullRomCurve3(ribbonVectors, false, 'catmullrom', 0.5);
  const inkRibbonGeom = buildTaperedRibbonGeometry(ribbonCurve, 260, 0.0018, 10);
  const inkRibbonMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#8F3B47'),
    roughness: 0.34,
    metalness: 0.25,
    emissive: new THREE.Color('#7A2E38'),
    emissiveIntensity: 0.18,
    transparent: true,
    opacity: 0.36,
  });
  const inkRibbonMesh = new THREE.Mesh(inkRibbonGeom, inkRibbonMat);
  const inkRibbonTotalIndices = inkRibbonGeom.index ? inkRibbonGeom.index.count : 0;
  inkRibbonGeom.setDrawRange(0, 0);
  figureGroup.add(inkRibbonMesh);
  disposables.push(inkRibbonGeom, inkRibbonMat);

  // 5. Crisp brushed-rosewood/gold placement beacon pins (primary tattoo-location markers!)
  const diamondGeom = new THREE.OctahedronGeometry(0.0092, 0);
  diamondGeom.scale(0.85, 1.28, 0.58);
  const pinInnerRingGeom = new THREE.TorusGeometry(0.017, 0.0018, 12, 44);
  const pinOuterHaloGeom = new THREE.TorusGeometry(0.0275, 0.0013, 10, 48);
  const pinHitGeom = new THREE.SphereGeometry(0.075, 12, 10);
  const pinHitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
  disposables.push(diamondGeom, pinInnerRingGeom, pinOuterHaloGeom, pinHitGeom, pinHitMat);

  const pinRigs: PinRig[] = [];
  const hitTargets: THREE.Mesh[] = [];
  const zAxis = new THREE.Vector3(0, 0, 1);

  (Object.keys(anchors) as PlacementId[]).forEach((id) => {
    const anchor = anchors[id];
    const group = new THREE.Group();
    group.position.copy(anchor.position).addScaledVector(anchor.normal, 0.014);
    group.quaternion.setFromUnitVectors(zAxis, anchor.normal);

    const coreMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#B84A58'),
      emissive: new THREE.Color('#9E3342'),
      emissiveIntensity: 0.55,
      roughness: 0.22,
      metalness: 0.58,
      transparent: true,
      opacity: 0.78,
    });
    const innerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#8F3B47'),
      transparent: true,
      opacity: 0.58,
    });
    const haloMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#C4A582'),
      transparent: true,
      opacity: 0.32,
    });
    disposables.push(coreMat, innerMat, haloMat);

    const coreMesh = new THREE.Mesh(diamondGeom, coreMat);
    const innerRing = new THREE.Mesh(pinInnerRingGeom, innerMat);
    const outerHalo = new THREE.Mesh(pinOuterHaloGeom, haloMat);
    if (id === 'spine') {
      innerRing.scale.setScalar(0.82);
      outerHalo.scale.setScalar(0.82);
    }
    const hitMesh = new THREE.Mesh(pinHitGeom, pinHitMat);
    hitMesh.userData.chapterId = id;

    group.add(coreMesh, innerRing, outerHalo, hitMesh);
    figureGroup.add(group);
    hitTargets.push(hitMesh);

    pinRigs.push({
      id,
      group,
      coreMesh,
      innerRing,
      outerHalo,
      hitMesh,
    });
  });

  return {
    root,
    figureGroup,
    anchors,
    pinRigs,
    hitTargets,
    inkRibbonMesh,
    inkRibbonTotalIndices,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
