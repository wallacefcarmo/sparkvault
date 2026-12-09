// Servidor MCP somente-leitura do WallStorm Vault (JSON-RPC 2.0 sobre stdio).
// Expoe duas ferramentas seguras e somente leitura na org Salesforce:
// - healthcheck: Salesforce Security Health Check (Tooling API) + resumo de saude do WallStorm Vault
// - inactive_users: consulta SOQL parametrizada de usuarios ativos sem login ha mais de X dias
//
// Nenhum token e armazenado aqui: toda consulta usa o `sf` CLI autenticado no ambiente.
// Para testes/preview offline, defina WALLSTORM_API_DEMO=1.
import { execFile } from 'node:child_process';
import readline from 'node:readline';

const PROTOCOL_VERSION = '2024-11-05';
const SERVER_INFO = { name: 'wallstorm-mcp', version: '0.1.0' };
const API = 'v62.0';
const ORG_RE = /^[A-Za-z0-9][A-Za-z0-9._@+-]{0,127}$/;
const IS_WIN = process.platform === 'win32';
const DEMO = process.env.WALLSTORM_API_DEMO === '1';

const validarOrg = (org) => {
  const valor = String(org ?? process.env.SF_ORG ?? '').trim();
  if (!valor) throw new Error('Org Salesforce nao informada (defina SF_ORG no ambiente).');
  if (!ORG_RE.test(valor)) throw new Error(`Alias de org invalido: "${valor}".`);
  return valor;
};

const quoteWinCmd = (a) => {
  const s = String(a);
  if (/[\r\n\0"]/.test(s)) throw new Error('Argumento invalido para sf CLI.');
  if (!s.length) return '""';
  return `"${s.replace(/(\\+)$/, '$1$1')}"`;
};

const sfJson = (args) =>
  new Promise((resolve, reject) => {
    const opts = { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true };
    const done = (err, stdout, stderr) => {
      if (err) {
        let msg = stderr || err.message;
        try {
          const j = JSON.parse(stdout || '{}');
          msg = j.message ?? j[0]?.message ?? msg;
        } catch {}
        reject(new Error(String(msg).split(/\r?\n/)[0]));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch {
        reject(new Error('Resposta inesperada do sf CLI (JSON invalido).'));
      }
    };
    if (IS_WIN) {
      const line = ['sf', ...args].map(quoteWinCmd).join(' ');
      execFile(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${line}"`], { ...opts, windowsVerbatimArguments: true }, done);
    } else {
      execFile('sf', args, opts, done);
    }
  });

const soql = async (org, query, tooling = false) => {
  const args = ['data', 'query', '-o', org, '--json'];
  if (tooling) args.push('--use-tooling-api');
  args.push('-q', query);
  return (await sfJson(args)).result;
};

const restGet = (org, rel) => sfJson(['api', 'request', 'rest', `/services/data/${API}${rel}`, '-o', org]);

const classificarScore = (score) => {
  if (score == null) return { texto: 'Indisponível', tom: 'fechado' };
  if (score >= 90) return { texto: 'Excelente', tom: 'resolvido' };
  if (score >= 75) return { texto: 'Bom', tom: 'andamento' };
  if (score >= 55) return { texto: 'Atenção', tom: 'espera' };
  return { texto: 'Crítico', tom: 'erro' };
};

const mapearRisco = (riskType) => {
  const k = String(riskType ?? '').toUpperCase();
  if (k === 'HIGH_RISK') return { chave: 'alto', rotulo: 'Alto risco', tom: 'erro', ordem: 0 };
  if (k === 'MEDIUM_RISK') return { chave: 'medio', rotulo: 'Médio risco', tom: 'espera', ordem: 1 };
  if (k === 'LOW_RISK') return { chave: 'baixo', rotulo: 'Baixo risco', tom: 'andamento', ordem: 2 };
  if (k === 'MEETS_STANDARD') return { chave: 'conforme', rotulo: 'Conforme', tom: 'resolvido', ordem: 4 };
  return { chave: 'informativo', rotulo: 'Informativo', tom: 'fechado', ordem: 3 };
};

const CHAVES_LIMITES = {
  DataStorageMB: 'Armazenamento de dados (MB)',
  FileStorageMB: 'Armazenamento de arquivos (MB)',
  DailyApiRequests: 'Chamadas de API por dia',
  DailyAsyncApexExecutions: 'Execuções de Apex assíncrono/dia',
  DailyBulkV2QueryJobs: 'Jobs de consulta Bulk/dia',
  SingleEmail: 'E-mails individuais/dia',
};

// ---------- modo demo (testes e preview offline) ----------
const demoHealthcheck = (org) => {
  const score = 82;
  return {
    org,
    geradoEm: new Date().toISOString().slice(0, 16).replace('T', ' '),
    modo: 'demo',
    securityHealthCheck: {
      score,
      classificacao: classificarScore(score),
      totais: { alto: 1, medio: 2, baixo: 1, informativo: 1 },
      riscos: [
        {
          severidade: 'Alto risco',
          tom: 'erro',
          grupo: 'Sessão',
          configuracao: 'Exigir HTTPS (HTTP Strict Transport Security)',
          valorOrg: 'Desativado',
          valorPadrao: 'Ativado',
        },
        {
          severidade: 'Médio risco',
          tom: 'espera',
          grupo: 'Senhas',
          configuracao: 'Comprimento mínimo da senha',
          valorOrg: '8 caracteres',
          valorPadrao: '12 caracteres',
        },
        {
          severidade: 'Médio risco',
          tom: 'espera',
          grupo: 'Sessão',
          configuracao: 'Tempo limite de inatividade da sessão',
          valorOrg: '4 horas',
          valorPadrao: '2 horas',
        },
        {
          severidade: 'Baixo risco',
          tom: 'andamento',
          grupo: 'Certificados',
          configuracao: 'Certificado autoassinado próximo do vencimento',
          valorOrg: 'Expira em 25 dias',
          valorPadrao: 'Válido por > 60 dias',
        },
      ],
    },
    wallstorm: {
      limites: [
        { chave: 'DataStorageMB', rotulo: CHAVES_LIMITES.DataStorageMB, usado: 620, max: 1000, pct: 62 },
        { chave: 'FileStorageMB', rotulo: CHAVES_LIMITES.FileStorageMB, usado: 1450, max: 2000, pct: 72.5 },
        { chave: 'DailyApiRequests', rotulo: CHAVES_LIMITES.DailyApiRequests, usado: 18400, max: 100000, pct: 18.4 },
      ],
      automacao: { flowsAtivos: 28, flowsInativos: 6, processBuildersAtivos: 1 },
      codigo: { coberturaOrg: 84 },
      erros: {
        jobsFalhos7d: 2,
        totalErros7d: 3,
        itens: [{ classe: 'InvoiceSyncBatch', tipo: 'BatchApex', status: 'Failed', jobs: 2, erros: 3 }],
      },
      licencas: [
        { nome: 'Salesforce', usadas: 46, total: 50, pct: 92 },
        { nome: 'Salesforce Platform', usadas: 14, total: 20, pct: 70 },
      ],
      usuariosSemLogin90d: 4,
    },
    avisos: [],
  };
};

const demoInactiveUsers = (org, dias, incluirNuncaLogaram) => {
  const base = [
    { nome: 'Ana Souza (demo)', perfil: 'Vendas', licenca: 'Salesforce', papel: 'Executivo de Contas', ultimoLogin: null, diasSemLogin: null, nuncaEntrou: true },
    { nome: 'Bruno Lima (demo)', perfil: 'Vendas', licenca: 'Salesforce', papel: 'Pré-vendas', ultimoLogin: '2026-08-12', diasSemLogin: 117, nuncaEntrou: false },
    { nome: 'Carla Mendes (demo)', perfil: 'Financeiro', licenca: 'Salesforce Platform', papel: 'Analista', ultimoLogin: '2026-09-25', diasSemLogin: 73, nuncaEntrou: false },
    { nome: 'Diego Rocha (demo)', perfil: 'Operações', licenca: 'Salesforce', papel: 'Coordenador', ultimoLogin: '2026-10-28', diasSemLogin: 40, nuncaEntrou: false },
    { nome: 'Elisa Martins (demo)', perfil: 'Suporte', licenca: 'Salesforce Platform', papel: 'Atendimento', ultimoLogin: '2026-11-18', diasSemLogin: 19, nuncaEntrou: false },
  ];
  const usuarios = base.filter((u) => (u.nuncaEntrou ? incluirNuncaLogaram : u.diasSemLogin >= dias));
  return montarRespostaInativos(org, dias, incluirNuncaLogaram, usuarios, 'demo');
};

function montarRespostaInativos(org, dias, incluirNuncaLogaram, usuarios, modo) {
  const agrupar = (campo) => {
    const mapa = new Map();
    for (const u of usuarios) {
      const k = u[campo] || 'Sem definição';
      mapa.set(k, (mapa.get(k) ?? 0) + 1);
    }
    return [...mapa.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'))
      .map(([nome, quantidade]) => ({ nome, quantidade }));
  };
  return {
    org,
    geradoEm: new Date().toISOString().slice(0, 16).replace('T', ' '),
    modo,
    parametros: { dias, incluirNuncaLogaram },
    total: usuarios.length,
    nuncaEntraram: usuarios.filter((u) => u.nuncaEntrou).length,
    porPerfil: agrupar('perfil'),
    porLicenca: agrupar('licenca'),
    usuarios,
  };
}

// ---------- execucao real somente-leitura via sf CLI ----------
async function executarHealthcheck(orgArg) {
  const org = DEMO ? String(orgArg || process.env.SF_ORG || 'DemoOrg') : validarOrg(orgArg);
  if (DEMO) return demoHealthcheck(org);

  const avisos = [];
  const tenta = async (rotulo, fn, fallback) => {
    try {
      return await fn();
    } catch (e) {
      avisos.push(`${rotulo}: ${e.message}`);
      return fallback;
    }
  };

  const [shcScore, shcRisks, limitsRaw, flowsRaw, cobRaw, jobsRaw, licRaw, semLoginRaw] = await Promise.all([
    tenta('SecurityHealthCheck', () => soql(org, 'SELECT Score FROM SecurityHealthCheck', true), null),
    tenta(
      'SecurityHealthCheckRisks',
      () => soql(org, 'SELECT RiskType, Setting, SettingGroup, OrgValue, StandardValue FROM SecurityHealthCheckRisks', true),
      null,
    ),
    tenta('Limites da org', () => restGet(org, '/limits'), null),
    tenta('Flows', () => soql(org, 'SELECT ProcessType, IsActive, COUNT(Id) n FROM FlowDefinitionView WHERE NamespacePrefix = null GROUP BY ProcessType, IsActive'), null),
    tenta('Cobertura Apex', () => soql(org, 'SELECT PercentCovered FROM ApexOrgWideCoverage', true), null),
    tenta(
      'Jobs Apex (7 dias)',
      () =>
        soql(
          org,
          "SELECT ApexClass.Name, JobType, Status, COUNT(Id) n, SUM(NumberOfErrors) erros FROM AsyncApexJob WHERE CreatedDate = LAST_N_DAYS:7 AND JobType != 'BatchApexWorker' AND (Status = 'Failed' OR NumberOfErrors > 0) GROUP BY ApexClass.Name, JobType, Status",
        ),
      null,
    ),
    tenta('Licenças', () => soql(org, "SELECT Name, TotalLicenses, UsedLicenses FROM UserLicense WHERE Status = 'Active' AND TotalLicenses > 0 ORDER BY UsedLicenses DESC"), null),
    tenta(
      'Usuários sem login (90d)',
      () => soql(org, "SELECT COUNT(Id) n FROM User WHERE IsActive = true AND UserType = 'Standard' AND (LastLoginDate < LAST_N_DAYS:90 OR LastLoginDate = null)"),
      null,
    ),
  ]);

  const score = shcScore?.records?.[0]?.Score ?? null;
  const totais = { alto: 0, medio: 0, baixo: 0, informativo: 0 };
  const riscos = (shcRisks?.records ?? [])
    .map((r) => {
      const m = mapearRisco(r.RiskType);
      if (m.chave === 'conforme') return null;
      if (Object.hasOwn(totais, m.chave)) totais[m.chave]++;
      return {
        ordem: m.ordem,
        severidade: m.rotulo,
        tom: m.tom,
        grupo: r.SettingGroup ?? '-',
        configuracao: r.Setting ?? '-',
        valorOrg: r.OrgValue ?? '-',
        valorPadrao: r.StandardValue ?? '-',
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.ordem - b.ordem || a.grupo.localeCompare(b.grupo, 'pt-BR'))
    .slice(0, 60)
    .map(({ ordem: _o, ...resto }) => resto);

  const limites = limitsRaw
    ? Object.entries(CHAVES_LIMITES)
        .filter(([k]) => limitsRaw[k] && limitsRaw[k].Max > 0)
        .map(([chave, rotulo]) => {
          const max = limitsRaw[chave].Max;
          const usado = max - limitsRaw[chave].Remaining;
          return { chave, rotulo, usado, max, pct: Math.round((usado * 1000) / max) / 10 };
        })
        .sort((a, b) => b.pct - a.pct)
    : [];

  let flowsAtivos = 0;
  let flowsInativos = 0;
  let processBuildersAtivos = 0;
  for (const r of flowsRaw?.records ?? []) {
    const n = Number(r.n ?? 0);
    if (r.ProcessType === 'Workflow') {
      if (r.IsActive) processBuildersAtivos += n;
    } else if (r.IsActive) {
      flowsAtivos += n;
    } else {
      flowsInativos += n;
    }
  }

  const jobsItens = (jobsRaw?.records ?? []).map((r) => ({
    classe: r.Name ?? '-',
    tipo: r.JobType ?? '-',
    status: r.Status ?? '-',
    jobs: Number(r.n ?? 0),
    erros: Number(r.erros ?? 0),
  }));

  const licencas = (licRaw?.records ?? []).map((r) => ({
    nome: r.Name,
    usadas: Number(r.UsedLicenses ?? 0),
    total: Number(r.TotalLicenses ?? 0),
    pct: r.TotalLicenses ? Math.round((r.UsedLicenses * 1000) / r.TotalLicenses) / 10 : 0,
  }));

  return {
    org,
    geradoEm: new Date().toISOString().slice(0, 16).replace('T', ' '),
    modo: 'live',
    securityHealthCheck: {
      score,
      classificacao: classificarScore(score),
      totais,
      riscos,
    },
    wallstorm: {
      limites,
      automacao: { flowsAtivos, flowsInativos, processBuildersAtivos },
      codigo: { coberturaOrg: cobRaw?.records?.[0]?.PercentCovered ?? null },
      erros: {
        jobsFalhos7d: jobsItens.reduce((s, x) => s + x.jobs, 0),
        totalErros7d: jobsItens.reduce((s, x) => s + x.erros, 0),
        itens: jobsItens,
      },
      licencas,
      usuariosSemLogin90d: semLoginRaw?.records?.[0]?.n ?? null,
    },
    avisos,
  };
}

async function executarUsuariosInativos({ dias = 30, incluirNuncaLogaram = true, org: orgArg } = {}) {
  const nDias = Number(dias);
  if (!Number.isInteger(nDias) || nDias < 1 || nDias > 3650) {
    throw new Error('Parametro "dias" deve ser um numero inteiro entre 1 e 3650.');
  }
  const incluir = incluirNuncaLogaram !== false;
  const org = DEMO ? String(orgArg || process.env.SF_ORG || 'DemoOrg') : validarOrg(orgArg);
  if (DEMO) return demoInactiveUsers(org, nDias, incluir);

  const condLogin = incluir
    ? `(LastLoginDate < LAST_N_DAYS:${nDias} OR LastLoginDate = null)`
    : `LastLoginDate < LAST_N_DAYS:${nDias}`;
  const query =
    `SELECT Name, Profile.Name, Profile.UserLicense.Name, UserRole.Name, LastLoginDate, CreatedDate ` +
    `FROM User WHERE IsActive = true AND UserType = 'Standard' AND ${condLogin} ` +
    `ORDER BY LastLoginDate ASC NULLS FIRST LIMIT 2000`;

  const res = await soql(org, query);
  const agora = Date.now();
  const usuarios = (res.records ?? []).map((r) => {
    const ultimo = r.LastLoginDate ? String(r.LastLoginDate) : null;
    const diasSemLogin = ultimo ? Math.max(0, Math.floor((agora - Date.parse(ultimo)) / 864e5)) : null;
    return {
      nome: r.Name ?? '-',
      perfil: r.Profile?.Name ?? 'Sem perfil',
      licenca: r.Profile?.UserLicense?.Name ?? 'Sem licença',
      papel: r.UserRole?.Name ?? '-',
      ultimoLogin: ultimo ? ultimo.slice(0, 10) : null,
      diasSemLogin,
      nuncaEntrou: !ultimo,
    };
  });
  return montarRespostaInativos(org, nDias, incluir, usuarios, 'live');
}

// ---------- protocolo MCP JSON-RPC 2.0 sobre stdio ----------
const TOOLS = [
  {
    name: 'healthcheck',
    description: 'Executa o Security Health Check do Salesforce (Tooling API) e o resumo ao vivo de saude da org (somente leitura).',
    inputSchema: {
      type: 'object',
      properties: { org: { type: 'string', description: 'Alias da org no sf CLI (opcional; padrao SF_ORG).' } },
    },
  },
  {
    name: 'inactive_users',
    description: 'Consulta SOQL somente leitura de usuarios ativos sem login ha mais de X dias.',
    inputSchema: {
      type: 'object',
      properties: {
        dias: { type: 'integer', minimum: 1, maximum: 3650, default: 30 },
        incluirNuncaLogaram: { type: 'boolean', default: true },
        org: { type: 'string' },
      },
      required: ['dias'],
    },
  },
];

const responder = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
const responderErro = (id, code, message) =>
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n');

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    return;
  }
  const { id, method, params } = msg;
  if (id === undefined) return; // notificacoes nao exigem resposta

  try {
    if (method === 'initialize') {
      return responder(id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      });
    }
    if (method === 'ping') return responder(id, {});
    if (method === 'tools/list') return responder(id, { tools: TOOLS });
    if (method === 'tools/call') {
      const name = params?.name;
      const args = params?.arguments ?? {};
      let data;
      if (name === 'healthcheck') data = await executarHealthcheck(args.org);
      else if (name === 'inactive_users') data = await executarUsuariosInativos(args);
      else return responderErro(id, -32601, `Ferramenta desconhecida: ${name}`);

      return responder(id, {
        content: [{ type: 'text', text: JSON.stringify(data) }],
        structuredContent: data,
      });
    }
    return responderErro(id, -32601, `Metodo nao suportado: ${method}`);
  } catch (err) {
    return responder(id, {
      isError: true,
      content: [{ type: 'text', text: err.message }],
    });
  }
});
