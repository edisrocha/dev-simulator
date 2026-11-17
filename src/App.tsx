import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent } from 'react'
import type { Hypothesis } from './game/scenario'
import { currentTicket } from './game/tickets/current'
import { scenarioOf } from './game/tickets/registry'
import { applyReboot } from './world/actions'
import { CONTROLLER_PATH } from './world/model'
import type { World } from './world/model'
import { failedWorldRun } from './world/simulate'
import type { WorldRunResult } from './world/simulate'
import { DiagnosePanel } from './ui/DiagnosePanel'
import { Editor } from './ui/Editor'
import { Estate } from './ui/Estate'
import { Terminal } from './ui/Terminal'
import { TicketPanel } from './ui/TicketPanel'

/**
 * Resolvido uma vez, no escopo do módulo e antes de qualquer `useState`: os
 * inicializadores de estado (código do editor, parque) dependem do `broken` e
 * do `estate` do cenário certo. Os três caminhos de execução — `postMessage`,
 * watchdog e `onerror` — usam exatamente esta resolução.
 */
const TICKET = currentTicket()
const SCENARIO = scenarioOf(TICKET)

const LAYOUT_KEY = 'sel1.layout.v1'
const DEFAULT_COLS: [number, number, number] = [32, 38, 30]
const MIN_COL = 16

type Cols = [number, number, number]

function loadCols(): Cols {
  try {
    const raw = window.localStorage.getItem(LAYOUT_KEY)
    if (raw === null) return DEFAULT_COLS
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return DEFAULT_COLS
    const nums = parsed.filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
    if (nums.length !== 3) return DEFAULT_COLS
    const sum = nums.reduce((total, value) => total + value, 0)
    if (Math.abs(sum - 100) > 0.5 || nums.some((value) => value < MIN_COL)) return DEFAULT_COLS
    return [nums[0] ?? 32, nums[1] ?? 38, nums[2] ?? 30]
  } catch {
    return DEFAULT_COLS
  }
}

function saveCols(cols: Cols): void {
  try {
    window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(cols))
  } catch {
    // localStorage bloqueado: a sessão continua com as larguras em memória
  }
}

/**
 * Move um divisor `delta` pontos percentuais respeitando os mesmos mínimos do
 * drag. Usado pelo arrasto e pelo teclado, para os dois não divergirem.
 */
function shiftCols(base: Cols, index: 1 | 2, delta: number): Cols {
  const [baseLeft, baseMid, baseRight] = base
  let left = baseLeft
  let mid = baseMid
  let right = baseRight
  if (index === 1) {
    left += delta
    mid -= delta
  } else {
    mid += delta
    right -= delta
  }
  if (left < MIN_COL) {
    mid -= MIN_COL - left
    left = MIN_COL
  }
  if (mid < MIN_COL) {
    if (index === 1) left -= MIN_COL - mid
    else right -= MIN_COL - mid
    mid = MIN_COL
  }
  if (right < MIN_COL) {
    mid -= MIN_COL - right
    right = MIN_COL
  }
  if (left < MIN_COL || mid < MIN_COL || right < MIN_COL) return base
  return [left, mid, right]
}

interface Drag {
  index: 1 | 2
  startX: number
  width: number
  base: Cols
  /** última largura calculada: não depende do render ter acontecido */
  next: Cols
}

export function App() {
  const [source, setSource] = useState(SCENARIO.broken)
  const [result, setResult] = useState<WorldRunResult | null>(null)
  const [world, setWorld] = useState<World>(() => SCENARIO.estate)
  const [running, setRunning] = useState(false)
  const [diagnosed, setDiagnosed] = useState(false)
  const [wrong, setWrong] = useState<string[]>([])
  const [hintLevel, setHintLevel] = useState(0)
  const [host, setHost] = useState('plc-1')
  const [rebootCount, setRebootCount] = useState(0)
  const [reincided, setReincided] = useState(false)
  const [focusLine, setFocusLine] = useState<{ line: number; seq: number } | undefined>(undefined)
  const [cols, setCols] = useState<Cols>(loadCols)
  const [dragging, setDragging] = useState(false)

  const startedRef = useRef(false)
  const runningRef = useRef(false)
  const worldRef = useRef(world)
  worldRef.current = world
  const colsRef = useRef(cols)
  colsRef.current = cols
  const rebootArmedRef = useRef(false)
  const focusSeqRef = useRef(0)
  const workspaceRef = useRef<HTMLDivElement | null>(null)
  const midRef = useRef<HTMLElement | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const runCountRef = useRef(0)

  const runTurno = useCallback((nextSource: string) => {
    if (runningRef.current) return
    runningRef.current = true
    runCountRef.current += 1
    setRunning(true)

    const worker = new Worker(new URL('./sim/runner.worker.ts', import.meta.url), {
      type: 'module',
    })
    let done = false

    const finish = (next: WorldRunResult) => {
      if (done) return
      done = true
      worker.terminate()
      runningRef.current = false
      setRunning(false)
      setResult(next)
      setWorld(next.world)
      setReincided(rebootArmedRef.current)
      rebootArmedRef.current = false
    }

    const timer = window.setTimeout(
      () =>
        finish(
          failedWorldRun(
            SCENARIO,
            'watchdog: o ciclo passou de 4 s de tempo real e a máquina foi reiniciada (loop infinito?)',
          ),
        ),
      4000,
    )

    worker.onmessage = (event: MessageEvent<WorldRunResult>) => {
      window.clearTimeout(timer)
      finish(event.data)
    }
    worker.onerror = (event) => {
      window.clearTimeout(timer)
      finish(failedWorldRun(SCENARIO, event.message || 'o worker morreu'))
    }

    worker.postMessage({ source: nextSource, ticketId: TICKET.id })
  }, [])

  // O turno já aconteceu quando a tela abre: roda o código entregue ao jogador
  // uma vez e é o resultado dessa execução que o terminal lê. A ref impede o
  // segundo disparo do StrictMode.
  useEffect(() => {
    if (startedRef.current) return
    startedRef.current = true
    runTurno(SCENARIO.broken)
  }, [runTurno])

  const scrollMidToBottom = useCallback(() => {
    const mid = midRef.current
    if (mid) mid.scrollTop = mid.scrollHeight
  }, [])

  // O turno inicial não rouba a rolagem: a tela abre no chamado. Depois, cada
  // execução e o diagnóstico levam o jogador ao painel que acabou de mudar.
  useEffect(() => {
    if (result === null) return
    if (runCountRef.current === 1) return
    scrollMidToBottom()
  }, [result, scrollMidToBottom])

  useEffect(() => {
    if (!diagnosed) return
    scrollMidToBottom()
  }, [diagnosed, scrollMidToBottom])

  const pickHypothesis = (hypothesis: Hypothesis) => {
    if (hypothesis.correct) {
      setDiagnosed(true)
      return
    }
    setWrong((prev) => (prev.includes(hypothesis.id) ? prev : [...prev, hypothesis.id]))
  }

  const selectNode = useCallback((nodeId: string) => {
    setHost(nodeId)
  }, [])

  const focusFile = useCallback((file: string, line?: number) => {
    if (file !== CONTROLLER_PATH) return
    focusSeqRef.current += 1
    setFocusLine({ line: line ?? 1, seq: focusSeqRef.current })
  }, [])

  const rebootNode = useCallback((nodeId: string) => {
    const current = worldRef.current
    const lost = current.bus.filter((event) => event.nodeId === nodeId).length
    setWorld(applyReboot(current, nodeId))
    setRebootCount((count) => count + 1)
    rebootArmedRef.current = true
    return lost
  }, [])

  const startDrag = (index: 1 | 2) => (event: PointerEvent<HTMLDivElement>) => {
    if (window.innerWidth <= 1280) return
    const workspace = workspaceRef.current
    if (!workspace) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      index,
      startX: event.clientX,
      width: workspace.getBoundingClientRect().width,
      base: colsRef.current,
      next: colsRef.current,
    }
    setDragging(true)
  }

  const moveDrag = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag) return
    const delta = ((event.clientX - drag.startX) / drag.width) * 100
    const next = shiftCols(drag.base, drag.index, delta)
    if (next === drag.base) return
    drag.next = next
    setCols(next)
  }

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag) return
    dragRef.current = null
    setDragging(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    saveCols(drag.next)
  }

  /** Teclado no divisor: ←/→ movem 1%, Home volta ao layout padrão. */
  const nudge = (index: 1 | 2, delta: number) => {
    if (window.innerWidth <= 1280) return
    const next = shiftCols(colsRef.current, index, delta)
    if (next === colsRef.current) return
    colsRef.current = next
    setCols(next)
    saveCols(next)
  }

  const resetCols = () => {
    colsRef.current = DEFAULT_COLS
    setCols(DEFAULT_COLS)
    saveCols(DEFAULT_COLS)
  }

  const hostNode = world.nodes.find((node) => node.id === host) ?? world.nodes[0]
  const frames = result?.frames ?? []
  const locked = !diagnosed
  const showDebrief = diagnosed && result?.pass === true
  const okCount = result?.checks.filter((check) => check.ok).length ?? 0
  const gridStyle = {
    '--col-1': `${cols[0]}fr`,
    '--col-2': `${cols[1]}fr`,
    '--col-3': `${cols[2]}fr`,
  } as CSSProperties

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo">SEL-1</span>
          <span className="muted small">
            turno de operação · chamado {TICKET.id} · tentativa{' '}
            {Math.max(1, runCountRef.current)}
          </span>
        </div>
        <div className="status">
          {running && <span className="chip chip-run">simulando…</span>}
          {result !== null && (
            <span className={`chip ${result.pass ? 'chip-ok' : 'chip-bad'}`}>
              {result.pass ? 'turno cumprido' : 'turno perdido'}
            </span>
          )}
          {rebootCount > 0 && <span className="chip">{rebootCount} reboot(s)</span>}
          {result === null && !running && <span className="chip">aguardando o turno</span>}
        </div>
      </header>

      <div
        ref={workspaceRef}
        className={`workspace ${dragging ? 'dragging' : ''}`}
        style={gridStyle}
      >
        {hostNode ? (
          <Terminal
            world={world}
            node={hostNode}
            ready={result !== null}
            busy={running}
            editablePath={CONTROLLER_PATH}
            locked={locked}
            onHost={selectNode}
            onFocus={focusFile}
            onReboot={rebootNode}
          />
        ) : null}

        <div
          className="divider divider-1"
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label="redimensionar terminal e editor"
          aria-valuemin={MIN_COL}
          aria-valuemax={100 - 2 * MIN_COL}
          aria-valuenow={Math.round(cols[0])}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft') {
              event.preventDefault()
              nudge(1, -1)
            } else if (event.key === 'ArrowRight') {
              event.preventDefault()
              nudge(1, 1)
            } else if (event.key === 'Home') {
              event.preventDefault()
              resetCols()
            }
          }}
          onPointerDown={startDrag(1)}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        />

        <section
          ref={midRef}
          className="zone zone-mid"
          aria-label="Chamado, editor e resultado"
        >
          <TicketPanel
            ticket={TICKET}
            scenario={SCENARIO}
            hintLevel={hintLevel}
            onHint={() => setHintLevel((level) => Math.min(level + 1, SCENARIO.hints.length))}
            compact
          />

          <div className="card editor-card">
            <div className="card-head">
              <span className="file">{CONTROLLER_PATH}</span>
              <span className={`lock ${locked ? 'locked' : 'unlocked'}`}>
                {locked ? 'bloqueado até diagnosticar' : 'editável'}
              </span>
            </div>
            <Editor
              value={source}
              onChange={(next) => {
                setSource(next)
                // mexeu no código: não é mais "reiniciou e repetiu o mesmo arquivo"
                rebootArmedRef.current = false
              }}
              readOnly={locked}
              focusLine={focusLine}
            />
            <div className="card-actions">
              <button className="primary" onClick={() => runTurno(source)} disabled={running}>
                {running ? 'simulando…' : result !== null ? 'Rodar de novo' : 'Rodar turno (120 s)'}
              </button>
              <button
                className="ghost"
                onClick={() => setSource(SCENARIO.broken)}
                disabled={running}
              >
                Restaurar original
              </button>
              <span className="muted small">
                execução determinística · relógio virtual · sem tempo real
              </span>
            </div>
          </div>

          {!diagnosed && result !== null && (
            <DiagnosePanel hypotheses={SCENARIO.hypotheses} wrong={wrong} onPick={pickHypothesis} />
          )}

          {/*
            A lição do reboot é justamente para quem tentou reiniciar: por isso
            o aviso vive fora do painel de resultado, que só existe depois do
            diagnóstico. Renderizado uma vez só, no caminho diagnosticado ou não.
          */}
          {result !== null && reincided && (
            <div className="card result-card">
              {!result.pass && (
                <p className="notice">
                  o mesmo defeito voltou — reiniciar não muda o código, e os números deste turno são
                  os mesmos do turno quebrado.
                </p>
              )}
              {result.pass && (
                <p className="notice">
                  passou porque o código mudou; reiniciar não teria resolvido.
                </p>
              )}
            </div>
          )}

          {diagnosed && result !== null && (
            <div className="card result-card">
              <div className="card-head">
                <span className="file">resultado do turno</span>
                <span className="muted small">
                  checks {okCount}/{result.checks.length} · {result.stats.sealed}/
                  {result.stats.spawned} seladas · pico {result.stats.maxTempC.toFixed(1)} °C · pior
                  espera {result.stats.maxStallSec.toFixed(1)} s · {result.stats.wallMs.toFixed(0)} ms
                  de CPU
                </span>
              </div>
              {result.crashed !== null && <p className="crash">{result.crashed}</p>}
              <ul className="checks">
                {result.checks.map((check) => (
                  <li key={check.id} className={check.ok ? 'ok' : 'bad'}>
                    <span className="mark">{check.ok ? '✓' : '✗'}</span>
                    <span>
                      <strong>{check.label}</strong>
                      <em>{check.detail}</em>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {showDebrief && (
            <div className="card debrief">
              <h2>Por que isso acontecia</h2>
              <p>{SCENARIO.debrief.why}</p>
              <ul>
                {SCENARIO.debrief.checklist.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
              <p className="muted small">
                Fim deste chamado. O próximo entra pela mesma fila do plantão — comece pelo sintoma
                e siga a evidência.
              </p>
            </div>
          )}
        </section>

        <div
          className="divider divider-2"
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label="redimensionar editor e parque"
          aria-valuemin={2 * MIN_COL}
          aria-valuemax={100 - MIN_COL}
          aria-valuenow={Math.round(cols[0] + cols[1])}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft') {
              event.preventDefault()
              nudge(2, -1)
            } else if (event.key === 'ArrowRight') {
              event.preventDefault()
              nudge(2, 1)
            } else if (event.key === 'Home') {
              event.preventDefault()
              resetCols()
            }
          }}
          onPointerDown={startDrag(2)}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        />

        <Estate
          world={world}
          selected={host}
          onSelect={selectNode}
          frames={frames}
          duration={SCENARIO.plant.durationSec}
        />
      </div>
    </div>
  )
}
