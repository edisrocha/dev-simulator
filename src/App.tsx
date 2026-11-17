import { useCallback, useEffect, useRef, useState } from 'react'
import type { Hypothesis } from './game/scenario'
import { FIRST_SCENARIO } from './game/scenarios'
import type { RunResult } from './sim/types'
import { DiagnosePanel } from './ui/DiagnosePanel'
import { Editor } from './ui/Editor'
import { LogPanel } from './ui/LogPanel'
import { MachineCanvas } from './ui/MachineCanvas'
import { Telemetry } from './ui/Telemetry'
import { TicketPanel } from './ui/TicketPanel'

const SCENARIO = FIRST_SCENARIO

function watchdogResult(): RunResult {
  return {
    crashed: 'watchdog: o ciclo passou de 4 s de tempo real e a máquina foi reiniciada (loop infinito?)',
    frames: [],
    events: [],
    stats: {
      durationSim: 0,
      wallMs: 4000,
      ticks: 0,
      sealed: 0,
      spawned: 0,
      maxTempC: 0,
      minTempC: 0,
      thermalTrips: 0,
      maxStallSec: 0,
      minTempAfterSealC: null,
    },
    checks: [
      {
        id: 'execucao',
        label: 'O controlador roda sem travar a máquina',
        ok: false,
        detail: 'o ciclo não terminou em 4 s de tempo real',
      },
    ],
    pass: false,
  }
}

export function App() {
  const [source, setSource] = useState(SCENARIO.broken)
  const [result, setResult] = useState<RunResult | null>(null)
  const [running, setRunning] = useState(false)
  const [diagnosed, setDiagnosed] = useState(false)
  const [wrong, setWrong] = useState<string[]>([])
  const [hintLevel, setHintLevel] = useState(0)
  const [cursor, setCursor] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(4)
  const cursorRef = useRef(0)

  const runTurno = useCallback(() => {
    if (running) return
    setRunning(true)
    const worker = new Worker(new URL('./sim/runner.worker.ts', import.meta.url), { type: 'module' })
    let done = false

    const finish = (next: RunResult) => {
      if (done) return
      done = true
      worker.terminate()
      setRunning(false)
      setResult(next)
      cursorRef.current = 0
      setCursor(0)
      setPlaying(next.frames.length > 1)
    }

    const timer = window.setTimeout(() => finish(watchdogResult()), 4000)

    worker.onmessage = (ev: MessageEvent<RunResult>) => {
      window.clearTimeout(timer)
      finish(ev.data)
    }
    worker.onerror = (ev) => {
      window.clearTimeout(timer)
      const base = watchdogResult()
      finish({ ...base, crashed: ev.message || 'o worker morreu' })
    }

    worker.postMessage({ source, scenarioId: SCENARIO.meta.id })
  }, [running, source])

  useEffect(() => {
    if (!playing || !result || result.frames.length < 2) return
    let raf = 0
    let last = performance.now()
    const max = result.frames.length - 1
    const step = (now: number) => {
      const dt = (now - last) / 1000
      last = now
      cursorRef.current = Math.min(max, cursorRef.current + dt * 10 * speed)
      setCursor(Math.floor(cursorRef.current))
      if (cursorRef.current >= max) {
        setPlaying(false)
        return
      }
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [playing, result, speed])

  const pickHypothesis = (h: Hypothesis) => {
    if (h.correct) {
      setDiagnosed(true)
      return
    }
    setWrong((prev) => (prev.includes(h.id) ? prev : [...prev, h.id]))
  }

  const frames = result?.frames ?? []
  const frame = frames.length > 0 ? frames[Math.min(cursor, frames.length - 1)] ?? null : null
  const locked = !diagnosed
  const showDebrief = diagnosed && result?.pass === true

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo">SEL-1</span>
          <span className="muted small">turno de operação · capítulo {SCENARIO.meta.chapter}</span>
        </div>
        <div className="status">
          {running ? (
            <span className="chip chip-run">simulando…</span>
          ) : result ? (
            <span className={`chip ${result.pass ? 'chip-ok' : 'chip-bad'}`}>
              {result.pass ? 'turno cumprido' : 'turno perdido'}
            </span>
          ) : (
            <span className="chip">aguardando o primeiro turno</span>
          )}
        </div>
      </header>

      <main className="layout">
        <section className="col">
          <TicketPanel
            scenario={SCENARIO}
            hintLevel={hintLevel}
            onHint={() => setHintLevel((n) => Math.min(n + 1, SCENARIO.hints.length))}
          />

          <div className="card editor-card">
            <div className="card-head">
              <span className="file">controlador.js</span>
              <span className={`lock ${locked ? 'locked' : 'unlocked'}`}>
                {locked ? 'bloqueado até diagnosticar' : 'editável'}
              </span>
            </div>
            <Editor value={source} onChange={setSource} readOnly={locked} />
            <div className="card-actions">
              <button className="primary" onClick={runTurno} disabled={running}>
                {running ? 'simulando…' : result ? 'Rodar de novo' : 'Rodar turno (120 s)'}
              </button>
              <button className="ghost" onClick={() => setSource(SCENARIO.broken)} disabled={running}>
                Restaurar original
              </button>
              <span className="muted small">
                execução determinística · relógio virtual · sem tempo real
              </span>
            </div>
          </div>

          {!diagnosed && result && (
            <DiagnosePanel
              hypotheses={SCENARIO.hypotheses}
              wrong={wrong}
              onPick={pickHypothesis}
            />
          )}

          {diagnosed && result && (
            <div className="card">
              <div className="card-head">
                <span className="file">resultado do turno</span>
                <span className="muted small">
                  {result.stats.sealed}/{result.stats.spawned} seladas · pico{' '}
                  {result.stats.maxTempC.toFixed(1)} °C · pior espera{' '}
                  {result.stats.maxStallSec.toFixed(1)} s · {result.stats.wallMs.toFixed(0)} ms de CPU
                </span>
              </div>
              {result.crashed && <p className="crash">{result.crashed}</p>}
              <ul className="checks">
                {result.checks.map((c) => (
                  <li key={c.id} className={c.ok ? 'ok' : 'bad'}>
                    <span className="mark">{c.ok ? '✓' : '✗'}</span>
                    <span>
                      <strong>{c.label}</strong>
                      <em>{c.detail}</em>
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
                Fim do F0. O próximo turno chega no capítulo 2 (contagem fantasma).
              </p>
            </div>
          )}
        </section>

        <section className="col">
          <div className="card canvas-card">
            <MachineCanvas frame={frame} />
          </div>

          <div className="card canvas-card">
            <div className="card-head">
              <span className="file">telemetria</span>
              <span className="muted small">
                {frame ? `t = ${frame.t.toFixed(1)} s` : 'sem dados do turno'}
              </span>
            </div>
            <Telemetry frames={frames} cursor={cursor} duration={SCENARIO.plant.durationSec} />
            <div className="playback">
              <button
                className="ghost"
                onClick={() => {
                  if (cursorRef.current >= frames.length - 1) cursorRef.current = 0
                  setPlaying((p) => !p)
                }}
                disabled={frames.length < 2}
              >
                {playing ? 'pausar' : 'reproduzir'}
              </button>
              <input
                type="range"
                min={0}
                max={Math.max(0, frames.length - 1)}
                value={Math.min(cursor, Math.max(0, frames.length - 1))}
                onChange={(e) => {
                  setPlaying(false)
                  cursorRef.current = Number(e.target.value)
                  setCursor(Number(e.target.value))
                }}
                disabled={frames.length < 2}
              />
              {[1, 4, 16].map((s) => (
                <button
                  key={s}
                  className={`ghost small ${speed === s ? 'active' : ''}`}
                  onClick={() => setSpeed(s)}
                >
                  {s}×
                </button>
              ))}
            </div>
          </div>

          <LogPanel events={result?.events ?? []} />
        </section>
      </main>
    </div>
  )
}
