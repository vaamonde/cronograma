const express = require('express');
const path = require('node:path');
const config = require('./config');
const auth = require('./auth');
const acesso = require('./rotas/acesso');

const app = express();
app.disable('x-powered-by');
// Nginx no mesmo servidor: usa o IP real do visitante (X-Forwarded-For) no bloqueio de tentativas e nos logs.
// Só vale quando a conexão vem do próprio servidor; acesso direto pela rede não consegue forjar o IP.
app.set('trust proxy', 'loopback');
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Resource-Policy': 'same-origin',
  });
  // HSTS só faz sentido (e só é seguro) quando o acesso é por HTTPS
  if (config.cookieSecure) res.set('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  next();
});

const raiz = path.join(__dirname, '..');
app.get('/favicon.ico', (req, res) => res.status(204).end());
app.use(express.static(path.join(raiz, 'public'), { etag: true, lastModified: true, setHeaders: (res) => res.set('Cache-Control', 'no-cache') })); // sempre confere se há versão nova (evita tela antiga após atualizar)
app.use('/vendor/bootstrap', express.static(path.join(raiz, 'node_modules/bootstrap/dist')));
app.use('/vendor/icons', express.static(path.join(raiz, 'node_modules/bootstrap-icons/font')));
app.use('/arquivos/publico', express.static(path.join(config.uploadDir, 'publico')));

const api = express.Router();
api.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  // Proteção contra CSRF: alterações só com cabeçalho enviado pelo próprio sistema
  if (!['GET', 'HEAD'].includes(req.method) && req.get('X-Requested-With') !== 'cronograma') {
    return res.status(403).json({ erro: 'Requisição recusada.' });
  }
  next();
});
// A importação de PO/PC em JSON aceita arquivos maiores, mas só depois do login
api.use((req, res, next) => (req.path === '/cursos/importar' ? next() : express.json({ limit: '200kb' })(req, res, next)));
api.use('/publico', acesso.publico);
api.use('/publico', require('./rotas/tv').publico);
api.use(auth.exigirLogin);
api.use(require('./lib/logs').middleware);
api.post('/cursos/importar', express.json({ limit: '3mb' }));
api.use(acesso.router);
api.use(require('./rotas/sistema'));
api.use(require('./rotas/equipe'));
api.use(require('./rotas/horarios').router);
api.use(require('./rotas/cursos').router);
api.use(require('./rotas/turmas').router);
api.use(require('./rotas/docencia').router);
api.use(require('./rotas/listas').router);
api.use(require('./rotas/parametros').router);
api.use(require('./rotas/alunos').router);
api.use(require('./rotas/aulas').router);
api.use(require('./rotas/reservas').router);
api.use(require('./rotas/projetos').router);
api.use(require('./rotas/avisos').router);
api.use(require('./rotas/banco-horas').router);
api.use(require('./rotas/relatorios-gestao').router);
api.use(require('./rotas/administracao').router);
api.use(require('./rotas/painel-coordenador').router);
api.use(require('./rotas/atividade-externa').router);
api.use(require('./rotas/carga-turma').router);
api.use(require('./rotas/relatorios').router);
api.use(require('./rotas/comunicacao').router);
api.use(require('./rotas/logs'));
api.use(require('./rotas/inventario'));
api.use(require('./rotas/estoque'));
api.use(require('./rotas/frequencia').router);
api.use(require('./rotas/docentes').router);
api.use(require('./rotas/preferencias').router);
api.use(require('./rotas/tv').router);
api.use(require('./rotas/cursos-arquivos').router);
api.use(require('./rotas/fotos-itens').router);
api.use(require('./rotas/salas').router);
api.use(require('./rotas/cadastros'));
api.use((req, res) => res.status(404).json({ erro: 'Recurso não encontrado.' }));
app.use('/api', api);
app.use('/arquivos/fotos', auth.exigirLogin, express.static(path.join(config.uploadDir, 'fotos')));
// Arquivos de salas e fotos de alunos: só para quem tem permissão no módulo
const comModulo = (modulo) => (req, res, next) => (auth.pode(req.u, modulo, 1) ? next() : res.status(403).json({ erro: 'Sem permissão.' }));
app.use('/arquivos/salas', auth.exigirLogin, comModulo('salas'), express.static(path.join(config.uploadDir, 'salas')));
// PO/PC em PDF: podem ser exibidos dentro do próprio sistema (moldura da mesma origem)
app.use('/arquivos/cursos', auth.exigirLogin, comModulo('cursos'), (req, res, next) => {
  res.set({ 'X-Frame-Options': 'SAMEORIGIN', 'Content-Security-Policy': "frame-ancestors 'self'", 'Content-Disposition': 'inline' });
  next();
}, express.static(path.join(config.uploadDir, 'cursos')));
// Painel de TV (Programação do Dia): página própria, abre pelo link secreto
app.get('/tv/:token', (req, res) => res.sendFile(path.join(raiz, 'public/tv.html')));
app.use('/arquivos/inventario', auth.exigirLogin, comModulo('inventario'), express.static(path.join(config.uploadDir, 'inventario')));
app.use('/arquivos/estoque', auth.exigirLogin, comModulo('estoque'), express.static(path.join(config.uploadDir, 'estoque')));
app.use('/arquivos/alunos', auth.exigirLogin, comModulo('alunos'), express.static(path.join(config.uploadDir, 'alunos')));

const DB = {
  ER_DUP_ENTRY: [409, 'Já existe um cadastro com estes dados (nome, acrônimo, login, e-mail ou ano).'],
  ER_ROW_IS_REFERENCED_2: [409, 'Há outros cadastros vinculados. Desative em vez de excluir.'],
  ER_NO_REFERENCED_ROW_2: [400, 'Referência inválida.'],
  ER_DATA_TOO_LONG: [400, 'Texto maior que o permitido.'],
};
app.use((err, req, res, next) => {
  const [status, erro] = DB[err.code] || [err.status || 500, err.status ? err.message : 'Erro interno. Consulte o log do servidor.'];
  if (status >= 500 && !err.status) console.error(err);
  res.status(status).json({ erro });
});
module.exports = app;
