// Programação do Dia: o que acontece hoje na unidade (curso, UC, andar, sala), para as TVs e para consulta
const { q } = require('../db');

const HORARIOS = { 'Manhã': ['08:00', '12:00'], Tarde: ['13:30', '17:30'], Noite: ['18:30', '22:00'] };
const OBS_TURMA = { Planejada: 'Curso planejado', Encerrada: 'Curso encerrado', Cancelada: 'Curso cancelado', Cancelado: 'Curso cancelado', Remanejada: 'Curso remanejado', Remanejado: 'Curso remanejado' };

async function programacaoDoDia(unidadeId, data, { periodos = ['Manhã', 'Tarde', 'Noite'], encerradas = false } = {}) {
  const linhas = await q(`SELECT a.id, a.periodo, a.grupo, a.status, a.motivo, a.obs_tv, a.modalidade, a.titulo, a.tipo aula_tipo,
      t.codigo turma, t.situacao turma_situacao, t.hora_entrada, t.hora_saida, c.acronimo curso_acronimo, c.nome curso_nome, c.tipo curso_tipo,
      x.numero uc_numero, x.nome uc_nome, s.acronimo sala, s.nome sala_nome, s.andar, s.localizacao, CONCAT_WS(' e ', f.nome, f2.nome) docente
    FROM aulas a JOIN turmas t ON t.id=a.turma_id JOIN cursos c ON c.id=t.curso_id LEFT JOIN conteudos k ON k.id=a.conteudo_id LEFT JOIN ucs x ON x.id=k.uc_id
    LEFT JOIN salas s ON s.id=a.sala_id LEFT JOIN funcionarios f ON f.id=a.docente_id LEFT JOIN funcionarios f2 ON f2.id=a.docente2_id
    WHERE a.unidade_id=? AND a.data=? AND a.periodo IN (?) ORDER BY FIELD(a.periodo,'Manhã','Tarde','Noite'), s.andar, s.acronimo, t.codigo, a.grupo`, [unidadeId, data, periodos.length ? periodos : ['-']]);
  const vistos = new Set(); // dois conteúdos da mesma UC no mesmo dia (aula dividida) aparecem uma vez só
  return linhas.filter((l) => encerradas || !['Encerrada', 'Encerrado'].includes(l.turma_situacao)).filter((l) => {
    const k = [l.periodo, l.turma, l.grupo, l.uc_numero, l.titulo, l.sala, l.docente, l.status, l.modalidade].join('|');
    if (vistos.has(k)) return false; vistos.add(k); return true;
  }).map((l) => {
    const tecnico = /t[ée]cnic/i.test(l.curso_tipo || '');
    const ead = l.modalidade === 'EAD';
    let obs = '';
    if (l.status === 'Cancelada') obs = `Aula cancelada${l.motivo ? `: ${l.motivo}` : ''}`;
    else if (l.obs_tv) obs = l.obs_tv;
    else if (OBS_TURMA[l.turma_situacao]) obs = OBS_TURMA[l.turma_situacao];
    else if (ead) obs = 'Aula EAD';
    else obs = 'Em andamento';
    const [ini, fim] = [l.hora_entrada ? String(l.hora_entrada).slice(0, 5) : HORARIOS[l.periodo][0], l.hora_saida ? String(l.hora_saida).slice(0, 5) : HORARIOS[l.periodo][1]];
    return {
      id: l.id, periodo: l.periodo, horario: `${ini} às ${fim}`, turma: l.turma, grupo: l.grupo === 'Todos' ? '' : `Grupo ${l.grupo}`,
      curso: tecnico ? l.curso_acronimo : l.curso_nome, tipo_curso: tecnico ? 'Técnico' : 'Livre',
      uc: tecnico ? (l.uc_numero ? `UC ${l.uc_numero} - ${l.uc_nome}` : (l.titulo || l.aula_tipo || '')) : (l.titulo || ''),
      andar: ead ? '-' : (l.andar || l.localizacao || ''), sala: ead ? 'EAD' : (l.sala || 'A definir'), sala_nome: ead ? '' : (l.sala_nome || ''), docente: l.docente || '',
      observacao: obs, cancelada: l.status === 'Cancelada',
    };
  });
}

module.exports = { programacaoDoDia };
