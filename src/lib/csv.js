// Leitura de CSV (Excel pt-BR usa ";"): aspas, BOM, linhas em branco e separador detectado pela primeira linha
function ler(texto) {
  const t = String(texto || '').replace(/^\uFEFF/, '');
  const primeira = t.split(/\r?\n/, 1)[0] || '';
  const sep = (primeira.match(/;/g) || []).length >= (primeira.match(/,/g) || []).length && primeira.includes(';') ? ';' : (primeira.includes('\t') ? '\t' : ',');
  const linhas = [];
  let campo = '', linha = [], aspas = false;
  const fecharCampo = () => { linha.push(campo); campo = ''; };
  const fecharLinha = () => { fecharCampo(); if (linha.some((c) => c.trim() !== '')) linhas.push(linha); linha = []; };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (aspas) {
      if (c === '"') { if (t[i + 1] === '"') { campo += '"'; i++; } else aspas = false; } else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === sep) fecharCampo();
    else if (c === '\n') fecharLinha();
    else if (c !== '\r') campo += c;
  }
  if (campo !== '' || linha.length) fecharLinha();
  return linhas;
}
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const DIAS = ['segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
const NOME_DIA = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
// "Seg-Sex", "Seg a Qui", "Seg, Qua, Sex", "Segunda,Terça" -> ['Segunda', ...]; null se não entender
function dias(txt) {
  const t = norm(String(txt || '').replace(/-/g, ' a ')).replace(/_/g, ' ').trim();
  if (!t) return null;
  const idx = (w) => DIAS.findIndex((d) => d.startsWith(w.slice(0, 3)) && w.length >= 3);
  const faixa = /^(\w{3,})\s*(?:a|ate|-)\s*(\w{3,})$/.exec(t) || /^(\w{3,}) (?:a|ate) (\w{3,})$/.exec(t);
  if (faixa) {
    const [i, j] = [idx(faixa[1]), idx(faixa[2])];
    if (i < 0 || j < 0 || j < i) return null;
    return NOME_DIA.slice(i, j + 1);
  }
  const out = [];
  for (const w of t.split(/[\s,;]+/).filter(Boolean)) { const i = idx(w); if (i < 0) return null; if (!out.includes(NOME_DIA[i])) out.push(NOME_DIA[i]); }
  return out.length ? out : null;
}
function data(txt) {
  const t = String(txt || '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (!m) { const b = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t); if (b) m = [null, b[3], b[2].padStart(2, '0'), b[1].padStart(2, '0')]; }
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
module.exports = { ler, norm, dias, data };
