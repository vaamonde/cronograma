// Recuperação de acesso: npm run admin:senha -- login
const crypto = require('node:crypto');
const { pool, q, um } = require('../src/db');
const { gerarHash } = require('../src/auth');

async function main() {
  const f = await um('SELECT id FROM funcionarios WHERE login=?', [process.argv[2] || 'admin']);
  if (!f) throw new Error('Login não encontrado.');
  const senha = `${crypto.randomBytes(9).toString('base64url')}7a`;
  await q('UPDATE funcionarios SET senha_hash=?, trocar_senha=1, ativo=1, bloqueado=0 WHERE id=?', [await gerarHash(senha), f.id]);
  await q('DELETE FROM sessoes WHERE funcionario_id=?', [f.id]);
  console.log(`Senha provisória: ${senha}`);
}
main().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => pool.end());
