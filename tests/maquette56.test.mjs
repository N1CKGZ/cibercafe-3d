import assert from 'node:assert/strict';
import test from 'node:test';
import { chairStates, createModel, maquette56SceneSpec } from '../src/model.ts';
import { inspect, maxX, maxZ, minX, minZ } from '../src/geometry.ts';
import { buildNetwork } from '../src/network.ts';
import { portMap } from '../src/network-design.ts';
import { checkCollision, createObstacles, getZoneName, isNearTechDoor, stepMovement } from '../src/collision.ts';
import { m56Circuits, m56ClimatePairs, m56PowerSpineX, m56StationConnections } from '../src/maquette56-extras.ts';

const toCm = (meters) => meters * 100 / maquette56SceneSpec.scale;
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test('maquette56x71 respeta las medidas reales de la maqueta (56 × 71.3 cm, mesas 36 × 5 × 3 cm, sillas 6 cm)', () => {
  const model = createModel('maquette56x71', 'occupied');
  const { spec } = model;
  near(toCm(spec.base.w), 56.0);
  near(toCm(spec.base.d), 71.3);
  near(toCm(spec.base.margin), 3.0);
  near(toCm(spec.room.w - 2 * spec.room.wall), 50.0);
  near(toCm(spec.room.d - 2 * spec.room.wall), 65.3);

  // 5 mesas continuas de 36 cm de largo × 5 cm de fondo × 3 cm de alto
  for (let row = 0; row < 5; row++) {
    const stations = model.stations.filter(s => s.row === row);
    assert.equal(stations.length, 5);
    const totalW = maxX(stations[4].desk) - minX(stations[0].desk);
    near(toCm(totalW), 36.0);
    near(toCm(stations[0].desk.d), 5.0);
    near(toCm(spec.furniture.deskHeight), 3.0);
  }
  // Espacio de 6 cm para sillas entre filas consecutivas
  const row0 = model.stations.find(s => s.row === 0);
  const row1 = model.stations.find(s => s.row === 1);
  near(toCm(minZ(row1.desk) - maxZ(row0.desk)), 6.0);

  // Monitores 5 × 3 cm
  near(toCm(spec.hardware.monitorW), 5.0);
  near(toCm(spec.hardware.monitorH), 3.0);
});

test('maquette56x71 conecta los 25 puestos, recepción y cuarto de servicio sin solapes en los 3 estados de silla', () => {
  for (const state of Object.keys(chairStates)) {
    const model = createModel('maquette56x71', state);
    const result = inspect(model);
    assert.deepEqual(result.overlaps, [], `solapes en ${state}`);
    assert.deepEqual(result.serviceHits, [], `servicio rack en ${state}`);
    assert.ok(result.swings.every(s => s.hits.length === 0), `giro de puertas en ${state}: ${JSON.stringify(result.swings)}`);
    assert.equal(result.targets.length, 29);
    for (const target of result.targets) {
      assert.ok(target.index >= 0, `destino inalcanzable (${state}): ${target.id} (${target.width} m)`);
    }
    assert.ok(result.mainRoute.width >= 1.40, `pasillo derecho demasiado angosto: ${result.mainRoute.width}`);
  }
});

test('maquette56x71 implementa topología en estrella (48 puertos), electricidad separada y 3 aires HVAC', () => {
  const model = createModel('maquette56x71', 'occupied');
  const net = buildNetwork('maquette56x71');
  assert.equal(net.links.length, 26);
  assert.equal(new Set(net.links.map(l => l.panelPort)).size, 26);
  assert.equal(new Set(net.links.map(l => l.switchPort)).size, 26);
  assert.equal(new Set(net.links.map(l => l.outlet)).size, 26);

  const { sw } = portMap(net);
  assert.equal(sw.length, 48);
  assert.equal(sw[25].equipment, 'ADM-01');
  assert.equal(sw[26].equipment, 'SRV-01');
  assert.equal(sw[27].equipment, 'RTR-01 LAN');

  // Separación física entre troncal Ethernet (azul) y troncal eléctrica (naranja)
  assert.ok(Math.abs(m56PowerSpineX - net.spineX) >= 0.30);

  const circuits = m56Circuits(model);
  assert.equal(circuits.length, 7);
  assert.deepEqual(circuits.map(c => c.id), ['CE-01', 'CE-02', 'CE-03', 'CE-04', 'CE-05', 'CE-06', 'CE-07']);
  assert.equal(circuits[6].drops.length, 5); // 1 toma PE-UPS→UPS-01 + 4 equipos activos respaldados
  assert.equal(m56ClimatePairs.length, 3);
});

test('cada una de las 26 computadoras tiene caja bajo mesa con Jack RJ45, enchufe dúplex y cordones conectados', () => {
  const model = createModel('maquette56x71', 'occupied');
  const net = buildNetwork('maquette56x71');
  const connections = m56StationConnections(model, net);
  assert.equal(connections.length, 26);
  assert.equal(new Set(connections.map(c => c.boxId)).size, 26);
  assert.equal(new Set(connections.map(c => c.jackId)).size, 26);
  assert.equal(new Set(connections.map(c => c.powerId)).size, 26);
  for (const conn of connections) {
    // Caja instalada debajo del tablero (no en el aire ni directa al piso)
    assert.ok(conn.boxCenter.y > 0.20 && conn.boxCenter.y < model.spec.furniture.deskHeight);
    // Jack RJ45 y contacto dúplex separados dentro de la placa
    assert.ok(Math.abs(conn.jackPoint.x - conn.powerUpper.x) >= 0.15);
    // Cordón Ethernet parte exactamente del Jack RJ45 y llega al gabinete
    assert.deepEqual(conn.ethernetCord[0], conn.jackPoint);
    near(conn.ethernetCord.at(-1).z, conn.towerBack.z);
    // 2 cables eléctricos salen del contacto dúplex (superior al gabinete, inferior al monitor)
    assert.deepEqual(conn.towerPowerCord[0], conn.powerUpper);
    near(conn.towerPowerCord.at(-1).z, conn.towerBack.z);
    assert.deepEqual(conn.monitorPowerCord[0], conn.powerLower);
    assert.ok(conn.monitorPowerCord.at(-1).y > model.spec.furniture.deskHeight);
    // Video, teclado y mouse llegan al gabinete
    near(conn.videoCord.at(-1).z, conn.towerBack.z);
    near(conn.keyboardCord.at(-1).z, conn.towerBack.z);
    near(conn.mouseCord.at(-1).z, conn.towerBack.z);
  }
});

test('maquette56x71 soporta colisiones de recorrido y puerta técnica interactiva', () => {
  const model = createModel('maquette56x71', 'occupied');
  const openObs = createObstacles(model, true);
  const closedObs = createObstacles(model, false);
  const { spec } = model;
  const doorX = (spec.techDoor.start + spec.techDoor.end) / 2;
  const outsideDoor = { x: doorX, z: spec.technical.z + 0.55 };

  assert.equal(isNearTechDoor(outsideDoor, 2.0, spec), true);
  assert.equal(getZoneName(outsideDoor.x, outsideDoor.z, spec), 'Pasillo principal derecho');

  // Con puerta abierta se ingresa al cuarto de servicio
  const entered = stepMovement(outsideDoor, { x: 0, z: -1.10 }, 0.22, openObs, spec);
  assert.ok(entered.z < spec.technical.z - 0.30);
  assert.ok(getZoneName(entered.x, entered.z, spec).startsWith('Cuarto de servicio'));

  // Con puerta cerrada se bloquea el paso
  const blocked = stepMovement(outsideDoor, { x: 0, z: -1.10 }, 0.22, closedObs, spec);
  assert.ok(blocked.z > spec.technical.z);
  assert.equal(checkCollision(spec.technical.rack.x, spec.technical.rack.z, 0.22, openObs, spec), true);
});
