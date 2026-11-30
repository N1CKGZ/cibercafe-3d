import { inspectionUI } from './inspection-ui.ts';
import { finalUI } from './final-ui.ts';
import { buildInfrastructure, panel } from './infrastructure.ts';
import './style.css';
import { inspect, maxX, meters, minX } from './geometry.ts';
import { chairStates, createModel, layouts, study } from './model.ts';
import type { ChairState, LayoutId } from './model.ts';
import { createViewer } from './viewer.ts';
import { buildNetwork } from './network.ts';
import { equipmentFicha, equipmentNames, portMap, technicalEquipment, trunkColor, vlans } from './network-design.ts';
import type { PortPair } from './network-design.ts';
import { buildMaquette, computerParts, families, toMM } from './maquette.ts';
import type { ComponentKind } from './maquette.ts';
import { fabricationUI } from './fabrication-ui.ts';
import { climatePrintableFamilies, printableFamilies } from './cut-layout.ts';
import { constructionGuide } from './construction-ui.ts';

function element<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}
function selectOptions(select: HTMLSelectElement, entries: [string, string][]) {
  select.replaceChildren(...entries.map(([key, label]) => new Option(label, key)));
}
const layout = element<HTMLSelectElement>('layout');
const chair = element<HTMLSelectElement>('chair');
const passage = element<HTMLSelectElement>('passage');
const destination = element<HTMLSelectElement>('destination');
const dimensions = element<HTMLInputElement>('dimensions');
const circulation = element<HTMLInputElement>('circulation');
const defaultLayout: LayoutId = 'compactA2';
const network = buildNetwork('compactA2');
const networkM56 = buildNetwork('maquette56x71');
const activeNetwork = () => (layout.value === 'maquette56x71' ? networkM56 : network);
const isNetworkEnabled = () => layout.value === defaultLayout || layout.value === 'maquette56x71';
let lastLayout: LayoutId = defaultLayout;
const networkLink = element<HTMLSelectElement>('network-link');
const allButton = element<HTMLButtonElement>('network-all');
const equipment = element<HTMLSelectElement>('equipment');
const logical = element<HTMLInputElement>('logical');
const equipmentLabels = element<HTMLInputElement>('equipment-labels');
const highlightPorts = element<HTMLInputElement>('highlight-ports');
let activePort: PortPair | undefined;
let rackView = false;
const networkLayers = ['ducts', 'cables', 'outlets'].map(id => element<HTMLInputElement>(id));
let showAll = false;
selectOptions(networkLink, [['', 'Seleccionar computadora'], ...network.links.map(link =>
  [link.id, `${link.equipment} · ${link.outlet}`] as [string, string])]);
selectOptions(equipment, [['', 'Seleccionar equipo'], ...technicalEquipment.map(id =>
  [id, `${id} · ${equipmentNames[id]}`] as [string, string]),
  ...network.links.map(link => [link.equipment, link.equipment] as [string, string])]);
selectOptions(layout, Object.entries(layouts).map(([key, data]) => [key, data.label]));
layout.value = defaultLayout;
selectOptions(chair, Object.entries(chairStates));
chair.value = 'occupied';

const tourStart = element<HTMLButtonElement>('tour-start');
const tourServiceRoom = element<HTMLButtonElement>('tour-service-room');
const tourTpService = element<HTMLButtonElement>('tour-tp-service');
const tourExit = element<HTMLButtonElement>('tour-exit');
const tourReset = element<HTMLButtonElement>('tour-reset');
const tourIso = element<HTMLButtonElement>('tour-iso');
const tourDoor = element<HTMLButtonElement>('tour-door');
const tourHud = element<HTMLElement>('tour-hud');
const tourPrompt = element<HTMLElement>('tour-prompt');
const tourZone = element<HTMLElement>('tour-zone');
const tourTarget = element<HTMLElement>('tour-target');
const tourTargetName = element<HTMLElement>('tour-target-name');
const tourTargetBtn = element<HTMLButtonElement>('tour-target-btn');
const tourModal = element<HTMLElement>('tour-modal');
const tourModalTitle = element<HTMLElement>('tour-modal-title');
const tourModalBody = element<HTMLElement>('tour-modal-body');
const tourModalClose = element<HTMLButtonElement>('tour-modal-close');
const tourModalResume = element<HTMLButtonElement>('tour-modal-resume');
const isTouchDevice = window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
if (isTouchDevice) document.body.classList.add('touch-device');

function onTourState(active: boolean, locked: boolean) {
  tourStart.hidden = active;
  tourServiceRoom.hidden = active;
  tourStart.setAttribute('aria-pressed', String(active));
  element('iso').setAttribute('aria-pressed', String(!active && !rackView));
  element('top').setAttribute('aria-pressed', 'false');
  tourHud.hidden = !active;
  tourPrompt.hidden = !active || locked || !tourModal.hidden || isTouchDevice;
  document.body.classList.toggle('tour-active', active);
  if (active) setMobileSheet(false);
  if (!active) {
    tourTarget.hidden = true;
    tourModal.hidden = true;
  }
  const hint = document.querySelector('.view-hint');
  if (hint) {
    hint.textContent = active
      ? (isTouchDevice
        ? 'Arrastra para mirar · Usa las flechas para caminar · Toca un cable o equipo'
        : (locked
          ? 'W/A/S/D: Moverse · Shift: Correr · Mouse: Mirar · E: Puerta técnica · F: Ficha · Esc: Liberar cursor'
          : 'Cursor liberado · Haz clic en la pantalla para reanudar o usa los botones superiores'))
      : (isTouchDevice
        ? '1 dedo: orbitar · 2 dedos: zoom · Toca un cable o equipo'
        : (rackView ? 'Selecciona un equipo o un puerto · Rueda para acercar' : 'Arrastra para orbitar · Rueda para acercar'));
  }
}

function onDoorState(open: boolean) {
  tourDoor.textContent = `Puerta técnica: ${open ? 'Abierta' : 'Cerrada'}`;
}

function onZoneState(zone: string) {
  tourZone.textContent = `Zona: ${zone}`;
}

function onInspectTarget(target: string | null) {
  if (target) {
    tourTarget.hidden = false;
    tourTargetName.textContent = `Al frente: ${target}`;
  } else {
    tourTarget.hidden = true;
  }
}

function serviceRoomExtraFicha(id: string): { name: string; fields: [string, string][] } | undefined {
  if (id === 'TE-01') {
    return {
      name: 'Tablero eléctrico principal',
      fields: [
        ['Ubicación en maqueta (1:20)', 'Pared trasera del cuarto de servicio, a 2.3 cm de la pared izquierda del cuarto y a 4.5 cm de altura.'],
        ['Tamaño en maqueta', '2.8 cm de ancho × 4.5 cm de alto × 0.8 cm de fondo (56 × 90 × 16 cm reales).'],
        ['Pastillas visibles', '8 pastillas 1P (CE-01..CE-08) + 3 pastillas 2P 220V (CE-09..11 en verde agua para aires HVAC).'],
        ['Tierra física y PE-UPS', 'Cable verde hacia el piso + toma dedicada PE-UPS justo debajo a 2.2 cm del piso.'],
        ['Salida eléctrica', 'Sale por pasamuros naranja en el muro izquierdo del cuarto (a 2.2 cm del muro trasero), separado del Cat6.'],
      ],
    };
  }
  if (id === 'UPS-01') {
    return {
      name: 'No-Break / Respaldo de energía (2000VA)',
      fields: [
        ['Ubicación en maqueta (1:20)', 'Sobre el piso, entre el muro izquierdo y el Rack (a 2.2 cm del muro izquierdo, 5.2 cm del trasero).'],
        ['Tamaño en maqueta', '1.9 cm ancho × 2.2 cm fondo × 2.3 cm alto (38 × 44 × 46 cm reales).'],
        ['Entrada eléctrica', 'Se enchufa a la toma dedicada PE-UPS (circuito CE-07 desde TE-01).'],
        ['4 salidas respaldadas', '4 cables negros curvos hacia SW-01, RTR-01, ONT-01 y servidor SRV-01.'],
      ],
    };
  }
  if (id === 'HVAC-03') {
    return {
      name: 'Minisplit Inverter 12,000 BTU/h (Cuarto de servicio)',
      fields: [
        ['Ubicación en maqueta (1:20)', 'Muro derecho interior del cuarto de servicio, centrado a 10.0 cm del fondo y 10.8 cm de altura.'],
        ['Condensadora exterior', 'CX-03 montada afuera del muro derecho sobre el margen perimetral de 3 cm.'],
        ['Alimentación y tuberías', 'Circuito 220V CE-11 desde TE-01 + 2 tuberías (refrigerante y drenaje) atravesando el muro.'],
      ],
    };
  }
  return undefined;
}

function openTourModal(id: string) {
  if (!id) return;
  selectEquipment(id);
  const ficha = serviceRoomExtraFicha(id) ?? equipmentFicha(activeNetwork(), id);
  if (!ficha) return;
  viewer?.unlockPointer();
  tourModalTitle.textContent = `${id} · ${ficha.name}`;
  tourModalBody.replaceChildren();
  const dl = document.createElement('dl');
  for (const [name, value] of ficha.fields) {
    const term = document.createElement('dt');
    term.textContent = name;
    const detail = document.createElement('dd');
    detail.textContent = value;
    dl.append(term, detail);
  }
  tourModalBody.append(dl);
  tourModal.hidden = false;
  tourPrompt.hidden = true;
}

function closeTourModal(resumeTour = true) {
  tourModal.hidden = true;
  if (resumeTour && viewer?.isTourActive()) {
    viewer.requestPointerLock();
  }
}

const cableBanner = element('cable-banner');
const cableBannerBadge = element('cable-banner-badge');
const cableBannerTitle = element('cable-banner-title');
const cableBannerRoute = element('cable-banner-route');
const cableBannerDetail = element('cable-banner-detail');
const cableBannerClose = element<HTMLButtonElement>('cable-banner-close');

function onCableSelect(info: import('./maquette56-extras.ts').CableInfo | null) {
  if (!info) {
    cableBanner.hidden = true;
    finalPanelUI?.showCable(null);
    return;
  }
  cableBannerBadge.textContent = info.category;
  cableBannerTitle.textContent = info.title;
  cableBannerRoute.textContent = `Recorrido: ${info.route}`;
  cableBannerDetail.textContent = info.detail;
  cableBanner.hidden = false;
  finalPanelUI?.showCable(info);
}

cableBannerClose.addEventListener('click', e => {
  e.stopPropagation();
  viewer?.selectCable(null);
});

let viewer: ReturnType<typeof createViewer> | undefined;
try {
  viewer = createViewer(
    element('viewport'),
    element('labels'),
    id => {
      passage.value = id;
      showInspection();
    },
    selectEquipment,
    (active, locked) => onTourState(active, locked),
    open => onDoorState(open),
    zone => onZoneState(zone),
    target => onInspectTarget(target),
    targetId => openTourModal(targetId),
    onCableSelect,
  );
} catch (error) {
  element('renderer-error').hidden = false;
  console.error(error);
}

let model = createModel(defaultLayout, 'occupied');
let inspection = inspect(model);
const maquette = buildMaquette(model, network);
const infrastructure = buildInfrastructure(model, network);
const floorView = element<HTMLSelectElement>('floor-view');
const floorEthernet = element<HTMLInputElement>('floor-ethernet');
const floorPower = element<HTMLInputElement>('floor-power');
const floorSide = element<HTMLInputElement>('floor-side');
const floorRegisterControl = element<HTMLButtonElement>('floor-register');
let currentPhase: Parameters<NonNullable<typeof viewer>['setConstructionPhase']>[0] = null;
let hatchOpen = false;
let inferiorActive = false;
function applyFloor() {
  viewer?.showFloor(floorView.value as 'closed' | 'hidden' | 'bottom', floorEthernet.checked, floorPower.checked, floorSide.checked);
  floorRegisterControl.disabled = floorView.value !== 'closed';
  const inferior = floorView.value === 'bottom';
  if (inferior) for (const id of ['iso', 'top']) element(id).setAttribute('aria-pressed', 'false');
  else if (inferiorActive) {
    element('iso').setAttribute('aria-pressed', 'true');
  }
  inferiorActive = inferior;
}
function applyRegister() {
  floorRegisterControl.setAttribute('aria-pressed', String(hatchOpen));
  floorRegisterControl.textContent = hatchOpen ? 'Cerrar registro superior' : 'Abrir registro superior';
  viewer?.setConstructionPhase(currentPhase, hatchOpen);
}
function focusConstruction(point: { x: number; y: number; z: number }, face: number, station?: string) {
  guide.close();
  floorView.value = 'closed';
  applyFloor();
  viewer?.focusMaquette(point, face, station);
  for (const id of ['iso', 'top']) element(id).setAttribute('aria-pressed', 'false');
}
for (const control of [floorView, floorEthernet, floorPower, floorSide]) control.addEventListener('change', applyFloor);
floorRegisterControl.addEventListener('click', () => {
  hatchOpen = !hatchOpen;
  guide.reflectRegister(hatchOpen);
  applyRegister();
});
element('focus-panel').addEventListener('click', () => {
  focusConstruction({ ...panel, y: panel.y + panel.h / 2 }, 1);
  selectMaterial('panel', panel.id);
});
const fabrication = fabricationUI(maquette);
const guide = constructionGuide(maquette, network,
  (phase, open) => {
    currentPhase = phase;
    hatchOpen = open;
    applyRegister();
  },
  (kind, id) => {
    guide.close();
    selectMaterial(kind, id);
  });
const materialItem = element<HTMLSelectElement>('material-item');
const modes = [element('mode-technical'), element('mode-maquette'), element('mode-infrastructure'), element('mode-final')];
type ViewerMode = 'technical' | 'maquette' | 'infrastructure' | 'final';
let viewerMode: ViewerMode = 'technical';
const infrastructureUI = inspectionUI(network, infrastructure,
  options => { if (viewerMode === 'infrastructure') viewer?.setInfrastructure(options, infrastructureUI.select); },
  view => {
    viewer?.setView(view);
    element('iso').setAttribute('aria-pressed', String(view === 'iso'));
    element('top').setAttribute('aria-pressed', 'false');
  });
const finalPanelUI = finalUI(
  networkM56,
  options => {
    if (viewerMode !== 'final') return;
    const link = networkM56.links.find(l => l.equipment === options.station);
    networkLink.value = link?.id ?? '';
    showAll = !link && options.ethernet;
    networkLayers[0].checked = options.ethernet;
    networkLayers[1].checked = options.ethernet;
    networkLayers[2].checked = false;
    equipment.value = options.station;
    equipmentLabels.checked = options.labels;
    viewer?.setFinalOptions(options);
    showNetwork();
  },
  (action, stationId) => {
    if (viewerMode !== 'final') return;
    if (action === 'station' && stationId) {
      rackView = false;
      viewer?.focusFinalStation(stationId);
      element('iso').setAttribute('aria-pressed', 'false');
      element('top').setAttribute('aria-pressed', 'false');
      showNetwork();
    } else if (action === 'rack') {
      rackView = true;
      viewer?.setView('rack');
      element('iso').setAttribute('aria-pressed', 'false');
      element('top').setAttribute('aria-pressed', 'false');
      showNetwork();
    } else {
      rackView = false;
      viewer?.setView('iso');
      element('iso').setAttribute('aria-pressed', 'true');
      element('top').setAttribute('aria-pressed', 'false');
      showNetwork();
    }
  },
  () => viewer?.selectCable(null),
);
let isMaquette = false;
let previousLayout = '';
let previousChair = '';
const itemKey = (kind: ComponentKind, id: string) => `${kind}:${id}`;
const formatQuantity = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 2 });
const measure = (n: number, unit: string) => `${formatQuantity.format(n)} ${unit}`;

for (const [kind, family] of Object.entries(families)) {
  const group = document.createElement('optgroup');
  group.label = family.name;
  group.append(...maquette.items.filter(item => item.kind === kind).map(item =>
    new Option(item.id, itemKey(item.kind, item.id))));
  materialItem.append(group);
}
materialItem.value = itemKey('desk', 'PC-01');

function selectMaterial(kind: ComponentKind, id: string) {
  materialItem.value = itemKey(kind, id);
  showMaterial();
}

function showMaterial() {
  const item = maquette.items.find(item => itemKey(item.kind, item.id) === materialItem.value);
  if (!item) return;
  const family = families[item.kind];
  const card = element('material-card');
  const title = document.createElement('h3');
  title.textContent = `${family.name} · ${item.id}`;
  const fields = document.createElement('dl');
  const projected = item.kind === 'cable' || item.kind === 'duct';
  const totals = maquette.totals(item.kind).map(m => `${m.name}: ${measure(m.net, m.unit)}`).join(' · ');
  const cuts = maquette.cuts.filter(cut => cut.kind === item.kind && cut.item === item.id);
  const partList = item.detail ? [...new Set(cuts.map(cut =>
    `${cut.name} (${measure(cut.width, 'mm')}${cut.height === undefined ? '' : ` × ${measure(cut.height, 'mm')}`})`
  ))].join(' · ') : '';
  const componentDims = item.kind === 'computer'
    ? maquette.items.filter(part => part.id === item.id && computerParts.includes(part.kind))
    : [item];
  const formatParts = (mini: boolean) => componentDims.map(part => {
    const units = mini ? 'mm' : 'm';
    const values = mini ? part.scaled ?? part.dims.map(toMM) : part.dims;
    const dimensions = values.map((n, i) => `${part.labels[i]} ${measure(n, units)}`).join(' · ');
    return componentDims.length > 1 ? `${families[part.kind].name} (${dimensions})` : dimensions;
  }).join(' · ');
  for (const [label, value] of [
    ['Material', family.material], ['Medidas del modelo', formatParts(false)],
    [projected ? 'Maqueta 1:25 · trazado visible' : 'Maqueta 1:25', formatParts(true)],
    ['Cantidad del conjunto', String(maquette.counts[item.kind])], ['Herramientas', family.tools],
    ['Fabricación', family.steps], ['Piezas', family.pattern], ['Material neto del conjunto', totals],
    ...(item.detail ? [['Función y relación', item.detail]] : []),
    ...(partList ? [['Despiece del elemento', partList]] : []),
  ]) {
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = label;
    dd.textContent = value;
    fields.append(dt, dd);
  }
  card.replaceChildren(title, fields);
  const actions = document.createElement('div');
  actions.className = 'network-actions';
  const downloadGuide = document.createElement('button');
  downloadGuide.type = 'button';
  downloadGuide.textContent = 'Descargar guía';
  downloadGuide.addEventListener('click', () => fabrication.guide(item));
  if (printableFamilies.includes(item.kind) || climatePrintableFamilies.includes(item.kind)) {
    const template = document.createElement('button');
    template.type = 'button';
    template.textContent = 'Generar plantilla';
    template.addEventListener('click', () => fabrication.template(item));
    actions.append(template);
  }
  actions.append(downloadGuide);
  const service = infrastructure.services.find(row => row.labels.box === item.id || row.labels.power === item.id ||
    row.labels.jack === item.id || row.id === item.id);
  if (service || item.kind === 'panel') {
    const focus = document.createElement('button');
    focus.type = 'button';
    focus.textContent = item.kind === 'panel' ? 'Acercar tablero' : 'Acercar conexiones del puesto';
    focus.addEventListener('click', () => {
      if (service) {
        focusConstruction({ ...service.plate, y: service.plate.y + 0.07 }, service.face, service.id);
        selectMaterial('serviceBox', service.labels.box);
      } else focusConstruction({ ...panel, y: panel.y + panel.h / 2 }, 1);
    });
    actions.append(focus);
  }
  if (item.kind === 'minisplit' || item.kind === 'condenser') {
    const kind = item.kind;
    const key = item.id.split('-')[1];
    const perUnit = document.createElement('p');
    perUnit.className = 'muted';
    perUnit.textContent = 'Material neto de esta unidad · ' +
      maquette.totals(kind, false, item.id).map(row => `${row.name}: ${measure(row.net, row.unit)}`).join(' · ');
    card.append(perUnit);
    for (const [mode, label] of [[kind, 'Acercar equipo'], ['pair', 'Ver par y tuberías']] as const) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', () => {
        guide.close();
        floorView.value = 'closed';
        applyFloor();
        viewer?.focusClimate(key, mode);
        for (const id of ['iso', 'top']) element(id).setAttribute('aria-pressed', 'false');
      });
      actions.append(button);
    }
  }
  if (computerParts.includes(item.kind)) {
    const computer = document.createElement('button');
    computer.type = 'button';
    computer.textContent = 'Ver computadora completa';
    computer.addEventListener('click', () => selectMaterial('computer', item.id));
    actions.append(computer);
  }
  card.append(actions);
}

function showMaterialsInventory() {
  const table = document.createElement('table');
  const header = table.createTHead().insertRow();
  for (const text of ['Material', 'Neto', 'Con margen']) {
    const th = document.createElement('th');
    th.textContent = text;
    header.append(th);
  }
  const body = table.createTBody();
  const totals = maquette.totals();
  for (const row of totals) {
    const tr = body.insertRow();
    for (const value of [row.name, measure(row.net, row.unit), measure(row.gross, row.unit)]) {
      tr.insertCell().textContent = value;
    }
  }
  const counts = document.createElement('p');
  counts.className = 'muted';
  const foam = totals.find(m => m.id === 'foam')!;
  const channel = totals.find(m => m.id === 'channel')!;
  counts.textContent = `${maquette.counts.monitor} monitores · ${maquette.counts.desk} escritorios cliente · ${maquette.counts.counter} mostrador · ` +
    `${maquette.counts.chair} sillas · ${maquette.counts.tower} gabinetes · ${maquette.counts.mouse} mouse · ${totals.find(m => m.id === 'cardstock')!.pieces} recortes de cartulina · ` +
    `${maquette.counts.duct} tiras de canaleta (${measure(channel.linearNet!, 'm')}). Cartón pluma: ${measure(foam.base - foam.net, 'cm²')} de vanos ` +
    `se añaden al neto para cortar paños completos. El 15 % se aplica sobre ${measure(foam.base, 'cm²')}. ` +
    `${maquette.counts.serviceBox} cajas · ${maquette.counts.jack} RJ45 · ${maquette.counts.socket} tomas decorativas (incluye UPS) · ` +
    `${maquette.counts.powerDuct} tiras eléctricas · ${totals.find(m => m.id === 'labels')!.pieces} recortes para placas, símbolos y circuitos.`;
  element('material-totals').replaceChildren(table, counts);
}

function setMode(next: ViewerMode) {
  if (next === viewerMode) return;
  const wasTechnical = viewerMode === 'technical';
  const enabled = next === 'maquette' || next === 'infrastructure';
  const isFinal = next === 'final';
  viewer?.exitTour();
  viewer?.setInfrastructure(null);
  if (!isFinal) viewer?.setFinalOptions(null);
  guide.close();
  if (wasTechnical) {
    previousLayout = layout.value;
    previousChair = chair.value;
  }
  viewerMode = next;
  isMaquette = enabled;
  if (enabled) {
    layout.value = defaultLayout;
    chair.value = 'occupied';
    floorView.value = 'closed';
    hatchOpen = false;
  } else if (isFinal) {
    layout.value = 'maquette56x71';
    chair.value = 'occupied';
  } else {
    layout.value = previousLayout || defaultLayout;
    chair.value = previousChair || 'occupied';
  }
  document.body.classList.toggle('maquette-mode', next === 'maquette');
  document.body.classList.toggle('infrastructure-mode', next === 'infrastructure');
  document.body.classList.toggle('final-mode', isFinal);
  element('maquette-panel').hidden = next !== 'maquette';
  element('infrastructure-panel').hidden = next !== 'infrastructure';
  element('final-panel').hidden = !isFinal;
  document.querySelector('.inspector')!.setAttribute('aria-labelledby',
    next === 'maquette' ? 'maquette-title'
      : next === 'infrastructure' ? 'infrastructure-title'
      : isFinal ? 'final-title' : 'inspector-title');
  tourStart.hidden = enabled;
  tourServiceRoom.hidden = enabled;
  for (const [index, button] of modes.entries()) {
    const activeTab = index === ['technical', 'maquette', 'infrastructure', 'final'].indexOf(next);
    button.setAttribute('aria-pressed', String(activeTab));
    if (activeTab && window.innerWidth <= 760) {
      button.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
  }
  updateMobileSheetLabel(next);
  viewer?.setMaquette(enabled, selectMaterial);
  viewer?.setView('iso');
  element('iso').setAttribute('aria-pressed', 'true');
  element('top').setAttribute('aria-pressed', 'false');
  if (enabled) { applyFloor(); applyRegister(); }
  viewer?.layers(!enabled && !isFinal && dimensions.checked, !enabled && !isFinal && circulation.checked);
  showMaterial();
  updateModel();
  if (next === 'infrastructure') infrastructureUI.refresh();
  if (isFinal) finalPanelUI.refresh();
  if (enabled || isFinal) document.querySelector('.view-hint')!.textContent = isFinal
    ? (isTouchDevice
      ? 'Toca cualquier cable o equipo para ver su recorrido · Abre «Controles» abajo.'
      : 'Selecciona una computadora o pulsa «Acercar conexiones del puesto» para ver enchufes RJ45 y luz.')
    : next === 'infrastructure'
      ? 'Selecciona una computadora para seguir Ethernet y electricidad.'
      : 'Selecciona una pieza para ver sus materiales.';
}

modes[0].addEventListener('click', () => setMode('technical'));
modes[1].addEventListener('click', () => setMode('maquette'));
modes[2].addEventListener('click', () => setMode('infrastructure'));
modes[3].addEventListener('click', () => setMode('final'));
materialItem.addEventListener('change', showMaterial);
showMaterialsInventory();
function updateHeaderStats(layoutId: LayoutId) {
  const stats = document.querySelector('.header-stats');
  if (!stats) return;
  const spans = stats.querySelectorAll('span');
  if (spans.length < 3) return;
  if (layoutId === 'maquette56x71') {
    spans[0].innerHTML = '<strong>56 × 71.3 cm</strong> Base';
    spans[1].innerHTML = '<strong>25 + 1</strong> PCs';
    spans[2].innerHTML = '<strong>Estrella</strong> 48p';
  } else {
    spans[0].innerHTML = '<strong>10 × 10 m</strong> Local';
    spans[1].innerHTML = '<strong>25</strong> Clientes';
    spans[2].innerHTML = '<strong>1:25</strong> Maqueta';
  }
}

function updateModel() {
  const currentLayout = layout.value as LayoutId;
  if (currentLayout === 'maquette56x71' && lastLayout !== 'maquette56x71') {
    showAll = true;
    networkLink.value = '';
    networkLayers[0].checked = true;
    networkLayers[1].checked = true;
    equipmentLabels.checked = true;
  }
  lastLayout = currentLayout;
  updateHeaderStats(currentLayout);
  model = createModel(currentLayout, chair.value as ChairState);
  inspection = inspect(model);
  const defaultPassage = currentLayout === 'maquette56x71' ? 'right-aisle' : 'center-aisle';
  const activePassage = passage.value || defaultPassage;
  const activeTarget = destination.value || inspection.mainRoute.id;
  selectOptions(passage, inspection.passages.map(p => [p.id, p.label]));
  selectOptions(destination, [inspection.mainRoute, ...inspection.targets].map(t => [
    t.id, `${t.id} · ${meters(t.width)}${t.width + 1e-8 < study.width ? ' (paso estrecho)' : ''}`,
  ]));
  passage.value = inspection.passages.some(p => p.id === activePassage)
    ? activePassage
    : inspection.passages.some(p => p.id === defaultPassage) ? defaultPassage : 'P1';
  destination.value = activeTarget;
  element('layout-note').textContent = model.layout.note;
  element('chair-note').textContent = `La envolvente sobresale ${meters(model.layout.projection[model.chairState])} desde la mesa. ` +
    'Al separar la silla para entrar o levantarse, ocupa más pasillo.';
  showInspection();
  showEquipment();
}

function showNetwork() {
  const net = activeNetwork();
  const enabled = isNetworkEnabled();
  const [ducts, cables, outlets] = networkLayers.map(input => input.checked);
  const link = net.links.find(item => item.id === networkLink.value);
  element<HTMLFieldSetElement>('network-controls').disabled = !enabled;
  element('network-note').textContent = !enabled
    ? 'Los recorridos se calcularon para A2 y M2 (56 × 71.3 cm). Selecciona una de ellas para inspeccionarlos.'
    : layout.value === 'maquette56x71'
      ? 'Topología en estrella (26 enlaces Cat6 azul a PP-01/SW-01 de 48p) separada del cableado eléctrico naranja (TE-01 · CE-01 a CE-07) y 3 equipos HVAC.'
      : 'Azul grisáceo: proyección de canalización bajo piso. Azul: Cat6. Las subidas se muestran en cada mueble.';
  allButton.setAttribute('aria-pressed', String(showAll));
  element('network-reading').textContent = !enabled ? '' : link
    ? `${link.id} · ${meters(link.total)} estimados`
    : showAll ? '26 enlaces · topología en estrella (tramos agrupados)' : '';
  element('network-detail').textContent = enabled && link
    ? `${link.panelPort} → ${link.outlet} → ${link.equipment}. ${meters(link.horizontal)} horizontales + ${meters(link.vertical)} verticales + ${meters(link.reserve)} de reserva.`
    : '';
  viewer?.showNetwork(net, { enabled, ducts: isMaquette || ducts, cables: isMaquette || cables,
    outlets: !isMaquette && outlets, showAll: isMaquette || showAll, selected: isMaquette ? undefined : link?.id,
    logical: !isMaquette && logical.checked, equipmentLabels: !isMaquette && equipmentLabels.checked,
    equipment: equipment.value, ports: !isMaquette && highlightPorts.checked
      ? activePort ?? equipmentFicha(net, equipment.value)?.ports ?? {} : {} });
}

function selectEquipment(id: string, port?: number) {
  if (viewerMode === 'final') {
    finalPanelUI.select(id);
    return;
  }
  const net = activeNetwork();
  equipment.value = id;
  activePort = port ? portPair(id, port) : undefined;
  const link = net.links.find(item => item.equipment === id);
  if (link && isNetworkEnabled()) {
    networkLink.value = link.id;
    showAll = false;
    networkLayers[1].checked = true;
  }
  if (technicalEquipment.includes(id)) networkLink.value = '';
  showEquipment();
}

function portPair(id: string, number: number): PortPair {
  if (number <= activeNetwork().links.length) return { panel: number, switch: number };
  return id === 'PP-01' ? { panel: number } : { switch: number };
}

function showEquipment() {
  const net = activeNetwork();
  const id = equipment.value;
  const card = element('equipment-card');
  const grid = element('port-grid');
  const legend = element('vlan-legend');
  card.replaceChildren();
  grid.replaceChildren();
  legend.hidden = !logical.checked;
  legend.replaceChildren();
  if (logical.checked) {
    for (const [vlanId, vlan] of Object.entries(vlans)) {
      const item = document.createElement('p');
      item.style.setProperty('--vlan-color', `#${vlan.color.toString(16).padStart(6, '0')}`);
      item.textContent = `VLAN ${vlanId} · ${vlan.name} · ${vlan.subnet} · GW ${vlan.gateway}`;
      legend.append(item);
    }
    const trunk = document.createElement('p');
    trunk.style.setProperty('--vlan-color', '#087967');
    trunk.textContent = 'Verde · troncal 802.1Q. Ámbar en las líneas · latiguillos físicos.';
    legend.append(trunk);
  }
  const ficha = equipmentFicha(net, id);
  if (ficha) {
    const title = document.createElement('h4');
    title.textContent = `${id} · ${ficha.name}`;
    const dl = document.createElement('dl');
    for (const [name, value] of ficha.fields) {
      const term = document.createElement('dt');
      term.textContent = name;
      const detail = document.createElement('dd');
      detail.textContent = value;
      dl.append(term, detail);
    }
    card.append(title, dl);
  }
  if (id === 'PP-01' || id === 'SW-01') {
    const patchPanel = id === 'PP-01';
    const { panel, sw } = portMap(net);
    const current = patchPanel ? activePort?.panel : activePort?.switch;
    const buttons = document.createElement('div');
    buttons.className = 'port-grid';
    buttons.setAttribute('aria-label', `Puertos de ${id}`);
    const notes = document.createElement('p');
    notes.id = 'port-note';
    notes.textContent = 'Selecciona un puerto para consultar su destino.';
    for (const [i, port] of sw.entries()) {
      const number = String(port.number).padStart(2, '0');
      const link = panel[i];
      const description = patchPanel
        ? link ? `${link.outlet} · ${link.equipment} · ${link.switchPort}` : 'Libre'
        : port.mode === 'reserved' ? 'Reservado · disponible'
          : `${port.equipment}${link ? ` · ${link.panelPort} · ${link.outlet}` : ''} · ${port.mode === 'trunk' ? 'Troncal' : 'Acceso'} VLAN ${port.vlans.join(', ')}`;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = number;
      button.title = description;
      button.setAttribute('aria-label', `${id}/${number} · ${description}`);
      button.setAttribute('aria-pressed', String(port.number === current));
      if (logical.checked && !patchPanel && port.mode !== 'reserved') {
        const color = port.mode === 'trunk' ? trunkColor : vlans[port.vlans[0]].color;
        button.style.setProperty('--vlan-color', `#${color.toString(16).padStart(6, '0')}`);
      }
      if (port.number === current) notes.textContent = `${id}/${number} · ${description}`;
      button.addEventListener('click', () => {
        selectEquipment(id, port.number);
        grid.querySelectorAll('button')[i].focus();
      });
      buttons.append(button);
    }
    grid.append(buttons, notes);
  }
  showNetwork();
}

equipment.addEventListener('change', () => selectEquipment(equipment.value));
for (const input of [logical, equipmentLabels, highlightPorts]) input.addEventListener('change', showEquipment);
element('rack-view').addEventListener('click', () => {
  rackView = !rackView;
  if (rackView) equipmentLabels.checked = true;
  viewer?.setView(rackView ? 'rack' : 'iso');
  element('rack-view').setAttribute('aria-pressed', String(rackView));
  element('iso').setAttribute('aria-pressed', String(!rackView));
  element('top').setAttribute('aria-pressed', 'false');
  document.querySelector('.view-hint')!.textContent = rackView
    ? 'Selecciona un equipo o un puerto · Rueda para acercar' : 'Arrastra para orbitar · Rueda para acercar';
  showNetwork();
});

for (const input of networkLayers) input.addEventListener('change', showNetwork);
networkLink.addEventListener('change', () => {
  showAll = false;
  if (networkLink.value) networkLayers[1].checked = true;
  equipment.value = activeNetwork().links.find(link => link.id === networkLink.value)?.equipment ?? '';
  activePort = undefined;
  showEquipment();
});
allButton.addEventListener('click', () => {
  showAll = true;
  networkLink.value = '';
  networkLayers[1].checked = true;
  equipment.value = '';
  activePort = undefined;
  showEquipment();
});
element('network-clear').addEventListener('click', () => {
  showAll = false;
  networkLink.value = '';
  equipment.value = '';
  activePort = undefined;
  showEquipment();
});

function check(label: string, value: string) {
  const row = document.createElement('p');
  const title = document.createElement('span');
  const result = document.createElement('strong');
  title.textContent = label;
  result.textContent = value;
  row.append(title, result);
  return row;
}

function showInspection() {
  const selected = inspection.passages.find(p => p.id === passage.value)!;
  const target = [inspection.mainRoute, ...inspection.targets].find(t => t.id === destination.value)!;
  element('width').textContent = meters(selected.width);
  const warning = selected.width < study.width - 1e-8;
  const status = element('width-status');
  status.textContent = warning ? 'Bajo el umbral de ensayo' : 'Cumple el ancho de ensayo';
  status.dataset.warning = String(warning);
  element('passage-detail').textContent = selected.detail;
  const passes = target.width + 1e-8 >= study.width;
  element('route-result').textContent = target.width
    ? `Mínimo en la mejor ruta: ${meters(target.width)}. ${passes ? 'Pasa' : 'Falla'} el ensayo de ${meters(study.width)}.`
    : 'Sin conexión por la zona de aproximación modelada.';
  element('route-pinch').textContent = target.pinch
    ? `Punto estrecho en x ${meters(target.pinch.point.x)}, z ${meters(target.pinch.point.z)} · ${target.pinch.nearby.join(' / ')}.`
    : '';
  const clients = inspection.targets.filter(t => t.id.startsWith('PC-') && t.index >= 0).length;
  const collisions = inspection.swings.flatMap(swing => swing.hits.map(hit => `${swing.id} / ${hit}`));
  const widthFor = (id: string) => meters(inspection.targets.find(t => t.id === id)!.width);
  const deskGap = model.layoutId === 'maquette56x71'
    ? 'Mesa continua 36 cm (5 PCs)'
    : meters(minX(model.stations[1].desk) - maxX(model.stations[0].desk));
  element('checks').replaceChildren(
    check('Entre mesas contiguas', deskGap),
    check('Puestos con ruta', `${clients} / ${model.stations.length}`),
    check('Mínimo entre rutas a puestos', meters(Math.min(...inspection.targets.slice(0, model.stations.length).map(t => t.width)))),
    check('Recepción / cuarto técnico', `${widthFor('ADM-01')} / ${widthFor('Cuarto técnico')}`),
    check('Servicio del rack', widthFor('Servicio del rack')),
    check('Giro de hojas', collisions.length ? collisions.join(' · ') : 'Sin interferencias detectadas'),
    check('Solapes', inspection.overlaps.length ? inspection.overlaps.join(' · ') : 'Ninguno detectado'),
    ...(inspection.serviceHits.length ? [check('Área de servicio', inspection.serviceHits.join(' · '))] : []),
  );
  viewer?.showZones(model, inspection, selected, destination.value);
}

for (const control of [layout, chair]) control.addEventListener('change', updateModel);
for (const control of [passage, destination]) control.addEventListener('change', showInspection);
for (const input of [dimensions, circulation]) {
  input.addEventListener('change', () => viewer?.layers(dimensions.checked, circulation.checked));
}
for (const view of ['iso', 'top'] as const) {
  element(view).addEventListener('click', () => {
    rackView = false;
    element('rack-view').setAttribute('aria-pressed', 'false');
    if (viewerMode === 'final') finalPanelUI.resetFocus();
    if (isMaquette && floorView.value === 'bottom') {
      floorView.value = 'hidden';
      applyFloor();
    }
    viewer?.setView(view);
    element('iso').setAttribute('aria-pressed', String(view === 'iso'));
    element('top').setAttribute('aria-pressed', String(view === 'top'));
    document.querySelector('.view-hint')!.textContent = view === 'iso'
      ? (viewerMode === 'final' ? 'Selecciona una computadora o pulsa «Acercar conexiones del puesto» para ver enchufes RJ45 y luz.' : 'Arrastra para orbitar · Rueda para acercar')
      : viewerMode === 'final' ? 'Vista superior de Versión final · Rueda para acercar' : viewerMode === 'infrastructure' ? 'Selecciona una computadora para seguir sus conexiones.' : isMaquette ? 'Selecciona una pieza para ver sus materiales.' : 'Clic en un pasillo para medir · Rueda para acercar';
    showNetwork();
  });
}
element('center').addEventListener('click', () => viewer?.center());
element('in').addEventListener('click', () => viewer?.zoom(1.2));
element('out').addEventListener('click', () => viewer?.zoom(1 / 1.2));

function enterServiceRoom360() {
  rackView = false;
  element('rack-view').setAttribute('aria-pressed', 'false');
  closeTourModal(false);
  setMobileSheet(false);
  viewer?.teleportToServiceRoom();
}

tourStart.addEventListener('click', () => {
  rackView = false;
  element('rack-view').setAttribute('aria-pressed', 'false');
  viewer?.startTour();
});
tourServiceRoom.addEventListener('click', enterServiceRoom360);
tourTpService.addEventListener('click', enterServiceRoom360);
element('final-teleport-service').addEventListener('click', enterServiceRoom360);
tourExit.addEventListener('click', () => {
  closeTourModal(false);
  viewer?.exitTour();
});
tourReset.addEventListener('click', () => {
  closeTourModal(false);
  viewer?.resetTourPosition();
});
tourIso.addEventListener('click', () => {
  closeTourModal(false);
  viewer?.exitTour();
});
tourDoor.addEventListener('click', () => {
  viewer?.toggleTechDoor();
});
tourTargetBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const target = viewer?.getCurrentLookTarget();
  if (target) openTourModal(target);
});
tourModalClose.addEventListener('click', () => closeTourModal(false));
tourModalResume.addEventListener('click', () => closeTourModal(true));

window.addEventListener('keydown', (e) => {
  if (!tourModal.hidden && (e.code === 'Escape' || e.code === 'KeyF')) {
    e.preventDefault();
    closeTourModal(true);
  }
});
element('criteria').textContent =
  `El visor busca la ruta que admite el cuadrado más ancho en una malla de ${study.grid * 100} cm. ` +
  `Se cuentan los puestos que alcanzan ${meters(study.width)}. Las puertas se prueban abiertas a 90°. ` +
  'El marcador indica un punto de anchura mínima. Las coordenadas parten de la esquina exterior posterior izquierda, con z hacia la entrada. El ancho de ensayo sirve para comparar la geometría.';

const mobileSheetToggle = element<HTMLButtonElement>('mobile-sheet-toggle');
const mobileSheetLabel = element<HTMLElement>('mobile-sheet-label');
const mobileSheetChevron = element<HTMLElement>('mobile-sheet-chevron');
let mobileSheetOpen = false;

function setMobileSheet(open: boolean) {
  mobileSheetOpen = open;
  document.body.classList.toggle('mobile-sheet-open', open);
  mobileSheetToggle.setAttribute('aria-expanded', String(open));
  mobileSheetChevron.textContent = open ? 'Ocultar ▼' : 'Abrir ▲';
}

function updateMobileSheetLabel(mode: 'technical' | 'maquette' | 'infrastructure' | 'final') {
  const names = {
    technical: 'Controles · Modelo técnico',
    maquette: 'Controles · Maqueta y materiales',
    infrastructure: 'Controles · Infraestructura oculta',
    final: 'Controles · Versión final',
  };
  mobileSheetLabel.textContent = names[mode];
}

mobileSheetToggle.addEventListener('click', () => setMobileSheet(!mobileSheetOpen));

for (const id of ['final-focus-station', 'final-focus-rack', 'final-reset', 'rack-view', 'infrastructure-bottom', 'infrastructure-reset']) {
  document.getElementById(id)?.addEventListener('click', () => {
    if (window.innerWidth <= 760) setMobileSheet(false);
  });
}

for (const btn of document.querySelectorAll<HTMLButtonElement>('#tour-touch-pad .touch-dpad-btn')) {
  const dir = btn.dataset.move as 'forward' | 'backward' | 'left' | 'right' | undefined;
  if (!dir) continue;
  const startMove = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
    btn.classList.add('active');
    viewer?.setTouchMove(dir, true);
  };
  const stopMove = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
    btn.classList.remove('active');
    viewer?.setTouchMove(dir, false);
  };
  btn.addEventListener('pointerdown', startMove);
  btn.addEventListener('pointerup', stopMove);
  btn.addEventListener('pointercancel', stopMove);
  btn.addEventListener('pointerleave', stopMove);
  btn.addEventListener('contextmenu', e => e.preventDefault());
}

if (isTouchDevice) {
  const hint = document.querySelector('.view-hint');
  if (hint) hint.textContent = '1 dedo: orbitar · 2 dedos: zoom · Toca un cable o equipo';
}

updateModel();

const requestedMode = new URLSearchParams(window.location.search).get('modo') || window.location.hash.replace(/^#/, '');
if (requestedMode === 'final' || requestedMode === 'maquette' || requestedMode === 'infrastructure') {
  setMode(requestedMode);
}

