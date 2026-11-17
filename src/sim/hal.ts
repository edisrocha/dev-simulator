/** Contrato entre o código do jogador e a máquina. */
export interface Hal {
  /** Segundo simulado desde o início do turno. */
  now(): number
  /** Temperatura do forno em °C. Pode falhar: retorna undefined. */
  readTemp(): number | undefined
  /** true quando há uma peça no batente de selagem. */
  itemPresent(): boolean
  /** Posição do encoder da esteira, 0..4095 (dá a volta). */
  readEncoder(): number
  /** Velocidade da esteira, 0..255. */
  setBelt(pwm: number): void
  /** Liga/desliga a resistência do forno. */
  setHeater(on: boolean): void
  /** Posição do braço selador, 0 (acima) a 100 (prensado). */
  setArm(pos: number): void
  /** Escreve no log do turno. */
  log(...args: unknown[]): void
}

export interface HalDoc {
  sig: string
  desc: string
  caveat?: string
}

export const HAL_DOCS: HalDoc[] = [
  { sig: 'io.now()', desc: 'Segundo simulado desde o início do turno.' },
  {
    sig: 'io.readTemp()',
    desc: 'Temperatura do forno em °C (resolução 0,1 °C).',
    caveat: 'A leitura pode falhar e devolver undefined.',
  },
  {
    sig: 'io.itemPresent()',
    desc: 'true quando há peça encostada no batente de selagem.',
  },
  {
    sig: 'io.readEncoder()',
    desc: 'Posição acumulada da esteira em ticks, 0..4095. Dá a volta em 4096.',
  },
  {
    sig: 'io.setBelt(pwm)',
    desc: 'Velocidade da esteira, 0..255. Valores fora da faixa são limitados.',
  },
  {
    sig: 'io.setHeater(on)',
    desc: 'Liga/desliga a resistência. O forno tem inércia térmica.',
  },
  {
    sig: 'io.setArm(pos)',
    desc: 'Braço selador: 0 = acima, 100 = prensado. Leva ~0,5 s para percorrer.',
  },
  { sig: 'io.log(...args)', desc: 'Escreve no log do turno, com o instante simulado.' },
]
