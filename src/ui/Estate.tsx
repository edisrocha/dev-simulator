import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createBusIndex, indexBus, statusOfTrace, traceOf } from '../world/events'
import { ledForState } from '../world/model'
import type { Led, NodeKind, Tier, World } from '../world/model'
import type { WorldFrame } from '../world/simulate'
import { NodeDetail } from './NodeDetail'

/**
 * O parque na tela: três tiers (as mesmas camadas do diagnóstico), cartões com
 * LED **e** texto de status, e os links entre nós desenhados finos.
 *
 * O cartão selecionado é o host do terminal — não existe seleção paralela.
 */

const TIERS: Array<{ id: Tier; label: string; note: string }> = [
  { id: 'shopfloor', label: 'chão de fábrica', note: 'máquina e painel' },
  { id: 'network', label: 'rede', note: 'enlace da linha' },
  { id: 'servers', label: 'servidores', note: 'MES, banco e arquivo' },
]

/** Tag curta por tipo: o jogador reconhece o nó pela forma, não pela cor. */
const KIND_TAG: Record<NodeKind, string> = {
  plc: 'PLC',
  desktop: 'PC',
  server: 'SRV',
  db: 'DB',
  router: 'RT',
  switch: 'SW',
  nas: 'NAS',
  ups: 'UPS',
  printer: 'PRN',
  camera: 'CAM',
}

interface Point {
  x: number
  y: number
}

interface Geometry {
  width: number
  height: number
  points: Record<string, Point>
}

const sameGeometry = (a: Geometry, b: Geometry): boolean => {
  if (Math.abs(a.width - b.width) > 0.5 || Math.abs(a.height - b.height) > 0.5) return false
  const keys = Object.keys(b.points)
  if (keys.length !== Object.keys(a.points).length) return false
  return keys.every((key) => {
    const pa = a.points[key]
    const pb = b.points[key]
    if (!pa || !pb) return false
    return Math.abs(pa.x - pb.x) <= 0.5 && Math.abs(pa.y - pb.y) <= 0.5
  })
}

interface Props {
  world: World
  selected: string
  onSelect: (nodeId: string) => void
  frames: WorldFrame[]
  duration: number
}

export function Estate({ world, selected, onSelect, frames, duration }: Props) {
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const cardRefs = useRef(new Map<string, HTMLButtonElement>())
  const [geometry, setGeometry] = useState<Geometry>({ width: 0, height: 0, points: {} })

  const statuses = useRef(new Map<string, { status: string; led: Led }>()).current

  // Um índice do bus por render do mundo; o cartão lê o último evento do nó.
  statuses.clear()
  const busIndex = createBusIndex()
  indexBus(world.bus, busIndex)
  for (const node of world.nodes) {
    statuses.set(node.id, {
      status: statusOfTrace(node, traceOf(busIndex, node.id), world.t),
      led: ledForState(node.state),
    })
  }
  const stateNow = new Map(world.nodes.map((node) => [node.id, node.state] as const))

  const measure = useCallback(() => {
    const body = bodyRef.current
    if (!body) return
    const base = body.getBoundingClientRect()
    const points: Record<string, Point> = {}
    for (const node of world.nodes) {
      const el = cardRefs.current.get(node.id)
      if (!el) continue
      const rect = el.getBoundingClientRect()
      points[node.id] = {
        x: rect.left - base.left + rect.width / 2,
        y: rect.top - base.top + rect.height / 2,
      }
    }
    const next: Geometry = { width: base.width, height: base.height, points }
    setGeometry((prev) => (sameGeometry(prev, next) ? prev : next))
  }, [world.nodes])

  useLayoutEffect(() => {
    measure()
  })

  useEffect(() => {
    const body = bodyRef.current
    if (!body) return
    window.addEventListener('resize', measure)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(body)
    return () => {
      window.removeEventListener('resize', measure)
      observer?.disconnect()
    }
  }, [measure])

  const selectedNode = world.nodes.find((node) => node.id === selected) ?? world.nodes[0]

  return (
    <section className="zone zone-estate" aria-label="Parque de máquinas">
      <header className="zone-head">
        <span className="zone-title">parque</span>
        <span className="muted small">clique conecta o terminal</span>
      </header>

      <div className="estate-main">
        <div className="estate-body" ref={bodyRef}>
          <svg
          className="estate-links"
          width={Math.max(0, geometry.width)}
          height={Math.max(0, geometry.height)}
          aria-hidden="true"
        >
          {world.links.map((link) => {
            const from = geometry.points[link.from]
            const to = geometry.points[link.to]
            if (!from || !to) return null
            return (
              <line
                key={`${link.from}-${link.to}`}
                className={`estate-link estate-link-${link.state}`}
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
              />
            )
          })}
        </svg>

        {TIERS.map((tier) => {
          const nodes = world.nodes.filter((node) => node.tier === tier.id)
          if (nodes.length === 0) return null
          return (
            <div className="tier" key={tier.id}>
              <div className="tier-head">
                <span className="tier-label">{tier.label}</span>
                <span className="tier-note">{tier.note}</span>
              </div>
              <div className="tier-body">
                {nodes.map((node) => {
                  const info = statuses.get(node.id)
                  const led = info?.led ?? 'ok'
                  return (
                    <button
                      key={node.id}
                      ref={(el) => {
                        if (el) cardRefs.current.set(node.id, el)
                        else cardRefs.current.delete(node.id)
                      }}
                      className={`node-card ${selected === node.id ? 'selected' : ''} node-${stateNow.get(node.id) ?? 'ok'}`}
                      onClick={() => onSelect(node.id)}
                      aria-pressed={selected === node.id}
                    >
                      <span className="node-top">
                        <span className={`led led-${led}`} aria-hidden="true" />
                        <span className="node-status" title={info?.status ?? ''}>
                          {info?.status ?? ''}
                        </span>
                        <span className="node-tag">{KIND_TAG[node.kind]}</span>
                      </span>
                      <span className="node-host">{node.hostname}</span>
                      <span className="node-ip">{node.ip}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
        </div>

        {selectedNode ? (
          <NodeDetail node={selectedNode} frames={frames} duration={duration} />
        ) : null}
      </div>
    </section>
  )
}
