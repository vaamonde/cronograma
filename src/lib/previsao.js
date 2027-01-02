// Cálculos compartilhados pelos relatórios: dias por UC e previsão sequencial das UCs
const { diasPara, dec, horas } = require('./carga');
const L = require('./aulas');
const { modoEfetivo } = require('./distribuicao');

const SAIDAS = ['Desistente', 'Cancelado', 'Transferido', 'Trancado'];

/** Dias de aula de uma UC para `porDia` horas, seguindo a regra de arredondamento do curso. */
function diasUc(uc, conteudos, curso, porDia) {
  const ch = Number(uc.ch);
  const soma = horas(conteudos.reduce((s, k) => s + dec(k.ch), 0));
  if (modoEfetivo(curso.arredondamento, conteudos, porDia) === 'Por conteúdo' && conteudos.length) return conteudos.reduce((s, k) => s + diasPara(k.ch, porDia), 0);
  return diasPara(Math.max(ch, soma), porDia);
}

/** Turma dividida: aulas de "Todos" + o maior dos grupos. */
function contar(lista) {
  return lista.filter((a) => a.grupo === 'Todos').length + Math.max(lista.filter((a) => a.grupo === 'A').length, lista.filter((a) => a.grupo === 'B').length);
}

/**
 * Previsão sequencial das UCs.
 * ucs: [{ id, numero, dias }] em ordem; lancadas: Map ucId -> { datas: [], executadas: n }
 * Dias já lançados ficam onde estão; o que falta é previsto a partir de `cursor`, UC após UC, pulando dias sem aula.
 */
function preverUcs({ ucs, turma, bloqueado, inicio, lancadas = new Map(), cursorMinimo = null, sequencia = null }) {
  // Sequência do PO (UCs em concomitância): sem nada lançado, as datas seguem a linha do tempo da sequência
  if (sequencia?.ativa && !lancadas.size) {
    const validos = L.diasValidos(turma, cursorMinimo && cursorMinimo > inicio ? cursorMinimo : inicio, sequencia.total, bloqueado, null, 3000);
    const saidaSeq = ucs.map((uc) => {
      const datas = [];
      for (let d = 1; d <= uc.dias; d++) { const x = validos[sequencia.slots.get(`${uc.id}:${d}`)]; if (x) datas.push({ data: x, origem: 'prevista' }); }
      return { id: uc.id, numero: uc.numero, dias: uc.dias, lancadas: 0, executadas: 0, datas, inicio: datas[0]?.data || null, fim: datas[datas.length - 1]?.data || null, situacao: 'Prevista', excedente: 0, fora_de_ordem: false };
    });
    return { ucs: saidaSeq, incompleto: saidaSeq.some((u, i) => u.datas.length < ucs[i].dias) };
  }
  const todas = [...lancadas.values()].flatMap((x) => x.datas).sort();
  let cursor = inicio;
  if (todas.length) cursor = L.somar(todas[todas.length - 1], 1);
  if (cursorMinimo && cursor < cursorMinimo) cursor = cursorMinimo;
  const saida = [];
  let incompleto = false;
  for (const uc of ucs) {
    const lan = lancadas.get(uc.id) || { datas: [], executadas: 0 };
    const jaDatas = [...new Set(lan.datas)].sort();
    const falta = Math.max(0, uc.dias - jaDatas.length);
    let previstas = [];
    if (falta > 0) {
      previstas = L.diasValidos(turma, cursor, falta, bloqueado, null, 3000);
      if (previstas.length < falta) incompleto = true;
      if (previstas.length) cursor = L.somar(previstas[previstas.length - 1], 1);
    }
    const datas = [...jaDatas.map((data) => ({ data, origem: 'lancada' })), ...previstas.map((data) => ({ data, origem: 'prevista' }))];
    const executadas = lan.executadas || 0;
    saida.push({
      id: uc.id, numero: uc.numero, dias: uc.dias, lancadas: jaDatas.length, executadas, datas,
      inicio: datas[0]?.data || null, fim: datas[datas.length - 1]?.data || null,
      situacao: executadas >= uc.dias && uc.dias > 0 ? 'Concluída' : jaDatas.length ? (executadas ? 'Em andamento' : 'Planejada') : 'Prevista',
      excedente: Math.max(0, jaDatas.length - uc.dias),
    });
  }
  saida.forEach((u, i) => {
    u.fora_de_ordem = !sequencia?.ativa && u.lancadas > 0 && saida.slice(0, i).some((x) => x.lancadas < x.dias && x.situacao !== 'Concluída');
  });
  return { ucs: saida, incompleto };
}

module.exports = { diasUc, contar, preverUcs, SAIDAS };
