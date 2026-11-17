import type { Scenario } from '../scenario'
import { s01 } from './s01'

export const SCENARIOS: Scenario[] = [s01]

export function getScenario(id: string): Scenario {
  const found = SCENARIOS.find((s) => s.meta.id === id)
  if (!found) throw new Error(`cenário desconhecido: ${id}`)
  return found
}

export const FIRST_SCENARIO = s01
