// Gravação de arquivos enviados: o tipo é conferido pelo conteúdo, não pelo nome
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('../config');
const { Erro } = require('./validacao');

function tipoDe(corpo, aceitaPdf) {
  if (corpo.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return 'png';
  if (corpo.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'jpg';
  if (corpo.toString('latin1', 0, 4) === 'RIFF' && corpo.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (aceitaPdf && corpo.toString('latin1', 0, 5) === '%PDF-') return 'pdf';
  return null;
}
async function gravar(pasta, corpo, { pdf = false } = {}) {
  if (!Buffer.isBuffer(corpo) || corpo.length < 12) throw new Erro(`Envie ${pdf ? 'um PDF ou ' : ''}uma imagem PNG, JPG ou WEBP.`);
  const ext = tipoDe(corpo, pdf);
  if (!ext) throw new Erro('Arquivo inválido: use PNG, JPG, WEBP' + (pdf ? ' ou PDF.' : '.'));
  const nome = `${crypto.randomBytes(16).toString('hex')}.${ext}`;
  await fs.mkdir(path.join(config.uploadDir, pasta), { recursive: true });
  await fs.writeFile(path.join(config.uploadDir, pasta, nome), corpo);
  return nome;
}
const apagar = (pasta, nome) => (nome ? fs.rm(path.join(config.uploadDir, pasta, nome), { force: true }) : undefined);

module.exports = { gravar, apagar };
