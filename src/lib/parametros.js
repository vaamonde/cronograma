// Parâmetros e regras de negócio da unidade, num só lugar. Cada item tem um padrão: sem valor gravado, vale o padrão.
// Para criar um novo parâmetro, basta acrescentar uma linha em CATALOGO e ler com valor()/todos().
const { q } = require('../db');

const CATALOGO = [
  { grupo: 'Calendário e horas por período', chave: 'horas_manha', rotulo: 'Horas de aula na manhã', tipo: 'num', padrao: 4, min: 1, max: 12, passo: 0.5, ajuda: 'Usado no quadro-resumo do mês e no calendário por período.' },
  { grupo: 'Calendário e horas por período', chave: 'horas_tarde', rotulo: 'Horas de aula na tarde', tipo: 'num', padrao: 4, min: 1, max: 12, passo: 0.5 },
  { grupo: 'Calendário e horas por período', chave: 'horas_noite', rotulo: 'Horas de aula na noite', tipo: 'num', padrao: 3.5, min: 1, max: 12, passo: 0.5 },
  { grupo: 'Calendário e horas por período', chave: 'horas_sabado', rotulo: 'Horas de aula no sábado', tipo: 'num', padrao: 4, min: 1, max: 12, passo: 0.5 },
  { grupo: 'Padrões para cursos novos', chave: 'curso_horas_diurno', rotulo: 'Horas por dia – manhã/tarde', tipo: 'num', padrao: 4, min: 1, max: 12, passo: 0.5, ajuda: 'Vira o valor inicial ao cadastrar um curso. Cursos já criados não mudam.' },
  { grupo: 'Padrões para cursos novos', chave: 'curso_horas_noturno', rotulo: 'Horas por dia – noite', tipo: 'num', padrao: 3.5, min: 1, max: 12, passo: 0.5 },
  { grupo: 'Padrões para cursos novos', chave: 'curso_freq_minima', rotulo: 'Frequência mínima (%)', tipo: 'num', padrao: 75, min: 1, max: 100, passo: 1, inteiro: true },
  { grupo: 'Padrões para cursos novos', chave: 'curso_tolerancia', rotulo: 'Tolerância de excesso de carga (h)', tipo: 'num', padrao: 3.5, min: 0, max: 40, passo: 0.5 },
  { grupo: 'Padrões para cursos novos', chave: 'curso_arredondamento', rotulo: 'Arredondar dias por', tipo: 'enum', padrao: 'Automático', opcoes: ['Automático', 'Por UC', 'Por conteúdo'] },
  { grupo: 'Alertas (janelas de aviso)', chave: 'alerta_conflitos_dias', rotulo: 'Conflitos de aula: olhar os próximos (dias)', tipo: 'num', padrao: 30, min: 1, max: 120, passo: 1, inteiro: true },
  { grupo: 'Alertas (janelas de aviso)', chave: 'alerta_sem_docente_dias', rotulo: 'Aulas sem docente ou sala: olhar os próximos (dias)', tipo: 'num', padrao: 14, min: 1, max: 120, passo: 1, inteiro: true },
  { grupo: 'Alertas (janelas de aviso)', chave: 'alerta_formacao_dias', rotulo: 'Formações e certificações: avisar com (dias)', tipo: 'num', padrao: 60, min: 1, max: 365, passo: 1, inteiro: true },
  { grupo: 'Retenção dos logs', chave: 'log_retencao_anos', rotulo: 'Guardar os logs por (anos letivos)', tipo: 'num', padrao: 5, min: 5, max: 30, passo: 1, inteiro: true, ajuda: 'Mínimo de 5 anos (LGPD). Ficam o ano atual e os anos anteriores dentro deste prazo.' },
  { grupo: 'Retenção dos logs', chave: 'log_retencao_auto', rotulo: 'Limpeza automática dos logs vencidos', tipo: 'enum', opcoes: ['Não', 'Sim'], padrao: 'Não', ajuda: 'Se "Sim", o sistema remove sozinho os registros mais antigos que o prazo. Prefira fazer um backup antes.' },
  { grupo: 'Alertas por e-mail', chave: 'email_alertas_auto', rotulo: 'Enviar resumo dos alertas por e-mail', tipo: 'enum', opcoes: ['Não', 'Sim'], padrao: 'Não', ajuda: 'Precisa do e-mail (SMTP) configurado e ativo, e cada pessoa precisa marcar a opção em Meu perfil.' },
  { grupo: 'Alertas por e-mail', chave: 'email_alertas_intervalo_h', rotulo: 'Intervalo mínimo entre resumos (horas)', tipo: 'num', padrao: 4, min: 1, max: 72, passo: 1, inteiro: true },
  { grupo: 'Alertas por e-mail', chave: 'email_alertas_nivel', rotulo: 'Quais alertas enviar', tipo: 'enum', opcoes: ['Só urgentes', 'Urgentes e de atenção'], padrao: 'Urgentes e de atenção' },
  { grupo: 'Projetos', chave: 'projeto_valor_hora', rotulo: 'Valor da hora do professor em serviços externos (R$, para o relatório de custo)', tipo: 'num', padrao: 0, min: 0, max: 5000, passo: 0.01 },
  { grupo: 'Alertas (janelas de aviso)', chave: 'alerta_faltas_seguidas', rotulo: 'Aluno com faltas seguidas: avisar a partir de (dias de aula seguidos)', tipo: 'num', padrao: 3, min: 2, max: 30, passo: 1, inteiro: true },
  { grupo: 'Alertas (janelas de aviso)', chave: 'alerta_contrato_dias', rotulo: 'Fim de contrato PJ/PF: avisar com (dias)', tipo: 'num', padrao: 30, min: 1, max: 365, passo: 1, inteiro: true },
  { grupo: 'Acesso por área', chave: 'escopo_por_area', rotulo: 'Cada coordenador e docente vê só as suas áreas (0 = não, 1 = sim)', tipo: 'num', padrao: 0, min: 0, max: 1, passo: 1, inteiro: true, ajuda: 'Desligado: todos veem tudo da unidade. Ligado: Coordenador e Docente veem só os cursos e turmas das áreas (centros de custo) cadastradas no seu perfil, e os cursos em que lecionam; Gerência, Secretaria, Apoio e administradores veem tudo. Cursos sem área ficam visíveis a todos até serem classificados.' },
  { grupo: 'Carga do docente (70/30) e EAD', chave: 'ead_conta_aula', rotulo: 'Aula EAD conta como hora de aula (70%)', tipo: 'num', padrao: 1, min: 0, max: 1, passo: 1, inteiro: true, ajuda: '1 = as horas de aula EAD entram nos 70% de aula do docente (ele conduz a aula a distância); 0 = ficam de fora e contam como planejamento. Reunião Pedagógica nunca conta como aula.' },
  { grupo: 'Banco de horas', chave: 'bh_tolerancia_min', rotulo: 'Tolerância por marcação (min)', tipo: 'num', padrao: 5, min: 0, max: 15, passo: 1, inteiro: true, ajuda: 'Marcação até este tempo do horário da escala vale o horário da escala (CLT, art. 58 §1º).' },
  { grupo: 'Banco de horas', chave: 'bh_tolerancia_dia_min', rotulo: 'Limite da tolerância por dia (min)', tipo: 'num', padrao: 10, min: 0, max: 30, passo: 1, inteiro: true, ajuda: 'Se a soma dos desvios do dia passar disto, vale o horário real de todas as marcações.' },
  { grupo: 'Banco de horas', chave: 'bh_credito_justificar_min', rotulo: 'Crédito no dia que exige justificativa (min)', tipo: 'num', padrao: 30, min: 0, max: 240, passo: 1, inteiro: true },
  { grupo: 'Banco de horas', chave: 'bh_credito_aviso_min', rotulo: 'Avisar crédito do dia a partir de (min)', tipo: 'num', padrao: 25, min: 0, max: 240, passo: 1, inteiro: true, ajuda: 'O indicado é fazer 20 a 25 minutos a mais por dia, sem precisar justificar.' },
  { grupo: 'Banco de horas', chave: 'bh_debito_justificar_min', rotulo: 'Débito no dia que exige justificativa (min)', tipo: 'num', padrao: 15, min: 0, max: 240, passo: 1, inteiro: true },
  { grupo: 'Banco de horas', chave: 'bh_extra_max_min', rotulo: 'Limite de hora extra por dia com banco negativo (min)', tipo: 'num', padrao: 90, min: 30, max: 240, passo: 5, inteiro: true, ajuda: 'Com saldo negativo o docente pode fazer até 1h30 a mais por dia para pagar o débito.' },
  { grupo: 'Banco de horas', chave: 'bh_saida_noite_rh', rotulo: 'Fim da noite na escala do RH', tipo: 'enum', opcoes: ['22:26', '22:30'], padrao: '22:26', ajuda: 'O cálculo do RH considera a escala da noite até 22:26. Vale ao sugerir a escala de referência.' },
  { grupo: 'Banco de horas', chave: 'bh_alerta_negativo_h', rotulo: 'Alertar saldo negativo a partir de (horas)', tipo: 'num', padrao: 16, min: 1, max: 200, passo: 1, inteiro: true },
  { grupo: 'Banco de horas', chave: 'bh_alerta_positivo_h', rotulo: 'Alertar saldo positivo a partir de (horas)', tipo: 'num', padrao: 40, min: 1, max: 400, passo: 1, inteiro: true },
];
const POR_CHAVE = new Map(CATALOGO.map((p) => [p.chave, p]));

// Converte e valida o valor de um parâmetro; devolve null se for inválido
function normalizar(p, bruto) {
  if (p.tipo === 'enum') return p.opcoes.includes(bruto) ? bruto : null;
  const n = Number(String(bruto).replace(',', '.'));
  if (!Number.isFinite(n) || n < p.min || n > p.max) return null;
  if (p.inteiro && !Number.isInteger(n)) return null;
  return n;
}

async function todos(unidadeId) {
  const r = await q('SELECT chave, valor FROM parametros WHERE unidade_id=?', [unidadeId]);
  const gravados = new Map(r.map((x) => [x.chave, x.valor]));
  const out = {};
  for (const p of CATALOGO) {
    const v = gravados.has(p.chave) ? normalizar(p, gravados.get(p.chave)) : null;
    out[p.chave] = v ?? p.padrao;
  }
  return out;
}
const valor = async (unidadeId, chave) => (await todos(unidadeId))[chave];

// Aplica os padrões da unidade ao formulário de curso (valor inicial dos campos)
async function comPadroes(entidades, unidadeId) {
  const v = await todos(unidadeId);
  const mapa = { horas_dia_diurno: 'curso_horas_diurno', horas_dia_noturno: 'curso_horas_noturno', frequencia_minima: 'curso_freq_minima', tolerancia_excesso: 'curso_tolerancia', arredondamento: 'curso_arredondamento' };
  if (!entidades.cursos) return entidades;
  return { ...entidades, cursos: { ...entidades.cursos, campos: entidades.cursos.campos.map((c) => (mapa[c.nome] ? { ...c, inicial: v[mapa[c.nome]] } : c)) } };
}

module.exports = { CATALOGO, POR_CHAVE, normalizar, todos, valor, comPadroes };
