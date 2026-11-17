import { HAL_DOCS } from '../sim/hal'
import type { Scenario } from '../game/scenario'
import type { Ticket } from '../game/tickets/ticket'

interface Props {
  ticket: Ticket
  scenario: Scenario
  hintLevel: number
  onHint: () => void
  /** coluna do meio: chamado precisa caber ao lado do editor */
  compact?: boolean
}

export function TicketPanel({ ticket, scenario, hintLevel, onHint, compact = false }: Props) {
  const { goals, hints } = scenario
  return (
    <div className="card ticket">
      <div className="ticket-head">
        <span className="chip">{ticket.id}</span>
      </div>
      <h1>{ticket.title}</h1>
      <p className="symptom">{ticket.symptom}</p>

      <div className={compact ? 'ticket-more' : undefined}>
        {compact ? (
          <details className="ticket-details">
            <summary>contexto do turno e contrato da máquina (io)</summary>
            <Goals goals={goals} />
            <IoDocs />
          </details>
        ) : (
          <>
            <Goals goals={goals} />
            <IoDocs />
          </>
        )}
      </div>

      <div className="hints">
        <button className="ghost" onClick={onHint} disabled={hintLevel >= hints.length}>
          {hintLevel === 0 ? 'Pedir dica' : `Próxima dica (${hintLevel}/${hints.length})`}
        </button>
        {hints.slice(0, hintLevel).map((h, i) => (
          <p className="hint" key={i}>
            <span className="hint-n">{i + 1}</span>
            {h}
          </p>
        ))}
      </div>
    </div>
  )
}

function Goals({ goals }: { goals: Scenario['goals'] }) {
  return (
    <div className="goals">
      <span className="goals-title">O que conta como turno bom</span>
      <ul>
        <li>pelo menos {Math.round(goals.minSealedRatio * 100)}% das embalagens seladas</li>
        <li>o forno nunca dispara o limite térmico</li>
        <li>nenhuma peça trava no batente por mais de {goals.maxStallSec} s</li>
      </ul>
    </div>
  )
}

function IoDocs() {
  return (
    <details className="io-docs">
      <summary>Contrato da máquina (io)</summary>
      <div className="io-list">
        {HAL_DOCS.map((doc) => (
          <div key={doc.sig} className="io-row">
            <code>{doc.sig}</code>
            <span>{doc.desc}</span>
            {doc.caveat && <em className="warn">{doc.caveat}</em>}
          </div>
        ))}
      </div>
    </details>
  )
}
