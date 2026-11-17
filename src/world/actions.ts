import { bootLinesFor } from './events'
import { cloneWorld, getNode } from './model'
import type { World } from './model'

/**
 * Reinício de um nó. Puro: devolve um mundo novo, nunca muta a entrada.
 *
 * O reboot é uma mentira plausível e é de propósito que seja:
 * - `state` volta a `ok`, então o cartão do estate fica verde;
 * - `fault` dos devices é limpo — e, com ele, o contador de falhas do canal
 *   (`faultCount`, `lastFaultAt`), que é evidência do turno: o reboot apaga o
 *   rastro e `sensors` volta a dizer `ok`, mas o hardware continua o mesmo;
 * - o histórico daquele nó é apagado do bus, então `journalctl` não mostra
 *   mais o que aconteceu;
 * - o código do jogador não é tocado — o arquivo em `/opt/sel1/controller.js`
 *   é o mesmo, com o mesmo defeito.
 *
 * O que volta é só o ritual de boot (as mesmas linhas do início do turno).
 * Por isso a lição se prova pela reincidência: rodar o turno de novo devolve
 * exatamente os mesmos números, porque reiniciar não muda código.
 *
 * Orçamento de SLA/nota ponderada por reboot não existe aqui: é F2.
 */
export function applyReboot(world: World, nodeId: string): World {
  const next = cloneWorld(world)
  const node = getNode(next, nodeId)

  node.uptimeSec = 0
  node.state = 'ok'

  for (const device of node.devices ?? []) {
    device.fault = undefined
    device.faultCount = undefined
    device.lastFaultAt = undefined
  }

  // O PLC reinicia relatando a última leitura que o canal entregou. Não é
  // física nova: é o último valor bom que já estava no device. Sem isso o
  // cartão ficaria verde com o texto "sem leitura do termopar" ao lado.
  const thermo = node.devices?.find((device) => device.kind === 'thermocouple')
  if (node.kind === 'plc' && thermo !== undefined) {
    node.metrics.tempC = Math.round(thermo.value * 10) / 10
  }

  next.bus = next.bus.filter((event) => event.nodeId !== nodeId)
  next.bus.push(...bootLinesFor(nodeId, next.t))

  return next
}
