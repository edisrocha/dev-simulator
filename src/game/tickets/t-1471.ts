import type { Ticket } from './ticket'

/**
 * Chamado da SEL-1. O `symptom` é cópia verbatim do que era `s01.meta.symptom`
 * antes de o envelope de ticket existir: é texto de produto, não de simulação.
 */
export const t1471: Ticket = {
  id: 'T-1471',
  title: 'A seladora parou de selar',
  symptom:
    'A SEL-1 ligou normalmente. Selou as primeiras embalagens e, por volta dos 25 segundos, a fila parou no batente. O forno está frio e nenhum alarme disparou no painel.',
  scenarioKey: 'ch1-sensor-fantasma',
}
