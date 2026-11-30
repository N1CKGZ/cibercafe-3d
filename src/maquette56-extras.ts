import * as T from 'three';
import { maquette56SceneSpec } from './model.ts';
import type { Model, Rect } from './model.ts';
import { devicePorts } from './network.ts';
import type { Network, NetworkPoint } from './network.ts';

export const m56PowerSpineX = 7.98;
export const m56Panel = { id: 'TE-01', x: 8.70, z: 0.26, y: 1.15, w: 0.60, d: 0.20, h: 0.85 };
export const m56Ups = { id: 'UPS-01', x: 8.68, z: 1.05, y: 0, w: 0.44, d: 0.50, h: 0.46 };
export const m56UpsOutlet = { id: 'PE-UPS', x: 8.68, y: 0.34, z: 0.20 };

export const m56ClimatePairs = [
  { key: '01', wall: 'Izquierdo' as const, side: -1 as const, z: 3.85, btu: 24000,
    zone: 'Filas 1 a 3', circuit: 'CE-09 (220V dedicado)',
    indoor: { w: 1.30, h: 0.34, d: 0.24 }, outdoor: { w: 1.16, h: 0.68, d: 0.38 } },
  { key: '02', wall: 'Izquierdo' as const, side: -1 as const, z: 8.10, btu: 24000,
    zone: 'Filas 4, 5 y Recepción', circuit: 'CE-10 (220V dedicado)',
    indoor: { w: 1.30, h: 0.34, d: 0.24 }, outdoor: { w: 1.16, h: 0.68, d: 0.38 } },
  { key: '03', wall: 'Derecho' as const, side: 1 as const, z: 2.00, btu: 12000,
    zone: 'Cuarto de servicio (Rack y Servidor)', circuit: 'CE-11 (220V dedicado)',
    indoor: { w: 1.00, h: 0.30, d: 0.22 }, outdoor: { w: 0.92, h: 0.58, d: 0.34 } },
] as const;

export type CableKind =
  | 'ethernet'
  | 'power-tower'
  | 'power-monitor'
  | 'power-circuit'
  | 'power-ups'
  | 'video'
  | 'keyboard'
  | 'mouse'
  | 'hvac-pipe';

export type CableInfo = {
  id: string;
  kind: CableKind;
  title: string;
  category: string;
  stationId?: string;
  circuitId?: string;
  linkId?: string;
  route: string;
  detail: string;
  fullPath: NetworkPoint[];
  extraPaths?: NetworkPoint[][];
  curved?: boolean;
  highlightColor: number;
};

export type StationConnection = {
  id: string;
  row: number;
  circuit: string;
  boxId: string;
  jackId: string;
  powerId: string;
  panelPort: string;
  switchPort: string;
  side: 1 | -1;
  boxCenter: NetworkPoint;
  jackPoint: NetworkPoint;
  powerUpper: NetworkPoint;
  powerLower: NetworkPoint;
  towerBack: NetworkPoint;
  ethernetCord: NetworkPoint[];
  towerPowerCord: NetworkPoint[];
  monitorPowerCord: NetworkPoint[];
  videoCord: NetworkPoint[];
  keyboardCord: NetworkPoint[];
  mouseCord: NetworkPoint[];
  cat6Tail: NetworkPoint[];
};

export function m56StationConnections(model: Model, network: Network): StationConnection[] {
  const deskTop = model.spec.furniture.deskHeight;
  const all = [
    ...model.stations.map(s => ({ station: s, row: s.row })),
    { station: model.admin, row: 5 },
  ];
  return all.map(({ station, row }) => {
    const link = network.links.find(l => l.equipment === station.id)!;
    const admin = station.id === 'ADM-01';
    const side = (Math.cos(station.orientation) >= 0 ? 1 : -1) as 1 | -1;
    const x = admin ? station.chair.x : station.desk.x;
    const tx = x + (admin ? 0.56 : -0.44);
    const towerDepth = Math.min(station.desk.d - 0.14, 0.56);
    const towerRearZ = station.desk.z - side * (towerDepth / 2);
    const towerBack: NetworkPoint = { x: tx, y: 0.30, z: towerRearZ };

    // Caja de servicio montada bajo el borde posterior del escritorio
    const boxCenter: NetworkPoint = {
      x: x + (admin ? -0.10 : 0.14),
      y: 0.36,
      z: station.desk.z - side * 0.36,
    };
    const faceZ = boxCenter.z + side * 0.048;
    const jackPoint: NetworkPoint = { x: boxCenter.x - 0.09, y: boxCenter.y, z: faceZ };
    const powerUpper: NetworkPoint = { x: boxCenter.x + 0.09, y: boxCenter.y + 0.028, z: faceZ };
    const powerLower: NetworkPoint = { x: boxCenter.x + 0.09, y: boxCenter.y - 0.028, z: faceZ };

    // Plano detrás del borde posterior del tablero para que ningún cable atraviese la madera
    const rearEdgeZ = station.desk.z - side * (station.desk.d / 2);
    const behindDeskZ = rearEdgeZ - side * 0.036;
    const monitorZ = station.desk.z - side * station.desk.d * 0.23;
    const inputZ = station.desk.z + side * station.desk.d * 0.20;
    const monitorBackZ = monitorZ - side * 0.025;
    const monitorBackY = deskTop + 0.28;
    const midX = (jackPoint.x + tx) / 2;

    return {
      id: station.id,
      row,
      circuit: `CE-0${row + 1}`,
      boxId: `CS-${station.id}`,
      jackId: link.outlet,
      powerId: `PE-${station.id}`,
      panelPort: link.panelPort,
      switchPort: link.switchPort,
      side,
      boxCenter,
      jackPoint,
      powerUpper,
      powerLower,
      towerBack,
      // 1) Latiguillo azul con caída orgánica por gravedad: Jack RJ45 (TR-XX) -> Gabinete
      ethernetCord: [
        jackPoint,
        { x: jackPoint.x, y: 0.345, z: faceZ + side * 0.045 },
        { x: midX, y: 0.22, z: faceZ + side * 0.06 },
        { x: tx + 0.05, y: 0.26, z: towerRearZ - side * 0.045 },
        { x: tx + 0.05, y: 0.32, z: towerRearZ },
      ],
      // 2) Cable eléctrico #1 (negro) con holgura natural: Enchufe superior -> Fuente del Gabinete
      towerPowerCord: [
        powerUpper,
        { x: powerUpper.x, y: 0.365, z: faceZ + side * 0.055 },
        { x: (powerUpper.x + tx) / 2 + 0.05, y: 0.155, z: faceZ + side * 0.072 },
        { x: tx - 0.06, y: 0.145, z: towerRearZ - side * 0.05 },
        { x: tx - 0.06, y: 0.14, z: towerRearZ },
      ],
      // 3) Cable eléctrico #2 (negro) rodeando la caja y subiendo POR DETRÁS del borde de la mesa al Monitor
      monitorPowerCord: [
        powerLower,
        { x: powerLower.x + 0.015, y: 0.305, z: faceZ + side * 0.045 },
        { x: powerLower.x + 0.095, y: 0.225, z: boxCenter.z },
        { x: powerLower.x + 0.06, y: 0.27, z: behindDeskZ },
        { x: x + 0.08, y: deskTop - 0.02, z: behindDeskZ },
        { x: x + 0.06, y: monitorBackY - 0.07, z: behindDeskZ + side * 0.055 },
        { x: x + 0.06, y: monitorBackY, z: monitorBackZ },
      ],
      // 4) Cable de video (HDMI / DisplayPort) bajando detrás del borde de la mesa al Gabinete
      videoCord: [
        { x: x - 0.06, y: monitorBackY, z: monitorBackZ },
        { x: x - 0.08, y: monitorBackY - 0.09, z: behindDeskZ + side * 0.05 },
        { x: x - 0.14, y: deskTop - 0.02, z: behindDeskZ },
        { x: tx - 0.02, y: 0.33, z: behindDeskZ + side * 0.05 },
        { x: tx - 0.01, y: 0.38, z: towerRearZ },
      ],
      // 5) Cable USB de teclado: se desliza suave sobre la mesa, rodea el borde trasero y baja al Gabinete
      keyboardCord: [
        { x, y: deskTop + 0.012, z: inputZ - side * 0.08 },
        { x: x - 0.06, y: deskTop + 0.011, z: monitorZ + side * 0.07 },
        { x: x - 0.18, y: deskTop + 0.011, z: rearEdgeZ + side * 0.03 },
        { x: x - 0.24, y: deskTop - 0.025, z: behindDeskZ },
        { x: tx + 0.02, y: 0.43, z: behindDeskZ + side * 0.06 },
        { x: tx + 0.02, y: 0.43, z: towerRearZ },
      ],
      // 6) Cable USB de mouse: curva orgánica sobre el escritorio hacia el borde trasero y al Gabinete
      mouseCord: [
        { x: x + 0.34, y: deskTop + 0.012, z: inputZ - side * 0.07 },
        { x: x + 0.27, y: deskTop + 0.011, z: monitorZ + side * 0.09 },
        { x: x + 0.14, y: deskTop + 0.011, z: rearEdgeZ + side * 0.03 },
        { x: x + 0.01, y: deskTop - 0.025, z: behindDeskZ },
        { x: tx + 0.08, y: 0.45, z: behindDeskZ + side * 0.055 },
        { x: tx + 0.07, y: 0.46, z: towerRearZ },
      ],
      // Remate de subida fija Cat6 desde ducto del piso hacia la parte trasera del Jack RJ45
      cat6Tail: [
        link.outletPoint,
        { x: jackPoint.x, y: 0.36, z: link.outletPoint.z },
        { x: jackPoint.x, y: 0.36, z: boxCenter.z - side * 0.045 },
      ],
    };
  });
}

export type M56Circuit = {
  id: string;
  label: string;
  trunk: NetworkPoint[];
  drops: NetworkPoint[][];
  upsTargets?: { name: string; y: number }[];
};

export function m56Circuits(model: Model): M56Circuit[] {
  const yFloor = 0.04;
  const teFoot: NetworkPoint = { x: m56Panel.x, y: yFloor, z: m56Panel.z + 0.14 };
  const spineStart: NetworkPoint = { x: m56PowerSpineX, y: yFloor, z: teFoot.z };
  const rowCircuits = model.layout.rows.map((z, i) => {
    const stations = model.stations.filter(s => s.row === i);
    const branchZ = z - 0.36;
    const leftmost = Math.min(...stations.map(s => s.desk.x + 0.23));
    const trunk: NetworkPoint[] = [
      { x: m56Panel.x, y: m56Panel.y, z: teFoot.z },
      teFoot,
      spineStart,
      { x: m56PowerSpineX, y: yFloor, z: branchZ },
      { x: leftmost, y: yFloor, z: branchZ },
    ];
    const drops = stations.map(s => ([
      { x: s.desk.x + 0.23, y: yFloor, z: branchZ },
      { x: s.desk.x + 0.23, y: 0.30, z: branchZ },
    ]));
    return { id: `CE-0${i + 1}`, label: `Fila ${i + 1} (5 PCs)`, trunk, drops };
  });

  const admZ = model.admin.desk.z + 0.36;
  const adminCircuit = {
    id: 'CE-06',
    label: 'Recepción (ADM-01)',
    trunk: [
      { x: m56Panel.x, y: m56Panel.y, z: teFoot.z },
      teFoot,
      spineStart,
      { x: m56PowerSpineX, y: yFloor, z: admZ },
      { x: model.admin.chair.x - 0.01, y: yFloor, z: admZ },
    ],
    drops: [[
      { x: model.admin.chair.x - 0.01, y: yFloor, z: admZ },
      { x: model.admin.chair.x - 0.01, y: 0.30, z: admZ },
    ]],
  };

  const rack = model.spec.technical.rack;
  const upsTargets = [
    { name: 'SW-01 (Switch 48p)', y: 0.51 },
    { name: 'RTR-01 (Router)', y: 0.36 },
    { name: 'ONT-01 (Módem ISP)', y: 0.22 },
    { name: 'SRV-01 (Servidor)', y: 0.87 },
  ];
  const upsCircuit = {
    id: 'CE-07',
    label: 'Toma dedicada PE-UPS → UPS-01 → Rack y Servidor',
    trunk: [
      { x: m56Panel.x, y: m56Panel.y, z: teFoot.z },
      teFoot,
      { x: m56UpsOutlet.x, y: yFloor, z: m56UpsOutlet.z + 0.08 },
      { x: m56UpsOutlet.x, y: m56UpsOutlet.y, z: m56UpsOutlet.z + 0.08 },
    ],
    drops: [
      [
        { x: m56UpsOutlet.x, y: m56UpsOutlet.y, z: m56UpsOutlet.z + 0.08 },
        { x: m56Ups.x, y: 0.26, z: (m56UpsOutlet.z + m56Ups.z - m56Ups.d / 2) / 2 },
        { x: m56Ups.x, y: 0.20, z: m56Ups.z - m56Ups.d / 2 },
      ],
      ...upsTargets.map((target, idx) => ([
        { x: m56Ups.x + m56Ups.w / 2, y: 0.24 + idx * 0.02, z: m56Ups.z - 0.06 + idx * 0.04 },
        { x: (m56Ups.x + m56Ups.w / 2 + rack.x - rack.w / 2) / 2, y: 0.16 + idx * 0.02, z: rack.z - rack.d / 2 + 0.06 },
        { x: rack.x - rack.w / 2 - 0.06, y: target.y - 0.04, z: rack.z - rack.d / 2 + 0.06 },
        { x: rack.x - rack.w / 2, y: target.y, z: rack.z - rack.d / 2 + 0.06 },
      ])),
    ],
    upsTargets,
  };

  return [...rowCircuits, adminCircuit, upsCircuit];
}

// Construye la ficha completa y el recorrido de extremo a extremo de cualquier cable Ethernet Cat6 (Estrella)
export function m56EthernetCableInfo(model: Model, network: Network, stationId: string): CableInfo | undefined {
  const conn = m56StationConnections(model, network).find(c => c.id === stationId);
  const link = network.links.find(l => l.equipment === stationId);
  if (!conn || !link) return undefined;
  const portIndex = Number(link.panelPort.split('/')[1]) - 1;
  const ppPort = devicePorts(network.rackDevices.panel)[portIndex];
  const swPort = devicePorts(network.rackDevices.switch)[portIndex];
  const projectedLinkPoints = link.points.map(p => ({ x: p.x, y: Math.max(p.y, 0.13), z: p.z }));
  const fullPath: NetworkPoint[] = [
    ...conn.ethernetCord.slice().reverse(),
    ...conn.cat6Tail.slice().reverse(),
    ...projectedLinkPoints.slice().reverse(),
  ];
  const patchPath: NetworkPoint[] = [
    ppPort,
    { x: ppPort.x, y: ppPort.y, z: ppPort.z + 0.035 },
    { x: swPort.x, y: swPort.y, z: swPort.z + 0.035 },
    swPort,
  ];
  const vlan = stationId === 'ADM-01' ? 'VLAN 20 (Administración)' : 'VLAN 10 (Clientes)';
  return {
    id: `eth:${stationId}`,
    kind: 'ethernet',
    title: `Cable Ethernet Cat6 · ${stationId} (${link.id})`,
    category: `Red en Estrella · ${vlan}`,
    stationId,
    linkId: link.id,
    route: `Gabinete ${stationId} → Latiguillo azul → Jack RJ45 ${conn.jackId} (${conn.boxId}) → Ducto azul → ${conn.panelPort} → Puente frontal → ${conn.switchPort}`,
    detail: `Enlace dedicado punto a punto (${link.total.toFixed(2)} m con reserva). Puerto ${String(portIndex + 1).padStart(2, '0')} de 48 en Patch Panel y Switch.`,
    fullPath,
    extraPaths: [patchPath],
    curved: false,
    highlightColor: 0x00d4ff,
  };
}

// Construye la ruta eléctrica completa desde TE-01 hasta un puesto específico (gabinete o monitor)
export function m56PowerCableInfo(
  model: Model,
  conn: StationConnection,
  target: 'tower' | 'monitor',
): CableInfo {
  const yFloor = 0.06;
  const branchZ = conn.boxCenter.z;
  const dropX = conn.powerUpper.x;
  const teFoot: NetworkPoint = { x: m56Panel.x, y: yFloor, z: m56Panel.z + 0.14 };
  const feedFromPanel: NetworkPoint[] = [
    { x: m56Panel.x, y: m56Panel.y, z: teFoot.z },
    teFoot,
    { x: m56PowerSpineX, y: yFloor, z: teFoot.z },
    { x: m56PowerSpineX, y: yFloor, z: branchZ },
    { x: dropX, y: yFloor, z: branchZ },
    { x: dropX, y: 0.32, z: branchZ },
  ];
  const isTower = target === 'tower';
  return {
    id: `pwr-${target}:${conn.id}`,
    kind: isTower ? 'power-tower' : 'power-monitor',
    title: isTower
      ? `Cable de luz del Gabinete · ${conn.id}`
      : `Cable de luz del Monitor · ${conn.id}`,
    category: `Electricidad · Circuito ${conn.circuit}`,
    stationId: conn.id,
    circuitId: conn.circuit,
    route: isTower
      ? `Tablero TE-01 → Circuito ${conn.circuit} (canaleta naranja) → Enchufe dúplex ${conn.powerId} (toma superior) → Fuente del Gabinete ${conn.id}`
      : `Tablero TE-01 → Circuito ${conn.circuit} (canaleta naranja) → Enchufe dúplex ${conn.powerId} (toma inferior) → Detrás de la mesa → Monitor ${conn.id}`,
    detail: 'Viaja por canaleta naranja separada físicamente del Ethernet para evitar interferencia electromagnética.',
    fullPath: feedFromPanel,
    extraPaths: [isTower ? conn.towerPowerCord : conn.monitorPowerCord],
    curved: false,
    highlightColor: 0xffb703,
  };
}

type BoxFn = (group: T.Group, r: Rect, bottom: number, h: number, color: number, material?: T.Material) => T.Mesh;
type SolidFn = (color: number) => T.MeshStandardMaterial;

export type Maquette56Groups = {
  root: T.Group;
  baseAndRoom: T.Group;
  powerGroup: T.Group;
  connectorsGroup: T.Group;
  climateGroup: T.Group;
  connections: StationConnection[];
  clickableCables: T.Mesh[];
};

export function createCurvedTube(points: NetworkPoint[], radius: number, segments = 18, radial = 7): T.BufferGeometry {
  const vectors = points.map(p => new T.Vector3(p.x, p.y, p.z));
  const curve = new T.CatmullRomCurve3(vectors, false, 'centripetal', 0.45);
  return new T.TubeGeometry(curve, segments, radius, radial, false);
}

export function buildMaquette56Extras(model: Model, network: Network, box: BoxFn, solid: SolidFn): Maquette56Groups {
  const root = new T.Group();
  const baseAndRoom = new T.Group();
  const powerGroup = new T.Group();
  const connectorsGroup = new T.Group();
  const climateGroup = new T.Group();
  const clickableCables: T.Mesh[] = [];
  root.add(baseAndRoom, powerGroup, connectorsGroup, climateGroup);

  const { room: r, base } = maquette56SceneSpec;
  const unitBox = new T.BoxGeometry();
  const deskTop = model.spec.furniture.deskHeight;
  const deskBottom = deskTop - 0.055;

  const bar = (group: T.Group, a: NetworkPoint, b: NetworkPoint, w: number, h: number, mat: T.Material, info?: CableInfo, stationId?: string) => {
    const va = new T.Vector3(a.x, a.y, a.z);
    const vb = new T.Vector3(b.x, b.y, b.z);
    const delta = vb.clone().sub(va);
    const len = delta.length();
    if (len < 1e-6) return;
    const mesh = new T.Mesh(unitBox, mat);
    mesh.position.copy(va).lerp(vb, 0.5);
    mesh.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), delta.normalize());
    mesh.scale.set(w, len, h);
    if (stationId) mesh.userData.station = stationId;
    if (info) {
      mesh.userData.cableInfo = info;
      clickableCables.push(mesh);
    }
    group.add(mesh);
    return mesh;
  };

  const smoothCable = (group: T.Group, pts: NetworkPoint[], radius: number, color: number, info: CableInfo, stationId?: string) => {
    const geom = createCurvedTube(pts, radius, Math.max(14, pts.length * 4), 7);
    const mesh = new T.Mesh(geom, solid(color));
    mesh.castShadow = true;
    if (stationId) mesh.userData.station = stationId;
    mesh.userData.cableInfo = info;
    clickableCables.push(mesh);
    group.add(mesh);
    return mesh;
  };

  // Base física de 56.0 × 71.3 cm con margen perimetral de 3.0 cm
  box(baseAndRoom, { x: r.w / 2, z: r.d / 2, w: base.w, d: base.d }, -r.slab - base.thickness, base.thickness, 0xb58d5e);

  // Tablero eléctrico principal TE-01 en pared posterior del cuarto de servicio (con 11 pastillas visibles)
  const panelMesh = box(baseAndRoom, { x: m56Panel.x, z: m56Panel.z, w: m56Panel.w, d: m56Panel.d },
    m56Panel.y, m56Panel.h, 0x8e99a4);
  panelMesh.name = 'TE-01';
  const teFrontZ = m56Panel.z + m56Panel.d / 2;
  const panelInner = box(baseAndRoom, { x: m56Panel.x, z: teFrontZ + 0.008, w: m56Panel.w * 0.82, d: 0.015 },
    m56Panel.y + 0.10, m56Panel.h * 0.62, 0x262f3b);
  panelInner.name = 'TE-01';
  const panelHeader = box(baseAndRoom, { x: m56Panel.x, z: teFrontZ + 0.014, w: m56Panel.w * 0.72, d: 0.01 },
    m56Panel.y + 0.75, 0.075, 0xea580c);
  panelHeader.name = 'TE-01';
  // 8 pastillas 1P (CE-01..CE-08) en columna izquierda + 3 pastillas 2P 220V HVAC (CE-09..11) en columna derecha
  for (let i = 0; i < 8; i++) {
    const col = i < 4 ? -0.10 : 0.02;
    const row = i % 4;
    const br = box(baseAndRoom, { x: m56Panel.x + col, z: teFrontZ + 0.022, w: 0.075, d: 0.018 },
      m56Panel.y + 0.16 + row * 0.11, 0.075, i === 6 ? 0xf59e0b : 0x111827);
    br.name = 'TE-01';
  }
  for (let i = 0; i < 3; i++) {
    const brHvac = box(baseAndRoom, { x: m56Panel.x + 0.13, z: teFrontZ + 0.022, w: 0.085, d: 0.020 },
      m56Panel.y + 0.18 + i * 0.14, 0.10, 0x0d9488);
    brHvac.name = 'TE-01';
  }
  // Conductor de tierra física verde bajando desde TE-01 al piso
  box(baseAndRoom, { x: m56Panel.x - 0.18, z: m56Panel.z + 0.02, w: 0.022, d: 0.022 }, 0.02, m56Panel.y - 0.02, 0x16a34a);

  // Toma eléctrica dedicada PE-UPS en muro del cuarto de servicio
  const peUps = box(baseAndRoom, { x: m56UpsOutlet.x, z: m56UpsOutlet.z, w: 0.18, d: 0.06 },
    m56UpsOutlet.y - 0.07, 0.14, 0xf2f5f8);
  peUps.name = 'TE-01';
  box(baseAndRoom, { x: m56UpsOutlet.x, z: m56UpsOutlet.z + 0.032, w: 0.09, d: 0.012 },
    m56UpsOutlet.y - 0.025, 0.05, 0xea580c);

  // UPS-01 en el cuarto de servicio (con pantalla LCD verde y 4 tomas de salida)
  const upsMesh = box(baseAndRoom, { x: m56Ups.x, z: m56Ups.z, w: m56Ups.w, d: m56Ups.d },
    m56Ups.y, m56Ups.h, 0x2c333d);
  upsMesh.name = 'UPS-01';
  const upsLcd = box(baseAndRoom, { x: m56Ups.x, z: m56Ups.z + m56Ups.d / 2 + 0.008, w: 0.18, d: 0.012 },
    0.34, 0.06, 0x22c55e);
  upsLcd.name = 'UPS-01';
  box(baseAndRoom, { x: m56Ups.x, z: m56Ups.z + m56Ups.d / 2 + 0.008, w: 0.24, d: 0.010 },
    0.16, 0.12, 0x1e252e);
  // 4 contactos traseros/laterales del UPS hacia SW-01, RTR-01, ONT-01 y SRV-01
  for (let i = 0; i < 4; i++) {
    box(baseAndRoom, { x: m56Ups.x + m56Ups.w / 2 + 0.006, z: m56Ups.z - 0.06 + i * 0.04, w: 0.012, d: 0.026 },
      0.22 + i * 0.02, 0.028, 0x94a3b8);
  }

  // Pasamuros separados en el muro lateral del cuarto de servicio (x = 8.22): azul para Cat6, naranja para electricidad
  const techWallX = maquette56SceneSpec.technical.x;
  box(baseAndRoom, { x: techWallX, z: 1.48, w: 0.19, d: 0.24 }, 0.02, 0.14, 0x1d4ed8);
  box(baseAndRoom, { x: techWallX, z: 0.45, w: 0.19, d: 0.22 }, 0.02, 0.14, 0xea580c);

  // Extintor de CO2 junto al acceso del cuarto de servicio
  const ext = new T.Mesh(new T.CylinderGeometry(0.09, 0.09, 0.56, 14), solid(0xc92a2a));
  ext.position.set(r.w - r.wall - 0.16, 0.28, maquette56SceneSpec.technical.z + 0.34);
  ext.castShadow = true;
  baseAndRoom.add(ext);

  // Canalización y cableado eléctrico separado del Ethernet (todo seleccionable!)
  const ductMat = solid(0xf59e42);
  const wireMat = solid(0x272b33);
  for (const circuit of m56Circuits(model)) {
    const circuitInfo: CableInfo = {
      id: `circuit:${circuit.id}`,
      kind: circuit.id === 'CE-07' ? 'power-ups' : 'power-circuit',
      title: `Circuito eléctrico ${circuit.id} · ${circuit.label}`,
      category: 'Alimentación eléctrica (TE-01)',
      circuitId: circuit.id,
      route: `Tablero TE-01 → Pastilla ${circuit.id} → Ducto eléctrico naranja separado → ${circuit.label}`,
      detail: circuit.id === 'CE-07'
        ? 'Circuito dedicado para respaldo UPS-01 que protege Switch, Router, ONT y Servidor.'
        : 'Circuito independiente por fila (5 PCs) con toma dúplex en cada puesto y tierra física.',
      fullPath: circuit.trunk.map(p => ({ ...p, y: Math.max(p.y, 0.06) })),
      extraPaths: circuit.drops,
      highlightColor: 0xffb703,
    };
    for (let i = 1; i < circuit.trunk.length; i++) {
      bar(powerGroup, circuit.trunk[i - 1], circuit.trunk[i], 0.07, 0.035, ductMat, circuitInfo);
      bar(
        powerGroup,
        { ...circuit.trunk[i - 1], y: circuit.trunk[i - 1].y + 0.024 },
        { ...circuit.trunk[i], y: circuit.trunk[i].y + 0.024 },
        0.020, 0.020, wireMat, circuitInfo,
      );
    }
    if (circuit.id === 'CE-07' && 'upsTargets' in circuit && circuit.upsTargets) {
      const upsTargets = circuit.upsTargets;
      const upsFeedInfo: CableInfo = {
        id: 'ups-input',
        kind: 'power-ups',
        title: 'Cable de entrada UPS-01 (PE-UPS)',
        category: 'Electricidad · Circuito CE-07',
        circuitId: 'CE-07',
        route: 'Tablero TE-01 → Circuito CE-07 → Toma dedicada PE-UPS → Entrada de UPS-01',
        detail: 'Alimenta el No-Break (UPS-01) que respalda los equipos críticos del cuarto de servicio.',
        fullPath: circuit.trunk.map(p => ({ ...p, y: Math.max(p.y, 0.06) })),
        extraPaths: [circuit.drops[0]],
        highlightColor: 0xffb703,
      };
      smoothCable(powerGroup, circuit.drops[0], 0.011, 0x1d232b, upsFeedInfo);
      for (let idx = 0; idx < upsTargets.length; idx++) {
        const target = upsTargets[idx];
        const drop = circuit.drops[idx + 1];
        const backupInfo: CableInfo = {
          id: `ups-out:${idx}`,
          kind: 'power-ups',
          title: `Cable de respaldo UPS-01 → ${target.name}`,
          category: 'Energía respaldada · Circuito CE-07',
          circuitId: 'CE-07',
          route: `Tablero TE-01 → PE-UPS → UPS-01 → ${target.name}`,
          detail: 'Mantiene encendido el equipo ante cortes de luz. El Patch Panel (PP-01) es pasivo y no requiere cable eléctrico.',
          fullPath: circuit.trunk.map(p => ({ ...p, y: Math.max(p.y, 0.06) })),
          extraPaths: [circuit.drops[0], drop],
          highlightColor: 0xffb703,
        };
        smoothCable(powerGroup, drop, 0.010, 0x1d232b, backupInfo);
      }
    } else {
      for (const drop of circuit.drops) {
        bar(powerGroup, drop[0], drop[1], 0.036, 0.036, ductMat, circuitInfo);
      }
    }
  }

  // 26 cajas de servicio bajo mesa con Jack RJ45, Contacto dúplex y cordones curvos orgánicos
  const connections = m56StationConnections(model, network);
  for (const conn of connections) {
    const tagStation = (mesh: T.Mesh) => {
      mesh.userData.station = conn.id;
      return mesh;
    };
    const { boxCenter: bc, jackPoint: jp, powerUpper: pu, powerLower: pl, side } = conn;
    // Soporte vertical que sujeta la caja de servicio debajo del tablero del escritorio
    tagStation(box(connectorsGroup, { x: bc.x, z: bc.z, w: 0.12, d: 0.045 },
      bc.y + 0.07, Math.max(0.04, deskBottom - (bc.y + 0.07)), 0x7e8d9c));

    // Caja de servicio CS-PC-XX (cuerpo + placa frontal blanca)
    tagStation(box(connectorsGroup, { x: bc.x, z: bc.z, w: 0.36, d: 0.09 }, bc.y - 0.07, 0.14, 0xd8e0e8));
    tagStation(box(connectorsGroup, { x: bc.x, z: bc.z + side * 0.046, w: 0.33, d: 0.01 }, bc.y - 0.055, 0.11, 0xf8fafc));

    // Conector / Jack RJ45 (TR-XX) en mitad izquierda: marco azul + puerto oscuro + bota RJ45
    const ethInfo = m56EthernetCableInfo(model, network, conn.id)!;
    const rjFrame = tagStation(box(connectorsGroup, { x: jp.x, z: jp.z + side * 0.004, w: 0.095, d: 0.012 }, jp.y - 0.036, 0.072, 0x1d6fe2));
    rjFrame.userData.cableInfo = ethInfo;
    clickableCables.push(rjFrame);
    tagStation(box(connectorsGroup, { x: jp.x, z: jp.z + side * 0.011, w: 0.046, d: 0.014 }, jp.y - 0.018, 0.036, 0x0f2544));
    const rjBoot = tagStation(box(connectorsGroup, { x: jp.x, z: jp.z + side * 0.025, w: 0.030, d: 0.030 }, jp.y - 0.014, 0.028, 0x2563eb));
    rjBoot.userData.cableInfo = ethInfo;
    clickableCables.push(rjBoot);

    // Contacto eléctrico dúplex (PE-PC-XX) en mitad derecha: marco naranja + 2 tomas + clavijas
    const pwrTowerInfo = m56PowerCableInfo(model, conn, 'tower');
    const pwrMonitorInfo = m56PowerCableInfo(model, conn, 'monitor');
    const pwrFrame = tagStation(box(connectorsGroup, { x: pu.x, z: pu.z + side * 0.004, w: 0.105, d: 0.012 }, bc.y - 0.044, 0.088, 0xf59e42));
    pwrFrame.userData.cableInfo = pwrTowerInfo;
    clickableCables.push(pwrFrame);
    tagStation(box(connectorsGroup, { x: pu.x, z: pu.z + side * 0.009, w: 0.082, d: 0.010 }, bc.y - 0.038, 0.076, 0xffffff));
    const plugUp = tagStation(box(connectorsGroup, { x: pu.x, z: pu.z + side * 0.020, w: 0.038, d: 0.024 }, pu.y - 0.012, 0.024, 0x1e242d));
    plugUp.userData.cableInfo = pwrTowerInfo;
    clickableCables.push(plugUp);
    const plugDown = tagStation(box(connectorsGroup, { x: pl.x, z: pl.z + side * 0.020, w: 0.038, d: 0.024 }, pl.y - 0.012, 0.024, 0x1e242d));
    plugDown.userData.cableInfo = pwrMonitorInfo;
    clickableCables.push(plugDown);

    // Fichas de cables de video y periféricos
    const videoInfo: CableInfo = {
      id: `video:${conn.id}`,
      kind: 'video',
      title: `Cable de video (HDMI / DisplayPort) · ${conn.id}`,
      category: 'Señal de video local',
      stationId: conn.id,
      route: `Monitor ${conn.id} → detrás del borde posterior de la mesa → tarjeta de video del Gabinete ${conn.id}`,
      detail: 'Conecta directamente la pantalla al gabinete. No baja al piso ni llega al cuarto de servicio.',
      fullPath: conn.videoCord,
      curved: true,
      highlightColor: 0x38bdf8,
    };
    const kbInfo: CableInfo = {
      id: `keyboard:${conn.id}`,
      kind: 'keyboard',
      title: `Cable USB de Teclado · ${conn.id}`,
      category: 'Periférico local (USB)',
      stationId: conn.id,
      route: `Teclado ${conn.id} → borde posterior de la mesa → puerto USB trasero del Gabinete ${conn.id}`,
      detail: 'El teclado toma energía y envía datos directamente por USB al gabinete.',
      fullPath: conn.keyboardCord,
      curved: true,
      highlightColor: 0xc084fc,
    };
    const mouseInfo: CableInfo = {
      id: `mouse:${conn.id}`,
      kind: 'mouse',
      title: `Cable USB de Mouse · ${conn.id}`,
      category: 'Periférico local (USB)',
      stationId: conn.id,
      route: `Mouse ${conn.id} → borde posterior de la mesa → puerto USB trasero del Gabinete ${conn.id}`,
      detail: 'El mouse se conecta directamente por USB al gabinete.',
      fullPath: conn.mouseCord,
      curved: true,
      highlightColor: 0x34d399,
    };

    // Cordones curvos orgánicos (TubeGeometry + CatmullRomCurve3)
    smoothCable(connectorsGroup, conn.cat6Tail, 0.011, 0x1266b3, ethInfo, conn.id);
    smoothCable(connectorsGroup, conn.ethernetCord, 0.010, 0x2563eb, ethInfo, conn.id);
    smoothCable(connectorsGroup, conn.towerPowerCord, 0.010, 0x1d232b, pwrTowerInfo, conn.id);
    smoothCable(connectorsGroup, conn.monitorPowerCord, 0.009, 0x262d38, pwrMonitorInfo, conn.id);
    smoothCable(connectorsGroup, conn.videoCord, 0.0085, 0x4b5563, videoInfo, conn.id);
    smoothCable(connectorsGroup, conn.keyboardCord, 0.0065, 0x7b8794, kbInfo, conn.id);
    smoothCable(connectorsGroup, conn.mouseCord, 0.0065, 0x7b8794, mouseInfo, conn.id);
  }

  // 3 pares de climatización (minisplits interiores + condensadoras exteriores en margen de 3 cm)
  for (const pair of m56ClimatePairs) {
    const wallX = pair.side < 0 ? 0 : r.w;
    const innerX = pair.side < 0 ? r.wall + pair.indoor.d / 2 : r.w - r.wall - pair.indoor.d / 2;
    const outerX = wallX + pair.side * (0.06 + pair.outdoor.d / 2);

    const hvacBody = box(climateGroup, { x: innerX, z: pair.z, w: pair.indoor.d, d: pair.indoor.w }, 2.15, pair.indoor.h, 0xf2f4f5);
    hvacBody.name = `HVAC-${pair.key}`;
    const hvacVent = box(climateGroup, { x: innerX - pair.side * (pair.indoor.d / 2 + 0.006), z: pair.z, w: 0.012, d: pair.indoor.w * 0.84 },
      2.19, 0.06, 0x3b4854);
    hvacVent.name = `HVAC-${pair.key}`;

    box(climateGroup, { x: outerX, z: pair.z, w: pair.outdoor.d, d: pair.outdoor.w }, 0.90, pair.outdoor.h, 0xe7ebee);
    const fan = new T.Mesh(new T.CylinderGeometry(pair.outdoor.h * 0.34, pair.outdoor.h * 0.34, 0.02, 20), solid(0x27323c));
    fan.rotation.z = Math.PI / 2;
    fan.position.set(outerX + pair.side * (pair.outdoor.d / 2 + 0.01), 0.90 + pair.outdoor.h / 2, pair.z - 0.08);
    climateGroup.add(fan);
    for (const dz of [-pair.outdoor.w * 0.32, pair.outdoor.w * 0.32]) {
      box(climateGroup, { x: wallX + pair.side * (pair.outdoor.d / 2 + 0.03), z: pair.z + dz, w: pair.outdoor.d + 0.06, d: 0.07 },
        0.86, 0.04, 0x566470);
    }

    const pipes = [0, 0.055].map(offset => {
      const pipeZ = pair.z + pair.outdoor.w / 2 + 0.08 + offset;
      const extX = wallX + pair.side * (0.08 + offset * 0.4);
      return [
        { x: innerX, y: 2.26 + offset * 0.4, z: pipeZ },
        { x: extX, y: 2.24 + offset * 0.4, z: pipeZ },
        { x: extX, y: 1.65, z: pipeZ },
        { x: extX, y: 1.08 + offset * 0.5, z: pipeZ },
        { x: outerX, y: 1.06 + offset * 0.5, z: pair.z + pair.outdoor.w / 2 },
      ];
    });
    const hvacPipeInfo: CableInfo = {
      id: `hvac:${pair.key}`,
      kind: 'hvac-pipe',
      title: `Tuberías de climatización · HVAC-${pair.key} ↔ CX-${pair.key}`,
      category: `Climatización · ${pair.btu.toLocaleString('es-MX')} BTU/h`,
      route: `Minisplit interior HVAC-${pair.key} → paso de muro (${pair.wall}) → Condensadora exterior CX-${pair.key} (margen 3 cm)`,
      detail: `Par de tuberías (refrigerante aislado + drenaje). Alimentado por ${pair.circuit}.`,
      fullPath: pipes[0],
      extraPaths: [pipes[1]],
      curved: true,
      highlightColor: 0x2dd4bf,
    };
    for (const pipe of pipes) smoothCable(climateGroup, pipe, 0.013, 0x0d9488, hvacPipeInfo);
  }

  return { root, baseAndRoom, powerGroup, connectorsGroup, climateGroup, connections, clickableCables };
}
