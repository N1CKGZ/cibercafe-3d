import { infrastructureInspection } from './inspection-view.ts';
import type { InfrastructureOptions } from './inspection.ts';
import { climateCamera, climateView } from './climate-view.ts';
import * as T from 'three';
import { displayBase, models, projectedY, scale } from './maquette.ts';
import type { ComponentKind } from './maquette.ts';
import { floorLayers, stationHardware } from './infrastructure.ts';
import { infrastructureView } from './infrastructure-view.ts';
import { floorRegister } from './construction.ts';
import type { PhaseId } from './construction.ts';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { classicSceneSpec, createModel, entrance, furniture, leafThickness, leaves, leafTip, rackHeight, room, server, study, techDoor, technical, waiting, wallParts, walls } from './model.ts';
import type { Model, Point, Rect, SceneSpec } from './model.ts';
import { maxX, maxZ, meters, minX, minZ, serviceRectFor } from './geometry.ts';
import type { Passage } from './geometry.ts';
import { buildNetwork, devicePorts, rackDevices, rackLayoutFor, sectionSize, serverPosition } from './network.ts';
import type { Network, NetworkPoint } from './network.ts';
import { portMap, trunkColor, vlans } from './network-design.ts';
import type { PortPair } from './network-design.ts';
import { createObstacles, getZoneName, isNearTechDoor, stepMovement } from './collision.ts';
import type { Obstacle } from './collision.ts';
import { buildMaquette56Extras, createCurvedTube, m56EthernetCableInfo, m56Panel, m56Ups } from './maquette56-extras.ts';
import type { CableInfo, Maquette56Groups } from './maquette56-extras.ts';
import type { FinalOptions } from './final-ui.ts';

type CameraView = 'iso' | 'top' | 'rack' | 'bottom' | 'detail';
type FloorView = 'closed' | 'hidden' | 'bottom';
type Inspection = ReturnType<typeof import('./geometry.ts').inspect>;
type Label = { element: HTMLSpanElement; point: T.Vector3 };
type NetworkView = { enabled: boolean; ducts: boolean; cables: boolean; outlets: boolean; showAll: boolean;
  logical: boolean; equipmentLabels: boolean; equipment: string; ports: PortPair; selected?: string };
const colors = {
  wall: 0xe5eaf0, glass: 0x83b8c7, floor: 0xe6e0d2, base: 0x41546a,
  table: 0xb58555, legs: 0x5b5b61, seat: 0x374c64, screen: 0x345d7f,
  pc: 0x243145, deskMark: 0x5083b9, chairMark: 0x9b60c1, pass: 0x329d81,
  warn: 0xce8d42, route: 0x08665b, blocked: 0xaa3f33, door: 0xb88048, service: 0x3c899b,
};

function resolveEquipmentId(obj: T.Object3D | null): string | null {
  let cur: T.Object3D | null = obj;
  while (cur && cur.type !== 'Scene') {
    if (cur.name && (
      cur.name.startsWith('PC-') ||
      cur.name === 'ADM-01' ||
      cur.name === 'SRV-01' ||
      cur.name === 'RACK-01' ||
      cur.name === 'PP-01' ||
      cur.name === 'SW-01' ||
      cur.name === 'RTR-01' ||
      cur.name === 'ONT-01' ||
      cur.name === 'TE-01' ||
      cur.name === 'UPS-01' ||
      cur.name.startsWith('HVAC-')
    )) {
      return cur.name;
    }
    cur = cur.parent;
  }
  return null;
}

export function createViewer(
  container: HTMLElement,
  labelLayer: HTMLElement,
  onPassage: (id: string) => void,
  onEquipment: (id: string, port?: number) => void,
  onTourState?: (active: boolean, locked: boolean) => void,
  onDoorState?: (open: boolean) => void,
  onZoneState?: (zone: string) => void,
  onInspectTarget?: (target: string | null) => void,
  onOpenFicha?: (targetId: string) => void,
  onCableSelect?: (info: CableInfo | null) => void,
) {
  const renderer = new T.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0xdce6ef);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.domElement.setAttribute('aria-label', 'Modelo 3D del cibercafé');

  // Wrap requestPointerLock so sandboxed environments without pointer-lock permissions do not trigger unhandled promise rejections
  const origRequestPointerLock = renderer.domElement.requestPointerLock?.bind(renderer.domElement);
  if (origRequestPointerLock) {
    renderer.domElement.requestPointerLock = function (options?: PointerLockOptions): Promise<void> {
      try {
        const res = origRequestPointerLock(options);
        if (res && typeof res.catch === 'function') {
          return res.catch(() => {});
        }
        return Promise.resolve();
      } catch {
        return Promise.resolve();
      }
    };
  }

  container.prepend(renderer.domElement);

  const scene = new T.Scene();
  const architecture = new T.Group();
  const objects = new T.Group();
  const zones = new T.Group();
  const annotations = new T.Group();
  const highlight = new T.Group();
  const networkGroup = new T.Group();
  const maquetteExtras = new T.Group();
  const guideExtras = new T.Group();
  scene.add(guideExtras);
  let guidePhase: PhaseId | null = null;
  let registerOpen = false, sideOpen = false;
  let floorView: FloorView = 'closed';
  let dataEnabled = true, powerEnabled = true;
  let detail: { point: T.Vector3; offset: T.Vector3; station?: string; climate?: ReturnType<typeof climateCamera> } | undefined;
  const guideVisibility = new Map<T.Object3D, boolean>();
  let guideNetwork: Network | undefined;
  maquetteExtras.visible = false;
  let isMaquette = false;
  let infrastructureOptions: InfrastructureOptions | null = null;
  let onInfrastructureStation: ((id: string) => void) | undefined;
  let onMaterial: ((kind: ComponentKind, id: string) => void) | undefined;
  const technicalMaterials = new Map<T.Mesh, T.Material | T.Material[]>();
  const networkLayer = container.querySelector('#network-labels')!;
  scene.add(architecture, objects, zones, annotations, highlight, networkGroup, maquetteExtras);

  const camera = new T.OrthographicCamera(-8, 8, 8, -8, 0.1, 100);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.minZoom = 0.58;
  controls.maxZoom = 4;
  controls.maxPolarAngle = Math.PI / 2 - 0.09;
  let view: CameraView = 'iso';

  // First-person walkthrough camera & controls (70 deg FOV, eye height 1.65m)
  const eyeHeight = 1.65;
  const fpCamera = new T.PerspectiveCamera(70, 1, 0.1, 50);
  const fpControls = new PointerLockControls(fpCamera, renderer.domElement);
  const startPosition = new T.Vector3((entrance.start + entrance.end) / 2, eyeHeight, 10.80);
  const startLookTarget = new T.Vector3(startPosition.x, eyeHeight, 5.0);

  let isTour = false;
  let currentLookTarget: string | null = null;
  let techDoorOpen = true;
  let currentModel: Model | undefined;
  let activeSpec: SceneSpec = classicSceneSpec;
  let activeObstacles: Obstacle[] = [];
  let userDimensions = true;
  let userCirculation = true;

  const moveKeys = { forward: false, backward: false, left: false, right: false, shift: false };
  function onKeyDown(e: KeyboardEvent) {
    if (!isTour) return;
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        moveKeys.forward = true;
        break;
      case 'KeyS':
      case 'ArrowDown':
        moveKeys.backward = true;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        moveKeys.left = true;
        break;
      case 'KeyD':
      case 'ArrowRight':
        moveKeys.right = true;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        moveKeys.shift = true;
        break;
      case 'KeyE':
        if (isNearTechDoor({ x: fpCamera.position.x, z: fpCamera.position.z }, 2.5, activeSpec)) {
          toggleTechDoor();
        }
        break;
      case 'KeyF':
        if (currentLookCable) {
          selectCable(currentLookCable);
        } else if (currentLookTarget) {
          onOpenFicha?.(currentLookTarget);
        }
        break;
    }
  }
  function onKeyUp(e: KeyboardEvent) {
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        moveKeys.forward = false;
        break;
      case 'KeyS':
      case 'ArrowDown':
        moveKeys.backward = false;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        moveKeys.left = false;
        break;
      case 'KeyD':
      case 'ArrowRight':
        moveKeys.right = false;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        moveKeys.shift = false;
        break;
    }
  }
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  fpControls.addEventListener('lock', () => {
    onTourState?.(true, true);
  });
  fpControls.addEventListener('unlock', () => {
    if (isTour) {
      onTourState?.(true, false);
    }
  });

  let labels: Label[] = [];
  let networkLabels: Label[] = [];
  let picks: T.Mesh[] = [];
  const upperWalls: T.Mesh[] = [];
  const ghostWalls: T.Mesh[] = [];
  const rackForeground: T.Mesh[] = [];

  const sunlight = new T.DirectionalLight(0xfff4dc, 2.25);
  sunlight.position.set(-3, 15, 4);
  sunlight.target.position.set(room.w / 2, 0, room.d / 2);
  sunlight.castShadow = true;
  sunlight.shadow.mapSize.set(1536, 1536);
  Object.assign(sunlight.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 0.5, far: 35 });
  sunlight.shadow.normalBias = 0.025;
  scene.add(sunlight, sunlight.target, new T.HemisphereLight(0xf5f9ff, 0x68798a, 1.85));

  const unitBox = new T.BoxGeometry();
  const unitPlane = new T.PlaneGeometry();
  const selectedCable = new T.MeshBasicMaterial({ color: 0x006ee6 });
  const solids = new Map<number, T.MeshStandardMaterial>();
  function solid(color: number) {
    if (!solids.has(color)) solids.set(color, new T.MeshStandardMaterial({ color, roughness: 0.83 }));
    return solids.get(color)!;
  }
  function box(group: T.Group, r: Rect, bottom: number, h: number, color: number, material?: T.Material) {
    const mesh = new T.Mesh(unitBox, material ?? solid(color));
    mesh.position.set(r.x, bottom + h / 2, r.z);
    mesh.scale.set(r.w, h, r.d);
    mesh.castShadow = !material;
    mesh.receiveShadow = !material;
    group.add(mesh);
    return mesh;
  }

  const paperColors: Partial<Record<ComponentKind, number>> = {
    computer: 0x26262d, monitor: 0x22232b, tower: 0x252633, keyboard: 0x3b3d45, mouse: 0x3b3d45,
    desk: 0xbf9259, counter: 0xbf9259, chair: 0x46574f, wall: 0xf3ebdd, window: 0xa3ccdb, door: 0xa8764c,
    rack: 0x4a4140, server: 0xbec0bd, cable: 0x205aca, duct: 0xc2915c,
  };
  const paperGlass = new T.MeshStandardMaterial({ color: paperColors.window, transparent: true, opacity: 0.45, depthWrite: false });
  const paperCutaway = new T.MeshStandardMaterial({ color: paperColors.wall, transparent: true, opacity: 0.30, depthWrite: false });
  function applyPaper(mesh: T.Mesh) {
    const kind = mesh.userData.materialKind as ComponentKind;
    if (!isMaquette || !kind || mesh.userData.keepMaterial) return;
    if (!technicalMaterials.has(mesh)) technicalMaterials.set(mesh, mesh.material);
    mesh.material = kind === 'window' ? paperGlass
      : kind === 'wall' && ghostWalls.includes(mesh) && view !== 'top' ? paperCutaway
      : solid(mesh.userData.paperColor ?? paperColors[kind] ?? colors.pc);
  }
  function tag(mesh: T.Mesh, kind: ComponentKind, id: string, paperColor?: number) {
    Object.assign(mesh.userData, { materialKind: kind, materialId: id, paperColor });
    applyPaper(mesh);
    return mesh;
  }
  function restoreMaterials() {
    for (const [mesh, material] of technicalMaterials) mesh.material = material;
    technicalMaterials.clear();
  }

  const footprint = { x: room.w / 2, z: room.d / 2, w: room.w, d: room.d };
  // BoxGeometry orders the faces +X, -X, +Y, -Y, +Z, -Z. The floor
  // is the slab's top face, with no second surface at the same depth.
  const base = solid(colors.base);
  const slab = new T.Mesh(unitBox, [base, base, solid(colors.floor), base, base, base]);
  slab.position.set(footprint.x, -room.slab / 2, footprint.z);
  slab.scale.set(footprint.w, room.slab, footprint.d);
  slab.castShadow = slab.receiveShadow = true;
  architecture.add(slab);
  const displaySlab = box(maquetteExtras, { ...footprint, w: displayBase.width * scale, d: displayBase.depth * scale },
    -room.slab - displayBase.thickness * scale, displayBase.thickness * scale, 0xab8054);
  const infrastructure = infrastructureView(
    createModel('compactA2', 'occupied'), buildNetwork(), box, tag, -room.slab,
  );
  const infrastructureRoot = new T.Group();
  infrastructureRoot.add(...Object.values(infrastructure));
  infrastructureRoot.visible = false;
  scene.add(infrastructureRoot);
  const climate = climateView();
  maquetteExtras.add(...climate);
  const grid = new T.GridHelper(28, 28, 0xa9bbca, 0xbfcddb);
  grid.position.set(room.w / 2, -room.slab - 0.005, room.d / 2);
  architecture.add(grid);
  const glass = new T.MeshStandardMaterial({ color: colors.glass, transparent: true, opacity: 0.36, depthWrite: false });
  const ghost = new T.MeshStandardMaterial({ color: colors.wall, transparent: true, opacity: 0.30, depthWrite: false });
  for (const wall of walls) {
    for (const part of wallParts(wall)) {
      const near = ['Frente', 'Derecho', 'Cuarto lateral', 'Cuarto frontal'].includes(wall.id);
      const rect = part.glass ? { ...part.rect, [wall.axis === 'x' ? 'd' : 'w']: 0.035 } : part.rect;
      const mesh = box(architecture, rect, part.bottom, part.top - part.bottom, colors.wall, part.glass ? glass : undefined);
      if (near && !part.glass) ghostWalls.push(mesh);
      const window = part.glass && wall.openings.find(o => (o.start + o.end) / 2 === (wall.axis === 'x' ? rect.x : rect.z));
      mesh.userData.wallId = wall.id;
      tag(mesh, window ? 'window' : 'wall', window ? window.id : wall.id);
      if (part.bottom > 0) upperWalls.push(mesh);
      if (wall.id === 'Cuarto frontal') rackForeground.push(mesh);
    }
  }
  const techDoorPivot = new T.Group();
  techDoorPivot.position.set(techDoor.start, 0, technical.z);
  architecture.add(techDoorPivot);
  const techDoorMeshes: T.Mesh[] = [];

  for (const leaf of leaves) {
    const material = leaf.door === entrance.id ? glass : ghost;
    if (leaf.door === techDoor.id) {
      const localRect: Rect = { x: leaf.width / 2, z: 0, w: leaf.width, d: leafThickness };
      const pane = box(techDoorPivot, localRect, 0, leaf.height, colors.door, material);
      const rail = box(techDoorPivot, localRect, 0, 0.045, colors.door);
      tag(pane, 'door', leaf.id);
      tag(rail, 'door', leaf.id);
      rackForeground.push(pane, rail);
      techDoorMeshes.push(pane, rail);
      pane.userData.isTechDoor = true;
      rail.userData.isTechDoor = true;
    } else {
      const tip = leafTip(leaf, Math.PI / 2);
      const rect = { x: leaf.hinge.x, z: (tip.z + leaf.hinge.z) / 2, w: leafThickness, d: leaf.width };
      tag(box(architecture, rect, 0, leaf.height, colors.door, material), 'door', leaf.id);
      tag(box(architecture, rect, 0, 0.045, colors.door), 'door', leaf.id);
    }
  }
  // Initialize open at 90 deg (matching baseline anteproyecto)
  techDoorPivot.rotation.y = Math.PI / 2;

  function setTechDoor(open: boolean) {
    techDoorOpen = open;
    techDoorPivot.rotation.y = open ? Math.PI / 2 : 0;
    if (m56Arch) m56Arch.techDoorPivot.rotation.y = open ? Math.PI / 2 : 0;
    if (currentModel) {
      activeObstacles = createObstacles(currentModel, techDoorOpen);
    }
    renderer.shadowMap.needsUpdate = true;
    onDoorState?.(techDoorOpen);
  }

  function toggleTechDoor() {
    setTechDoor(!techDoorOpen);
    return techDoorOpen;
  }
  box(architecture, waiting, 0.13, 0.34, colors.seat);
  box(architecture, { ...waiting, z: maxZ(waiting) - 0.07, d: 0.14 }, 0.44, 0.40, colors.seat);
  const rack = technical.rack;
  const rackMeshes = [box(architecture, rack, 0, rackHeight, colors.pc)];
  rackMeshes[0].name = 'RACK-01';
  tag(rackMeshes[0], 'rack', 'RACK-01');
  for (const [key, device] of Object.entries(rackDevices)) {
    const { x, y, z } = device.point;
    const color = { panel: 0x59687b, switch: 0x2c5261, router: 0x4b4c69, ont: 0xadb9c4 }[key]!;
    const face = box(architecture, { x, z, w: device.w, d: 0.015 }, y - device.h / 2, device.h, color);
    face.name = device.id;
    tag(face, 'rack', 'RACK-01', color);
    rackMeshes.push(face);
    for (const [index, port] of devicePorts(device).entries()) {
      const jack = box(architecture, { ...port, w: 0.011, d: 0.002 }, port.y - 0.004, 0.008, 0x102234);
      jack.name = device.id;
      jack.userData.port = index + 1;
      rackMeshes.push(jack);
    }
  }
  box(architecture, { ...serverPosition, w: 0.24, d: 0.20 }, serverPosition.y - 0.025, 0.025, 0x64738a);
  const wallX = room.w - room.wall;
  box(architecture, { x: (wallX + serverPosition.x) / 2, z: serverPosition.z,
    w: wallX - serverPosition.x, d: 0.07 }, serverPosition.y - 0.065, 0.04, 0x64738a);
  const mac = box(architecture, { ...serverPosition, w: server.w, d: server.d }, serverPosition.y, server.height, 0xc9d3dc);
  mac.name = server.id;
  tag(mac, 'server', server.id);
  rackMeshes.push(mac);

  type ArchSet = {
    group: T.Group;
    slab: T.Mesh;
    upperWalls: T.Mesh[];
    ghostWalls: T.Mesh[];
    rackForeground: T.Mesh[];
    techDoorPivot: T.Group;
    techDoorMeshes: T.Mesh[];
    rackMeshes: T.Mesh[];
    rack: Rect;
    rackDevices: typeof rackDevices;
    serverPosition: NetworkPoint;
    extras?: Maquette56Groups;
  };
  const classicArch: ArchSet = {
    group: architecture, slab, upperWalls, ghostWalls, rackForeground,
    techDoorPivot, techDoorMeshes, rackMeshes, rack, rackDevices, serverPosition,
  };
  let m56Arch: ArchSet | undefined;
  let activeArch: ArchSet = classicArch;
  let finalOptions: FinalOptions | null = null;
  const transparentFloorMat = new T.MeshStandardMaterial({ color: colors.floor, transparent: true, opacity: 0.24, depthWrite: false, roughness: 0.85 });

  function ensureM56Arch(model: Model): ArchSet {
    if (m56Arch) return m56Arch;
    const spec = model.spec;
    const r = spec.room;
    const group = new T.Group();
    const altUpper: T.Mesh[] = [];
    const altGhost: T.Mesh[] = [];
    const altRackFg: T.Mesh[] = [];
    const altDoorMeshes: T.Mesh[] = [];
    const altRackMeshes: T.Mesh[] = [];

    const altSlab = new T.Mesh(unitBox, [base, base, solid(colors.floor), base, base, base]);
    altSlab.position.set(r.w / 2, -r.slab / 2, r.d / 2);
    altSlab.scale.set(r.w, r.slab, r.d);
    altSlab.castShadow = altSlab.receiveShadow = true;
    group.add(altSlab);

    const altGrid = new T.GridHelper(32, 32, 0xa9bbca, 0xbfcddb);
    altGrid.position.set(r.w / 2, -r.slab - spec.base.thickness - 0.005, r.d / 2);
    group.add(altGrid);

    for (const wall of spec.walls) {
      for (const part of wallParts(wall, r)) {
        const near = ['Frente', 'Derecho', 'Cuarto lateral', 'Cuarto frontal'].includes(wall.id);
        const rect = part.glass ? { ...part.rect, [wall.axis === 'x' ? 'd' : 'w']: 0.035 } : part.rect;
        const mesh = box(group, rect, part.bottom, part.top - part.bottom, colors.wall, part.glass ? glass : undefined);
        if (near && !part.glass) altGhost.push(mesh);
        mesh.userData.wallId = wall.id;
        if (part.bottom > 0) altUpper.push(mesh);
        if (wall.id === 'Cuarto frontal') altRackFg.push(mesh);
      }
    }

    const altDoorPivot = new T.Group();
    altDoorPivot.position.set(spec.techDoor.start, 0, spec.technical.z);
    group.add(altDoorPivot);
    for (const leaf of spec.leaves) {
      const material = leaf.door === spec.entrance.id ? glass : ghost;
      if (leaf.door === spec.techDoor.id) {
        const localRect: Rect = { x: leaf.width / 2, z: 0, w: leaf.width, d: leafThickness };
        const pane = box(altDoorPivot, localRect, 0, leaf.height, colors.door, material);
        const rail = box(altDoorPivot, localRect, 0, 0.045, colors.door);
        altRackFg.push(pane, rail);
        altDoorMeshes.push(pane, rail);
        pane.userData.isTechDoor = true;
        rail.userData.isTechDoor = true;
      } else {
        const tip = leafTip(leaf, Math.PI / 2);
        const rect = { x: leaf.hinge.x, z: (tip.z + leaf.hinge.z) / 2, w: leafThickness, d: leaf.width };
        box(group, rect, 0, leaf.height, colors.door, material);
        box(group, rect, 0, 0.045, colors.door);
      }
    }
    altDoorPivot.rotation.y = techDoorOpen ? Math.PI / 2 : 0;

    box(group, spec.waiting, 0.13, 0.34, colors.seat);
    box(group, { ...spec.waiting, z: maxZ(spec.waiting) - 0.07, d: 0.14 }, 0.44, 0.40, colors.seat);

    const altRack = spec.technical.rack;
    const altRackLayout = rackLayoutFor(altRack);
    const rackMesh = box(group, altRack, 0, rackHeight, colors.pc);
    rackMesh.name = 'RACK-01';
    altRackMeshes.push(rackMesh);
    for (const [key, device] of Object.entries(altRackLayout.rackDevices)) {
      const { x, y, z } = device.point;
      const color = { panel: 0x59687b, switch: 0x2c5261, router: 0x4b4c69, ont: 0xadb9c4 }[key]!;
      const face = box(group, { x, z, w: device.w, d: 0.015 }, y - device.h / 2, device.h, color);
      face.name = device.id;
      altRackMeshes.push(face);
      for (const [index, port] of devicePorts(device).entries()) {
        const jack = box(group, { ...port, w: 0.011, d: 0.002 }, port.y - 0.004, 0.008, 0x102234);
        jack.name = device.id;
        jack.userData.port = index + 1;
        altRackMeshes.push(jack);
      }
    }
    const srvPos = altRackLayout.serverPosition;
    box(group, { ...srvPos, w: 0.34, d: 0.28 }, srvPos.y - 0.025, 0.025, 0x64738a);
    const altWallX = r.w - r.wall;
    box(group, { x: (altWallX + srvPos.x) / 2, z: srvPos.z, w: altWallX - srvPos.x, d: 0.08 },
      srvPos.y - 0.065, 0.04, 0x64738a);
    const srvMesh = box(group, { ...srvPos, w: 0.24, d: 0.24 }, srvPos.y, 0.12, 0xc9d3dc);
    srvMesh.name = server.id;
    altRackMeshes.push(srvMesh);

    const extras = buildMaquette56Extras(model, buildNetwork('maquette56x71'), box, solid);
    extras.baseAndRoom.traverse(child => {
      if (child instanceof T.Mesh && (child.name === 'TE-01' || child.name === 'UPS-01')) altRackMeshes.push(child);
    });
    group.add(extras.root);
    group.visible = false;
    scene.add(group);
    m56Arch = {
      group, slab: altSlab, upperWalls: altUpper, ghostWalls: altGhost, rackForeground: altRackFg,
      techDoorPivot: altDoorPivot, techDoorMeshes: altDoorMeshes, rackMeshes: altRackMeshes,
      rack: altRack, rackDevices: altRackLayout.rackDevices, serverPosition: srvPos, extras,
    };
    return m56Arch;
  }

  const infrastructureInspector = infrastructureInspection({
    architecture, objects, infrastructure: infrastructureRoot, extras: maquetteExtras, network: networkGroup,
    zones, annotations, guide: guideExtras, floor: slab, grid, base: displaySlab, rackMeshes, door: techDoorPivot,
  });

  const overlayMaterials = new Map<string, T.MeshBasicMaterial>();
  function plane(group: T.Group, r: Rect, y: number, color: number, opacity: number) {
    const key = `${color}:${opacity}`;
    if (!overlayMaterials.has(key)) overlayMaterials.set(key, new T.MeshBasicMaterial({
      color, transparent: true, opacity, depthWrite: false, side: T.DoubleSide,
    }));
    const mesh = new T.Mesh(unitPlane, overlayMaterials.get(key));
    mesh.rotation.x = -Math.PI / 2;
    mesh.scale.set(r.w, r.d, 1);
    mesh.position.set(r.x, y, r.z);
    mesh.renderOrder = 2;
    group.add(mesh);
    return mesh;
  }

  function line(group: T.Group, points: T.Vector3[], color: number, loop = false) {
    const geometry = new T.BufferGeometry().setFromPoints(points);
    const material = new T.LineBasicMaterial({ color });
    const object = loop ? new T.LineLoop(geometry, material) : new T.Line(geometry, material);
    group.add(object);
  }

  function outline(group: T.Group, r: Rect, y: number, color: number) {
    line(group, [
      new T.Vector3(minX(r), y, minZ(r)), new T.Vector3(maxX(r), y, minZ(r)),
      new T.Vector3(maxX(r), y, maxZ(r)), new T.Vector3(minX(r), y, maxZ(r)),
    ], color, true);
  }

  function label(text: string, point: T.Vector3, selected = false) {
    const element = document.createElement('span');
    element.className = selected ? 'model-label selected' : 'model-label';
    element.textContent = text;
    labelLayer.append(element);
    labels.push({ element, point });
  }

  function showNetwork(network: Network, options: NetworkView) {
    guideNetwork = network;
    clear(networkGroup);
    networkLayer.replaceChildren();
    networkLabels = [];
    const activeDevices = network.rackDevices;
    const activeSrvPos = network.serverPosition;
    const activeRack = activeArch.rack;
    const deskTop = activeSpec.furniture.deskHeight;
    const addNetworkLabel = (id: string, point: T.Vector3, active = false) => {
      const element = document.createElement('span');
      element.className = active ? 'model-label network selected' : 'model-label network';
      element.textContent = id;
      networkLayer.append(element);
      networkLabels.push({ element, point });
    };
    if (isMaquette) { applyGuide(); return; }
    const finalFocusId = finalOptions?.focusStation;
    if (finalFocusId && activeArch.extras) {
      const conn = activeArch.extras.connections.find(c => c.id === finalFocusId);
      if (conn) {
        addNetworkLabel(`RJ45 · ${conn.jackId}`, new T.Vector3(conn.jackPoint.x, conn.jackPoint.y + 0.14, conn.jackPoint.z), true);
        addNetworkLabel(`Enchufe · ${conn.powerId}`, new T.Vector3(conn.powerUpper.x, conn.powerUpper.y + 0.14, conn.powerUpper.z), true);
        addNetworkLabel(`Caja · ${conn.boxId}`, new T.Vector3(conn.boxCenter.x, conn.boxCenter.y - 0.15, conn.boxCenter.z), false);
      }
    } else if (options.equipmentLabels) {
      if (view === 'rack') {
        for (const item of Object.values(activeDevices)) {
          addNetworkLabel(item.id, new T.Vector3(item.point.x + item.w / 2 + 0.09, item.point.y, item.point.z), options.equipment === item.id);
        }
        addNetworkLabel(server.id, new T.Vector3(activeSrvPos.x, activeSrvPos.y + 0.13, activeSrvPos.z), options.equipment === server.id);
        addNetworkLabel('RACK-01', new T.Vector3(activeRack.x, 0.10, maxZ(activeRack) + 0.015), options.equipment === 'RACK-01');
      } else {
        for (const item of Object.values(activeDevices)) {
          if (activeSpec.layoutGroup === 'maquette56x71') continue;
          addNetworkLabel(item.id, new T.Vector3(item.point.x + item.w / 2 + 0.09, item.point.y, item.point.z), options.equipment === item.id);
        }
        addNetworkLabel(server.id, new T.Vector3(activeSrvPos.x + 0.15, activeSrvPos.y + 0.24, activeSrvPos.z - 0.15), options.equipment === server.id);
        addNetworkLabel('RACK-01', new T.Vector3(activeRack.x, 0.12, maxZ(activeRack) + 0.32), options.equipment === 'RACK-01');
      }
      if (activeSpec.layoutGroup === 'maquette56x71') {
        addNetworkLabel('TE-01', new T.Vector3(m56Panel.x - 0.12, m56Panel.y + m56Panel.h + 0.18, m56Panel.z), options.equipment === 'TE-01');
        addNetworkLabel('UPS-01', new T.Vector3(m56Ups.x - 0.16, m56Ups.h + 0.12, m56Ups.z + 0.22), options.equipment === 'UPS-01');
        if (view === 'rack') {
          addNetworkLabel('PE-UPS', new T.Vector3(m56Ups.x, 0.54, 0.28), false);
          addNetworkLabel('HVAC-03 (12k BTU)', new T.Vector3(9.92, 2.52, 2.00), options.equipment === 'HVAC-03');
        }
      }
    }
    const ports = portMap(network).sw;
    for (const [key, device] of [['panel', activeDevices.panel], ['switch', activeDevices.switch]] as const) {
      for (const [i, p] of devicePorts(device).entries()) {
        const highlighted = options.ports[key] === i + 1;
        const assignment = ports[i];
        if (!highlighted && (!options.logical || key === 'panel' || assignment.mode === 'reserved')) continue;
        const color = highlighted ? 0xffcb45 : assignment.mode === 'trunk' ? trunkColor : vlans[assignment.vlans[0]].color;
        box(networkGroup, { ...p, w: highlighted ? 0.015 : 0.010, d: 0.004 },
          p.y - 0.004, 0.008, color, solid(color));
      }
    }
    if (!options.enabled) return;
    const selected = network.links.find(link => link.id === options.selected);
    const projected = (p: NetworkPoint) => new T.Vector3(p.x, Math.max(p.y, projectedY), p.z);
    const supportMaterial = solid(0x58869b);
    const cableMaterial = solid(0x1266b3);
    const cablePoint = (p: T.Vector3) => p.clone().add(new T.Vector3(0, 0.038, 0.047));
    const joints = new Map<string, { point: T.Vector3; count: number }>();
    function bar(a: T.Vector3, b: T.Vector3, width: number, depth: number, material: T.Material) {
      const delta = b.clone().sub(a);
      const length = delta.length();
      if (length < 1e-8) return;
      const mesh = new T.Mesh(unitBox, material);
      mesh.position.copy(a).lerp(b, 0.5);
      mesh.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), delta.normalize());
      mesh.scale.set(width, length, depth);
      networkGroup.add(mesh);
      return mesh;
    }
    const m56EthCache = new Map<string, CableInfo>();
    const ethInfoForDuct = (cableId: string) => {
      if (activeSpec.layoutGroup !== 'maquette56x71' || !currentModel) return undefined;
      const link = network.links.find(l => l.id === cableId);
      if (!link) return undefined;
      if (!m56EthCache.has(link.equipment)) {
        const info = m56EthernetCableInfo(currentModel, network, link.equipment);
        if (info) m56EthCache.set(link.equipment, info);
      }
      return m56EthCache.get(link.equipment);
    };
    for (const duct of network.ducts) {
      const a = projected(duct.from);
      const b = projected(duct.to);
      const [width, depth] = sectionSize[duct.section];
      const ductCableInfo = ethInfoForDuct(selected?.id ?? duct.cables[0]);
      if (options.ducts) {
        const mesh = bar(a, b, width, depth, supportMaterial);
        if (mesh) {
          tag(mesh, 'duct', duct.id);
          mesh.userData.segment = duct.id;
          if (ductCableInfo) mesh.userData.cableInfo = ductCableInfo;
        }
        for (const p of [a, b]) {
          const key = p.toArray().join(',');
          const joint = joints.get(key) ?? { point: p, count: 0 };
          joint.count++;
          joints.set(key, joint);
        }
      }
      if (options.cables && (options.showAll || selected?.segments.includes(duct))) {
        const thickness = selected ? 0.034 : 0.018;
        const mesh = bar(cablePoint(a), cablePoint(b), thickness, thickness, selected ? selectedCable : cableMaterial);
        if (mesh) {
          tag(mesh, 'cable', selected?.id ?? duct.cables[0]);
          mesh.userData.segment = duct.id;
          if (ductCableInfo) mesh.userData.cableInfo = ductCableInfo;
        }
      }
    }
    for (const { point, count } of joints.values()) {
      if (count < 2) continue;
      box(networkGroup, { ...point, w: 0.092, d: 0.092 }, point.y - 0.025, 0.049,
        0x385970, solid(0x385970));
    }
    if (options.cables && !isMaquette) {
      const panel = devicePorts(activeDevices.panel);
      const ports = devicePorts(activeDevices.switch);
      const patchIndices = view === 'rack' || options.showAll ? network.links.map((_, i) => i)
        : selected ? [network.links.indexOf(selected)] : [];
      for (const index of patchIndices) {
        const a = panel[index];
        const b = ports[index];
        line(networkGroup, [a, { ...a, z: a.z + 0.025 }, { ...b, z: b.z + 0.025 }, b]
          .map(p => new T.Vector3(p.x, p.y, p.z)), 0xd28e37);
      }
      for (const patch of network.localPatches) {
        line(networkGroup, patch.points.map(p => new T.Vector3(p.x, p.y, p.z)), 0xf4ac42);
      }
    }
    for (const link of network.links) {
      const { x, y, z } = link.outletPoint;
      box(networkGroup, { x, z, w: 0.065, d: 0.045 }, y - 0.018, 0.045, 0x355374, solid(0x355374)).name = link.outlet;
      if (options.logical && view !== 'rack') {
        const color = vlans[link.equipment === 'ADM-01' ? 20 : 10].color;
        plane(networkGroup, { x, z, w: 0.32, d: 0.13 }, deskTop + 0.008, color, 0.86);
      }
      if (!options.outlets && selected !== link) continue;
      addNetworkLabel(link.outlet, new T.Vector3(x, deskTop + 0.42, z), selected === link);
    }
    applyGuide();
  }

  function station(group: T.Group, item: Model['admin'] & { column?: number }, admin: boolean) {
    const { desk, chair, orientation } = item;
    const isFront = orientation === 0;
    const furnitureGroup = new T.Group();
    furnitureGroup.name = item.id;
    group.add(furnitureGroup);
    const top = activeSpec.furniture.deskHeight;
    const slab = models.desktop.thickness;
    tag(box(furnitureGroup, desk, top - slab, slab, colors.table), admin ? 'counter' : 'desk', item.id);
    if (!admin && activeSpec.furniture.continuousRow) {
      const col = item.column ?? 0;
      const legXs = col === 0 ? [minX(desk) + 0.07] : col === 4 ? [maxX(desk) - 0.07] : col === 2 ? [desk.x] : [];
      for (const x of legXs) {
        for (const z of [minZ(desk) + 0.07, maxZ(desk) - 0.07]) {
          tag(box(furnitureGroup, { x, z, w: 0.055, d: 0.055 }, 0, top - slab, colors.legs), 'desk', item.id, 0x9f794e);
        }
      }
    } else {
      for (const x of [minX(desk) + 0.07, maxX(desk) - 0.07]) {
        for (const z of [minZ(desk) + 0.07, maxZ(desk) - 0.07]) {
          tag(box(furnitureGroup, { x, z, w: 0.045, d: 0.045 }, 0, top - slab, colors.legs), admin ? 'counter' : 'desk', item.id, 0x9f794e);
        }
      }
    }
    const { x, towerX, towerDepth, monitorZ, inputZ } = stationHardware(item);
    const customHw = activeSpec.hardware;
    const t = models.tower, m = models.monitor, k = models.keyboard, s = models.seat;
    const tw = customHw?.towerW ?? t.w;
    const th = customHw?.towerH ?? t.h;
    const td = customHw ? Math.min(desk.d - 0.14, customHw.towerD) : towerDepth;
    const tx = customHw ? x + (admin ? 0.56 : -0.44) : towerX;
    const mw = customHw?.monitorW ?? m.w;
    const mh = customHw?.screenH ?? m.screenH;
    const standH = customHw ? customHw.monitorH - customHw.screenH : 0.104;
    tag(box(furnitureGroup, { x: tx, z: desk.z, w: tw, d: td },
      0.025, th, colors.pc), 'tower', item.id);
    tag(box(furnitureGroup, { x, z: monitorZ, w: customHw ? 0.30 : 0.17, d: m.d }, top, 0.018, colors.pc), 'monitor', item.id);
    tag(box(furnitureGroup, { x, z: monitorZ, w: 0.065, d: 0.045 }, top + 0.018, Math.max(0.05, standH - 0.018), colors.pc), 'monitor', item.id);
    tag(box(furnitureGroup, { x, z: monitorZ, w: mw, d: m.screenD }, top + standH, mh, colors.pc), 'monitor', item.id);
    tag(box(furnitureGroup, { x, z: monitorZ + Math.cos(orientation) * 0.019, w: mw - 0.06, d: 0.005 },
      top + standH + 0.03, mh - 0.06, colors.screen), 'monitor', item.id, 0x718b9b);
    tag(box(furnitureGroup, { x, z: inputZ, w: customHw ? 0.46 : k.w, d: customHw ? 0.16 : k.d }, top, k.h, colors.pc), 'keyboard', item.id);
    if (isMaquette || customHw) {
      const mouse = models.mouse;
      tag(box(furnitureGroup, { w: customHw ? 0.10 : mouse.w, d: customHw ? 0.14 : mouse.d, x: x + (customHw ? 0.34 : 0.24),
        z: inputZ }, top, mouse.h, colors.pc), 'mouse', item.id);
    }
    const seat = { ...chair, w: customHw ? 0.50 : s.w, d: Math.min(chair.d * 0.84, s.maxD) };
    const seatBaseH = customHw ? 0.34 : 0.43;
    tag(box(furnitureGroup, { ...seat, w: 0.065, d: 0.065 }, 0.03, seatBaseH - 0.01, colors.legs), 'chair', item.id);
    tag(box(furnitureGroup, { ...seat, w: seat.w * 0.85, d: 0.065 }, 0.025, 0.04, colors.legs), 'chair', item.id);
    tag(box(furnitureGroup, { ...seat, w: 0.065, d: seat.d * 0.92 }, 0.025, 0.04, colors.legs), 'chair', item.id);
    tag(box(furnitureGroup, seat, seatBaseH, 0.065, colors.seat), 'chair', item.id);
    tag(box(furnitureGroup, { ...seat, z: (isFront ? maxZ(seat) : minZ(seat)), d: 0.055 }, seatBaseH + 0.05, customHw ? 0.28 : s.backH, colors.seat), 'chair', item.id);
    plane(zones, desk, 0.015, colors.deskMark, 0.35);
    outline(zones, desk, top + 0.006, colors.deskMark);
    plane(zones, chair, 0.021, colors.chairMark, 0.43);
    outline(zones, chair, 0.025, colors.chairMark);
  }

  function dimension(a: Point, b: Point, text: string, selected = false) {
    const color = selected ? 0x9b5b1f : 0x466b82;
    const y = 0.05;
    const a3 = new T.Vector3(a.x, y, a.z);
    const b3 = new T.Vector3(b.x, y, b.z);
    line(annotations, [a3, b3], color);
    const normal = new T.Vector3(b.z - a.z, 0, a.x - b.x).normalize().multiplyScalar(0.095);
    for (const p of [a3, b3]) line(annotations, [p.clone().sub(normal), p.clone().add(normal)], color);
    label(text, a3.clone().lerp(b3, 0.5), selected);
  }

  function syncArchitecture(model: Model) {
    const nextSpec = model.spec;
    if (nextSpec.layoutGroup === activeSpec.layoutGroup) return;
    activeSpec = nextSpec;
    activeArch = nextSpec.layoutGroup === 'maquette56x71' ? ensureM56Arch(model) : classicArch;
    classicArch.group.visible = activeArch === classicArch;
    if (m56Arch) m56Arch.group.visible = activeArch === m56Arch;
    const r = activeSpec.room;
    sunlight.target.position.set(r.w / 2, 0, r.d / 2);
    const span = Math.max(r.w, r.d) * 0.9;
    Object.assign(sunlight.shadow.camera, { left: -span, right: span, top: span, bottom: -span });
    sunlight.shadow.camera.updateProjectionMatrix();
    startPosition.set((activeSpec.entrance.start + activeSpec.entrance.end) / 2, eyeHeight, r.d + 0.80);
    startLookTarget.set(startPosition.x, eyeHeight, r.d * 0.45);
    setView(view);
  }

  function showZones(model: Model, inspection: Inspection, selected: Passage, destination: string) {
    infrastructureInspector.restore();
    currentModel = model;
    syncArchitecture(model);
    activeObstacles = createObstacles(model, techDoorOpen);
    clear(zones);
    clear(objects);
    clear(annotations);
    clear(highlight);
    labelLayer.replaceChildren();
    labels = [];
    picks = [];
    model.stations.forEach(s => station(objects, s, false));
    station(objects, model.admin, true);
    for (const passage of inspection.passages) {
      const active = passage.id === selected.id;
      const color = passage.width < study.width - 1e-8 ? colors.warn : colors.pass;
      const mesh = plane(zones, passage.rect, active ? 0.03 : 0.025, color, active ? 0.69 : 0.34);
      mesh.userData.id = passage.id;
      picks.push(mesh);
      if (active) outline(zones, passage.rect, 0.033, color);
    }
    for (const leaf of activeSpec.leaves) {
      const points = Array.from({ length: 25 }, (_, i) => leafTip(leaf, i * Math.PI / 48));
      const shape = new T.Shape([leaf.hinge, ...points].map(p => new T.Vector2(p.x, -p.z)));
      const material = new T.MeshBasicMaterial({ color: colors.door, transparent: true, opacity: 0.22, depthWrite: false, side: T.DoubleSide });
      const mesh = new T.Mesh(new T.ShapeGeometry(shape), material);
      mesh.userData.dispose = true;
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = 0.031;
      mesh.renderOrder = 3;
      zones.add(mesh);
      line(zones, [leaf.hinge, ...points, leaf.hinge].map(p => new T.Vector3(p.x, 0.036, p.z)), colors.door);
    }
    const activeService = serviceRectFor(activeSpec.technical);
    plane(zones, activeService, 0.028, colors.service, 0.32);
    outline(zones, activeService, 0.032, colors.service);
    const target = [inspection.mainRoute, ...inspection.targets].find(t => t.id === destination)!;
    const { path } = target;
    if (path.length > 1) {
      // Only draw changes of direction to keep the trace lightweight.
      const corners = path.filter((p, i) => i === 0 || i === path.length - 1 ||
        (path[i - 1].x !== path[i + 1].x && path[i - 1].z !== path[i + 1].z));
      line(zones, corners.map(p => new T.Vector3(p.x, 0.057, p.z)),
        target.width + 1e-8 >= study.width ? colors.route : colors.blocked);
    }
    const goal = path.at(-1) ?? target.point;
    plane(zones, { ...goal, w: 0.22, d: 0.22 }, 0.061, target.width + 1e-8 >= study.width ? colors.route : colors.blocked, 0.9);
    if (target.pinch) {
      const mark = { ...target.pinch.point, w: 0.18, d: 0.18 };
      plane(zones, mark, 0.066, colors.warn, 1);
      outline(zones, mark, 0.069, 0x724011);
    }
    const deskTop = activeSpec.furniture.deskHeight;
    const activeStation = [...model.stations, model.admin].find(s => s.id === destination);
    if (activeStation) outline(highlight, activeStation.desk, deskTop + 0.012, colors.route);

    const activeRoom = activeSpec.room;
    const isM56 = activeSpec.layoutGroup === 'maquette56x71';
    const fmtCm = (m: number) => `${(m * 100 / activeSpec.scale).toFixed(1)} cm`;
    if (isM56) {
      const bx0 = activeRoom.w / 2 - activeSpec.base.w / 2;
      const bx1 = activeRoom.w / 2 + activeSpec.base.w / 2;
      const bz0 = activeRoom.d / 2 - activeSpec.base.d / 2;
      const bz1 = activeRoom.d / 2 + activeSpec.base.d / 2;
      dimension({ x: bx0, z: bz1 + 0.45 }, { x: bx1, z: bz1 + 0.45 }, 'Base 56.0 cm (int. 50.0 cm)');
      dimension({ x: bx0 - 0.45, z: bz0 }, { x: bx0 - 0.45, z: bz1 }, 'Base 71.3 cm (int. 65.3 cm)');
      const row0 = model.stations.filter(s => s.row === 0);
      dimension({ x: minX(row0[0].desk), z: minZ(row0[0].desk) - 0.22 },
        { x: maxX(row0[4].desk), z: minZ(row0[0].desk) - 0.22 }, 'Mesa 36.0 cm (5 PCs)');
    } else {
      dimension({ x: 0, z: activeRoom.d + 0.40 }, { x: activeRoom.w, z: activeRoom.d + 0.40 }, meters(activeRoom.w));
      dimension({ x: -0.40, z: 0 }, { x: -0.40, z: activeRoom.d }, meters(activeRoom.d));
    }
    if (!finalOptions) {
      const r = selected.rect;
      const at = selected.at ?? r;
      const dimLabel = isM56 ? `${fmtCm(selected.width)} (${meters(selected.width)})` : meters(selected.width);
      if (selected.direction === 'x') {
        dimension({ x: at.x, z: minZ(r) }, { x: at.x, z: maxZ(r) }, dimLabel, true);
      } else {
        dimension({ x: minX(r), z: at.z }, { x: maxX(r), z: at.z }, dimLabel, true);
      }
    }
    label('Recepción', new T.Vector3(model.admin.desk.x, deskTop + 0.2, model.admin.desk.z));
    label(isM56 ? 'Cuarto servicio (10.5 × 17 cm)' : 'Cuarto técnico',
      isM56 ? new T.Vector3(9.18, 2.25, activeSpec.technical.z + 0.15) : new T.Vector3(activeArch.rack.x, activeArch.serverPosition.y + 0.26, activeArch.rack.z));
    label('Espera', new T.Vector3(activeSpec.waiting.x, 0.72, activeSpec.waiting.z));
    applyFinalMode();
    renderer.shadowMap.needsUpdate = true;
  }

  function clear(group: T.Group) {
    for (const object of group.children) {
      object.traverse(child => {
        guideVisibility.delete(child);
        if (child instanceof T.Mesh) technicalMaterials.delete(child);
      });
      if (object instanceof T.Line) {
        object.geometry.dispose();
        object.material.dispose();
      }
      if (object instanceof T.Mesh && object.userData.dispose) {
        object.geometry.dispose();
        object.material.dispose();
      }
    }
    group.clear();
  }

  function fit() {
    const { clientWidth: w, clientHeight: h } = container;
    if (w === 0 || h === 0) return;
    const ratio = w / h;
    const isM56 = activeSpec.layoutGroup === 'maquette56x71';
    const halfHeight = view === 'detail' ? detail?.climate
      ? Math.max(detail.climate.halfHeight, 0.67 / ratio) : Math.max(0.88, 1.15 / ratio) : isMaquette ? Math.max(view === 'top' ? 7.05 : 8.65, 8.3 / ratio)
      : view === 'rack' ? (isM56 ? Math.max(1.30, 1.38 / ratio) : Math.max(0.70, 0.82 / ratio))
        : isM56 ? Math.max(view === 'top' ? 7.9 : 8.8, 7.6 / ratio)
          : Math.max(view === 'top' ? 5.85 : 6.95, 6.4 / ratio);
    camera.left = -halfHeight * ratio;
    camera.right = halfHeight * ratio;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.updateProjectionMatrix();

    fpCamera.aspect = ratio;
    fpCamera.updateProjectionMatrix();

    renderer.setSize(w, h, false);
  }

  function setView(next: CameraView) {
    infrastructureInspector.restore();
    restoreGuideVisibility();
    if (isTour) {
      isTour = false;
      controls.enabled = true;
      if (fpControls.isLocked) fpControls.unlock();
      labelLayer.hidden = !userDimensions;
      (labelLayer as HTMLElement).style.display = userDimensions ? '' : 'none';
      (networkLayer as HTMLElement).style.display = '';
      annotations.visible = userDimensions;
      zones.visible = userCirculation;
      onTourState?.(false, false);
      onInspectTarget?.(null);
    }
    view = next;
    const activeRoom = activeSpec.room;
    const activeRack = activeArch.rack;
    const isM56 = activeSpec.layoutGroup === 'maquette56x71';
    labelLayer.classList.toggle('rack-view', view === 'rack');
    controls.target.copy(
      view === 'detail' && detail ? detail.point
        : view === 'bottom' ? new T.Vector3(activeRoom.w / 2, -0.2, activeRoom.d / 2)
          : view === 'rack' ? (isM56 ? new T.Vector3(9.18, 0.78, 1.18) : new T.Vector3(activeRack.x, 0.49, activeRack.z + 0.18))
            : new T.Vector3(activeRoom.w / 2, view === 'top' ? 0 : 0.42, activeRoom.d / 2),
    );
    camera.zoom = 1;
    // Reset any damped orbit delta before switching presets.
    controls.enableDamping = false;
    controls.update();
    controls.enableRotate = view !== 'top' && view !== 'bottom';
    controls.maxPolarAngle = view === 'bottom' ? Math.PI - 0.0001 : Math.PI / 2 - (view === 'detail' ? 0 : 0.09);
    camera.position.copy(controls.target).add(
      view === 'detail' && detail ? detail.offset
        : view === 'bottom' ? new T.Vector3(0, -18, 0.002)
          : view === 'top' ? new T.Vector3(0, 18, 0.00001)
            : view === 'rack' ? (isM56 ? new T.Vector3(-1.45, 1.25, 2.75) : new T.Vector3(-0.12, 0.40, 1.85))
              : new T.Vector3(9, 13, 14),
    );
    renderer.shadowMap.enabled = view === 'iso' || view === 'rack' || view === 'detail';
    for (const mesh of activeArch.upperWalls) mesh.visible = view === 'iso' || view === 'detail';
    for (const mesh of activeArch.rackForeground) mesh.visible = view !== 'rack' && (view === 'iso' || !activeArch.upperWalls.includes(mesh));
    for (const mesh of activeArch.ghostWalls) {
      mesh.material = view !== 'top' ? ghost : solids.get(colors.wall)!;
      technicalMaterials.delete(mesh);
      applyPaper(mesh);
      mesh.castShadow = view === 'top';
    }
    controls.update();
    controls.enableDamping = true;
    fit();
    applyGuide();
    renderer.shadowMap.needsUpdate = true;
  }

  function restoreGuideVisibility() {
    for (const [object, visible] of guideVisibility) object.visible = visible;
    guideVisibility.clear();
  }

  function applyGuide() {
    infrastructureInspector.restore();
    restoreGuideVisibility();
    clear(guideExtras);
    displaySlab.position.y = -room.slab - floorLayers.gap - displayBase.thickness * scale / 2;
    infrastructureRoot.visible = isMaquette;
    if (!isMaquette) {
      applyFinalMode();
      renderer.shadowMap.needsUpdate = true;
      return;
    }
    const phase = guidePhase;
    const staged = phase !== null && phase !== 'finish';
    const inspectFloor = floorView !== 'closed';
    const bottom = view === 'bottom';
    const focusedClimate = view === 'detail' ? detail?.climate : undefined;
    const focusedStation = view === 'detail' ? detail?.station : undefined;
    function keep(object: T.Object3D, visible: boolean) {
      guideVisibility.set(object, object.visible);
      object.visible = object.visible && visible;
    }
    keep(displaySlab, !bottom);
    keep(grid, !bottom);
    keep(objects, !focusedClimate && !inspectFloor && (!staged || phase === 'stations'));
    if (focusedStation) {
      for (const station of objects.children) {
        keep(station, station.name === focusedStation);
        if (station.name !== focusedStation) continue;
        for (const mesh of station.children) if (mesh.userData.materialKind === 'chair') keep(mesh, false);
      }
    }
    keep(networkGroup, false);
    for (const child of architecture.children) {
      if (child === slab || child === grid) continue;
      const kind = child.userData.materialKind;
      const architectural = ['wall', 'window', 'door'].includes(kind) || child === techDoorPivot;
      const visible = focusedClimate
        ? !focusedClimate.cutaway && child.userData.wallId === focusedClimate.wall
        : (view !== 'detail' || !architectural) &&
          (!staged || (phase === 'walls' ? architectural : phase === 'equipment' && !architectural));
      keep(child, !inspectFloor && visible);
    }
    for (const child of maquetteExtras.children) {
      if (child !== displaySlab) keep(child, !inspectFloor && (!staged || phase === 'equipment') &&
        (!focusedClimate || child.userData.climatePair === focusedClimate.pair));
    }
    infrastructure.frame.visible = true;
    infrastructure.access.visible = !sideOpen;
    infrastructure.services.visible = !focusedClimate && !inspectFloor && (!staged || phase === 'stations');
    infrastructure.equipment.visible = !focusedClimate && !inspectFloor && (!staged || phase === 'equipment');
    infrastructure.underData.visible = dataEnabled;
    infrastructure.underPower.visible = powerEnabled;
    infrastructure.visibleData.visible = dataEnabled && infrastructure.services.visible;
    infrastructure.visiblePower.visible = powerEnabled && infrastructure.services.visible;
    infrastructure.rackData.visible = dataEnabled && infrastructure.equipment.visible && !focusedStation;
    infrastructure.rackPower.visible = powerEnabled && infrastructure.equipment.visible;
    infrastructure.peripherals.visible = infrastructure.services.visible;
    if (focusedStation) {
      for (const group of [infrastructure.services, infrastructure.visibleData, infrastructure.visiblePower, infrastructure.peripherals]) {
        for (const mesh of group.children) keep(mesh, mesh.userData.station === focusedStation);
      }
    }
    keep(slab, !inspectFloor && !registerOpen);
    if (phase === 'base' && currentModel && !inspectFloor) {
      for (const wall of walls) {
        const length = wall.end - wall.start;
        const middle = (wall.start + wall.end) / 2;
        const trace = wall.axis === 'x'
          ? { x: middle, z: wall.fixed, w: length, d: room.wall }
          : { x: wall.fixed, z: middle, w: room.wall, d: length };
        outline(guideExtras, trace, 0.008, 0x9b642f);
      }
      for (const item of [...currentModel.stations, currentModel.admin]) outline(guideExtras, item.desk, 0.01, 0x46767a);
      outline(guideExtras, technical.rack, 0.01, 0x46767a);
    }
    if (guideNetwork && !inspectFloor && (registerOpen || phase === 'floor')) {
      const hatch = floorRegister(guideNetwork);
      outline(guideExtras, hatch, 0.016, 0xe07c18);
      if (registerOpen) {
        const floor = (x1: number, x2: number, z1: number, z2: number) =>
          box(guideExtras, { x: (x1 + x2) / 2, z: (z1 + z2) / 2, w: x2 - x1, d: z2 - z1 },
            -room.slab, room.slab, 0xf0e2c9);
        floor(0, room.w, 0, minZ(hatch));
        floor(0, room.w, maxZ(hatch), room.d);
        floor(0, minX(hatch), minZ(hatch), maxZ(hatch));
        floor(maxX(hatch), room.w, minZ(hatch), maxZ(hatch));
      }
    }
    infrastructureInspector.apply(infrastructureOptions);
    renderer.shadowMap.needsUpdate = true;
  }

  function setConstructionPhase(phase: PhaseId | null, open: boolean) {
    guidePhase = phase;
    registerOpen = open;
    applyGuide();
  }

  function showFloor(mode: FloorView, ethernet: boolean, electricity: boolean, access: boolean) {
    floorView = mode;
    dataEnabled = ethernet;
    powerEnabled = electricity;
    sideOpen = access;
    if (mode === 'bottom' && view !== 'bottom') setView('bottom');
    else if (mode !== 'bottom' && view === 'bottom') setView('iso');
    else applyGuide();
  }

  function focusMaquette(point: { x: number; y: number; z: number }, side: number, station?: string) {
    const offset = station ? new T.Vector3(3.25, 0.9, side * 12) : new T.Vector3(0.9, 0.25, side * 12);
    detail = { point: new T.Vector3(point.x, point.y, point.z), offset, station };
    setView('detail');
  }

  function focusClimate(key: string, mode: Parameters<typeof climateCamera>[1]) {
    const climate = climateCamera(key, mode);
    detail = { point: new T.Vector3().copy(climate.target), offset: new T.Vector3().copy(climate.offset), climate };
    setView('detail');
  }

  function setInfrastructure(options: InfrastructureOptions | null, select?: (id: string) => void) {
    infrastructureInspector.restore();
    infrastructureOptions = options;
    onInfrastructureStation = select;
    applyGuide();
  }

  function applyFinalMode() {
    const extras = m56Arch?.extras;
    if (!extras || activeArch !== m56Arch) return;
    if (!finalOptions) {
      extras.powerGroup.visible = true;
      extras.connectorsGroup.visible = true;
      extras.climateGroup.visible = true;
      for (const child of extras.connectorsGroup.children) child.visible = true;
      for (const st of objects.children) {
        st.visible = true;
        for (const mesh of st.children) mesh.visible = true;
      }
      m56Arch.slab.material = [base, base, solid(colors.floor), base, base, base];
      return;
    }
    zones.visible = false;
    const focused = view === 'detail' ? finalOptions.focusStation : null;
    extras.powerGroup.visible = finalOptions.electricity;
    extras.connectorsGroup.visible = finalOptions.connectors;
    extras.climateGroup.visible = finalOptions.climate && !focused;
    for (const child of extras.connectorsGroup.children) {
      child.visible = !focused || !child.userData.station || child.userData.station === focused;
    }
    for (const st of objects.children) {
      st.visible = !focused || st.name === focused;
      for (const mesh of st.children) {
        mesh.visible = !(focused && st.name === focused && mesh.userData.materialKind === 'chair');
      }
    }
    m56Arch.slab.material = finalOptions.transparentFloor
      ? transparentFloorMat
      : [base, base, solid(colors.floor), base, base, base];
    if (!isTour) {
      const showLbl = finalOptions.labels && !focused;
      labelLayer.hidden = !showLbl;
      (labelLayer as HTMLElement).style.display = showLbl ? '' : 'none';
      annotations.visible = showLbl;
    }
  }

  const cableHighlightGroup = new T.Group();
  scene.add(cableHighlightGroup);
  let selectedCableInfo: CableInfo | null = null;
  let currentLookCable: CableInfo | null = null;
  const dimmedCableMats = new Map<T.Mesh, T.Material | T.Material[]>();
  const dimCableMat = new T.MeshStandardMaterial({ color: 0x9aa8b8, transparent: true, opacity: 0.28, depthWrite: false, roughness: 0.9 });

  function restoreDimmedCables() {
    for (const [mesh, mat] of dimmedCableMats) mesh.material = mat;
    dimmedCableMats.clear();
  }

  function clearCableHighlight() {
    restoreDimmedCables();
    for (const child of cableHighlightGroup.children) {
      if (child instanceof T.Mesh) {
        child.geometry.dispose();
        if (child.material instanceof T.Material) child.material.dispose();
      }
    }
    cableHighlightGroup.clear();
  }

  function addHighlightRun(points: NetworkPoint[], radius: number, color: number, curved: boolean) {
    if (points.length < 2) return;
    const mat = new T.MeshBasicMaterial({ color });
    if (curved && points.length >= 3) {
      const geom = createCurvedTube(points, radius, Math.max(20, points.length * 5), 8);
      const mesh = new T.Mesh(geom, mat);
      mesh.renderOrder = 5;
      cableHighlightGroup.add(mesh);
    } else {
      const up = new T.Vector3(0, 1, 0);
      for (let i = 1; i < points.length; i++) {
        const a = new T.Vector3(points[i - 1].x, points[i - 1].y, points[i - 1].z);
        const b = new T.Vector3(points[i].x, points[i].y, points[i].z);
        const delta = b.clone().sub(a);
        const len = delta.length();
        if (len < 1e-6) continue;
        const cyl = new T.Mesh(new T.CylinderGeometry(radius, radius, len, 8), mat);
        cyl.position.copy(a).lerp(b, 0.5);
        cyl.quaternion.setFromUnitVectors(up, delta.normalize());
        cyl.renderOrder = 5;
        cableHighlightGroup.add(cyl);
      }
    }
    // Puntos de inicio y fin resaltados para ubicar ambos extremos del recorrido
    for (const end of [points[0], points[points.length - 1]]) {
      const dot = new T.Mesh(new T.SphereGeometry(radius * 1.65, 10, 10), mat);
      dot.position.set(end.x, end.y, end.z);
      dot.renderOrder = 6;
      cableHighlightGroup.add(dot);
    }
  }

  function selectCable(info: CableInfo | null) {
    selectedCableInfo = info;
    clearCableHighlight();
    if (info) {
      // Atenuar ligeramente el resto de cables para que el recorrido completo destaque sin ruido
      for (const mesh of m56Arch?.extras?.clickableCables ?? []) {
        const meshInfo = mesh.userData.cableInfo as CableInfo | undefined;
        if (meshInfo?.id === info.id) continue;
        if (!dimmedCableMats.has(mesh)) dimmedCableMats.set(mesh, mesh.material);
        mesh.material = dimCableMat;
      }
      addHighlightRun(info.fullPath, 0.019, info.highlightColor, Boolean(info.curved));
      for (const extra of info.extraPaths ?? []) {
        addHighlightRun(extra, 0.016, info.highlightColor, extra.length >= 4);
      }
    }
    onCableSelect?.(info);
    renderer.shadowMap.needsUpdate = true;
  }

  function setFinalOptions(options: FinalOptions | null) {
    finalOptions = options;
    if (!options) selectCable(null);
    if (!options && view === 'detail') setView('iso');
    else {
      applyFinalMode();
      renderer.shadowMap.needsUpdate = true;
    }
  }

  function focusFinalStation(stationId: string) {
    const extras = m56Arch?.extras;
    if (!extras) return;
    const conn = extras.connections.find(c => c.id === stationId);
    if (!conn) return;
    detail = {
      point: new T.Vector3(conn.boxCenter.x - 0.14, 0.42, conn.boxCenter.z + conn.side * 0.08),
      offset: new T.Vector3(0.95, 0.65, conn.side * 3.4),
      station: stationId,
    };
    setView('detail');
  }

  function setMaquette(enabled: boolean, select?: (kind: ComponentKind, id: string) => void) {
    infrastructureInspector.restore();
    restoreGuideVisibility();
    isMaquette = enabled;
    if (!enabled) {
      infrastructureRoot.visible = false;
      floorView = 'closed';
      if (view === 'bottom' || view === 'detail') setView('iso');
    }
    onMaterial = select;
    maquetteExtras.visible = enabled;
    if (enabled) scene.traverse(object => { if (object instanceof T.Mesh) applyPaper(object); });
    else restoreMaterials();
    const floorEdge = enabled ? solid(0xb69067) : base;
    slab.material = [floorEdge, floorEdge, solid(enabled ? 0xf0e2c9 : colors.floor), floorEdge, floorEdge, floorEdge];
    grid.position.y = -room.slab - (enabled ? floorLayers.gap + displayBase.thickness * scale : 0) - 0.005;
    fit();
    renderer.shadowMap.needsUpdate = true;
  }

  const fwd = new T.Vector3();
  const rightVec = new T.Vector3();

  function updateFirstPerson(dt: number) {
    if (!isTour) return;

    fpCamera.getWorldDirection(fwd);
    fwd.y = 0;
    fwd.normalize();
    rightVec.crossVectors(fwd, fpCamera.up);

    let dirX = 0;
    let dirZ = 0;
    if (moveKeys.forward) { dirX += fwd.x; dirZ += fwd.z; }
    if (moveKeys.backward) { dirX -= fwd.x; dirZ -= fwd.z; }
    if (moveKeys.right) { dirX += rightVec.x; dirZ += rightVec.z; }
    if (moveKeys.left) { dirX -= rightVec.x; dirZ -= rightVec.z; }

    const len = Math.hypot(dirX, dirZ);
    if (len > 0) {
      const speed = moveKeys.shift ? 3.8 : 2.0;
      const stepDist = speed * dt;
      const deltaX = (dirX / len) * stepDist;
      const deltaZ = (dirZ / len) * stepDist;

      const currentPos = { x: fpCamera.position.x, z: fpCamera.position.z };
      const newPos = stepMovement(currentPos, { x: deltaX, z: deltaZ }, 0.22, activeObstacles, activeSpec);
      fpCamera.position.x = newPos.x;
      fpCamera.position.z = newPos.z;
    }
    fpCamera.position.y = eyeHeight;
  }

  function resetTourPosition() {
    fpCamera.position.copy(startPosition);
    fpCamera.lookAt(startLookTarget);
  }

  function startTour() {
    isTour = true;
    currentLookTarget = null;
    controls.enabled = false;
    resetTourPosition();
    for (const mesh of activeArch.upperWalls) mesh.visible = true;
    for (const mesh of activeArch.ghostWalls) mesh.material = solids.get(colors.wall)!;
    for (const mesh of activeArch.rackForeground) mesh.visible = true;

    // Strict separation: completely hide all floating labels, 3D dimension geometry, and circulation overlays
    labelLayer.hidden = true;
    (labelLayer as HTMLElement).style.display = 'none';
    (networkLayer as HTMLElement).style.display = 'none';
    annotations.visible = false;
    zones.visible = false;

    fit();
    onTourState?.(true, false);
    onZoneState?.(getZoneName(fpCamera.position.x, fpCamera.position.z, activeSpec));
    if (!window.matchMedia('(pointer: coarse)').matches) {
      fpControls.lock();
    }
  }

  function teleportToServiceRoom() {
    if (!isTour) {
      startTour();
    }
    setTechDoor(true);
    if (activeSpec.layoutGroup === 'maquette56x71') {
      fpCamera.position.set(9.05, eyeHeight, 2.86);
      fpCamera.lookAt(9.18, 0.88, 0.80);
    } else {
      fpCamera.position.set(8.62, eyeHeight, 2.58);
      fpCamera.lookAt(9.35, 0.82, 1.55);
    }
    onZoneState?.(getZoneName(fpCamera.position.x, fpCamera.position.z, activeSpec));
  }

  function exitTour() {
    if (!isTour) return;
    isTour = false;
    currentLookTarget = null;
    moveKeys.forward = false;
    moveKeys.backward = false;
    moveKeys.left = false;
    moveKeys.right = false;
    moveKeys.shift = false;
    if (fpControls.isLocked) {
      fpControls.unlock();
    }
    controls.enabled = true;

    // Restore label, dimension and circulation visibility according to user preferences
    labelLayer.hidden = !userDimensions;
    (labelLayer as HTMLElement).style.display = userDimensions ? '' : 'none';
    (networkLayer as HTMLElement).style.display = '';
    annotations.visible = userDimensions;
    zones.visible = userCirculation;

    onTourState?.(false, false);
    onInspectTarget?.(null);
    setView('iso');
  }

  new ResizeObserver(fit).observe(container);
  setView('iso');
  const raycaster = new T.Raycaster();
  let start: Point | undefined;
  let lookPointerId: number | null = null;
  let prevPointer = { x: 0, y: 0 };
  const lookEuler = new T.Euler(0, 0, 0, 'YXZ');

  renderer.domElement.addEventListener('pointerdown', e => {
    start = { x: e.clientX, z: e.clientY };
    if (isTour && !fpControls.isLocked && lookPointerId === null) {
      lookPointerId = e.pointerId;
      prevPointer = { x: e.clientX, y: e.clientY };
    }
  });

  window.addEventListener('pointermove', e => {
    if (isTour && !fpControls.isLocked && lookPointerId === e.pointerId) {
      const dx = e.clientX - prevPointer.x;
      const dy = e.clientY - prevPointer.y;
      prevPointer = { x: e.clientX, y: e.clientY };
      const sensitivity = e.pointerType === 'touch' ? 0.0042 : 0.003;
      lookEuler.setFromQuaternion(fpCamera.quaternion);
      lookEuler.y -= dx * sensitivity;
      lookEuler.x -= dy * sensitivity;
      lookEuler.x = Math.max(-Math.PI / 2 + 0.05, Math.min(Math.PI / 2 - 0.05, lookEuler.x));
      fpCamera.quaternion.setFromEuler(lookEuler);
    }
  });

  const endLook = (e: PointerEvent) => {
    if (lookPointerId === e.pointerId) lookPointerId = null;
  };
  window.addEventListener('pointerup', endLook);
  window.addEventListener('pointercancel', endLook);
  function visibleCableHit(maxDist = Infinity): { info: CableInfo; distance: number } | null {
    const candidates: T.Object3D[] = [];
    const extras = activeArch.extras;
    if (extras) {
      for (const mesh of extras.clickableCables) {
        let visible = true;
        for (let p: T.Object3D | null = mesh; p; p = p.parent) {
          if (!p.visible) { visible = false; break; }
        }
        if (visible) candidates.push(mesh);
      }
    }
    if (networkGroup.visible) {
      for (const child of networkGroup.children) {
        if (child.visible && child.userData.cableInfo) candidates.push(child);
      }
    }
    if (!candidates.length) return null;
    const hit = raycaster.intersectObjects(candidates, false)[0];
    if (!hit || hit.distance > maxDist) return null;
    const info = hit.object.userData.cableInfo as CableInfo | undefined;
    return info ? { info, distance: hit.distance } : null;
  }

  renderer.domElement.addEventListener('pointerup', e => {
    const tapTolerance = e.pointerType === 'touch' ? 12 : 5;
    if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.z) > tapTolerance) return;
    const r = renderer.domElement.getBoundingClientRect();
    const activeCamera = isTour ? fpCamera : camera;
    raycaster.setFromCamera(new T.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), activeCamera);

    if (isTour) {
      const doorHit = raycaster.intersectObjects(activeArch.techDoorMeshes)[0];
      if (doorHit && doorHit.distance < 3.0) {
        toggleTechDoor();
        return;
      }
      const cableHit = visibleCableHit(4.0);
      if (cableHit) {
        selectCable(selectedCableInfo?.id === cableHit.info.id ? null : cableHit.info);
        return;
      }
      if (currentLookCable) {
        selectCable(selectedCableInfo?.id === currentLookCable.id ? null : currentLookCable);
        return;
      }
      if (currentLookTarget) {
        onOpenFicha?.(currentLookTarget);
        return;
      }
      const fpEquipTargets: T.Object3D[] = [...activeArch.rackMeshes, ...objects.children];
      if (activeArch.extras) fpEquipTargets.push(activeArch.extras.baseAndRoom, activeArch.extras.climateGroup);
      const equipHit = raycaster.intersectObjects(fpEquipTargets, true)
        .find(h => h.distance < 4.5 && resolveEquipmentId(h.object) !== null);
      const clickedId = equipHit ? resolveEquipmentId(equipHit.object) : null;
      if (clickedId) {
        onOpenFicha?.(clickedId);
        return;
      }
      if (!fpControls.isLocked && e.pointerType !== 'touch' && !window.matchMedia('(pointer: coarse)').matches) {
        fpControls.lock();
      }
      return;
    }

    if (isMaquette) {
      const hits = raycaster.intersectObjects([architecture, objects, networkGroup, maquetteExtras, infrastructureRoot], true)
        .filter(({ object }) => {
          for (let parent: T.Object3D | null = object; parent; parent = parent.parent) {
            if (!parent.visible) return false;
          }
          return object.userData.materialKind;
        });
      const hit = hits.find(({ object }) => !(object instanceof T.Mesh) || object.material !== paperCutaway) ?? hits[0];
      if (infrastructureOptions) {
        const station = hits.find(hit => {
          const data = hit.object.userData;
          return data.station || /^(PC-\d{2}|ADM-01)$/.test(data.materialId);
        });
        if (station) onInfrastructureStation?.(station.object.userData.station ?? station.object.userData.materialId);
      } else if (hit) onMaterial?.(hit.object.userData.materialKind, hit.object.userData.materialId);
      return;
    }

    const first = zones.visible ? raycaster.intersectObjects(picks)[0] : undefined;
    const cableHit = visibleCableHit();
    const rackHit = raycaster.intersectObjects(activeArch.rackMeshes)[0];
    const equipHit = (networkGroup.children.length || finalOptions)
      ? raycaster.intersectObjects(objects.children, true)[0]
      : undefined;

    if (cableHit && (!rackHit || cableHit.distance <= rackHit.distance + 0.08) &&
      (!equipHit || cableHit.distance <= equipHit.distance + 0.08)) {
      selectCable(selectedCableInfo?.id === cableHit.info.id ? null : cableHit.info);
      return;
    }
    if (rackHit && (!first || rackHit.distance < first.distance)) {
      selectCable(null);
      onEquipment(rackHit.object.name, rackHit.object.userData.port);
      return;
    }
    if (equipHit && (!first || equipHit.distance < first.distance)) {
      selectCable(null);
      onEquipment(equipHit.object.parent!.name);
      return;
    }
    if (first) {
      selectCable(null);
      onPassage(first.object.userData.id);
    } else if (selectedCableInfo) {
      selectCable(null);
    }
  });
  const projected = new T.Vector3();
  const centerReticle = new T.Vector2(0, 0);
  let lastTime = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min((now - lastTime) / 1000, 0.1);
    lastTime = now;

    const activeCamera = isTour ? fpCamera : camera;

    if (isTour) {
      updateFirstPerson(dt);
      const currentZone = getZoneName(fpCamera.position.x, fpCamera.position.z, activeSpec);
      onZoneState?.(currentZone);

      raycaster.setFromCamera(centerReticle, fpCamera);
      const cableHit = visibleCableHit(3.0);
      const fpEquipTargets: T.Object3D[] = [...activeArch.rackMeshes, ...objects.children];
      if (activeArch.extras) fpEquipTargets.push(activeArch.extras.baseAndRoom, activeArch.extras.climateGroup);
      const equipHit = raycaster.intersectObjects(fpEquipTargets, true)
        .find(h => h.distance < 4.0 && resolveEquipmentId(h.object) !== null);
      if (cableHit && (!equipHit || cableHit.distance <= equipHit.distance + 0.08)) {
        currentLookCable = cableHit.info;
        const labelText = cableHit.info.title;
        if (labelText !== currentLookTarget) {
          currentLookTarget = labelText;
          onInspectTarget?.(labelText);
        }
      } else {
        currentLookCable = null;
        const targetId = equipHit ? resolveEquipmentId(equipHit.object) : null;
        if (targetId !== currentLookTarget) {
          currentLookTarget = targetId;
          onInspectTarget?.(targetId);
        }
      }
    } else {
      controls.update();

      // Only project labels in isometric/top/rack views
      const showDimLabels = !labelLayer.hidden && view !== 'rack';
      for (const set of [showDimLabels ? labels : [], networkLabels]) {
        for (const { element, point } of set) {
          projected.copy(point).project(camera);
          element.style.display = '';
          element.style.left = `${(projected.x + 1) * 50}%`;
          element.style.top = `${(1 - projected.y) * 50}%`;
        }
      }
    }

    renderer.render(scene, activeCamera);
  });
  return {
    showZones, showNetwork, setView, setMaquette, setConstructionPhase, showFloor, setInfrastructure, setFinalOptions, focusFinalStation, selectCable, focusMaquette, focusClimate, center: () => setView(view),
    zoom(factor: number) { camera.zoom = T.MathUtils.clamp(camera.zoom * factor, controls.minZoom, controls.maxZoom); camera.updateProjectionMatrix(); },
    layers(dimensions: boolean, circulation: boolean) {
      userDimensions = dimensions;
      userCirculation = circulation;
      if (!isTour) {
        labelLayer.hidden = !dimensions;
        (labelLayer as HTMLElement).style.display = dimensions ? '' : 'none';
        annotations.visible = dimensions;
        zones.visible = circulation;
      }
    },
    startTour,
    teleportToServiceRoom,
    exitTour,
    resetTourPosition,
    toggleTechDoor,
    setTouchMove(dir: 'forward' | 'backward' | 'left' | 'right', active: boolean) {
      moveKeys[dir] = active;
    },
    isTourActive: () => isTour,
    requestPointerLock: () => { if (isTour && !window.matchMedia('(pointer: coarse)').matches) fpControls.lock(); },
    unlockPointer: () => { if (fpControls.isLocked) fpControls.unlock(); },
    getCurrentLookTarget: () => currentLookTarget,
  };
}
