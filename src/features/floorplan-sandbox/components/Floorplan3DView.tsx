import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  AlertTriangle,
  Box,
  Compass,
  Eye,
  Focus,
  RotateCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { NumericInput } from '../../../components/ui/SmartInputs';
import type {
  EditorSelection,
  FloorLevel,
  LayerVisibility,
  LidarMeshTransform,
  MepElement2D,
  NormativeAlert,
  Opening2D,
  Room2D,
} from '../types/floorplan';
import type { RoutingEngineResult } from '../lib/routing-engine';
import {
  build3DSceneData,
  computeCameraFraming,
  resolveWebGLRenderOptions,
  type CameraPresetKind,
  type Point3D,
} from '../lib/scene3d-builder';

interface Floorplan3DViewProps {
  floor: FloorLevel;
  rooms: Room2D[];
  openings: Opening2D[];
  mepElements: MepElement2D[];
  routingResult: RoutingEngineResult;
  normativeAlerts: NormativeAlert[];
  layers: LayerVisibility;
  selection: EditorSelection;
  onSelect: (sel: EditorSelection) => void;
  onRegisterCanvasElement?: (canvas: HTMLCanvasElement | null) => void;
}

const DEFAULT_MESH_TRANSFORM: LidarMeshTransform = {
  opacity: 0.5,
  scale: 1,
  rotationYDeg: 0,
  offsetXCm: 0,
  offsetYCm: 0,
  offsetZCm: 0,
};

function isWebGLAvailable(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl'))
    );
  } catch {
    return false;
  }
}

function disposeMaterial(mat: THREE.Material) {
  const rec = mat as unknown as Record<string, unknown>;
  for (const key of ['map', 'alphaMap', 'emissiveMap', 'roughnessMap', 'normalMap']) {
    const tex = rec[key];
    if (tex instanceof THREE.Texture) {
      tex.dispose();
    }
  }
  mat.dispose();
}

function disposeObject3D(root: THREE.Object3D) {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points) {
      obj.geometry?.dispose();
      const mat = obj.material;
      if (Array.isArray(mat)) {
        mat.forEach(disposeMaterial);
      } else if (mat) {
        disposeMaterial(mat);
      }
    }
  });
}

function applyMeshOpacity(root: THREE.Object3D, opacity: number) {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (!m) continue;
      m.transparent = opacity < 0.99;
      m.opacity = opacity;
      m.depthWrite = opacity >= 0.95;
      m.needsUpdate = true;
    }
  });
}

export default function Floorplan3DView({
  floor,
  rooms,
  openings,
  mepElements,
  routingResult,
  normativeAlerts,
  layers,
  selection,
  onSelect,
  onRegisterCanvasElement,
}: Floorplan3DViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const meshInputRef = useRef<HTMLInputElement | null>(null);

  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const parametricGroupRef = useRef<THREE.Group | null>(null);
  const lidarGroupRef = useRef<THREE.Group | null>(null);
  const loadedLidarModelRef = useRef<THREE.Object3D | null>(null);
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);

  const [webglOk] = useState<boolean>(() => isWebGLAvailable());
  const [contextLost, setContextLost] = useState<boolean>(false);
  const [resetNonce, setResetNonce] = useState<number>(0);
  const [wallOpacity, setWallOpacity] = useState<number>(0.35);
  const [cameraMode, setCameraMode] = useState<CameraPresetKind>('iso');
  const [lidarFileName, setLidarFileName] = useState<string | null>(null);
  const [lidarError, setLidarError] = useState<string | null>(null);
  const [meshTransform, setMeshTransform] =
    useState<LidarMeshTransform>(DEFAULT_MESH_TRANSFORM);
  const [showMeshControls, setShowMeshControls] = useState<boolean>(false);

  const sceneData = useMemo(
    () =>
      build3DSceneData(
        { floor, rooms, openings, mepElements },
        routingResult,
        normativeAlerts,
        layers
      ),
    [floor, layers, mepElements, normativeAlerts, openings, rooms, routingResult]
  );

  const setCameraPreset = useCallback(
    (preset: CameraPresetKind, useRealBoundingBox = false) => {
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (!camera || !controls) return;

      let center: { x: number; y?: number; z: number } = {
        x: sceneData.boundsCenter.x,
        y: 1.0,
        z: sceneData.boundsCenter.z,
      };
      let maxSpanM = sceneData.maxSpanM;

      if (
        useRealBoundingBox &&
        parametricGroupRef.current &&
        parametricGroupRef.current.children.length > 0
      ) {
        const box = new THREE.Box3().setFromObject(parametricGroupRef.current);
        if (!box.isEmpty()) {
          const boxCenter = new THREE.Vector3();
          const boxSize = new THREE.Vector3();
          box.getCenter(boxCenter);
          box.getSize(boxSize);
          center = {
            x: boxCenter.x,
            y: Math.max(0.8, boxCenter.y),
            z: boxCenter.z,
          };
          maxSpanM = Math.max(2, boxSize.x, boxSize.z, boxSize.y);
        }
      }

      const pose = computeCameraFraming({ center, maxSpanM, preset });
      controls.target.set(pose.target.x, pose.target.y, pose.target.z);
      camera.position.set(pose.position.x, pose.position.y, pose.position.z);
      controls.update();
      setCameraMode(preset);
    },
    [sceneData]
  );

  // Inicialización WebGLRenderer, luces, cámara y controles
  useEffect(() => {
    if (!webglOk) return;
    const container = containerRef.current;
    if (!container) return;

    const width = Math.max(300, container.clientWidth);
    const height = Math.max(240, container.clientHeight);
    const isTouchDevice =
      typeof window !== 'undefined' &&
      ('ontouchstart' in window || navigator.maxTouchPoints > 0);
    const renderOpts = resolveWebGLRenderOptions({
      viewportWidth: typeof window !== 'undefined' ? window.innerWidth : width,
      isTouchDevice,
      devicePixelRatio: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
    });

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: renderOpts.powerPreference,
    });
    renderer.setPixelRatio(renderOpts.pixelRatio);
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = renderOpts.enableShadows;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;
    onRegisterCanvasElement?.(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#f1f5f9');
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.08, 200);
    camera.position.set(8, 7, 8);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 1.5;
    controls.maxDistance = 65;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    controls.target.set(3, 1, 3);
    controls.update();
    controlsRef.current = controls;

    // Iluminación equilibrada
    const ambient = new THREE.AmbientLight('#ffffff', 0.75);
    const hemi = new THREE.HemisphereLight('#f8fafc', '#94a3b8', 0.55);
    const dir = new THREE.DirectionalLight('#ffffff', 0.95);
    dir.position.set(12, 18, 10);
    scene.add(ambient, hemi, dir);

    const grid = new THREE.GridHelper(30, 30, '#94a3b8', '#cbd5e1');
    grid.position.y = -0.005;
    scene.add(grid);

    const parametricGroup = new THREE.Group();
    const lidarGroup = new THREE.Group();
    scene.add(parametricGroup, lidarGroup);
    parametricGroupRef.current = parametricGroup;
    lidarGroupRef.current = lidarGroup;

    let animId = 0;
    const animate = () => {
      animId = window.requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const syncRendererSize = (w: number, h: number) => {
      const safeW = Math.max(100, w);
      const safeH = Math.max(100, h);
      camera.aspect = safeW / safeH;
      camera.updateProjectionMatrix();
      renderer.setSize(safeW, safeH);
    };

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      syncRendererSize(entry.contentRect.width, entry.contentRect.height);
    });
    resizeObserver.observe(container);

    let orientationTimer: number | undefined;
    const handleOrientationChange = () => {
      syncRendererSize(container.clientWidth, container.clientHeight);
      if (orientationTimer !== undefined) {
        window.clearTimeout(orientationTimer);
      }
      orientationTimer = window.setTimeout(() => {
        syncRendererSize(container.clientWidth, container.clientHeight);
      }, 150);
    };
    window.addEventListener('orientationchange', handleOrientationChange);

    const domEl = renderer.domElement;
    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
      syncRendererSize(container.clientWidth, container.clientHeight);
    };
    domEl.addEventListener('webglcontextlost', handleContextLost);
    domEl.addEventListener('webglcontextrestored', handleContextRestored);

    const handlePointerDown = (e: PointerEvent) => {
      pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (!pointerDownPosRef.current || e.button !== 0) return;
      const moveDist = Math.hypot(
        e.clientX - pointerDownPosRef.current.x,
        e.clientY - pointerDownPosRef.current.y
      );
      pointerDownPosRef.current = null;
      if (moveDist > 6) return;

      const rect = domEl.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects(parametricGroup.children, true);
      for (const hit of hits) {
        const mepId = hit.object.userData?.mepId as string | undefined;
        if (mepId) {
          onSelect({ kind: 'mep', id: mepId });
          return;
        }
      }
    };

    domEl.addEventListener('pointerdown', handlePointerDown);
    domEl.addEventListener('pointerup', handlePointerUp);

    return () => {
      window.cancelAnimationFrame(animId);
      if (orientationTimer !== undefined) {
        window.clearTimeout(orientationTimer);
      }
      resizeObserver.disconnect();
      window.removeEventListener('orientationchange', handleOrientationChange);
      domEl.removeEventListener('webglcontextlost', handleContextLost);
      domEl.removeEventListener('webglcontextrestored', handleContextRestored);
      domEl.removeEventListener('pointerdown', handlePointerDown);
      domEl.removeEventListener('pointerup', handlePointerUp);
      onRegisterCanvasElement?.(null);

      disposeObject3D(parametricGroup);
      disposeObject3D(lidarGroup);
      grid.geometry.dispose();
      if (Array.isArray(grid.material)) {
        grid.material.forEach(disposeMaterial);
      } else {
        disposeMaterial(grid.material);
      }
      controls.dispose();
      renderer.dispose();
      if (domEl.parentNode === container) {
        container.removeChild(domEl);
      }
      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      parametricGroupRef.current = null;
      lidarGroupRef.current = null;
    };
  }, [onRegisterCanvasElement, onSelect, resetNonce, webglOk]);

  // Reconstrucción de geometría paramétrica y rutas 3D
  useEffect(() => {
    const group = parametricGroupRef.current;
    if (!group) return;

    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      disposeObject3D(child);
    }

    // 1. Suelos de estancias
    for (const fl of sceneData.floors) {
      if (fl.polygonXZ.length < 3) continue;
      const shape = new THREE.Shape();
      shape.moveTo(fl.polygonXZ[0].x, -fl.polygonXZ[0].y);
      for (let i = 1; i < fl.polygonXZ.length; i += 1) {
        shape.lineTo(fl.polygonXZ[i].x, -fl.polygonXZ[i].y);
      }
      shape.closePath();

      const geom = new THREE.ShapeGeometry(shape);
      geom.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshStandardMaterial({
        color: fl.color,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        roughness: 0.85,
      });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.y = 0.002;
      group.add(mesh);

      if (fl.hasFalseCeiling && fl.falseCeilingHeightM) {
        const fcMat = new THREE.MeshStandardMaterial({
          color: '#93c5fd',
          transparent: true,
          opacity: 0.14,
          depthWrite: false,
          side: THREE.DoubleSide,
          roughness: 0.6,
        });
        const fcMesh = new THREE.Mesh(geom, fcMat);
        fcMesh.position.y = fl.falseCeilingHeightM;
        group.add(fcMesh);

        const fcEdges = new THREE.EdgesGeometry(geom);
        const fcWire = new THREE.LineSegments(
          fcEdges,
          new THREE.LineBasicMaterial({
            color: '#3b82f6',
            transparent: true,
            opacity: 0.35,
          })
        );
        fcWire.position.y = fl.falseCeilingHeightM;
        group.add(fcWire);
      }
    }

    // 2. Muros Rayos X
    const wallMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      transparent: wallOpacity < 0.99,
      opacity: wallOpacity,
      depthWrite: wallOpacity >= 0.9,
      roughness: 0.7,
    });

    for (const w of sceneData.walls) {
      const geom = new THREE.BoxGeometry(w.lengthM, w.heightM, w.thicknessM);
      const mesh = new THREE.Mesh(geom, wallMat);
      mesh.position.set(w.center.x, w.center.y, w.center.z);
      mesh.rotation.y = -w.angleRad;
      group.add(mesh);

      const edges = new THREE.EdgesGeometry(geom);
      const line = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({
          color: '#64748b',
          transparent: true,
          opacity: 0.35,
        })
      );
      line.position.copy(mesh.position);
      line.rotation.copy(mesh.rotation);
      group.add(line);
    }

    // 3. Aberturas, pilares y bajantes
    for (const op of sceneData.openings) {
      if (op.kind === 'downspout') {
        const geom = new THREE.CylinderGeometry(
          Math.max(0.05, op.widthM / 2),
          Math.max(0.05, op.widthM / 2),
          op.heightM,
          16
        );
        const mat = new THREE.MeshStandardMaterial({ color: '#0e7490', roughness: 0.4 });
        const mesh = new THREE.Mesh(geom, mat);
        mesh.position.set(op.center.x, op.center.y, op.center.z);
        group.add(mesh);
        continue;
      }

      if (op.kind === 'pillar') {
        const geom = new THREE.BoxGeometry(op.widthM, op.heightM, op.depthM);
        const mat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.8 });
        const mesh = new THREE.Mesh(geom, mat);
        mesh.position.set(op.center.x, op.center.y, op.center.z);
        group.add(mesh);
        continue;
      }

      if (op.kind === 'window') {
        const geom = new THREE.BoxGeometry(op.widthM, op.heightM, 0.04);
        const mat = new THREE.MeshStandardMaterial({
          color: '#38bdf8',
          transparent: true,
          opacity: 0.32,
          roughness: 0.2,
        });
        const mesh = new THREE.Mesh(geom, mat);
        mesh.position.set(op.center.x, op.center.y, op.center.z);
        mesh.rotation.y = -op.angleRad;
        group.add(mesh);
      } else if (op.kind === 'door') {
        const leaf = op.doorLeaf;
        const geom = new THREE.BoxGeometry(
          leaf?.widthM ?? op.widthM,
          leaf?.heightM ?? op.heightM,
          leaf?.thicknessM ?? 0.04
        );
        const mat = new THREE.MeshStandardMaterial({
          color: '#b45309',
          transparent: true,
          opacity: 0.42,
        });
        const mesh = new THREE.Mesh(geom, mat);
        if (leaf) {
          mesh.position.set(leaf.center.x, leaf.center.y, leaf.center.z);
          mesh.rotation.y = -leaf.angleRad;
        } else {
          mesh.position.set(op.center.x, op.center.y, op.center.z);
          mesh.rotation.y = -op.angleRad;
        }
        group.add(mesh);
      }
    }

    // 4. Volúmenes de seguridad REBT ITC-BT-27 (2.25 m altura)
    for (const wz of sceneData.wetZones3D) {
      const geom = new THREE.BoxGeometry(wz.widthM, wz.heightM, wz.depthM);
      const mat = new THREE.MeshStandardMaterial({
        color: wz.color,
        transparent: true,
        opacity: wz.zone === 'V1' ? 0.16 : 0.12,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.set(wz.center.x, wz.center.y, wz.center.z);
      group.add(mesh);

      const edges = new THREE.EdgesGeometry(geom);
      const wire = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({
          color: wz.color,
          transparent: true,
          opacity: 0.7,
        })
      );
      wire.position.copy(mesh.position);
      group.add(wire);
    }

    // 5. Elementos MEP a su altura real
    for (const item of sceneData.mepItems) {
      const isSelected = selection?.kind === 'mep' && selection.id === item.id;
      const geom =
        item.shape === 'cylinder'
          ? new THREE.CylinderGeometry(item.size.w / 2, item.size.w / 2, item.size.h, 16)
          : new THREE.BoxGeometry(item.size.w, item.size.h, item.size.d);
      const mat = new THREE.MeshStandardMaterial({
        color: item.color,
        emissive: isSelected ? item.color : '#000000',
        emissiveIntensity: isSelected ? 0.35 : 0,
        roughness: 0.4,
      });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.set(item.position.x, item.position.y, item.position.z);
      mesh.userData = { mepId: item.id };
      group.add(mesh);

      if (item.alertSeverity || isSelected) {
        const ringColor = isSelected
          ? '#2563eb'
          : item.alertSeverity === 'critical'
            ? '#ef4444'
            : '#f59e0b';
        const haloGeom = new THREE.SphereGeometry(
          Math.max(item.size.w, item.size.h, 0.16) * 0.85,
          14,
          14
        );
        const haloMat = new THREE.MeshBasicMaterial({
          color: ringColor,
          wireframe: true,
          transparent: true,
          opacity: 0.85,
        });
        const halo = new THREE.Mesh(haloGeom, haloMat);
        halo.position.copy(mesh.position);
        group.add(halo);
      }
    }

    // 6. Trazados 3D reales (cilindros + codos esféricos)
    const up = new THREE.Vector3(0, 1, 0);
    const addPipeSegment = (a: Point3D, b: Point3D, radius: number, mat: THREE.Material) => {
      const start = new THREE.Vector3(a.x, a.y, a.z);
      const end = new THREE.Vector3(b.x, b.y, b.z);
      const diff = new THREE.Vector3().subVectors(end, start);
      const len = diff.length();
      if (len < 0.004) return;

      const geom = new THREE.CylinderGeometry(radius, radius, len, 8);
      const cyl = new THREE.Mesh(geom, mat);
      cyl.position.copy(start).addScaledVector(diff, 0.5);
      cyl.quaternion.setFromUnitVectors(up, diff.clone().normalize());
      group.add(cyl);
    };

    for (const pipe of sceneData.pipes3D) {
      const pipeMat = new THREE.MeshStandardMaterial({
        color: pipe.color,
        roughness: 0.35,
        metalness: 0.15,
      });
      for (let i = 0; i < pipe.points.length - 1; i += 1) {
        addPipeSegment(pipe.points[i], pipe.points[i + 1], pipe.radiusM, pipeMat);
        if (i > 0) {
          const joint = new THREE.Mesh(
            new THREE.SphereGeometry(pipe.radiusM * 1.25, 8, 8),
            pipeMat
          );
          joint.position.set(
            pipe.points[i].x,
            pipe.points[i].y,
            pipe.points[i].z
          );
          group.add(joint);
        }
      }
    }
  }, [sceneData, selection, wallOpacity]);

  // Sincronizar transformaciones y visibilidad de malla LiDAR .glb/.gltf
  useEffect(() => {
    const lidarGroup = lidarGroupRef.current;
    const model = loadedLidarModelRef.current;
    if (!lidarGroup || !model) return;

    lidarGroup.visible = layers.lidarMesh;
    lidarGroup.position.set(
      meshTransform.offsetXCm / 100,
      meshTransform.offsetYCm / 100,
      meshTransform.offsetZCm / 100
    );
    lidarGroup.rotation.y = (meshTransform.rotationYDeg * Math.PI) / 180;
    lidarGroup.scale.setScalar(Math.max(0.01, meshTransform.scale));
    applyMeshOpacity(model, meshTransform.opacity);
  }, [layers.lidarMesh, meshTransform, lidarFileName]);

  const handleLoadLidarMesh = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLidarError(null);
    const objectUrl = URL.createObjectURL(file);
    const loader = new GLTFLoader();

    loader.load(
      objectUrl,
      (gltf) => {
        URL.revokeObjectURL(objectUrl);
        const lidarGroup = lidarGroupRef.current;
        if (!lidarGroup) return;

        while (lidarGroup.children.length > 0) {
          const old = lidarGroup.children[0];
          lidarGroup.remove(old);
          disposeObject3D(old);
        }

        const root = gltf.scene;
        loadedLidarModelRef.current = root;
        lidarGroup.add(root);
        applyMeshOpacity(root, meshTransform.opacity);
        setLidarFileName(file.name);
        setShowMeshControls(true);
      },
      undefined,
      () => {
        URL.revokeObjectURL(objectUrl);
        setLidarError('No se pudo leer la malla 3D (.glb/.gltf). Comprueba el formato.');
      }
    );
    e.target.value = '';
  };

  const handleAutoScaleLidarMesh = () => {
    const model = loadedLidarModelRef.current;
    if (!model) return;
    const box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    box.getSize(size);
    const currentSpan = Math.max(size.x, size.z, 0.1);
    const ratio = (sceneData.maxSpanM / currentSpan) * meshTransform.scale;
    const nextScale = Math.max(0.05, Math.min(20, Number(ratio.toFixed(3))));
    setMeshTransform((prev) => ({
      ...prev,
      scale: nextScale,
      offsetXCm: Math.round(sceneData.boundsCenter.x * 100),
      offsetZCm: Math.round(sceneData.boundsCenter.z * 100),
    }));
  };

  const handleRemoveLidarMesh = () => {
    const lidarGroup = lidarGroupRef.current;
    if (lidarGroup) {
      while (lidarGroup.children.length > 0) {
        const old = lidarGroup.children[0];
        lidarGroup.remove(old);
        disposeObject3D(old);
      }
    }
    loadedLidarModelRef.current = null;
    setLidarFileName(null);
    setShowMeshControls(false);
    setMeshTransform(DEFAULT_MESH_TRANSFORM);
  };

  if (!webglOk) {
    return (
      <div className="flex-1 w-full h-full min-h-[56dvh] md:min-h-[460px] flex items-center justify-center bg-background p-6">
        <div className="max-w-md rounded-xl border border-border bg-card p-6 text-center space-y-2">
          <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto" />
          <h3 className="text-sm font-semibold text-foreground">
            WebGL no disponible en este navegador
          </h3>
          <p className="text-xs text-muted-foreground">
            El visor 3D "Rayos X" requiere aceleración WebGL. Puedes seguir trabajando con total normalidad en la Vista 2D.
          </p>
        </div>
      </div>
    );
  }

  const isXRay = wallOpacity < 0.6;
  const isTopView = cameraMode === 'top';

  return (
    <div className="relative flex-1 w-full h-full min-h-[56dvh] md:min-h-[460px] overflow-hidden bg-slate-100 dark:bg-slate-900">
      <input
        ref={meshInputRef}
        type="file"
        accept=".glb,.gltf"
        onChange={handleLoadLidarMesh}
        className="hidden"
      />

      {/* ── CONTROLES SUPERIORES 3D (CINTA DESLIZABLE EN MÓVIL) ── */}
      <div className="absolute top-3 left-3 right-3 z-20 flex flex-nowrap md:flex-wrap items-center justify-between gap-2 overflow-x-auto overscroll-x-contain touch-pan-x pointer-events-auto md:pointer-events-none">
        <div className="pointer-events-auto shrink-0 flex flex-nowrap items-center gap-1.5 bg-card/95 backdrop-blur border border-border rounded-lg p-1.5 shadow-sm text-xs">
          <span className="shrink-0 flex items-center gap-1 px-1.5 font-semibold text-foreground">
            <Eye className="w-3.5 h-3.5 text-primary" />
            Rayos X:
          </span>
          {(
            [
              { label: 'Sólido 90%', val: 0.9 },
              { label: 'Rayos X 35%', val: 0.35 },
              { label: 'Estructura 10%', val: 0.1 },
            ] as const
          ).map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => setWallOpacity(p.val)}
              className={`shrink-0 px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                Math.abs(wallOpacity - p.val) < 0.03
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              {p.label}
            </button>
          ))}
          <input
            type="range"
            min={5}
            max={100}
            value={Math.round(wallOpacity * 100)}
            onChange={(e) => setWallOpacity(Number(e.target.value) / 100)}
            className="w-20 ml-1 shrink-0"
            title="Opacidad personalizada de tabiques"
          />
        </div>

        <div className="pointer-events-auto shrink-0 flex flex-nowrap items-center gap-1 bg-card/95 backdrop-blur border border-border rounded-lg p-1 shadow-sm text-xs">
          <button
            type="button"
            onClick={() => setCameraPreset('iso', true)}
            className="shrink-0 flex items-center gap-1 px-2 py-1 rounded hover:bg-muted text-foreground"
          >
            <Box className="w-3.5 h-3.5 text-primary" />
            Isométrica
          </button>
          <button
            type="button"
            onClick={() => setCameraPreset('top', true)}
            className="shrink-0 flex items-center gap-1 px-2 py-1 rounded hover:bg-muted text-foreground"
          >
            <Compass className="w-3.5 h-3.5 text-primary" />
            Planta 3D
          </button>
          <button
            type="button"
            onClick={() => setCameraPreset('front', true)}
            className="shrink-0 px-2 py-1 rounded hover:bg-muted text-foreground"
          >
            Alzado
          </button>
          <button
            type="button"
            onClick={() => setCameraPreset('iso', true)}
            title="Centrar vista"
            className="shrink-0 p-1 rounded hover:bg-muted text-foreground"
          >
            <Focus className="w-3.5 h-3.5" />
          </button>

          <div className="h-4 w-px bg-border mx-0.5 shrink-0" />

          <button
            type="button"
            onClick={() => meshInputRef.current?.click()}
            className="shrink-0 flex items-center gap-1 px-2 py-1 rounded bg-primary/10 text-primary hover:bg-primary/15 font-medium"
          >
            <Upload className="w-3.5 h-3.5" />
            Malla 3D (.glb/.gltf)
          </button>
        </div>
      </div>

      {/* ── BARRA FLOTANTE TÁCTIL RÁPIDA 3D ── */}
      <div className="absolute bottom-3 left-3 right-3 sm:right-auto z-20 flex flex-nowrap items-center gap-1.5 overflow-x-auto overscroll-x-contain touch-pan-x">
        <div className="shrink-0 flex flex-nowrap items-center gap-1 bg-card/95 backdrop-blur border border-border rounded-xl p-1 shadow-md text-xs">
          <button
            type="button"
            onClick={() => setCameraPreset(cameraMode, true)}
            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary font-semibold transition-colors"
          >
            <Focus className="w-3.5 h-3.5" />
            <span>Centrar cámara</span>
          </button>
          <button
            type="button"
            onClick={() => setWallOpacity(isXRay ? 0.9 : 0.35)}
            className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-medium transition-colors ${
              isXRay
                ? 'bg-primary text-primary-foreground'
                : 'hover:bg-muted text-foreground'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{isXRay ? 'Rayos X' : 'Sólido'}</span>
          </button>
          <button
            type="button"
            onClick={() => setCameraPreset(isTopView ? 'iso' : 'top', true)}
            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg hover:bg-muted text-foreground font-medium transition-colors"
          >
            <Compass className="w-3.5 h-3.5 text-primary" />
            <span>{isTopView ? 'Perspectiva' : 'Vista cenital'}</span>
          </button>
        </div>

        <div className="hidden lg:block shrink-0 px-2.5 py-1 rounded-lg bg-card/85 backdrop-blur border border-border text-[11px] text-muted-foreground pointer-events-none">
          1 dedo / Arrastrar: rotar · 2 dedos / Rueda: zoom y pan · Clic elemento: seleccionar
        </div>
      </div>

      {contextLost && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-background/85 backdrop-blur-sm p-6">
          <div className="max-w-sm rounded-xl border border-border bg-card p-5 text-center shadow-xl space-y-3">
            <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto" />
            <h3 className="text-sm font-semibold text-foreground">
              Contexto gráfico 3D suspendido
            </h3>
            <p className="text-xs text-muted-foreground">
              El sistema operativo liberó temporalmente la memoria GPU en segundo plano. Pulsa para restaurar el visor 3D.
            </p>
            <button
              type="button"
              onClick={() => {
                setContextLost(false);
                setResetNonce((n) => n + 1);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 transition-opacity"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>Reiniciar vista 3D</span>
            </button>
          </div>
        </div>
      )}

      {lidarError && (
        <div className="absolute top-16 left-3 z-20 px-3 py-1.5 rounded-lg bg-destructive text-destructive-foreground text-xs shadow">
          {lidarError}
        </div>
      )}

      {/* ── PANEL FLOTANTE DE ALINEACIÓN DE MALLA LIDAR ── */}
      {lidarFileName && showMeshControls && (
        <div className="absolute bottom-3 right-3 z-20 w-72 rounded-xl border border-border bg-card/95 backdrop-blur p-3 shadow-lg text-xs space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-foreground truncate">
              Malla: {lidarFileName}
            </span>
            <button
              type="button"
              onClick={handleRemoveLidarMesh}
              className="p-1 rounded text-destructive hover:bg-destructive/10"
              title="Quitar malla 3D"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <div>
            <label className="block text-[11px] text-muted-foreground mb-1">
              Opacidad malla ({Math.round(meshTransform.opacity * 100)}%)
            </label>
            <input
              type="range"
              min={10}
              max={100}
              value={Math.round(meshTransform.opacity * 100)}
              onChange={(e) =>
                setMeshTransform((p) => ({ ...p, opacity: Number(e.target.value) / 100 }))
              }
              className="w-full"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-muted-foreground mb-1">Escala</label>
              <NumericInput
                value={meshTransform.scale}
                onChange={(val) => setMeshTransform((p) => ({ ...p, scale: val }))}
                min={0.05}
                max={20}
              />
            </div>
            <div>
              <label className="block text-[11px] text-muted-foreground mb-1">Rotación Y</label>
              <NumericInput
                value={meshTransform.rotationYDeg}
                onChange={(val) =>
                  setMeshTransform((p) => ({ ...p, rotationYDeg: val }))
                }
                min={-360}
                max={360}
                suffix="°"
              />
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleAutoScaleLidarMesh}
              className="flex-1 px-2 py-1 rounded border border-primary/40 bg-primary/10 text-primary font-medium text-[11px]"
            >
              Auto-escala
            </button>
            <button
              type="button"
              onClick={() =>
                setMeshTransform((p) => ({ ...p, rotationYDeg: p.rotationYDeg - 90 }))
              }
              className="px-2 py-1 rounded border border-border bg-background hover:bg-muted text-[11px]"
            >
              -90°
            </button>
            <button
              type="button"
              onClick={() =>
                setMeshTransform((p) => ({ ...p, rotationYDeg: p.rotationYDeg + 90 }))
              }
              className="flex items-center gap-0.5 px-2 py-1 rounded border border-border bg-background hover:bg-muted text-[11px]"
            >
              <RotateCw className="w-3 h-3" /> +90°
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <div>
              <label className="block text-[10px] text-muted-foreground mb-0.5">X (cm)</label>
              <NumericInput
                value={meshTransform.offsetXCm}
                onChange={(val) => setMeshTransform((p) => ({ ...p, offsetXCm: val }))}
                min={-5000}
              />
            </div>
            <div>
              <label className="block text-[10px] text-muted-foreground mb-0.5">Y (cm)</label>
              <NumericInput
                value={meshTransform.offsetYCm}
                onChange={(val) => setMeshTransform((p) => ({ ...p, offsetYCm: val }))}
                min={-1000}
              />
            </div>
            <div>
              <label className="block text-[10px] text-muted-foreground mb-0.5">Z (cm)</label>
              <NumericInput
                value={meshTransform.offsetZCm}
                onChange={(val) => setMeshTransform((p) => ({ ...p, offsetZCm: val }))}
                min={-5000}
              />
            </div>
          </div>
        </div>
      )}

      <div
        ref={containerRef}
        className="w-full h-full min-h-[56dvh] md:min-h-[460px]"
      />
    </div>
  );
}
