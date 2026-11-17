import type { WorldScenario } from '../../world/simulate'
import { s01World } from './s01-world'

/**
 * Catálogo interno de conteúdo de simulação.
 *
 * Não é superfície de produto: nenhuma UI e nenhuma URL conhece `meta.id`.
 * O jogador escolhe um `Ticket`, e `scenarioOf` traduz o ticket para cá. A
 * direção é sempre `tickets → scenarios → world → sim`; este arquivo nunca
 * importa o registro de chamados.
 */
export const SCENARIOS: WorldScenario[] = [s01World]

export function getWorldScenario(id: string): WorldScenario {
  const found = SCENARIOS.find((s) => s.meta.id === id)
  if (!found) throw new Error(`cenário desconhecido: ${id}`)
  return found
}
