/** Erro de uso do console. Vira linha vermelha — nunca uma exceção solta. */
export class ShellError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ShellError'
  }
}
