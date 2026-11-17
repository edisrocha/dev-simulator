import type { WorldScenario } from '../../world/simulate'
import { getWorldScenario } from '../scenarios'
import type { Ticket } from './ticket'
import { t1471 } from './t-1471'

/**
 * Registro de chamados.
 *
 * Este arquivo é puro: não lê `window`, URL nem storage. A resolução do que a
 * URL pede mora em `current.ts`, justamente para o worker poder importar o
 * registro sem arrastar `window` para dentro de um contexto que não tem DOM.
 */
export const TICKETS: readonly Ticket[] = [t1471]

/** Chamado de abertura e destino de todo id que não existe. */
export const DEFAULT_TICKET: Ticket = t1471

/** Chamado pelo id. Id desconhecido é erro de programação, não escolha. */
export function getTicket(id: string): Ticket {
  const found = TICKETS.find((ticket) => ticket.id === id)
  if (!found) throw new Error(`chamado desconhecido: ${id}`)
  return found
}

/** Entrada crua (URL, storage) nunca derruba o app: cai no default. */
export function resolveTicket(raw: string | null | undefined): Ticket {
  if (raw === null || raw === undefined || raw === '') return DEFAULT_TICKET
  return TICKETS.find((ticket) => ticket.id === raw) ?? DEFAULT_TICKET
}

/**
 * Cenário que o chamado roda. `scenarioOf` é o único caminho de ticket para
 * simulação; um `scenarioKey` órfão estoura aqui em vez de virar turno vazio.
 */
export function scenarioOf(ticket: Ticket): WorldScenario {
  return getWorldScenario(ticket.scenarioKey)
}
