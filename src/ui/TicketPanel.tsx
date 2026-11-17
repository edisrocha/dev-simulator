import { HAL_DOCS } from '../sim/hal'
import type { Scenario } from '../game/scenario'

interface Props {
  scenario: Scenario
  hintLevel: number
  onHint: () => void
}

export function TicketPanel({ scenario, hintLevel, onHint }: Props) {
  const { meta, goals, hints } = scenario
  return (
    <div className="card">
      <div className="ticket-head">
        <span className="chip">turno {meta.chapter}</span>
        <span className="muted small">{meta.ticket}</span>
      </div>
      <h1>{meta.title}</h1>
      <p className="symptom">{meta.symptom}</p>

      <div className="goals">
        <span className="goals-title">O que conta como turno bom</span>
        <ul>
          <li>pelo menos {Math.round(goals.minSealedRatio * 100)}% das embalagens seladas</li>
          <li>o forno nunca dispara o limite térmico</li>
          <li>nenhuma peça trava no batente por mais de {goals.maxStallSec} s</li>
        </ul>
      </div>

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
