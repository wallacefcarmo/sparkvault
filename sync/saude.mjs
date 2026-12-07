// Saude da org: preenchimento dos campos customizados, campos por objeto e limites da org, em PRODUCAO.
// Somente leitura: describe, SOQL de contagem (COUNT), Tooling (CustomField, EntityLimit) e GET /limits.
// Nada de DML. Nenhum valor de registro e lido: so contagens.
// Saida: sync/.state/saude.json (lido pelo generate.mjs) e sync/.state/saude-historico.json (limites semana a semana).
// Uso: node saude.mjs [--objetos=Account,Invoice__c]
import fs from 'node:fs';
import path from 'node:path';

import { cfg, STATE, SF_PROJECT } from './config.mjs';
import { sfJson } from './exec.mjs';
const ORG = cfg.saude?.org ?? cfg.uso?.org ?? cfg.org;
const SRC = path.join(SF_PROJECT, 'force-app', 'main', 'default', 'objects');
const API = 'v62.0';

// ---------- lock proprio: evita duas medicoes de saude em paralelo ----------
fs.mkdirSync(STATE, { recursive: true });
const LOCK = path.join(STATE, 'saude.lock');
const LOCK_TTL = 2 * 3600e3;
const pidVivo = (pid) => {
  if (!pid || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
};
const meuLock = `pid ${process.pid} desde ${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}`;
const adquirirLock = () => {
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    try {
      fs.writeFileSync(LOCK, meuLock, { flag: 'wx' });
      return true;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let idade = 0;
      let dono = '';
      try {
        idade = Date.now() - fs.statSync(LOCK).mtimeMs;
        dono = fs.readFileSync(LOCK, 'utf8').trim();
      } catch (se) {
        if (se.code === 'ENOENT') continue;
        throw se;
      }
      const pid = Number(dono.match(/^pid (\d+)\b/)?.[1] ?? 0);
      if (pidVivo(pid) || (idade < LOCK_TTL && !pid)) {
        console.log(`Saude: medicao ja em andamento (${dono || 'sem info'}). Ignorando.`);
        return false;
      }
      fs.rmSync(LOCK, { force: true });
    }
  }
  console.log('Saude: medicao ja em andamento (corrida no lock). Ignorando.');
  return false;
};
if (!adquirirLock()) process.exit(0);
const liberarLock = () => {
  try {
    if (fs.existsSync(LOCK) && fs.readFileSync(LOCK, 'utf8') === meuLock) fs.rmSync(LOCK, { force: true });
  } catch {}
};
const gravarAtomico = (dest, dados) => {
  const tmp = `${dest}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, dados);
  fs.renameSync(tmp, dest);
};

try {

// ---------- conexao (sf CLI renova a sessao; nenhum token passa por aqui) ----------
// Cada consulta abre um `sf`: e lento (centenas de contagens), por isso o sync roda este script em segundo plano, 1x por semana.
const get = (rel) => sfJson(['api', 'request', 'rest', `/services/data/${API}${rel}`, '-o', ORG]);
const soql = async (q, tooling = false) =>
  (await sfJson(['data', 'query', '-o', ORG, '--json', ...(tooling ? ['--use-tooling-api'] : []), '-q', q])).result;
const emLotes = async (itens, n, fn) => {
  const out = [];
  for (let i = 0; i < itens.length; i += n) out.push(...(await Promise.all(itens.slice(i, i + n).map(fn))));
  return out;
};

// ---------- objetos: a mesma lista das notas (metadados baixados da org do config) ----------
const gerenciado = (n) => /^[A-Za-z0-9]+__[A-Za-z0-9_]+__[a-z]+$/.test(n);
const filtro = process.argv.find((a) => a.startsWith('--objetos='))?.split('=')[1]?.split(',');
const objetos = (fs.existsSync(SRC) ? fs.readdirSync(SRC) : []).filter(
  (o) => /^\w+$/.test(o) &&!/__(mdt|e)$/.test(o) && !(cfg.ignorarGerenciados && gerenciado(o)) && (!filtro || filtro.includes(o)),
);
if (!objetos.length) throw new Error(`Nenhum objeto em ${SRC}: rode o retrieve antes. saude.json mantido.`);

// ---------- data de criacao dos campos (Tooling) ----------
const criado = {}; // "Objeto.Campo__c" -> AAAA-MM-DD
try {
  const objs = await soql('SELECT Id, DeveloperName, NamespacePrefix FROM CustomObject', true);
  const porId = new Map(objs.records.map((r) => [r.Id.slice(0, 15), `${r.NamespacePrefix ? r.NamespacePrefix + '__' : ''}${r.DeveloperName}__c`]));
  const campos = await soql('SELECT DeveloperName, NamespacePrefix, TableEnumOrId, CreatedDate FROM CustomField', true);
  for (const c of campos.records) {
    const obj = porId.get(String(c.TableEnumOrId).slice(0, 15)) ?? c.TableEnumOrId;
    criado[`${obj}.${c.NamespacePrefix ? c.NamespacePrefix + '__' : ''}${c.DeveloperName}__c`] = String(c.CreatedDate).slice(0, 10);
  }
} catch (e) {
  console.warn(`CustomField: ${e.message}`);
}

// ---------- limites por objeto (campos, relacionamentos, roll-ups) ----------
const limitesObjeto = {};
for (let i = 0; i < objetos.length; i += 40) {
  const lista = objetos.slice(i, i + 40).map((o) => `'${o}'`).join(',');
  try {
    const r = await soql(
      `SELECT EntityDefinition.QualifiedApiName, Type, Max, Remaining FROM EntityLimit WHERE Type IN ('CustomFields','CustomRelationship','RollupSummary') AND EntityDefinition.QualifiedApiName IN (${lista})`,
      true,
    );
    for (const x of r.records) {
      const o = x.EntityDefinition?.QualifiedApiName;
      if (o) (limitesObjeto[o] ??= {})[x.Type] = { max: x.Max, usado: x.Max - x.Remaining };
    }
  } catch (e) {
    console.warn(`EntityLimit: ${e.message}`);
  }
}

// ---------- preenchimento dos campos ----------
// COUNT(campo) conta so os nao nulos; varios campos numa consulta. Se a consulta falhar (objeto grande, campo
// que nao aceita COUNT), divide o lote ate chegar a um campo so.
const contar = async (obj, campos) => {
  try {
    const sel = ['COUNT(Id) total', ...campos.map((c, i) => `COUNT(${c}) c${i}`)].join(', ');
    const r = (await soql(`SELECT ${sel} FROM ${obj}`)).records[0] ?? {};
    return { total: r.total ?? 0, cont: Object.fromEntries(campos.map((c, i) => [c, r[`c${i}`] ?? 0])) };
  } catch (e) {
    if (campos.length === 1) return { total: null, cont: {}, erro: { [campos[0]]: e.message } };
    const meio = Math.ceil(campos.length / 2);
    const [a, b] = [await contar(obj, campos.slice(0, meio)), await contar(obj, campos.slice(meio))];
    return { total: a.total ?? b.total, cont: { ...a.cont, ...b.cont }, erro: { ...a.erro, ...b.erro } };
  }
};

const medir = async (obj) => {
  let d;
  try {
    d = await get(`/sobjects/${obj}/describe`);
  } catch (e) {
    return [obj, { existe: !/NOT_FOUND|requested resource does not exist/i.test(e.message) ? undefined : false, erro: e.message }];
  }
  const custom = d.fields.filter((f) => /^\w+$/.test(f.name) &&f.custom && !(cfg.ignorarGerenciados && gerenciado(f.name)));
  const mediveis = custom.filter((f) => !f.calculated && !f.autoNumber && f.type !== 'boolean' && f.filterable);
  const caixas = custom.filter((f) => f.type === 'boolean' && !f.calculated);
  const naoMedidos = custom.filter((f) => !mediveis.includes(f) && !caixas.includes(f)).map((f) => ({ campo: f.name, motivo: f.calculated ? 'fórmula' : f.autoNumber ? 'numeração automática' : 'texto longo' }));

  const contagens = { total: null, cont: {}, erro: {} };
  for (let i = 0; i < mediveis.length; i += 40) {
    const r = await contar(obj, mediveis.slice(i, i + 40).map((f) => f.name));
    contagens.total ??= r.total;
    Object.assign(contagens.cont, r.cont);
    Object.assign(contagens.erro, r.erro);
  }
  if (contagens.total == null) {
    try {
      contagens.total = (await soql(`SELECT COUNT() FROM ${obj}`)).totalSize;
    } catch (e) {
      return [obj, { existe: true, erro: e.message }];
    }
  }
  // caixa de selecao nunca e nula: o que importa e quantos estao marcados (so se o objeto tiver registros)
  const marcados = {};
  if (contagens.total) {
    await emLotes(caixas, 8, async (f) => {
      try {
        marcados[f.name] = (await soql(`SELECT COUNT() FROM ${obj} WHERE ${f.name} = true`)).totalSize;
      } catch (e) {
        contagens.erro[f.name] = e.message;
      }
    });
  }
  const campos = {};
  for (const f of [...mediveis, ...caixas]) {
    const n = f.type === 'boolean' ? marcados[f.name] : contagens.cont[f.name];
    if (n == null) continue;
    campos[f.name] = { tipo: f.type, preenchidos: n, criado: criado[`${obj}.${f.name}`] ?? null, ...(f.type === 'boolean' ? { caixa: true } : {}) };
  }
  return [obj, { existe: true, total: contagens.total, campos, naoMedidos, erros: contagens.erro, limites: limitesObjeto[obj] ?? null }];
};

const inicio = Date.now();
// --sem-campos: so limites, automacao, codigo, erros e acesso (rapido); mantem a medicao de campos anterior
const semCampos = process.argv.includes('--sem-campos');
const resultado = semCampos ? {} : Object.fromEntries(await emLotes(objetos, 4, medir));

// ---------- limites da org ----------
const CHAVES = {
  DataStorageMB: 'Armazenamento de dados (MB)',
  FileStorageMB: 'Armazenamento de arquivos (MB)',
  DailyApiRequests: 'Chamadas de API por dia',
  DailyAsyncApexExecutions: 'Execuções de Apex assíncrono por dia',
  DailyBulkV2QueryJobs: 'Jobs de consulta Bulk por dia',
  SingleEmail: 'E-mails individuais por dia',
  MassEmail: 'E-mails em massa por dia',
  DailyWorkflowEmails: 'E-mails de workflow por dia',
  HourlyPublishedPlatformEvents: 'Platform Events publicados por hora',
  DailyScratchOrgs: 'Scratch orgs por dia',
};
let limites = {};
try {
  const l = await get('/limits');
  limites = Object.fromEntries(Object.keys(CHAVES).filter((k) => l[k]).map((k) => [k, { rotulo: CHAVES[k], max: l[k].Max, usado: l[k].Max - l[k].Remaining }]));
} catch (e) {
  console.warn(`limits: ${e.message}`);
}

// ---------- automacao: flows, Process Builder, Workflow Rules, triggers ----------
// So metadados de execucao (tipo, ativo, objeto, versoes). Nenhum dado de registro.
const automacao = { flows: [], workflowRules: {}, triggers: [], rotulos: {} };
// Flow informa o objeto pelo rotulo ("Conta", "Casos"): mapa rotulo -> nome de API, numa chamada so
try {
  for (const s of (await get('/sobjects')).sobjects ?? []) automacao.rotulos[String(s.label).toLowerCase()] = s.name;
} catch (e) {
  console.warn(`sobjects: ${e.message}`);
}
try {
  const versoes = Object.fromEntries((await soql('SELECT DefinitionId, COUNT(Id) n FROM Flow GROUP BY DefinitionId', true)).records.map((r) => [String(r.DefinitionId).slice(0, 15), r.n]));
  const fl = await soql('SELECT DurableId, ApiName, Label, ProcessType, IsActive, TriggerType, TriggerObjectOrEventLabel, LastModifiedDate FROM FlowDefinitionView WHERE NamespacePrefix = null');
  automacao.flows = fl.records.map((r) => ({
    nome: r.ApiName,
    tipo: r.ProcessType,
    ativo: r.IsActive,
    gatilho: r.TriggerType ?? '',
    objeto: r.TriggerObjectOrEventLabel ?? '',
    alterado: String(r.LastModifiedDate ?? '').slice(0, 10),
    versoes: versoes[String(r.DurableId).slice(0, 15)] ?? null,
  }));
} catch (e) {
  console.warn(`flows: ${e.message}`);
}
try {
  for (const r of (await soql('SELECT TableEnumOrId FROM WorkflowRule', true)).records) {
    if (cfg.ignorarGerenciados && gerenciado(r.TableEnumOrId)) continue;
    automacao.workflowRules[r.TableEnumOrId] = (automacao.workflowRules[r.TableEnumOrId] ?? 0) + 1;
  }
} catch (e) {
  console.warn(`WorkflowRule: ${e.message}`);
}
try {
  automacao.triggers = (await soql('SELECT Name, TableEnumOrId, Status, ApiVersion FROM ApexTrigger WHERE NamespacePrefix = null', true)).records.map((r) => ({
    nome: r.Name,
    objeto: r.TableEnumOrId,
    ativo: r.Status === 'Active',
    api: r.ApiVersion,
  }));
} catch (e) {
  console.warn(`ApexTrigger: ${e.message}`);
}

// ---------- codigo: versao de API, tamanho, cobertura ----------
const codigo = { coberturaOrg: null, classes: [] };
try {
  codigo.coberturaOrg = (await soql('SELECT PercentCovered FROM ApexOrgWideCoverage', true)).records[0]?.PercentCovered ?? null;
  const m = (await soql('SELECT MAX(SystemModstamp) ultima, COUNT(Id) n FROM ApexCodeCoverageAggregate', true)).records[0] ?? {};
  codigo.coberturaAtualizada = String(m.ultima ?? '').slice(0, 10);
  codigo.coberturaRegistros = m.n ?? 0;
} catch (e) {
  console.warn(`ApexOrgWideCoverage: ${e.message}`);
}
try {
  const cob = {};
  for (const r of (await soql('SELECT ApexClassOrTrigger.Name, NumLinesCovered, NumLinesUncovered FROM ApexCodeCoverageAggregate', true)).records) {
    const n = r.ApexClassOrTrigger?.Name;
    if (n) cob[n] = { cobertas: r.NumLinesCovered ?? 0, descobertas: r.NumLinesUncovered ?? 0 };
  }
  codigo.classes = (await soql('SELECT Name, ApiVersion, Status, LengthWithoutComments FROM ApexClass WHERE NamespacePrefix = null', true)).records.map((r) => ({
    nome: r.Name,
    api: r.ApiVersion,
    ativa: r.Status === 'Active',
    tamanho: r.LengthWithoutComments,
    ...(cob[r.Name] ?? {}),
  }));
  for (const t of automacao.triggers) Object.assign(t, cob[t.nome] ?? {});
} catch (e) {
  console.warn(`ApexClass: ${e.message}`);
}

// ---------- erros e rotinas: jobs assincronos com falha (7 dias) e jobs agendados ----------
// So contagens por classe; a mensagem de erro nao e lida (pode trazer dado de registro).
const erros = { jobs: [], agendados: [] };
try {
  erros.jobs = (
    await soql(
      "SELECT ApexClass.Name, JobType, Status, COUNT(Id) n, SUM(NumberOfErrors) erros FROM AsyncApexJob WHERE CreatedDate = LAST_N_DAYS:7 AND JobType != 'BatchApexWorker' AND (Status = 'Failed' OR NumberOfErrors > 0) GROUP BY ApexClass.Name, JobType, Status",
    )
  ).records.map((r) => ({ classe: r.Name ?? '-', tipo: r.JobType, status: r.Status, jobs: r.n, erros: r.erros ?? 0 }));
} catch (e) {
  console.warn(`AsyncApexJob: ${e.message}`);
}
try {
  erros.agendados = (await soql("SELECT CronJobDetail.Name, CronJobDetail.JobType, State, NextFireTime, PreviousFireTime FROM CronTrigger WHERE State != 'DELETED'")).records.map((r) => ({
    nome: r.CronJobDetail?.Name ?? '-',
    tipo: r.CronJobDetail?.JobType ?? '',
    estado: r.State,
    proxima: String(r.NextFireTime ?? '').slice(0, 16).replace('T', ' '),
    anterior: String(r.PreviousFireTime ?? '').slice(0, 16).replace('T', ' '),
  }));
} catch (e) {
  console.warn(`CronTrigger: ${e.message}`);
}

// ---------- acesso: licencas, perfis, permission sets e permissoes fortes ----------
// So contagens e nomes de perfil e permission set (metadado). Nenhum nome, e-mail ou Id de usuario e lido.
const acesso = { ativos: null, semPerfil: 0, licencas: [], licencasPs: [], porLicenca: {}, perfis: [], permsets: [], poderes: {}, modificarTudo: [] };
const tenta = async (nome, fn) => {
  try {
    await fn();
  } catch (e) {
    console.warn(`${nome}: ${e.message}`);
  }
};
const recs = async (q) => (await soql(q)).records;
// Lista nao exaustiva: as permissoes de sistema que mais pesam em seguranca
const PODERES = [
  'ModifyAllData',
  'ViewAllData',
  'ManageUsers',
  'AssignPermissionSets',
  'ManageProfilesPermissionsets',
  'ViewAllUsers',
  'ModifyMetadata',
  'AuthorApex',
  'CustomizeApplication',
  'BulkApiHardDelete',
];
const ativosPorPerfil = {};
const ativosPorPermset = {}; // Id -> atribuicao direta
const viaGrupo = {}; // Id -> usuarios ativos pelo grupo de permission set
const infoPs = {}; // Id -> { origem, perfil, pacote, grupo }
const poderesPorPs = {}; // poder -> [{ id, n }]
await Promise.all([
  tenta('UserLicense', async () => {
    acesso.licencas = (await recs('SELECT Name, Status, TotalLicenses, UsedLicenses FROM UserLicense'))
      .filter((r) => r.Status === 'Active' && r.TotalLicenses > 0)
      .map((r) => ({ nome: r.Name, total: r.TotalLicenses, usadas: r.UsedLicenses }));
  }),
  tenta('PermissionSetLicense', async () => {
    acesso.licencasPs = (await recs('SELECT MasterLabel, Status, TotalLicenses, UsedLicenses FROM PermissionSetLicense'))
      .filter((r) => r.Status === 'Active' && r.TotalLicenses > 0 && r.UsedLicenses > 0)
      .map((r) => ({ nome: r.MasterLabel, total: r.TotalLicenses, usadas: r.UsedLicenses }));
  }),
  tenta('User por licenca', async () => {
    for (const r of await recs('SELECT Profile.UserLicense.Name lic, COUNT(Id) n FROM User WHERE IsActive = true GROUP BY Profile.UserLicense.Name'))
      (acesso.porLicenca[r.lic ?? '-'] ??= { ativos: 0, semLogin: 0 }).ativos = r.n;
    for (const r of await recs(
      'SELECT Profile.UserLicense.Name lic, COUNT(Id) n FROM User WHERE IsActive = true AND (LastLoginDate < LAST_N_DAYS:90 OR LastLoginDate = null) GROUP BY Profile.UserLicense.Name',
    ))
      (acesso.porLicenca[r.lic ?? '-'] ??= { ativos: 0, semLogin: 0 }).semLogin = r.n;
  }),
  tenta('User por perfil', async () => {
    for (const r of await recs('SELECT Profile.Name p, COUNT(Id) n FROM User WHERE IsActive = true GROUP BY Profile.Name')) ativosPorPerfil[r.p ?? '-'] = r.n;
  }),
  tenta('Perfis', async () => {
    acesso.perfis = (await recs('SELECT Profile.Name, Profile.UserLicense.Name, IsCustom FROM PermissionSet WHERE IsOwnedByProfile = true')).map((r) => ({
      nome: r.Profile?.Name ?? '-',
      licenca: r.Profile?.UserLicense?.Name ?? '-',
      customizado: r.IsCustom,
    }));
  }),
  tenta('PermissionSet', async () => {
    // atribuicao direta ou por grupo (o grupo conta para cada permission set dele)
    for (const r of await recs(
      'SELECT PermissionSetId, COUNT(Id) n FROM PermissionSetAssignment WHERE Assignee.IsActive = true AND PermissionSet.IsOwnedByProfile = false AND PermissionSetGroupId = null GROUP BY PermissionSetId',
    ))
      ativosPorPermset[r.PermissionSetId] = r.n;
    const porGrupo = {};
    for (const r of await recs('SELECT PermissionSetGroupId, COUNT(Id) n FROM PermissionSetAssignment WHERE Assignee.IsActive = true AND PermissionSetGroupId != null GROUP BY PermissionSetGroupId'))
      porGrupo[r.PermissionSetGroupId] = r.n;
    if (Object.keys(porGrupo).length)
      for (const r of await recs('SELECT PermissionSetId, PermissionSetGroupId FROM PermissionSetGroupComponent'))
        viaGrupo[r.PermissionSetId] = (viaGrupo[r.PermissionSetId] ?? 0) + (porGrupo[r.PermissionSetGroupId] ?? 0);
    acesso.permsets = (await recs("SELECT Id, Name, Label, Type FROM PermissionSet WHERE IsOwnedByProfile = false AND NamespacePrefix = null AND Type IN ('Regular', 'Session')")).map((r) => ({
      api: r.Name,
      rotulo: r.Label,
      sessao: r.Type === 'Session',
      ativos: ativosPorPermset[r.Id] ?? 0,
      viaGrupo: viaGrupo[r.Id] ?? 0,
    }));
  }),
  // por Id do permission set (inclui perfil, pacote e grupo); a origem e resolvida depois numa consulta so
  ...PODERES.map((p) =>
    tenta(`Permissao ${p}`, async () => {
      const total = (await recs(`SELECT COUNT_DISTINCT(AssigneeId) n FROM PermissionSetAssignment WHERE Assignee.IsActive = true AND PermissionSet.Permissions${p} = true`))[0]?.n ?? 0;
      poderesPorPs[p] = (
        await recs(`SELECT PermissionSetId, COUNT(Id) n FROM PermissionSetAssignment WHERE Assignee.IsActive = true AND PermissionSet.Permissions${p} = true GROUP BY PermissionSetId`)
      ).map((r) => ({ id: r.PermissionSetId, n: r.n }));
      acesso.poderes[p] = { ativos: total, origens: [] };
    }),
  ),
  tenta('ObjectPermissions', async () => {
    acesso.modificarTudo = (
      await recs('SELECT ParentId, COUNT(Id) n FROM ObjectPermissions WHERE PermissionsModifyAllRecords = true GROUP BY ParentId')
    ).map((r) => ({ _id: r.ParentId, objetos: r.n }));
  }),
]);

// origem (perfil, permission set, pacote ou grupo) de cada Id citado acima
const idsPs = [...new Set([...Object.values(poderesPorPs).flat().map((x) => x.id), ...acesso.modificarTudo.map((m) => m._id)])];
await tenta('Origens', async () => {
  const grupos = {};
  for (const g of await recs('SELECT Id, MasterLabel FROM PermissionSetGroup')) grupos[g.Id] = g.MasterLabel;
  for (let i = 0; i < idsPs.length; i += 200) {
    const lista = idsPs
      .slice(i, i + 200)
      .filter((id) => /^\w{15,18}$/.test(id))
      .map((id) => `'${id}'`)
      .join(',');
    if (!lista) continue;
    for (const r of await recs(`SELECT Id, Name, Label, Type, NamespacePrefix, IsOwnedByProfile, Profile.Name, PermissionSetGroupId FROM PermissionSet WHERE Id IN (${lista})`)) {
      const grupo = r.Type === 'Group' ? grupos[r.PermissionSetGroupId] ?? r.Label : null;
      infoPs[r.Id] = {
        origem: r.IsOwnedByProfile ? r.Profile?.Name ?? r.Label : grupo ?? r.Name,
        tipo: r.IsOwnedByProfile ? 'perfil' : grupo ? 'grupo' : 'permission set',
        pacote: r.NamespacePrefix ?? null,
      };
    }
  }
});
const ativosDe = (id, info) => (info?.tipo === 'perfil' ? ativosPorPerfil[info.origem] ?? 0 : (ativosPorPermset[id] ?? 0) + (viaGrupo[id] ?? 0));
for (const [p, lista] of Object.entries(poderesPorPs)) {
  acesso.poderes[p].origens = lista.map(({ id, n }) => (infoPs[id] ? { ...infoPs[id], ativos: n } : { origem: null, tipo: null, pacote: null, ativos: n }));
}
acesso.modificarTudo = acesso.modificarTudo.map(({ _id, objetos }) => {
  const info = infoPs[_id] ?? { origem: null, tipo: null, pacote: null };
  return { ...info, objetos, ativos: ativosDe(_id, info) };
});
acesso.perfis = acesso.perfis.map((p) => ({ ...p, ativos: ativosPorPerfil[p.nome] ?? 0 }));
acesso.semPerfil = ativosPorPerfil['-'] ?? 0;
acesso.ativos = Object.values(ativosPorPerfil).reduce((s, n) => s + n, 0) || null;

// ---------- grava ----------
const hoje = new Date().toISOString().slice(0, 10);
fs.mkdirSync(STATE, { recursive: true });
// medicao parcial (--objetos ou --sem-campos) completa a anterior em vez de apagar o resto
const arq = path.join(STATE, 'saude.json');
const anterior = (filtro || semCampos) && fs.existsSync(arq) ? JSON.parse(fs.readFileSync(arq, 'utf8')) : null;
const objetosFinal = { ...(anterior?.objetos ?? {}), ...resultado };
// Nada medido (sessao caiu, org fora do ar): mantem a ultima medicao boa
if (!Object.values(objetosFinal).some((v) => v.existe)) throw new Error('Nenhum objeto medido: saude.json mantido.');
gravarAtomico(
  arq,
  JSON.stringify(
    {
      org: ORG,
      geradoEm: semCampos ? anterior?.geradoEm ?? hoje : hoje,
      geradoEmAutomacao: hoje,
      objetos: objetosFinal,
      limites: Object.keys(limites).length ? limites : anterior?.limites ?? {},
      automacao,
      codigo,
      erros,
      acesso,
    },
    null,
    1,
  ),
);
const histArq = path.join(STATE, 'saude-historico.json');
const hist = fs.existsSync(histArq) ? JSON.parse(fs.readFileSync(histArq, 'utf8')) : [];
if (Object.keys(limites).length) {
  const semHoje = hist.filter((h) => h.data !== hoje);
  semHoje.push({ data: hoje, limites: Object.fromEntries(Object.entries(limites).map(([k, v]) => [k, v.usado])) });
  gravarAtomico(histArq, JSON.stringify(semHoje.slice(-26), null, 1));
}

const vals = Object.values(resultado);
const nCampos = vals.reduce((s, v) => s + Object.keys(v.campos ?? {}).length, 0);
console.log(
  `Saude (${ORG}): ${vals.filter((v) => v.existe).length} objetos, ${nCampos} campos medidos, ` +
    `${vals.filter((v) => v.erro).length} objetos com erro, ${Object.keys(limites).length} limites, ${automacao.flows.length} flows, ` +
    `${automacao.triggers.length} triggers, ${codigo.classes.length} classes, ${erros.jobs.length} jobs com falha, ${acesso.permsets.length} permission sets ·${Math.round((Date.now() - inicio) / 1000)}s`,
);
} finally {
  liberarLock();
}
