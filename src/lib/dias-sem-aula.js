// Tipos de dia do calendário da unidade que tiram a aula (e como o banco de horas do docente os trata).
// Feriado e Dia Abonado: abonados (sem horas a pagar; o Dia Abonado só o Gerente Geral pode dar).
// Recesso (inclui ponto facultativo, como o Carnaval), Emenda e Dispensa da unidade: sem aula, mas as horas do docente ficam a pagar.
// Férias dos cursos, Sem Aula e Reunião: valem só para as turmas, não mexem no banco de horas.
const BLOQUEIAM = ['Feriado', 'Emenda', 'Recesso', 'Dia Abonado', 'Dispensa da unidade'];
const SQL_BLOQUEIAM = BLOQUEIAM.map((t) => `'${t}'`).join(',');
const ABONAM = new Set(['Feriado', 'Dia Abonado']);
const PAGAM = new Set(['Recesso', 'Emenda', 'Dispensa da unidade']);

/** O evento vale para a turma? aplica_a: Todas | Técnica | Livre (cursos livres começam e terminam fora do calendário dos técnicos). */
const aplicaA = (f, livre) => !f.aplica_a || f.aplica_a === 'Todas' || (f.aplica_a === 'Livre') === Boolean(Number(livre));

module.exports = { BLOQUEIAM, SQL_BLOQUEIAM, ABONAM, PAGAM, aplicaA };
