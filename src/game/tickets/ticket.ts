/**
 * Envelope de um chamado do plantão.
 *
 * O chamado é o que o jogador lê; o cenário é o que a simulação roda. Os dois
 * são ligados por `scenarioKey`, que aponta para o `meta.id` de um `Scenario` e
 * **nunca é renderizado**. Assim o painel mostra um chamado e o motor roda
 * exatamente o cenário daquele chamado — não dois ids parecidos que divergem.
 * Cada campo aqui tem consumidor: `id` no cabeçalho e na fronteira do worker,
 * `title` e `symptom` no painel, `scenarioKey` na resolução.
 */
export interface Ticket {
  /** Formato `T-####` — é o identificador que o jogador e a URL usam. */
  id: string
  title: string
  symptom: string
  /** `meta.id` do cenário de simulação correspondente. */
  scenarioKey: string
}
