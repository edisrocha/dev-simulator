import { describe, expect, it } from 'vitest'
import { s01 } from '../../game/scenarios/s01'
import { s01World } from '../../game/scenarios/s01-world'
import { createEstate, getNode } from '../../world/model'
import type { World } from '../../world/model'
import { simulateWorld } from '../../world/simulate'
import { COMMANDS, HELP, runShell } from '..'
import type { ShellCtx, ShellLine } from '..'
import { tokenize } from '../parse'

const broken = simulateWorld(s01.broken, s01World)

const at = (host = 'plc-1', world: World = broken.world): ShellCtx => ({ host, world })

const text = (lines: ShellLine[]) => lines.map((l) => l.text).join('\n')

const CSV = '/var/log/archive/orders-2026-11.csv'

describe('parser', () => {
  it('respeita aspas e espaços repetidos', () => {
    expect(tokenize('grep "seal cycle" /var/log/sel1.log')).toEqual([
      'grep',
      'seal cycle',
      '/var/log/sel1.log',
    ])
    expect(tokenize("grep 'a b' f")).toEqual(['grep', 'a b', 'f'])
    expect(tokenize('   ls    /opt  ')).toEqual(['ls', '/opt'])
  })

  it('recusa o que este console não faz', () => {
    expect(() => tokenize('ls | head')).toThrow(/não é suportado/)
    expect(() => tokenize('cat a > b')).toThrow(/não é suportado/)
    expect(() => tokenize('ls *.js')).toThrow(/não é suportado/)
    expect(() => tokenize('echo "a')).toThrow(/aspas/)
  })

  it('linha em branco não produz nada', () => {
    expect(runShell('   \t ', at()).lines).toEqual([])
  })
})

describe('help', () => {
  it('lista exatamente os comandos que existem', () => {
    expect(COMMANDS.size).toBe(11)
    const listed = HELP.map((h) => h.usage.split(' ')[0] ?? '').sort()
    expect(listed).toEqual([...COMMANDS.keys()].sort())
  })

  it('explica um comando específico', () => {
    expect(text(runShell('help cat', at()).lines)).toContain('cat [-n] <arquivo>')
    expect(runShell('help nada', at()).lines[0]?.kind).toBe('err')
  })
})

describe('ls e cat', () => {
  it('lista o diretório do controlador', () => {
    expect(text(runShell('ls /opt/sel1', at()).lines)).toContain('controller.js')
  })

  it('lista a raiz com diretórios marcados', () => {
    const lines = text(runShell('ls /', at()).lines)
    expect(lines).toContain('opt/')
    expect(lines).toContain('etc/')
  })

  it('caminho relativo é resolvido da raiz', () => {
    expect(runShell('ls etc/sel1.conf', at()).lines[0]?.text).toBe('/etc/sel1.conf')
  })

  it('reclama de caminho inexistente', () => {
    const line = runShell('ls /nao/existe', at()).lines[0]
    expect(line?.kind).toBe('err')
    expect(line?.text).toContain('inexistente')
  })

  it('mostra o código do jogador linha por linha', () => {
    const lines = runShell('cat /opt/sel1/controller.js', at()).lines
    expect(lines.length).toBeGreaterThan(20)
    expect(text(lines)).toContain('function tick(dt, io)')
  })

  it('numera quando pedido', () => {
    const lines = runShell('cat -n /etc/sel1.conf', at()).lines
    expect(lines[0]?.text).toMatch(/^1 {2}cycle_hz=50$/)
  })

  it('cat, tail e grep aceitam caminho sem barra inicial', () => {
    expect(text(runShell('cat etc/sel1.conf', at()).lines)).toContain('cycle_hz=50')
    // o mesmo arquivo do teste de `tail` acima, agora relativo
    expect(runShell('tail -n 1 var/log/archive/orders-2026-11.csv', at('nas-1')).lines[0]?.text).toBe(
      '8836,82,missing,178.4',
    )
    expect(text(runShell('grep cycle etc/sel1.conf', at()).lines)).toContain('cycle_hz=50')
  })
})

describe('tail e grep', () => {
  it('tail -n devolve só o fim do arquivo', () => {
    const lines = runShell(`tail -n 2 ${CSV}`, at('nas-1')).lines
    expect(lines.map((l) => l.text)).toEqual(['8835,120,ok,180.2', '8836,82,missing,178.4'])
  })

  it('grep devolve a linha e o número dela', () => {
    const lines = runShell(`grep missing ${CSV}`, at('nas-1')).lines
    expect(lines).toHaveLength(3)
    expect(lines[0]?.text).toBe('  4: 8832,85,missing,178.9')
    expect(lines[0]?.link).toEqual({ file: CSV, line: 4 })
  })

  it('grep -i ignora caixa', () => {
    const none = runShell('grep -i FAULT /etc/sel1.conf', at()).lines
    expect(none).toHaveLength(1)
    expect(none[0]?.kind).toBe('meta')
    expect(runShell('grep -i CYCLE /etc/sel1.conf', at()).lines[0]?.text).toContain('cycle_hz=50')
  })

  it('grep sem resultado diz que não casou', () => {
    const line = runShell(`grep nadaaqui ${CSV}`, at('nas-1')).lines[0]
    expect(line?.kind).toBe('meta')
    expect(line?.text).toContain('nenhuma linha')
  })
})

describe('journalctl e dmesg', () => {
  it('mostra o ciclo de selagem abortado no PLC', () => {
    const lines = runShell('journalctl', at()).lines
    const aborted = lines.find((l) => l.text.includes('seal cycle aborted'))
    expect(aborted).toBeDefined()
    expect(aborted?.level).toBe('warn')
    expect(aborted?.link?.file).toBe('/opt/sel1/controller.js')
  })

  it('-u filtra pela unidade', () => {
    const lines = text(runShell('journalctl -u sel1.service', at()).lines)
    expect(lines).toContain('seal cycle aborted')
    expect(lines).not.toContain('thermocouple read timeout')
  })

  it('avisa quando a unidade foi digitada sem o sufixo', () => {
    const lines = text(runShell('journalctl -u mes', at('srv-1')).lines)
    expect(lines).toContain('mes.service')
  })

  it('mostra a correlação do MES, que é outro nó', () => {
    const lines = text(runShell('journalctl', at('srv-1')).lines)
    expect(lines).toContain('orders blocked at seal step')
  })

  it('dmesg só mostra o kernel', () => {
    const lines = runShell('dmesg', at()).lines
    expect(text(lines)).toContain('thermocouple read timeout')
    expect(text(lines)).not.toContain('Started sel1.service')
  })

  it('-n limita o número de linhas', () => {
    expect(runShell('journalctl -n 1', at()).lines).toHaveLength(1)
  })
})

describe('sensors', () => {
  it('mostra a placa e os dispositivos do PLC', () => {
    const lines = text(runShell('sensors', at()).lines)
    expect(lines).toContain('board')
    expect(lines).toContain('thermocouple')
    expect(lines).toContain('relay')
  })

  it('não entrega a temperatura do forno nem quando ela é conhecida', () => {
    const world = createEstate()
    const plc = getNode(world, 'plc-1')
    plc.metrics.tempC = 179.6
    const lines = text(runShell('sensors', { host: 'plc-1', world }).lines)
    expect(lines).not.toContain('179.6')
    expect(lines).not.toMatch(/forno|furnace/i)
  })

  it('denuncia o termopar em falha', () => {
    const world = createEstate()
    const thermo = getNode(world, 'plc-1').devices?.find((d) => d.kind === 'thermocouple')
    if (thermo) thermo.fault = 'timeout'
    expect(text(runShell('sensors', { host: 'plc-1', world }).lines)).toMatch(/FAULT/)
  })

  it('depois que o canal volta, reporta o contador em vez de um ok puro', () => {
    // o mundo do fim do turno já viu a falha e o canal voltou; um `ok` aqui
    // contradiria o dmesg e ensinaria a leitura errada
    const lines = runShell('sensors', at()).lines.map((line) => line.text)
    expect(lines.some((line) => /falha/.test(line))).toBe(true)
    expect(lines.some((line) => /thermocouple\s+ok\s*$/.test(line))).toBe(false)
  })

  it('num servidor mostra só a placa', () => {
    const lines = runShell('sensors', at('db-1')).lines
    expect(lines).toHaveLength(2)
    expect(lines[1]?.text).toContain('°C')
  })
})

describe('ssh e edit', () => {
  it('vai por nome e por IP', () => {
    expect(runShell('ssh srv-1', at()).host).toBe('srv-1')
    expect(runShell('ssh 10.20.0.31', at()).host).toBe('srv-1')
    expect(runShell('ssh ops@nas-1', at()).host).toBe('nas-1')
  })

  it('recusa host desconhecido', () => {
    const line = runShell('ssh 10.0.0.99', at()).lines[0]
    expect(line?.kind).toBe('err')
    expect(line?.text).toContain('resolver')
  })

  it('não conecta em nó caído', () => {
    const world = createEstate()
    getNode(world, 'db-1').state = 'down'
    const line = runShell('ssh db-1', { host: 'srv-1', world }).lines[0]
    expect(line?.kind).toBe('err')
    expect(line?.text).toMatch(/timed out/)
  })

  it('edit pede o arquivo para a UI, sem escrever nada', () => {
    const result = runShell('edit /opt/sel1/controller.js', at())
    expect(result.focus?.path).toBe('/opt/sel1/controller.js')
    expect(runShell('edit /nada', at()).lines[0]?.kind).toBe('err')
  })
})

describe('reboot', () => {
  it('devolve a intenção e não muta o mundo', () => {
    const world = createEstate()
    const before = JSON.stringify(world)
    const result = runShell('reboot', { host: 'plc-1', world })
    expect(result.reboot).toBe('plc-1')
    expect(JSON.stringify(world)).toBe(before)
  })

  it('reinicia outro host por nome ou IP', () => {
    expect(runShell('reboot srv-1', at()).reboot).toBe('srv-1')
    expect(runShell('reboot 10.20.0.32', at()).reboot).toBe('db-1')
  })

  it('avisa que o código em execução é o mesmo arquivo', () => {
    const lines = text(runShell('reboot', at()).lines)
    expect(lines).toContain('/opt/sel1/controller.js')
    expect(lines).toContain('não modificado')
    expect(lines).toContain('journal deste nó começa do zero')
  })

  it('recusa host desconhecido e uso errado', () => {
    expect(runShell('reboot nada', at()).lines[0]?.kind).toBe('err')
    expect(runShell('reboot a b', at()).lines[0]?.kind).toBe('err')
    expect(runShell('reboot a b', at()).reboot).toBeUndefined()
  })
})

describe('contrato do console', () => {
  it('erro de uso vira linha, não exceção', () => {
    for (const input of ['cat', 'tail -n', 'grep so-um', 'sensors agora', 'ssh a b', 'ls a b', 'reboot a b']) {
      const lines = runShell(input, at()).lines
      expect(lines).toHaveLength(1)
      expect(lines[0]?.kind).toBe('err')
    }
  })

  it('comando desconhecido aponta o help', () => {
    const lines = runShell('systemctl restart sel1', at()).lines
    expect(lines[0]?.text).toContain('comando não encontrado')
    expect(lines[1]?.text).toContain('help')
  })

  it('não muta o mundo', () => {
    const world = createEstate()
    const before = JSON.stringify(world)
    for (const input of [
      'ls /',
      'cat /opt/sel1/controller.js',
      'journalctl',
      'dmesg',
      'sensors',
      'grep -i temp /etc/sel1.conf',
      'ssh srv-1',
      'edit /opt/sel1/controller.js',
      'reboot',
      'reboot srv-1',
    ]) {
      runShell(input, { host: 'plc-1', world })
    }
    expect(JSON.stringify(world)).toBe(before)
  })
})
