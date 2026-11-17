import { DEFAULT_TICKET, getTicket, scenarioOf } from '../game/tickets/registry'
import { failedWorldRun, simulateWorld } from '../world/simulate'
import type { WorldRunResult, WorldScenario } from '../world/simulate'

/**
 * Fronteira de processamento: só um id cruza para cá.
 *
 * O worker resolve `ticketId → chamado → cenário` sozinho, então o painel e o
 * simulador nunca podem discordar sobre qual chamado está rodando. Importa
 * apenas o registro puro — `current.ts` toca `window` e não pode entrar aqui.
 */
export interface RunnerRequest {
  source: string
  ticketId: string
}

const post = (result: WorldRunResult) => {
  ;(self as unknown as Worker).postMessage(result)
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err))

self.onmessage = (e: MessageEvent<RunnerRequest>) => {
  const { source, ticketId } = e.data
  let scenario: WorldScenario
  try {
    scenario = scenarioOf(getTicket(ticketId))
  } catch (err) {
    // ticketId desconhecido não vira turno "real": o resultado carrega crashed.
    post(failedWorldRun(scenarioOf(DEFAULT_TICKET), message(err)))
    return
  }

  try {
    post(simulateWorld(source, scenario))
  } catch (err) {
    post(failedWorldRun(scenario, message(err)))
  }
}
