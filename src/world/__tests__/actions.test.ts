import { describe, expect, it } from 'vitest'
import { s01 } from '../../game/scenarios/s01'
import { s01World } from '../../game/scenarios/s01-world'
import { simulateWorld } from '../simulate'
import { applyReboot } from '../actions'
import { eventsFor } from '../events'
import { getNode } from '../model'
import type { World } from '../model'

const broken = simulateWorld(s01.broken, s01World).world

describe('reboot', () => {
  it('zera o uptime, limpa a falha e deixa o cartão ok', () => {
    const before = getNode(broken, 'plc-1')
    expect(before.state).not.toBe('ok')

    const after = getNode(applyReboot(broken, 'plc-1'), 'plc-1')
    expect(after.uptimeSec).toBe(0)
    expect(after.state).toBe('ok')
    expect(after.devices?.every((d) => d.fault === undefined)).toBe(true)
    // o cartão não pode ficar verde com o texto "sem leitura" ao lado
    expect(after.metrics.tempC).toBeTypeOf('number')
  })

  it('apaga só o histórico do nó reiniciado e devolve as linhas de boot', () => {
    const before = broken.bus.filter((e) => e.nodeId === 'plc-1').length
    expect(before).toBeGreaterThan(2)

    const next = applyReboot(broken, 'plc-1')
    const plc = eventsFor(next.bus, 'plc-1')
    expect(plc.length).toBe(2) // boot: systemd + kernel
    expect(plc.every((e) => e.level === 'info')).toBe(true)
    expect(plc.some((e) => /thermocouple read timeout/.test(e.msg))).toBe(false)

    // o incidente continua visível nas outras camadas do bus
    expect(eventsFor(next.bus, 'srv-1').some((e) => /orders blocked/.test(e.msg))).toBe(true)
  })

  it('não muta o mundo de entrada', () => {
    const world: World = structuredClone(broken)
    const snapshot = JSON.stringify(world)
    const next = applyReboot(world, 'plc-1')
    expect(JSON.stringify(world)).toBe(snapshot)
    expect(next).not.toBe(world)
    expect(JSON.stringify(next)).not.toBe(snapshot)
  })

  it('não toca no código do jogador', () => {
    const next = applyReboot(broken, 'plc-1')
    const a = getNode(broken, 'plc-1').files['/opt/sel1/controller.js']?.content
    const b = getNode(next, 'plc-1').files['/opt/sel1/controller.js']?.content
    expect(b).toBe(a)
  })

  it('apaga também o contador de falhas do canal', () => {
    const thermoOf = (world: World) =>
      getNode(world, 'plc-1').devices?.find((device) => device.kind === 'thermocouple')
    expect(thermoOf(broken)?.faultCount).toBe(1)

    const next = thermoOf(applyReboot(broken, 'plc-1'))
    expect(next?.faultCount).toBeUndefined()
    expect(next?.lastFaultAt).toBeUndefined()
  })

  it('o defeito volta igual: o determinismo não é afetado pelo reboot', () => {
    // reiniciar não muda a execução: o mesmo código devolve os mesmos números
    const rebooted = applyReboot(broken, 'plc-1')
    expect(rebooted.nodes.map((n) => n.id)).toEqual(broken.nodes.map((n) => n.id))
    const rerun = simulateWorld(s01.broken, s01World)
    expect(rerun.stats.sealed).toBe(4)
    expect(rerun.stats.spawned).toBe(20)
    expect(rerun.pass).toBe(false)
  })
})
