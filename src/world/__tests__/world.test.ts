import { describe, expect, it } from 'vitest'
import { s01 } from '../../game/scenarios/s01'
import { s01World } from '../../game/scenarios/s01-world'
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
  it('o código quebrado tem os números do F0 (asserção absoluta)', () => {
    // Números medidos em 17/nov/2026, com o cenário s01 intocado:
    //   spawned 20, sealed 4, maxStallSec 92.43999999999376,
    //   maxTempC 179.5394162046998, minTempAfterSealC 27.245143359591502,
    //   thermalTrips 0, 6000 ticks, 1201 frames.
    // Se este teste quebrar sem o cenário mudar, algo na física/HAL mudou.
    const run = simulateWorld(s01.broken, s01World)
    expect(run.crashed).toBeNull()
    expect(run.stats.spawned).toBe(20)
    expect(run.stats.sealed).toBe(4)
    expect(run.stats.maxStallSec).toBeCloseTo(92.44, 2)
    expect(run.stats.maxTempC).toBeCloseTo(179.5394, 3)
    expect(run.stats.minTempAfterSealC).toBeCloseTo(27.2451, 3)
    expect(run.stats.thermalTrips).toBe(0)
    expect(run.pass).toBe(false)
    expect(run.checks.map((c) => `${c.id}:${c.ok}`)).toEqual([
      'selagem:false',
      'termico:true',
      'fila:false',
      'faixa:false',
    ])
  })

  it('o fix canônico cumpre o turno (asserção absoluta)', () => {
    // Medido junto: 20 de 20 seladas, pior espera 10.62 s, pico 179.5783 °C,
    // mínimo depois da primeira selagem 153.2682 °C.
    const run = simulateWorld(s01.fixed, s01World)
    expect(run.crashed).toBeNull()
    expect(run.stats.sealed).toBe(20)
    expect(run.stats.spawned).toBe(20)
    expect(run.stats.maxStallSec).toBeCloseTo(10.62, 1)
    expect(run.stats.maxTempC).toBeCloseTo(179.5783, 3)
    expect(run.stats.minTempAfterSealC).toBeCloseTo(153.2682, 3)
    expect(run.checks.map((c) => `${c.id}:${c.ok}`)).toEqual([
      'selagem:true',
      'termico:true',
      'fila:true',
      'faixa:true',
    ])
    expect(run.pass).toBe(true)
  })

  it('roda 120 s simulados em menos de 1 s de tempo real', () => {
    const run = simulateWorld(s01.fixed, s01World)
    expect(run.stats.ticks).toBe(s01.plant.tickHz * s01.plant.durationSec)
    expect(run.stats.wallMs).toBeLessThan(1000)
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

describe('o código do jogador é contido pelo motor', () => {
  it('bloqueia relógio real', () => {
    const run = simulateWorld('function tick() { const t = Date.now(); }', s01World)
    expect(run.crashed).toMatch(/tempo real bloqueado/)
  })

  it('denuncia atuador alimentado com valor inválido', () => {
    const run = simulateWorld('function tick(dt, io) { io.setBelt(NaN); }', s01World)
    expect(run.crashed).toMatch(/setBelt/)
  })

  it('avisa quando falta o ponto de entrada', () => {
    const run = simulateWorld('const x = 1;', s01World)
    expect(run.crashed).toMatch(/tick\(dt, io\)/)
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

describe('contador de falhas do canal', () => {
  const thermoOf = (run: ReturnType<typeof simulateWorld>) =>
    getNode(run.world, 'plc-1').devices?.find((d) => d.kind === 'thermocouple')

  it('conta a janela de falha uma vez, não um tick por vez', () => {
    const thermo = thermoOf(simulateWorld(s01.broken, s01World))
    expect(thermo?.faultCount).toBe(1)
    expect(thermo?.lastFaultAt).toBeCloseTo(25, 0)
    // o canal já voltou: é o contador que guarda a evidência para `sensors`
    expect(thermo?.fault).toBeUndefined()
  })

  it('o fix canônico não esconde a falha do hardware', () => {
    const thermo = thermoOf(simulateWorld(s01.fixed, s01World))
    expect(thermo?.faultCount).toBe(1)
    expect(thermo?.lastFaultAt).toBeCloseTo(25, 0)
  })
})
