import { ShellError } from './error'

export interface Command {
  cmd: string
  args: string[]
}

/** Um comando por linha. Nada de compor comandos neste console. */
const METACHARS = new Set([';', '|', '&', '>', '<', '$', '`', '*', '?'])

export function tokenize(input: string): string[] {
  const tokens: string[] = []
  let current = ''
  let started = false
  let quote: '"' | "'" | null = null

  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charAt(i)

    if (quote !== null) {
      if (ch === '\\' && quote === '"' && i + 1 < input.length) {
        current += input.charAt(i + 1)
        started = true
        i += 1
        continue
      }
      if (ch === quote) {
        quote = null
        continue
      }
      current += ch
      started = true
      continue
    }

    if (ch === '"' || ch === "'") {
      quote = ch
      started = true
      continue
    }
    if (ch === '\\' && i + 1 < input.length) {
      current += input.charAt(i + 1)
      started = true
      i += 1
      continue
    }
    if (ch === ' ' || ch === '\t') {
      if (started) {
        tokens.push(current)
        current = ''
        started = false
      }
      continue
    }
    if (METACHARS.has(ch)) {
      throw new ShellError(
        `caractere "${ch}" não é suportado: um comando por linha, sem pipes, redirecionamento nem glob`,
      )
    }

    current += ch
    started = true
  }

  if (quote !== null) throw new ShellError('aspas não fechadas')
  if (started) tokens.push(current)
  return tokens
}

/** null = linha em branco. */
export function parse(input: string): Command | null {
  const tokens = tokenize(input)
  const cmd = tokens[0]
  if (cmd === undefined) return null
  return { cmd, args: tokens.slice(1) }
}
