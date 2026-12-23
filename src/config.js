const path = require('node:path');
const e = process.env;
const local = ['127.0.0.1', 'localhost', '::1'].includes(e.DB_HOST || 'localhost');
module.exports = {
  porta: Number(e.PORTA || 20000),
  host: e.HOST || '0.0.0.0',
  db: {
    host: e.DB_HOST || 'localhost', port: Number(e.DB_PORT || 3306),
    user: e.DB_USER || 'cronograma', password: e.DB_PASSWORD ?? 'cronograma',
    database: e.DB_NAME || 'cronograma',
    // MySQL 8.4 (caching_sha2_password): troca de chave só em conexão local;
    // em servidor remoto a conexão usa TLS (DB_SSL=false desliga, DB_SSL=verificar exige certificado válido)
    allowPublicKeyRetrieval: local,
    ssl: local || e.DB_SSL === 'false' ? undefined : { rejectUnauthorized: e.DB_SSL === 'verificar' },
  },
  cookieSecure: e.COOKIE_SECURE === 'true',
  sessaoHoras: Number(e.SESSAO_HORAS || 10),
  // Inatividade máxima (minutos) antes de encerrar a sessão; 5 a 480
  sessaoOciosaMin: Math.min(480, Math.max(5, Number(e.SESSAO_OCIOSA_MIN || 30))),
  uploadDir: path.resolve(__dirname, '..', e.UPLOAD_DIR || 'uploads'),
  consultasExternas: e.CONSULTAS_EXTERNAS !== 'false',
};
