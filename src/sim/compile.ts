import type { Hal } from './hal'

export type PlayerTick = (dt: number, io: Hal) => void

/**
 * Nomes sombreados dentro do código do jogador. Se ele usar relógio real,
 * a simulação deixa de ser reprodutível e a lição perde o sentido.
 *
 * Este arquivo não simula nada: só transforma texto em função. É a fronteira
 * onde o código do jogador entra no motor — por isso é o único lugar que pode
 * sombrear APIs do host.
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
