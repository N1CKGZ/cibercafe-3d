import * as T from 'three';
import { maquette56SceneSpec } from './model.ts';
import type { Model, Rect } from './model.ts';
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
    const towerBack: NetworkPoint = { x: tx, y: 0.30, z: station.desk.z - side * (towerDepth / 2) };

    // Caja de servicio montada bajo el borde posterior del escritorio (nunca flotando ni directa al piso)
    const boxCenter: NetworkPoint = {
      x: x + (admin ? -0.10 : 0.14),
      y: 0.36,
      z: station.desk.z - side * 0.36,
    };
    const faceZ = boxCenter.z + side * 0.048;
    const jackPoint: NetworkPoint = { x: boxCenter.x - 0.09, y: boxCenter.y, z: faceZ };
    const powerUpper: NetworkPoint = { x: boxCenter.x + 0.09, y: boxCenter.y + 0.028, z: faceZ };
    const powerLower: NetworkPoint = { x: boxCenter.x + 0.09, y: boxCenter.y - 0.028, z: faceZ };

    const frontClearZ = faceZ + side * 0.055;
    const rearEdgeZ = station.desk.z - side * (station.desk.d / 2 - 0.03);
    const monitorZ = station.desk.z - side * station.desk.d * 0.23;
    const inputZ = station.desk.z + side * station.desk.d * 0.20;
    const monitorBack: NetworkPoint = { x, y: deskTop + 0.28, z: monitorZ - side * 0.03 };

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
      // 1) Cable azul de red: Jack RJ45 (TR-XX) -> Gabinete
      ethernetCord: [
        jackPoint,
        { x: jackPoint.x, y: jackPoint.y, z: frontClearZ },
        { x: towerBack.x + 0.04, y: 0.32, z: frontClearZ },
        { x: towerBack.x + 0.04, y: 0.32, z: towerBack.z },
      ],
      // 2) Cable negro de luz #1: Enchufe dúplex superior -> Gabinete (fuente de poder)
      towerPowerCord: [
        powerUpper,
        { x: powerUpper.x, y: powerUpper.y, z: frontClearZ + side * 0.02 },
        { x: towerBack.x - 0.04, y: 0.24, z: frontClearZ + side * 0.02 },
        { x: towerBack.x - 0.04, y: 0.24, z: towerBack.z },
      ],
      // 3) Cable negro de luz #2: Enchufe dúplex inferior -> Monitor
      monitorPowerCord: [
        powerLower,
        { x: powerLower.x, y: powerLower.y, z: rearEdgeZ },
        { x: x + 0.06, y: powerLower.y, z: rearEdgeZ },
        { x: x + 0.06, y: monitorBack.y, z: rearEdgeZ },
        { x: x + 0.06, y: monitorBack.y, z: monitorBack.z },
      ],
      // 4) Cable de video (HDMI/DisplayPort): Monitor -> Gabinete
      videoCord: [
        { x: x - 0.06, y: monitorBack.y, z: monitorBack.z },
        { x: x - 0.06, y: monitorBack.y, z: rearEdgeZ },
        { x: towerBack.x, y: 0.40, z: rearEdgeZ },
        { x: towerBack.x, y: 0.40, z: towerBack.z },
      ],
      // 5) Cable de teclado: Teclado -> Gabinete
      keyboardCord: [
        { x, y: deskTop + 0.015, z: inputZ - side * 0.08 },
        { x, y: deskTop + 0.015, z: rearEdgeZ },
        { x: towerBack.x + 0.06, y: deskTop + 0.015, z: rearEdgeZ },
        { x: towerBack.x + 0.06, y: 0.44, z: rearEdgeZ },
        { x: towerBack.x + 0.06, y: 0.44, z: towerBack.z },
      ],
      // 6) Cable de mouse: Mouse -> Gabinete
      mouseCord: [
        { x: x + 0.34, y: deskTop + 0.015, z: inputZ - side * 0.07 },
        { x: x + 0.34, y: deskTop + 0.015, z: rearEdgeZ },
        { x: towerBack.x + 0.09, y: deskTop + 0.015, z: rearEdgeZ },
        { x: towerBack.x + 0.09, y: 0.46, z: rearEdgeZ },
        { x: towerBack.x + 0.09, y: 0.46, z: towerBack.z },
      ],
      // Remate de subida fija Cat6 desde ducto del piso hacia la parte trasera del Jack RJ45
      cat6Tail: [
        link.outletPoint,
        { x: jackPoint.x, y: boxCenter.y, z: link.outletPoint.z },
        { x: jackPoint.x, y: boxCenter.y, z: boxCenter.z - side * 0.045 },
      ],
    };
  });
}

export function m56Circuits(model: Model) {
  const yFloor = 0.04;
  const teFoot: NetworkPoint = { x: m56Panel.x, y: yFloor, z: m56Panel.z + 0.14 };
  const spineStart: NetworkPoint = { x: m56PowerSpineX, y: yFloor, z: teFoot.z };
  const rowCircuits = model.layout.rows.map((z, i) => {
    const stations = model.stations.filter(s => s.row === i);
    const branchZ = z - 0.36; // Alinea bajo las cajas de servicio CS-PC-XX, separado del Cat6 (en z)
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
      // Cable de toma dedicada PE-UPS a entrada del UPS-01
      [
        { x: m56UpsOutlet.x, y: m56UpsOutlet.y, z: m56UpsOutlet.z + 0.08 },
        { x: m56Ups.x, y: 0.20, z: m56Ups.z - m56Ups.d / 2 },
      ],
      // 4 salidas respaldadas del UPS-01 hacia SW-01, RTR-01, ONT-01 y SRV-01 (PP-01 es pasivo)
      ...[0.51, 0.36, 0.22, 0.87].map(targetY => ([
        { x: m56Ups.x + m56Ups.w / 2, y: 0.24, z: m56Ups.z },
        { x: rack.x - rack.w / 2 - 0.08, y: 0.24, z: rack.z - rack.d / 2 + 0.06 },
        { x: rack.x - rack.w / 2 - 0.08, y: targetY, z: rack.z - rack.d / 2 + 0.06 },
        { x: rack.x - rack.w / 2, y: targetY, z: rack.z - rack.d / 2 + 0.06 },
      ])),
    ],
  };

  return [...rowCircuits, adminCircuit, upsCircuit];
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
};

export function buildMaquette56Extras(model: Model, network: Network, box: BoxFn, solid: SolidFn): Maquette56Groups {
  const root = new T.Group();
  const baseAndRoom = new T.Group();
  const powerGroup = new T.Group();
  const connectorsGroup = new T.Group();
  const climateGroup = new T.Group();
  root.add(baseAndRoom, powerGroup, connectorsGroup, climateGroup);

  const { room: r, base } = maquette56SceneSpec;
  const unitBox = new T.BoxGeometry();
  const deskTop = model.spec.furniture.deskHeight;
  const deskBottom = deskTop - 0.055;

  const bar = (group: T.Group, a: NetworkPoint, b: NetworkPoint, w: number, h: number, mat: T.Material, stationId?: string) => {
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
    group.add(mesh);
  };

  const polyline = (group: T.Group, pts: NetworkPoint[], thickness: number, color: number, stationId?: string) => {
    const mat = solid(color);
    for (let i = 1; i < pts.length; i++) {
      bar(group, pts[i - 1], pts[i], thickness, thickness, mat, stationId);
    }
  };

  // Base física de 56.0 × 71.3 cm con margen perimetral de 3.0 cm
  box(baseAndRoom, { x: r.w / 2, z: r.d / 2, w: base.w, d: base.d }, -r.slab - base.thickness, base.thickness, 0xb58d5e);

  // Tablero eléctrico principal TE-01 en pared posterior del cuarto de servicio
  const panelMesh = box(baseAndRoom, { x: m56Panel.x, z: m56Panel.z, w: m56Panel.w, d: m56Panel.d },
    m56Panel.y, m56Panel.h, 0x8e99a4);
  panelMesh.name = 'TE-01';
  box(baseAndRoom, { x: m56Panel.x, z: m56Panel.z + m56Panel.d / 2 + 0.008, w: m56Panel.w * 0.78, d: 0.015 },
    m56Panel.y + 0.14, m56Panel.h * 0.52, 0x3b444f);
  box(baseAndRoom, { x: m56Panel.x, z: m56Panel.z + m56Panel.d / 2 + 0.014, w: m56Panel.w * 0.62, d: 0.01 },
    m56Panel.y + 0.72, 0.08, 0xea580c);

  // Toma eléctrica dedicada PE-UPS en muro del cuarto de servicio
  box(baseAndRoom, { x: m56UpsOutlet.x, z: m56UpsOutlet.z, w: 0.18, d: 0.06 },
    m56UpsOutlet.y - 0.07, 0.14, 0xf2f5f8);
  box(baseAndRoom, { x: m56UpsOutlet.x, z: m56UpsOutlet.z + 0.032, w: 0.09, d: 0.012 },
    m56UpsOutlet.y - 0.025, 0.05, 0xea580c);

  // UPS-01 en el cuarto de servicio
  const upsMesh = box(baseAndRoom, { x: m56Ups.x, z: m56Ups.z, w: m56Ups.w, d: m56Ups.d },
    m56Ups.y, m56Ups.h, 0x2c333d);
  upsMesh.name = 'UPS-01';
  box(baseAndRoom, { x: m56Ups.x, z: m56Ups.z + m56Ups.d / 2 + 0.008, w: 0.18, d: 0.012 },
    0.34, 0.05, 0x22c55e);

  // Extintor de CO2 junto al acceso del cuarto de servicio
  const ext = new T.Mesh(new T.CylinderGeometry(0.09, 0.09, 0.56, 14), solid(0xc92a2a));
  ext.position.set(r.w - r.wall - 0.16, 0.28, maquette56SceneSpec.technical.z + 0.34);
  ext.castShadow = true;
  baseAndRoom.add(ext);

  // Canalización y cableado eléctrico separado del Ethernet
  const ductMat = solid(0xf59e42);
  const wireMat = solid(0x272b33);
  for (const circuit of m56Circuits(model)) {
    for (let i = 1; i < circuit.trunk.length; i++) {
      bar(powerGroup, circuit.trunk[i - 1], circuit.trunk[i], 0.07, 0.035, ductMat);
      bar(
        powerGroup,
        { ...circuit.trunk[i - 1], y: circuit.trunk[i - 1].y + 0.024 },
        { ...circuit.trunk[i], y: circuit.trunk[i].y + 0.024 },
        0.022, 0.022, wireMat,
      );
    }
    for (const drop of circuit.drops) {
      if (circuit.id === 'CE-07') {
        polyline(powerGroup, drop, 0.018, 0x1e242d);
      } else {
        bar(powerGroup, drop[0], drop[1], 0.036, 0.036, ductMat);
      }
    }
  }

  // 26 cajas de servicio bajo mesa con Jack RJ45, Contacto dúplex y todos los cordones físicos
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

    // Conector / Jack RJ45 (TR-XX) en mitad izquierda: marco azul + puerto oscuro + conector macho
    tagStation(box(connectorsGroup, { x: jp.x, z: jp.z + side * 0.004, w: 0.095, d: 0.012 }, jp.y - 0.036, 0.072, 0x1d6fe2));
    tagStation(box(connectorsGroup, { x: jp.x, z: jp.z + side * 0.011, w: 0.046, d: 0.014 }, jp.y - 0.018, 0.036, 0x0f2544));
    // Bota del plug RJ45 conectado
    tagStation(box(connectorsGroup, { x: jp.x, z: jp.z + side * 0.025, w: 0.032, d: 0.032 }, jp.y - 0.014, 0.028, 0x2563eb));

    // Contacto eléctrico dúplex (PE-PC-XX) en mitad derecha: marco naranja + 2 tomas (gabinete y monitor) + clavijas
    tagStation(box(connectorsGroup, { x: pu.x, z: pu.z + side * 0.004, w: 0.105, d: 0.012 }, bc.y - 0.044, 0.088, 0xf59e42));
    tagStation(box(connectorsGroup, { x: pu.x, z: pu.z + side * 0.009, w: 0.082, d: 0.010 }, bc.y - 0.038, 0.076, 0xffffff));
    // Ranura/clavija superior (gabinete) e inferior (monitor)
    tagStation(box(connectorsGroup, { x: pu.x, z: pu.z + side * 0.020, w: 0.042, d: 0.026 }, pu.y - 0.012, 0.024, 0x1e242d));
    tagStation(box(connectorsGroup, { x: pl.x, z: pl.z + side * 0.020, w: 0.042, d: 0.026 }, pl.y - 0.012, 0.024, 0x1e242d));

    // Cordones reales saliendo de los conectores hacia los equipos
    polyline(connectorsGroup, conn.cat6Tail, 0.020, 0x1266b3, conn.id);
    polyline(connectorsGroup, conn.ethernetCord, 0.018, 0x2563eb, conn.id);
    polyline(connectorsGroup, conn.towerPowerCord, 0.018, 0x1d232b, conn.id);
    polyline(connectorsGroup, conn.monitorPowerCord, 0.016, 0x262d38, conn.id);
    polyline(connectorsGroup, conn.videoCord, 0.014, 0x4b5563, conn.id);
    polyline(connectorsGroup, conn.keyboardCord, 0.011, 0x8a95a3, conn.id);
    polyline(connectorsGroup, conn.mouseCord, 0.011, 0x8a95a3, conn.id);
  }

  // 3 pares de climatización (minisplits interiores + condensadoras exteriores en el margen de 3 cm)
  for (const pair of m56ClimatePairs) {
    const wallX = pair.side < 0 ? 0 : r.w;
    const innerX = pair.side < 0 ? r.wall + pair.indoor.d / 2 : r.w - r.wall - pair.indoor.d / 2;
    const outerX = wallX + pair.side * (0.06 + pair.outdoor.d / 2);

    box(climateGroup, { x: innerX, z: pair.z, w: pair.indoor.d, d: pair.indoor.w }, 2.15, pair.indoor.h, 0xf2f4f5);
    box(climateGroup, { x: innerX - pair.side * (pair.indoor.d / 2 + 0.006), z: pair.z, w: 0.012, d: pair.indoor.w * 0.84 },
      2.19, 0.06, 0x3b4854);

    box(climateGroup, { x: outerX, z: pair.z, w: pair.outdoor.d, d: pair.outdoor.w }, 0.90, pair.outdoor.h, 0xe7ebee);
    const fan = new T.Mesh(new T.CylinderGeometry(pair.outdoor.h * 0.34, pair.outdoor.h * 0.34, 0.02, 20), solid(0x27323c));
    fan.rotation.z = Math.PI / 2;
    fan.position.set(outerX + pair.side * (pair.outdoor.d / 2 + 0.01), 0.90 + pair.outdoor.h / 2, pair.z - 0.08);
    climateGroup.add(fan);
    for (const dz of [-pair.outdoor.w * 0.32, pair.outdoor.w * 0.32]) {
      box(climateGroup, { x: wallX + pair.side * (pair.outdoor.d / 2 + 0.03), z: pair.z + dz, w: pair.outdoor.d + 0.06, d: 0.07 },
        0.86, 0.04, 0x566470);
    }

    for (const offset of [0, 0.055]) {
      const pipeZ = pair.z + pair.outdoor.w / 2 + 0.08 + offset;
      const extX = wallX + pair.side * (0.07 + offset * 0.4);
      const p1: NetworkPoint = { x: innerX, y: 2.26 + offset * 0.4, z: pipeZ };
      const p2: NetworkPoint = { x: extX, y: 2.26 + offset * 0.4, z: pipeZ };
      const p3: NetworkPoint = { x: extX, y: 1.06 + offset * 0.5, z: pipeZ };
      const p4: NetworkPoint = { x: outerX, y: 1.06 + offset * 0.5, z: pair.z + pair.outdoor.w / 2 };
      bar(climateGroup, p1, p2, 0.024, 0.024, solid(0x0d9488));
      bar(climateGroup, p2, p3, 0.024, 0.024, solid(0x0d9488));
      bar(climateGroup, p3, p4, 0.024, 0.024, solid(0x0d9488));
    }
  }

  return { root, baseAndRoom, powerGroup, connectorsGroup, climateGroup, connections };
}
