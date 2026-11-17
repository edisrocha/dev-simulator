import type { LogEvent } from '../sim/types'

export function LogPanel({ events }: { events: LogEvent[] }) {
  return (
    <div className="log-panel">
      <div className="log-head">
        <span>log do turno</span>
        <span className="muted">{events.length} linha(s)</span>
      </div>
      <div className="log-body">
        {events.length === 0 ? (
          <p className="muted small">
            Seu código pode escrever aqui com <code>io.log(...)</code>. O log sai com o instante
            simulado de cada chamada.
          </p>
        ) : (
          events.map((e, i) => (
            <div key={i} className="log-line">
              <span className="log-t">{e.t.toFixed(2)}s</span>
              <span className={e.level === 'warn' ? 'log-warn' : ''}>{e.msg}</span>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
