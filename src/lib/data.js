// Datas no fuso da unidade (o servidor pode estar em UTC; "hoje" precisa ser o dia de quem usa o sistema)
const FUSO = process.env.TZ || 'America/Sao_Paulo';
const partes = (d = new Date()) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  .formatToParts(d).map((p) => [p.type, p.value]));
const hojeLocal = (d) => { const p = partes(d); return `${p.year}-${p.month}-${p.day}`; };
const horaLocal = (d) => { const p = partes(d); return `${p.hour}:${p.minute}`; };
// Período do dia pelo horário (Manhã até 12h, Tarde até 18h, depois Noite)
const periodoAgora = (d) => { const h = Number(horaLocal(d).slice(0, 2)); return h < 12 ? 'Manhã' : h < 18 ? 'Tarde' : 'Noite'; };
const segundaDaSemana = (iso) => { const t = Date.parse(`${iso}T00:00:00Z`); const dia = (new Date(t).getUTCDay() + 6) % 7; return new Date(t - dia * 86400000).toISOString().slice(0, 10); };
module.exports = { FUSO, hojeLocal, horaLocal, periodoAgora, segundaDaSemana };
