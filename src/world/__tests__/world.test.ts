import { describe, expect, it } from 'vitest'
import { s01 } from '../../game/scenarios/s01'
import { s01World } from '../../game/scenarios/s01-world'
import { simulate } from '../../sim/simulate'
import {
  LED_WINDOW_SEC,
  createBusIndex,
  eventsFor,
  indexBus,
  stateOfTrace,
  traceOf,
  worstLevelIn,
} from '../events'
import { createEstate, getNode } from '../model'
import { CONTROLLER_PATH, simulateWorld } from '../simulate'

describe('parque', () => {
  it('tem 6 nós em três tiers', () => {
    const estate = createEstate()
    expect(estate.nodes).toHaveLength(6)
    const byTier = (tier: string) => estate.nodes.filter((n) => n.tier === tier).length
    expect([byTier('shopfloor'), byTier('network'), byTier('servers')]).toEqual([2, 1, 3])
    expect(new Set(estate.nodes.map((n) => n.id)).size).toBe(6)
  })

  it('liga o PLC ao switch e os servidores entre si', () => {
    const pairs = createEstate().links.map((l) => `${l.from}-${l.to}`)
    expect(pairs).toContain('plc-1-sw-1')
    expect(pairs).toContain('srv-1-db-1')
  })

  it('todo nó tem IP único e um diretório de arquivos', () => {
    const estate = createEstate()
    expect(new Set(estate.nodes.map((n) => n.ip)).size).toBe(6)
    for (const node of estate.nodes) expect(Object.keys(node.files).length).toBeGreaterThan(0)
  })
})

describe('turno 1 dentro do mundo', () => {
  it('roda igual ao loop do F0', () => {
    const world = simulateWorld(s01.broken, s01World)
    const legacy = simulate(s01.broken, s01)
    expect(world.stats.spawned).toBe(legacy.stats.spawned)
    expect(world.stats.sealed).toBe(legacy.stats.sealed)
    expect(world.stats.maxStallSec).toBeCloseTo(legacy.stats.maxStallSec, 5)
    expect(world.pass).toBe(false)
    expect(world.checks.map((c) => c.id)).toEqual(legacy.checks.map((c) => c.id))
  })

  it('o fix canônico cumpre o turno', () => {
    const world = simulateWorld(s01.fixed, s01World)
    expect(world.crashed).toBeNull()
    expect(world.pass).toBe(true)
  })

  it('é determinístico', () => {
    const a = simulateWorld(s01.broken, s01World)
    const b = simulateWorld(s01.broken, s01World)
    expect(a.frames).toEqual(b.frames)
    expect(a.bus).toEqual(b.bus)
  })

  it('não muta o parque declarado no cenário', () => {
    const before = getNode(s01World.estate, 'plc-1').files[CONTROLLER_PATH]?.content
    simulateWorld('function tick(dt, io) { io.setBelt(0); }', s01World)
    const after = getNode(s01World.estate, 'plc-1').files[CONTROLLER_PATH]?.content
    expect(after).toBe(before)
  })

  it('devolve o mundo final com o código do jogador gravado', () => {
    const run = simulateWorld(s01.broken, s01World)
    expect(getNode(run.world, 'plc-1').files[CONTROLLER_PATH]?.content).toBe(s01.broken)
  })
})

describe('o bus conta as duas camadas do incidente', () => {
  it('registra a falha do termopar no PLC', () => {
    const world = simulateWorld(s01.broken, s01World)
    const kernel = eventsFor(world.bus, 'plc-1', { source: 'kernel' })
    expect(kernel.some((e) => /thermocouple read timeout/.test(e.msg))).toBe(true)
    expect(kernel.some((e) => e.level === 'error')).toBe(true)
  })

  it('registra a fila travada no MES', () => {
    const world = simulateWorld(s01.broken, s01World)
    const mes = eventsFor(world.bus, 'srv-1', { unit: 'mes.service' })
    expect(mes.some((e) => /orders blocked at seal step/.test(e.msg))).toBe(true)
  })

  it('aponta o arquivo da evidência de selagem', () => {
    const world = simulateWorld(s01.broken, s01World)
    const aborted = world.bus.find((e) => /seal cycle aborted/.test(e.msg))
    expect(aborted?.origin?.file).toBe(CONTROLLER_PATH)
    expect(aborted?.origin?.line).toBeGreaterThan(0)
  })

  it('o código correto contém a falha do sensor no PLC', () => {
    // O termopar falha nos dois casos: o hardware é o mesmo.
    // O fix não evita a falha, evita a consequência: o forno cai de ~180 para
    // ~153 °C durante os 4 s (o relé obedece ao último valor bom) e um ciclo
    // de selagem aborta. Isso é física honesta, não defeito do jogo.
    const world = simulateWorld(s01.fixed, s01World)
    expect(world.bus.some((e) => /thermocouple read timeout/.test(e.msg))).toBe(true)
    expect(world.bus.some((e) => /orders blocked/.test(e.msg))).toBe(false)
    expect(world.bus.filter((e) => e.level !== 'info').every((e) => e.nodeId === 'plc-1')).toBe(true)
    expect(world.stats.minTempAfterSealC ?? 0).toBeGreaterThan(140)
  })

  it('o log do jogador entra no bus sob sel1.service', () => {
    const world = simulateWorld('function tick(dt, io) { if (io.now() > 1) io.log("marco"); }', s01World)
    const mine = eventsFor(world.bus, 'plc-1', { unit: 'sel1.service' }).filter((e) => e.msg === '"marco"')
    expect(mine.length).toBeGreaterThan(0)
  })
})

describe('estado que a UI e o terminal leem', () => {
  it('o índice incremental concorda com a varredura completa', () => {
    const run = simulateWorld(s01.broken, s01World)
    const index = createBusIndex()
    indexBus(run.bus, index)
    const t = run.world.t

    for (const node of run.world.nodes) {
      const brute = worstLevelIn(run.bus, node.id, t - LED_WINDOW_SEC, t)
      const expected = brute === 'error' ? 'crit' : brute === 'warn' ? 'warn' : 'ok'
      expect(stateOfTrace(traceOf(index, node.id), t)).toBe(expected)
    }
  })

  it('o PLC sai de ok depois do incidente', () => {
    const world = simulateWorld(s01.broken, s01World)
    const after = world.frames.find((f) => f.t > 40)
    expect(after).toBeDefined()
    expect(after?.nodes.find((n) => n.id === 'plc-1')?.led).not.toBe('ok')
  })

  it('os nós sãos continuam verdes', () => {
    const world = simulateWorld(s01.broken, s01World)
    const after = world.frames.find((f) => f.t > 40)
    expect(after?.nodes.find((n) => n.id === 'db-1')?.led).toBe('ok')
  })

  it('a temperatura relatada some quando o termopar falha', () => {
    const world = simulateWorld(s01.broken, s01World)
    const board = world.frames.map((f) => f.nodes.find((n) => n.id === 'plc-1')?.status ?? '')
    expect(board.some((s) => s.includes('sem leitura do termopar'))).toBe(true)
  })

  it('um turno com log em todo tick continua rápido', () => {
    // regressão real: varrer o bus a cada tick custava 4,5 s neste cenário
    const run = simulateWorld(
      'function tick(dt, io) { io.log("tick", io.now()); }',
      s01World,
    )
    expect(run.stats.ticks).toBe(6000)
    expect(run.stats.wallMs).toBeLessThan(500)
  })

  it('o mundo final guarda a última leitura boa do termopar', () => {
    const world = simulateWorld(s01.broken, s01World)
    const thermo = getNode(world.world, 'plc-1').devices?.find((d) => d.kind === 'thermocouple')
    expect(thermo?.fault).toBeUndefined()
    expect(thermo?.value).toBeGreaterThan(0)
  })
})
