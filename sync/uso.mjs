// Uso da org: quanto cada objeto e cada usuario se mexe (org de uso.org, em geral a producao).
// Somente leitura: so SOQL (GET /query) e GET /limits/recordCount. Nada de DML.
// Saida: sync/.state/uso.json, lido pelo generate.mjs (indicador nas notas + nota "Uso da Org").
// Tudo pelo sf CLI: nenhum token passa por aqui e nada de credencial e gravado.
import fs from 'node:fs';
import path from 'node:path';
import { exec } from 'node:child_process';
import { promisify } from 'node:util';

import { cfg, STATE, SF_PROJECT } from './config.mjs';
const ORG = cfg.uso?.org ?? cfg.org;
const SRC = path.join(SF_PROJECT, 'force-app', 'main', 'default', 'objects');
const API = 'v62.0';
const DIA = 864e5;

// ---------- conexao ----------
// Tudo pelo sf CLI (ele renova a sessao). Nenhum token passa por aqui.
const sh = promisify(exec);
const sf = async (args) => {
  try {
    const { stdout } = await sh(`sf ${args}`, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    return JSON.parse(stdout);
  } catch (e) {
    let msg = e.message;
    try {
      const j = JSON.parse(e.stdout);
      msg = j.message ?? j[0]?.message ?? msg;
    } catch {}
    throw new Error(String(msg).split(/\r?\n/)[0]);
  }
};
const get = (rel) => sf(`api request rest "/services/data/${API}${rel}" -o ${ORG}`);
const soql = async (q) => (await sf(`data query -o ${ORG} --json -q "${q}"`)).result;

// Varias consultas ao mesmo tempo, sem estourar a org
const emLotes = async (itens, n, fn) => {
  const out = [];
  for (let i = 0; i < itens.length; i += n) out.push(...(await Promise.all(itens.slice(i, i + n).map(fn))));
  return out;
};

// ---------- objetos ----------
// Mesma lista das notas (metadados de cfg.org). Custom Metadata e Platform Event nao tem "uso" por registro.
const gerenciado = (n) => /^[A-Za-z0-9]+__[A-Za-z0-9_]+__[a-z]+$/.test(n);
const objetos = (fs.existsSync(SRC) ? fs.readdirSync(SRC) : []).filter(
  (o) => !/__(mdt|e)$/.test(o) && !(cfg.ignorarGerenciados && gerenciado(o)),
);

// Sem metadados (retrieve no meio ou falhou): nao sobrescreve a ultima medicao boa
if (!objetos.length) throw new Error(`Nenhum objeto em ${SRC}: rode o retrieve antes. uso.json mantido.`);

const totais = {};
for (let i = 0; i < objetos.length; i += 40) {
  try {
    const r = await get(`/limits/recordCount?sObjects=${objetos.slice(i, i + 40).join(',')}`);
    for (const s of r.sObjects ?? []) totais[s.name] = s.count;
  } catch (e) {
    console.warn(`recordCount: ${e.message}`);
  }
}

// Nivel pelos registros CRIADOS em 90 dias. "Alterados" nao serve de regua: as integracoes
// regravam tabelas inteiras todo dia (ex.: um objeto inteiro alterado no mes).
const nivelObjeto = (u) => {
  if (u.existe === false) return `Só na ${cfg.org}`; // objeto das notas que nao existe na org do uso
  if (!u.ultima) return 'Vazio'; // nenhum registro
  if (u.criados90 >= 3000) return 'Muito usado'; // ~1.000 por mes
  if (u.criados90 >= 300) return 'Bastante usado'; // ~100 por mes
  if (u.criados90 >= 1) return 'Pouco usado';
  if (u.alterados30 >= 1) return 'Só atualizações'; // nada novo, mas algo (integracao?) ainda mexe
  return 'Sem uso recente';
};

const criadoresPorObjeto = {}; // obj -> [{id, n}]
const usoObjetos = {};
await emLotes(objetos, 10, async (o) => {
  const u = { total: totais[o] ?? null, alterados30: null, criados90: null, ultima: null };
  try {
    const [alt, cri, ult, quem] = await Promise.all([
      soql(`SELECT COUNT() FROM ${o} WHERE SystemModstamp = LAST_N_DAYS:30`),
      soql(`SELECT COUNT() FROM ${o} WHERE CreatedDate = LAST_N_DAYS:90`),
      soql(`SELECT SystemModstamp FROM ${o} ORDER BY SystemModstamp DESC LIMIT 1`),
      soql(`SELECT CreatedById, COUNT(Id) n FROM ${o} WHERE CreatedDate = LAST_N_DAYS:30 GROUP BY CreatedById`).catch(() => null),
    ]);
    u.alterados30 = alt.totalSize;
    u.criados90 = cri.totalSize;
    u.ultima = ult.records?.[0]?.SystemModstamp?.slice(0, 10) ?? null;
    if (quem) {
      criadoresPorObjeto[o] = quem.records.map((r) => ({ id: r.CreatedById, n: r.n }));
      u.criados30 = quem.records.reduce((s, r) => s + r.n, 0);
    }
  } catch (e) {
    // Objeto das notas (cfg.org) que nao existe na org do uso: informacao util por si so
    if (/not supported|sObject type .* is not supported|INVALID_TYPE/i.test(e.message)) u.existe = false;
    else u.erro = e.message.slice(0, 120);
  }
  u.nivel = u.erro ? null : nivelObjeto(u);
  usoObjetos[o] = u;
});

// ---------- usuarios ----------
// Quase todo mundo entra todo dia, entao o login so separa quem sumiu. O que diferencia e o
// quanto a pessoa cria de registro (nos objetos documentados) em 30 dias.
const nivelUsuario = (u, agora) => {
  if (!u.ultimoLogin) return 'Nunca entrou';
  const dias = (agora - new Date(u.ultimoLogin)) / DIA;
  if (dias > 30) return 'Inativo';
  if (dias > 7 || u.logins30 < 10) return 'Ocasional';
  if (u.criados30 >= 1000) return 'Muito ativo';
  return 'Ativo';
};
// Contas de integracao/API: entram e criam muito, mas nao sao gente usando a org
const ehIntegracao = (perfil, nome) => /integra|api only|minimum access|analytics cloud|insights|salesforceiq/i.test(`${perfil} ${nome}`);

const users = await soql(
  "SELECT Id, Name, Profile.Name, UserRole.Name, LastLoginDate, CreatedDate FROM User WHERE IsActive = true AND UserType = 'Standard' ORDER BY Name",
);
const logins = {};
try {
  const r = await soql('SELECT UserId, COUNT(Id) n FROM LoginHistory WHERE LoginTime = LAST_N_DAYS:30 GROUP BY UserId');
  for (const x of r.records) logins[x.UserId] = x.n;
} catch (e) {
  console.warn(`LoginHistory: ${e.message}`);
}
// Filhos criados em massa por automacao contam para quem disparou; so o mestre entra na conta
const FORA = new Set(cfg.uso?.foraDaContaDeUsuario ?? []);
const criados = {}; // userId -> {total, porObjeto}
for (const [o, lista] of Object.entries(criadoresPorObjeto)) {
  if (FORA.has(o)) continue;
  for (const { id, n } of lista) {
    const c = (criados[id] ??= { total: 0, porObjeto: {} });
    c.total += n;
    c.porObjeto[o] = n;
  }
}
const agora = Date.now();
const usoUsuarios = users.records.map((r) => {
  const c = criados[r.Id] ?? { total: 0, porObjeto: {} };
  const u = {
    nome: r.Name,
    perfil: r.Profile?.Name ?? '',
    papel: r.UserRole?.Name ?? '',
    ultimoLogin: r.LastLoginDate?.slice(0, 10) ?? null,
    logins30: logins[r.Id] ?? 0,
    criados30: c.total,
    objetos: Object.entries(c.porObjeto)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([o]) => o),
  };
  u.integracao = ehIntegracao(u.perfil, u.nome);
  u.nivel = nivelUsuario({ ...u, ultimoLogin: r.LastLoginDate }, agora);
  return u;
});

fs.mkdirSync(STATE, { recursive: true });
fs.writeFileSync(
  path.join(STATE, 'uso.json'),
  JSON.stringify({ org: ORG, geradoEm: new Date().toISOString().slice(0, 10), objetos: usoObjetos, usuarios: usoUsuarios, foraDaContaDeUsuario: [...FORA] }, null, 1),
);
const n = (f) => Object.values(usoObjetos).filter(f).length;
console.log(
  `Uso (${ORG}): ${objetos.length} objetos (${n((u) => u.nivel === 'Muito usado')} muito usados, ${n((u) => u.existe === false)} so na ${cfg.org}, ${n((u) => u.erro)} com erro), ` +
    `${usoUsuarios.length} usuarios (${usoUsuarios.filter((u) => u.nivel === 'Inativo' || u.nivel === 'Nunca entrou').length} inativos)`,
);
