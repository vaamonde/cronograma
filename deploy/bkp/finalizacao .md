01) ITENS CONSIDERADOS PARA UMA PRÓXIMA ETAPA - OUTRO PROMPT
NÃO FAZER AGORA: Backup agendado e fora do servidor. O backup.sh existe, mas a execução automática e a cópia externa ainda não.
NÃO FAZER AGORA: HTTPS atrás de proxy reverso, necessário antes de expor o sistema fora da rede. Também faz a cópia de texto funcionar sem o plano alternativo.
NÃO FAZER AGORA: Autenticação em dois fatores (TOTP).
NÃO FAZER AGORA: Rodar de fato o Docker (docker compose up -d --build); nunca foi executado.

02) ITENS PARA FAZER AGORA E FINALIZAR ESSES RECURSOS
FAZER AGORA: Política de retenção dos logs. Hoje eles só crescem, por decisão sua. - EM CONFIGURAÇÕES CRIAR ESSE RECURSO, FAZER O PROCEDIMENTO DE RETENÇÃO COM BASE NO ANO LETIVO, GUARDAR NO MÍNIMO DE 5 ANOS CONFORME A LEI LGPD.
FAZER AGORA: Alertas por e-mail. Hoje os alertas aparecem só dentro do sistema. - EM CONFIGURAÇÕES CRIAR AS POSSIBILIDADES DE CONFIGURAR O MTA/SMTP
FAZER AGORA: Painel do coordenador.
FAZER AGORA: Aviso no cadastro de feriado dizendo quantas turmas foram afetadas.
FAZER AGORA: Atividade externa lançada como "Curso" ou "Complementar" não entra na frequência por UC, porque não tem conteúdo vinculado. Só a opção "Conteúdo" entra. - TODA A ATIVIDADE EXTERNA ENTRA NA CARGA HORÁRIA DO CURSO, COMO O PROJETO INTEGRADOR EXTERNO TAMBÉM, TODOS TEM ACOMPANHAMENTO DO DOCENTE DAQUELE CONTEÚDO, UC OU PI.

03) ITENS QUE PRECISA DE MAIS TESTES E UMA ANALISAR MELHOR
VAMOS CONVERSAR NA PRÓXIMA ETAPA SOBRE ISSO E OUTROS ERROS NOS CURSOS EM RELAÇÃO A CARGA HORÁRIA E DIAS DE AULAS: Unificar os cursos livres duplicados FCP-FO-4H e FCP-FO-3.5H em um só, com "Por UC". Eu ofereci e o senhor não respondeu.
VOU TESTAR AINDA: Testar o deploy/resetar.sh, entregue em 24/12 como patch separado e ainda a aplicar.
VOU TESTAR AINDA: Registrar no checklist.md o resultado dos testes da Etapa 20: cálculo das horas de Projetos no 70/30, reserva do Átrio, serviço do Lab Maker e custo.

04) FINALIZAÇÕES.
PODE FICAR FORA: 2026: Véspera de Natal e Ano Novo ainda não estão cadastrados como feriado. O SISTEMA VAI CONSIDERAR A PARTIR DE 2027
VOU CADASTRAR AULAS ALEATÓRIAS DE TESTES: Na turma TSC03, ainda não há aulas lançadas. EM JANEIRO COMEÇA UMA TURMA REAL, ESSA SIM SERÁ A BASE FINAL DO TESTE
IDEM DO DE CIMA: Há 69 conteúdos sem docente.
OK: Esses itens são de cadastro, não de código, e dependem do senhor.
