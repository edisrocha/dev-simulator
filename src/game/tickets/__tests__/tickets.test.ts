import { afterEach, describe, expect, it, vi } from 'vitest'
import { simulateWorld } from '../../../world/simulate'
import type { WorldRunResult } from '../../../world/simulate'
import { SCENARIOS } from '../../scenarios'
import { s01 } from '../../scenarios/s01'
import { s01World } from '../../scenarios/s01-world'
import { DEFAULT_TICKET, TICKETS, getTicket, resolveTicket, scenarioOf } from '../registry'
import { TICKET_STORAGE_KEY, currentTicket, rememberTicket, ticketIdFromUrl } from '../current'
import type { RunnerRequest } from '../../../sim/runner.worker'

afterEach(() => {
  vi.unstubAllGlobals()
})

interface StorageOptions {
  initial?: Record<string, string>
  failGet?: boolean
  failSet?: boolean
}

/**
 * `window` de mentira com exatamente o que `current.ts` usa: `location.search`
 * e `localStorage`. O spy de escrita é o que prova que a URL não é ecoada.
 */
function installWindow(options: { search?: string; storage?: StorageOptions } = {}) {
  const storage = options.storage ?? {}
  const data = new Map(Object.entries(storage.initial ?? {}))
  const writes: string[] = []
  const fake = {
    location: { search: options.search ?? '' },
    localStorage: {
      getItem(key: string): string | null {
        if (storage.failGet) throw new Error('storage bloqueado')
        return data.get(key) ?? null
      },
      setItem(key: string, value: string): void {
        if (storage.failSet) throw new Error('storage bloqueado')
        writes.push(key)
        data.set(key, value)
      },
    },
  }
  vi.stubGlobal('window', fake)
  return { writes, data }
}

describe('registro de chamados', () => {
  it('todo ticket aponta para um cenário que existe no catálogo', () => {
    const ids = new Set(SCENARIOS.map((scenario) => scenario.meta.id))
    expect(TICKETS.length).toBeGreaterThan(0)
    for (const ticket of TICKETS) {
      expect(ticket.id).toMatch(/^T-\d{4}$/)
      expect(ticket.title.length).toBeGreaterThan(0)
      expect(ticket.symptom.length).toBeGreaterThan(0)
      // o caso que pega "dois ids divergindo": a chave do ticket tem que ser o
      // meta.id de um cenário de verdade, não um id só parecido
      expect(ids.has(ticket.scenarioKey)).toBe(true)
      expect(scenarioOf(ticket).meta.id).toBe(ticket.scenarioKey)
    }
  })

  it('o default é um chamado do registro e resolve para o cenário da SEL-1', () => {
    expect(TICKETS).toContain(DEFAULT_TICKET)
    expect(scenarioOf(DEFAULT_TICKET)).toBe(s01World)
    expect(scenarioOf(DEFAULT_TICKET).meta.id).toBe('ch1-sensor-fantasma')
  })

  it('meta do cenário é só id: nada de capítulo ou texto de produto', () => {
    expect(Object.keys(s01.meta)).toEqual(['id'])
  })

  it('id desconhecido cai no default sem lançar', () => {
    for (const raw of ['T-9999', '', 'ch1-sensor-fantasma', null, undefined]) {
      expect(resolveTicket(raw).id).toBe(DEFAULT_TICKET.id)
    }
  })

  it('getTicket é estrito: id que não existe é erro de programação', () => {
    expect(getTicket('T-1471').id).toBe('T-1471')
    expect(() => getTicket('T-9999')).toThrow(/chamado desconhecido/)
  })
})

describe('chamado atual', () => {
  it('usa ?ticket= quando o id existe', () => {
    installWindow({ search: '?ticket=T-1471' })
    expect(ticketIdFromUrl()).toBe('T-1471')
    expect(currentTicket().id).toBe('T-1471')
  })

  it('?ticket= inválido cai no default', () => {
    installWindow({ search: '?ticket=T-9999' })
    expect(currentTicket().id).toBe(DEFAULT_TICKET.id)
  })

  it('sem URL, lê o storage', () => {
    installWindow({ storage: { initial: { [TICKET_STORAGE_KEY]: 'T-1471' } } })
    expect(currentTicket().id).toBe('T-1471')
  })

  it('a URL vence o storage', () => {
    installWindow({
      search: '?ticket=T-1471',
      storage: { initial: { [TICKET_STORAGE_KEY]: 'T-9999' } },
    })
    expect(currentTicket().id).toBe('T-1471')
  })

  it('id vindo da URL não é ecoado para o storage', () => {
    const { writes } = installWindow({ search: '?ticket=T-1471' })
    currentTicket()
    expect(writes).toEqual([])
  })

  it('seleção da UI grava e o storage seguinte lê o mesmo chamado', () => {
    const { writes, data } = installWindow()
    expect(rememberTicket(getTicket('T-1471'))).toBe('T-1471')
    expect(writes).toEqual([TICKET_STORAGE_KEY])
    expect(data.get(TICKET_STORAGE_KEY)).toBe('T-1471')
    expect(currentTicket().id).toBe('T-1471')
  })

  it('storage ausente não quebra a resolução', () => {
    vi.stubGlobal('window', undefined)
    expect(currentTicket().id).toBe(DEFAULT_TICKET.id)
  })

  it('storage bloqueado na leitura cai no default', () => {
    installWindow({ storage: { failGet: true } })
    expect(currentTicket().id).toBe(DEFAULT_TICKET.id)
  })

  it('storage bloqueado na escrita devolve null e não lança', () => {
    installWindow({ storage: { failSet: true } })
    expect(rememberTicket(getTicket('T-1471'))).toBeNull()
    expect(currentTicket().id).toBe(DEFAULT_TICKET.id)
  })
})

describe('mesmo ticket, mesmo turno', () => {
  it('rodar o chamado duas vezes devolve frames e bus idênticos', () => {
    const scenario = scenarioOf(getTicket('T-1471'))
    const estateBefore = structuredClone(scenario.estate)

    const a = simulateWorld(scenario.broken, scenario)
    const b = simulateWorld(scenario.broken, scenario)

    expect(a.frames).toEqual(b.frames)
    expect(a.bus).toEqual(b.bus)
    // o parque do template não é mutado por importar nem por rodar o registry
    expect(scenario.estate).toEqual(estateBefore)
    expect(s01World.estate).toEqual(estateBefore)
  })
})

describe('resolução dentro do worker', () => {
  it('resolve o ticketId e nunca disfarça um id inválido de turno normal', async () => {
    const posted: WorldRunResult[] = []
    const stub: {
      postMessage: (result: WorldRunResult) => void
      onmessage: ((event: MessageEvent<RunnerRequest>) => void) | null
    } = {
      postMessage: (result) => posted.push(result),
      onmessage: null,
    }
    vi.stubGlobal('self', stub)
    await import('../../../sim/runner.worker')

    const send = (ticketId: string, source: string) =>
      stub.onmessage?.({ data: { source, ticketId } } as MessageEvent<RunnerRequest>)

    expect(stub.onmessage).not.toBeNull()

    send('T-9999', 'function tick(dt, io) { io.setBelt(0); }')
    const invalid = posted.at(-1)
    expect(invalid?.crashed).not.toBeNull()
    expect(invalid?.frames).toHaveLength(0)

    send('T-1471', 'function tick(dt, io) { io.setBelt(0); }')
    const valid = posted.at(-1)
    expect(valid?.crashed).toBeNull()
    expect(valid?.stats.spawned).toBeGreaterThan(0)
  })
})
