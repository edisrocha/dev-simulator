# SEL-1

Jogo de depuração: você é o engenheiro de plantão de uma seladora industrial e precisa
achar o defeito no controlador antes que o turno acabe.

O sintoma **nunca** é uma mensagem de erro. É a máquina se comportando errado: o forno
esfria, a fila trava no batente, a contagem não fecha. Você aprende a ler comportamento,
formar hipótese e fazer cirurgia em código que já existe.

## Rodar

```bash
npm install
npm run dev      # http://localhost:5273
npm test         # simulador: canônico passa, código com falha reprova
npm run build
```

## Como um turno funciona

1. O turno roda 120 s de tempo simulado e mostra telemetria, máquina e log.
2. Antes de editar, você escolhe a **causa raiz** entre 4 hipóteses. Errar custa.
3. O editor libera. Você corrige, roda de novo e vê os checks do turno.
4. Ao passar, aparece o pós-mortem: por que aquilo acontecia e o que generalizar.

## Arquitetura

```
src/
  sim/       clock implícito no loop, PRNG seedado, planta SEL-1, HAL, runner (worker)
  game/      tipos de cenário, cenários, avaliação
  ui/        editor (CodeMirror), máquina (canvas), telemetria, log, diagnóstico
```

Três invariantes que sustentam o aprendizado:

- **Tempo simulado**: `tick(dt, io)` roda em passo fixo de 50 Hz. `Date`, `performance` e
  `setTimeout` estão bloqueados dentro do código do jogador — eles quebram o determinismo.
  Loop infinito é morto pelo worker e vira "watchdog disparou".
- **Determinismo**: mesma entrada, mesma telemetria. O bug é sempre reproduzível, então
  você depura em vez de rezar.
- **Diagnóstico antes do patch**: sem hipótese, editar é só mudar o sintoma de lugar.

## Escrever um cenário novo

Cada cenário declara o código **correto** e a falha é a diferença para ele:

```ts
export const s02: Scenario = {
  meta: { id, chapter, title, ticket, symptom },
  plant: { tickHz: 50, durationSec: 120, seed, itemSpacingSec, sensorGlitch, ... },
  goals: { minSealedRatio, maxThermalTrips, maxStallSec, minTempAfterSealC },
  broken: BROKEN,   // o que o jogador recebe
  fixed: FIXED,     // fix canônico
  hypotheses: [...], hints: [...], debrief: { why, checklist },
}
```

Reverter a falha é nota máxima; variantes do mesmo cenário (mesma base, falha diferente)
saem de graça e servem como repetição espaçada do *tipo* de bug.

## Estado

**F0 concluído.** Engine + 1 cenário jogável (nan/valor inválido propagado pelo filtro).

Próximas fases:

| Fase | Entrega |
|---|---|
| F1 | 4 cenários, score de diff mínimo, hints graduados |
| F2 | orçamento de investigação, seeds múltiplos, anti-decoração com parâmetros mutados |
| F3 | 12 cenários / 6 capítulos, incluindo o turno sem teste visível |
| F4 | opcional: Pyodide, capítulo de CPU/assembly, publicação |

## Limite conhecido do F0

Um "fix" que só remove o filtro exponencial também passa neste turno: 4 s de leitura
inválida são recuperáveis. A discriminação fina (falhas repetidas, parâmetros mutados,
diff mínimo) é o trabalho do F2.
