import type { CheckResult, RunResult } from '../sim/types'
import type { Scenario } from './scenario'

const pct = (n: number) => `${Math.round(n * 100)}%`
const sec = (n: number) => `${n.toFixed(1)} s`

export function evaluate(run: RunResult, scenario: Scenario): CheckResult[] {
  const { stats, crashed } = run
  const g = scenario.goals

  if (crashed) {
    return [
      {
        id: 'execucao',
        label: 'O controlador roda sem estourar',
        ok: false,
        detail: crashed,
      },
    ]
  }

  const ratio = stats.spawned === 0 ? 0 : stats.sealed / stats.spawned
  const needSealed = Math.ceil(stats.spawned * g.minSealedRatio)

  return [
    {
      id: 'selagem',
      label: `Pelo menos ${pct(g.minSealedRatio)} das embalagens seladas`,
      ok: ratio >= g.minSealedRatio,
      detail: `${stats.sealed} de ${stats.spawned} seladas (mínimo ${needSealed})`,
    },
    {
      id: 'termico',
      label: 'O forno nunca dispara o limite térmico',
      ok: stats.thermalTrips <= g.maxThermalTrips && stats.maxTempC <= scenario.plant.thermalLimitC,
      detail: `pico ${stats.maxTempC.toFixed(1)} °C, ${stats.thermalTrips} disparo(s)`,
    },
    {
      id: 'fila',
      label: `Nenhuma peça trava no batente por mais de ${g.maxStallSec} s`,
      ok: stats.maxStallSec <= g.maxStallSec,
      detail: `pior espera ${sec(stats.maxStallSec)}`,
    },
    {
      id: 'faixa',
      label: `Depois da primeira selagem o forno não cai abaixo de ${g.minTempAfterSealC} °C`,
      ok:
        stats.minTempAfterSealC !== null && stats.minTempAfterSealC >= g.minTempAfterSealC,
      detail:
        stats.minTempAfterSealC === null
          ? 'nenhuma peça chegou a ser selada'
          : `mínimo ${stats.minTempAfterSealC.toFixed(1)} °C`,
    },
  ]
}
