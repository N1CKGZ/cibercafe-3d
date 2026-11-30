import { createModel } from './model.ts';
import type { Network } from './network.ts';
import { equipmentFicha, vlans } from './network-design.ts';
import { m56ClimatePairs, m56StationConnections } from './maquette56-extras.ts';
import type { CableInfo } from './maquette56-extras.ts';

export type FinalOptions = {
  station: string;
  ethernet: boolean;
  electricity: boolean;
  connectors: boolean;
  climate: boolean;
  transparentFloor: boolean;
  labels: boolean;
  focusStation: string | null;
};

export function defaultFinalOptions(): FinalOptions {
  return {
    station: '',
    ethernet: true,
    electricity: true,
    connectors: true,
    climate: true,
    transparentFloor: false,
    labels: true,
    focusStation: null,
  };
}

export function finalUI(
  network: Network,
  onChange: (options: FinalOptions) => void,
  onAction: (action: 'station' | 'rack' | 'reset', stationId?: string) => void,
  onClearCable?: () => void,
) {
  const model = createModel('maquette56x71', 'occupied');
  const connections = m56StationConnections(model, network);
  const panel = document.getElementById('final-panel')!;
  const select = panel.querySelector<HTMLSelectElement>('#final-station')!;
  const card = panel.querySelector<HTMLElement>('#final-card')!;
  const focusBtn = panel.querySelector<HTMLButtonElement>('#final-focus-station')!;
  const rackBtn = panel.querySelector<HTMLButtonElement>('#final-focus-rack')!;
  const resetBtn = panel.querySelector<HTMLButtonElement>('#final-reset')!;

  const checkboxes = {
    ethernet: panel.querySelector<HTMLInputElement>('#final-ethernet')!,
    electricity: panel.querySelector<HTMLInputElement>('#final-electricity')!,
    connectors: panel.querySelector<HTMLInputElement>('#final-connectors')!,
    climate: panel.querySelector<HTMLInputElement>('#final-climate')!,
    transparentFloor: panel.querySelector<HTMLInputElement>('#final-floor-transparent')!,
    labels: panel.querySelector<HTMLInputElement>('#final-labels')!,
  };

  let options = defaultFinalOptions();
  let activeCable: CableInfo | null = null;

  // Populate equipment & station selector
  const optGroup = (label: string, entries: [string, string][]) => {
    const group = document.createElement('optgroup');
    group.label = label;
    group.append(...entries.map(([value, text]) => new Option(text, value)));
    return group;
  };
  select.replaceChildren(
    new Option('Mostrar todo el local (56 × 71.3 cm)', ''),
    optGroup('Estaciones con caja de conectores (26)', connections.map(c =>
      [c.id, `${c.id} · ${c.jackId} + ${c.powerId} (${c.circuit})`])),
    optGroup('Cuarto de servicio (10.5 × 17 cm)', [
      ['RACK-01', 'RACK-01 · Gabinete de red'],
      ['PP-01', 'PP-01 · Patch panel 48 puertos'],
      ['SW-01', 'SW-01 · Switch 48 puertos (Estrella)'],
      ['RTR-01', 'RTR-01 · Router / Firewall'],
      ['ONT-01', 'ONT-01 · Módem / ONT del ISP'],
      ['SRV-01', 'SRV-01 · Servidor local'],
      ['UPS-01', 'UPS-01 · Respaldo de energía'],
      ['TE-01', 'TE-01 · Tablero eléctrico principal'],
    ]),
    optGroup('Climatización (3 pares HVAC)', m56ClimatePairs.map(p =>
      [`HVAC-${p.key}`, `HVAC-${p.key} / CX-${p.key} · ${p.btu.toLocaleString('es-MX')} BTU`])),
  );

  function renderCard() {
    const h3 = document.createElement('h3');
    const dl = document.createElement('dl');
    const add = (rows: [string, string][]) => {
      for (const [k, v] of rows) {
        const dt = document.createElement('dt');
        const dd = document.createElement('dd');
        dt.textContent = k;
        dd.textContent = v;
        dl.append(dt, dd);
      }
    };

    if (activeCable) {
      h3.textContent = activeCable.title;
      add([
        ['Tipo de cable', activeCable.category],
        ['Recorrido completo resaltado', activeCable.route],
        ['Detalle técnico', activeCable.detail],
      ]);
      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.textContent = 'Quitar resaltado de cable';
      clearBtn.addEventListener('click', () => onClearCable?.());
      card.replaceChildren(h3, dl, clearBtn);
      return;
    }

    const id = options.station;
    const conn = connections.find(c => c.id === id);
    if (conn) {
      const link = network.links.find(l => l.equipment === conn.id)!;
      const vlan = conn.id === 'ADM-01' ? 20 : 10;
      h3.textContent = `${conn.id} · Caja bajo mesa ${conn.boxId}`;
      add([
        ['¿Se conecta directo al piso?', `No. Debajo de la mesa lleva la caja ${conn.boxId} fijada con soporte al tablero.`],
        ['Conector Ethernet (RJ45)', `Jack ${conn.jackId} (azul) en la caja ${conn.boxId}. El gabinete se enchufa aquí con un latiguillo azul corto.`],
        ['Ruta en estrella (Cat6)', `${conn.jackId} → Cat6 fijo en canaleta azul → ${conn.panelPort} → puente frontal → ${conn.switchPort} (${link.total.toFixed(2)} m c/reserva).`],
        ['VLAN / Red lógica', `VLAN ${vlan} (${vlans[vlan].name}) · ${vlans[vlan].subnet}`],
        ['Enchufe eléctrico (Luz)', `Contacto dúplex ${conn.powerId} (naranja) en la misma caja, separado del RJ45. Alimentado por ${conn.circuit} desde TE-01.`],
        ['¿Qué se enchufa a la luz?', '2 cables negros: toma superior → Gabinete (CPU), toma inferior → Monitor.'],
        ['Teclado, mouse y video', 'Se conectan directo a la parte trasera del Gabinete (cables grises), nunca al piso ni al muro.'],
      ]);
      card.replaceChildren(h3, dl);
      return;
    }

    if (id === 'TE-01') {
      h3.textContent = 'TE-01 · Tablero eléctrico principal';
      add([
        ['Ubicación', 'Pared posterior del cuarto de servicio, separado del RACK-01 para evitar interferencia.'],
        ['Circuitos de PCs', 'CE-01 a CE-05 (1 circuito por mesa de 5 PCs) y CE-06 (Recepción ADM-01).'],
        ['Circuito de respaldo', 'CE-07 exclusivo hacia la toma dedicada PE-UPS que alimenta al UPS-01.'],
        ['Alumbrado y aires', 'CE-08 alumbrado general · CE-09 a CE-11 circuitos 220V dedicados para HVAC-01..03.'],
        ['Separación de ductos', 'Viaja en canaleta naranja paralela y separada de los cables Ethernet (norma TIA/EIA-568).'],
      ]);
      card.replaceChildren(h3, dl);
      return;
    }

    if (id === 'UPS-01') {
      h3.textContent = 'UPS-01 · Respaldo de energía (No-Break)';
      add([
        ['Entrada eléctrica', 'Conectado a la toma dedicada PE-UPS del circuito CE-07 (desde TE-01).'],
        ['Equipos que respalda', '4 cables de salida hacia SW-01, RTR-01, ONT-01 y SRV-01 (PP-01 es pasivo y no usa luz).'],
        ['Función', 'Evita caídas del servidor, pérdida de sesiones y daños por apagones o variaciones de voltaje.'],
      ]);
      card.replaceChildren(h3, dl);
      return;
    }

    const hvac = m56ClimatePairs.find(p => `HVAC-${p.key}` === id);
    if (hvac) {
      h3.textContent = `HVAC-${hvac.key} + CX-${hvac.key} · ${hvac.btu.toLocaleString('es-MX')} BTU/h`;
      add([
        ['Zona que climatiza', hvac.zone],
        ['Unidad exterior', `Condensadora CX-${hvac.key} montada sobre el margen exterior de 3 cm (muro ${hvac.wall}).`],
        ['Conexión', '2 tuberías (refrigerante y drenaje) atravesando paño sólido del muro.'],
        ['Alimentación', `${hvac.circuit} directo desde TE-01.`],
      ]);
      card.replaceChildren(h3, dl);
      return;
    }

    const ficha = id ? equipmentFicha(network, id) : undefined;
    if (ficha) {
      h3.textContent = `${id} · ${ficha.name}`;
      add(ficha.fields);
      if (id === 'RACK-01') {
        add([
          ['Cuarto de servicio (maqueta 1:20)', '10.5 cm de ancho × 17.0 cm de fondo × 13.0 cm de altura (esquina trasera derecha).'],
          ['Puerta técnica', '4.5 cm de ancho × 10.5 cm de alto en la pared frontal del cuarto (abre hacia adentro).'],
          ['Rack y equipos (medidas en cm)', 'Gabinete 3.5 × 3.5 × 5.5 cm en la esquina derecha trasera. De arriba a abajo: SRV-01 (arriba), PP-01 (48p), SW-01 (48p), RTR-01, ONT-01.'],
          ['TE-01 y UPS-01 (en cm)', 'Tablero TE-01 (2.8 × 4.5 cm) en pared trasera izquierda con 11 pastillas + toma PE-UPS debajo + UPS-01 (1.9 × 2.2 × 2.3 cm) en el piso.'],
          ['Pasamuros separados', 'En el muro izquierdo del cuarto: ranura NARANJA (luz) a 2.2 cm del fondo y ranura AZUL (Cat6) a 7.4 cm del fondo.'],
          ['Climatización HVAC-03', 'Minisplit 12k BTU en el muro derecho a 10.0 cm del fondo y 10.8 cm de altura + condensadora CX-03 afuera (margen 3 cm).'],
        ]);
      }
      if (id === 'SW-01') {
        add([['Rol en la topología', 'Nodo central de la topología en estrella: cada una de las 26 PCs + SRV-01 + RTR-01 tiene su puerto dedicado.']]);
      }
      card.replaceChildren(h3, dl);
      return;
    }

    h3.textContent = 'Cómo se conecta cada computadora';
    add([
      ['Haz clic en cualquier cable', 'Al tocar cualquier cable (Ethernet, luz, video, teclado, mouse, UPS o HVAC) se ilumina TODO su recorrido de inicio a fin y te indica qué es.'],
      ['No van directo al piso', 'Cada puesto (PC-01 a PC-25 y ADM-01) tiene su propia caja de servicio CS-* fijada debajo de la mesa.'],
      ['Ethernet (Estrella)', 'El gabinete se enchufa con latiguillo azul al Jack RJ45 (TR-01 a TR-26). De ahí el Cat6 baja al ducto azul y llega individualmente a PP-01 y SW-01 (48 puertos).'],
      ['Luz eléctrica', 'En la misma caja hay un enchufe dúplex (PE-*) alimentado desde TE-01 en canaleta naranja separada. Ahí se conectan 2 cables negros: gabinete y monitor.'],
      ['Periféricos y video', 'Teclado, mouse y cable de video del monitor van directo al gabinete (cables grises curvos detrás de la mesa).'],
    ]);
    card.replaceChildren(h3, dl);
  }

  function syncControls() {
    select.value = options.station;
    for (const [key, input] of Object.entries(checkboxes)) {
      input.checked = options[key as keyof typeof checkboxes];
    }
    renderCard();
  }

  function emit() {
    renderCard();
    onChange({ ...options });
  }

  select.addEventListener('change', () => {
    activeCable = null;
    options = {
      ...options,
      station: select.value,
      focusStation: options.focusStation && connections.some(c => c.id === select.value) ? select.value : null,
    };
    emit();
    if (options.focusStation) onAction('station', options.focusStation);
  });

  for (const [key, input] of Object.entries(checkboxes)) {
    input.addEventListener('change', () => {
      options = { ...options, [key]: input.checked };
      emit();
    });
  }

  focusBtn.addEventListener('click', () => {
    const targetId = connections.some(c => c.id === options.station) ? options.station : 'PC-01';
    options = { ...options, station: targetId, connectors: true, ethernet: true, electricity: true, focusStation: targetId };
    syncControls();
    onChange({ ...options });
    onAction('station', targetId);
  });

  rackBtn.addEventListener('click', () => {
    activeCable = null;
    options = { ...options, station: 'RACK-01', focusStation: null };
    syncControls();
    onChange({ ...options });
    onAction('rack');
  });

  resetBtn.addEventListener('click', () => {
    activeCable = null;
    options = defaultFinalOptions();
    syncControls();
    onChange({ ...options });
    onAction('reset');
  });

  syncControls();

  return {
    getOptions: () => ({ ...options }),
    select(id: string) {
      activeCable = null;
      if (![...select.options].some(o => o.value === id)) return;
      options = { ...options, station: id };
      syncControls();
      onChange({ ...options });
    },
    showCable(info: CableInfo | null) {
      activeCable = info;
      renderCard();
    },
    refresh() {
      syncControls();
      onChange({ ...options });
    },
    resetFocus() {
      if (!options.focusStation) return;
      options = { ...options, focusStation: null };
      onChange({ ...options });
    },
  };
}
