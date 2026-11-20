// Teste de ponta a ponta sem org: gera as notas a partir de exemplo/ (metadados ficticios), publica no
// cofre de exemplo e monta o site. Tudo em .teste/ (fora do Git). Uso: npm test
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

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

const rodar = (script, ...args) => {
  const r = spawnSync(process.execPath, [path.join(HERE, script), ...args], {
    cwd: HERE,
    encoding: 'utf8',
    env: { ...process.env, SPARKVAULT_CONFIG: '.teste/config.yml' },
  });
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
  assert.match(t, /gerado_por: sparkvault/);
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
  assert.match(idx, /title: Sparkvault/);
  assert.match(idx, /Aguardando análise/);
  assert.match(idx, /Faturas abertas no portal/);
  assert.ok(existe('site/content/Org/_Org.md'));
  assert.ok(existe('site/content/Ideias/Aviso de desconto alto no celular.md'));
});
caso('site nao leva Templates nem _Agente', () => {
  assert.ok(!existe('site/content/Templates'));
  assert.ok(!existe('site/content/_Agente'));
});
caso('push recusado fora de um repo Git proprio', () => {
  assert.throws(() => rodar('site.mjs', '--push'), /nao e um repositorio Git proprio/);
});

console.log(`\n${ok} casos ok`);
