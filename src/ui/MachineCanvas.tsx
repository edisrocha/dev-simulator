import { useEffect, useRef } from 'react'
import { EXIT_X, SEAL_MAX_C, SEAL_MIN_C, STATION_X } from '../sim/plant'
import type { Frame } from '../sim/types'

const W = 880
const H = 300
const BELT_TOP = 200
const BELT_BOTTOM = 238
const X0 = 60
const X1 = 840
const FLOOR_SPAN = X1 - X0

const toScreen = (x: number) => X0 + (Math.min(x, EXIT_X) / EXIT_X) * FLOOR_SPAN

export function MachineCanvas({ frame }: { frame: Frame | null }) {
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
    paint(ctx, frame)
  }, [frame])

  return <canvas ref={ref} style={{ width: '100%', height: 'auto' }} aria-label="Máquina SEL-1" />
}

function paint(ctx: CanvasRenderingContext2D, frame: Frame | null) {
  const temp = frame?.tempC ?? 25
  const armPos = frame?.armPos ?? 0
  const encoder = frame?.encoder ?? 0

  ctx.fillStyle = '#0b0f14'
  ctx.fillRect(0, 0, W, H)

  // grade de fundo
  ctx.strokeStyle = '#111820'
  ctx.lineWidth = 1
  for (let x = 0; x <= W; x += 40) {
    ctx.beginPath()
    ctx.moveTo(x + 0.5, 0)
    ctx.lineTo(x + 0.5, H)
    ctx.stroke()
  }
  for (let y = 0; y <= H; y += 40) {
    ctx.beginPath()
    ctx.moveTo(0, y + 0.5)
    ctx.lineTo(W, y + 0.5)
    ctx.stroke()
  }

  const stationX = toScreen(STATION_X)

  // resistência do forno sob o batente
  const heat = Math.min(1, Math.max(0, (temp - 25) / 185))
  const heaterOn = frame?.heaterOn ?? false
  ctx.save()
  ctx.shadowColor = `rgba(255, ${Math.round(120 + 90 * heat)}, 40, ${heaterOn ? 0.9 : 0.35})`
  ctx.shadowBlur = 14 + 22 * heat
  ctx.fillStyle = heaterOn
    ? `rgb(255, ${Math.round(90 + 110 * heat)}, 40)`
    : `rgb(${Math.round(70 + 60 * heat)}, ${Math.round(30 + 30 * heat)}, 26)`
  ctx.beginPath()
  ctx.roundRect(stationX - 70, BELT_BOTTOM + 6, 140, 12, 4)
  ctx.fill()
  ctx.restore()

  // esteira
  ctx.fillStyle = '#1b232e'
  ctx.beginPath()
  ctx.roundRect(X0, BELT_TOP, FLOOR_SPAN, BELT_BOTTOM - BELT_TOP, 8)
  ctx.fill()

  // faixas em movimento
  const offset = (encoder * 0.24) % 40
  ctx.strokeStyle = '#2b3542'
  ctx.lineWidth = 3
  for (let x = X0 - 40 + offset; x < X1 + 40; x += 40) {
    ctx.beginPath()
    ctx.moveTo(x, BELT_TOP + 4)
    ctx.lineTo(x + 10, BELT_BOTTOM - 4)
    ctx.stroke()
  }

  // roletes
  ctx.fillStyle = '#39424f'
  for (let x = X0 + 14; x < X1; x += 60) {
    ctx.beginPath()
    ctx.arc(x, (BELT_TOP + BELT_BOTTOM) / 2, 9, 0, Math.PI * 2)
    ctx.fill()
  }

  // batente físico
  ctx.fillStyle = '#4b5563'
  ctx.fillRect(stationX + 26, BELT_TOP - 26, 6, 30)
  ctx.fillStyle = '#6b7280'
  ctx.font = '10px ui-monospace, monospace'
  ctx.fillText('BATENTE', stationX + 12, BELT_TOP - 32)

  // peças
  const items = frame?.items ?? []
  for (const item of items) {
    const cx = toScreen(item.x)
    const jammed = !item.sealed && item.x >= STATION_X - 0.001
    ctx.fillStyle = item.sealed ? '#123322' : '#232b36'
    ctx.strokeStyle = item.sealed ? '#3fb950' : jammed ? '#f85149' : '#8b949e'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.roundRect(cx - 18, BELT_TOP - 38, 36, 38, 3)
    ctx.fill()
    ctx.stroke()
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(cx - 12, BELT_TOP - 30)
    ctx.lineTo(cx + 12, BELT_TOP - 30)
    ctx.stroke()
  }

  // braço selador
  const armBottom = 70 + (armPos / 100) * 130
  ctx.fillStyle = '#374151'
  ctx.fillRect(stationX - 7, 0, 14, armBottom - 24)
  ctx.fillStyle = '#c9d1d9'
  ctx.beginPath()
  ctx.roundRect(stationX - 44, armBottom - 24, 88, 24, 4)
  ctx.fill()
  ctx.fillStyle = '#8b949e'
  ctx.fillRect(stationX - 44, armBottom - 6, 88, 4)

  // leituras
  ctx.fillStyle = '#6e7681'
  ctx.font = '11px ui-monospace, monospace'
  ctx.fillText('SEL-1', 20, 24)

  const inWindow = temp >= SEAL_MIN_C && temp <= SEAL_MAX_C
  ctx.fillStyle = inWindow ? '#3fb950' : temp < SEAL_MIN_C ? '#58a6ff' : '#f85149'
  ctx.font = 'bold 30px ui-monospace, monospace'
  ctx.fillText(`${temp.toFixed(1)}`, 20, 62)
  ctx.font = '11px ui-monospace, monospace'
  ctx.fillStyle = '#6e7681'
  ctx.fillText('°C no forno', 20, 78)

  const sealed = frame?.sealed ?? 0
  const spawned = frame?.spawned ?? 0
  const jammed = frame?.jammed ?? 0
  ctx.font = '12px ui-monospace, monospace'
  ctx.fillStyle = '#8b949e'
  ctx.fillText(`seladas  ${sealed}/${spawned}`, 20, 110)
  ctx.fillStyle = jammed > 0 ? '#f85149' : '#8b949e'
  ctx.fillText(`paradas   ${jammed}`, 20, 128)
  ctx.fillStyle = '#8b949e'
  ctx.fillText(`esteira   ${frame?.beltPwm ?? 0}/255`, 20, 146)

  // janela de selagem
  ctx.fillStyle = 'rgba(63,185,80,0.08)'
  ctx.fillRect(600, 30, 240, 40)
  ctx.fillStyle = '#6e7681'
  ctx.fillText(`janela de selagem ${SEAL_MIN_C}–${SEAL_MAX_C} °C`, 610, 46)
  ctx.fillStyle = inWindow ? '#3fb950' : '#484f58'
  ctx.beginPath()
  ctx.arc(620, 58, 4, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#8b949e'
  ctx.fillText(inWindow ? 'pronta para prensar' : 'fora da janela', 632, 62)
}
