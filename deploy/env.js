// Leitura e gravação do .env com validação e valores padrão (usado por configurar.sh).
//   node env.js <arquivo> mostrar <raiz>
//   node env.js <arquivo> definir <raiz> CHAVE   (o valor vem em CFG_VALOR, para não aparecer na lista de processos)
//   node env.js <arquivo> padrao <raiz> CHAVE
const fs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');

const inteiro = (min, max) => (v) => (/^\d+$/.test(v) && +v >= min && +v <= max ? null : `use um número de ${min} a ${max}`);
const escolha = (...op) => (v) => (op.includes(v) ? null : `use: ${op.filter(Boolean).join(', ') || 'vazio'}`);
const bool = escolha('true', 'false');
const simples = (v) => (/^[^\s'"`#]+$/.test(v) ? null : 'sem espaços, aspas ou #');
const chaves = (raiz) => ({
  PORTA: ['20000', inteiro(1, 65535), 'Porta do sistema'],
  HOST: ['0.0.0.0', simples, 'Endereço de escuta (127.0.0.1 = só neste servidor)'],
  DB_HOST: ['localhost', simples, 'Servidor MySQL'],
  DB_PORT: ['3306', inteiro(1, 65535), 'Porta do MySQL'],
  DB_NAME: ['cronograma', (v) => (/^[A-Za-z0-9_]{1,64}$/.test(v) ? null : 'use letras, números e _'), 'Nome do banco'],
  DB_USER: ['cronograma', simples, 'Usuário do banco'],
  DB_PASSWORD: ['cronograma', () => null, 'Senha do banco'],
  DB_SSL: ['', escolha('', 'false', 'verificar'), 'TLS com MySQL remoto (vazio, false ou verificar)'],
  COOKIE_SECURE: ['false', bool, 'true somente com HTTPS na frente'],
  SESSAO_HORAS: ['10', inteiro(1, 72), 'Duração máxima da sessão (horas)'],
  SESSAO_OCIOSA_MIN: ['30', inteiro(5, 480), 'Sessão sem uso (minutos)'],
  UPLOAD_DIR: [path.join(raiz, 'uploads'), (v) => (/^\/[A-Za-z0-9._\/-]+$/.test(v) ? null : 'use um caminho completo, sem espaços nem acentos'), 'Pasta dos arquivos enviados'],
  CONSULTAS_EXTERNAS: ['true', bool, 'Consulta de CEP e CNPJ na internet'],
  TZ: ['America/Sao_Paulo', (v) => (/^[A-Za-z0-9_+\/-]+$/.test(v) && !v.includes('..') && fs.existsSync(`/usr/share/zoneinfo/${v}`) ? null : 'fuso desconhecido (ex.: America/Manaus)'), 'Fuso horário'],
});

// Mesma regra de aspas de scripts/configurar.js
function aspas(v) {
  if (/[\r\n]/.test(v)) throw new Error('Valor com quebra de linha não é aceito.');
  if (/^[A-Za-z0-9._\/:+-]*$/.test(v)) return v;
  const q = ["'", '`', '"'].find((c) => !v.includes(c));
  if (!q || (q === '"' && v.includes('\\n'))) throw new Error('O valor mistura aspas simples, duplas e crase; use outro.');
  return `${q}${v}${q}`;
}

// valor null remove a linha; comentários e chaves desconhecidas são preservados
function gravar(arq, chave, valor) {
  const linhas = fs.existsSync(arq) ? fs.readFileSync(arq, 'utf8').replace(/\n+$/, '').split('\n') : [];
  const re = new RegExp(`^\\s*(export\\s+)?${chave}\\s*=`);
  const nova = valor === null ? [] : [`${chave}=${aspas(valor)}`];
  const i = linhas.findIndex((l) => re.test(l));
  const resto = linhas.filter((l) => !re.test(l));
  resto.splice(i < 0 ? resto.length : i, 0, ...nova);
  fs.writeFileSync(arq, `${resto.join('\n')}\n`, { mode: 0o600 });
}

try {
  const [arq, cmd, raiz, chave] = process.argv.slice(2);
  const CHAVES = chaves(raiz);
  const atual = fs.existsSync(arq) ? parseEnv(fs.readFileSync(arq, 'utf8')) : {};
  if (cmd === 'mostrar') {
    console.log(`${'CHAVE'.padEnd(20)}${'ATUAL'.padEnd(32)}${'PADRÃO'.padEnd(32)}DESCRIÇÃO`);
    for (const [k, [padrao, , desc]] of Object.entries(CHAVES)) {
      let v = atual[k] ?? '(padrão)';
      if (k === 'DB_PASSWORD' && atual[k] !== undefined) v = '********';
      console.log(`${k.padEnd(20)}${(v || '(vazio)').padEnd(32)}${(k === 'DB_PASSWORD' ? '********' : padrao || '(vazio)').padEnd(32)}${desc}`);
    }
  } else {
    if (!Object.hasOwn(CHAVES, chave)) throw new Error(`Chave desconhecida: ${chave}. Veja "configurar.sh mostrar".`);
    const [padrao, validar] = CHAVES[chave];
    const valor = cmd === 'padrao' ? padrao : process.env.CFG_VALOR ?? '';
    const problema = validar(valor);
    if (problema) throw new Error(`${chave}: ${problema}.`);
    gravar(arq, chave, chave === 'DB_SSL' && valor === '' ? null : valor);
  }
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
