import type { BusEvent, EventSource, Level, Node, NodeState, World } from './model'

export const MAX_BUS = 5000
/** Janela em que um evento segura o LED do cartão. */
export const LED_WINDOW_SEC = 60

export function emit(bus: BusEvent[], evt: BusEvent): void {
  if (bus.length >= MAX_BUS) return
  bus.push(evt)
}

/**
 * Índice incremental do bus.
 *
 * Nasceu de uma medição: varrer o bus a cada tick custava 4,5 s de CPU quando o
 * jogador loga em todos os ticks (3 000 eventos × 6 nós × 50 Hz). O bus só
 * cresce no fim, então basta consumir o que é novo — de O(eventos) por tick
 * para O(eventos novos).
 */
export interface NodeTrace {
  lastAny: BusEvent | null
  lastError: BusEvent | null
  lastWarn: BusEvent | null
}

export interface BusIndex {
  cursor: number
  nodes: Map<string, NodeTrace>
}

const EMPTY_TRACE: NodeTrace = { lastAny: null, lastError: null, lastWarn: null }

export function createBusIndex(): BusIndex {
  return { cursor: 0, nodes: new Map() }
}

export function traceOf(index: BusIndex, nodeId: string): NodeTrace {
  return index.nodes.get(nodeId) ?? EMPTY_TRACE
}

/** Consome só os eventos que chegaram desde a última chamada. */
export function indexBus(bus: BusEvent[], index: BusIndex): void {
  for (let i = index.cursor; i < bus.length; i += 1) {
    const evt = bus[i]
    if (!evt) continue
    const trace = index.nodes.get(evt.nodeId) ?? { ...EMPTY_TRACE }
    trace.lastAny = evt
    if (evt.level === 'error') trace.lastError = evt
    else if (evt.level === 'warn') trace.lastWarn = evt
    index.nodes.set(evt.nodeId, trace)
  }
  index.cursor = bus.length
}

function inWindow(evt: BusEvent | null, t: number): boolean {
  return evt !== null && t - evt.t <= LED_WINDOW_SEC
}

/** Estado do nó agora: erro na janela vence aviso, que vence silêncio. */
export function stateOfTrace(trace: NodeTrace, t: number): NodeState {
  if (inWindow(trace.lastError, t)) return 'crit'
  if (inWindow(trace.lastWarn, t)) return 'warn'
  return 'ok'
}

const truncate = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1)}…`

/** Uma linha factual por nó. Nunca adjetivo, nunca cor sem texto. */
export function statusOfTrace(node: Node, trace: NodeTrace, t: number): string {
  if (node.state === 'down') return 'sem resposta'

  // no PLC, a leitura ausente é mais informativa que a última linha do log:
  // o cartão tem que mostrar o canal quebrado, não o texto do kernel.
  if (node.kind === 'plc' && node.metrics.tempC === undefined) {
    return 'sem leitura do termopar'
  }

  const last = trace.lastAny
  if (last !== null && inWindow(last, t) && last.level !== 'info') {
    return truncate(last.msg, 44)
  }

  switch (node.kind) {
    case 'plc':
      // o cartão mostra o que o controlador relata, não a verdade física
      return `temp ${(node.metrics.tempC ?? 0).toFixed(1)} °C`
    case 'server':
    case 'db': {
      const main = node.services[0]
      return main ? `${main.name}: ${main.state}` : 'sem serviços'
    }
    case 'switch':
      return `links ${node.metrics.netIn ?? 0} Mb/s`
    case 'nas':
      return `disco ${node.metrics.disk ?? 0}%`
    case 'desktop':
      return 'sessão ativa'
    default:
      return 'ok'
  }
}

export interface EventFilter {
  unit?: string
  source?: EventSource
  limit?: number
}

/** Base do `journalctl` e do `dmesg`. Ordem cronológica, mais antigo primeiro. */
export function eventsFor(bus: BusEvent[], nodeId: string, filter: EventFilter = {}): BusEvent[] {
  const out = bus.filter(
    (e) =>
      e.nodeId === nodeId &&
      (filter.unit === undefined || e.unit === filter.unit) &&
      (filter.source === undefined || e.source === filter.source),
  )
  return filter.limit === undefined ? out : out.slice(-filter.limit)
}

/** Nível mais alto presente na janela. Usado por testes e por diagnósticos. */
export function worstLevelIn(
  bus: BusEvent[],
  nodeId: string,
  from: number,
  to: number,
): Level | null {
  let worst: Level | null = null
  for (let i = bus.length - 1; i >= 0; i -= 1) {
    const evt = bus[i]
    if (!evt) continue
    if (evt.t < from) break
    if (evt.t > to || evt.nodeId !== nodeId) continue
    if (evt.level === 'error') return 'error'
    if (evt.level === 'warn') worst = 'warn'
    else if (worst === null) worst = 'info'
  }
  return worst
}

/** Linhas de boot para o log não começar vazio. */
const BOOT: Array<[string, EventSource, string, string | undefined]> = [
  ['plc-1', 'systemd', 'Started sel1.service — controlador da linha 1', 'sel1.service'],
  ['plc-1', 'kernel', 'sel1-rtos 3.1.4 boot: thermocouple on /dev/ttyS0', undefined],
  ['hmi-1', 'systemd', 'Started hmi.service — painel do operador', 'hmi.service'],
  ['sw-1', 'kernel', 'switchd: 5 ports up, vlan 20', undefined],
  ['srv-1', 'systemd', 'Started mes.service — ordens e contagem', 'mes.service'],
  ['srv-1', 'app', 'mes: connected to db-mes:5432', 'mes.service'],
  ['db-1', 'systemd', 'Started postgresql.service — listening on 5432', 'postgresql.service'],
  ['nas-1', 'systemd', 'Started nfs-server.service — exporting /var/log', 'nfs-server.service'],
]

/** Mesmas linhas do boot inicial, para um nó que reiniciou. */
export function bootLinesFor(nodeId: string, t = 0): BusEvent[] {
  return BOOT.filter(([id]) => id === nodeId).map(([, source, msg, unit]) => ({
    t,
    nodeId,
    source,
    level: 'info',
    msg,
    unit,
  }))
}

export function seedBootEvents(world: World): void {
  for (const [nodeId, source, msg, unit] of BOOT) {
    emit(world.bus, { t: 0, nodeId, source, level: 'info', msg, unit })
  }
}
