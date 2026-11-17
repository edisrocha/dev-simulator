import { useEffect, useRef } from 'react'
import { SEAL_MAX_C, SEAL_MIN_C } from '../sim/plant'
import type { Frame } from '../sim/types'

const W = 880
const H = 200
const PAD_L = 44
const PAD_R = 44
const PAD_T = 30
const PAD_B = 34
const TEMP_MAX = 220

interface Props {
  frames: Frame[]
  cursor: number
  duration: number
}

export function Telemetry({ frames, cursor, duration }: Props) {
  const ref = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = W * dpr
    canvas.height = H * dpr
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    paint(ctx, frames, cursor, duration)
  }, [frames, cursor, duration])

  return <canvas ref={ref} style={{ width: '100%', height: 'auto' }} aria-label="Telemetria do turno" />
}

function paint(ctx: CanvasRenderingContext2D, frames: Frame[], cursor: number, duration: number) {
  const plotW = W - PAD_L - PAD_R
  const plotH = H - PAD_T - PAD_B
  const total = Math.max(duration, 1)
  const tx = (t: number) => PAD_L + (t / total) * plotW
  const ty = (temp: number) => PAD_T + plotH - (Math.min(temp, TEMP_MAX) / TEMP_MAX) * plotH

  ctx.fillStyle = '#0b0f14'
  ctx.fillRect(0, 0, W, H)

  // janela de selagem
  ctx.fillStyle = 'rgba(63,185,80,0.06)'
  ctx.fillRect(PAD_L, ty(SEAL_MAX_C), plotW, ty(SEAL_MIN_C) - ty(SEAL_MAX_C))
  ctx.strokeStyle = 'rgba(63,185,80,0.18)'
  ctx.setLineDash([2, 6])
  ctx.beginPath()
  ctx.moveTo(PAD_L, ty(SEAL_MIN_C) + 0.5)
  ctx.lineTo(PAD_L + plotW, ty(SEAL_MIN_C) + 0.5)
  ctx.moveTo(PAD_L, ty(SEAL_MAX_C) + 0.5)
  ctx.lineTo(PAD_L + plotW, ty(SEAL_MAX_C) + 0.5)
  ctx.stroke()
  ctx.setLineDash([])

  // eixos
  ctx.strokeStyle = '#21262d'
  ctx.lineWidth = 1
  for (let temp = 55; temp <= TEMP_MAX; temp += 55) {
    const y = Math.round(ty(temp)) + 0.5
    ctx.beginPath()
    ctx.moveTo(PAD_L, y)
    ctx.lineTo(PAD_L + plotW, y)
    ctx.stroke()
    ctx.fillStyle = '#484f58'
    ctx.font = '10px ui-monospace, monospace'
    ctx.fillText(String(temp), 14, y + 3)
  }
  for (let t = 0; t <= total; t += 20) {
    const x = Math.round(tx(t)) + 0.5
    ctx.strokeStyle = '#161b22'
    ctx.beginPath()
    ctx.moveTo(x, PAD_T)
    ctx.lineTo(x, PAD_T + plotH)
    ctx.stroke()
    ctx.fillStyle = '#484f58'
    ctx.fillText(`${t}s`, x - 8, 14)
  }

  const end = Math.min(frames.length, Math.max(1, cursor + 1))
  const visible = frames.slice(0, end)

  // faixa do relé (abaixo do gráfico)
  const stripY = PAD_T + plotH + 14
  for (const f of visible) {
    if (!f.heaterOn) continue
    const x = tx(f.t)
    ctx.fillStyle = 'rgba(255,166,87,0.6)'
    ctx.fillRect(x, stripY, Math.max(1, plotW / Math.max(visible.length, 1)), 4)
  }
  ctx.fillStyle = '#484f58'
  ctx.font = '10px ui-monospace, monospace'
  ctx.fillText('relé', 14, stripY + 5)
  ctx.fillStyle = 'rgba(255,166,87,0.6)'
  ctx.fillRect(PAD_L, stripY + 1, 10, 2)

  // contagem de seladas (eixo direito)
  const maxSealed = Math.max(1, ...frames.map((f) => f.spawned))
  ctx.strokeStyle = 'rgba(88,166,255,0.55)'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  visible.forEach((f, i) => {
    const y = PAD_T + plotH - (f.sealed / maxSealed) * plotH * 0.55
    if (i === 0) ctx.moveTo(tx(f.t), y)
    else ctx.lineTo(tx(f.t), y)
  })
  ctx.stroke()

  // temperatura
  ctx.strokeStyle = '#3fb950'
  ctx.lineWidth = 2.5
  ctx.beginPath()
  visible.forEach((f, i) => {
    if (i === 0) ctx.moveTo(tx(f.t), ty(f.tempC))
    else ctx.lineTo(tx(f.t), ty(f.tempC))
  })
  ctx.stroke()

  // cursor
  const current = frames[Math.max(0, end - 1)]
  if (current) {
    const x = tx(current.t)
    ctx.strokeStyle = 'rgba(230,237,243,0.35)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(x, PAD_T)
    ctx.lineTo(x, PAD_T + plotH)
    ctx.stroke()
    ctx.fillStyle = '#e6edf3'
    ctx.beginPath()
    ctx.arc(x, ty(current.tempC), 3, 0, Math.PI * 2)
    ctx.fill()
  }

  // legenda
  ctx.font = '10px ui-monospace, monospace'
  ctx.fillStyle = '#3fb950'
  ctx.fillText('— temperatura', PAD_L + plotW - 210, PAD_T + 12)
  ctx.fillStyle = 'rgba(88,166,255,0.85)'
  ctx.fillText('— seladas', PAD_L + plotW - 110, PAD_T + 12)
}
