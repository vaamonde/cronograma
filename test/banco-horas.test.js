// Motor do banco de horas conferido contra a Justificativa de Ponto do RH (dias reais de ago, out e nov/2026)
const test = require('node:test');
const assert = require('node:assert');
const B = require('../src/lib/banco-horas');

const CHEIO = { e1: '13:30', s1: '17:30', e2: '18:30', s2: '22:26' }; // 7h56
const NOITE = { e1: '18:30', s1: '22:26' };                          // 3h56

test('previsto da escala do RH: noite 3h56 e dia completo 7h56', () => {
  assert.strictEqual(B.previstoDaEscala(NOITE), 236);
  assert.strictEqual(B.previstoDaEscala(CHEIO), 476);
  assert.deepStrictEqual(B.sugerirEscala('13:30', '22:30'), CHEIO);
  assert.deepStrictEqual(B.sugerirEscala('18:30', '22:30'), { ...NOITE, e2: null, s2: null });
  assert.strictEqual(B.sugerirEscala('18:30', '22:30', '22:30').s1, '22:30');
});

test('dias reais: o cálculo bate com o saldo do dia do RH', () => {
  const casos = [
    // [ref, marcas, saldo do RH em minutos]
    [NOITE, { e1: '17:00', s1: '22:23' }, 90],          // saída a 3 min da escala vale 22:26
    [NOITE, { e1: '16:56', s1: '22:00' }, 68],          // 26 min antes: vale o real
    [CHEIO, { e1: '12:04', s1: '17:30', e2: '18:30', s2: '22:32' }, 92], // 6 min depois: vale o real
    [CHEIO, { e1: '12:31', s1: '17:30', e2: '18:30', s2: '22:29' }, 59],
    [CHEIO, { e1: '12:22', s1: '17:30', e2: '18:30', s2: '22:30' }, 68],
    [CHEIO, { e1: '12:30', s1: '17:30', e2: '18:30', s2: '22:36' }, 70], // 10 min depois: vale o real
    [CHEIO, { e1: '13:09', s1: '17:30', e2: '18:30', s2: '22:25' }, 21],
    [CHEIO, { e1: '11:35', s1: '17:30', e2: '18:30', s2: '20:30' }, -1],
    [NOITE, { e1: '17:29', s1: '21:49' }, 24],
    [NOITE, { e1: '17:46', s1: '22:23' }, 44],
    [NOITE, { e1: '12:36', s1: '22:30' }, 354],         // 5h54: 12:36 a 22:26 corridos
  ];
  for (const [ref, marcas, esperado] of casos) {
    const c = B.calcularDia({ tipo: 'Trabalho', ...marcas }, ref);
    assert.strictEqual(c.saldo, esperado, `${JSON.stringify(marcas)}: ${c.saldo} != ${esperado}`);
  }
});

test('tolerância: acima de 10 minutos de desvio no dia vale o horário real', () => {
  // 18:26 (4 min) + 22:30 (4 min) = 8 min: tolerância vale (3h56 exato); com 18:25 e 22:31 = 11 min: vale o real
  assert.strictEqual(B.calcularDia({ e1: '18:26', s1: '22:30' }, NOITE).saldo, 0);
  const c = B.calcularDia({ e1: '13:26', s1: '17:34', e2: '18:26', s2: '22:30' }, CHEIO); // 4+4+4+4 = 16 min: vale o real
  assert.strictEqual(c.saldo, 16);
  assert.strictEqual(B.calcularDia({ e1: '13:28', s1: '17:32', e2: '18:30', s2: '22:26' }, CHEIO).saldo, 0); // 4 min no total: vale a escala
});

test('ocorrências: feriado e atestado abonam; falta e emenda viram débito; saldo informado vale', () => {
  assert.strictEqual(B.calcularDia({ tipo: 'Feriado' }, CHEIO).saldo, 0);
  assert.strictEqual(B.calcularDia({ tipo: 'Atestado médico' }, CHEIO).saldo, 0);
  assert.strictEqual(B.calcularDia({ tipo: 'Atestado médico', abonado: 0 }, CHEIO).saldo, -476);
  assert.strictEqual(B.calcularDia({ tipo: 'Falta' }, NOITE).saldo, -236);
  assert.strictEqual(B.calcularDia({ tipo: 'Emenda de feriado' }, CHEIO).saldo, -476);
  assert.strictEqual(B.calcularDia({ tipo: 'Trabalho', saldo_manual_min: 247 }, NOITE).saldo, 247);
  assert.strictEqual(B.calcularDia({ tipo: 'Hora extra acordada', e1: '13:30', s1: '17:30' }, NOITE).saldo, 4 * 60 - 236);
  assert.strictEqual(B.calcularDia({ tipo: 'Trabalho', e1: '18:30', s1: '22:26', ajuste_min: -15 }, NOITE).saldo, -15);
});

test('justificativa: crédito acima de 30 min e débito acima de 15 min exigem motivo', () => {
  const p = { credito: 30, debito: 15, aviso: 25 };
  assert.deepStrictEqual(B.situacaoDia(31, { motivo: '' }, p), { pendente: true, aviso: 'credito', carta: 'credito' });
  assert.strictEqual(B.situacaoDia(31, { motivo: 'Compensação' }, p).pendente, false);
  assert.strictEqual(B.situacaoDia(27, {}, p).aviso, 'perto-limite');
  assert.strictEqual(B.situacaoDia(20, {}, p).aviso, null);
  assert.strictEqual(B.situacaoDia(-16, { motivo: '', tipo: 'Falta' }, p).carta, 'debito');
  assert.strictEqual(B.situacaoDia(-476, { abonado: 1 }, p).pendente, false);
});

test('formatos de horas', () => {
  assert.strictEqual(B.hm(-236), '-3:56');
  assert.strictEqual(B.hmCarta(68), '01h08min');
  assert.strictEqual(B.hmCarta(335), '05h35min');
  assert.strictEqual(B.lerDuracao('1:30'), 90);
  assert.strictEqual(B.lerDuracao('-3:56'), -236);
  assert.strictEqual(B.lerDuracao('+0:45'), 45);
  assert.strictEqual(B.lerDuracao('abc'), null);
});

test('importar justificativa: linhas do PDF viram dias com marcações e saldo do RH', () => {
  const txt = [
    '                                                                                                                                                 FERIAS',
    '01/10/26 QUI                                                                                                                 0:00',
    '08/10/26 QUI                                                                                                                 -3:56     Falta     Compensação',
    '13/10/26 TER 17:00 22:23                                             20:00 20:15                                             1:30    Crédito     Compensação',
    '16/10/26 SEX 12:22 17:30 18:30 22:30                                                                                         1:08    Crédito     Compensação',
    '20/10/26 TER 12:36 22:30                                             17:30 18:30                                             5:54    Crédito     Compensação / Necessidade Unidade / TSC02',
    '22/10/26 QUI 22:37                                          13:30 17:30 18:30 22:37                                          -3:56    Ímpar      Compensação / Necessidade Unidade / TSC02',
    '10/10/26 SAB                                                                                                                 0:00',
  ].join('\n');
  const r = B.lerJustificativa(txt);
  assert.deepStrictEqual(r.map((x) => x.data), ['2026-10-01', '2026-10-08', '2026-10-13', '2026-10-16', '2026-10-20', '2026-10-22']);
  assert.strictEqual(r[0].tipo, 'Férias'); assert.strictEqual(r[0].abonado, 1);
  assert.strictEqual(r[1].tipo, 'Falta'); assert.strictEqual(r[1].saldo_rh_min, -236);
  assert.deepStrictEqual([r[2].e1, r[2].s1, r[2].e2], ['17:00', '22:23', null]); // 2º par (20:00-20:15) é intervalo declarado
  assert.deepStrictEqual([r[3].e1, r[3].s1, r[3].e2, r[3].s2], ['12:22', '17:30', '18:30', '22:30']);
  assert.deepStrictEqual([r[4].e1, r[4].s1, r[4].e2], ['12:36', '22:30', null]);
  assert.strictEqual(r[4].tipo, 'Necessidade da unidade');
  assert.strictEqual(r[5].revisar, 1);
});

test('evento parcial: só a parte da escala que cai nos períodos bloqueados', () => {
  assert.strictEqual(B.previstoNoEvento(CHEIO, 'Manhã,Tarde,Noite'), 476);
  assert.strictEqual(B.previstoNoEvento(CHEIO, 'Manhã'), 30);        // 13:30-14:00 (Quarta-feira de Cinzas, até as 14h)
  assert.strictEqual(B.previstoNoEvento(CHEIO, 'Noite'), 236);
  assert.strictEqual(B.previstoNoEvento(NOITE, 'Manhã'), 0);
  assert.strictEqual(B.previstoNoEvento(NOITE, 'Sábado'), 236);
  assert.strictEqual(B.previstoNoEvento(CHEIO, 'Manhã', null, '14:30'), 60); // horário específico: até 14:30 pega 13:30-14:30
  assert.strictEqual(B.previstoNoEvento(CHEIO, 'Tarde', '17:00', '18:00'), 30); // 17:00-17:30 dentro da escala
  assert.strictEqual(B.previstoNoEvento(NOITE, 'Manhã', null, '14:00'), 0);
  assert.strictEqual(B.TIPOS.find((x) => x.nome === 'Dia Abonado').abona, 1);
  assert.strictEqual(B.TIPOS.find((x) => x.nome === 'Recesso').abona, 0);
  assert.ok(B.SEM_TRABALHO.has('Dispensa da unidade'));
});

test('evento Técnica/Livre: vale só para o tipo de curso indicado', () => {
  const { aplicaA } = require('../src/lib/dias-sem-aula');
  assert.ok(aplicaA({ aplica_a: 'Todas' }, 1) && aplicaA({ aplica_a: 'Todas' }, 0) && aplicaA({}, 1));
  assert.ok(aplicaA({ aplica_a: 'Livre' }, 1) && !aplicaA({ aplica_a: 'Livre' }, 0));
  assert.ok(aplicaA({ aplica_a: 'Técnica' }, 0) && !aplicaA({ aplica_a: 'Técnica' }, 1));
});
