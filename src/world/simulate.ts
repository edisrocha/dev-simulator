import { compileTick } from '../sim/compile'
import type { PlayerTick } from '../sim/compile'
import { createHal } from '../sim/hal-factory'
import { createPlant, itemPresent, readEncoder, readTemp, snapshot, stepPlant } from '../sim/plant'
import type { Plant } from '../sim/plant'
import { mulberry32 } from '../sim/prng'
import type { CheckResult, Frame, RunResult, RunStats } from '../sim/types'
import type { Scenario } from '../game/scenario'
import { evaluate } from '../game/scoring'
import {
  createBusIndex,
  emit,
  indexBus,
  seedBootEvents,
  stateOfTrace,
  statusOfTrace,
  traceOf,
} from './events'
import type { BusIndex } from './events'
import { cloneWorld, CONTROLLER_PATH, getNode, ledForState } from './model'
import type { BusEvent, NodeSnapshot, World } from './model'
import { createObservation, observePlant } from './observe'

export { CONTROLLER_PATH }

/** Cenário do F0 + o parque. A DSL de falhas entra no F1. */
export interface WorldScenario extends Scenario {
  estate: World
}

export interface WorldFrame extends Frame {
  nodes: NodeSnapshot[]
}

export interface WorldRunResult {
  crashed: string | null
  frames: WorldFrame[]
  bus: BusEvent[]
  stats: RunStats
  checks: CheckResult[]
  pass: boolean
  nodes: NodeSnapshot[]
  /** Estado final completo — é o que o terminal lê depois do turno. */
  world: World
}

const wallNow = () => performance.now()

const round1 = (n: number) => Math.round(n * 10) / 10

function syncNodes(world: World, plant: Plant, index: BusIndex, dt: number): void {
  const plc = getNode(world, 'plc-1')
  // aquilo que o controlador relata — pode ser nada
  plc.metrics.tempC = readTemp(plant)
  plc.metrics.cpu = round1(8 + plant.items.length * 0.7)

  const jitter = mulberry32(world.seed ^ Math.floor(world.t * 1000))()
  const srv = getNode(world, 'srv-1')
  srv.metrics.cpu = round1(18 + jitter * 6)
  srv.metrics.mem = round1(45 + jitter * 4)

  for (const node of world.nodes) {
    node.uptimeSec += dt
    node.metrics.boardTempC = round1(35 + node.metrics.cpu * 0.35)
    node.state = stateOfTrace(traceOf(index, node.id), world.t)
  }

  for (const device of plc.devices ?? []) {
    switch (device.kind) {
      case 'thermocouple': {
        const read = readTemp(plant)
        const wasFaulted = device.fault === 'timeout'
        if (read !== undefined) device.value = read
        device.fault = read === undefined ? 'timeout' : undefined
        // Conta a transição, não o tick: uma janela de 4 s de leitura inválida
        // é uma falha, não ~200. Sem isso `sensors` viraria um contador de
        // tempo de simulação em vez de um contador de erros de interface.
        if (device.fault === 'timeout' && !wasFaulted) {
          device.faultCount = (device.faultCount ?? 0) + 1
          device.lastFaultAt = world.t
        }
        break
      }
      case 'photoelectric':
        device.value = itemPresent(plant) ? 1 : 0
        break
      case 'encoder':
        device.value = readEncoder(plant)
        break
      case 'relay':
        device.value = plant.heaterOn ? 1 : 0
        break
      case 'servo':
        device.value = Math.round(plant.armPos)
        break
    }
  }
}

function snapshotWorld(plant: Plant, world: World, index: BusIndex): WorldFrame {
  const nodes = world.nodes.map<NodeSnapshot>((node) => ({
    id: node.id,
    state: node.state,
    led: ledForState(node.state),
    status: statusOfTrace(node, traceOf(index, node.id), world.t),
  }))
  return { ...snapshot(plant), nodes }
}

export function simulateWorld(source: string, scenario: WorldScenario): WorldRunResult {
  const world = cloneWorld(scenario.estate)
  world.t = 0
  world.bus = []
  world.seed = scenario.plant.seed

  const cfg = scenario.plant
  const plant = createPlant(cfg)

  const plc = getNode(world, 'plc-1')
  const previous = plc.files[CONTROLLER_PATH]
  plc.files[CONTROLLER_PATH] = previous
    ? { ...previous, content: source }
    : { path: CONTROLLER_PATH, content: source, mode: '0644', mtime: 0 }

  seedBootEvents(world)

  const dt = 1 / cfg.tickHz
  const totalTicks = Math.round(cfg.durationSec * cfg.tickHz)
  const recordEvery = Math.max(1, Math.round(cfg.tickHz / 10))

  const frames: WorldFrame[] = []
  const observation = createObservation()
  const busIndex = createBusIndex()
  const startedAt = wallNow()
  let crashed: string | null = null
  let ticks = 0

  let tickFn: PlayerTick | null = null
  try {
    tickFn = compileTick(source)
  } catch (err) {
    crashed = err instanceof Error ? err.message : String(err)
  }

  if (tickFn) {
    const hal = createHal(plant, (msg) =>
      emit(world.bus, {
        t: plant.t,
        nodeId: 'plc-1',
        source: 'app',
        level: 'info',
        unit: 'sel1.service',
        msg,
      }),
    )
    const realRandom = Math.random
    Math.random = mulberry32(cfg.seed ^ 0x9e3779b9)
    try {
      for (let i = 0; i < totalTicks; i += 1) {
        tickFn(dt, hal)
        stepPlant(plant, dt)
        world.t = plant.t
        observePlant(world, plant, observation)
        indexBus(world.bus, busIndex)
        syncNodes(world, plant, busIndex, dt)
        ticks += 1
        if (i % recordEvery === 0) frames.push(snapshotWorld(plant, world, busIndex))
      }
      frames.push(snapshotWorld(plant, world, busIndex))
    } catch (err) {
      crashed = err instanceof Error ? err.message : String(err)
    } finally {
      Math.random = realRandom
    }
  }

  const stats: RunStats = {
    durationSim: plant.t,
    wallMs: wallNow() - startedAt,
    ticks,
    sealed: plant.sealed,
    spawned: plant.spawned,
    maxTempC: plant.maxTempC,
    minTempC: plant.minTempC,
    thermalTrips: plant.thermalTrips,
    maxStallSec: plant.maxStallSec,
    minTempAfterSealC: plant.minTempAfterSealC,
  }

  // a nota continua sendo a mesma do F0: o parque é só um envelope
  const asRun: RunResult = { crashed, frames, events: [], stats, checks: [], pass: false }
  const checks = evaluate(asRun, scenario)

  return {
    crashed,
    frames,
    bus: world.bus,
    stats,
    checks,
    pass: checks.every((c) => c.ok),
    nodes: frames[frames.length - 1]?.nodes ?? [],
    world,
  }
}

/**
 * Resultado de um turno que não chegou a rodar: worker morto, watchdog.
 * Devolve a mesma forma para a UI não ter dois caminhos — o terminal abre no
 * parque com o boot e sem evidência, e o painel mostra o check de execução.
 */
export function failedWorldRun(scenario: WorldScenario, crashed: string): WorldRunResult {
  const world = cloneWorld(scenario.estate)
  world.t = 0
  world.bus = []
  world.seed = scenario.plant.seed
  seedBootEvents(world)

  const stats: RunStats = {
    durationSim: 0,
    wallMs: 0,
    ticks: 0,
    sealed: 0,
    spawned: 0,
    maxTempC: 0,
    minTempC: 0,
    thermalTrips: 0,
    maxStallSec: 0,
    minTempAfterSealC: null,
  }
  const asRun: RunResult = { crashed, frames: [], events: [], stats, checks: [], pass: false }
  const checks = evaluate(asRun, scenario)

  return {
    crashed,
    frames: [],
    bus: world.bus,
    stats,
    checks,
    pass: false,
    nodes: [],
    world,
  }
}
