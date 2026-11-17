import type { WorldScenario } from '../../world/simulate'
import { s01World } from './s01-world'

export const SCENARIOS: WorldScenario[] = [s01World]

export function getWorldScenario(id: string): WorldScenario {
  const found = SCENARIOS.find((s) => s.meta.id === id)
  if (!found) throw new Error(`cenário desconhecido: ${id}`)
  return found
}

export const FIRST_SCENARIO: WorldScenario = s01World
