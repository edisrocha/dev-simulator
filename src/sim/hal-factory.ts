import type { Hal } from './hal'
import { itemPresent, readEncoder, readTemp } from './plant'
import type { Plant } from './plant'

/**
 * Fábrica do HAL: traduz o código do jogador em ordens para a planta.
 *
 * Fica fora de `world/simulate.ts` porque era o mesmo bloco duplicado no loop
 * legado do F0, e porque a validação de argumento (`NaN` em atuador, tipo
 * errado em `setHeater`) é parte do contrato, não do cenário.
 */

export type HalLogSink = (msg: string) => void

export function describe(value: unknown): string {
  if (value === undefined) return 'undefined'
  if (value === null) return 'null'
  if (typeof value === 'number' && Number.isNaN(value)) return 'NaN'
  if (typeof value === 'string') return JSON.stringify(value)
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value)
    } catch {
      return String(value)
    }
  }
  return String(value)
}

export function assertFinite(value: unknown, fnName: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`io.${fnName} esperava um número finito, recebeu ${describe(value)}`)
  }
  return value
}

export function createHal(plant: Plant, onLog: HalLogSink): Hal {
  return {
    now: () => Math.round(plant.t * 1000) / 1000,
    readTemp: () => readTemp(plant),
    itemPresent: () => itemPresent(plant),
    readEncoder: () => readEncoder(plant),
    setBelt: (pwm) => {
      plant.beltPwm = Math.min(255, Math.max(0, assertFinite(pwm, 'setBelt')))
    },
    setHeater: (on) => {
      if (typeof on !== 'boolean') {
        throw new Error(`io.setHeater esperava boolean, recebeu ${describe(on)}`)
      }
      plant.heaterOn = on
    },
    setArm: (pos) => {
      plant.armTarget = Math.min(100, Math.max(0, assertFinite(pos, 'setArm')))
    },
    log: (...args) => {
      onLog(args.map(describe).join(' '))
    },
  }
}
