import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { loadSculpture, type SculptureBundle } from './buildSculpture';
import { createAlcoveShadowTexture } from './marbleTextures';
import { getSeasonConfig, type SeasonId } from '../data/seasons';
import type { PlacementId } from '../types';

export type ExploreViewPreset = 'full' | 'bust' | 'face';

export interface SceneCallbacks {
  onSelectPlacement: (id: PlacementId) => void;
  onHoverPlacement: (id: PlacementId | null) => void;
}

interface Keyframe {
  p: number;
  camPos: [number, number, number];
  lookAt: [number, number, number];
  yaw: number;
  desktopShift: number;
}

function smoothstep(t: number): number {
  const c = THREE.MathUtils.clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

export class GalleryScene {
  private container: HTMLElement;
  private callbacks: SceneCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sculpture: SculptureBundle | null = null;
  private keyframes: Keyframe[] = [];
  private keyLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private alcoveMesh: THREE.Mesh;
  private envRenderTarget: THREE.WebGLRenderTarget;
  private season: SeasonId = 'winter';
  private disposables: Array<{ dispose: () => void }> = [];
  private disposed = false;
  private lastWidth = 0;
  private lastHeight = 0;
  private resizeObserver: ResizeObserver | null = null;

  private rafId: number | null = null;
  private lastTime = performance.now();
  private elapsed = 0;

  // Hero framing showing the full crowned figure + fluted plinth comfortably beneath the 76px navbar
  private targetProgress = 0;
  private currentProgress = 0;
  private currentCamPos = new THREE.Vector3(-0.52, 1.0, 3.78);
  private currentLookAt = new THREE.Vector3(-0.52, 0.95, 0);
  private currentYaw = -0.14;
  private pointerX = 0;
  private pointerY = 0;
  private activeChapter: PlacementId | null = null;

  private freeExplore = false;
  private isDragging = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private orbitYaw = -0.14;
  private orbitPitch = 0.05;
  private orbitDistance = 3.78;
  private orbitTargetY = 0.95;
  private downTime = 0;

  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2(-10, -10);
  private hoveredPin: PlacementId | null = null;

  private onResizeBound: () => void;
  private onPointerMoveBound: (e: PointerEvent) => void;
  private onPointerDownBound: (e: PointerEvent) => void;
  private onPointerUpBound: (e: PointerEvent) => void;
  private onWheelBound: (e: WheelEvent) => void;

  constructor(container: HTMLElement, callbacks: SceneCallbacks, initialSeason: SeasonId = 'winter') {
    this.container = container;
    this.callbacks = callbacks;
    this.season = initialSeason;

    this.scene = new THREE.Scene();

    const { w, h } = this.measureViewport();
    this.lastWidth = w;
    this.lastHeight = h;
    this.camera = new THREE.PerspectiveCamera(32, w / h, 0.1, 40);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.78;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // Subtle museum gallery IBL reflections so Carrara marble sheen & antique gold catch light richly
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envRenderTarget = pmrem.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();

    // Sculptural porcelain gallery lighting (luminous ceramic catchlights + crisp bone-china silhouette relief)
    const hemi = new THREE.HemisphereLight('#FFF6EC', '#7C6C60', 0.28);
    this.scene.add(hemi);

    const cfg = getSeasonConfig(initialSeason);
    // Warm sculptural 3/4 key light modelling facial planes, collarbones, chignon waves & clearcoat gleam
    this.keyLight = new THREE.DirectionalLight(cfg.keyHex, Math.min(1.22, cfg.keyIntensity * 0.74));
    this.keyLight.position.set(3.4, 2.7, 1.35);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 0.5;
    this.keyLight.shadow.camera.far = 10;
    this.keyLight.shadow.camera.left = -0.75;
    this.keyLight.shadow.camera.right = 0.75;
    this.keyLight.shadow.camera.top = 2.0;
    this.keyLight.shadow.camera.bottom = -0.35;
    this.keyLight.shadow.bias = -0.00015;
    this.keyLight.shadow.normalBias = 0.004;
    this.keyLight.shadow.radius = 2.2;
    this.scene.add(this.keyLight);

    // Crisp seasonal back-rim separating the ivory porcelain silhouette cleanly from bright seasonal backdrops
    this.rimLight = new THREE.DirectionalLight(cfg.rimHex, Math.min(1.15, cfg.rimIntensity * 0.85));
    this.rimLight.position.set(-2.5, 2.35, -2.1);
    this.scene.add(this.rimLight);

    // Gentle warm bounce fill preserving delicate porcelain depth across cheeks & neck
    const fill = new THREE.DirectionalLight('#E6D6C6', 0.24);
    fill.position.set(-2.5, 0.95, 1.65);
    this.scene.add(fill);

    // Very soft contact shadow beneath travertine plinth (no harsh floor streak!)
    const floorGeom = new THREE.CircleGeometry(3.2, 64);
    const floorMat = new THREE.ShadowMaterial({ opacity: 0.08, color: new THREE.Color('#4A3F38') });
    const floor = new THREE.Mesh(floorGeom, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.24;
    floor.receiveShadow = true;
    this.scene.add(floor);
    this.disposables.push(floorGeom, floorMat);

    // Architectural depth alcove shadow behind the full silhouette (including crown & face) for bold relief
    const alcoveTex = createAlcoveShadowTexture();
    const alcoveGeom = new THREE.PlaneGeometry(2.3, 2.95);
    const alcoveMat = new THREE.MeshBasicMaterial({
      map: alcoveTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.96,
    });
    this.alcoveMesh = new THREE.Mesh(alcoveGeom, alcoveMat);
    this.alcoveMesh.position.set(0, 0.94, -0.68);
    this.scene.add(this.alcoveMesh);
    this.disposables.push(alcoveTex, alcoveGeom, alcoveMat);

    this.onResizeBound = this.handleResize.bind(this);
    this.onPointerMoveBound = this.handlePointerMove.bind(this);
    this.onPointerDownBound = this.handlePointerDown.bind(this);
    this.onPointerUpBound = this.handlePointerUp.bind(this);
    this.onWheelBound = this.handleWheel.bind(this);

    window.addEventListener('resize', this.onResizeBound);
    window.visualViewport?.addEventListener('resize', this.onResizeBound);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.container);
    }
    window.addEventListener('pointermove', this.onPointerMoveBound);
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDownBound);
    window.addEventListener('pointerup', this.onPointerUpBound);
    this.renderer.domElement.addEventListener('wheel', this.onWheelBound, { passive: true });

    requestAnimationFrame(() => {
      if (!this.disposed) this.handleResize();
    });

    loadSculpture()
      .then((bundle) => {
        if (this.disposed) {
          bundle.dispose();
          return;
        }
        this.sculpture = bundle;
        this.scene.add(bundle.root);
        this.applySeasonToSculpture(this.season);
        this.buildKeyframes(bundle);
        this.handleResize();
        const initial = this.sampleKeyframes(this.currentProgress);
        this.currentCamPos.copy(initial.camPos);
        this.currentLookAt.copy(initial.lookAt);
        this.currentYaw = initial.yaw;
        this.camera.position.copy(this.currentCamPos);
        this.camera.lookAt(this.currentLookAt);
        this.sculpture.figureGroup.rotation.y = this.currentYaw;
        this.renderer.render(this.scene, this.camera);
      })
      .catch((err) => {
        console.error('Failed to initialize Roman marble sculpture:', err);
      });

    this.animate();
  }

  private applySeasonToSculpture(season: SeasonId) {
    if (!this.sculpture) return;
    const cfg = getSeasonConfig(season);
    const rMat = this.sculpture.inkRibbonMesh.material as THREE.MeshStandardMaterial;
    rMat.color.set(cfg.ribbonHex);
    rMat.emissive.set(cfg.pinEmissive);
    for (const pin of this.sculpture.pinRigs) {
      const cMat = pin.coreMesh.material as THREE.MeshStandardMaterial;
      cMat.color.set(cfg.pinHex);
      cMat.emissive.set(cfg.pinEmissive);
      const iMat = pin.innerRing.material as THREE.MeshBasicMaterial;
      iMat.color.set(cfg.ribbonHex);
      const hMat = pin.outerHalo.material as THREE.MeshBasicMaterial;
      hMat.color.set(cfg.pinHex);
    }
  }

  public setSeason(season: SeasonId) {
    if (this.season === season) return;
    this.season = season;
    const cfg = getSeasonConfig(season);
    this.keyLight.color.set(cfg.keyHex);
    this.keyLight.intensity = Math.min(1.22, cfg.keyIntensity * 0.74);
    this.rimLight.color.set(cfg.rimHex);
    this.rimLight.intensity = Math.min(1.15, cfg.rimIntensity * 0.85);
    this.applySeasonToSculpture(season);
  }

  private buildKeyframes(bundle: SculptureBundle) {
    const a = bundle.anchors;
    this.keyframes = [
      {
        p: 0.0,
        camPos: [0.0, 1.0, 3.78],
        lookAt: [0.0, 0.95, 0.0],
        yaw: -0.14,
        desktopShift: -0.52,
      },
      {
        p: 0.11,
        camPos: [0.0, a.spine.cameraHeight + 0.06, a.spine.cameraDistance + 0.64],
        lookAt: [0.0, a.spine.position.y + 0.03, 0.0],
        yaw: a.spine.preferredYaw,
        desktopShift: 0.36,
      },
      {
        p: 0.22,
        camPos: [0.0, a['upper-arm'].cameraHeight + 0.03, a['upper-arm'].cameraDistance + 0.58],
        lookAt: [0.02, a['upper-arm'].position.y, 0.0],
        yaw: a['upper-arm'].preferredYaw,
        desktopShift: 0.2,
      },
      {
        p: 0.33,
        camPos: [0.0, a.ribs.cameraHeight + 0.02, a.ribs.cameraDistance + 0.26],
        lookAt: [-0.02, a.ribs.position.y + 0.01, 0.04],
        yaw: a.ribs.preferredYaw,
        desktopShift: 0.44,
      },
      {
        p: 0.45,
        camPos: [0.0, a['forearm-botanical'].cameraHeight + 0.04, a['forearm-botanical'].cameraDistance + 0.24],
        lookAt: [0.04, a['forearm-botanical'].position.y + 0.02, 0.04],
        yaw: a['forearm-botanical'].preferredYaw,
        desktopShift: 0.44,
      },
      {
        p: 0.56,
        camPos: [0.0, a['forearm-keepsake'].cameraHeight + 0.04, a['forearm-keepsake'].cameraDistance + 0.24],
        lookAt: [-0.04, a['forearm-keepsake'].position.y + 0.02, 0.04],
        yaw: a['forearm-keepsake'].preferredYaw,
        desktopShift: 0.44,
      },
      {
        p: 0.67,
        camPos: [0.0, a.wrist.cameraHeight + 0.04, a.wrist.cameraDistance + 0.26],
        lookAt: [0.04, a.wrist.position.y + 0.02, 0.04],
        yaw: a.wrist.preferredYaw,
        desktopShift: 0.42,
      },
      {
        p: 0.78,
        camPos: [0.0, a.thigh.cameraHeight + 0.05, a.thigh.cameraDistance + 0.28],
        lookAt: [-0.02, a.thigh.position.y, 0.02],
        yaw: a.thigh.preferredYaw,
        desktopShift: 0.46,
      },
      {
        p: 0.89,
        camPos: [0.0, a['lower-leg'].cameraHeight + 0.1, a['lower-leg'].cameraDistance + 0.3],
        lookAt: [0.02, a['lower-leg'].position.y + 0.04, 0.02],
        yaw: a['lower-leg'].preferredYaw,
        desktopShift: 0.46,
      },
      {
        p: 1.0,
        camPos: [0.0, 1.0, 3.78],
        lookAt: [0.0, 0.95, 0.0],
        yaw: -0.22,
        desktopShift: 0.0,
      },
    ];
  }

  public setProgress(p: number) {
    this.targetProgress = THREE.MathUtils.clamp(p, 0, 1);
  }

  public setActiveChapter(id: PlacementId | null) {
    this.activeChapter = id;
  }

  public setFreeExplore(enabled: boolean) {
    if (this.freeExplore === enabled) return;
    this.freeExplore = enabled;
    if (enabled) {
      this.setExplorePreset('full');
    }
    this.renderer.domElement.style.cursor = enabled ? 'grab' : 'default';
  }

  public setExplorePreset(preset: ExploreViewPreset) {
    if (preset === 'face') {
      this.orbitDistance = 0.94;
      this.orbitTargetY = 1.60;
      this.orbitPitch = 0.01;
      this.orbitYaw = -0.05;
    } else if (preset === 'bust') {
      this.orbitDistance = 1.68;
      this.orbitTargetY = 1.32;
      this.orbitPitch = 0.02;
      this.orbitYaw = -0.1;
    } else {
      this.orbitDistance = 3.78;
      this.orbitTargetY = 0.95;
      this.orbitPitch = 0.05;
      this.orbitYaw = -0.14;
    }
  }

  private measureViewport(): { w: number; h: number } {
    const cw = this.container.clientWidth;
    const ch = this.container.clientHeight;
    const w = cw >= 2 ? cw : Math.max(1, window.innerWidth || 1);
    const h = ch >= 2 ? ch : Math.max(1, window.innerHeight || 1);
    return { w, h };
  }

  private handleResize() {
    const { w, h } = this.measureViewport();
    if (w === this.lastWidth && h === this.lastHeight) return;
    this.lastWidth = w;
    this.lastHeight = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
  }

  private handlePointerMove(e: PointerEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    this.pointerX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.pointerNdc.set(this.pointerX, this.pointerY);

    if (this.freeExplore && this.isDragging) {
      const dx = e.clientX - this.dragStartX;
      const dy = e.clientY - this.dragStartY;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      if (e.shiftKey) {
        this.orbitTargetY = THREE.MathUtils.clamp(this.orbitTargetY + dy * 0.0028, 0.25, 1.62);
      } else {
        this.orbitYaw += dx * 0.0085;
        this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + dy * 0.006, -0.3, 0.7);
      }
      return;
    }

    if (!this.sculpture) return;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.sculpture.hitTargets, false);
    const nextHover = hits.length > 0 ? (hits[0].object.userData.chapterId as PlacementId) : null;
    if (nextHover !== this.hoveredPin) {
      this.hoveredPin = nextHover;
      this.callbacks.onHoverPlacement(nextHover);
      if (this.freeExplore) {
        this.renderer.domElement.style.cursor = nextHover ? 'pointer' : this.isDragging ? 'grabbing' : 'grab';
      }
    }
  }

  private handlePointerDown(e: PointerEvent) {
    this.downTime = performance.now();
    this.dragStartX = e.clientX;
    this.dragStartY = e.clientY;
    if (this.freeExplore) {
      this.isDragging = true;
      this.renderer.domElement.style.cursor = 'grabbing';
    }
  }

  private handlePointerUp(e: PointerEvent) {
    const clickDuration = performance.now() - this.downTime;
    const wasDragging = this.isDragging;
    this.isDragging = false;
    if (this.freeExplore && wasDragging) {
      this.renderer.domElement.style.cursor = this.hoveredPin ? 'pointer' : 'grab';
    }

    if (clickDuration < 260 && this.hoveredPin && this.freeExplore) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      if (
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom
      ) {
        this.callbacks.onSelectPlacement(this.hoveredPin);
      }
    }
  }

  private handleWheel(e: WheelEvent) {
    if (!this.freeExplore) return;
    this.orbitDistance = THREE.MathUtils.clamp(this.orbitDistance + e.deltaY * 0.002, 0.78, 4.4);
  }

  private sampleKeyframes(p: number) {
    const kfs = this.keyframes;
    if (kfs.length < 2) {
      const isDesktop = this.container.clientWidth >= 960;
      const shift = isDesktop ? -0.52 : 0;
      return {
        camPos: new THREE.Vector3(shift, 1.0, isDesktop ? 3.78 : 4.35),
        lookAt: new THREE.Vector3(shift, 0.95, 0),
        yaw: -0.14,
      };
    }

    let i = 0;
    while (i < kfs.length - 2 && p > kfs[i + 1].p) i++;
    const a = kfs[i];
    const b = kfs[i + 1];
    const localT = smoothstep((p - a.p) / Math.max(1e-5, b.p - a.p));

    const isDesktop = this.container.clientWidth >= 960;
    const shiftMult = isDesktop ? 1.0 : 0.0;
    const shift = THREE.MathUtils.lerp(a.desktopShift, b.desktopShift, localT) * shiftMult;
    const mobilePull = isDesktop ? 1.0 : 1.18;

    const camPos = new THREE.Vector3(
      THREE.MathUtils.lerp(a.camPos[0], b.camPos[0], localT) + shift,
      THREE.MathUtils.lerp(a.camPos[1], b.camPos[1], localT) - (isDesktop ? 0 : 0.08),
      THREE.MathUtils.lerp(a.camPos[2], b.camPos[2], localT) * mobilePull,
    );
    const lookAt = new THREE.Vector3(
      THREE.MathUtils.lerp(a.lookAt[0], b.lookAt[0], localT) + shift,
      THREE.MathUtils.lerp(a.lookAt[1], b.lookAt[1], localT),
      THREE.MathUtils.lerp(a.lookAt[2], b.lookAt[2], localT),
    );
    const yaw = THREE.MathUtils.lerp(a.yaw, b.yaw, localT);

    return { camPos, lookAt, yaw };
  }

  private animate = () => {
    this.rafId = requestAnimationFrame(this.animate);
    const cw = this.container.clientWidth;
    const ch = this.container.clientHeight;
    if (cw >= 2 && ch >= 2 && (cw !== this.lastWidth || ch !== this.lastHeight)) {
      this.handleResize();
    }
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    this.elapsed += dt;

    const damp = 1 - Math.exp(-5.8 * dt);
    this.currentProgress = THREE.MathUtils.lerp(this.currentProgress, this.targetProgress, damp);

    let desiredCam: THREE.Vector3;
    let desiredLook: THREE.Vector3;
    let desiredYaw: number;

    if (this.freeExplore) {
      const horiz = Math.cos(this.orbitPitch) * this.orbitDistance;
      desiredCam = new THREE.Vector3(0, this.orbitTargetY + Math.sin(this.orbitPitch) * this.orbitDistance, horiz);
      desiredLook = new THREE.Vector3(0, this.orbitTargetY, 0);
      desiredYaw = this.orbitYaw;
    } else {
      const sampled = this.sampleKeyframes(this.currentProgress);
      desiredCam = sampled.camPos;
      desiredLook = sampled.lookAt;
      desiredYaw = sampled.yaw + this.pointerX * 0.055;
      desiredCam.y += this.pointerY * 0.025;
    }

    this.currentCamPos.lerp(desiredCam, damp);
    this.currentLookAt.lerp(desiredLook, damp);
    this.currentYaw = THREE.MathUtils.lerp(this.currentYaw, desiredYaw, damp);

    this.camera.position.copy(this.currentCamPos);
    this.camera.lookAt(this.currentLookAt);

    if (this.sculpture) {
      this.sculpture.figureGroup.rotation.y = this.currentYaw;
      this.sculpture.figureGroup.position.y = Math.sin(this.elapsed * 0.85) * 0.005;

      const ribbonProgress = this.freeExplore
        ? 0.0
        : this.activeChapter
          ? 0.0
          : THREE.MathUtils.clamp((this.currentProgress - 0.05) * 1.12, 0, 1);
      const drawCount = Math.floor(this.sculpture.inkRibbonTotalIndices * ribbonProgress);
      this.sculpture.inkRibbonMesh.geometry.setDrawRange(0, drawCount);

      // Quiet, refined museum Hero (whisper-subtle pins when no chapter active); radiant on scroll chapters / 360°
      const onHero = !this.freeExplore && !this.activeChapter && this.currentProgress < 0.06;

      for (let i = 0; i < this.sculpture.pinRigs.length; i++) {
        const pin = this.sculpture.pinRigs[i];
        const isActive = this.activeChapter === pin.id;
        const isHover = this.hoveredPin === pin.id;
        const pulse = Math.sin(this.elapsed * 2.8 + i * 1.1) * 0.5 + 0.5;

        const targetScale = isActive ? 1.38 : isHover ? 1.22 : onHero ? 0.78 : 0.92;
        pin.group.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), damp * 1.4);

        const coreMat = pin.coreMesh.material as THREE.MeshStandardMaterial;
        coreMat.emissiveIntensity = isActive ? 0.95 + pulse * 0.35 : isHover ? 0.8 : 0.42 + pulse * 0.16;
        coreMat.opacity = isActive ? 1.0 : isHover ? 0.95 : onHero ? 0.68 : 0.82;

        const baseRing = pin.id === 'spine' ? 0.82 : 1.0;
        pin.innerRing.scale.setScalar(baseRing);
        const haloScale = (isActive ? 1.2 + pulse * 0.36 : isHover ? 1.16 : 0.98 + pulse * 0.14) * baseRing;
        pin.outerHalo.scale.setScalar(haloScale);
        const haloMat = pin.outerHalo.material as THREE.MeshBasicMaterial;
        haloMat.opacity = isActive ? 0.62 - pulse * 0.2 : isHover ? 0.48 : onHero ? 0.26 : 0.32;

        const innerMat = pin.innerRing.material as THREE.MeshBasicMaterial;
        innerMat.opacity = isActive ? 0.95 : onHero ? 0.45 : 0.7;
      }
    }

    // Keep architectural depth shadow centered behind the statue at every camera shift
    this.alcoveMesh.position.x = 0;
    this.alcoveMesh.position.y = 0.94;

    this.renderer.render(this.scene, this.camera);
  };

  public dispose() {
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    window.removeEventListener('resize', this.onResizeBound);
    window.visualViewport?.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDownBound);
    window.removeEventListener('pointerup', this.onPointerUpBound);
    this.renderer.domElement.removeEventListener('wheel', this.onWheelBound);
    if (this.sculpture) {
      this.sculpture.dispose();
      this.sculpture = null;
    }
    this.envRenderTarget.dispose();
    this.disposables.forEach((d) => d.dispose());
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
