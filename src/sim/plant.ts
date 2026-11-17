import type { Frame } from './types'

/** Geometria e física da SEL-1 (valores de projeto, não precisam ser exatos). */
export const BELT_MAX_MPS = 0.6
export const STATION_X = 1.2 // batente de selagem
export const ITEM_LEN = 0.14
export const EXIT_X = 3.2
export const SEAL_MIN_C = 160
export const SEAL_MAX_C = 200
const ARM_SPEED = 200 // unidades/s (0..100 => 0,5 s)
const HEATER_POWER_W = 12000
const K_LOSS = 40 // W/°C
const C_THERMAL = 900 // J/°C
const ENCODER_WRAP = 4096

export interface PlantConfig {
  tickHz: number
  durationSec: number
  seed: number
  itemSpacingSec: number
  /** Falha do termopar: durante a janela, readTemp() devolve undefined. */
  sensorGlitch: { atSec: number; durationSec: number } | null
  ambientC: number
  thermalLimitC: number
}

export interface Item {
  id: number
  x: number
  sealed: boolean
  sinceStall: number | null
  stalled: boolean
}

export interface Plant {
  cfg: PlantConfig
  t: number
  tempC: number
  heaterOn: boolean
  beltPwm: number
  armTarget: number
  armPos: number
  items: Item[]
  nextSpawnAt: number
  spawned: number
  sealed: number
  thermalTrips: number
  encoderRaw: number
  maxStallSec: number
  maxTempC: number
  minTempC: number
  firstSealAt: number | null
  minTempAfterSealC: number | null
}

export function createPlant(cfg: PlantConfig): Plant {
  return {
    cfg,
    t: 0,
    tempC: cfg.ambientC,
    heaterOn: false,
    beltPwm: 0,
    armTarget: 0,
    armPos: 0,
    items: [],
    nextSpawnAt: 1,
    spawned: 0,
    sealed: 0,
    thermalTrips: 0,
    encoderRaw: 0,
    maxStallSec: 0,
    maxTempC: cfg.ambientC,
    minTempC: cfg.ambientC,
    firstSealAt: null,
    minTempAfterSealC: null,
  }
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export function stepPlant(p: Plant, dt: number): void {
  p.t += dt

  // 1. novas peças entram na esteira
  while (p.t >= p.nextSpawnAt) {
    p.spawned += 1
    p.items.push({ id: p.spawned, x: 0, sealed: false, sinceStall: null, stalled: false })
    p.nextSpawnAt += p.cfg.itemSpacingSec
  }

  // 2. forno (inércia térmica de primeira ordem)
  const power = p.heaterOn ? HEATER_POWER_W : 0
  const loss = K_LOSS * (p.tempC - p.cfg.ambientC)
  p.tempC += ((power - loss) / C_THERMAL) * dt
  if (p.tempC > p.cfg.thermalLimitC) {
    p.thermalTrips += 1
    p.tempC = p.cfg.thermalLimitC
    p.heaterOn = false
  }
  if (p.tempC < p.cfg.ambientC) p.tempC = p.cfg.ambientC
  p.maxTempC = Math.max(p.maxTempC, p.tempC)
  p.minTempC = Math.min(p.minTempC, p.tempC)
  if (p.firstSealAt !== null && p.minTempAfterSealC !== null) {
    p.minTempAfterSealC = Math.min(p.minTempAfterSealC, p.tempC)
  }

  // 3. braço selador
  const delta = p.armTarget - p.armPos
  const maxStep = ARM_SPEED * dt
  p.armPos = Math.abs(delta) <= maxStep ? p.armTarget : p.armPos + Math.sign(delta) * maxStep

  // 4. esteira + encoder
  const v = (clamp(p.beltPwm, 0, 255) / 255) * BELT_MAX_MPS
  p.encoderRaw += v * dt * 1000

  // 5. peças avançam; o batente só libera peça selada
  let aheadX = Number.POSITIVE_INFINITY
  for (const item of p.items) {
    const behind = aheadX === Number.POSITIVE_INFINITY ? Number.POSITIVE_INFINITY : aheadX - ITEM_LEN
    const limit = item.sealed ? behind : Math.min(behind, STATION_X)
    const previous = item.x
    item.x = Math.min(item.x + v * dt, limit)
    item.stalled = v > 0.0001 ? item.x - previous < v * dt * 0.5 : true
    aheadX = item.x
  }

  // 6. selagem: braço prensado + temperatura na janela + peça no batente
  if (p.armPos >= 99 && p.tempC >= SEAL_MIN_C && p.tempC <= SEAL_MAX_C) {
    const target = p.items.find((it) => !it.sealed && it.x >= STATION_X - 0.02)
    if (target) {
      target.sealed = true
      target.sinceStall = null
      p.sealed += 1
      if (p.firstSealAt === null) {
        p.firstSealAt = p.t
        p.minTempAfterSealC = p.tempC
      }
    }
  }

  // 7. fila parada no batente
  for (const item of p.items) {
    if (item.sealed) {
      item.sinceStall = null
      continue
    }
    if (item.sinceStall === null && item.x >= STATION_X - 0.001) item.sinceStall = p.t
    if (item.sinceStall !== null) {
      p.maxStallSec = Math.max(p.maxStallSec, p.t - item.sinceStall)
    }
  }

  // 8. o que saiu da linha deixou de existir
  p.items = p.items.filter((it) => it.x < EXIT_X)
}

/** O termopar falha durante a janela configurada. */
export function readTemp(p: Plant): number | undefined {
  const g = p.cfg.sensorGlitch
  if (g && p.t >= g.atSec && p.t < g.atSec + g.durationSec) return undefined
  return Math.round(p.tempC * 10) / 10
}

export function itemPresent(p: Plant): boolean {
  return p.items.some((it) => !it.sealed && Math.abs(it.x - STATION_X) <= 0.05)
}

export function readEncoder(p: Plant): number {
  return Math.floor(p.encoderRaw) % ENCODER_WRAP
}

export function snapshot(p: Plant): Frame {
  return {
    t: p.t,
    tempC: p.tempC,
    heaterOn: p.heaterOn,
    beltPwm: p.beltPwm,
    armPos: p.armPos,
    encoder: readEncoder(p),
    present: itemPresent(p),
    sealed: p.sealed,
    spawned: p.spawned,
    jammed: p.items.filter((it) => it.stalled).length,
    items: p.items.map((it) => ({ x: it.x, sealed: it.sealed })),
  }
}
