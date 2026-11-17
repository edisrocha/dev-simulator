import { readTemp, SEAL_MIN_C, STATION_X } from '../sim/plant'
import type { Plant } from '../sim/plant'
import { emit } from './events'
import type { World } from './model'

/**
 * Traduz estado da planta em eventos do bus.
 * É aqui que "a máquina está estranha" vira evidência que o jogador consegue
 * ler com `journalctl` e `dmesg`. Nenhum evento aqui é enfeite: cada um é a
 * mesma falha vista por uma camada diferente.
 */
export interface Observation {
  thermoSince: number | null
  heaterOffSince: number | null
  lastRelayWarnAt: number
  lastSealAbortAt: number
  lastMesReportAt: number
}

export function createObservation(): Observation {
  return {
    thermoSince: null,
    heaterOffSince: null,
    lastRelayWarnAt: -999,
    lastSealAbortAt: -999,
    lastMesReportAt: -999,
  }
}

const round1 = (n: number) => Math.round(n * 10) / 10

export function observePlant(world: World, plant: Plant, obs: Observation): void {
  const t = world.t

  // 1. termopar: uma falha silenciosa deixa rastro no kernel
  if (readTemp(plant) === undefined) {
    if (obs.thermoSince === null) {
      obs.thermoSince = t
      emit(world.bus, {
        t,
        nodeId: 'plc-1',
        source: 'kernel',
        level: 'error',
        msg: 'thermocouple read timeout — I/O error on /dev/ttyS0',
      })
    }
  } else if (obs.thermoSince !== null) {
    emit(world.bus, {
      t,
      nodeId: 'plc-1',
      source: 'kernel',
      level: 'info',
      msg: `thermocouple recovered after ${round1(t - obs.thermoSince)}s`,
    })
    obs.thermoSince = null
  }

  // 2. relé preso em OFF com o forno frio
  if (!plant.heaterOn && plant.tempC < SEAL_MIN_C) {
    if (obs.heaterOffSince === null) {
      obs.heaterOffSince = t
    } else if (t - obs.heaterOffSince > 10 && t - obs.lastRelayWarnAt > 15) {
      obs.lastRelayWarnAt = t
      emit(world.bus, {
        t,
        nodeId: 'plc-1',
        source: 'app',
        level: 'warn',
        unit: 'sel1.service',
        msg: `relay held OFF for ${Math.round(t - obs.heaterOffSince)}s (temp ${round1(plant.tempC)}C)`,
      })
    }
  } else {
    obs.heaterOffSince = null
  }

  // 3. ciclo de selagem abortado (só depois que a produção começou)
  const atStop = plant.items.some((it) => !it.sealed && it.x >= STATION_X - 0.001)
  if (plant.sealed > 0 && atStop && plant.tempC < SEAL_MIN_C && t - obs.lastSealAbortAt > 5) {
    obs.lastSealAbortAt = t
    emit(world.bus, {
      t,
      nodeId: 'plc-1',
      source: 'app',
      level: 'warn',
      unit: 'sel1.service',
      msg: `seal cycle aborted — temp ${round1(plant.tempC)}C below ${SEAL_MIN_C}C`,
      // linha do código do jogador que decide a selagem
      origin: { file: '/opt/sel1/controller.js', line: 9 },
    })
  }

  // 4. correlação: o mesmo incidente visto pela camada de negócio
  const blocked = plant.items.filter((it) => !it.sealed).length
  if (plant.sealed > 0 && plant.tempC < SEAL_MIN_C && blocked >= 3 && t - obs.lastMesReportAt >= 15) {
    obs.lastMesReportAt = t
    emit(world.bus, {
      t,
      nodeId: 'srv-1',
      source: 'app',
      level: 'warn',
      unit: 'mes.service',
      msg: `${blocked} orders blocked at seal step`,
    })
  }
}
