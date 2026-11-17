/**
 * Modelo do parque. Tudo que a UI e o terminal enxergam sai daqui.
 *
 * Regra do arquivo: nenhum campo aqui pode existir só para enfeitar o desenho.
 * Se a UI mostra, o terminal tem que conseguir ler; se o terminal lê, alguém
 * tem que poder ter escrito.
 */

export type NodeKind =
  | 'plc'
  | 'desktop'
  | 'server'
  | 'db'
  | 'router'
  | 'switch'
  | 'nas'
  | 'ups'
  | 'printer'
  | 'camera'

export type Tier = 'shopfloor' | 'network' | 'servers'
export type NodeState = 'ok' | 'warn' | 'crit' | 'down'
export type Led = 'ok' | 'warn' | 'crit' | 'off'
export type Level = 'info' | 'warn' | 'error'
export type EventSource = 'kernel' | 'systemd' | 'app' | 'device' | 'net'

export interface VFile {
  path: string
  content: string
  mode: string
  /** segundo simulado da última escrita */
  mtime: number
}

export interface Service {
  name: string
  /** nome no systemctl */
  unit?: string
  port?: number
  state: 'running' | 'stopped' | 'crashloop' | 'degraded'
  pid?: number
  restartCount: number
  configPath?: string
}

export interface Process {
  pid: number
  name: string
  cpu: number
  mem: number
  state: 'run' | 'sleep' | 'zombie'
  cmdline: string
}

export interface Device {
  id: string
  kind: 'thermocouple' | 'photoelectric' | 'encoder' | 'relay' | 'servo'
  pin: number
  value: number
  fault?: 'timeout' | 'stuck'
  /**
   * Quantas vezes o canal falhou no turno. Conta **transições** para falha,
   * não ticks: os 4 s de leitura ruim do cenário são uma falha, não 200.
   * `sensors` lê este contador — é o que permite ao jogador ver que o canal
   * falhou mesmo depois que ele voltou.
   */
  faultCount?: number
  /** Segundo simulado da última transição para falha. */
  lastFaultAt?: number
}

export interface NodeMetrics {
  cpu: number
  mem: number
  disk?: number
  /**
   * Temperatura como o nó **relata**, não como ela é.
   * Quando o termopar falha, este campo fica undefined — é essa ausência que
   * aparece no cartão do estate e é ela que o jogador precisa perceber.
   */
  tempC?: number
  /** Temperatura da placa, calculada a partir da carga. É o que `sensors` lê. */
  boardTempC?: number
  netIn?: number
  netOut?: number
}

export interface Node {
  id: string
  hostname: string
  kind: NodeKind
  tier: Tier
  ip: string
  position: { col: number; row: number }
  state: NodeState
  uptimeSec: number
  files: Record<string, VFile>
  services: Service[]
  processes: Process[]
  metrics: NodeMetrics
  devices?: Device[]
}

export interface Link {
  from: string
  to: string
  kind: 'eth' | 'wifi' | 'serial' | 'usb'
  state: 'up' | 'degraded' | 'down'
  latencyMs: number
  lossPct: number
}

export interface BusEvent {
  t: number
  nodeId: string
  source: EventSource
  level: Level
  msg: string
  /** unidade do systemd, para `journalctl -u` */
  unit?: string
  /** arquivo:linha que o terminal torna clicável */
  origin?: { file: string; line: number }
}

export interface World {
  t: number
  seed: number
  nodes: Node[]
  links: Link[]
  bus: BusEvent[]
}

/** Estado de um nó no instante t, no formato que o cartão do estate precisa. */
export interface NodeSnapshot {
  id: string
  state: NodeState
  led: Led
  status: string
}

const file = (path: string, content: string, mode = '0644'): VFile => ({
  path,
  content,
  mode,
  mtime: 0,
})

/** Arquivo do controlador: o único que o jogador edita. */
export const CONTROLLER_PATH = '/opt/sel1/controller.js'

/**
 * O parque de teste: 6 nós em três tiers.
 * Os tiers são as mesmas camadas do portão de diagnóstico
 * (shopfloor -> network -> servers).
 */
export function createEstate(): World {
  return {
    t: 0,
    seed: 0,
    bus: [],
    links: [
      { from: 'hmi-1', to: 'sw-1', kind: 'eth', state: 'up', latencyMs: 1, lossPct: 0 },
      { from: 'plc-1', to: 'sw-1', kind: 'eth', state: 'up', latencyMs: 1, lossPct: 0 },
      { from: 'sw-1', to: 'srv-1', kind: 'eth', state: 'up', latencyMs: 1, lossPct: 0 },
      { from: 'srv-1', to: 'db-1', kind: 'eth', state: 'up', latencyMs: 1, lossPct: 0 },
      { from: 'srv-1', to: 'nas-1', kind: 'eth', state: 'up', latencyMs: 2, lossPct: 0 },
    ],
    nodes: [
      {
        id: 'hmi-1',
        hostname: 'hmi.painel',
        kind: 'desktop',
        tier: 'shopfloor',
        ip: '10.20.0.21',
        position: { col: 0, row: 0 },
        state: 'ok',
        uptimeSec: 172800,
        files: {
          '/opt/hmi/main.js': file(
            '/opt/hmi/main.js',
            '// IHM do operador: mostra contagem e alarmes\nconst { connect } = require("./modbus");\n',
          ),
          '/etc/hmi.conf': file(
            '/etc/hmi.conf',
            'plc_host=10.20.0.11\nplc_port=502\nrefresh_ms=250\n',
          ),
        },
        services: [
          { name: 'hmi', unit: 'hmi.service', port: 8080, state: 'running', pid: 310, restartCount: 0 },
        ],
        processes: [
          { pid: 1, name: 'init', cpu: 0.1, mem: 1.1, state: 'sleep', cmdline: '/sbin/init' },
          {
            pid: 310,
            name: 'hmi',
            cpu: 2.1,
            mem: 9.4,
            state: 'run',
            cmdline: '/opt/hmi/hmi --config /etc/hmi.conf',
          },
        ],
        metrics: { cpu: 8, mem: 31, disk: 44, boardTempC: 37.8 },
      },
      {
        id: 'plc-1',
        hostname: 'sel-1.linha-1',
        kind: 'plc',
        tier: 'shopfloor',
        ip: '10.20.0.11',
        position: { col: 1, row: 0 },
        state: 'ok',
        uptimeSec: 86400,
        files: {
          // o cenário sobrescreve com o código do jogador
          [CONTROLLER_PATH]: file(CONTROLLER_PATH, '// carregado pelo cenário\n'),
          '/etc/sel1.conf': file(
            '/etc/sel1.conf',
            'cycle_hz=50\nsetpoint_c=180\nhysteresis_c=2\nthermocouple=/dev/ttyS0\n',
          ),
          '/var/log/sel1.log': file('/var/log/sel1.log', ''),
        },
        services: [
          { name: 'sel1', unit: 'sel1.service', port: 502, state: 'running', pid: 120, restartCount: 0 },
        ],
        processes: [
          { pid: 1, name: 'init', cpu: 0.1, mem: 1.2, state: 'sleep', cmdline: '/sbin/init' },
          {
            pid: 120,
            name: 'sel1d',
            cpu: 3.4,
            mem: 4.1,
            state: 'run',
            cmdline: '/opt/sel1/sel1d --config /etc/sel1.conf',
          },
        ],
        metrics: { cpu: 12, mem: 38, tempC: 25, boardTempC: 39.2 },
        devices: [
          { id: 'thermocouple-1', kind: 'thermocouple', pin: 0, value: 25 },
          { id: 'photoelectric-1', kind: 'photoelectric', pin: 4, value: 0 },
          { id: 'encoder-1', kind: 'encoder', pin: 7, value: 0 },
          { id: 'relay-1', kind: 'relay', pin: 12, value: 0 },
          { id: 'servo-1', kind: 'servo', pin: 18, value: 0 },
        ],
      },
      {
        id: 'sw-1',
        hostname: 'sw-linha1',
        kind: 'switch',
        tier: 'network',
        ip: '10.20.0.2',
        position: { col: 0.5, row: 1 },
        state: 'ok',
        uptimeSec: 604800,
        files: {
          '/etc/network/interfaces': file(
            '/etc/network/interfaces',
            'auto eth0.20\niface eth0.20 inet static\n  address 10.20.0.2/24\n  mtu 1500\n',
          ),
        },
        services: [],
        processes: [
          { pid: 1, name: 'switchd', cpu: 0.4, mem: 2.2, state: 'run', cmdline: '/usr/sbin/switchd' },
        ],
        metrics: { cpu: 3, mem: 19, netIn: 0.4, netOut: 0.3, boardTempC: 36.1 },
      },
      {
        id: 'db-1',
        hostname: 'db-mes',
        kind: 'db',
        tier: 'servers',
        ip: '10.20.0.32',
        position: { col: 0, row: 2 },
        state: 'ok',
        uptimeSec: 432000,
        files: {
          '/etc/postgresql/16/main/postgresql.conf': file(
            '/etc/postgresql/16/main/postgresql.conf',
            "listen_addresses = '10.20.0.32'\nport = 5432\nmax_connections = 80\nshared_buffers = 512MB\n",
          ),
        },
        services: [
          {
            name: 'postgresql',
            unit: 'postgresql.service',
            port: 5432,
            state: 'running',
            pid: 210,
            restartCount: 0,
          },
        ],
        processes: [
          {
            pid: 210,
            name: 'postgres',
            cpu: 5.2,
            mem: 22.4,
            state: 'run',
            cmdline: 'postgres -D /var/lib/postgresql/16/main',
          },
        ],
        metrics: { cpu: 14, mem: 52, disk: 61, boardTempC: 39.9 },
      },
      {
        id: 'srv-1',
        hostname: 'srv-mes',
        kind: 'server',
        tier: 'servers',
        ip: '10.20.0.31',
        position: { col: 1, row: 2 },
        state: 'ok',
        uptimeSec: 259200,
        files: {
          '/etc/systemd/system/mes.service': file(
            '/etc/systemd/system/mes.service',
            [
              '[Unit]',
              'Description=MES — ordens e contagem',
              '',
              '[Service]',
              'ExecStart=/opt/mes/mes.js',
              'MemoryMax=512M',
              'Restart=always',
              'RestartSec=2',
              '',
              '[Install]',
              'WantedBy=multi-user.target',
              '',
            ].join('\n'),
          ),
          '/etc/mes/.env': file(
            '/etc/mes/.env',
            'DB_HOST=10.20.0.32\nDB_PORT=5432\nPLC_HOST=10.20.0.11\nPLC_PORT=502\n',
          ),
          '/var/log/mes/app.log': file('/var/log/mes/app.log', ''),
        },
        services: [
          { name: 'mes', unit: 'mes.service', port: 8090, state: 'running', pid: 410, restartCount: 0 },
        ],
        processes: [
          { pid: 410, name: 'mes', cpu: 7.1, mem: 14.8, state: 'run', cmdline: 'node /opt/mes/mes.js' },
        ],
        metrics: { cpu: 21, mem: 47, disk: 33, boardTempC: 42.4 },
      },
      {
        id: 'nas-1',
        hostname: 'nas-log',
        kind: 'nas',
        tier: 'servers',
        ip: '10.20.0.41',
        position: { col: 2, row: 2 },
        state: 'ok',
        uptimeSec: 1209600,
        files: {
          '/var/log/archive/orders-2026-11.csv': file(
            '/var/log/archive/orders-2026-11.csv',
            [
              'order,item_w_mm,seal,temp_c',
              '8830,120,ok,179.4',
              '8831,120,ok,179.8',
              '8832,85,missing,178.9',
              '8833,120,ok,179.1',
              '8834,78,missing,179.6',
              '8835,120,ok,180.2',
              '8836,82,missing,178.4',
              '',
            ].join('\n'),
          ),
        },
        services: [
          {
            name: 'nfs',
            unit: 'nfs-server.service',
            port: 2049,
            state: 'running',
            pid: 90,
            restartCount: 0,
          },
        ],
        processes: [{ pid: 90, name: 'nfsd', cpu: 0.6, mem: 3.8, state: 'sleep', cmdline: '[nfsd]' }],
        metrics: { cpu: 4, mem: 24, disk: 72, boardTempC: 36.4 },
      },
    ],
  }
}

export function getNode(world: World, id: string): Node {
  const node = world.nodes.find((n) => n.id === id)
  if (!node) throw new Error(`nó desconhecido: ${id}`)
  return node
}

/** Cada turno recebe uma cópia: o cenário declarado nunca é mutado. */
export function cloneWorld(world: World): World {
  return structuredClone(world)
}

export function ledForState(state: NodeState): Led {
  if (state === 'down') return 'off'
  if (state === 'crit') return 'crit'
  if (state === 'warn') return 'warn'
  return 'ok'
}
