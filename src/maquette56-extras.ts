import * as T from 'three';
import { maquette56SceneSpec } from './model.ts';
import type { Model, Rect } from './model.ts';
import type { NetworkPoint } from './network.ts';

export const m56PowerSpineX = 7.98;
export const m56Panel = { id: 'TE-01', x: 8.70, z: 0.26, y: 1.15, w: 0.60, d: 0.20, h: 0.85 };
export const m56Ups = { id: 'UPS-01', x: 8.68, z: 1.05, y: 0, w: 0.44, d: 0.50, h: 0.46 };

export const m56ClimatePairs = [
  { key: '01', wall: 'Izquierdo' as const, side: -1 as const, z: 3.85, btu: 24000,
    indoor: { w: 1.30, h: 0.34, d: 0.24 }, outdoor: { w: 1.16, h: 0.68, d: 0.38 } },
  { key: '02', wall: 'Izquierdo' as const, side: -1 as const, z: 8.10, btu: 24000,
    indoor: { w: 1.30, h: 0.34, d: 0.24 }, outdoor: { w: 1.16, h: 0.68, d: 0.38 } },
  { key: '03', wall: 'Derecho' as const, side: 1 as const, z: 2.00, btu: 12000,
    indoor: { w: 1.00, h: 0.30, d: 0.22 }, outdoor: { w: 0.92, h: 0.58, d: 0.34 } },
] as const;

export function m56Circuits(model: Model) {
  const yFloor = 0.04;
  const outletY = 0.36;
  const teFoot: NetworkPoint = { x: m56Panel.x, y: yFloor, z: m56Panel.z + 0.14 };
  const spineStart: NetworkPoint = { x: m56PowerSpineX, y: yFloor, z: teFoot.z };
  const rowCircuits = model.layout.rows.map((z, i) => {
    const stations = model.stations.filter(s => s.row === i);
    const branchZ = z + 0.30; // Separado del ramal Ethernet (en z) dentro del mismo mueble
    const leftmost = Math.min(...stations.map(s => s.desk.x));
    const trunk: NetworkPoint[] = [
      { x: m56Panel.x, y: m56Panel.y, z: teFoot.z },
      teFoot,
      spineStart,
      { x: m56PowerSpineX, y: yFloor, z: branchZ },
      { x: leftmost, y: yFloor, z: branchZ },
    ];
    const drops = stations.map(s => ([
      { x: s.desk.x + 0.22, y: yFloor, z: branchZ },
      { x: s.desk.x + 0.22, y: outletY, z: branchZ },
    ]));
    return { id: `CE-0${i + 1}`, label: `Fila ${i + 1} (5 PCs)`, trunk, drops };
  });

  const admZ = model.admin.desk.z + 0.22;
  const adminCircuit = {
    id: 'CE-06',
    label: 'Recepción (ADM-01)',
    trunk: [
      { x: m56Panel.x, y: m56Panel.y, z: teFoot.z },
      teFoot,
      spineStart,
      { x: m56PowerSpineX, y: yFloor, z: admZ },
      { x: model.admin.desk.x, y: yFloor, z: admZ },
    ],
    drops: [[
      { x: model.admin.desk.x + 0.25, y: yFloor, z: admZ },
      { x: model.admin.desk.x + 0.25, y: outletY, z: admZ },
    ]],
  };

  const rack = model.spec.technical.rack;
  const upsCircuit = {
    id: 'CE-07',
    label: 'UPS-01, Rack y Servidor',
    trunk: [
      { x: m56Panel.x, y: m56Panel.y, z: teFoot.z },
      teFoot,
      { x: m56Ups.x, y: yFloor, z: m56Ups.z },
      { x: m56Ups.x, y: 0.25, z: m56Ups.z },
    ],
    drops: [[
      { x: m56Ups.x + m56Ups.w / 2, y: 0.22, z: m56Ups.z },
      { x: rack.x - rack.w / 2, y: 0.22, z: rack.z },
    ]],
  };

  return [...rowCircuits, adminCircuit, upsCircuit];
}

type BoxFn = (group: T.Group, r: Rect, bottom: number, h: number, color: number, material?: T.Material) => T.Mesh;
type SolidFn = (color: number) => T.MeshStandardMaterial;

export function buildMaquette56Extras(model: Model, box: BoxFn, solid: SolidFn) {
  const root = new T.Group();
  const { room: r, base } = maquette56SceneSpec;
  const unitBox = new T.BoxGeometry();

  // Base física de 56.0 × 71.3 cm con margen perimetral de 3.0 cm
  box(root, { x: r.w / 2, z: r.d / 2, w: base.w, d: base.d }, -r.slab - base.thickness, base.thickness, 0xb58d5e);

  // Tablero eléctrico principal TE-01 en pared posterior del cuarto de servicio
  const panelMesh = box(root, { x: m56Panel.x, z: m56Panel.z, w: m56Panel.w, d: m56Panel.d },
    m56Panel.y, m56Panel.h, 0x8e99a4);
  panelMesh.name = 'TE-01';
  box(root, { x: m56Panel.x, z: m56Panel.z + m56Panel.d / 2 + 0.008, w: m56Panel.w * 0.78, d: 0.015 },
    m56Panel.y + 0.14, m56Panel.h * 0.52, 0x3b444f);
  box(root, { x: m56Panel.x, z: m56Panel.z + m56Panel.d / 2 + 0.014, w: m56Panel.w * 0.62, d: 0.01 },
    m56Panel.y + 0.72, 0.08, 0xea580c);

  // UPS-01 en el cuarto de servicio
  const upsMesh = box(root, { x: m56Ups.x, z: m56Ups.z, w: m56Ups.w, d: m56Ups.d },
    m56Ups.y, m56Ups.h, 0x2c333d);
  upsMesh.name = 'UPS-01';
  box(root, { x: m56Ups.x, z: m56Ups.z + m56Ups.d / 2 + 0.008, w: 0.18, d: 0.012 },
    0.34, 0.05, 0x22c55e);

  // Extintor de CO2 junto al acceso del cuarto de servicio
  const ext = new T.Mesh(new T.CylinderGeometry(0.09, 0.09, 0.56, 14), solid(0xc92a2a));
  ext.position.set(r.w - r.wall - 0.16, 0.28, maquette56SceneSpec.technical.z + 0.34);
  ext.castShadow = true;
  root.add(ext);

  // Canalización y cableado eléctrico decorativo separado del Ethernet
  const ductMat = solid(0xf59e42);
  const wireMat = solid(0x272b33);
  const bar = (a: NetworkPoint, b: NetworkPoint, w: number, h: number, mat: T.Material) => {
    const va = new T.Vector3(a.x, a.y, a.z);
    const vb = new T.Vector3(b.x, b.y, b.z);
    const delta = vb.clone().sub(va);
    const len = delta.length();
    if (len < 1e-6) return;
    const mesh = new T.Mesh(unitBox, mat);
    mesh.position.copy(va).lerp(vb, 0.5);
    mesh.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), delta.normalize());
    mesh.scale.set(w, len, h);
    root.add(mesh);
  };

  for (const circuit of m56Circuits(model)) {
    for (let i = 1; i < circuit.trunk.length; i++) {
      bar(circuit.trunk[i - 1], circuit.trunk[i], 0.07, 0.035, ductMat);
      bar(
        { ...circuit.trunk[i - 1], y: circuit.trunk[i - 1].y + 0.024 },
        { ...circuit.trunk[i], y: circuit.trunk[i].y + 0.024 },
        0.022, 0.022, wireMat,
      );
    }
    for (const drop of circuit.drops) {
      bar(drop[0], drop[1], 0.03, 0.03, ductMat);
      box(root, { x: drop[1].x, z: drop[1].z, w: 0.09, d: 0.05 }, drop[1].y - 0.03, 0.06, 0xe8edf2);
    }
  }

  // 3 pares de climatización (minisplits interiores + condensadoras exteriores en el margen de 3 cm)
  for (const pair of m56ClimatePairs) {
    const wallX = pair.side < 0 ? 0 : r.w;
    const innerX = pair.side < 0 ? r.wall + pair.indoor.d / 2 : r.w - r.wall - pair.indoor.d / 2;
    const outerX = wallX + pair.side * (0.06 + pair.outdoor.d / 2);

    // Unidad interior (minisplit)
    box(root, { x: innerX, z: pair.z, w: pair.indoor.d, d: pair.indoor.w }, 2.15, pair.indoor.h, 0xf2f4f5);
    box(root, { x: innerX - pair.side * (pair.indoor.d / 2 + 0.006), z: pair.z, w: 0.012, d: pair.indoor.w * 0.84 },
      2.19, 0.06, 0x3b4854);

    // Condensadora exterior sobre el margen de 3 cm + 2 ménsulas
    box(root, { x: outerX, z: pair.z, w: pair.outdoor.d, d: pair.outdoor.w }, 0.90, pair.outdoor.h, 0xe7ebee);
    // Ventilador circular en la cara exterior
    const fan = new T.Mesh(new T.CylinderGeometry(pair.outdoor.h * 0.34, pair.outdoor.h * 0.34, 0.02, 20), solid(0x27323c));
    fan.rotation.z = Math.PI / 2;
    fan.position.set(outerX + pair.side * (pair.outdoor.d / 2 + 0.01), 0.90 + pair.outdoor.h / 2, pair.z - 0.08);
    root.add(fan);
    for (const dz of [-pair.outdoor.w * 0.32, pair.outdoor.w * 0.32]) {
      box(root, { x: wallX + pair.side * (pair.outdoor.d / 2 + 0.03), z: pair.z + dz, w: pair.outdoor.d + 0.06, d: 0.07 },
        0.86, 0.04, 0x566470);
    }

    // 2 tuberías decorativas (refrigerante + drenaje) uniendo minisplit y condensadora
    for (const offset of [0, 0.055]) {
      const pipeZ = pair.z + pair.outdoor.w / 2 + 0.08 + offset;
      const extX = wallX + pair.side * (0.07 + offset * 0.4);
      const p1: NetworkPoint = { x: innerX, y: 2.26 + offset * 0.4, z: pipeZ };
      const p2: NetworkPoint = { x: extX, y: 2.26 + offset * 0.4, z: pipeZ };
      const p3: NetworkPoint = { x: extX, y: 1.06 + offset * 0.5, z: pipeZ };
      const p4: NetworkPoint = { x: outerX, y: 1.06 + offset * 0.5, z: pair.z + pair.outdoor.w / 2 };
      bar(p1, p2, 0.024, 0.024, solid(0x0d9488));
      bar(p2, p3, 0.024, 0.024, solid(0x0d9488));
      bar(p3, p4, 0.024, 0.024, solid(0x0d9488));
    }
  }

  return root;
}
