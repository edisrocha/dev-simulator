import type { Scenario } from '../scenario'

const BROKEN = `// Controlador da SEL-1 — turno de selagem
// tick(dt, io) é chamado 50 vezes por segundo.

let filtered = 0;

function tick(dt, io) {
  const raw = io.readTemp();

  // filtro exponencial: evita o relé ficar tremendo
  filtered = filtered === 0 ? raw : filtered + 0.08 * (raw - filtered);

  // forno com histerese: liga abaixo de 178, desliga acima de 182
  let heaterOn = false;
  if (filtered < 178) heaterOn = true;
  else if (filtered > 182) heaterOn = false;
  io.setHeater(heaterOn);

  io.setBelt(200);

  // selagem: só prensa com o forno na janela boa
  const hotEnough = filtered > 160 && filtered < 200;
  if (io.itemPresent() && hotEnough) io.setArm(100);
  else io.setArm(0);
}
`

const FIXED = `// Controlador da SEL-1 — turno de selagem
// tick(dt, io) é chamado 50 vezes por segundo.

let filtered = 0;

function tick(dt, io) {
  const raw = io.readTemp();

  // filtro exponencial: evita o relé ficar tremendo
  if (raw !== undefined) {
    filtered = filtered === 0 ? raw : filtered + 0.08 * (raw - filtered);
  }

  // forno com histerese: liga abaixo de 178, desliga acima de 182
  let heaterOn = false;
  if (filtered < 178) heaterOn = true;
  else if (filtered > 182) heaterOn = false;
  io.setHeater(heaterOn);

  io.setBelt(200);

  // selagem: só prensa com o forno na janela boa
  const hotEnough = filtered > 160 && filtered < 200;
  if (io.itemPresent() && hotEnough) io.setArm(100);
  else io.setArm(0);
}
`

export const s01: Scenario = {
  meta: {
    id: 'ch1-sensor-fantasma',
    chapter: 1,
    title: 'Turno 1 — a seladora parou de selar',
    ticket: 'Chamado #1471 · Linha de selagem 1 · Encomendas atrasando desde as 14h',
    symptom:
      'A SEL-1 ligou normalmente. Selou as primeiras embalagens e, por volta dos 25 segundos, a fila parou no batente. O forno está frio e nenhum alarme disparou no painel.',
  },
  plant: {
    tickHz: 50,
    durationSec: 120,
    seed: 20261117,
    itemSpacingSec: 6,
    sensorGlitch: { atSec: 25, durationSec: 4 },
    ambientC: 25,
    thermalLimitC: 210,
  },
  goals: {
    minSealedRatio: 0.75,
    maxThermalTrips: 0,
    maxStallSec: 20,
    minTempAfterSealC: 140,
  },
  broken: BROKEN,
  fixed: FIXED,
  hypotheses: [
    {
      id: 'valor-invalido',
      label: 'O termopar falha e o valor inválido envenena o controle do forno',
      correct: true,
    },
    {
      id: 'rele',
      label: 'O relé da resistência queimou e o forno não aquece mais',
      correct: false,
    },
    {
      id: 'esteira',
      label: 'A esteira perdeu força e as peças não chegam ao batente',
      correct: false,
    },
    {
      id: 'fotoeletrico',
      label: 'O sensor fotoelétrico não detecta mais a peça no batente',
      correct: false,
    },
  ],
  hints: [
    'A temperatura não cai desde o começo: ela cai a partir de um instante específico. Ache esse instante na telemetria.',
    'O forno está obedecendo ao controlador. A pergunta é: qual valor o controlador está usando para decidir ligar?',
    'Leia o contrato de io.readTemp(). Ele pode devolver undefined. O que acontece quando esse valor entra no filtro exponencial?',
  ],
  debrief: {
    why: 'O termopar falha por 4 segundos e devolve undefined. O filtro faz aritmética com esse valor, vira NaN, e NaN não é maior nem menor que nada: as duas condições do relé ficam falsas para sempre. O forno desliga em silêncio e a fila trava. O sintoma nunca foi um erro — foi a máquina esfriando.',
    checklist: [
      'Nunca deixe leitura de sensor entrar em conta sem validar o valor.',
      'NaN contamina toda operação que toca nele, e as comparações com NaN são sempre false.',
      'Guarde o último valor bom em vez de propagar lixo.',
      'Falha silenciosa é o pior tipo: nada estoura, o sistema só para de funcionar.',
    ],
  },
}
