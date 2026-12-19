class Erro extends Error {
  constructor(mensagem, status = 400) { super(mensagem); this.status = status; }
}

const limparCnpj = (v) => String(v).toUpperCase().replace(/[.\-/\s]/g, '');

// CNPJ numérico ou alfanumérico (módulo 11, valor do caractere = ASCII - 48)
function cnpjValido(v) {
  const c = limparCnpj(v);
  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(c) || /^(.)\1{13}$/.test(c)) return false;
  const dv = (base) => {
    let peso = 2, soma = 0;
    for (let i = base.length - 1; i >= 0; i--) {
      soma += (base.charCodeAt(i) - 48) * peso;
      peso = peso === 9 ? 2 : peso + 1;
    }
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const d1 = dv(c.slice(0, 12));
  const d2 = dv(c.slice(0, 12) + d1);
  return c.slice(12) === `${d1}${d2}`;
}

const dataValida = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s &&
  s >= '1900-01-01' && s <= '2199-12-31';

const urlValida = (s) => {
  try { return ['http:', 'https:'].includes(new URL(s).protocol); } catch { return false; }
};

const valoresDe = (campo) => campo.opcoes.map((o) => (typeof o === 'object' ? String(o.valor) : o));

function converter(campo, bruto) {
  const rot = campo.rotulo;
  if (bruto === undefined && campo.inicial !== undefined && ['enum', 'set'].includes(campo.tipo)) bruto = campo.inicial; // omitido: valor padrão
  if (campo.tipo === 'bool') {
    if (bruto === undefined && campo.inicial !== undefined) return Number(campo.inicial) ? 1 : 0; // campo omitido: valor padrão
  }
  if (campo.tipo === 'bool') return bruto === true || bruto === 1 || bruto === '1' || bruto === 'true' ? 1 : 0;
  if (campo.tipo === 'hora') {
    const t = String(bruto ?? '').trim();
    if (!t) { if (campo.obrig) throw new Erro(`${rot} é obrigatório.`); return null; }
    if (!/^([01]\d|2[0-3]):[0-5]\d(:00)?$/.test(t)) throw new Erro(`${rot}: use HH:MM.`);
    return t.slice(0, 5);
  }
  if (campo.tipo === 'set') {
    const lista = Array.isArray(bruto) ? bruto : String(bruto ?? '').split(',').filter(Boolean);
    if (lista.some((x) => !valoresDe(campo).includes(x))) throw new Erro(`${rot}: opção inválida.`);
    if (campo.obrig && !lista.length) throw new Erro(`${rot} é obrigatório.`);
    return lista.join(',');
  }
  if (bruto !== null && typeof bruto === 'object') throw new Erro(`${rot}: valor inválido.`);
  const s = String(bruto ?? '').trim();
  if (!s) {
    if (campo.obrig) throw new Erro(`${rot} é obrigatório.`);
    return campo.padrao ?? null;
  }
  switch (campo.tipo) {
    case 'int': case 'dec': {
      const n = Number(s.replace(',', '.'));
      if (!Number.isFinite(n) || (campo.tipo === 'int' && !Number.isInteger(n))) throw new Erro(`${rot}: número inválido.`);
      if (n < (campo.min ?? 0) || n > (campo.maxv ?? 100000)) throw new Erro(`${rot}: fora do intervalo permitido.`);
      return n;
    }
    case 'data':
      if (!dataValida(s)) throw new Erro(`${rot}: data inválida.`);
      return s;
    case 'enum':
      if (!valoresDe(campo).includes(s)) throw new Erro(`${rot}: opção inválida.`);
      return s;
    case 'cnpj':
      if (!cnpjValido(s)) throw new Erro('CNPJ inválido (dígito verificador não confere).');
      return limparCnpj(s);
    case 'cep': {
      const c = s.replace(/\D/g, '');
      if (c.length !== 8) throw new Erro('CEP deve ter 8 dígitos.');
      return c;
    }
    case 'email':
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) || s.length > 160) throw new Erro(`${rot}: e-mail inválido.`);
      return s.toLowerCase();
    case 'url':
      if (!urlValida(s) || s.length > 500) throw new Erro(`${rot}: informe um endereço http(s) válido.`);
      return s;
    default:
      if (s.length > (campo.max ?? 160)) throw new Erro(`${rot}: máximo de ${campo.max ?? 160} caracteres.`);
      return s;
  }
}

// Só os campos declarados são aceitos (evita gravação indevida de colunas)
function validar(campos, corpo = {}) {
  return Object.fromEntries(campos.map((c) => [c.nome, converter(c, corpo[c.nome])]));
}

module.exports = { Erro, validar, cnpjValido, limparCnpj, dataValida, urlValida };
