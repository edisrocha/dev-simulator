import { eventsFor } from '../world/events'
import { CONTROLLER_PATH, getNode } from '../world/model'
import type { BusEvent, Device, Level, World } from '../world/model'
import { ShellError } from './error'
import { getFile, listDir, resolvePath } from './paths'

export interface ShellLine {
  kind: 'out' | 'err' | 'meta'
  text: string
  /** só para colorir: warn/error saem do bus, nunca inventados aqui */
  level?: Level
  /** arquivo:linha — a UI transforma em atalho para o editor */
  link?: { file: string; line: number }
}

export interface ShellCtx {
  /** nó em que o jogador está conectado */
  host: string
  world: World
}

export interface ShellResult {
  lines: ShellLine[]
  /** `ssh` bem-sucedido: nó de destino */
  host?: string
  /** `edit`: arquivo que a UI deve abrir no editor */
  focus?: { path: string; line?: number }
  /** `reboot`: nó que a UI deve reiniciar (o console não muta o mundo) */
  reboot?: string
}

type Handler = (args: string[], ctx: ShellCtx) => ShellResult

const out = (text: string, extra: Omit<ShellLine, 'kind' | 'text'> = {}): ShellLine => ({
  kind: 'out',
  text,
  ...extra,
})
const fail = (text: string): ShellLine => ({ kind: 'err', text })
const note = (text: string): ShellLine => ({ kind: 'meta', text })

const filesOf = (ctx: ShellCtx) => getNode(ctx.world, ctx.host).files

const levelOf = (level: Level): Level | undefined => (level === 'info' ? undefined : level)

function takeNumber(value: string | undefined, flag: string): number {
  if (value === undefined) throw new ShellError(`${flag} espera um número`)
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new ShellError(`${flag} espera um inteiro ≥ 0, recebeu "${value}"`)
  }
  return parsed
}

/** Corta a quebra de linha final: um arquivo de 3 linhas não tem 4. */
function splitLines(content: string): string[] {
  if (content === '') return []
  const body = content.endsWith('\n') ? content.slice(0, -1) : content
  return body.split('\n')
}

export interface HelpEntry {
  usage: string
  desc: string
}

/**
 * Onze comandos, cada um justificado por uma pergunta que o jogador precisa
 * fazer em algum turno. Nada de `find`, `ps` ou `netstat` "porque é legal".
 */
export const HELP: HelpEntry[] = [
  { usage: 'help [comando]', desc: 'esta lista' },
  { usage: 'ls [caminho]', desc: 'o que existe neste nó' },
  { usage: 'cat [-n] <arquivo>', desc: 'o arquivo inteiro' },
  { usage: 'tail [-n N] <arquivo>', desc: 'as últimas N linhas (padrão 10)' },
  { usage: 'grep [-i] <padrão> <arquivo>', desc: 'procura e devolve a linha certa' },
  { usage: 'journalctl [-u unidade] [-n N] [--since S]', desc: 'o log do sistema deste nó' },
  { usage: 'dmesg [-n N]', desc: 'só o kernel' },
  { usage: 'sensors', desc: 'o que o hardware expõe ao SO' },
  { usage: 'ssh <host>', desc: 'vai para outro nó, por nome ou IP' },
  { usage: 'edit <arquivo>', desc: 'abre o arquivo no editor' },
  { usage: 'reboot [host]', desc: 'reinicia o nó — o código não muda' },
]

function cmdHelp(args: string[]): ShellResult {
  const want = args[0]
  if (want !== undefined) {
    const entry = HELP.find((e) => e.usage.split(' ')[0] === want)
    if (entry === undefined) return { lines: [fail(`help: não conheço "${want}"`)] }
    return { lines: [out(entry.usage), note(entry.desc)] }
  }
  const width = Math.max(...HELP.map((e) => e.usage.length))
  return {
    lines: [
      note('console de plantão — um comando por linha'),
      ...HELP.map((e) => out(`${e.usage.padEnd(width)}   ${e.desc}`)),
      note('ler não custa nada. só derrubar serviço custa tempo de linha.'),
    ],
  }
}

function cmdLs(args: string[], ctx: ShellCtx): ShellResult {
  if (args.length > 1) throw new ShellError('uso: ls [caminho]')
  const files = filesOf(ctx)
  const path = resolvePath(args[0] ?? '/')

  const file = getFile(files, path)
  if (file) return { lines: [out(file.path)] }

  const entries = listDir(files, path)
  if (entries.length === 0) return { lines: [fail(`ls: ${path}: diretório ou arquivo inexistente`)] }

  return { lines: entries.map((entry) => out(entry.dir ? `${entry.name}/` : entry.name)) }
}

function cmdCat(args: string[], ctx: ShellCtx): ShellResult {
  let numbered = false
  let path: string | undefined

  for (const arg of args) {
    if (arg === '-n') {
      numbered = true
      continue
    }
    if (arg.startsWith('-') && arg !== '-') throw new ShellError(`cat: opção desconhecida: ${arg}`)
    if (path !== undefined) throw new ShellError('uso: cat [-n] <arquivo>')
    path = arg
  }
  if (path === undefined) throw new ShellError('uso: cat [-n] <arquivo>')

  const file = getFile(filesOf(ctx), path)
  if (!file) return { lines: [fail(`cat: ${path}: arquivo inexistente`)] }

  const rows = splitLines(file.content)
  const width = String(rows.length).length
  return {
    lines: rows.map((text, index) =>
      out(numbered ? `${String(index + 1).padStart(width)}  ${text}` : text),
    ),
  }
}

function cmdTail(args: string[], ctx: ShellCtx): ShellResult {
  let count = 10
  let path: string | undefined

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? ''
    if (arg === '-n') {
      count = takeNumber(args[i + 1], arg)
      i += 1
      continue
    }
    if (/^-\d+$/.test(arg)) {
      count = Number(arg.slice(1))
      continue
    }
    if (arg.startsWith('-n') && arg.length > 2) {
      count = takeNumber(arg.slice(2), '-n')
      continue
    }
    if (arg.startsWith('-') && arg !== '-') throw new ShellError(`tail: opção desconhecida: ${arg}`)
    if (path !== undefined) throw new ShellError('uso: tail [-n N] <arquivo>')
    path = arg
  }
  if (path === undefined) throw new ShellError('uso: tail [-n N] <arquivo>')

  const file = getFile(filesOf(ctx), path)
  if (!file) return { lines: [fail(`tail: ${path}: arquivo inexistente`)] }

  const rows = splitLines(file.content)
  return { lines: rows.slice(Math.max(0, rows.length - count)).map((text) => out(text)) }
}

function cmdGrep(args: string[], ctx: ShellCtx): ShellResult {
  let ignoreCase = false
  const rest: string[] = []

  for (const arg of args) {
    if (arg === '-i') {
      ignoreCase = true
      continue
    }
    if (arg.startsWith('-') && arg !== '-') throw new ShellError(`grep: opção desconhecida: ${arg}`)
    rest.push(arg)
  }

  const pattern = rest[0]
  const path = rest[1]
  if (pattern === undefined || path === undefined) {
    throw new ShellError('uso: grep [-i] <padrão> <arquivo>')
  }

  const file = getFile(filesOf(ctx), path)
  if (!file) return { lines: [fail(`grep: ${path}: arquivo inexistente`)] }

  let expr: RegExp
  try {
    expr = new RegExp(pattern, ignoreCase ? 'i' : '')
  } catch {
    throw new ShellError(`grep: padrão inválido: ${pattern}`)
  }

  const hits: ShellLine[] = []
  const rows = splitLines(file.content)
  for (let i = 0; i < rows.length; i += 1) {
    const text = rows[i] ?? ''
    if (!expr.test(text)) continue
    // o número da linha é sempre visível: é dele que sai o link para o editor
    hits.push(
      out(`${String(i + 1).padStart(3)}: ${text}`, { link: { file: file.path, line: i + 1 } }),
    )
  }

  if (hits.length === 0) return { lines: [note(`grep: nenhuma linha casou com "${pattern}"`)] }
  return { lines: hits }
}

function journalLine(event: BusEvent): ShellLine {
  const stamp = `${event.t.toFixed(1)}s`.padStart(7)
  const tag = (event.unit ?? event.source).padEnd(16)
  const body = `${stamp} ${tag} ${event.msg}`
  return out(event.origin ? `${body}  → ${event.origin.file}:${event.origin.line}` : body, {
    level: levelOf(event.level),
    link: event.origin,
  })
}

function suggestUnit(ctx: ShellCtx, unit: string): string | null {
  const withSuffix = unit.endsWith('.service') ? null : `${unit}.service`
  const inBus = (name: string) =>
    ctx.world.bus.some((e) => e.nodeId === ctx.host && e.unit === name)

  if (withSuffix !== null && inBus(withSuffix)) return `a unidade ${withSuffix} existe neste nó`

  const units = [
    ...new Set(
      ctx.world.bus.flatMap((e) => (e.nodeId === ctx.host && e.unit ? [e.unit] : [])),
    ),
  ]
  if (units.length === 0) return 'este nó não tem unidades com log'
  return `unidades com log aqui: ${units.join(', ')}`
}

function cmdJournalctl(args: string[], ctx: ShellCtx): ShellResult {
  let unit: string | undefined
  let limit = 40
  let since = 0

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? ''
    if (arg === '-u' || arg === '--unit') {
      const value = args[i + 1]
      if (value === undefined) throw new ShellError(`${arg} espera o nome da unidade`)
      unit = value
      i += 1
      continue
    }
    if (arg === '-n' || arg === '--lines') {
      limit = takeNumber(args[i + 1], arg)
      i += 1
      continue
    }
    if (arg === '--since') {
      since = takeNumber(args[i + 1], arg)
      i += 1
      continue
    }
    throw new ShellError(`journalctl: opção desconhecida: ${arg}`)
  }

  const all = eventsFor(ctx.world.bus, ctx.host, unit === undefined ? {} : { unit })
  const shown = all.filter((e) => e.t >= since).slice(-limit)
  if (shown.length === 0) {
    const hint = unit === undefined ? null : suggestUnit(ctx, unit)
    return { lines: [note('-- sem entradas --'), ...(hint === null ? [] : [note(hint)])] }
  }
  return { lines: shown.map(journalLine) }
}

function cmdDmesg(args: string[], ctx: ShellCtx): ShellResult {
  let limit = 20

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? ''
    if (arg === '-n') {
      limit = takeNumber(args[i + 1], arg)
      i += 1
      continue
    }
    throw new ShellError(`dmesg: opção desconhecida: ${arg}`)
  }

  const events = eventsFor(ctx.world.bus, ctx.host, { source: 'kernel' }).slice(-limit)
  if (events.length === 0) return { lines: [note('-- sem mensagens do kernel --')] }

  return {
    lines: events.map((event) => {
      const stamp = `[${event.t.toFixed(6).padStart(11)}]`
      return out(`${stamp} ${event.msg}`, { level: levelOf(event.level), link: event.origin })
    }),
  }
}

const field = (label: string, value: string): ShellLine => out(`  ${label.padEnd(14)} ${value}`)

const signed = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(1)}`

/**
 * Só o que o hardware expõe ao sistema operacional.
 * De propósito: a temperatura do forno não aparece aqui. O termopar falho é
 * um canal quebrado — mostrar a verdade física entregaria o diagnóstico.
 */
function deviceValue(device: Device): string {
  switch (device.kind) {
    case 'thermocouple': {
      if (device.fault === 'timeout') return 'FAULT: timeout — /dev/ttyS0 sem resposta'
      // O canal pode ter voltado: o contador é a memória dele. Um `ok` puro
      // aqui contradiria o `dmesg` e ensinaria a leitura errada.
      const count = device.faultCount ?? 0
      if (count > 0) {
        const at = (device.lastFaultAt ?? 0).toFixed(1)
        return `ok agora — ${count} falha(s) no turno, última em ${at}s`
      }
      return 'ok'
    }
    case 'relay':
      return device.value ? 'ON' : 'OFF'
    case 'photoelectric':
      return device.value ? 'peça presente' : 'livre'
    case 'servo':
      return `${device.value}%`
    case 'encoder':
      return String(device.value)
  }
}

function cmdSensors(args: string[], ctx: ShellCtx): ShellResult {
  if (args.length > 0) throw new ShellError('uso: sensors')
  const node = getNode(ctx.world, ctx.host)
  const lines: ShellLine[] = [note(`${node.hostname} (${node.ip})`)]

  if (node.metrics.boardTempC !== undefined) {
    lines.push(field('board', `${signed(node.metrics.boardTempC)} °C`))
  }
  for (const device of node.devices ?? []) lines.push(field(device.kind, deviceValue(device)))
  if (lines.length === 1) lines.push(note('  nenhum sensor exposto por este nó'))

  return { lines }
}

function cmdSsh(args: string[], ctx: ShellCtx): ShellResult {
  if (args.length > 1) throw new ShellError('uso: ssh <host>')
  const target = args[0]

  if (target === undefined) {
    const node = getNode(ctx.world, ctx.host)
    return { lines: [note(`conectado em ${node.hostname} (${node.ip})`)] }
  }

  const name = target.includes('@') ? target.slice(target.indexOf('@') + 1) : target
  const node = ctx.world.nodes.find(
    (n) => n.id === name || n.ip === name || n.hostname === name,
  )
  if (node === undefined) return { lines: [fail(`ssh: não foi possível resolver "${name}"`)] }
  if (node.state === 'down') {
    return { lines: [fail(`ssh: connect to host ${node.ip} port 22: Connection timed out`)] }
  }
  if (node.id === ctx.host) {
    return { lines: [note(`já conectado em ${node.hostname} (${node.ip})`)] }
  }

  return { lines: [note(`conectado em ${node.hostname} (${node.ip})`)], host: node.id }
}

function cmdEdit(args: string[], ctx: ShellCtx): ShellResult {
  if (args.length !== 1) throw new ShellError('uso: edit <arquivo>')
  const path = args[0] ?? ''
  const file = getFile(filesOf(ctx), path)
  if (!file) return { lines: [fail(`edit: ${path}: arquivo inexistente`)] }
  return {
    lines: [note(`abrindo ${file.path} no editor`)],
    focus: { path: file.path },
  }
}

/**
 * Reiniciar não conserta código.
 *
 * O comando devolve a **intenção** (`reboot: nodeId`); quem aplica é a UI, com
 * `applyReboot`. Assim o console continua puro: nada aqui muta o parque.
 * A mensagem já diz o que o jogador precisa ouvir — o arquivo em execução é o
 * mesmo, com o mesmo mtime. O histórico que se perde é cobrado na tela, não
 * aqui, porque só a UI sabe quantos eventos existiam.
 */
function cmdReboot(args: string[], ctx: ShellCtx): ShellResult {
  if (args.length > 1) throw new ShellError('uso: reboot [host]')

  let node = getNode(ctx.world, ctx.host)
  const target = args[0]
  if (target !== undefined) {
    const name = target.includes('@') ? target.slice(target.indexOf('@') + 1) : target
    const found = ctx.world.nodes.find(
      (n) => n.id === name || n.ip === name || n.hostname === name,
    )
    if (found === undefined) return { lines: [fail(`reboot: não foi possível resolver "${name}"`)] }
    node = found
  }

  const lines: ShellLine[] = [
    note(`reiniciando ${node.hostname} (${node.ip})…`),
    note('serviços sobem de novo, o uptime zera e o journal deste nó começa do zero.'),
  ]

  const program = getFile(node.files, CONTROLLER_PATH)
  if (program) {
    lines.push(
      note(
        `o programa em execução é ${program.path} — o mesmo arquivo, não modificado (mtime ${program.mtime.toFixed(0)}s).`,
      ),
    )
  } else {
    lines.push(note('nenhum código do jogador roda neste nó.'))
  }

  return { lines, reboot: node.id }
}

export const COMMANDS = new Map<string, Handler>([
  ['help', cmdHelp],
  ['ls', cmdLs],
  ['cat', cmdCat],
  ['tail', cmdTail],
  ['grep', cmdGrep],
  ['journalctl', cmdJournalctl],
  ['dmesg', cmdDmesg],
  ['sensors', cmdSensors],
  ['ssh', cmdSsh],
  ['edit', cmdEdit],
  ['reboot', cmdReboot],
])
