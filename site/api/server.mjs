// Micro-backend HTTP (so 127.0.0.1) para acoes ao vivo no portal Sparkvault.
// Atua como cliente MCP (stdio ou Streamable HTTP) falando com:
// - MCP_PROVIDER=sparkvault (padrao): site/api/sparkvault-mcp.mjs (somente leitura via sf CLI)
// - MCP_PROVIDER=salesforce: @salesforce/mcp (somente ferramentas de leitura: run_soql_query)
// - MCP_URL: servidor MCP remoto via Streamable HTTP
//
// Fica atras do nginx + oauth2-proxy: nunca exposto direto na internet.
// Sem SF_ORG / MCP_URL / SPARKVAULT_API_DEMO=1, falha fechado (habilitado: false, POST -> 503).
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStdioMcpClient, createHttpMcpClient, extractToolJson } from './mcp-client.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOST = process.env.API_HOST || '127.0.0.1';
const PORT = Number(process.env.API_PORT || 8081);
const DEMO = process.env.SPARKVAULT_API_DEMO === '1';
const SF_ORG = (process.env.SF_ORG || '').trim();
const PROVIDER = (process.env.MCP_PROVIDER || 'sparkvault').trim().toLowerCase();
const MCP_URL = (process.env.MCP_URL || '').trim();
const MCP_AUTH_HEADER = (process.env.MCP_AUTH_HEADER || '').trim();
const SF_MCP_VERSION = (process.env.SALESFORCE_MCP_VERSION || '0.30.15').trim();
const ORG_RE = /^[A-Za-z0-9][A-Za-z0-9._@+-]{0,127}$/;

const HABILITADO = DEMO || Boolean(MCP_URL) || (Boolean(SF_ORG) && ORG_RE.test(SF_ORG));
const MOTIVO_DESABILITADO = !HABILITADO
  ? SF_ORG && !ORG_RE.test(SF_ORG)
    ? 'Variável SF_ORG inválida.'
    : 'Ações ao vivo não configuradas neste container (defina SF_ORG + SFDX_AUTH_URL, MCP_URL ou SPARKVAULT_API_DEMO=1).'
  : null;

const log = (msg) => console.log(`[${new Date().toISOString().slice(0, 19)}Z] [api] ${msg}`);

// ---------- conexao MCP ----------
async function abrirClienteMcp() {
  if (MCP_URL) {
    return createHttpMcpClient({ url: MCP_URL, authHeader: MCP_AUTH_HEADER });
  }
  if (PROVIDER === 'salesforce' && !DEMO) {
    const command = process.env.MCP_COMMAND || 'npx';
    const args = process.env.MCP_ARGS
      ? JSON.parse(process.env.MCP_ARGS)
      : [
          '-y',
          `@salesforce/mcp@${SF_MCP_VERSION}`,
          '--orgs',
          SF_ORG,
          '--tools',
          'run_soql_query,list_all_orgs,get_username',
          '--no-telemetry',
        ];
    return createStdioMcpClient({ command, args, cwd: process.env.SF_PROJECT_DIR || HERE });
  }
  return createStdioMcpClient({
    command: process.execPath,
    args: [path.join(HERE, 'sparkvault-mcp.mjs')],
    env: {
      SF_ORG: SF_ORG || 'DemoOrg',
      SPARKVAULT_API_DEMO: DEMO ? '1' : '0',
    },
  });
}

// ---------- adaptador para @salesforce/mcp (run_soql_query) ----------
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

async function soqlViaSfMcp(client, query, useToolingApi = false) {
  const res = await client.callTool('run_soql_query', {
    query,
    usernameOrAlias: SF_ORG,
    directory: process.env.SF_PROJECT_DIR || HERE,
    useToolingApi,
  });
  if (res?.isError) {
    const txt = (res.content ?? []).map((c) => c.text).join(' ').trim();
    throw new Error(txt || 'Erro ao executar run_soql_query no @salesforce/mcp.');
  }
  const data = extractToolJson(res);
  return data?.result ?? data ?? { records: [] };
}

async function healthcheckViaSfMcp(client) {
  const avisos = [];
  const tenta = async (rotulo, fn, fallback) => {
    try {
      return await fn();
    } catch (e) {
      avisos.push(`${rotulo}: ${e.message}`);
      return fallback;
    }
  };
  const [shcScore, shcRisks, flowsRaw, cobRaw, jobsRaw, licRaw, semLoginRaw] = await Promise.all([
    tenta('SecurityHealthCheck', () => soqlViaSfMcp(client, 'SELECT Score FROM SecurityHealthCheck', true), null),
    tenta(
      'SecurityHealthCheckRisks',
      () => soqlViaSfMcp(client, 'SELECT RiskType, Setting, SettingGroup, OrgValue, StandardValue FROM SecurityHealthCheckRisks', true),
      null,
    ),
    tenta('Flows', () => soqlViaSfMcp(client, 'SELECT ProcessType, IsActive, COUNT(Id) n FROM FlowDefinitionView WHERE NamespacePrefix = null GROUP BY ProcessType, IsActive'), null),
    tenta('Cobertura Apex', () => soqlViaSfMcp(client, 'SELECT PercentCovered FROM ApexOrgWideCoverage', true), null),
    tenta(
      'Jobs Apex (7 dias)',
      () =>
        soqlViaSfMcp(
          client,
          "SELECT ApexClass.Name, JobType, Status, COUNT(Id) n, SUM(NumberOfErrors) erros FROM AsyncApexJob WHERE CreatedDate = LAST_N_DAYS:7 AND JobType != 'BatchApexWorker' AND (Status = 'Failed' OR NumberOfErrors > 0) GROUP BY ApexClass.Name, JobType, Status",
        ),
      null,
    ),
    tenta('Licenças', () => soqlViaSfMcp(client, "SELECT Name, TotalLicenses, UsedLicenses FROM UserLicense WHERE Status = 'Active' AND TotalLicenses > 0 ORDER BY UsedLicenses DESC"), null),
    tenta(
      'Usuários sem login (90d)',
      () => soqlViaSfMcp(client, "SELECT COUNT(Id) n FROM User WHERE IsActive = true AND UserType = 'Standard' AND (LastLoginDate < LAST_N_DAYS:90 OR LastLoginDate = null)"),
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

  let flowsAtivos = 0;
  let flowsInativos = 0;
  let processBuildersAtivos = 0;
  for (const r of flowsRaw?.records ?? []) {
    const n = Number(r.n ?? 0);
    if (r.ProcessType === 'Workflow') {
      if (r.IsActive) processBuildersAtivos += n;
    } else if (r.IsActive) flowsAtivos += n;
    else flowsInativos += n;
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
    org: SF_ORG,
    geradoEm: new Date().toISOString().slice(0, 16).replace('T', ' '),
    modo: 'live',
    securityHealthCheck: { score, classificacao: classificarScore(score), totais, riscos },
    sparkvault: {
      limites: [],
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

async function inativosViaSfMcp(client, dias, incluirNuncaLogaram) {
  const condLogin = incluirNuncaLogaram
    ? `(LastLoginDate < LAST_N_DAYS:${dias} OR LastLoginDate = null)`
    : `LastLoginDate < LAST_N_DAYS:${dias}`;
  const query =
    `SELECT Name, Profile.Name, Profile.UserLicense.Name, UserRole.Name, LastLoginDate, CreatedDate ` +
    `FROM User WHERE IsActive = true AND UserType = 'Standard' AND ${condLogin} ` +
    `ORDER BY LastLoginDate ASC NULLS FIRST LIMIT 2000`;
  const res = await soqlViaSfMcp(client, query, false);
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
    org: SF_ORG,
    geradoEm: new Date().toISOString().slice(0, 16).replace('T', ' '),
    modo: 'live',
    parametros: { dias, incluirNuncaLogaram },
    total: usuarios.length,
    nuncaEntraram: usuarios.filter((u) => u.nuncaEntrou).length,
    porPerfil: agrupar('perfil'),
    porLicenca: agrupar('licenca'),
    usuarios,
  };
}

// ---------- execucao de acoes via MCP + cache curto / trava de concorrencia ----------
let healthCache = null; // { expiraEm, dados }
let healthPromise = null;

async function rodarComMcp(fn) {
  const client = await abrirClienteMcp();
  try {
    return await fn(client);
  } finally {
    client.close();
  }
}

async function acaoHealthcheck(forcar = false) {
  if (!forcar && healthCache && Date.now() < healthCache.expiraEm) {
    return { ...healthCache.dados, emCache: true };
  }
  if (!healthPromise) {
    healthPromise = rodarComMcp(async (client) => {
      if (PROVIDER === 'salesforce' && !DEMO) return healthcheckViaSfMcp(client);
      const res = await client.callTool('healthcheck', { org: SF_ORG || undefined });
      if (res?.isError) {
        throw new Error((res.content ?? []).map((c) => c.text).join(' ').trim() || 'Erro no healthcheck MCP.');
      }
      return extractToolJson(res);
    })
      .then((dados) => {
        healthCache = { expiraEm: Date.now() + 60_000, dados };
        return dados;
      })
      .finally(() => {
        healthPromise = null;
      });
  }
  return healthPromise;
}

async function acaoUsuariosInativos(dias, incluirNuncaLogaram) {
  return rodarComMcp(async (client) => {
    if (PROVIDER === 'salesforce' && !DEMO) return inativosViaSfMcp(client, dias, incluirNuncaLogaram);
    const res = await client.callTool('inactive_users', {
      dias,
      incluirNuncaLogaram,
      org: SF_ORG || undefined,
    });
    if (res?.isError) {
      throw new Error((res.content ?? []).map((c) => c.text).join(' ').trim() || 'Erro na consulta de usuários inativos.');
    }
    return extractToolJson(res);
  });
}

// ---------- HTTP ----------
const responder = (res, status, payload) => {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
};

const lerJson = (req) =>
  new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (c) => {
      total += c.length;
      if (total > 8192) {
        reject(Object.assign(new Error('Corpo da requisição excede o limite (8 KB).'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('JSON inválido no corpo da requisição.'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });

const normalizarRota = (urlStr) => {
  const p = new URL(urlStr, 'http://127.0.0.1').pathname;
  return p.startsWith('/api/') ? p.slice(4) : p;
};

const server = http.createServer(async (req, res) => {
  const rota = normalizarRota(req.url || '/');
  const quem = req.headers['x-forwarded-email'] || req.headers['x-forwarded-preferred-username'] || 'local';

  try {
    if (req.method === 'GET' && rota === '/status') {
      return responder(res, 200, {
        habilitado: HABILITADO,
        modo: DEMO ? 'demo' : HABILITADO ? 'live' : 'off',
        provedorMcp: MCP_URL ? 'http' : PROVIDER,
        org: DEMO ? SF_ORG || 'DemoOrg' : SF_ORG || null,
        motivo: MOTIVO_DESABILITADO,
      });
    }

    if (req.method === 'POST' && rota.startsWith('/acoes/')) {
      // Trava CSRF simples: requisicoes cross-site de formulario nao podem definir header customizado
      if (req.headers['x-sparkvault-action'] !== '1') {
        return responder(res, 403, { erro: 'Cabeçalho X-Sparkvault-Action ausente.' });
      }
      if (!HABILITADO) {
        return responder(res, 503, { erro: MOTIVO_DESABILITADO });
      }
      const body = await lerJson(req);

      if (rota === '/acoes/healthcheck') {
        const forcar = Boolean(body?.forcar);
        log(`healthcheck solicitado por ${quem} (forcar=${forcar})`);
        const dados = await acaoHealthcheck(forcar);
        return responder(res, 200, dados);
      }

      if (rota === '/acoes/usuarios-inativos') {
        const dias = Number(body?.dias ?? 30);
        const incluirNuncaLogaram = body?.incluirNuncaLogaram !== false;
        if (!Number.isInteger(dias) || dias < 1 || dias > 3650) {
          return responder(res, 400, { erro: 'Informe um número inteiro de dias entre 1 e 3650.' });
        }
        log(`usuarios-inativos (dias=${dias}, nunca=${incluirNuncaLogaram}) solicitado por ${quem}`);
        const dados = await acaoUsuariosInativos(dias, incluirNuncaLogaram);
        return responder(res, 200, dados);
      }
    }

    return responder(res, 404, { erro: 'Rota não encontrada.' });
  } catch (err) {
    const status = err.status || 500;
    log(`ERRO ${rota}: ${err.message}`);
    return responder(res, status, { erro: err.message || 'Falha interna ao executar ação MCP.' });
  }
});

server.listen(PORT, HOST, () => {
  log(
    `Sparkvault API ouvindo em http://${HOST}:${PORT} (habilitado=${HABILITADO}, modo=${
      DEMO ? 'demo' : HABILITADO ? 'live' : 'off'
    }, mcp=${MCP_URL ? 'http' : PROVIDER})`,
  );
});
