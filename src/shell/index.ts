import { COMMANDS } from './commands'
import type { ShellCtx, ShellResult } from './commands'
import { ShellError } from './error'
import { parse } from './parse'
import type { Command } from './parse'

export { COMMANDS, HELP } from './commands'
export type { HelpEntry, ShellCtx, ShellLine, ShellResult } from './commands'
export { ShellError } from './error'
export { parse, tokenize } from './parse'
export { basenameOf, getFile, isDir, listDir, normalizePath, parentOf, resolvePath } from './paths'

const message = (err: unknown) => (err instanceof Error ? err.message : String(err))

/**
 * Executa uma linha do console.
 *
 * Contrato: nada aqui muta o mundo. Comandos devolvem linhas e, no máximo,
 * intenções (`host`, `focus`) que a UI decide aplicar. Um bug no console não
 * consegue corromper o parque.
 */
export function runShell(input: string, ctx: ShellCtx): ShellResult {
  let command: Command | null
  try {
    command = parse(input)
  } catch (err) {
    return { lines: [{ kind: 'err', text: message(err) }] }
  }

  if (command === null) return { lines: [] }

  const handler = COMMANDS.get(command.cmd)
  if (handler === undefined) {
    return {
      lines: [
        { kind: 'err', text: `comando não encontrado: ${command.cmd}` },
        { kind: 'meta', text: 'use help para ver os 11 comandos' },
      ],
    }
  }

  try {
    return handler(command.args, ctx)
  } catch (err) {
    if (err instanceof ShellError) return { lines: [{ kind: 'err', text: err.message }] }
    // erro de programação, não de uso: dizer isso em voz alta evita caçar
    // um bug de verdade achando que o jogador digitou errado
    return { lines: [{ kind: 'err', text: `erro interno do console: ${message(err)}` }] }
  }
}
