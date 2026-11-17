import { resolveTicket } from './registry'
import type { Ticket } from './ticket'

/**
 * Único arquivo do tema de ticket que toca `window`.
 *
 * Precedência fixa: `?ticket=` → `localStorage` → default. Toda leitura e
 * escrita é tolerante: storage bloqueado devolve `null` e a sessão segue com o
 * default, como já acontece com o layout.
 */
export const TICKET_STORAGE_KEY = 'sel1.ticket.v1'
const TICKET_PARAM = 'ticket'

function readParam(): string | null {
  try {
    return new URLSearchParams(window.location.search).get(TICKET_PARAM)
  } catch {
    return null
  }
}

function readStored(): string | null {
  try {
    return window.localStorage.getItem(TICKET_STORAGE_KEY)
  } catch {
    return null
  }
}

/** Id que a URL pede, se pedir algum. Não é ecoado para o storage. */
export function ticketIdFromUrl(): string | null {
  return readParam()
}

/** Chamado da sessão: o da URL, senão o que a UI gravou, senão o default. */
export function currentTicket(): Ticket {
  return resolveTicket(readParam() ?? readStored())
}

/**
 * Grava a seleção originada na UI. Devolve o id gravado, ou `null` quando o
 * storage está bloqueado — quem chamou decide se reage, ninguém quebra.
 */
export function rememberTicket(ticket: Ticket): string | null {
  try {
    window.localStorage.setItem(TICKET_STORAGE_KEY, ticket.id)
    return ticket.id
  } catch {
    return null
  }
}
