// Distribuição da carga horária de uma UC em aulas (dias), em décimos de hora para não errar com 3,5 h.
//
// 'Por conteúdo': cada conteúdo ocupa dias inteiros (arredonda para cima); a sobra de horas se perde.
// 'Automático':   por conteúdo quando os conteúdos fecham em dias inteiros no turno (4 h em aula de 4 h); senão, Por UC.
// 'Por UC':       as horas correm de um conteúdo para o próximo; o dia que sobra de um conteúdo é
//                 aproveitado pelo seguinte (dia compartilhado) e só o último dia da UC fica parcial.
//                 Ex.: UC de 100 h em aulas de 3,5 h = 29 dias (28 de 3,5 h e 1 de 2 h), sem aula excedente.
const dec = (n) => Math.round(Number(n) * 10);

/**
 * Aula do conteúdo (o que o docente planeja) x trecho do dia (o que entra na agenda).
 * Cada trecho recebe `aula_n`: o nº da aula do conteúdo, medido em aulas de `horasRef` (hora-aula de referência do curso,
 * a do turno diurno). Assim um conteúdo de 4 h é "1 aula" na manhã e na noite (3,5 h + 0,5 h em dois dias).
 */
function numerarAulas(lista, horasRef) {
  const R = dec(horasRef); // o trecho vai para a aula em que cai o seu ponto médio
  let antes = 0;
  for (const f of lista) { f.aula_n = R > 0 ? Math.max(1, Math.ceil((2 * antes + dec(f.horas)) / (2 * R))) : f.numero; antes += dec(f.horas); }
  return lista;
}

/**
 * @param conteudos [{ id, ch }] da UC, na ordem em que são lecionados
 * @param horasDia  horas de uma aula inteira (4 ou 3,5, por exemplo)
 * @param modo      'Por conteúdo' | 'Por UC'
 * @returns { dias, fatias: Map(conteudoId -> [{ numero, dia, horas }]) }
 *   horas = horas daquela aula; dia = nº do dia dentro da UC (aulas com o mesmo dia ficam na mesma data).
 */
/** 'Automático': por conteúdo quando todos os conteúdos fecham em dias inteiros naquele turno; senão as horas correm na UC. */
function modoEfetivo(modo, conteudos, horasDia) {
  if (modo !== 'Automático') return modo === 'Por conteúdo' ? 'Por conteúdo' : 'Por UC';
  const H = dec(horasDia);
  return conteudos.length && H > 0 && conteudos.every((k) => dec(k.ch) % H === 0) ? 'Por conteúdo' : 'Por UC';
}

function distribuirUc(conteudos, horasDia, modoConfig, horasRef = null) {
  const H = dec(horasDia);
  const modo = modoEfetivo(modoConfig, conteudos, horasDia);
  const fatias = new Map();
  let dia = 0, resto = 0; // resto = horas já usadas no dia corrente (modo Por UC)
  for (const k of conteudos) {
    const lista = [];
    let falta = dec(k.ch);
    if (modo === 'Por conteúdo') {
      while (falta > 0) { dia++; const h = Math.min(H, falta); lista.push({ numero: lista.length + 1, dia, horas: h / 10 }); falta -= h; }
    } else {
      while (falta > 0) {
        if (resto === 0 || resto >= H) { dia++; resto = 0; }
        const h = Math.min(H - resto, falta);
        lista.push({ numero: lista.length + 1, dia, horas: h / 10 });
        resto += h; falta -= h;
      }
    }
    numerarAulas(lista, horasRef || horasDia);
    fatias.set(k.id, lista);
  }
  return { dias: dia, fatias };
}

/** Distribuição do curso inteiro para uma turma: Map conteudoId -> fatias e dias por UC. */
function distribuirCurso(ucs, conteudos, horasDia, modo, horasRef = null) {
  const fatias = new Map(), diasUc = new Map();
  for (const u of ucs) {
    const ks = conteudos.filter((k) => k.uc_id === u.id).sort((a, b) => a.numero - b.numero);
    const r = distribuirUc(ks, horasDia, modo, horasRef);
    r.fatias.forEach((v, id) => fatias.set(id, v));
    diasUc.set(u.id, r.dias);
  }
  return { fatias, diasUc };
}

/** Horas gravadas no plano/aula: null quando a aula é um dia inteiro. */
const horasGravar = (f, horasDia) => (dec(f.horas) === dec(horasDia) ? null : f.horas);

module.exports = { numerarAulas, modoEfetivo, distribuirUc, distribuirCurso, horasGravar };
