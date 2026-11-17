import { simulate } from './simulate'
import { getScenario } from '../game/scenarios'

export interface RunnerRequest {
  source: string
  scenarioId: string
}

self.onmessage = (e: MessageEvent<RunnerRequest>) => {
  const { source, scenarioId } = e.data
  try {
    const scenario = getScenario(scenarioId)
    const result = simulate(source, scenario)
    ;(self as unknown as Worker).postMessage(result)
  } catch (err) {
    ;(self as unknown as Worker).postMessage({
      crashed: err instanceof Error ? err.message : String(err),
      frames: [],
      events: [],
      stats: {
        durationSim: 0,
        wallMs: 0,
        ticks: 0,
        sealed: 0,
        spawned: 0,
        maxTempC: 0,
        minTempC: 0,
        thermalTrips: 0,
        maxStallSec: 0,
        minTempAfterSealC: null,
      },
      checks: [],
      pass: false,
    })
  }
}
