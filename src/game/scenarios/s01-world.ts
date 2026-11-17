import { createEstate } from '../../world/model'
import type { WorldScenario } from '../../world/simulate'
import { s01 } from './s01'

/** Turno 1 no formato de mundo. A tarefa 8 troca a UI para este cenário. */
export const s01World: WorldScenario = { ...s01, estate: createEstate() }
