export type LogLevel = 'info' | 'warn' | 'error'

export interface LogEvent {
  /** segundo simulado */
  t: number
  level: LogLevel
  msg: string
}

/** Amostra da telemetria, gravada a ~10 Hz de tempo simulado. */
export interface Frame {
  t: number
  tempC: number
  heaterOn: boolean
  beltPwm: number
  armPos: number
  encoder: number
  present: boolean
  sealed: number
  spawned: number
  jammed: number
  items: { x: number; sealed: boolean }[]
}

export interface CheckResult {
  id: string
  label: string
  ok: boolean
  detail: string
}

export interface RunStats {
  durationSim: number
  wallMs: number
  ticks: number
  sealed: number
  spawned: number
  maxTempC: number
  minTempC: number
  thermalTrips: number
  maxStallSec: number
  /** Menor temperatura observada depois da primeira selagem (null = nada foi selado). */
  minTempAfterSealC: number | null
}

export interface RunResult {
  crashed: string | null
  frames: Frame[]
  events: LogEvent[]
  stats: RunStats
  checks: CheckResult[]
  pass: boolean
}
