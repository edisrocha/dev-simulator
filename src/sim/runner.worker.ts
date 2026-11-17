import { FIRST_SCENARIO, getWorldScenario } from '../game/scenarios'
import { failedWorldRun, simulateWorld } from '../world/simulate'
import type { WorldRunResult } from '../world/simulate'

export interface RunnerRequest {
  source: string
  scenarioId: string
}

const post = (result: WorldRunResult) => {
  ;(self as unknown as Worker).postMessage(result)
}

self.onmessage = (e: MessageEvent<RunnerRequest>) => {
  const { source, scenarioId } = e.data
  let scenario = FIRST_SCENARIO
  try {
    scenario = getWorldScenario(scenarioId)
  } catch (err) {
    post(failedWorldRun(scenario, err instanceof Error ? err.message : String(err)))
    return
  }

  try {
    post(simulateWorld(source, scenario))
  } catch (err) {
    post(failedWorldRun(scenario, err instanceof Error ? err.message : String(err)))
  }
}
