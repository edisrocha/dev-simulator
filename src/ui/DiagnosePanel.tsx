import type { Hypothesis } from '../game/scenario'

interface Props {
  hypotheses: Hypothesis[]
  wrong: string[]
  onPick: (h: Hypothesis) => void
}

export function DiagnosePanel({ hypotheses, wrong, onPick }: Props) {
  return (
    <div className="card diagnose">
      <h2>Diagnóstico antes do patch</h2>
      <p className="muted small">
        Você já viu o comportamento. Escolha a causa raiz antes de tocar no código — no plantão real,
        quem edita sem hipótese só muda o sintoma de lugar.
      </p>
      <div className="hypotheses">
        {hypotheses.map((h) => {
          const missed = wrong.includes(h.id)
          return (
            <button
              key={h.id}
              className={`hypothesis ${missed ? 'missed' : ''}`}
              disabled={missed}
              onClick={() => onPick(h)}
            >
              {h.label}
              {missed && <span className="tag">descartada</span>}
            </button>
          )
        })}
      </div>
      {wrong.length > 0 && (
        <p className="muted small">
          Uma hipótese descartada custa credibilidade no plantão. Use a telemetria para eliminar as
          outras antes de tentar de novo.
        </p>
      )}
    </div>
  )
}
