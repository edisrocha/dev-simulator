import type { VFile } from '../world/model'

/**
 * O console não tem `cd`: não há para onde caminhar.
 * Todo caminho relativo é resolvido a partir da raiz, então `ls etc` e
 * `ls /etc` são a mesma coisa, e o mesmo vale para `cat`, `grep`, `edit`.
 * Isso mantém o prompt honesto (só host, sem diretório corrente que nunca
 * muda) sem obrigar o jogador a digitar a barra inicial em todo comando.
 */

/** Normaliza para absoluto, sem `.`, `..` nem barras repetidas. */
export function normalizePath(path: string): string {
  const absolute = path.startsWith('/')
  const parts: string[] = []
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      parts.pop()
      continue
    }
    parts.push(segment)
  }
  return `${absolute ? '/' : ''}${parts.join('/')}` || (absolute ? '/' : '')
}

export function resolvePath(path: string): string {
  return normalizePath(path.startsWith('/') ? path : `/${path}`)
}

export function parentOf(path: string): string {
  const normalized = normalizePath(path)
  if (normalized === '/') return '/'
  const cut = normalized.lastIndexOf('/')
  return cut <= 0 ? '/' : normalized.slice(0, cut)
}

export function basenameOf(path: string): string {
  const normalized = normalizePath(path)
  if (normalized === '/') return '/'
  return normalized.slice(normalized.lastIndexOf('/') + 1)
}

/** Arquivo existe? Devolve a entrada, não um booleano, para o chamador usar. */
export function getFile(files: Record<string, VFile>, path: string): VFile | undefined {
  // Absolutiza aqui, não em cada comando: `cat etc/sel1.conf` e
  // `cat /etc/sel1.conf` são o mesmo pedido.
  const normalized = resolvePath(path)
  if (!Object.prototype.hasOwnProperty.call(files, normalized)) return undefined
  return files[normalized]
}

export interface DirEntry {
  name: string
  path: string
  dir: boolean
}

/** Diretórios são derivados dos caminhos: não existe diretório vazio. */
export function listDir(files: Record<string, VFile>, dir: string): DirEntry[] {
  const normalized = resolvePath(dir)
  const base = normalized === '/' ? '/' : `${normalized}/`
  const seen = new Map<string, DirEntry>()

  for (const path of Object.keys(files)) {
    if (!path.startsWith(base)) continue
    const rest = path.slice(base.length)
    if (rest === '') continue
    const cut = rest.indexOf('/')
    if (cut === -1) {
      seen.set(rest, { name: rest, path, dir: false })
    } else {
      const name = rest.slice(0, cut)
      seen.set(name, { name, path: `${base}${name}`, dir: true })
    }
  }

  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export function isDir(files: Record<string, VFile>, path: string): boolean {
  if (getFile(files, path)) return false
  return listDir(files, path).length > 0
}
