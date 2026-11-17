import type { Hal } from './hal'
import { itemPresent, readEncoder, readTemp, createPlant, snapshot, stepPlant } from './plant'
import { mulberry32 } from './prng'
import type { Frame, LogEvent, RunResult } from './types'
import type { Scenario } from '../game/scenario'
import { evaluate } from '../game/scoring'

export type PlayerTick = (dt: number, io: Hal) => void

/**
 * Nomes sombreados dentro do código do jogador. Se ele usar relógio real,
 * a simulação deixa de ser reprodutível e a lição perde o sentido.
 */
const FORBIDDEN = [
  'setTimeout',
  'setInterval',
  'clearTimeout',
  'clearInterval',
  'requestAnimationFrame',
  'Date',
  'performance',
] as const

const wallNow = () => performance.now()

export function compileTick(source: string): PlayerTick {
  const forbidden = (): never => {
    throw new Error('tempo real bloqueado aqui: use io.now()')
  }
  const factory = new Function(
    ...FORBIDDEN,
    `"use strict";\n${source}\n;if (typeof tick !== "function") { throw new Error("defina uma função tick(dt, io)"); }\nreturn tick;`,
  )
  const stubs = FORBIDDEN.map(() => Object.assign(() => forbidden(), { now: forbidden }))
  const fn: unknown = factory(...stubs)
  if (typeof fn !== 'function') throw new Error('defina uma função tick(dt, io)')
  return fn as PlayerTick
}

function assertFinite(value: unknown, fnName: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`io.${fnName} esperava um número finito, recebeu ${describe(value)}`)
  }
  return value
}

function describe(value: unknown): string {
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

function formatLog(args: unknown[]): string {
  return args.map(describe).join(' ')
}

const MAX_EVENTS = 2000

function createHal(p: ReturnType<typeof createPlant>, events: LogEvent[]): Hal {
  return {
    now: () => Math.round(p.t * 1000) / 1000,
    readTemp: () => readTemp(p),
    itemPresent: () => itemPresent(p),
    readEncoder: () => readEncoder(p),
    setBelt: (pwm) => {
      p.beltPwm = Math.min(255, Math.max(0, assertFinite(pwm, 'setBelt')))
    },
    setHeater: (on) => {
      if (typeof on !== 'boolean') {
        throw new Error(`io.setHeater esperava boolean, recebeu ${describe(on)}`)
      }
      p.heaterOn = on
    },
    setArm: (pos) => {
      p.armTarget = Math.min(100, Math.max(0, assertFinite(pos, 'setArm')))
    },
    log: (...args) => {
      if (events.length >= MAX_EVENTS) return
      if (events.length === MAX_EVENTS - 1) {
        events.push({ t: p.t, level: 'warn', msg: 'log cheio: novas mensagens foram descartadas' })
        return
      }
      events.push({ t: p.t, level: 'info', msg: formatLog(args) })
    },
  }
}

export function simulate(source: string, scenario: Scenario): RunResult {
  const cfg = scenario.plant
  const plant = createPlant(cfg)
  const events: LogEvent[] = []
  const frames: Frame[] = []
  const dt = 1 / cfg.tickHz
  const totalTicks = Math.round(cfg.durationSec * cfg.tickHz)
  const recordEvery = Math.max(1, Math.round(cfg.tickHz / 10))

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
    const hal = createHal(plant, events)
    const realRandom = Math.random
    Math.random = mulberry32(cfg.seed ^ 0x9e3779b9)
    try {
      for (let i = 0; i < totalTicks; i++) {
        tickFn(dt, hal)
        stepPlant(plant, dt)
        ticks += 1
        if (i % recordEvery === 0) frames.push(snapshot(plant))
      }
      frames.push(snapshot(plant))
    } catch (err) {
      crashed = err instanceof Error ? err.message : String(err)
    } finally {
      Math.random = realRandom
    }
  }

  const wallMs = wallNow() - startedAt

  const result: RunResult = {
    crashed,
    frames,
    events,
    stats: {
      durationSim: plant.t,
      wallMs,
      ticks,
      sealed: plant.sealed,
      spawned: plant.spawned,
      maxTempC: plant.maxTempC,
      minTempC: plant.minTempC,
      thermalTrips: plant.thermalTrips,
      maxStallSec: plant.maxStallSec,
      minTempAfterSealC: plant.minTempAfterSealC,
    },
    checks: [],
    pass: false,
  }

  result.checks = evaluate(result, scenario)
  result.pass = result.checks.every((c) => c.ok)
  return result
}
