import { describe, expect, it } from 'vitest'
import { simulate } from '../simulate'
import { s01 } from '../../game/scenarios/s01'

describe('simulador', () => {
  it('o código canônico mantém a linha funcionando', () => {
    const run = simulate(s01.fixed, s01)
    expect(run.crashed).toBeNull()
    expect(run.checks.map((c) => `${c.id}:${c.ok}`)).toEqual([
      'selagem:true',
      'termico:true',
      'fila:true',
      'faixa:true',
    ])
    expect(run.pass).toBe(true)
  })

  it('o código entregue ao jogador reproduz o defeito', () => {
    const run = simulate(s01.broken, s01)
    expect(run.crashed).toBeNull()
    expect(run.pass).toBe(false)
    // sela as primeiras e depois trava para sempre
    expect(run.stats.sealed).toBeLessThan(run.stats.spawned * 0.5)
    expect(run.stats.maxStallSec).toBeGreaterThan(30)
  })

  it('roda 120 s simulados em menos de 1 s de tempo real', () => {
    const run = simulate(s01.fixed, s01)
    expect(run.stats.wallMs).toBeLessThan(1000)
    expect(run.stats.ticks).toBe(s01.plant.tickHz * s01.plant.durationSec)
  })

  it('é determinístico: mesma entrada, mesma telemetria', () => {
    const a = simulate(s01.broken, s01)
    const b = simulate(s01.broken, s01)
    expect(a.frames).toEqual(b.frames)
    expect(a.events).toEqual(b.events)
  })

  it('bloqueia relógio real no código do jogador', () => {
    const run = simulate('function tick() { const t = Date.now(); }', s01)
    expect(run.crashed).toMatch(/tempo real bloqueado/)
  })

  it('denuncia atuador alimentado com valor inválido', () => {
    const run = simulate('function tick(dt, io) { io.setBelt(NaN); }', s01)
    expect(run.crashed).toMatch(/setBelt/)
  })

  it('avisa quando falta o ponto de entrada', () => {
    const run = simulate('const x = 1;', s01)
    expect(run.crashed).toMatch(/tick\(dt, io\)/)
  })

  it('o log do jogador chega ao resultado com o instante simulado', () => {
    const run = simulate('function tick(dt, io) { if (io.now() > 1) io.log("oi", 1); }', s01)
    expect(run.events[0]?.msg).toBe('"oi" 1')
    expect(run.events[0]?.t).toBeGreaterThan(1)
  })

  // Limite conhecido do F0: um "fix" que só remove o filtro exponencial também
  // passa neste turno — o dano de 4 s de leitura inválida é recuperável.
  // A discriminação fina (variações com falhas repetidas e parâmetros mutados)
  // é o trabalho do F2.
})
