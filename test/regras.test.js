const test = require('node:test');
const assert = require('node:assert');
const { resumoAno, intervalo } = require('../src/lib/calendario');
const { cnpjValido, dataValida, urlValida } = require('../src/lib/validacao');

test('calendário 2026 confere com a planilha (referência)', () => {
  // datas sem aula de manhã em 2026, usadas como referência de cálculo
  const feriados = ('01-01 01-02 01-05 01-06 01-07 01-08 01-09 01-12 01-13 01-14 01-15 01-16 01-19 01-20 01-21 01-22 01-23 02-16 02-17 02-18 02-27 04-03 04-20 04-21 05-01 06-04 06-05 07-09 07-10 07-13 07-14 07-15 07-16 07-17 07-20 07-21 07-22 07-23 07-24 09-07 10-12 11-02 11-20 12-07 12-08 12-09 12-10 12-11 12-14 12-15 12-16 12-17 12-18 12-21 12-22 12-23 12-24 12-25 12-26 12-27 12-28 12-29 12-30 12-31')
    .split(' ').map((d) => ({ data: `2026-${d}`, periodos: 'Manhã' }));
  const m = resumoAno(2026, feriados);
  assert.deepStrictEqual(m.map((x) => x.totalDias), [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
  assert.deepStrictEqual(m.map((x) => x.diasSemana), [22, 20, 22, 22, 21, 22, 23, 21, 22, 22, 21, 23]);
  assert.deepStrictEqual(m.map((x) => x.semanas), [5, 5, 6, 5, 5, 5, 5, 6, 5, 5, 6, 5]);
  // J da planilha (cronograma da manhã)
  assert.deepStrictEqual(m.map((x) => x.uteis['Manhã']), [5, 16, 22, 19, 20, 20, 11, 21, 21, 21, 19, 4]);
});

test('feriado só de manhã não tira o dia da tarde', () => {
  const m = resumoAno(2026, [{ data: '2026-03-02', periodos: 'Manhã' }]);
  assert.strictEqual(m[2].uteis['Manhã'], 21);
  assert.strictEqual(m[2].uteis['Tarde'], 22);
});

test('intervalo ignora fim de semana', () => {
  assert.deepStrictEqual(intervalo('2026-12-18', '2026-12-21', [1, 2, 3, 4, 5]), ['2026-12-18', '2026-12-21']);
});

test('CNPJ numérico e alfanumérico', () => {
  assert.ok(cnpjValido('11.222.333/0001-81'));
  assert.ok(cnpjValido('12.ABC.345/01DE-35'));
  assert.ok(!cnpjValido('11.222.333/0001-82'));
  assert.ok(!cnpjValido('00000000000000'));
});

test('datas e links', () => {
  assert.ok(!dataValida('2026-02-30'));
  assert.ok(!urlValida('javascript:alert(1)'));
});

test('carga horária: dias, faltas e correquisitos', () => {
  const { calcularUc, normalizarCorrequisito, formatarCorrequisito, diasPara } = require('../src/lib/carga');
  const curso = { acronimo: 'TEI', horas_dia_diurno: 4, horas_dia_noturno: 3.5, frequencia_minima: 75, arredondamento: 'Por conteúdo' };
  assert.strictEqual(diasPara(84, 3.5), 24);
  assert.strictEqual(diasPara(14, 4), 4); // nunca abaixo da carga do PC
  const k = calcularUc({ numero: 1, ch: 84, controla_frequencia: 1 }, [{ ch: 30 }, { ch: 14 }, { ch: 40 }], curso);
  assert.deepStrictEqual([k.chave, k.dias_diurno, k.dias_noturno, k.excesso_noturno, k.situacao], ['TEI-1', 22, 25, 3.5, 'Completo']);
  const porUc = calcularUc({ numero: 1, ch: 84, controla_frequencia: 1 }, [{ ch: 30 }, { ch: 14 }, { ch: 40 }], { ...curso, arredondamento: 'Por UC' });
  assert.deepStrictEqual([porUc.dias_diurno, porUc.dias_noturno], [21, 24]);
  assert.deepStrictEqual([k.limite_falta_h, k.limite_falta_dias_diurno, k.limite_falta_dias_noturno], [21, 5, 6]);
  assert.strictEqual(calcularUc({ numero: 2, ch: 24, controla_frequencia: 1 }, [{ ch: 20 }], curso).situacao, 'Incompleto');
  assert.strictEqual(calcularUc({ numero: 2, ch: 24, controla_frequencia: 1 }, [{ ch: 25 }], curso).situacao, 'Excedente');
  assert.strictEqual(normalizarCorrequisito('1, 2 e 3', 4), '1,2,3');
  assert.strictEqual(normalizarCorrequisito('Nenhum', 4), '');
  assert.strictEqual(normalizarCorrequisito('1-4, 9', 10), '1,2,3,4,9');
  assert.strictEqual(normalizarCorrequisito('4', 4), null);
  assert.strictEqual(formatarCorrequisito('9,10,11'), '9, 10 e 11');
});
