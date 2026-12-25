// Quem o usuário enxerga nas telas de acompanhamento (calendário por período):
//  - administrador geral: tudo;
//  - docente: só o seu;
//  - coordenador e apoio: os docentes que têm o usuário como coordenador direto ou apoio (e ele mesmo);
//    enquanto nenhum vínculo estiver cadastrado, enxergam a unidade toda, como antes dos vínculos existirem;
//  - demais perfis (secretaria etc.): a unidade toda se tiverem permissão de equipe/aulas, senão só o seu.
// Retorna null (sem restrição) ou um Set com os ids de funcionários visíveis.
const { q } = require('../db');

async function docentesVisiveis(u) {
  if (u.todas_unidades) return null;
  if (u.perfil === 'Docente') return new Set([u.id]);
  if (u.perfil === 'Coordenador' || u.perfil === 'Apoio') {
    const lig = await q('SELECT id FROM funcionarios WHERE coordenador_id=? UNION SELECT funcionario_id FROM funcionario_apoios WHERE apoio_id=?', [u.id, u.id]);
    return lig.length ? new Set([u.id, ...lig.map((x) => x.id)]) : null;
  }
  return (u.permissoes?.aulas || 0) >= 3 || (u.permissoes?.funcionarios || 0) >= 2 ? null : new Set([u.id]);
}
module.exports = { docentesVisiveis };
