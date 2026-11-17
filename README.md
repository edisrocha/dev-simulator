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
  sim/       planta SEL-1, HAL, loop determinístico e compileTick do código do jogador
  world/     parque de 6 nós: arquivos, serviços, devices, links e bus de eventos
  shell/     console de plantão: parser + 10 comandos puros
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

## O parque

Seis nós em três tiers — que são as mesmas camadas do diagnóstico:

| Tier | Nós |
|---|---|
| `shopfloor` | `hmi-1` (painel), `plc-1` (seladora) |
| `network` | `sw-1` (switch da linha) |
| `servers` | `srv-1` (MES), `db-1` (Postgres), `nas-1` (arquivo de ordens) |

Cada nó tem arquivos, serviços, processos, métricas e — no PLC — devices físicos. Tudo é
dado puro em memória: não há sistema de arquivos real, nada é executado. O cenário declara
o parque e cada turno recebe uma cópia, então o cenário nunca é mutado.

O **bus de eventos** é a espinha: cada falha entra nele uma vez por camada que a enxerga.
O termopar que falha vira erro de kernel no `plc-1`: *o mesmo* incidente aparece depois
como `seal cycle aborted` em `sel1.service` e como `orders blocked at seal step` no `srv-1`.
O jogador não recebe conclusão nenhuma — recebe três vistas do mesmo fato.

## O console

Dez comandos, cada um justificado por uma pergunta que o jogador precisa fazer:

| Comando | Pergunta que responde |
|---|---|
| `help [comando]` | o que eu posso fazer aqui |
| `ls [caminho]` | o que existe neste nó |
| `cat [-n] <arquivo>` | o que está escrito |
| `tail [-n N] <arquivo>` | como esse arquivo termina |
| `grep [-i] <padrão> <arquivo>` | em que linha está o que eu procuro |
| `journalctl [-u unidade] [-n N] [--since S]` | o que o sistema registrou |
| `dmesg [-n N]` | o que o kernel viu |
| `sensors` | o que o hardware expõe ao SO |
| `ssh <host>` | ir para outro nó |
| `edit <arquivo>` | abrir o arquivo no editor |

Regras que o código impõe de propósito:

- **Ler é de graça.** Só o que derruba serviço custa tempo de linha. Tarifar investigação
  ensinaria o comportamento errado.
- **Nenhum comando muta o mundo.** Eles devolvem linhas e, no máximo, uma intenção
  (`ssh` devolve o nó de destino, `edit` devolve o arquivo a abrir). Um bug no console não
  corrompe o parque.
- **`sensors` não entrega o diagnóstico.** Ele mostra o que o hardware expõe — placa, relé,
  encoder — e, no termopar falho, `FAULT: timeout`. A temperatura do forno não aparece:
  quem quiser a verdade física tem que consertar o canal.
- **Sem `cd`.** Não há para onde caminhar: caminhos relativos resolvem da raiz e o prompt
  mostra só host. Isso mantém o prompt honesto e treina o que se usa em plantão.
- **Um comando por linha.** Sem pipes, redirecionamento ou glob — o parser recusa em vez de
  ignorar em silêncio.

Ainda não está na tela: o componente de terminal é a tarefa 4 do F0.5. Até lá, o console é
exercitado pelos testes (`src/shell/__tests__/shell.test.ts`), que rodam os dez comandos
contra o parque real do turno 1.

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

F4 (deploy, conta, analytics, mobile, publicação) **não existe**: o projeto é local.

## F0.5 — do turno de uma máquina ao plantão de um parque

O turno deixa de ser uma máquina só. O parque tem 6 nós, o console lê cada um deles, e o
estado do mundo é dado puro em memória (arquivos, serviços, devices, links, bus de eventos).

| Tarefa | Estado |
|---|---|
| 1. modelo do parque (6 nós, links, bus) | feito |
| 2. `stepPlant` embrulhado como `devices` do `plc-1` + coleta de eventos | feito |
| 3. parser + 10 comandos do console | feito |
| 4. `ui/Terminal.tsx` | pendente |
| 5. `ui/Estate.tsx` | pendente |
| 6. layout de três zonas | pendente |
| 7. `reboot` que não conserta | pendente |
| 8. migrar o `s01` para o mundo e aposentar o loop antigo | pendente |

Enquanto 4–8 não acontecem, a UI ainda roda o loop de um nó só. O parque e o console já
existem e são verificáveis por teste: `simulateWorld()` produz exatamente os mesmos números
do loop do F0 (o teste compara os dois lado a lado), mais o bus de eventos.

## Limite conhecido do F0

Um "fix" que só remove o filtro exponencial também passa neste turno: 4 s de leitura
inválida são recuperáveis. A discriminação fina (falhas repetidas, parâmetros mutados,
diff mínimo) é o trabalho do F2.
