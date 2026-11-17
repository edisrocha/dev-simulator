import { useEffect, useRef, useState } from 'react'
import type { Node } from '../world/model'
import type { WorldFrame } from '../world/simulate'
import { MachineCanvas } from './MachineCanvas'
import { Telemetry } from './Telemetry'

/**
 * Detalhe do nó selecionado no estate.
 *
 * No PLC é a vista física: a mesma máquina e a mesma telemetria do turno, com
 * scrub local. Nos outros nós é o que um plantão olharia primeiro — serviços,
 * métricas e arquivos — sem canvas inventado.
 */

const formatUptime = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec))
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}min`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  return `${Math.floor(s / 86400)}d`
}

const lineCount = (content: string): number => (content === '' ? 0 : content.split('\n').length)

interface Props {
  node: Node
  frames: WorldFrame[]
  duration: number
}

export function NodeDetail({ node, frames, duration }: Props) {
  const [cursor, setCursor] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(4)
  const cursorRef = useRef(0)
  const max = Math.max(0, frames.length - 1)

  useEffect(() => {
    cursorRef.current = 0
    setCursor(0)
    setPlaying(frames.length > 1)
  }, [frames])

  useEffect(() => {
    if (!playing || frames.length < 2) return
    let raf = 0
    let last = performance.now()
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
  }, [playing, frames, speed, max])

  const frame = frames.length > 0 ? (frames[Math.min(cursor, frames.length - 1)] ?? null) : null
  const isPlc = node.kind === 'plc'

  return (
    <div className="node-detail">
      <div className="detail-head">
        <span className="detail-name">{node.hostname}</span>
        <span className="muted small">
          {node.ip} · uptime {formatUptime(node.uptimeSec)}
        </span>
      </div>

      {isPlc ? (
        <>
          <div className="detail-stats">
            <span className="detail-stat">
              forno <strong>{frame ? `${frame.tempC.toFixed(1)} °C` : '—'}</strong>
            </span>
            <span className="detail-stat">
              relé <strong>{frame ? (frame.heaterOn ? 'ON' : 'OFF') : '—'}</strong>
            </span>
            <span className="detail-stat">
              seladas{' '}
              <strong>{frame ? `${frame.sealed}/${frame.spawned}` : '—'}</strong>
            </span>
          </div>
          <div className="canvas-card detail-canvas">
            <MachineCanvas frame={frame} />
          </div>
          <div className="canvas-card detail-canvas">
            <div className="card-head">
              <span className="file">telemetria</span>
              <span className="muted small">
                {frame ? `t = ${frame.t.toFixed(1)} s` : 'sem dados do turno'}
              </span>
            </div>
            <Telemetry frames={frames} cursor={cursor} duration={duration} />
            <div className="playback">
              <button
                className="ghost small"
                onClick={() => {
                  if (cursorRef.current >= max) cursorRef.current = 0
                  setPlaying((p) => !p)
                }}
                disabled={frames.length < 2}
              >
                {playing ? 'pausar' : 'reproduzir'}
              </button>
              <input
                type="range"
                min={0}
                max={max}
                value={Math.min(cursor, max)}
                onChange={(event) => {
                  setPlaying(false)
                  const next = Number(event.target.value)
                  cursorRef.current = next
                  setCursor(next)
                }}
                disabled={frames.length < 2}
                aria-label="posição do scrub da telemetria"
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
        </>
      ) : (
        <>
          <div className="detail-block">
            <span className="detail-label">métricas</span>
            <ul className="detail-list">
              <li>
                <span>cpu</span>
                <span>{node.metrics.cpu}%</span>
              </li>
              <li>
                <span>mem</span>
                <span>{node.metrics.mem}%</span>
              </li>
              {node.metrics.disk !== undefined && (
                <li>
                  <span>disco</span>
                  <span>{node.metrics.disk}%</span>
                </li>
              )}
              {node.metrics.boardTempC !== undefined && (
                <li>
                  <span>placa</span>
                  <span>{node.metrics.boardTempC} °C</span>
                </li>
              )}
              {node.metrics.netIn !== undefined && (
                <li>
                  <span>rede in/out</span>
                  <span>
                    {node.metrics.netIn} / {node.metrics.netOut ?? 0} Mb/s
                  </span>
                </li>
              )}
            </ul>
          </div>

          <div className="detail-block">
            <span className="detail-label">serviços</span>
            {node.services.length === 0 ? (
              <p className="muted small">nenhum serviço de usuário neste nó</p>
            ) : (
              <ul className="detail-list">
                {node.services.map((service) => (
                  <li key={service.name}>
                    <span>
                      {service.name}
                      {service.unit ? <em className="muted"> · {service.unit}</em> : null}
                    </span>
                    <span>
                      {service.state}
                      {service.port !== undefined ? ` · :${service.port}` : ''}
                      {service.restartCount > 0 ? ` · ${service.restartCount} restart(s)` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="detail-block">
            <span className="detail-label">arquivos</span>
            <ul className="detail-list">
              {Object.values(node.files).map((file) => (
                <li key={file.path}>
                  <span className="detail-path">{file.path}</span>
                  <span className="muted small">
                    {lineCount(file.content)} linha(s)
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </div>
  )
}
