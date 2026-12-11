// Teste de ponta a ponta sem org: gera as notas a partir de exemplo/ (metadados ficticios), publica no
// cofre de exemplo e monta o site. Tudo em .teste/ (fora do Git). Uso: npm test
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { semDadoPessoal } from './pessoal.mjs';
import { createStdioMcpClient, extractToolJson } from '../site/api/mcp-client.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const T = path.join(ROOT, '.teste');
fs.rmSync(T, { recursive: true, force: true });
fs.mkdirSync(T, { recursive: true });
fs.cpSync(path.join(ROOT, 'cofre-exemplo'), path.join(T, 'cofre'), { recursive: true });
fs.writeFileSync(
  path.join(T, 'config.yml'),
  [
    'org: Exemplo',
    'orgDescricao: teste',
    'salesforceProject: exemplo/salesforce',
    'manifest: salesforce/manifest/package.xml',
    'vault: .teste/vault',
    'estado: .teste/estado',
    'cofreDestino: .teste/cofre',
    'gitCommit: false',
    'ignorarGerenciados: true',
    'mermaidMaxNos: 120',
    'picklistMaxValores: 20',
    'site:',
    '  dir: .teste/site',
    '  pastasCofre: [Ideias, Projetos, Sistemas, Objetos]',
    '  notasCofre: ["Início.md", "Mapa de Integrações.md"]',
    '',
  ].join('\n'),
);

const rodarRaw = (script, ...args) =>
  spawnSync(process.execPath, [path.join(HERE, script), ...args], {
    cwd: HERE,
    encoding: 'utf8',
    env: { ...process.env, WALLSTORM_CONFIG: '.teste/config.yml' },
  });
const rodarComConfig = (cfgRel, script, ...args) =>
  spawnSync(process.execPath, [path.join(HERE, script), ...args], {
    cwd: HERE,
    encoding: 'utf8',
    env: { ...process.env, WALLSTORM_CONFIG: cfgRel },
  });
const rodar = (script, ...args) => {
  const r = rodarRaw(script, ...args);
  if (r.status !== 0) throw new Error(`${script} falhou (exit ${r.status}):\n${r.stdout}\n${r.stderr}`);
  return r.stdout;
};
const ler = (rel) => fs.readFileSync(path.join(T, rel), 'utf8');
const existe = (rel) => fs.existsSync(path.join(T, rel));
let ok = 0;
const caso = (nome, fn) => {
  fn();
  ok++;
  console.log(`ok - ${nome}`);
};

const saida = rodar('generate.mjs');
caso('generate conta os metadados de exemplo', () => {
  assert.match(saida, /OK Exemplo: 3 objetos, 1 flows, 2 classes, 1 triggers, 1 lwc, 1 permsets/);
  assert.match(saida, /carga inicial/);
});
caso('nota de objeto com campos, validacao e link para a nota manual', () => {
  const t = ler('vault/Org/Objetos/Opportunity (org).md');
  assert.match(t, /gerado_por: wallstorm-vault/);
  assert.match(t, /Desconto__c/);
  assert.match(t, /Desconto_Maximo/);
  assert.match(t, /## No cofre[\s\S]*\[\[Objetos\/Opportunity\|/);
});
caso('lookup vira relacionamento entre objetos', () => {
  assert.match(ler('vault/Org/Objetos/Invoice__c (org).md'), /Account/);
});
caso('flow, classe, trigger, LWC e permission set geram nota', () => {
  for (const rel of [
    'vault/Org/Flows/Oportunidade_Desconto_Alto.md',
    'vault/Org/Apex/InvoiceService.md',
    'vault/Org/Triggers/InvoiceTrigger.md',
    'vault/Org/LWC/faturasAbertas.md',
    'vault/Org/PermissionSets/Financeiro.md',
  ])
    assert.ok(existe(rel), `falta ${rel}`);
});
caso('codigo Apex nao e copiado para a nota', () => {
  assert.doesNotMatch(ler('vault/Org/Apex/InvoiceService.md'), /addError\('Valor precisa/);
});
caso('changelog criado', () => assert.match(ler('vault/Changelog.md'), /Carga inicial/));

caso('segundo generate sem mudancas', () => assert.match(rodar('generate.mjs'), /\+0 ~0 -0/));

rodar('publish.mjs');
caso('publish copia Org/ para o cofre', () => {
  assert.ok(existe('cofre/Org/_Org.md'));
  assert.ok(existe('cofre/Org/Changelog.md'));
});

rodar('site.mjs');
caso('site monta content/ com pagina inicial', () => {
  const idx = ler('site/content/index.md');
  assert.match(idx, /title: WallStorm Vault/);
  assert.match(idx, /Aguardando análise/);
  assert.match(idx, /Faturas abertas no portal/);
  assert.ok(existe('site/content/Org/visao-geral.md')); // endereco curto padrao de Org/_Org
  assert.ok(existe('site/content/Ideias/Aviso de desconto alto no celular.md'));
});
caso('site nao leva Templates nem _Agente', () => {
  assert.ok(!existe('site/content/Templates'));
  assert.ok(!existe('site/content/_Agente'));
});
caso('push recusado fora de um repo Git proprio', () => {
  assert.throws(() => rodar('site.mjs', '--push'), /nao e um repositorio Git proprio/);
});

// ---- pessoal.mjs: mascaramento de dados pessoais sem falsos positivos
caso('pessoal.mjs mascara e-mail, telefones e Salesforce ID', () => {
  assert.equal(semDadoPessoal('Email ana.exemplo@dominio.test atualizado'), 'Email ‹e-mail› atualizado');
  assert.equal(semDadoPessoal('Tel +55 11 99999-9999 e (11) 99999-9999'), 'Tel ‹telefone› e ‹telefone›');
  assert.equal(semDadoPessoal('Fixo (11) 3333-4444 e 11 99999-9999'), 'Fixo ‹telefone› e ‹telefone›');
  assert.equal(semDadoPessoal('DDI 5511999999999 e +5511999999999'), 'DDI ‹telefone› e ‹telefone›');
  assert.equal(semDadoPessoal('Phone: 11999998888'), 'Phone: ‹telefone›');
  assert.equal(semDadoPessoal('Changed mobile from 11988887777 to 11999998888'), 'Changed mobile from ‹telefone› to ‹telefone›');
  assert.equal(semDadoPessoal('UserID: 0055g000000AbCdEAA e 0055g000000AbCd'), 'UserID: ‹id› e ‹id›');
});
caso('pessoal.mjs preserva timestamps, codigos numericos e versoes', () => {
  const txt = 'Timestamp 1700000000 e 1733333333000, codigo 123456789012, data 202612041430, versao v62.0 (62.0)';
  assert.equal(semDadoPessoal(txt), txt);
});

// ---- site.mjs: travas contra segredos, e-mail pessoal, notas restritas e ID de usuario
const comNotaTemp = (rel, conteudo, fn) => {
  const f = path.join(T, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, conteudo);
  try {
    fn();
  } finally {
    fs.rmSync(f, { force: true });
  }
};
caso('site aborta com exit code 2 quando nota contem padrao de segredo', () => {
  comNotaTemp('cofre/Ideias/SegredoToken.md', '---\ntipo: ideia\n---\nToken ghp_abcdefghijklmnopqrstuvwxyz0123456789\n', () => {
    const r = rodarRaw('site.mjs');
    assert.equal(r.status, 2);
    assert.match(r.stderr, /possivel segredo/i);
  });
  comNotaTemp('cofre/Ideias/SegredoApiKey.md', '---\ntipo: ideia\n---\napi_key: AbCdEf1234567890\n', () => {
    const r = rodarRaw('site.mjs');
    assert.equal(r.status, 2);
    assert.match(r.stderr, /possivel segredo/i);
  });
});
caso('site aborta com exit code 2 com e-mail pessoal e aceita caixa funcional', () => {
  comNotaTemp('cofre/Ideias/EmailPessoal.md', '---\ntipo: ideia\n---\nContato: nome.sobrenome@exemplo.com\n', () => {
    const r = rodarRaw('site.mjs');
    assert.equal(r.status, 2);
    assert.match(r.stderr, /possivel e-mail pessoal/i);
  });
  comNotaTemp('cofre/Ideias/EmailFuncional.md', '---\ntipo: ideia\n---\nSuporte: chamados@exemplo.com\n', () => {
    const r = rodarRaw('site.mjs');
    assert.equal(r.status, 0);
  });
});
caso('site ignora arquivos (restrito).md e mascara IDs de usuario (005...)', () => {
  const fRest = path.join(T, 'cofre/Ideias/Interno (restrito).md');
  const fId = path.join(T, 'cofre/Ideias/NotaComId.md');
  fs.writeFileSync(fRest, '---\ntipo: ideia\n---\nConteudo restrito\n');
  fs.writeFileSync(fId, '---\ntipo: ideia\n---\nAtribuido ao usuario (UserID: 005000000000001AAA)\n');
  try {
    rodar('site.mjs');
    assert.ok(!existe('site/content/Ideias/Interno (restrito).md'), 'nota restrita nao deve ir para o site');
    const copiada = ler('site/content/Ideias/NotaComId.md');
    assert.match(copiada, /005…/);
    assert.doesNotMatch(copiada, /005000000000001AAA/);
  } finally {
    fs.rmSync(fRest, { force: true });
    fs.rmSync(fId, { force: true });
  }
});

// ---- generate.mjs + saude-notas.mjs com fixtures ficticias de uso.json e saude.json
fs.writeFileSync(
  path.join(T, 'estado', 'uso.json'),
  JSON.stringify(
    {
      org: 'ExemploProd',
      geradoEm: '2026-01-15',
      objetos: {
        Account: { total: 500, alterados30: 120, criados90: 450, criados30: 150, ultima: '2026-01-14', nivel: 'Bastante usado' },
        Opportunity: { total: 4200, alterados30: 900, criados90: 3200, criados30: 1100, ultima: '2026-01-15', nivel: 'Muito usado' },
        Invoice__c: { total: 200, alterados30: 40, criados90: 50, criados30: 20, ultima: '2026-01-10', nivel: 'Pouco usado' },
      },
      usuarios: [
        { nome: 'Pessoa Exemplo', perfil: 'Standard User', papel: 'Comercial', ultimoLogin: '2026-01-15', logins30: 22, criados30: 140, objetos: ['Opportunity', 'Account'], integracao: false, nivel: 'Ativo' },
        { nome: 'Integracao Exemplo', perfil: 'API Only', papel: '', ultimoLogin: '2026-01-15', logins30: 30, criados30: 1200, objetos: ['Invoice__c'], integracao: true, nivel: 'Muito ativo' },
      ],
      foraDaContaDeUsuario: [],
    },
    null,
    2,
  ),
);
fs.writeFileSync(
  path.join(T, 'estado', 'saude.json'),
  JSON.stringify(
    {
      org: 'ExemploProd',
      geradoEm: '2026-01-15',
      geradoEmAutomacao: '2026-01-15',
      objetos: {
        Account: {
          existe: true,
          total: 500,
          campos: { Segmento__c: { tipo: 'picklist', preenchidos: 0, criado: '2024-01-10' } },
          naoMedidos: [],
          erros: {},
          limites: { CustomFields: { max: 500, usado: 260 } },
        },
        Opportunity: {
          existe: true,
          total: 4200,
          campos: { Desconto__c: { tipo: 'percent', preenchidos: 10, criado: '2024-02-01' } },
          naoMedidos: [],
          erros: {},
          limites: { CustomFields: { max: 500, usado: 460 }, RollupSummary: { max: 25, usado: 20 } },
        },
        Invoice__c: {
          existe: true,
          total: 200,
          campos: { Valor__c: { tipo: 'currency', preenchidos: 200, criado: '2024-03-01' } },
          naoMedidos: [],
          erros: {},
          limites: { CustomFields: { max: 500, usado: 20 } },
        },
      },
      limites: {
        DataStorageMB: { rotulo: 'Armazenamento de dados (MB)', max: 10000, usado: 4500 },
        DailyApiRequests: { rotulo: 'Chamadas de API por dia', max: 100000, usado: 12000 },
      },
      automacao: {
        flows: [{ nome: 'Oportunidade_Desconto_Alto', tipo: 'AutoLaunchedFlow', ativo: true, gatilho: 'RecordAfterSave', objeto: 'Opportunity', alterado: '2026-01-10', versoes: 12 }],
        workflowRules: {},
        triggers: [{ nome: 'InvoiceTrigger', objeto: 'Invoice__c', ativo: true, api: 60, cobertas: 10, descobertas: 0 }],
        rotulos: { opportunity: 'Opportunity' },
      },
      codigo: {
        coberturaOrg: 88,
        coberturaAtualizada: '2026-01-14',
        coberturaRegistros: 2,
        classes: [{ nome: 'InvoiceService', api: 60, ativa: true, tamanho: 400, cobertas: 20, descobertas: 2 }],
      },
      erros: { jobs: [], agendados: [] },
      acesso: {
        ativos: 10,
        semPerfil: 0,
        licencas: [{ nome: 'Salesforce', total: 20, usadas: 10 }],
        licencasPs: [],
        porLicenca: { Salesforce: { ativos: 10, semLogin: 1 } },
        perfis: [{ nome: 'System Administrator', licenca: 'Salesforce', customizado: false, ativos: 2 }],
        permsets: [{ api: 'Financeiro', rotulo: 'Financeiro', sessao: false, ativos: 3, viaGrupo: 0 }],
        poderes: {
          ModifyAllData: { ativos: 2, origens: [{ origem: 'System Administrator', tipo: 'perfil', pacote: null, ativos: 2 }] },
        },
        modificarTudo: [{ origem: 'Financeiro', tipo: 'permission set', pacote: null, objetos: 1, ativos: 3 }],
      },
    },
    null,
    2,
  ),
);

rodar('generate.mjs');
caso('generate com uso.json gera Org/Uso da Org.md e linha de uso no objeto', () => {
  assert.ok(existe('vault/Org/Uso da Org.md'), 'falta Org/Uso da Org.md');
  const usoMd = ler('vault/Org/Uso da Org.md');
  assert.match(usoMd, /# Uso da Org/);
  assert.match(usoMd, /Opportunity/);
  assert.match(usoMd, /Pessoa Exemplo/);
  assert.match(usoMd, /Integracao Exemplo/);
  assert.match(ler('vault/Org/Objetos/Opportunity (org).md'), /\*\*Uso em produção:\*\*/);
});
caso('generate com saude.json gera Org/Saúde da Org.md, secao no objeto e Org/Acesso (restrito).md', () => {
  assert.ok(existe('vault/Org/Saúde da Org.md'), 'falta Org/Saúde da Org.md');
  const saudeMd = ler('vault/Org/Saúde da Org.md');
  assert.match(saudeMd, /# Saúde da Org/);
  assert.match(saudeMd, /## Limites da org/);
  assert.match(saudeMd, /## Campos sem dado/);
  assert.match(saudeMd, /## Automação/);
  assert.match(saudeMd, /## Código/);
  assert.match(saudeMd, /## Acesso/);
  assert.match(saudeMd, /\[\[Org\/Acesso \(restrito\)\|Acesso \(restrito\)\]\]/);
  assert.match(ler('vault/Org/Objetos/Opportunity (org).md'), /## Saúde dos campos/);
  assert.ok(existe('vault/Org/Acesso (restrito).md'), 'falta Org/Acesso (restrito).md');
  assert.match(ler('vault/Org/Acesso (restrito).md'), /Modify All Data/);
});

rodar('publish.mjs');
rodar('site.mjs');
caso('site.mjs publica Uso e Saúde mas NAO copia Acesso (restrito).md para site/content/', () => {
  assert.ok(existe('cofre/Org/Uso da Org.md'));
  assert.ok(existe('cofre/Org/Saúde da Org.md'));
  assert.ok(existe('cofre/Org/Acesso (restrito).md'));
  assert.ok(existe('site/content/Org/uso.md'));
  assert.ok(existe('site/content/Org/saude.md'));
  assert.ok(!existe('site/content/Org/Saúde da Org.md'));
  assert.ok(!existe('site/content/Org/Acesso (restrito).md'), 'Acesso (restrito).md nunca deve ir para site/content/');
});

// ---- travas adicionais de seguranca e UX
caso('site aborta com exit code 2 em arquivo .MD maiusculo com segredo ou e-mail pessoal', () => {
  comNotaTemp('cofre/Ideias/MAIUSCULO.MD', '---\ntipo: ideia\n---\nChave **api_key**: `AbCdEf1234567890`\n', () => {
    const r = rodarRaw('site.mjs');
    assert.equal(r.status, 2);
    assert.match(r.stderr, /possivel segredo/i);
  });
  comNotaTemp('cofre/Ideias/PAT.MD', '---\ntipo: ideia\n---\nToken github_pat_11ABCDEFGH0123456789_abcd\n', () => {
    const r = rodarRaw('site.mjs');
    assert.equal(r.status, 2);
    assert.match(r.stderr, /possivel segredo/i);
  });
  comNotaTemp('cofre/Ideias/EMAIL.MD', '---\ntipo: ideia\n---\nContato: pessoa.teste@exemplo.com\n', () => {
    const r = rodarRaw('site.mjs');
    assert.equal(r.status, 2);
    assert.match(r.stderr, /possivel e-mail pessoal/i);
  });
});

caso('site ignora (restrito) em qualquer extensao ou subpasta', () => {
  const fPdf = path.join(T, 'cofre/Ideias/Acesso (restrito).pdf');
  const fDir = path.join(T, 'cofre/Ideias/Privado (restrito)');
  const fSub = path.join(fDir, 'nota.md');
  fs.mkdirSync(fDir, { recursive: true });
  fs.writeFileSync(fPdf, '%PDF-1.4\n');
  fs.writeFileSync(fSub, '---\ntipo: ideia\n---\nSegredo interno\n');
  try {
    rodar('site.mjs');
    assert.ok(!existe('site/content/Ideias/Acesso (restrito).pdf'));
    assert.ok(!existe('site/content/Ideias/Privado (restrito)/nota.md'));
  } finally {
    fs.rmSync(fPdf, { force: true });
    fs.rmSync(fDir, { recursive: true, force: true });
  }
});

caso('notasCofre respeita ignorar() e bloqueia path traversal (../)', () => {
  const fRest = path.join(T, 'cofre/Acesso (restrito).md');
  fs.writeFileSync(fRest, '# Restrito na raiz\n');
  fs.writeFileSync(
    path.join(T, 'config-trav.yml'),
    [
      'org: Exemplo',
      'salesforceProject: exemplo/salesforce',
      'vault: .teste/vault',
      'estado: .teste/estado',
      'cofreDestino: .teste/cofre',
      'site:',
      '  dir: .teste/site-trav',
      '  pastasCofre: [Ideias, "../vault"]',
      '  notasCofre: ["../config.yml", "Acesso (restrito).md", "Início.md"]',
      '',
    ].join('\n'),
  );
  try {
    const r = rodarComConfig('.teste/config-trav.yml', 'site.mjs');
    assert.equal(r.status, 0, r.stderr);
    assert.ok(existe('site-trav/content/Início.md'));
    assert.ok(!existe('site-trav/content/Acesso (restrito).md'));
    assert.ok(!existe('site-trav/config.yml'));
    assert.ok(!existe('site-trav/content/config.yml'));
  } finally {
    fs.rmSync(fRest, { force: true });
  }
});

caso('HTML malicioso em metadado e escapado na nota gerada', () => {
  const sfXss = path.join(T, 'sf-xss');
  fs.cpSync(path.join(ROOT, 'exemplo', 'salesforce'), sfXss, { recursive: true });
  const campo = path.join(sfXss, 'force-app', 'main', 'default', 'objects', 'Opportunity', 'fields', 'Desconto__c.field-meta.xml');
  const xml = fs.readFileSync(campo, 'utf8').replace('</CustomField>', '  <description>&lt;script&gt;alert(1)&lt;/script&gt;</description>\n</CustomField>');
  fs.writeFileSync(campo, xml);
  fs.writeFileSync(
    path.join(T, 'config-xss.yml'),
    [
      'org: Exemplo',
      'salesforceProject: .teste/sf-xss',
      'vault: .teste/vault-xss',
      'estado: .teste/estado-xss',
      'gitCommit: false',
      'ignorarGerenciados: true',
      'mermaidMaxNos: 120',
      'picklistMaxValores: 20',
      '',
    ].join('\n'),
  );
  const r = rodarComConfig('.teste/config-xss.yml', 'generate.mjs');
  assert.equal(r.status, 0, r.stderr);
  const nota = ler('vault-xss/Org/Objetos/Opportunity (org).md');
  assert.match(nota, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(nota, /<script>/i);
});

caso('index.md inclui link para Saude da org quando presente e usa Guia do cofre', () => {
  const idx = ler('site/content/index.md');
  assert.match(idx, /\[\[Início\|Guia do cofre\]\]/);
  assert.doesNotMatch(idx, /\[\[Início\]\]/);
  assert.match(idx, /\[\[Org\/saude\|Saúde da org\]\]/);
  assert.match(idx, /\[\[Org\/uso\|Uso da org\]\]/);
  assert.match(idx, /\[\[Org\/visao-geral\|Org Salesforce\]\]/);
  assert.match(idx, /\[\[Acoes\|Ações ao vivo\]\]/);
  assert.ok(existe('site/content/Acoes.md'));
});

// ---- modo Git: ideia enviada por push no repo do site entra no cofre no proximo sync (docs/modo-git.md)
{
  const envGit = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Teste',
    GIT_AUTHOR_EMAIL: 'teste@example.invalid',
    GIT_COMMITTER_NAME: 'Teste',
    GIT_COMMITTER_EMAIL: 'teste@example.invalid',
  };
  const g = (cwd, ...args) => {
    const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: envGit });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} falhou:\n${r.stderr}`);
    return r.stdout.trim();
  };
  const remoto = path.join(T, 'remoto-site.git');
  const siteGit = path.join(T, 'site-git');
  const colega = path.join(T, 'colega');
  fs.cpSync(path.join(ROOT, 'cofre-exemplo'), path.join(T, 'cofre-git'), { recursive: true });
  fs.cpSync(path.join(T, 'cofre', 'Org'), path.join(T, 'cofre-git', 'Org'), { recursive: true });
  g(T, 'init', '-q', '--bare', '-b', 'main', remoto);
  g(T, 'clone', '-q', remoto, siteGit);
  // o site.mjs commita sem o env acima (como no uso real): identidade local, para rodar em CI sem git global
  g(siteGit, 'config', 'user.name', 'Teste');
  g(siteGit, 'config', 'user.email', 'teste@example.invalid');
  fs.writeFileSync(path.join(siteGit, 'README.md'), 'site de teste\n');
  g(siteGit, 'add', 'README.md');
  g(siteGit, 'commit', '-q', '-m', 'inicio');
  g(siteGit, 'push', '-q', '-u', 'origin', 'main');
  fs.writeFileSync(
    path.join(T, 'config-git.yml'),
    [
      'org: Exemplo',
      'vault: .teste/vault',
      'estado: .teste/estado-git',
      'cofreDestino: .teste/cofre-git',
      'site:',
      '  dir: .teste/site-git',
      '  pastasCofre: [Ideias, Projetos, Sistemas, Objetos, _Agente, Templates]',
      '  notasCofre: ["Início.md", "Mapa de Integrações.md"]',
      '  titulos:',
      '    "Mapa de Integrações.md": "Mapa do time"',
      '',
    ].join('\n'),
  );
  const site = (...args) => {
    const r = rodarComConfig('.teste/config-git.yml', 'site.mjs', ...args);
    if (r.status !== 0) throw new Error(`site.mjs falhou (exit ${r.status}):\n${r.stdout}\n${r.stderr}`);
    return r.stdout + r.stderr;
  };
  site('--push');
  caso('modo Git: primeiro push cria o manifesto e leva _Agente e Templates', () => {
    assert.ok(existe('estado-git/site-exportado.json'));
    assert.ok(existe('site-git/content/_Agente/Como analisar.md'));
    assert.ok(existe('site-git/content/Templates/Ideia.md'));
    assert.match(g(remoto, 'log', '--oneline', '-1'), /conteudo:/);
  });
  caso('modo Git: site.titulos troca o titulo e os links sem renomear a nota', () => {
    assert.match(ler('site-git/content/Mapa de Integrações.md'), /^---\ntitle: "Mapa do time"/);
    assert.match(ler('site-git/content/Início.md'), /\[\[Mapa de Integrações\|Mapa do time\]\]/);
    assert.ok(existe('cofre-git/Mapa de Integrações.md'));
  });
  g(T, 'clone', '-q', remoto, colega);
  const ideia = '---\ntipo: ideia\nstatus: ideia\nautor: Colega\ncriado: 2026-12-10\nanalise: pendente\n---\n# Ideia do colega\n\n## Ideia\nTeste.\n';
  fs.writeFileSync(path.join(colega, 'content/Ideias/Ideia do colega.md'), ideia);
  fs.writeFileSync(path.join(colega, 'content/Ideias/Nota sem tipo.md'), '# Sem tipo\n');
  fs.writeFileSync(path.join(colega, 'content/Ideias/Ideia duplicada.md'), ideia);
  fs.writeFileSync(path.join(colega, 'content/Ideias/Aviso de desconto alto no celular.md'), ideia); // edita nota ja exportada
  g(colega, 'add', '-A');
  g(colega, 'commit', '-q', '-m', 'ideia: Ideia do colega');
  g(colega, 'push', '-q');
  // nota com o mesmo nome criada no cofre depois do ultimo export
  fs.writeFileSync(path.join(T, 'cofre-git/Ideias/Ideia duplicada.md'), '---\ntipo: ideia\n---\n# Do cofre\n');
  const out = site('--push');
  caso('modo Git: ideia nova do colega entra no cofre e o resto fica de fora', () => {
    assert.equal(ler('cofre-git/Ideias/Ideia do colega.md').replace(/\r\n/g, '\n'), ideia); // autocrlf pode trocar o fim de linha
    assert.match(out, /ideia vinda do Git copiada para o cofre: Ideias\/Ideia do colega\.md/);
    assert.ok(!existe('cofre-git/Ideias/Nota sem tipo.md'));
    assert.match(out, /Nota sem tipo\.md veio do Git sem tipo: ideia/);
    assert.match(out, /Ideia duplicada\.md veio do Git com nome ja usado no cofre/);
    assert.match(ler('cofre-git/Ideias/Ideia duplicada.md'), /# Do cofre/);
    // edicao de nota que o sync ja exportou nao entra no cofre; o espelho volta o site ao que esta no cofre
    assert.doesNotMatch(ler('cofre-git/Ideias/Aviso de desconto alto no celular.md'), /Ideia do colega/);
    assert.doesNotMatch(ler('site-git/content/Ideias/Aviso de desconto alto no celular.md'), /Ideia do colega/);
  });
  caso('modo Git: segunda rodada nao importa de novo nem envia nada', () => {
    assert.match(site('--push'), /sem mudancas de conteudo/);
  });
  // commit que nao subiu num sync anterior sobe no proximo, mesmo sem mudanca nova
  fs.appendFileSync(path.join(T, 'cofre-git/Projetos/Portal do Cliente.md'), '\nLinha nova.\n');
  g(siteGit, 'remote', 'set-url', 'origin', path.join(T, 'nao-existe.git'));
  const falha = rodarComConfig('.teste/config-git.yml', 'site.mjs', '--push');
  caso('modo Git: push com falha avisa em uma linha e guarda o commit', () => {
    assert.equal(falha.status, 1);
    assert.match(falha.stderr, /push falhou; 1 commit\(s\) ficam para o proximo sync/);
  });
  g(siteGit, 'remote', 'set-url', 'origin', remoto);
  caso('modo Git: commit pendente sobe no proximo sync', () => {
    assert.match(site('--push'), /0 arquivos novos e 1 commit\(s\) enviados/);
    assert.equal(g(siteGit, 'rev-list', '--count', '@{u}..HEAD'), '0');
  });
}

// ---- enderecos: site.slugs e o ajuste do Quartz (site/slug.mjs)
caso('site.slugs: nota ganha endereco curto, links apontam para ele e mantem o texto', () => {
  assert.match(ler('site/content/Org/saude.md'), /^---\ntitle: "Saúde da Org"/);
  const todos = [];
  const w = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) w(p);
      else if (p.endsWith('.md')) todos.push(fs.readFileSync(p, 'utf8'));
    }
  };
  w(path.join(T, 'site/content'));
  const txt = todos.join('\n');
  assert.doesNotMatch(txt, /\[\[(Org\/)?(Saúde da Org|Uso da Org|_Org)[\]|#\\]/);
});
caso('slug.mjs: sluggify em minusculas, sem acento e um hifen; idempotente', () => {
  const q = path.join(T, 'quartz-falso');
  fs.mkdirSync(path.join(q, 'quartz/util'), { recursive: true });
  fs.mkdirSync(path.join(q, 'quartz/plugins/emitters'), { recursive: true });
  fs.writeFileSync(
    path.join(q, 'quartz/util/path.ts'),
    'function sluggify(s: string): string {\n  return s\n    .split("/")\n    .join("/")\n}\n\nexport const x = 1\n',
  );
  fs.writeFileSync(
    path.join(q, 'quartz/plugins/emitters/folderPage.tsx'),
    'const a = {\n          title: `${i18n(locale).pages.folderContent.folder}: ${folder}`,\n}\n',
  );
  const roda = () => spawnSync(process.execPath, [path.join(ROOT, 'site/slug.mjs'), q], { encoding: 'utf8' });
  assert.equal(roda().status, 0);
  const pathTs = fs.readFileSync(path.join(q, 'quartz/util/path.ts'), 'utf8');
  const corpo = pathTs.match(/function sluggify[\s\S]*?\n\}\n/)[0].replace(/: string/g, '');
  const sluggify = new Function(`${corpo}; return sluggify`)();
  assert.equal(sluggify('Guia do time - Vendas'), 'guia-do-time-vendas');
  assert.equal(sluggify('Org/Saúde da Org'), 'org/saude-da-org');
  assert.equal(sluggify('Objetos/Pedido__c (org)'), 'objetos/pedido__c-org');
  assert.match(pathTs, /export const x = 1/);
  assert.equal(roda().status, 0);
  assert.equal((fs.readFileSync(path.join(q, 'quartz/plugins/emitters/folderPage.tsx'), 'utf8').match(/function nomeDaPasta/g) ?? []).length, 1);
});

// ---------- testes do servidor MCP e micro-backend HTTP de acoes ao vivo ----------
const casoAsync = async (nome, fn) => {
  await fn();
  ok++;
  console.log(`ok - ${nome}`);
};

const portaLivre = () =>
  new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
    s.on('error', reject);
  });

const subirApi = async (envExtra) => {
  const port = await portaLivre();
  const proc = spawn(process.execPath, [path.join(ROOT, 'site', 'api', 'server.mjs')], {
    cwd: path.join(ROOT, 'site', 'api'),
    env: { ...process.env, API_HOST: '127.0.0.1', API_PORT: String(port), SF_ORG: '', MCP_URL: '', WALLSTORM_API_DEMO: '0', ...envExtra },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${base}/api/status`);
      if (r.ok) return { base, parar: () => proc.kill() };
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  proc.kill();
  throw new Error('Micro-backend site/api/server.mjs nao respondeu a tempo.');
};

await casoAsync('cliente MCP conecta em wallstorm-mcp.mjs (JSON-RPC 2.0 stdio) e executa tools', async () => {
  const client = await createStdioMcpClient({
    command: process.execPath,
    args: [path.join(ROOT, 'site', 'api', 'wallstorm-mcp.mjs')],
    env: { WALLSTORM_API_DEMO: '1', SF_ORG: 'ExemploDemo' },
  });
  try {
    const lista = await client.listTools();
    const nomes = (lista.tools ?? []).map((t) => t.name);
    assert.ok(nomes.includes('healthcheck'));
    assert.ok(nomes.includes('inactive_users'));
    const hc = extractToolJson(await client.callTool('healthcheck', {}));
    assert.equal(hc.org, 'ExemploDemo');
    assert.equal(typeof hc.securityHealthCheck.score, 'number');
    assert.ok(hc.securityHealthCheck.riscos.length > 0);
    const inat = extractToolJson(await client.callTool('inactive_users', { dias: 60, incluirNuncaLogaram: false }));
    assert.ok(inat.usuarios.every((u) => !u.nuncaEntrou && u.diasSemLogin >= 60));
  } finally {
    client.close();
  }
});

await casoAsync('API de acoes falha fechada (503) quando sem configuracao', async () => {
  const api = await subirApi({});
  try {
    const st = await (await fetch(`${api.base}/api/status`)).json();
    assert.equal(st.habilitado, false);
    const r = await fetch(`${api.base}/api/acoes/healthcheck`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-WallStorm-Action': '1' },
      body: '{}',
    });
    assert.equal(r.status, 503);
  } finally {
    api.parar();
  }
});

await casoAsync('API de acoes bloqueia CSRF (403) e valida dias (400)', async () => {
  const api = await subirApi({ WALLSTORM_API_DEMO: '1', SF_ORG: 'ExemploDemo' });
  try {
    const semHeader = await fetch(`${api.base}/api/acoes/healthcheck`, { method: 'POST', body: '{}' });
    assert.equal(semHeader.status, 403);
    const diasInvalido = await fetch(`${api.base}/api/acoes/usuarios-inativos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-WallStorm-Action': '1' },
      body: JSON.stringify({ dias: '30 OR 1=1' }),
    });
    assert.equal(diasInvalido.status, 400);
    const diasZero = await fetch(`${api.base}/api/acoes/usuarios-inativos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-WallStorm-Action': '1' },
      body: JSON.stringify({ dias: 0 }),
    });
    assert.equal(diasZero.status, 400);
  } finally {
    api.parar();
  }
});

await casoAsync('API de acoes executa healthcheck e usuarios inativos via MCP', async () => {
  const api = await subirApi({ WALLSTORM_API_DEMO: '1', SF_ORG: 'ExemploDemo' });
  try {
    const st = await (await fetch(`${api.base}/api/status`)).json();
    assert.equal(st.habilitado, true);
    assert.equal(st.modo, 'demo');

    const hcRes = await fetch(`${api.base}/api/acoes/healthcheck`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-WallStorm-Action': '1' },
      body: JSON.stringify({}),
    });
    assert.equal(hcRes.status, 200);
    const hc = await hcRes.json();
    assert.equal(hc.securityHealthCheck.score, 82);
    assert.ok(hc.wallstorm.limites.length > 0);
    assert.equal(hc.wallstorm.codigo.coberturaOrg, 84);

    const uRes = await fetch(`${api.base}/api/acoes/usuarios-inativos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-WallStorm-Action': '1' },
      body: JSON.stringify({ dias: 30, incluirNuncaLogaram: true }),
    });
    assert.equal(uRes.status, 200);
    const u = await uRes.json();
    assert.equal(u.parametros.dias, 30);
    assert.ok(u.total >= 3);
    assert.ok(u.nuncaEntraram >= 1);
    assert.ok(u.porPerfil.length > 0);
    assert.ok(u.porLicenca.length > 0);
  } finally {
    api.parar();
  }
});

console.log(`\n${ok} casos ok`);
