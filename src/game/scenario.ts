import type { PlantConfig } from '../sim/plant'

export interface Hypothesis {
  id: string
  label: string
  correct: boolean
}

export interface ScenarioGoals {
  /** Fração mínima das peças produzidas que precisa sair selada. */
  minSealedRatio: number
  maxThermalTrips: number
  /** Tempo máximo que uma peça pode ficar parada no batente. */
  maxStallSec: number
  /** Depois de selar a primeira peça, o forno não pode cair abaixo disto. */
  minTempAfterSealC: number
}

export interface Scenario {
  /**
   * `id` é a chave interna de conteúdo: liga um `Ticket` (`scenarioKey`) a este
   * cenário. Não é texto de produto e nunca aparece na tela.
   */
  meta: {
    id: string
  }
  plant: PlantConfig
  goals: ScenarioGoals
  /** Código que o jogador recebe: correto, mas com a falha injetada. */
  broken: string
  /** Fix canônico (usado para comparar o diff). */
  fixed: string
  hypotheses: Hypothesis[]
  hints: string[]
  debrief: {
    why: string
    checklist: string[]
  }
}
