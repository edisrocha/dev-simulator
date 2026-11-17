import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, UIEvent } from 'react'
import { runShell } from '../shell'
import type { ShellLine } from '../shell'
import type { Level, Node, World } from '../world/model'

/**
 * O terminal é o log do plantão. Ele não guarda estado de jogo: lê o mundo que
 * a App passa, executa uma linha de cada vez e devolve as intenções (`ssh`,
 * `edit`, `reboot`) para quem é dono do estado.
 *
 * `LogPanel` morreu: o `journalctl` aqui é o mesmo histórico, com filtro,
 * correlação entre nós e link para a linha do código.
 */

const HISTORY_MAX = 50

interface TermLine {
  id: number
  kind: 'cmd' | ShellLine['kind']
  text: string
  level?: Level
  link?: { file: string; line: number }
}

let lineSeq = 0
const nextLineId = () => {
  lineSeq += 1
  return lineSeq
}

const textLine = (kind: ShellLine['kind'], text: string): TermLine => ({
  id: nextLineId(),
  kind,
  text,
})

const fromShell = (line: ShellLine): TermLine => ({
  id: nextLineId(),
  kind: line.kind,
  text: line.text,
  level: line.level,
  link: line.link,
})

function onboarding(): TermLine[] {
  return [
    textLine(
      'meta',
      'plantão SEL-1 — o turno já rodou quando esta tela abriu. A linha parou e o log guarda a evidência.',
    ),
    textLine(
      'meta',
      'o diagnóstico libera o editor: editar sem hipótese só muda o sintoma de lugar.',
    ),
    textLine('meta', 'help lista os 11 comandos. ↑/↓ repete, Ctrl+C limpa a linha.'),
  ]
}

interface Props {
  world: World
  node: Node
  /** o turno inicial já terminou? sem isso o bus está vazio e o log mente */
  ready: boolean
  /** há um turno simulando agora: o console não aceita comando */
  busy: boolean
  /** só este arquivo abre no editor neste turno */
  editablePath: string
  /** editor bloqueado até o diagnóstico — o terminal avisa, mas não edita */
  locked: boolean
  onHost: (nodeId: string) => void
  onFocus: (file: string, line?: number) => void
  /** aplica o reboot no mundo e devolve quantos eventos daquele nó se perderam */
  onReboot: (nodeId: string) => number
}

export function Terminal({
  world,
  node,
  ready,
  busy,
  editablePath,
  locked,
  onHost,
  onFocus,
  onReboot,
}: Props) {
  const [lines, setLines] = useState<TermLine[]>(onboarding)
  const [input, setInput] = useState('')
  const [history, setHistory] = useState<string[]>([])
  const historyIndex = useRef<number | null>(null)
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const stickRef = useRef(true)

  const prompt = `ops@${node.hostname}$`

  useEffect(() => {
    if (!stickRef.current) return
    const body = bodyRef.current
    if (body) body.scrollTop = body.scrollHeight
  }, [lines])

  const push = (added: TermLine[]) => setLines((prev) => [...prev, ...added])

  const openLink = (link: { file: string; line: number }) => {
    if (link.file !== editablePath) {
      push([
        textLine(
          'meta',
          `editor: ${link.file} não abre neste turno — o editor é do controlador do PLC.`,
        ),
      ])
      return
    }
    if (locked) {
      push([
        textLine(
          'meta',
          `editor bloqueado pelo diagnóstico — linha ${link.line} posicionada, edição continua fechada.`,
        ),
      ])
    }
    onFocus(link.file, link.line)
  }

  const submit = () => {
    const command = input
    setInput('')
    historyIndex.current = null
    if (command.trim() !== '') {
      setHistory((prev) => [...prev, command].slice(-HISTORY_MAX))
    }

    const echo: TermLine = {
      id: nextLineId(),
      kind: 'cmd',
      text: `${prompt} ${command}`,
    }

    const result = runShell(command, { host: node.id, world })
    const added: TermLine[] = [echo, ...result.lines.map(fromShell)]

    if (result.host !== undefined) onHost(result.host)

    if (result.focus !== undefined) {
      if (result.focus.path === editablePath) {
        onFocus(result.focus.path, result.focus.line)
      } else {
        added.push(
          textLine(
            'meta',
            `editor: ${result.focus.path} não abre neste turno — o editor é do controlador do PLC.`,
          ),
        )
      }
    }

    if (result.reboot !== undefined) {
      const lost = onReboot(result.reboot)
      added.push(
        textLine(
          'meta',
          `histórico: ${lost} evento(s) deste nó apagados do journal. O código é o mesmo — reiniciar não conserta.`,
        ),
      )
    }

    push(added)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.ctrlKey && (event.key === 'c' || event.key === 'C')) {
      event.preventDefault()
      setInput('')
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (history.length === 0) return
      const current = historyIndex.current
      const next = current === null ? history.length - 1 : Math.max(0, current - 1)
      historyIndex.current = next
      setInput(history[next] ?? '')
      return
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      const current = historyIndex.current
      if (current === null) return
      if (current >= history.length - 1) {
        historyIndex.current = null
        setInput('')
        return
      }
      historyIndex.current = current + 1
      setInput(history[current + 1] ?? '')
    }
  }

  const onBodyScroll = (event: UIEvent<HTMLDivElement>) => {
    const el = event.currentTarget
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 12
  }

  return (
    <section className="zone zone-terminal" aria-label="Terminal do plantão">
      <header className="term-head">
        <span className="term-user">
          ops@{node.hostname} <span className="term-ip">({node.ip})</span>
        </span>
        <span className={`term-state term-state-${node.state}`}>
          {node.state === 'ok' ? 'online' : node.state}
        </span>
      </header>

      <div className="term-body" ref={bodyRef} onScroll={onBodyScroll} role="log" aria-live="polite">
        {lines.map((line) => {
          const classes = [
            'term-line',
            `term-${line.kind}`,
            line.level ? `term-${line.level}` : '',
            line.link ? 'term-linked' : '',
          ]
            .filter(Boolean)
            .join(' ')
          if (!line.link) {
            return (
              <div key={line.id} className={classes}>
                {line.text}
              </div>
            )
          }
          const link = line.link
          return (
            <div
              key={line.id}
              className={classes}
              role="button"
              tabIndex={0}
              title={`abrir ${link.file}:${link.line} no editor`}
              onClick={() => openLink(link)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  openLink(link)
                }
              }}
            >
              {line.text}
            </div>
          )
        })}
      </div>

      <form
        className="term-form"
        onSubmit={(event) => {
          event.preventDefault()
          if (!ready || busy) return
          submit()
        }}
      >
        <label className="term-prompt" htmlFor="term-input">
          {prompt}
        </label>
        <input
          id="term-input"
          className="term-input"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={onKeyDown}
          disabled={!ready || busy}
          placeholder={busy ? 'o turno está rodando…' : 'um comando por linha — help'}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-label="comando do console"
        />
      </form>
    </section>
  )
}
