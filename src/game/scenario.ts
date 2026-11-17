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
  meta: {
    id: string
    chapter: number
    title: string
    ticket: string
    symptom: string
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
