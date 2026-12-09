import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RotateCcw, Crown, Pause, Play } from 'lucide-react';
import { getAvatarById } from '../data/tables';
import { sound } from '../utils/sound';

export interface WishTreeSceneStudent {
  id: string;
  name: string;
  avatarId: string;
  totalStarsEarned: number;
  completedCount: number;
  wishNote?: string;
}

interface WishTree3DSceneProps {
  students: WishTreeSceneStudent[];
  selectedId: string | null;
  currentStudentId: string | null;
  verifiedTablesCount?: number;
  onSelectStudent: (studentId: string) => void;
}

interface OrnamentSlot3D {
  y: number;
  angle: number;
  radius: number;
  color: number;
}

// 14 ornament positions spiraling around tiers 2..5 on the outer tree surface
const ORNAMENT_SLOTS_3D: OrnamentSlot3D[] = [
  // Upper-mid tier
  { y: 3.92, angle: 0.35, radius: 0.66, color: 0xf43f5e },
  { y: 3.72, angle: 2.45, radius: 0.74, color: 0x38bdf8 },
  { y: 3.56, angle: 4.55, radius: 0.80, color: 0xfbbf24 },
  // Mid tier
  { y: 3.08, angle: -0.45, radius: 1.02, color: 0xa855f7 },
  { y: 2.95, angle: 1.15, radius: 1.08, color: 0xfb7185 },
  { y: 2.86, angle: 2.75, radius: 1.12, color: 0x2dd4bf },
  { y: 2.78, angle: 4.25, radius: 1.15, color: 0xf97316 },
  // Lower-mid tier
  { y: 2.24, angle: 0.12, radius: 1.38, color: 0x60a5fa },
  { y: 2.15, angle: 1.48, radius: 1.42, color: 0xf43f5e },
  { y: 2.08, angle: 2.95, radius: 1.45, color: 0x34d399 },
  { y: 2.02, angle: 4.45, radius: 1.47, color: 0xfbbf24 },
  // Bottom lush tier
  { y: 1.44, angle: -0.62, radius: 1.73, color: 0xec4899 },
  { y: 1.38, angle: 1.05, radius: 1.76, color: 0x38bdf8 },
  { y: 1.34, angle: 3.15, radius: 1.78, color: 0xa855f7 },
];

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = ext
      ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '')
      : '';
    const isSoft =
      /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return isSoft;
  } catch {
    return true;
  }
}

function createRadialTexture(
  size: number,
  stops: Array<[number, string]>
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = size / 2;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    for (const [offset, color] of stops) {
      grad.addColorStop(offset, color);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBarkTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#5c3317';
    ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 42; i++) {
      const x = (i * 19) % 128;
      const w = 2 + (i % 4);
      ctx.fillStyle = i % 2 === 0 ? '#45240e' : '#6e4020';
      ctx.fillRect(x, 0, w, 128);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFoliageTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#22c55e');
    grad.addColorStop(0.65, '#15803d');
    grad.addColorStop(0.92, '#14532d');
    grad.addColorStop(1, '#dcfce7'); // subtle frosted edge near tip
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 320; i++) {
      const x = (i * 37) % 256;
      const y = (i * 53) % 240;
      ctx.fillStyle =
        i % 3 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(6, 78, 59, 0.22)';
      ctx.fillRect(x, y, 3, 10);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTopperLabelTexture(student: WishTreeSceneStudent | null): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 144;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 512, 144);
    // Pill badge backing (high contrast gold & deep navy)
    const rx = 18;
    const rw = 476;
    const rh = 112;
    const ry = 16;
    const rad = 28;
    ctx.beginPath();
    ctx.moveTo(rx + rad, ry);
    ctx.lineTo(rx + rw - rad, ry);
    ctx.quadraticCurveTo(rx + rw, ry, rx + rw, ry + rad);
    ctx.lineTo(rx + rw, ry + rh - rad);
    ctx.quadraticCurveTo(rx + rw, ry + rh, rx + rw - rad, ry + rh);
    ctx.lineTo(rx + rad, ry + rh);
    ctx.quadraticCurveTo(rx, ry + rh, rx, ry + rh - rad);
    ctx.lineTo(rx, ry + rad);
    ctx.quadraticCurveTo(rx, ry, rx + rad, ry);
    ctx.closePath();

    ctx.fillStyle = 'rgba(12, 26, 56, 0.92)';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#fbbf24';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (student) {
      const emoji = getAvatarById(student.avatarId).emoji;
      ctx.fillStyle = '#fde68a';
      ctx.font = '700 22px system-ui, sans-serif';
      ctx.fillText('👑 ОРОЙН ОД', 256, 46);

      ctx.fillStyle = '#ffffff';
      ctx.font = '800 32px system-ui, sans-serif';
      const displayName =
        student.name.length > 15 ? `${student.name.slice(0, 14)}…` : student.name;
      ctx.fillText(`${emoji} ${displayName} · ${student.totalStarsEarned} ⭐`, 256, 92);
    } else {
      ctx.fillStyle = '#fde68a';
      ctx.font = '800 26px system-ui, sans-serif';
      ctx.fillText('🌟 Оройн од хүлээж байна!', 256, 72);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createOrnamentBadgeTexture(
  emoji: string,
  rankNum: number,
  isSelected: boolean
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 160, 160);
    ctx.beginPath();
    ctx.arc(80, 80, 68, 0, Math.PI * 2);
    ctx.fillStyle = isSelected ? '#fef08a' : '#ffffff';
    ctx.fill();
    ctx.lineWidth = isSelected ? 10 : 6;
    ctx.strokeStyle = isSelected ? '#f59e0b' : '#0f172a';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '68px system-ui, sans-serif';
    ctx.fillText(emoji, 80, 74);

    // Small rank tag near bottom edge
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(48, 114, 64, 30, 12);
    ctx.fill();
    ctx.fillStyle = '#fde047';
    ctx.font = '800 20px system-ui, sans-serif';
    ctx.fillText(`#${rankNum}`, 80, 130);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export const WishTree3DScene: React.FC<WishTree3DSceneProps> = ({
  students,
  selectedId,
  currentStudentId,
  verifiedTablesCount = 0,
  onSelectStudent,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [autoSpin, setAutoSpin] = useState<boolean>(true);
  const [webglError, setWebglError] = useState<boolean>(false);

  // Refs so Three.js scene stays alive without context rebuild when data/selection changes
  const studentsRef = useRef(students);
  const selectedIdRef = useRef(selectedId);
  const verifiedCountRef = useRef(verifiedTablesCount);
  const onSelectRef = useRef(onSelectStudent);
  const autoSpinRef = useRef(autoSpin);

  const syncOrnamentsVisualRef = useRef<(() => void) | null>(null);
  const focusTargetRef = useRef<((studentId: string | null, forceReset?: boolean) => void) | null>(null);

  useEffect(() => {
    studentsRef.current = students;
    syncOrnamentsVisualRef.current?.();
  }, [students]);

  useEffect(() => {
    verifiedCountRef.current = verifiedTablesCount;
    syncOrnamentsVisualRef.current?.();
  }, [verifiedTablesCount]);

  useEffect(() => {
    selectedIdRef.current = selectedId;
    syncOrnamentsVisualRef.current?.();
    if (selectedId) {
      focusTargetRef.current?.(selectedId, false);
    }
  }, [selectedId]);

  useEffect(() => {
    onSelectRef.current = onSelectStudent;
  }, [onSelectStudent]);

  useEffect(() => {
    autoSpinRef.current = autoSpin;
  }, [autoSpin]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    if (isSoftwareGl) {
      setAutoSpin(false);
      autoSpinRef.current = false;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglError(true);
      return;
    }

    const width = Math.max(container.clientWidth, 300);
    const height = Math.max(container.clientHeight, 320);
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const disposables: {
      geometries: THREE.BufferGeometry[];
      materials: THREE.Material[];
      textures: THREE.Texture[];
    } = { geometries: [], materials: [], textures: [] };

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      disposables.geometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      disposables.materials.push(m);
      return m;
    };
    const trackTex = <T extends THREE.Texture>(t: T): T => {
      disposables.textures.push(t);
      return t;
    };

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1d3a);
    scene.fog = new THREE.FogExp2(0x0b1d3a, 0.032);

    const pmremGen = new THREE.PMREMGenerator(renderer);
    const envRT = pmremGen.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    if ('environmentIntensity' in scene) {
      (scene as THREE.Scene & { environmentIntensity: number }).environmentIntensity = 0.65;
    }
    pmremGen.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 60);
    const defaultCamPos = new THREE.Vector3(0, 3.4, 8.1);
    const defaultTarget = new THREE.Vector3(0, 2.75, 0);
    camera.position.copy(defaultCamPos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(defaultTarget);
    controls.enablePan = false;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 4.2;
    controls.maxDistance = 12.2;
    controls.minPolarAngle = 0.28;
    controls.maxPolarAngle = Math.PI * 0.485;
    controls.update();

    // Lighting rig: cool night sky hemisphere + warm golden studio key + cool rim + star apex glow
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x162d47, 0.8);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1d6, 2.0);
    keyLight.position.set(5.5, 9.5, 6.5);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 25;
      keyLight.shadow.camera.left = -4.5;
      keyLight.shadow.camera.right = 4.5;
      keyLight.shadow.camera.top = 7;
      keyLight.shadow.camera.bottom = -2;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.85);
    rimLight.position.set(-6, 5.5, -5.5);
    scene.add(rimLight);

    const topperLight = new THREE.PointLight(0xfde047, 3.2, 8.5, 1.6);
    topperLight.position.set(0, 5.3, 0);
    scene.add(topperLight);

    // Ground snowy landscape mound + soft contact shadow
    const snowGroundGeo = trackGeo(new THREE.CylinderGeometry(8.5, 9.5, 0.6, 48));
    const snowGroundMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe2f1ff,
        roughness: 0.88,
        metalness: 0.02,
      })
    );
    const snowGround = new THREE.Mesh(snowGroundGeo, snowGroundMat);
    snowGround.position.set(0, -0.3, 0);
    snowGround.receiveShadow = true;
    scene.add(snowGround);

    const contactShadowTex = trackTex(
      createRadialTexture(128, [
        [0, 'rgba(6, 18, 40, 0.62)'],
        [0.55, 'rgba(6, 18, 40, 0.25)'],
        [1, 'rgba(6, 18, 40, 0)'],
      ])
    );
    const contactShadowGeo = trackGeo(new THREE.PlaneGeometry(5.2, 5.2));
    const contactShadowMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        transparent: true,
        depthWrite: false,
      })
    );
    const contactShadow = new THREE.Mesh(contactShadowGeo, contactShadowMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.012;
    scene.add(contactShadow);

    // Master Tree Group (bottom-grounded at y = 0)
    const treeGroup = new THREE.Group();
    scene.add(treeGroup);

    // Decorative tree stand plinth
    const standMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xb91c1c,
        roughness: 0.42,
        metalness: 0.2,
      })
    );
    const goldMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        roughness: 0.25,
        metalness: 0.82,
      })
    );
    const standBase = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.62, 0.78, 0.26, 28)),
      standMat
    );
    standBase.position.y = 0.13;
    standBase.castShadow = true;
    standBase.receiveShadow = true;
    treeGroup.add(standBase);

    const standTrim = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.63, 0.045, 12, 32)),
      goldMat
    );
    standTrim.rotation.x = Math.PI / 2;
    standTrim.position.y = 0.25;
    treeGroup.add(standTrim);

    // Bark Trunk
    const barkTex = trackTex(createBarkTexture());
    const trunkMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: barkTex,
        roughness: 0.9,
        metalness: 0.02,
      })
    );
    const trunk = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.18, 0.28, 0.95, 18)),
      trunkMat
    );
    trunk.position.y = 0.65;
    trunk.castShadow = true;
    treeGroup.add(trunk);

    // 5 Sculpted Evergreen Tiers with ruffled silhouettes
    const foliageTex = trackTex(createFoliageTexture());
    const tierConfigs = [
      { y: 1.55, r: 2.02, h: 1.48, tint: 0x166534, rot: 0.0 },
      { y: 2.38, r: 1.66, h: 1.32, tint: 0x15803d, rot: 0.4 },
      { y: 3.12, r: 1.30, h: 1.16, tint: 0x16a34a, rot: 0.8 },
      { y: 3.78, r: 0.96, h: 1.0, tint: 0x22c55e, rot: 1.2 },
      { y: 4.38, r: 0.62, h: 0.88, tint: 0x4ade80, rot: 1.6 },
    ];

    tierConfigs.forEach((cfg) => {
      const tierGeo = trackGeo(
        new THREE.CylinderGeometry(0.06, cfg.r, cfg.h, 24, 3, false)
      );
      // Organic bough ruffle on lower vertices
      const posAttr = tierGeo.attributes.position;
      for (let i = 0; i < posAttr.count; i++) {
        const vx = posAttr.getX(i);
        const vy = posAttr.getY(i);
        const vz = posAttr.getZ(i);
        const rad = Math.hypot(vx, vz);
        if (rad > 0.15) {
          const ang = Math.atan2(vz, vx);
          const wave = 1 + 0.08 * Math.sin(ang * 8) + 0.04 * Math.cos(ang * 5);
          posAttr.setX(i, vx * wave);
          posAttr.setZ(i, vz * wave);
          if (vy < 0) {
            posAttr.setY(i, vy + 0.05 * Math.sin(ang * 8));
          }
        }
      }
      tierGeo.computeVertexNormals();

      const tierMat = trackMat(
        new THREE.MeshStandardMaterial({
          map: foliageTex,
          color: cfg.tint,
          roughness: 0.78,
          metalness: 0.04,
        })
      );
      const tierMesh = new THREE.Mesh(tierGeo, tierMat);
      tierMesh.position.y = cfg.y;
      tierMesh.rotation.y = cfg.rot;
      tierMesh.castShadow = true;
      tierMesh.receiveShadow = true;
      treeGroup.add(tierMesh);
    });

    // Wrapped 3D Gift Boxes around base
    const giftSpecs = [
      { x: -1.35, z: 0.95, w: 0.56, h: 0.44, d: 0.56, box: 0xe11d48, rib: 0xfde047, rot: 0.4 },
      { x: 1.42, z: 0.85, w: 0.62, h: 0.36, d: 0.50, box: 0x0284c7, rib: 0xffffff, rot: -0.35 },
      { x: 0.45, z: 1.45, w: 0.46, h: 0.42, d: 0.46, box: 0x7c3aed, rib: 0xfbbf24, rot: 0.2 },
      { x: -0.75, z: -1.35, w: 0.58, h: 0.48, d: 0.54, box: 0x059669, rib: 0xfde68a, rot: 0.6 },
      { x: 1.15, z: -1.12, w: 0.50, h: 0.38, d: 0.52, box: 0xd97706, rib: 0xffffff, rot: -0.5 },
    ];
    giftSpecs.forEach((g) => {
      const gGroup = new THREE.Group();
      const boxMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: g.box,
          roughness: 0.45,
          metalness: 0.08,
        })
      );
      const ribMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: g.rib,
          roughness: 0.3,
          metalness: 0.45,
        })
      );
      const boxMesh = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(g.w, g.h, g.d)),
        boxMat
      );
      boxMesh.position.y = g.h / 2;
      boxMesh.castShadow = true;
      boxMesh.receiveShadow = true;
      gGroup.add(boxMesh);

      const rib1 = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(g.w + 0.02, g.h + 0.02, g.d * 0.18)),
        ribMat
      );
      rib1.position.y = g.h / 2;
      gGroup.add(rib1);

      const rib2 = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(g.w * 0.18, g.h + 0.02, g.d + 0.02)),
        ribMat
      );
      rib2.position.y = g.h / 2;
      gGroup.add(rib2);

      const bow = new THREE.Mesh(
        trackGeo(new THREE.TorusKnotGeometry(0.085, 0.025, 36, 8, 2, 3)),
        ribMat
      );
      bow.position.y = g.h + 0.05;
      gGroup.add(bow);

      gGroup.position.set(g.x, 0, g.z);
      gGroup.rotation.y = g.rot;
      treeGroup.add(gGroup);
    });

    // Spiral 3D Golden Garland + Fairy Light Bulbs
    const spiralPoints: THREE.Vector3[] = [];
    const turns = 4.2;
    const steps = 80;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const y = 1.05 + t * 3.65;
      const r = 1.98 * (1 - t * 0.78);
      const ang = t * Math.PI * 2 * turns;
      spiralPoints.push(new THREE.Vector3(Math.cos(ang) * r, y, Math.sin(ang) * r));
    }
    const garlandCurve = new THREE.CatmullRomCurve3(spiralPoints);
    const garlandGeo = trackGeo(new THREE.TubeGeometry(garlandCurve, 96, 0.032, 8, false));
    const garlandMesh = new THREE.Mesh(garlandGeo, goldMat);
    treeGroup.add(garlandMesh);

    const fairyPalette = [0xfef08a, 0x38bdf8, 0xfb7185, 0x4ade80];
    const bulbGeo = trackGeo(new THREE.SphereGeometry(0.052, 10, 10));
    const bulbMats = fairyPalette.map((col) =>
      trackMat(
        new THREE.MeshStandardMaterial({
          color: col,
          emissive: col,
          emissiveIntensity: 1.4,
          roughness: 0.2,
        })
      )
    );
    const fairyBulbs: THREE.Mesh[] = [];
    for (let i = 1; i < 28; i++) {
      const pt = garlandCurve.getPointAt(i / 28);
      const bulb = new THREE.Mesh(bulbGeo, bulbMats[i % bulbMats.length]);
      bulb.position.copy(pt).multiplyScalar(1.02);
      bulb.position.y = pt.y;
      treeGroup.add(bulb);
      fairyBulbs.push(bulb);
    }

    // Extruded Beveled 5-Point Star Topper (#1 Student)
    const starShape = new THREE.Shape();
    const outerR = 0.42;
    const innerR = 0.19;
    for (let i = 0; i < 10; i++) {
      const ang = (i * Math.PI) / 5 + Math.PI / 2;
      const r = i % 2 === 0 ? outerR : innerR;
      const sx = Math.cos(ang) * r;
      const sy = Math.sin(ang) * r;
      if (i === 0) starShape.moveTo(sx, sy);
      else starShape.lineTo(sx, sy);
    }
    starShape.closePath();

    const starGeo = trackGeo(
      new THREE.ExtrudeGeometry(starShape, {
        depth: 0.1,
        bevelEnabled: true,
        bevelThickness: 0.035,
        bevelSize: 0.03,
        bevelSegments: 3,
      })
    );
    starGeo.center();

    const topperGroup = new THREE.Group();
    topperGroup.position.set(0, 5.26, 0);
    treeGroup.add(topperGroup);

    const starMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.65,
        metalness: 0.78,
        roughness: 0.18,
      })
    );
    const starMesh = new THREE.Mesh(starGeo, starMat);
    starMesh.userData = { slotIndex: -1 };
    topperGroup.add(starMesh);

    const starCollar = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.08, 0.11, 0.25, 16)),
      goldMat
    );
    starCollar.position.y = -0.35;
    topperGroup.add(starCollar);

    const starHalo = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.55, 0.02, 10, 36)),
      trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          transparent: true,
          opacity: 0.55,
        })
      )
    );
    topperGroup.add(starHalo);

    // Floating Nameplate Sprite directly above the Topper Star
    let topperLabelTex = trackTex(createTopperLabelTexture(studentsRef.current[0] || null));
    const topperSpriteMat = trackMat(
      new THREE.SpriteMaterial({
        map: topperLabelTex,
        transparent: true,
        depthTest: false,
      })
    );
    const topperSprite = new THREE.Sprite(topperSpriteMat);
    topperSprite.scale.set(2.55, 0.72, 1);
    topperSprite.position.set(0, 0.85, 0);
    topperSprite.renderOrder = 10;
    topperGroup.add(topperSprite);

    // 14 Interactive 3D Bauble Ornaments (#2..#15 Students)
    interface OrnamentNode {
      group: THREE.Group;
      sphere: THREE.Mesh;
      sphereMat: THREE.MeshPhysicalMaterial;
      halo: THREE.Mesh;
      badgeSprite: THREE.Sprite;
      badgeMat: THREE.SpriteMaterial;
      badgeTex: THREE.CanvasTexture | null;
      slot: OrnamentSlot3D;
    }

    const ornamentNodes: OrnamentNode[] = [];
    const clickableMeshes: THREE.Object3D[] = [starMesh];
    const baubleGeo = trackGeo(new THREE.SphereGeometry(0.18, 24, 18));
    const capGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.068, 0.06, 12));
    const hookGeo = trackGeo(new THREE.TorusGeometry(0.042, 0.012, 8, 16));
    const haloGeo = trackGeo(new THREE.TorusGeometry(0.24, 0.022, 10, 28));

    ORNAMENT_SLOTS_3D.forEach((slot, idx) => {
      const oGroup = new THREE.Group();
      const ox = Math.cos(slot.angle) * slot.radius;
      const oz = Math.sin(slot.angle) * slot.radius;
      oGroup.position.set(ox, slot.y, oz);
      treeGroup.add(oGroup);

      const sphereMat = trackMat(
        new THREE.MeshPhysicalMaterial({
          color: slot.color,
          roughness: 0.2,
          metalness: 0.35,
          clearcoat: 0.85,
          clearcoatRoughness: 0.15,
        })
      );
      const sphere = new THREE.Mesh(baubleGeo, sphereMat);
      sphere.castShadow = true;
      sphere.userData = { slotIndex: idx };
      oGroup.add(sphere);
      clickableMeshes.push(sphere);

      const cap = new THREE.Mesh(capGeo, goldMat);
      cap.position.y = 0.18;
      oGroup.add(cap);

      const hook = new THREE.Mesh(hookGeo, goldMat);
      hook.position.y = 0.235;
      oGroup.add(hook);

      const haloMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          transparent: true,
          opacity: 0.9,
        })
      );
      const halo = new THREE.Mesh(haloGeo, haloMat);
      halo.visible = false;
      halo.lookAt(ox * 2, slot.y, oz * 2);
      oGroup.add(halo);

      const badgeMat = trackMat(
        new THREE.SpriteMaterial({
          transparent: true,
          depthTest: false,
        })
      );
      const badgeSprite = new THREE.Sprite(badgeMat);
      badgeSprite.scale.set(0.36, 0.36, 1);
      // Offset outward slightly from bauble surface so badge sits neatly over front of ornament
      const outDir = new THREE.Vector3(ox, 0, oz).normalize();
      badgeSprite.position.set(outDir.x * 0.22, 0.02, outDir.z * 0.22);
      badgeSprite.visible = false;
      badgeSprite.renderOrder = 8;
      badgeSprite.userData = { slotIndex: idx };
      oGroup.add(badgeSprite);
      clickableMeshes.push(badgeSprite);

      ornamentNodes.push({
        group: oGroup,
        sphere,
        sphereMat,
        halo,
        badgeSprite,
        badgeMat,
        badgeTex: null,
        slot,
      });
    });

    // Unlockable Adventure Milestone Decorations (3, 6, 10 verified tables)
    // 1. 3+ tables: Glowing Ice-Crystal Snowflake Ring & Crystals
    const milestoneSnowGroup = new THREE.Group();
    const crystalMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xe0f2fe,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.45,
        roughness: 0.12,
        metalness: 0.25,
        clearcoat: 1,
      })
    );
    const crystalRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(2.15, 0.032, 10, 48)),
      crystalMat
    );
    crystalRing.rotation.x = Math.PI / 2;
    crystalRing.position.y = 0.08;
    milestoneSnowGroup.add(crystalRing);

    const crystalGeo = trackGeo(new THREE.OctahedronGeometry(0.11, 0));
    const crystalMeshes: THREE.Mesh[] = [];
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + 0.3;
      const tierR = i % 2 === 0 ? 1.55 : 0.95;
      const tierY = i % 2 === 0 ? 1.78 : 3.35;
      const cm = new THREE.Mesh(crystalGeo, crystalMat);
      cm.position.set(Math.cos(ang) * tierR, tierY, Math.sin(ang) * tierR);
      milestoneSnowGroup.add(cm);
      crystalMeshes.push(cm);
    }
    milestoneSnowGroup.visible = false;
    treeGroup.add(milestoneSnowGroup);

    // 2. 6+ tables: Golden-Crimson Festive Bells around mid boughs
    const milestoneBellsGroup = new THREE.Group();
    const bellMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        emissive: 0xd97706,
        emissiveIntensity: 0.25,
        roughness: 0.22,
        metalness: 0.85,
      })
    );
    const ribbonRedMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe11d48,
        roughness: 0.35,
        metalness: 0.15,
      })
    );
    const bellBodyGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.13, 0.18, 14));
    const bellRibbonGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.04, 0.06));
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + 0.55;
      const r = i % 2 === 0 ? 1.24 : 1.68;
      const y = i % 2 === 0 ? 2.52 : 1.66;
      const bellWrap = new THREE.Group();
      bellWrap.position.set(Math.cos(ang) * r, y, Math.sin(ang) * r);
      const bBody = new THREE.Mesh(bellBodyGeo, bellMat);
      const bTop = new THREE.Mesh(bellRibbonGeo, ribbonRedMat);
      bTop.position.y = 0.1;
      bellWrap.add(bBody, bTop);
      milestoneBellsGroup.add(bellWrap);
    }
    milestoneBellsGroup.visible = false;
    treeGroup.add(milestoneBellsGroup);

    // 3. 10 tables: Celestial Golden Crown Halo & Orbiting Gems above Apex
    const milestoneCrownGroup = new THREE.Group();
    milestoneCrownGroup.position.set(0, 5.26, 0);
    const crownRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.72, 0.025, 10, 42)),
      goldMat
    );
    crownRing.rotation.x = Math.PI * 0.42;
    milestoneCrownGroup.add(crownRing);

    const crownGemGeo = trackGeo(new THREE.OctahedronGeometry(0.075, 0));
    const crownGemMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf43f5e,
        emissive: 0xf43f5e,
        emissiveIntensity: 0.6,
        roughness: 0.15,
        metalness: 0.5,
      })
    );
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const gem = new THREE.Mesh(crownGemGeo, crownGemMat);
      gem.position.set(Math.cos(ang) * 0.72, 0.06, Math.sin(ang) * 0.72);
      milestoneCrownGroup.add(gem);
    }
    milestoneCrownGroup.visible = false;
    treeGroup.add(milestoneCrownGroup);

    // Gentle Snowfall Particles
    const snowTex = trackTex(
      createRadialTexture(64, [
        [0, 'rgba(255,255,255,0.95)'],
        [0.45, 'rgba(224,242,254,0.65)'],
        [1, 'rgba(255,255,255,0)'],
      ])
    );
    const snowCount = isSoftwareGl ? 75 : 170;
    const snowPositions = new Float32Array(snowCount * 3);
    const snowSpeeds = new Float32Array(snowCount);
    for (let i = 0; i < snowCount; i++) {
      snowPositions[i * 3] = (Math.random() - 0.5) * 14;
      snowPositions[i * 3 + 1] = Math.random() * 8;
      snowPositions[i * 3 + 2] = (Math.random() - 0.5) * 14;
      snowSpeeds[i] = 0.35 + Math.random() * 0.45;
    }
    const snowGeo = trackGeo(new THREE.BufferGeometry());
    snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
    const snowMat = trackMat(
      new THREE.PointsMaterial({
        map: snowTex,
        size: 0.16,
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
      })
    );
    const snowPoints = new THREE.Points(snowGeo, snowMat);
    scene.add(snowPoints);

    // Sync student ornaments, badges & topper label imperatively without touching WebGL context
    const syncOrnamentsVisual = () => {
      const list = studentsRef.current;
      const top = list[0] || null;
      const selected = selectedIdRef.current;

      const nextTopperTex = createTopperLabelTexture(top);
      topperSpriteMat.map = nextTopperTex;
      topperSpriteMat.needsUpdate = true;
      topperLabelTex.dispose();
      topperLabelTex = nextTopperTex;
      disposables.textures.push(nextTopperTex);

      const isTopSelected = Boolean(top && selected === top.id);
      starHalo.visible = isTopSelected || Boolean(top);
      starMat.emissiveIntensity = isTopSelected ? 1.1 : 0.65;

      ornamentNodes.forEach((node, idx) => {
        const st = list[idx + 1] || null;
        if (!st) {
          node.group.scale.setScalar(0.72);
          node.sphereMat.opacity = 0.45;
          node.sphereMat.transparent = true;
          node.sphereMat.emissiveIntensity = 0;
          node.halo.visible = false;
          node.badgeSprite.visible = false;
          return;
        }
        const isSel = selected === st.id;
        node.group.scale.setScalar(isSel ? 1.24 : 1.0);
        node.sphereMat.transparent = false;
        node.sphereMat.opacity = 1;
        node.sphereMat.emissive = new THREE.Color(isSel ? 0xfbbf24 : 0x000000);
        node.sphereMat.emissiveIntensity = isSel ? 0.38 : 0;
        node.halo.visible = isSel;

        const emoji = getAvatarById(st.avatarId).emoji;
        const nextBadgeTex = createOrnamentBadgeTexture(emoji, idx + 2, isSel);
        if (node.badgeTex) {
          node.badgeTex.dispose();
        }
        node.badgeTex = nextBadgeTex;
        node.badgeMat.map = nextBadgeTex;
        node.badgeMat.needsUpdate = true;
        node.badgeSprite.visible = true;
      });

      const vCount = verifiedCountRef.current || 0;
      milestoneSnowGroup.visible = vCount >= 3;
      milestoneBellsGroup.visible = vCount >= 6;
      milestoneCrownGroup.visible = vCount >= 10;
    };
    syncOrnamentsVisualRef.current = syncOrnamentsVisual;
    syncOrnamentsVisual();

    // Smooth camera focus animation (canceled immediately on manual orbit)
    let animTargetCamPos: THREE.Vector3 | null = null;
    let animTargetLookAt: THREE.Vector3 | null = null;

    const focusTarget = (targetStudentId: string | null, forceReset = false) => {
      if (forceReset) {
        animTargetCamPos = defaultCamPos.clone();
        animTargetLookAt = defaultTarget.clone();
        return;
      }
      if (!targetStudentId) return;
      const list = studentsRef.current;
      const idx = list.findIndex((s) => s.id === targetStudentId);
      if (idx === -1) return;
      if (idx === 0) {
        animTargetCamPos = new THREE.Vector3(0, 5.1, 4.9);
        animTargetLookAt = new THREE.Vector3(0, 4.75, 0);
        return;
      }
      const slot = ORNAMENT_SLOTS_3D[idx - 1];
      if (!slot) return;
      // Compute world direction of that ornament taking current treeGroup rotation into account
      const worldAngle = slot.angle + treeGroup.rotation.y;
      const dist = 4.9;
      animTargetCamPos = new THREE.Vector3(
        Math.cos(worldAngle) * dist,
        Math.max(1.8, slot.y + 0.45),
        Math.sin(worldAngle) * dist
      );
      animTargetLookAt = new THREE.Vector3(0, Math.min(3.8, Math.max(1.6, slot.y)), 0);
    };
    focusTargetRef.current = focusTarget;

    const cancelCameraAnim = () => {
      animTargetCamPos = null;
      animTargetLookAt = null;
      setAutoSpin(false);
      autoSpinRef.current = false;
    };
    controls.addEventListener('start', cancelCameraAnim);

    // Raycasting for clicking/tapping Star Topper or Bauble Ornaments
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let pointerDownX = 0;
    let pointerDownY = 0;
    let lastHoverTime = 0;

    const setPointerFromEvent = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const getHitStudentIndex = (ev: PointerEvent): number | null => {
      setPointerFromEvent(ev);
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
      for (const hit of hits) {
        const sIdx = hit.object.userData?.slotIndex;
        if (typeof sIdx === 'number') {
          const studentIdx = sIdx === -1 ? 0 : sIdx + 1;
          if (studentsRef.current[studentIdx]) {
            return studentIdx;
          }
        }
      }
      return null;
    };

    const handlePointerDown = (ev: PointerEvent) => {
      pointerDownX = ev.clientX;
      pointerDownY = ev.clientY;
    };

    const handlePointerUp = (ev: PointerEvent) => {
      const dist = Math.hypot(ev.clientX - pointerDownX, ev.clientY - pointerDownY);
      if (dist > 7) return; // User orbited, didn't click
      const studentIdx = getHitStudentIndex(ev);
      if (studentIdx !== null) {
        const picked = studentsRef.current[studentIdx];
        if (picked) {
          if (studentIdx === 0) sound.playCelebrate();
          else sound.playPop();
          setAutoSpin(false);
          autoSpinRef.current = false;
          onSelectRef.current(picked.id);
        }
      }
    };

    const handlePointerMove = (ev: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverTime < 60) return;
      lastHoverTime = now;
      const studentIdx = getHitStudentIndex(ev);
      renderer.domElement.style.cursor = studentIdx !== null ? 'pointer' : 'grab';
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);
    renderer.domElement.addEventListener('pointermove', handlePointerMove);

    // Responsive ResizeObserver
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(Math.floor(entry.contentRect.width), 280);
      const h = Math.max(Math.floor(entry.contentRect.height), 280);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    });
    resizeObserver.observe(container);

    // Software WebGL GPU-idle pacing helper (fenceSync + 80ms pause)
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const hasFenceSync = typeof gl.fenceSync === 'function';
    let timeoutHandle: number | null = null;
    let rafHandle = 0;
    let disposed = false;

    const afterDraw = (onReady: () => void) => {
      if (disposed) return;
      if (isSoftwareGl && hasFenceSync) {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        if (!sync) {
          timeoutHandle = window.setTimeout(onReady, 80);
          return;
        }
        const poll = () => {
          if (disposed) {
            gl.deleteSync(sync);
            return;
          }
          const status = gl.clientWaitSync(sync, 0, 0);
          if (
            status === gl.ALREADY_SIGNALED ||
            status === gl.CONDITION_SATISFIED ||
            status === gl.WAIT_FAILED
          ) {
            gl.deleteSync(sync);
            timeoutHandle = window.setTimeout(onReady, 80);
          } else {
            rafHandle = window.requestAnimationFrame(poll);
          }
        };
        rafHandle = window.requestAnimationFrame(poll);
      } else if (isSoftwareGl) {
        timeoutHandle = window.setTimeout(onReady, 80);
      } else {
        rafHandle = window.requestAnimationFrame(onReady);
      }
    };

    let lastTime = performance.now();

    const animate = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min((now - lastTime) / 1000, 0.1);
      lastTime = now;

      // Gentle ambient rotation
      if (autoSpinRef.current) {
        treeGroup.rotation.y += dt * 0.24;
      }

      // Top star subtle shimmer
      starMesh.rotation.y = Math.sin(now * 0.0014) * 0.18;
      starHalo.rotation.z += dt * 0.45;
      topperLight.intensity = 2.8 + Math.sin(now * 0.003) * 0.45;

      // Fairy light twinkle
      fairyBulbs.forEach((b, i) => {
        const s = 0.88 + 0.18 * Math.sin(now * 0.004 + i * 0.8);
        b.scale.setScalar(s);
      });

      // Milestone 3D ornament gentle motion
      if (milestoneSnowGroup.visible) {
        crystalMeshes.forEach((cm, idx) => {
          cm.rotation.y += dt * (0.9 + idx * 0.08);
        });
      }
      if (milestoneCrownGroup.visible) {
        milestoneCrownGroup.rotation.y -= dt * 0.75;
      }

      // Snowfall motion
      const posArr = snowGeo.attributes.position.array as Float32Array;
      for (let i = 0; i < snowCount; i++) {
        posArr[i * 3 + 1] -= snowSpeeds[i] * dt;
        posArr[i * 3] += Math.sin(now * 0.001 + i) * 0.003;
        if (posArr[i * 3 + 1] < 0.05) {
          posArr[i * 3 + 1] = 7.6;
        }
      }
      snowGeo.attributes.position.needsUpdate = true;

      // Smooth focus lerp
      if (animTargetCamPos && animTargetLookAt) {
        const factor = 1 - Math.exp(-5 * dt);
        camera.position.lerp(animTargetCamPos, factor);
        controls.target.lerp(animTargetLookAt, factor);
        if (camera.position.distanceTo(animTargetCamPos) < 0.05) {
          animTargetCamPos = null;
          animTargetLookAt = null;
        }
      }

      controls.update();
      renderer.render(scene, camera);
      afterDraw(animate);
    };

    animate();

    return () => {
      disposed = true;
      if (rafHandle) window.cancelAnimationFrame(rafHandle);
      if (timeoutHandle) window.clearTimeout(timeoutHandle);
      resizeObserver.disconnect();
      controls.removeEventListener('start', cancelCameraAnim);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);

      ornamentNodes.forEach((n) => {
        if (n.badgeTex) n.badgeTex.dispose();
      });
      disposables.geometries.forEach((g) => g.dispose());
      disposables.materials.forEach((m) => m.dispose());
      disposables.textures.forEach((t) => t.dispose());
      envRT.dispose();
      renderer.dispose();
      container.innerHTML = '';
    };
  }, []);

  const topStudent = students[0] || null;
  const selectedStudent =
    students.find((s) => s.id === selectedId) || topStudent;
  const selectedRank = selectedStudent
    ? students.findIndex((s) => s.id === selectedStudent.id) + 1
    : 0;

  return (
    <div className="relative w-full h-[430px] sm:h-[490px] rounded-3xl overflow-hidden border border-slate-800 bg-[#0b1d3a] select-none">
      {webglError ? (
        <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-sky-100 space-y-2">
          <span className="text-4xl">🎄</span>
          <p className="font-display font-bold text-sm">
            Таны хөтөч 3D WebGL горимыг дэмжихгүй байна. Баруун талын жагсаалтаас оройн од болон сурагчдыг хараарай.
          </p>
        </div>
      ) : (
        <div ref={mountRef} className="w-full h-full" />
      )}

      {/* Compact Top-Left Instruction Hint + Top-Right Camera Controls (Opaque/semi-transparent, NO backdrop-blur) */}
      <div className="pointer-events-none absolute top-3 left-3 right-3 flex items-start justify-between gap-2">
        <div className="px-3 py-1.5 rounded-xl bg-[#0b1d3a]/85 border border-white/15 text-[11px] sm:text-xs font-bold text-sky-100">
          Хуруугаар чирч эргүүлээрэй · Чимэглэл дээр дарж харна уу
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
          {topStudent && (
            <button
              type="button"
              onClick={() => {
                sound.playCelebrate();
                setAutoSpin(false);
                onSelectStudent(topStudent.id);
                focusTargetRef.current?.(topStudent.id, false);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-400 text-slate-950 hover:bg-amber-300 text-xs font-display font-extrabold cursor-pointer shadow-xs"
              title="Оройн од харах"
            >
              <Crown className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Оройн од</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              sound.playPop();
              setAutoSpin((prev) => !prev);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#0f294d]/90 border border-white/20 text-white hover:bg-[#173a6b] text-xs font-bold cursor-pointer"
            aria-label={autoSpin ? 'Эргүүлэлт зогсоох' : 'Автоматаар эргүүлэх'}
            title={autoSpin ? 'Эргүүлэлт зогсоох' : 'Автоматаар эргүүлэх'}
          >
            {autoSpin ? (
              <Pause className="w-3.5 h-3.5" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              sound.playPop();
              focusTargetRef.current?.(null, true);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#0f294d]/90 border border-white/20 text-white hover:bg-[#173a6b] text-xs font-bold cursor-pointer"
            aria-label="Анхны харагдац"
            title="Анхны харагдац"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Compact Bottom Selected Student Spotlight Card (No backdrop-blur!) */}
      <div className="pointer-events-none absolute bottom-3 left-3 right-3">
        <div className="pointer-events-auto bg-[#0b1d3a]/90 border border-white/20 rounded-2xl px-3.5 py-2.5 text-white space-y-1">
          {selectedStudent ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xl shrink-0" aria-hidden="true">
                    {getAvatarById(selectedStudent.avatarId).emoji}
                  </span>
                  <div className="min-w-0">
                    <div className="font-display font-black text-xs sm:text-sm text-white truncate">
                      {selectedRank === 1
                        ? `🌟 Оройн од · ${selectedStudent.name}`
                        : `#${selectedRank} · ${selectedStudent.name}`}
                    </div>
                    <div className="text-[11px] text-sky-100/90 tabular-nums">
                      {selectedStudent.totalStarsEarned} ⭐ ·{' '}
                      {selectedStudent.completedCount}/10 хүрд цээжилсэн
                    </div>
                  </div>
                </div>
                {selectedStudent.id === currentStudentId && (
                  <span className="text-xs font-extrabold text-amber-300 shrink-0">
                    Чиний од!
                  </span>
                )}
              </div>
              {selectedStudent.wishNote && (
                <div className="text-xs bg-white/10 rounded-xl px-2.5 py-1 text-amber-100 font-semibold truncate">
                  ✨ Хүсэл: “{selectedStudent.wishNote}”
                </div>
              )}
            </>
          ) : (
            <div className="text-center text-sky-100 text-xs">
              Дасгал, өгүүлбэртэй бодлого болон тэмцээнээс од цуглуулаад 3D сүлд модоо чимэглээрэй!
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
