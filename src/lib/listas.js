// Listas personalizáveis (tipos, situações, perfis...). Valores padrão ficam aqui;
// a unidade pode acrescentar os seus em "Listas personalizadas". Itens em uso não são apagados.
const { q } = require('../db');

const { PADROES, SITUACOES_SAIDA } = require('./listas-padrao');

async function itens(chave, unidadeId) {
  const r = await q('SELECT valor FROM listas_opcoes WHERE chave=? AND (unidade_id IS NULL OR unidade_id=?) ORDER BY ordem, id', [chave, unidadeId]);
  return r.length ? r.map((x) => x.valor) : PADROES[chave].itens;
}

// Devolve cópia dos campos com as opções atuais (listas personalizáveis e turmas da unidade)
async function resolver(campos, unidadeId) {
  const cache = {};
  const saida = [];
  for (const c of campos) {
    if (c.dinamica) {
      cache[c.dinamica] ??= await itens(c.dinamica, unidadeId);
      saida.push({ ...c, opcoes: cache[c.dinamica] });
    } else if (c.fonte === 'turmas') {
      const t = await q('SELECT id, codigo FROM turmas WHERE unidade_id=? ORDER BY codigo', [unidadeId]);
      saida.push({ ...c, opcoes: t.map((x) => ({ valor: String(x.id), texto: x.codigo })) });
    } else if (c.fonte === 'funcionarios') {
      const t = await q('SELECT f.id, f.nome FROM funcionarios f JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=? WHERE f.ativo=1 ORDER BY f.nome', [unidadeId]);
      saida.push({ ...c, opcoes: t.map((x) => ({ valor: String(x.id), texto: x.nome })) });
    } else if (c.fonte === 'docentes') {
      const t = await q("SELECT f.id, f.nome FROM funcionarios f JOIN funcionario_unidade x ON x.funcionario_id=f.id AND x.unidade_id=? WHERE f.ativo=1 AND f.perfil IN ('Docente','Coordenador') ORDER BY f.nome", [unidadeId]);
      saida.push({ ...c, opcoes: t.map((x) => ({ valor: String(x.id), texto: x.nome })) });
    } else if (c.fonte === 'salas') {
      const t = await q('SELECT id, acronimo, nome FROM salas WHERE unidade_id=? AND ativo=1 ORDER BY acronimo', [unidadeId]);
      saida.push({ ...c, opcoes: t.map((x) => ({ valor: String(x.id), texto: `${x.acronimo} - ${x.nome}` })) });
    } else saida.push(c);
  }
  return saida;
}
async function entidadesResolvidas(entidades, unidadeId) {
  const r = {};
  for (const [nome, e] of Object.entries(entidades)) r[nome] = { ...e, campos: await resolver(e.campos, unidadeId) };
  return r;
}

module.exports = { PADROES, SITUACOES_SAIDA, itens, resolver, entidadesResolvidas };
