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

1. Ao abrir, o turno já rodou 120 s de tempo simulado: o terminal chega com o incidente no
   `plc-1`, o parque mostra os seis nós e o editor espera bloqueado.
2. Você investiga pelo terminal (`journalctl`, `dmesg`, `sensors`, `ssh`) e clica nas linhas
   de log para cair no arquivo e na linha certos. Clicar num nó do parque é o mesmo que dar
   `ssh`.
3. Antes de editar, você escolhe a **causa raiz** entre 4 hipóteses. Errar custa.
4. O editor libera. Você corrige, roda de novo e vê os checks do turno.
5. Ao passar, aparece o pós-mortem: por que aquilo acontecia e o que generalizar.

## Arquitetura

```
src/
  sim/       planta SEL-1, HAL, loop determinístico e compileTick do código do jogador
  world/     parque de 6 nós: arquivos, serviços, devices, links, bus e reboot
  shell/     console de plantão: parser + 11 comandos puros
  game/      tipos de cenário, cenários, avaliação
  ui/        terminal, parque, detalhe do nó, editor (CodeMirror), diagnóstico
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

Onze comandos, cada um justificado por uma pergunta que o jogador precisa fazer:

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
| `reboot [host]` | reiniciar resolve? (não: o código é o mesmo) |

Regras que o código impõe de propósito:

- **Ler é de graça.** Só o que derruba serviço custa tempo de linha. Tarifar investigação
  ensinaria o comportamento errado.
- **Nenhum comando muta o mundo.** Eles devolvem linhas e, no máximo, uma intenção
  (`ssh` devolve o nó de destino, `edit` devolve o arquivo a abrir). Um bug no console não
  corrompe o parque.
- **`sensors` não entrega o diagnóstico.** Ele mostra o que o hardware expõe — placa, relé,
  encoder — e conta as falhas do canal: no termopar falho, `FAULT: timeout`; depois que o
  canal volta, `ok agora — 1 falha(s) no turno, última em 25.0s`, coerente com o `dmesg`.
  Um `ok` puro ali contradiria o kernel e ensinaria a leitura errada. A temperatura do forno
  não aparece: quem quiser a verdade física tem que consertar o canal.
- **Sem `cd`.** Não há para onde caminhar: caminhos relativos resolvem da raiz, com ou sem
  barra inicial (`cat etc/sel1.conf` é `cat /etc/sel1.conf`), e o prompt mostra só host.
  Isso mantém o prompt honesto e treina o que se usa em plantão.
- **Um comando por linha.** Sem pipes, redirecionamento ou glob — o parser recusa em vez de
  ignorar em silêncio.

O terminal fica na zona esquerda: o prompt acompanha o nó em que você está, o histórico
sobrevive ao `ssh` e linhas de `journalctl`/`dmesg` com `arquivo:linha` viram atalho para o
editor. Escrever no prompt é só ler o parque — quem muda o mundo é a UI, a partir da
intenção devolvida pelo comando.

**`reboot` não conserta.** Ele reinicia o nó de verdade — uptime zera, serviços sobem de
novo, o journal daquele nó é apagado e o contador de falhas do canal some com o
`sensors` voltando a dizer `ok` — mas o programa em execução é o mesmo arquivo, com o
mesmo mtime. Se você reiniciar sem mudar o código, o cartão do PLC fica verde, a evidência
que provava o defeito se perde e o turno volta com os mesmos números (4/20 seladas, pico
~179,5 °C). A reincidência é determinística: reiniciar é uma pausa, não um conserto.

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

**F0.5 concluído.** Engine + 1 cenário jogável (nan/valor inválido propagado pelo filtro),
agora como plantão de um parque: terminal, parque e editor na mesma tela, com `reboot` que
não conserta código.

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
| 3. parser + 11 comandos do console | feito |
| 4. `ui/Terminal.tsx` | feito |
| 5. `ui/Estate.tsx` | feito |
| 6. layout de três zonas | feito |
| 7. `reboot` que não conserta | feito |
| 8. migrar o `s01` para o mundo e aposentar o loop antigo | feito |

O loop antigo de um nó foi aposentado: `simulateWorld()` é a única simulação, roda no worker
e devolve o incidente que o terminal lê. O `compileTick` compila o código do jogador num
`tick` de 50 Hz com `Date`/`performance`/`setTimeout` bloqueados, e o worker mata loop
infinito. Os testes do turno fixam números absolutos (4/20 seladas e pico ~179,5 °C com o
código quebrado; 20/20 e pico ~179,6 °C com o fix), então uma regressão numérica quebra a
suíte em vez de passar despercebida.

## Limite conhecido do turno 1

Um "fix" que só remove o filtro exponencial também passa neste turno: 4 s de leitura
inválida são recuperáveis. A discriminação fina (falhas repetidas, parâmetros mutados,
diff mínimo) é o trabalho do F2.
