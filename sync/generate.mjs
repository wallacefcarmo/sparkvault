// Gera notas Markdown (Obsidian) a partir dos metadados retornados pelo sf CLI.
// Saida: vault/Org/** (sobrescrita a cada execucao) + vault/Changelog.md (append).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { XMLParser } from 'fast-xml-parser';
import { aplicarSaude, semSaude, NOTA_SAUDE } from './saude-notas.mjs';

import { cfg, STATE, VAULT, SF_PROJECT } from './config.mjs';
const SRC = path.join(SF_PROJECT, 'force-app', 'main', 'default');
// Notas manuais de objeto no cofre de destino (pasta Objetos/), para ligar a nota gerada a elas.
const cofreObjetos = new Map(
  (cfg.cofreDestino && fs.existsSync(path.join(cfg.cofreDestino, 'Objetos')) ? fs.readdirSync(path.join(cfg.cofreDestino, 'Objetos')) : [])
    .filter((f) => f.endsWith('.md'))
    .map((f) => [f.slice(0, -3).toLowerCase(), f.slice(0, -3)]),
);
const OUT = path.join(VAULT, 'Org');
// Uso em producao (sync/uso.mjs). Sem o arquivo, as notas saem sem o indicador.
const usoFile = path.join(STATE, 'uso.json');
const uso = fs.existsSync(usoFile) ? JSON.parse(fs.readFileSync(usoFile, 'utf8')) : null;
const num = (n) => (n == null ? '-' : Number(n).toLocaleString('pt-BR'));
// Mesmas cores das pilulas do site (site/componentes/status.ts)
const TOM_USO = {
  'Muito usado': 'resolvido', 'Bastante usado': 'andamento', 'Pouco usado': 'espera', 'Só atualizações': 'espera',
  'Sem uso recente': 'fechado', Vazio: 'fechado', [`Só na ${cfg.org}`]: 'erro',
  'Muito ativo': 'resolvido', Ativo: 'andamento', Ocasional: 'espera', Inativo: 'fechado', 'Nunca entrou': 'fechado',
};
const pilula = (v) => (v ? `<span class="situacao s-${TOM_USO[v] ?? 'fechado'}">${v}</span>` : '-');

const parser = new XMLParser({ ignoreAttributes: true, parseTagValue: false, trimValues: true });
const arr = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);
const readXml = (f) => parser.parse(fs.readFileSync(f, 'utf8'));
const ls = (d) => (fs.existsSync(d) ? fs.readdirSync(d) : []);
const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ')
    .trim();
const code = (s) => String(s ?? '').replace(/`/g, "'").replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
const mermaidLabel = (s) => String(s ?? '').replace(/```/g, "'''").replace(/\r?\n/g, ' ').replace(/"/g, "'").trim();
const fence = (s) => {
  const txt = String(s ?? '');
  const maxRun = Math.max(2, ...[...txt.matchAll(/`+/g)].map((m) => m[0].length));
  const delim = '`'.repeat(maxRun + 1);
  return `${delim}\n${txt}\n${delim}`;
};
const yamlStr = (s) => JSON.stringify(String(s ?? ''));

// ---------- pastas e links ----------
const DIRS = {
  obj: 'Objetos',
  flow: 'Flows',
  apex: 'Apex',
  trigger: 'Triggers',
  lwc: 'LWC',
  perm: 'PermissionSets',
  page: 'VisualforcePages',
  vfc: 'VisualforceComponents',
  flexi: 'LightningPages',
  cperm: 'CustomPermissions',
  qa: 'QuickActions',
  ap: 'ApprovalProcesses',
};
// Notas de objeto levam o sufixo " (org)": o cofre pode ter notas manuais em Objetos/ com o nome da API
// (ex.: [[Opportunity]]) e um nome igual deixaria esses links ambiguos.
const noteName = (kind, name) => (kind === 'obj' ? `${name} (org)` : name);
const link = (kind, name, alias) => `[[Org/${DIRS[kind]}/${noteName(kind, name)}|${alias ?? name}]]`;
const tlink = (kind, name, alias) => link(kind, name, alias).replace('|', '\\|'); // link seguro dentro de tabela

// ---------- deteccao de namespaces gerenciados ----------
const namespaces = new Set();
for (const o of ls(path.join(SRC, 'objects'))) {
  for (const f of ls(path.join(SRC, 'objects', o, 'fields'))) {
    const m = f.match(/^([A-Za-z0-9]+)__\w+__c\./);
    if (m) namespaces.add(m[1]);
  }
  const m = o.match(/^([A-Za-z0-9]+)__\w+__(c|mdt|e)$/);
  if (m) namespaces.add(m[1]);
}
const isManaged = (name) => cfg.ignorarGerenciados && [...namespaces].some((ns) => name.startsWith(ns + '__'));

// ---------- coleta ----------
const objects = {}; // api -> info
const flows = {};
const classes = {};
const triggers = {};
const lwcs = {};
const perms = {};
const refBy = {}; // "kind:name" -> Set de links que referenciam
const addRef = (kind, name, fromLink) => {
  const k = `${kind}:${name}`;
  (refBy[k] ??= new Set()).add(fromLink);
};

// Objetos
for (const o of ls(path.join(SRC, 'objects'))) {
  if (isManaged(o)) continue;
  const dir = path.join(SRC, 'objects', o);
  const metaFile = path.join(dir, `${o}.object-meta.xml`);
  const meta = fs.existsSync(metaFile) ? readXml(metaFile).CustomObject ?? {} : {};
  const fields = ls(path.join(dir, 'fields'))
    .map((f) => readXml(path.join(dir, 'fields', f)).CustomField)
    .filter((f) => f && !isManaged(f.fullName));
  const rts = ls(path.join(dir, 'recordTypes')).map((f) => readXml(path.join(dir, 'recordTypes', f)).RecordType);
  const vrs = ls(path.join(dir, 'validationRules')).map((f) => readXml(path.join(dir, 'validationRules', f)).ValidationRule);
  objects[o] = { meta, fields, rts, vrs };
}
const objNamesLower = new Map(Object.keys(objects).map((o) => [o.toLowerCase(), o]));

// Flows
for (const f of ls(path.join(SRC, 'flows'))) {
  const name = f.replace('.flow-meta.xml', '');
  flows[name] = readXml(path.join(SRC, 'flows', f)).Flow ?? {};
}

// Apex
for (const f of ls(path.join(SRC, 'classes')).filter((f) => f.endsWith('.cls'))) {
  const name = f.replace('.cls', '');
  const body = fs.readFileSync(path.join(SRC, 'classes', f), 'utf8');
  const metaF = path.join(SRC, 'classes', f + '-meta.xml');
  const meta = fs.existsSync(metaF) ? readXml(metaF).ApexClass ?? {} : {};
  classes[name] = { body, meta };
}
for (const f of ls(path.join(SRC, 'triggers')).filter((f) => f.endsWith('.trigger'))) {
  const name = f.replace('.trigger', '');
  const body = fs.readFileSync(path.join(SRC, 'triggers', f), 'utf8');
  triggers[name] = { body };
}
const classNamesLower = new Map(Object.keys(classes).map((c) => [c.toLowerCase(), c]));

// LWC
for (const c of ls(path.join(SRC, 'lwc'))) {
  const dir = path.join(SRC, 'lwc', c);
  if (!fs.statSync(dir).isDirectory() || c.startsWith('__') || c === 'jsconfig.json') continue;
  const files = ls(dir);
  const read = (ext) => files.filter((x) => x.endsWith(ext)).map((x) => fs.readFileSync(path.join(dir, x), 'utf8')).join('\n');
  const metaF = path.join(dir, `${c}.js-meta.xml`);
  const meta = fs.existsSync(metaF) ? readXml(metaF).LightningComponentBundle ?? {} : {};
  lwcs[c] = { js: read('.js'), html: read('.html'), meta };
}

// Permission sets
for (const f of ls(path.join(SRC, 'permissionsets'))) {
  const name = f.replace('.permissionset-meta.xml', '');
  perms[name] = readXml(path.join(SRC, 'permissionsets', f)).PermissionSet ?? {};
}

// Visualforce (pages e components). O markup nao vai para o vault, so a analise.
const vfPages = {};
const vfComps = {};
for (const [dir, ext, root, target] of [['pages', '.page', 'ApexPage', vfPages], ['components', '.component', 'ApexComponent', vfComps]]) {
  for (const f of ls(path.join(SRC, dir)).filter((f) => f.endsWith(ext))) {
    const name = f.slice(0, -ext.length);
    if (isManaged(name)) continue;
    const metaF = path.join(SRC, dir, f + '-meta.xml');
    target[name] = { body: fs.readFileSync(path.join(SRC, dir, f), 'utf8'), meta: fs.existsSync(metaF) ? readXml(metaF)[root] ?? {} : {} };
  }
}

// Lightning Pages
const flexis = {};
for (const f of ls(path.join(SRC, 'flexipages'))) {
  const name = f.replace('.flexipage-meta.xml', '');
  if (isManaged(name)) continue;
  flexis[name] = readXml(path.join(SRC, 'flexipages', f)).FlexiPage ?? {};
}

// Custom Permissions
const cperms = {};
for (const f of ls(path.join(SRC, 'customPermissions'))) {
  const name = f.replace('.customPermission-meta.xml', '');
  if (isManaged(name)) continue;
  cperms[name] = readXml(path.join(SRC, 'customPermissions', f)).CustomPermission ?? {};
}

// Quick Actions: <Objeto>.<Acao> ou <Acao> (global)
const qas = {};
for (const f of ls(path.join(SRC, 'quickActions'))) {
  const name = f.replace('.quickAction-meta.xml', '');
  if (name.split('.').some(isManaged)) continue;
  qas[name] = readXml(path.join(SRC, 'quickActions', f)).QuickAction ?? {};
}

// Approval Processes: <Objeto>.<Processo>
const aps = {};
for (const f of ls(path.join(SRC, 'approvalProcesses'))) {
  const name = f.replace('.approvalProcess-meta.xml', '');
  if (name.split('.').some(isManaged)) continue;
  aps[name] = readXml(path.join(SRC, 'approvalProcesses', f)).ApprovalProcess ?? {};
}
// nome curto (sem o objeto) -> nome completo, para achar o processo citado em Apex e flows
const apPorNome = new Map(Object.keys(aps).map((n) => [n.split('.').slice(1).join('.'), n]));

// ---------- analise de codigo ----------
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/.*$/gm, ' ');
const stripCode = (src) => stripComments(src).replace(/'(?:\\.|[^'\\])*'/g, "''");
// $Permission.X / $Permission.CustomPermission.X em visibilidade de Lightning Page ou formula de flow
const permRefs = (obj) => [...new Set([...JSON.stringify(obj).matchAll(/\$Permission\.(?:CustomPermission\.)?(\w+)/g)].map((m) => m[1]))].filter((c) => cperms[c]).sort();
const identifiers = (src) => new Set(stripCode(src).match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? []);

function analyzeApex(name, body) {
  const ids = identifiers(body);
  const lowerIds = new Set([...ids].map((i) => i.toLowerCase()));
  const usesClasses = [...lowerIds].map((i) => classNamesLower.get(i)).filter((c) => c && c !== name);
  const usesObjects = [...lowerIds].map((i) => objNamesLower.get(i)).filter(Boolean);
  const code = stripCode(body);
  const flowsCalled = [...code.matchAll(/Flow\.Interview\.(\w+)/g)].map((m) => m[1]);
  return {
    isTest: /@isTest/i.test(code),
    sharing: (code.match(/\b(with|without|inherited)\s+sharing\b/i) ?? [])[0] ?? '',
    implements: [...new Set((code.match(/implements\s+([\w.,\s<>]+?)\s*\{/i)?.[1] ?? '').split(',').map((s) => s.trim()).filter(Boolean))],
    aura: [...code.matchAll(/@AuraEnabled[^\n]*\n?\s*(?:public|global)\s+(?:static\s+)?[\w<>,.\s]+?\s+(\w+)\s*\(/gi)].map((m) => m[1]),
    invocable: [...code.matchAll(/@InvocableMethod\s*\(([^)]*)\)/gi)].map((m) => (m[1].match(/label\s*=\s*'([^']*)'/i) ?? [])[1] ?? 'sem label'),
    rest: (body.match(/@RestResource\s*\(\s*urlMapping\s*=\s*'([^']+)'/i) ?? [])[1] ?? '',
    future: /@future/i.test(code),
    callout: /\bHttpRequest\b|callout:/i.test(body),
    usesClasses: [...new Set(usesClasses)].sort(),
    usesObjects: [...new Set(usesObjects)].sort(),
    flowsCalled: [...new Set(flowsCalled)].filter((f) => flows[f]).sort(),
    pagesUsed: [...new Set([...code.matchAll(/\bPage\.(\w+)/g)].map((m) => m[1]))].filter((p) => vfPages[p]).sort(),
    // qualquer literal com o nome exato de uma custom permission (checkPermission('X') ou constante PERMISSAO = 'X')
    customPerms: [...new Set([...stripComments(body).matchAll(/'(\w+)'/g)].map((m) => m[1]))].filter((c) => cperms[c]).sort(),
  };
}

// ---------- geradores ----------
const notes = {}; // caminho relativo -> conteudo

function frontmatter(obj) {
  const lines = ['---'];
  // Toda nota diz de qual org veio (a nota de uso traz a sua propria)
  if (!('org' in obj)) obj = { ...obj, org: cfg.org };
  for (const [k, v] of Object.entries(obj)) {
    if (Array.isArray(v)) lines.push(`${k}: [${v.map(yamlStr).join(', ')}]`);
    else lines.push(`${k}: ${typeof v === 'string' ? yamlStr(v) : v}`);
  }
  lines.push('gerado_por: wallstorm-vault', '---', '');
  return lines.join('\n');
}

// Apex primeiro (para registrar referencias)
const apexInfo = {};
for (const [name, { body }] of Object.entries(classes)) apexInfo[name] = analyzeApex(name, body);
for (const [name, info] of Object.entries(apexInfo)) {
  const from = link('apex', name);
  info.usesClasses.forEach((c) => addRef('apex', c, from));
  info.usesObjects.forEach((o) => addRef('obj', o, from));
  info.flowsCalled.forEach((f) => addRef('flow', f, from));
  info.pagesUsed.forEach((p) => addRef('page', p, from));
  info.customPerms.forEach((c) => addRef('cperm', c, from));
}

// Triggers
const triggerInfo = {};
for (const [name, { body }] of Object.entries(triggers)) {
  const m = body.match(/trigger\s+\w+\s+on\s+(\w+)\s*\(([^)]*)\)/i);
  const obj = m ? objNamesLower.get(m[1].toLowerCase()) ?? m[1] : '';
  const events = m ? m[2].split(',').map((s) => s.trim()) : [];
  const a = analyzeApex(name, body);
  triggerInfo[name] = { obj, events, ...a };
  const from = link('trigger', name);
  if (objects[obj]) addRef('obj', obj, from);
  a.usesClasses.forEach((c) => addRef('apex', c, from));
}

// Flows
const FLOW_ELEMENTS = [
  'start', 'decisions', 'assignments', 'recordLookups', 'recordCreates', 'recordUpdates', 'recordDeletes',
  'actionCalls', 'subflows', 'screens', 'loops', 'waits', 'collectionProcessors', 'transforms',
  'customErrors', 'orchestratedStages', 'steps', 'apexPluginCalls',
];
const flowInfo = {};
for (const [name, fl] of Object.entries(flows)) {
  const start = fl.start ?? {};
  const objs = new Set();
  if (start.object) objs.add(start.object);
  for (const t of ['recordLookups', 'recordCreates', 'recordUpdates', 'recordDeletes', 'dynamicChoiceSets']) {
    arr(fl[t]).forEach((e) => e.object && objs.add(e.object));
  }
  const apexCalls = arr(fl.actionCalls).filter((a) => a.actionType === 'apex').map((a) => a.actionName);
  const otherActions = arr(fl.actionCalls).filter((a) => a.actionType !== 'apex').map((a) => `${a.actionType}: ${a.actionName}`);
  const subflows = arr(fl.subflows).map((s) => s.flowName);
  const counts = Object.fromEntries(FLOW_ELEMENTS.filter((t) => t !== 'start').map((t) => [t, arr(fl[t]).length]).filter(([, n]) => n));
  flowInfo[name] = {
    objs: [...objs].map((o) => objNamesLower.get(o.toLowerCase()) ?? o).sort(),
    apexCalls: [...new Set(apexCalls)].sort(),
    otherActions: [...new Set(otherActions)].sort(),
    subflows: [...new Set(subflows)].sort(),
    counts,
  };
  const from = link('flow', name);
  flowInfo[name].objs.forEach((o) => objects[o] && addRef('obj', o, from));
  flowInfo[name].apexCalls.forEach((c) => classes[c] && addRef('apex', c, from));
  flowInfo[name].subflows.forEach((s) => flows[s] && addRef('flow', s, from));
  permRefs(fl).forEach((c) => addRef('cperm', c, from));
}

// LWC
const lwcInfo = {};
for (const [name, { js, html, meta }] of Object.entries(lwcs)) {
  const apex = [...js.matchAll(/@salesforce\/apex\/(\w+)\.(\w+)/g)].map((m) => `${m[1]}.${m[2]}`);
  const schemaObjs = [...js.matchAll(/@salesforce\/schema\/(\w+)/g)].map((m) => m[1]);
  const children = [...html.matchAll(/<c-([a-z0-9-]+)/g)].map((m) => m[1].replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase()));
  const targets = arr(meta.targets?.target);
  const recordObjs = arr(meta.targetConfigs?.targetConfig).flatMap((tc) => arr(tc.objects?.object));
  lwcInfo[name] = {
    apex: [...new Set(apex)].sort(),
    objs: [...new Set([...schemaObjs, ...recordObjs].map((o) => objNamesLower.get(o.toLowerCase()) ?? o))].sort(),
    children: [...new Set(children)].filter((c) => lwcs[c]).sort(),
    targets,
    exposed: meta.isExposed === 'true',
    label: meta.masterLabel ?? '',
    description: meta.description ?? '',
  };
  const from = link('lwc', name);
  lwcInfo[name].apex.forEach((a) => classes[a.split('.')[0]] && addRef('apex', a.split('.')[0], from));
  lwcInfo[name].objs.forEach((o) => objects[o] && addRef('obj', o, from));
  lwcInfo[name].children.forEach((c) => addRef('lwc', c, from));
  lwcInfo[name].customPerms = [...new Set([...js.matchAll(/@salesforce\/customPermission\/(\w+)/g)].map((m) => m[1]))].filter((c) => cperms[c]).sort();
  lwcInfo[name].customPerms.forEach((c) => addRef('cperm', c, from));
}

// Permission sets -> refs
for (const [name, p] of Object.entries(perms)) {
  const from = link('perm', name);
  arr(p.objectPermissions).forEach((op) => objects[op.object] && addRef('obj', op.object, from));
  arr(p.classAccesses).filter((c) => c.enabled === 'true').forEach((c) => classes[c.apexClass] && addRef('apex', c.apexClass, from));
  arr(p.pageAccesses).filter((c) => c.enabled === 'true').forEach((c) => vfPages[c.apexPage] && addRef('page', c.apexPage, from));
  arr(p.customPermissions).filter((c) => c.enabled === 'true').forEach((c) => cperms[c.name] && addRef('cperm', c.name, from));
}

// Visualforce: controller, extensions, standardController e <c:componente> lidos do markup (que nao e copiado)
const vfInfo = (body) => {
  const attr = (a) => (body.match(new RegExp(`<apex:(?:page|component)\\b[^>]*\\b${a}\\s*=\\s*"([^"]*)"`, 'i')) ?? [])[1] ?? '';
  const ctrl = [attr('controller'), ...attr('extensions').split(',')].map((s) => s.trim()).filter(Boolean);
  const std = attr('standardController');
  return {
    apex: [...new Set(ctrl)].sort(),
    obj: std ? objNamesLower.get(std.toLowerCase()) ?? std : '',
    comps: [...new Set([...body.matchAll(/<c:(\w+)/gi)].map((m) => m[1]))].sort(),
    renderAs: attr('renderAs'),
  };
};
const vfPageInfo = {};
const vfCompInfo = {};
for (const [kind, src, info] of [['page', vfPages, vfPageInfo], ['vfc', vfComps, vfCompInfo]]) {
  for (const [name, { body }] of Object.entries(src)) {
    const i = (info[name] = vfInfo(body));
    const from = link(kind, name);
    i.apex.forEach((c) => classes[c] && addRef('apex', c, from));
    if (objects[i.obj]) addRef('obj', i.obj, from);
    i.comps.forEach((c) => vfComps[c] && addRef('vfc', c, from));
  }
}

// Lightning Pages: componentes (LWC locais, flows embutidos, padrao), campos de Dynamic Forms, objeto
const flexiInfo = {};
for (const [name, fp] of Object.entries(flexis)) {
  const comps = [];
  const flowsIn = [];
  const fields = [];
  const acoes = [];
  for (const region of arr(fp.flexiPageRegions)) {
    for (const it of arr(region.itemInstances)) {
      const ci = it.componentInstance;
      if (ci?.componentName) {
        comps.push(ci.componentName);
        // botoes do cabecalho (highlightsPanel): Quick Actions do objeto
        const an = arr(ci.componentInstanceProperties).find((p) => p.name === 'actionNames');
        arr(an?.valueList?.valueListItems).forEach((v) => qas[v.value] && acoes.push(v.value));
        if (ci.componentName === 'flowruntime:interview') {
          const fn = arr(ci.componentInstanceProperties).find((p) => p.name === 'flowName')?.value;
          if (fn) flowsIn.push(fn);
        }
      }
      if (it.fieldInstance?.fieldItem) fields.push(String(it.fieldInstance.fieldItem).replace(/^Record\./, ''));
    }
  }
  const obj = fp.sobjectType ? objNamesLower.get(String(fp.sobjectType).toLowerCase()) ?? fp.sobjectType : '';
  const lwcUsed = [...new Set(comps.map((c) => c.replace(/^c:/, '')).filter((c) => lwcs[c]))].sort();
  flexiInfo[name] = {
    obj,
    lwcUsed,
    outros: [...new Set(comps.filter((c) => !lwcs[c.replace(/^c:/, '')]))].sort(),
    flows: [...new Set(flowsIn)].sort(),
    fields: [...new Set(fields)].sort(),
    customPerms: permRefs(fp),
    acoes: [...new Set(acoes)].sort(),
  };
  const from = link('flexi', name);
  flexiInfo[name].customPerms.forEach((c) => addRef('cperm', c, from));
  if (objects[obj]) addRef('obj', obj, from);
  lwcUsed.forEach((c) => addRef('lwc', c, from));
  flexiInfo[name].flows.forEach((f) => flows[f] && addRef('flow', f, from));
  flexiInfo[name].acoes.forEach((a) => addRef('qa', a, from));
}

// Quick Actions: o que executam (flow, LWC, Aura) e em que objeto
const qaInfo = {};
for (const [name, q] of Object.entries(qas)) {
  const pai = name.includes('.') ? name.split('.')[0] : '';
  const objPai = pai ? objNamesLower.get(pai.toLowerCase()) ?? pai : '';
  const alvo = q.targetObject ? objNamesLower.get(String(q.targetObject).toLowerCase()) ?? q.targetObject : '';
  const campos = arr(q.quickActionLayout?.quickActionLayoutColumns)
    .flatMap((c) => arr(c.quickActionLayoutItems))
    .filter((i) => i.field)
    .map((i) => ({ campo: i.field, modo: i.uiBehavior ?? '' }));
  const fixos = arr(q.fieldOverrides).map((o) => ({ campo: o.field, valor: o.formula ?? o.literalValue ?? '' }));
  qaInfo[name] = { objPai, alvo, campos, fixos, flow: q.flowDefinition ?? '', lwc: q.lightningWebComponent ?? '', aura: q.lightningComponent ?? '' };
  const from = link('qa', name);
  for (const o of new Set([objPai, alvo])) if (objects[o]) addRef('obj', o, from);
  if (flows[qaInfo[name].flow]) addRef('flow', qaInfo[name].flow, from);
  if (lwcs[qaInfo[name].lwc]) addRef('lwc', qaInfo[name].lwc, from);
}

// Approval Processes: objeto e quem chama (Apex com o nome do processo, flow com acao de envio)
for (const name of Object.keys(aps)) {
  const obj = objNamesLower.get(name.split('.')[0].toLowerCase()) ?? name.split('.')[0];
  if (objects[obj]) addRef('obj', obj, link('ap', name));
}
for (const [cls, { body }] of Object.entries(classes)) {
  for (const m of stripComments(body).matchAll(/'(\w+)'/g)) if (apPorNome.has(m[1])) addRef('ap', apPorNome.get(m[1]), link('apex', cls));
}
for (const [fname, fl] of Object.entries(flows)) {
  for (const a of arr(fl.actionCalls).filter((x) => x.actionType === 'submit')) {
    for (const p of arr(a.inputParameters)) {
      const v = p.value?.stringValue;
      if (v && apPorNome.has(v)) addRef('ap', apPorNome.get(v), link('flow', fname));
    }
  }
}

const refSection = (kind, name) => {
  const set = refBy[`${kind}:${name}`];
  if (!set?.size) return '## Referenciado por\n\n_Nenhuma referencia encontrada nos metadados extraidos._\n';
  return '## Referenciado por\n\n' + [...set].sort().map((l) => `- ${l}`).join('\n') + '\n';
};
const listOrNone = (items) => (items.length ? items.map((i) => `- ${i}`).join('\n') : '_Nenhum._');

// ---- notas de objeto
for (const [o, { meta, fields, rts, vrs }] of Object.entries(objects)) {
  const custom = /__(c|mdt|e)$/.test(o);
  const kind = o.endsWith('__mdt') ? 'Custom Metadata' : o.endsWith('__e') ? 'Platform Event' : custom ? 'Custom Object' : 'Standard Object';
  const lookups = new Set();
  const relType = new Map();
  const rows = fields
    .sort((a, b) => a.fullName.localeCompare(b.fullName))
    .map((f) => {
      const refs = arr(f.referenceTo);
      refs.forEach((r) => objects[r] && lookups.add(r) && relType.set(r, f.type === 'MasterDetail' ? 'master-detail' : relType.get(r) ?? 'lookup'));
      const refTxt = refs.map((r) => (objects[r] ? tlink('obj', r) : r)).join(', ');
      let extra = '';
      if (f.formula) extra = `formula`;
      const vals = arr(f.valueSet?.valueSetDefinition?.value).map((v) => v.fullName);
      if (vals.length) extra = vals.slice(0, cfg.picklistMaxValores).join(', ') + (vals.length > cfg.picklistMaxValores ? ` (+${vals.length - cfg.picklistMaxValores})` : '');
      else if (f.valueSet?.valueSetName) extra = `GVS: ${f.valueSet.valueSetName}`;
      return `| \`${f.fullName}\` | ${esc(f.label)} | ${esc(f.type ?? '')} | ${refTxt} | ${f.required === 'true' ? 'sim' : ''} | ${esc(extra)} | ${esc(f.description ?? f.inlineHelpText ?? '')} |`;
    });
  lookups.forEach((r) => r !== o && addRef('obj', r, link('obj', o)));
  const fm = frontmatter({
    tipo: 'objeto',
    api_name: o,
    label: meta.label ?? o,
    categoria: kind,
    campos: fields.length,
    relaciona_com: [...lookups].filter((r) => r !== o).sort(),
    tags: ['org/objeto'],
    ...(uso?.objetos?.[o]?.nivel
      ? {
          uso: uso.objetos[o].nivel,
          uso_criados_90d: uso.objetos[o].criados90 ?? 0,
          uso_criados_30d: uso.objetos[o].criados30 ?? 0,
          uso_alterados_30d: uso.objetos[o].alterados30 ?? 0,
          ...(uso.objetos[o].total != null ? { uso_registros: uso.objetos[o].total } : {}),
          uso_ultima_alteracao: uso.objetos[o].ultima ?? '',
          uso_data: uso.geradoEm,
        }
      : {}),
  });
  const u = uso?.objetos?.[o];
  const linhaUso = u?.nivel
    ? `**Uso em produção:** ${pilula(u.nivel)}` +
      (u.existe === false
        ? ' (objeto não existe em produção)'
        : ` · ${num(u.criados90)} criados em 90 dias · ${num(u.alterados30)} alterados em 30 dias` +
          (u.total != null ? ` · ${num(u.total)} registros` : '') +
          (u.ultima ? ` · última alteração ${u.ultima}` : '')) +
      ` · [[Org/Uso da Org|ver ranking]]\n\n`
    : '';
  const mermaid = lookups.size
    ? '```mermaid\nerDiagram\n' + [...lookups].filter((r) => r !== o).map((r) => `  ${r} ||--o{ ${o} : ${relType.get(r) ?? 'lookup'}`).join('\n') + '\n```\n'
    : '';
  notes[`${DIRS.obj}/${noteName('obj', o)}.md`] =
    fm +
    `# ${esc(meta.label ?? o)} (\`${o}\`)\n\n` +
    `**Categoria:** ${kind}` + (meta.sharingModel ? ` · **Sharing:** ${meta.sharingModel}` : '') + '\n\n' +
    linhaUso +
    (meta.description ? `> ${esc(meta.description)}\n\n` : '') +
    (mermaid ? `## Relacionamentos\n\n${mermaid}\n` : '') +
    `## Campos (${fields.length})\n\n| API | Label | Tipo | Referencia | Obrig. | Valores / Detalhe | Descricao |\n|---|---|---|---|---|---|---|\n${rows.join('\n')}\n\n` +
    `## Record Types (${rts.length})\n\n${listOrNone(rts.map((r) => `\`${r.fullName}\` - ${esc(r.label)}${r.active === 'false' ? ' (inativo)' : ''}`))}\n\n` +
    `## Validation Rules (${vrs.length})\n\n${listOrNone(vrs.map((v) => `\`${v.fullName}\`${v.active === 'false' ? ' (inativa)' : ''}: ${esc(v.errorMessage)}`))}\n\n` +
    (cofreObjetos.has(o.toLowerCase()) ? `## No cofre\n\n- [[Objetos/${cofreObjetos.get(o.toLowerCase())}|Nota manual de ${o}]]\n\n` : '') +
    refSection('obj', o);
}

// ---- notas de flow
const nodeId = (s) => 'n_' + String(s).replace(/[^A-Za-z0-9_]/g, '_');
function flowMermaid(fl) {
  const nodes = new Map();
  const edges = [];
  const shape = { decisions: ['{', '}'], start: ['([', '])'], loops: ['[[', ']]'], screens: ['[/', '/]'], subflows: ['[[', ']]'] };
  for (const t of FLOW_ELEMENTS) {
    for (const el of arr(fl[t])) {
      const name = t === 'start' ? '__start' : el.name;
      if (!name) continue;
      const label = t === 'start' ? 'Inicio' : `${t.replace(/s$/, '')}: ${el.label ?? el.name}`;
      const [a, b] = shape[t] ?? ['[', ']'];
      nodes.set(name, `${nodeId(name)}${a}"${mermaidLabel(label)}"${b}`);
      const walk = (obj, edgeLabel) => {
        if (!obj || typeof obj !== 'object') return;
        for (const [k, v] of Object.entries(obj)) {
          for (const item of arr(v)) {
            if (item && typeof item === 'object' && item.targetReference && /onnector$/.test(k)) {
              const lbl = k === 'faultConnector' ? 'erro' : k === 'defaultConnector' ? el.defaultConnectorLabel ?? 'padrao' : k === 'noMoreValuesConnector' ? 'fim' : k === 'nextValueConnector' ? 'proximo' : edgeLabel;
              edges.push([name, item.targetReference, lbl]);
            } else if (item && typeof item === 'object' && k !== 'targetReference') {
              walk(item, k === 'rules' || k === 'scheduledPaths' ? item.label ?? edgeLabel : edgeLabel);
            }
          }
        }
      };
      walk(el, '');
    }
  }
  if (fl.startElementReference) {
    nodes.set('__start', `${nodeId('__start')}(["Inicio"])`);
    edges.push(['__start', fl.startElementReference, '']);
  }
  if (nodes.size > cfg.mermaidMaxNos || nodes.size < 2) return '';
  const lines = ['```mermaid', 'flowchart TD', ...[...nodes.values()].map((n) => '  ' + n)];
  for (const [a, b, l] of edges) {
    if (!nodes.has(b)) continue;
    lines.push(`  ${nodeId(a)} -->${l ? `|"${mermaidLabel(l)}"|` : ''} ${nodeId(b)}`);
  }
  lines.push('```');
  return lines.join('\n') + '\n';
}

for (const [name, fl] of Object.entries(flows)) {
  const i = flowInfo[name];
  const start = fl.start ?? {};
  const trigger = start.triggerType ? `${start.triggerType}${start.recordTriggerType ? ` (${start.recordTriggerType})` : ''}` : '';
  const fm = frontmatter({
    tipo: 'flow',
    api_name: name,
    label: fl.label ?? name,
    process_type: fl.processType ?? '',
    status: fl.status ?? '',
    gatilho: trigger,
    objetos: i.objs,
    tags: ['org/flow'],
  });
  const diagram = flowMermaid(fl);
  notes[`${DIRS.flow}/${name}.md`] =
    fm +
    `# ${esc(fl.label ?? name)}\n\n` +
    `**Tipo:** ${fl.processType ?? '-'} · **Status:** ${fl.status ?? '-'} · **API:** ${fl.apiVersion ?? '-'}` +
    (trigger ? ` · **Gatilho:** ${trigger}` : '') + (start.object ? ` · **Objeto:** ${objects[start.object] ? link('obj', start.object) : start.object}` : '') + '\n\n' +
    (fl.description ? `> ${esc(fl.description)}\n\n` : '') +
    `## Objetos usados\n\n${listOrNone(i.objs.map((o) => (objects[o] ? link('obj', o) : `\`${o}\``)))}\n\n` +
    `## Apex chamado\n\n${listOrNone(i.apexCalls.map((c) => (classes[c] ? link('apex', c) : `\`${c}\``)))}\n\n` +
    `## Subflows\n\n${listOrNone(i.subflows.map((s) => (flows[s] ? link('flow', s) : `\`${s}\``)))}\n\n` +
    (i.otherActions.length ? `## Outras acoes\n\n${listOrNone(i.otherActions.map((a) => `\`${a}\``))}\n\n` : '') +
    `## Elementos\n\n${listOrNone(Object.entries(i.counts).map(([k, v]) => `${k}: ${v}`))}\n\n` +
    (diagram ? `## Diagrama\n\n${diagram}\n` : `## Diagrama\n\n_Omitido (flow grande demais ou sem conectores)._\n\n`) +
    refSection('flow', name);
}

// ---- notas de Apex
for (const [name, { meta }] of Object.entries(classes)) {
  const i = apexInfo[name];
  const fm = frontmatter({
    tipo: 'apex',
    api_name: name,
    teste: i.isTest,
    api_version: meta.apiVersion ?? '',
    objetos: i.usesObjects,
    tags: ['org/apex'],
  });
  const caracteristicas = [
    i.sharing && `Sharing: \`${i.sharing}\``,
    i.implements.length && `Implementa: ${i.implements.map((x) => `\`${x}\``).join(', ')}`,
    i.rest && `REST: \`${i.rest}\``,
    i.future && 'Usa `@future`',
    i.callout && 'Faz callout HTTP',
    i.invocable.length && `Invocable: ${i.invocable.join(', ')}`,
  ].filter(Boolean);
  notes[`${DIRS.apex}/${name}.md`] =
    fm +
    `# ${name}${i.isTest ? ' (teste)' : ''}\n\n` +
    `**API:** ${meta.apiVersion ?? '-'} · **Status:** ${meta.status ?? '-'}\n\n` +
    `## Caracteristicas\n\n${listOrNone(caracteristicas)}\n\n` +
    (i.aura.length ? `## Metodos @AuraEnabled\n\n${listOrNone(i.aura.map((m) => `\`${m}\``))}\n\n` : '') +
    `## Objetos usados\n\n${listOrNone(i.usesObjects.map((o) => link('obj', o)))}\n\n` +
    `## Classes usadas\n\n${listOrNone(i.usesClasses.map((c) => link('apex', c)))}\n\n` +
    (i.flowsCalled.length ? `## Flows chamados\n\n${listOrNone(i.flowsCalled.map((f) => link('flow', f)))}\n\n` : '') +
    (i.pagesUsed.length ? `## Paginas Visualforce usadas\n\n${listOrNone(i.pagesUsed.map((p) => link('page', p)))}\n\n` : '') +
    (i.customPerms.length ? `## Custom Permissions verificadas\n\n${listOrNone(i.customPerms.map((c) => link('cperm', c)))}\n\n` : '') +
    refSection('apex', name);
}

// ---- notas de trigger
for (const [name, i] of Object.entries(triggerInfo)) {
  const fm = frontmatter({ tipo: 'trigger', api_name: name, objeto: i.obj, eventos: i.events, tags: ['org/trigger'] });
  notes[`${DIRS.trigger}/${name}.md`] =
    fm +
    `# ${name}\n\n**Objeto:** ${objects[i.obj] ? link('obj', i.obj) : `\`${i.obj}\``} · **Eventos:** ${i.events.join(', ')}\n\n` +
    `## Classes usadas\n\n${listOrNone(i.usesClasses.map((c) => link('apex', c)))}\n`;
}

// ---- notas de LWC
for (const [name, i] of Object.entries(lwcInfo)) {
  const fm = frontmatter({ tipo: 'lwc', api_name: name, exposto: i.exposed, targets: i.targets, objetos: i.objs, tags: ['org/lwc'] });
  notes[`${DIRS.lwc}/${name}.md`] =
    fm +
    `# ${esc(i.label || name)}\n\n**Exposto:** ${i.exposed ? 'sim' : 'nao'}` + (i.targets.length ? ` · **Targets:** ${i.targets.join(', ')}` : '') + '\n\n' +
    (i.description ? `> ${esc(i.description)}\n\n` : '') +
    `## Apex chamado\n\n${listOrNone(i.apex.map((a) => (classes[a.split('.')[0]] ? `${link('apex', a.split('.')[0])} \`${a.split('.')[1]}\`` : `\`${a}\``)))}\n\n` +
    `## Objetos usados\n\n${listOrNone(i.objs.map((o) => (objects[o] ? link('obj', o) : `\`${o}\``)))}\n\n` +
    `## Componentes filhos\n\n${listOrNone(i.children.map((c) => link('lwc', c)))}\n\n` +
    (i.customPerms.length ? `## Custom Permissions verificadas\n\n${listOrNone(i.customPerms.map((c) => link('cperm', c)))}\n\n` : '') +
    refSection('lwc', name);
}

// ---- notas de permission set
for (const [name, p] of Object.entries(perms)) {
  const objPerms = arr(p.objectPermissions).filter((op) => !isManaged(op.object));
  const flag = (v) => (v === 'true' ? 'x' : '');
  const rows = objPerms
    .sort((a, b) => a.object.localeCompare(b.object))
    .map((op) => `| ${objects[op.object] ? tlink('obj', op.object) : op.object} | ${flag(op.allowRead)} | ${flag(op.allowCreate)} | ${flag(op.allowEdit)} | ${flag(op.allowDelete)} | ${flag(op.viewAllRecords)} | ${flag(op.modifyAllRecords)} |`);
  const cls = arr(p.classAccesses).filter((c) => c.enabled === 'true').map((c) => c.apexClass);
  const userPerms = arr(p.userPermissions).filter((u) => u.enabled === 'true').map((u) => u.name);
  const fm = frontmatter({ tipo: 'permission_set', api_name: name, label: p.label ?? name, objetos: objPerms.map((o) => o.object), tags: ['org/permset'] });
  notes[`${DIRS.perm}/${name}.md`] =
    fm +
    `# ${esc(p.label ?? name)}\n\n` + (p.description ? `> ${esc(p.description)}\n\n` : '') +
    `## Objetos (${objPerms.length})\n\n` + (rows.length ? `| Objeto | R | C | E | D | View All | Modify All |\n|---|---|---|---|---|---|---|\n${rows.join('\n')}\n\n` : '_Nenhum._\n\n') +
    `## Classes Apex (${cls.length})\n\n${listOrNone(cls.map((c) => (classes[c] ? link('apex', c) : `\`${c}\``)))}\n\n` +
    `## Permissoes de sistema (${userPerms.length})\n\n${listOrNone(userPerms.map((u) => `\`${u}\``))}\n\n` +
    (() => {
      const cp = arr(p.customPermissions).filter((c) => c.enabled === 'true').map((c) => c.name);
      return cp.length ? `## Custom Permissions (${cp.length})\n\n${listOrNone(cp.map((c) => (cperms[c] ? link('cperm', c) : `\`${c}\``)))}\n\n` : '';
    })() +
    `**Permissoes de campo:** ${arr(p.fieldPermissions).length}\n`;
}

// ---- notas de Visualforce
for (const [kind, src, info, tipo] of [['page', vfPages, vfPageInfo, 'visualforce_page'], ['vfc', vfComps, vfCompInfo, 'visualforce_component']]) {
  for (const [name, { meta }] of Object.entries(src)) {
    const i = info[name];
    const fm = frontmatter({ tipo, api_name: name, label: meta.label ?? meta.masterLabel ?? name, objeto: i.obj, apex: i.apex, tags: [`org/${kind === 'page' ? 'vfpage' : 'vfcomponent'}`] });
    notes[`${DIRS[kind]}/${name}.md`] =
      fm +
      `# ${esc(meta.label ?? meta.masterLabel ?? name)}${kind === 'vfc' ? ' (componente)' : ''}\n\n` +
      `**API:** ${meta.apiVersion ?? '-'}` + (i.renderAs ? ` · **Render:** ${i.renderAs}` : '') +
      (i.obj ? ` · **Standard controller:** ${objects[i.obj] ? link('obj', i.obj) : `\`${i.obj}\``}` : '') + '\n\n' +
      (meta.description ? `> ${esc(meta.description)}\n\n` : '') +
      `## Controller / extensions\n\n${listOrNone(i.apex.map((c) => (classes[c] ? link('apex', c) : `\`${c}\``)))}\n\n` +
      `## Componentes VF usados\n\n${listOrNone(i.comps.map((c) => (vfComps[c] ? link('vfc', c) : `\`${c}\``)))}\n\n` +
      refSection(kind, name);
  }
}

// ---- notas de Lightning Page
for (const [name, fp] of Object.entries(flexis)) {
  const i = flexiInfo[name];
  const fm = frontmatter({ tipo: 'lightning_page', api_name: name, label: fp.masterLabel ?? name, page_type: fp.type ?? '', objeto: i.obj, lwc: i.lwcUsed, tags: ['org/lightningpage'] });
  notes[`${DIRS.flexi}/${name}.md`] =
    fm +
    `# ${esc(fp.masterLabel ?? name)}\n\n` +
    `**Tipo:** ${fp.type ?? '-'}` + (i.obj ? ` · **Objeto:** ${objects[i.obj] ? link('obj', i.obj) : `\`${i.obj}\``}` : '') +
    (fp.template?.name ? ` · **Template:** \`${fp.template.name}\`` : '') + '\n\n' +
    (fp.description ? `> ${esc(fp.description)}\n\n` : '') +
    `## LWC da org (${i.lwcUsed.length})\n\n${listOrNone(i.lwcUsed.map((c) => link('lwc', c)))}\n\n` +
    (i.flows.length ? `## Flows embutidos\n\n${listOrNone(i.flows.map((f) => (flows[f] ? link('flow', f) : `\`${f}\``)))}\n\n` : '') +
    `## Outros componentes (${i.outros.length})\n\n${listOrNone(i.outros.map((c) => `\`${c}\``))}\n\n` +
    (i.customPerms.length ? `## Visibilidade por Custom Permission\n\n${listOrNone(i.customPerms.map((c) => link('cperm', c)))}\n\n` : '') +
    (i.acoes.length ? `## Quick Actions no cabeçalho (${i.acoes.length})\n\n${listOrNone(i.acoes.map((a) => link('qa', a, qas[a].label ?? a)))}\n\n` : '') +
    (i.fields.length ? `## Campos no Dynamic Forms (${i.fields.length})\n\n${i.fields.map((f) => `\`${f}\``).join(', ')}\n\n` : '') +
    refSection('flexi', name);
}

// ---- notas de Custom Permission
for (const [name, c] of Object.entries(cperms)) {
  const fm = frontmatter({ tipo: 'custom_permission', api_name: name, label: c.label ?? name, tags: ['org/custompermission'] });
  notes[`${DIRS.cperm}/${name}.md`] =
    fm +
    `# ${esc(c.label ?? name)}\n\n` +
    (c.description ? `> ${esc(c.description)}\n\n` : '') +
    `**Licenciada:** ${c.isLicensed === 'true' ? 'sim' : 'nao'}\n\n` +
    refSection('cperm', name);
}

// ---- notas de Quick Action
const objLink = (o) => (objects[o] ? link('obj', o) : `\`${o}\``);
for (const [name, q] of Object.entries(qas)) {
  const i = qaInfo[name];
  const fm = frontmatter({ tipo: 'quick_action', api_name: name, label: q.label ?? name, action_type: q.type ?? '', objeto: i.objPai || 'global', tags: ['org/quickaction'] });
  const executa = [
    i.flow && `Flow ${flows[i.flow] ? link('flow', i.flow) : `\`${i.flow}\``}`,
    i.lwc && `LWC ${lwcs[i.lwc] ? link('lwc', i.lwc) : `\`${i.lwc}\``}`,
    i.aura && `Aura \`${i.aura}\``,
  ].filter(Boolean);
  notes[`${DIRS.qa}/${name}.md`] =
    fm +
    `# ${esc(q.label ?? name)}\n\n` +
    `**Tipo:** ${q.type ?? '-'}` +
    ` · **Objeto:** ${i.objPai ? objLink(i.objPai) : 'global'}` +
    (i.alvo && i.alvo !== i.objPai ? ` · **Cria/edita:** ${objLink(i.alvo)}` : '') +
    (q.actionSubtype ? ` · **Subtipo:** ${q.actionSubtype}` : '') + '\n\n' +
    (q.description ? `> ${esc(q.description)}\n\n` : '') +
    (executa.length ? `## Executa\n\n${listOrNone(executa)}\n\n` : '') +
    (i.campos.length ? `## Campos no formulário (${i.campos.length})\n\n${i.campos.map((c) => `\`${c.campo}\`${c.modo === 'Required' ? ' (obrigatório)' : c.modo === 'Readonly' ? ' (só leitura)' : ''}`).join(', ')}\n\n` : '') +
    (i.fixos.length ? `## Valores preenchidos pela ação\n\n${listOrNone(i.fixos.map((f) => `\`${f.campo}\` = \`${code(f.valor)}\``))}\n\n` : '') +
    refSection('qa', name);
}

// ---- notas de Approval Process
// Aprovador ou remetente do tipo "user" aparece sem nome nem e-mail: so metadados vao para o cofre.
const quem = (tipo, nome) =>
  ({
    user: 'usuário específico',
    queue: `fila \`${nome}\``,
    role: `papel \`${nome}\``,
    roleSubordinates: `papel \`${nome}\` e subordinados`,
    roleSubordinatesInternal: `papel \`${nome}\` e subordinados internos`,
    group: `grupo \`${nome}\``,
    relatedUserField: `usuário do campo \`${nome}\``,
    userHierarchyField: `gestor (campo \`${nome}\`)`,
    adhoc: 'escolhido por quem envia',
    owner: 'proprietário do registro',
    creator: 'criador do registro',
    allInternalUsers: 'todos os usuários internos',
  })[tipo] ?? `${tipo}${nome ? ` \`${nome}\`` : ''}`;
const criterios = (ec) => {
  if (!ec) return '';
  if (ec.formula) return fence(ec.formula);
  const itens = arr(ec.criteriaItems).map((c, n) => `${n + 1}. \`${c.field}\` ${c.operation} \`${code(c.value ?? c.valueField ?? '')}\``);
  return itens.join('\n') + (ec.booleanFilter ? `\n\nLógica: \`${ec.booleanFilter}\`` : '');
};
const acoesAp = (bloco) => arr(bloco?.action).map((a) => `\`${a.name}\` (${a.type})`);
for (const [name, a] of Object.entries(aps)) {
  const obj = objNamesLower.get(name.split('.')[0].toLowerCase()) ?? name.split('.')[0];
  const passos = arr(a.approvalStep);
  const fm = frontmatter({ tipo: 'approval_process', api_name: name, label: a.label ?? name, objeto: obj, ativo: a.active === 'true', passos: passos.length, tags: ['org/approvalprocess'] });
  const secAcoes = [
    ['Ao enviar', a.initialSubmissionActions],
    ['Ao aprovar (final)', a.finalApprovalActions],
    ['Ao reprovar (final)', a.finalRejectionActions],
    ['Ao recolher', a.recallActions],
  ]
    .map(([t, b]) => [t, acoesAp(b)])
    .filter(([, l]) => l.length)
    .map(([t, l]) => `**${t}:** ${l.join(', ')}`)
    .join('\n\n');
  notes[`${DIRS.ap}/${name}.md`] =
    fm +
    `# ${esc(a.label ?? name)}\n\n` +
    `**Objeto:** ${objLink(obj)} · **Ativo:** ${a.active === 'true' ? 'sim' : 'não'} · **Ordem:** ${a.processOrder ?? '-'} · **Passos:** ${passos.length}` +
    ` · **Recolher:** ${a.allowRecall === 'true' ? 'sim' : 'não'} · **Bloqueia na aprovação:** ${a.finalApprovalRecordLock === 'true' ? 'sim' : 'não'}\n\n` +
    (a.description ? `> ${esc(a.description)}\n\n` : '') +
    `## Quando entra\n\n${criterios(a.entryCriteria) || '_Todos os registros enviados._'}\n\n` +
    `## Quem pode enviar\n\n${listOrNone([...new Set(arr(a.allowedSubmitters).map((s) => quem(s.type, s.submitter)))])}\n\n` +
    `## Passos\n\n` +
    (passos.length
      ? passos
          .map((p, n) => {
            const hier = a.nextAutomatedApprover?.userHierarchyField ?? 'Manager';
            const aprov = arr(p.assignedApprover?.approver).map((x) => quem(x.type, x.name ?? (x.type === 'userHierarchyField' ? hier : '')));
            const mult = p.assignedApprover?.whenMultipleApprovers;
            return (
              `### ${n + 1}. ${esc(p.label ?? p.name)}\n\n` +
              `**Aprovador:** ${aprov.length ? [...new Set(aprov)].join(', ') : quem('userHierarchyField', hier)}` +
              (mult ? ` · **Vários aprovadores:** ${mult === 'Unanimous' ? 'todos' : 'o primeiro que responder'}` : '') +
              (p.allowDelegate === 'true' ? ' · pode delegar' : '') +
              (p.rejectBehavior?.type ? ` · **Se reprovar:** ${p.rejectBehavior.type === 'BackToPrevious' ? 'volta ao passo anterior' : 'reprova o processo'}` : '') +
              '\n\n' +
              (p.entryCriteria ? `Entra no passo quando:\n\n${criterios(p.entryCriteria)}\n\n` : '') +
              (acoesAp(p.approvalActions).length ? `Ao aprovar o passo: ${acoesAp(p.approvalActions).join(', ')}\n\n` : '') +
              (acoesAp(p.rejectionActions).length ? `Ao reprovar o passo: ${acoesAp(p.rejectionActions).join(', ')}\n\n` : '')
            );
          })
          .join('')
      : '_Nenhum._\n\n') +
    (secAcoes ? `## Ações automáticas\n\n${secAcoes}\n\n` : '') +
    (arr(a.approvalPageFields?.field).length ? `## Campos na tela de aprovação\n\n${arr(a.approvalPageFields.field).map((f) => `\`${f}\``).join(', ')}\n\n` : '') +
    refSection('ap', name);
}

// ---- indices
const now = new Date();
const stamp = now.toISOString().slice(0, 16).replace('T', ' ');
const indexOf = (kind, title, names, describe) => {
  notes[`${DIRS[kind]}/_${DIRS[kind]}.md`] =
    frontmatter({ tipo: 'indice', tags: ['org/indice'] }) +
    `# ${title} (${names.length})\n\n` + names.sort().map((n) => `- ${link(kind, n)}${describe ? ' ' + describe(n) : ''}`).join('\n') + '\n';
};
indexOf('obj', 'Objetos', Object.keys(objects), (o) => `- ${esc(objects[o].meta.label ?? '')}`);
indexOf('flow', 'Flows', Object.keys(flows), (f) => `- ${esc(flows[f].processType ?? '')} ${flows[f].status === 'Active' ? '' : `(${flows[f].status ?? ''})`}`);
indexOf('apex', 'Classes Apex', Object.keys(classes), (c) => (apexInfo[c].isTest ? '(teste)' : ''));
indexOf('trigger', 'Triggers', Object.keys(triggers), (t) => `- ${triggerInfo[t].obj}`);
indexOf('lwc', 'Lightning Web Components', Object.keys(lwcs));
indexOf('perm', 'Permission Sets', Object.keys(perms));
indexOf('page', 'Paginas Visualforce', Object.keys(vfPages), (p) => (vfPageInfo[p].obj ? `- ${vfPageInfo[p].obj}` : ''));
indexOf('vfc', 'Componentes Visualforce', Object.keys(vfComps));
indexOf('flexi', 'Lightning Pages', Object.keys(flexis), (f) => `- ${esc(flexis[f].type ?? '')}${flexiInfo[f].obj ? ' ' + flexiInfo[f].obj : ''}`);
indexOf('cperm', 'Custom Permissions', Object.keys(cperms), (c) => `- ${esc(cperms[c].label ?? '')}`);
indexOf('qa', 'Quick Actions', Object.keys(qas), (q) => `- ${esc(qas[q].label ?? '')} (${esc(qas[q].type ?? '')})`);
indexOf('ap', 'Approval Processes', Object.keys(aps), (a) => `- ${esc(aps[a].label ?? '')}${aps[a].active === 'true' ? '' : ' (inativo)'}`);
if (uso) {
  const objs = Object.entries(uso.objetos)
    .filter(([o, v]) => v.nivel && objects[o])
    .sort((a, b) => (b[1].criados90 ?? -1) - (a[1].criados90 ?? -1) || (b[1].alterados30 ?? 0) - (a[1].alterados30 ?? 0));
  const contar = (lista) => {
    const c = {};
    for (const x of lista) c[x.nivel] = (c[x.nivel] ?? 0) + 1;
    return Object.entries(c).map(([k, n]) => `${pilula(k)} ${n}`).join(' ');
  };
  const pessoas = uso.usuarios.filter((x) => !x.integracao).sort((a, b) => b.criados30 - a.criados30 || b.logins30 - a.logins30);
  const integ = uso.usuarios.filter((x) => x.integracao);
  const cabUsuario = '| Usuário | Perfil | Uso | Último login | Logins 30 dias | Criados 30 dias | Onde mais cria |\n|---|---|---|---|---|---|---|\n';
  const linhaUsuario = (x) =>
    `| ${esc(x.nome)} | ${esc(x.perfil)} | ${pilula(x.nivel)} | ${x.ultimoLogin ?? 'nunca'} | ${num(x.logins30)} | ${num(x.criados30)} | ` +
    `${x.objetos.map((o) => (objects[o] ? tlink('obj', o) : o)).join(', ')} |`;
  notes['Uso da Org.md'] =
    frontmatter({ tipo: 'indice', org: uso.org, data: uso.geradoEm, tags: ['org/uso'] }) +
    `# Uso da Org\n\n` +
    `Movimento em **produção** (${uso.org}), medido em ${uso.geradoEm}. A lista de objetos é a mesma das notas (${cfg.org}).\n\n` +
    `## Objetos\n\n` +
    `O nível vem dos registros **criados** em 90 dias: muito usado a partir de 3.000 (cerca de 1.000 por mês), bastante a partir de 300, pouco com pelo menos 1. ` +
    `"Só atualizações" é objeto sem registro novo que algo ainda altera (em geral integração). "Alterados" inclui o que as integrações regravam.\n\n` +
    `${contar(objs.map(([, v]) => v))}\n\n` +
    `| Objeto | Uso | Criados 90 dias | Criados 30 dias | Alterados 30 dias | Registros | Última alteração |\n|---|---|---|---|---|---|---|\n` +
    objs
      .map(([o, v]) => `| ${tlink('obj', o)} | ${pilula(v.nivel)} | ${num(v.criados90)} | ${num(v.criados30)} | ${num(v.alterados30)} | ${num(v.total)} | ${v.ultima ?? '-'} |`)
      .join('\n') +
    `\n\n## Usuários\n\n` +
    `Usuários ativos do tipo padrão. Inativo: sem login há mais de 30 dias. Ocasional: último login há mais de 7 dias ou menos de 10 logins no mês. ` +
    `Muito ativo: criou 1.000 registros ou mais em 30 dias, contando só os objetos acima` +
    (uso.foraDaContaDeUsuario?.length
      ? `, menos ${uso.foraDaContaDeUsuario.map((o) => (objects[o] ? tlink('obj', o) : o)).join(', ')} (filhos criados por automação; conta só o registro mestre)`
      : '') +
    `.\n\n` +
    `${contar(pessoas)}\n\n` +
    cabUsuario +
    pessoas.map(linhaUsuario).join('\n') +
    (integ.length
      ? `\n\n## Contas de integração\n\nPerfis de integração ou API: entram e criam muito, mas não são pessoas usando a org.\n\n` +
        cabUsuario +
        integ.map(linhaUsuario).join('\n')
      : '') +
    '\n';
}
notes['_Org.md'] =
  frontmatter({ tipo: 'indice', org: cfg.org, tags: ['org/indice'] }) +
  `# Org ${cfg.org}\n\n> Pasta gerada automaticamente pelo WallStorm Vault. **Nao editar a mao** - suas notas vao em \`Ideias/\`.\n\n` +
  `Ultima sincronizacao: ${stamp} UTC · [[Changelog]]` + (uso ? ` · [[Org/Uso da Org|Uso em produção]]` : '') + `\n\n` +
  `| Tipo | Qtde |\n|---|---|\n` +
  `| [[Org/${DIRS.obj}/_${DIRS.obj}\\|Objetos]] | ${Object.keys(objects).length} |\n` +
  `| [[Org/${DIRS.flow}/_${DIRS.flow}\\|Flows]] | ${Object.keys(flows).length} |\n` +
  `| [[Org/${DIRS.apex}/_${DIRS.apex}\\|Classes Apex]] | ${Object.keys(classes).length} |\n` +
  `| [[Org/${DIRS.trigger}/_${DIRS.trigger}\\|Triggers]] | ${Object.keys(triggers).length} |\n` +
  `| [[Org/${DIRS.lwc}/_${DIRS.lwc}\\|LWC]] | ${Object.keys(lwcs).length} |\n` +
  `| [[Org/${DIRS.perm}/_${DIRS.perm}\\|Permission Sets]] | ${Object.keys(perms).length} |\n` +
  `| [[Org/${DIRS.cperm}/_${DIRS.cperm}\\|Custom Permissions]] | ${Object.keys(cperms).length} |\n` +
  `| [[Org/${DIRS.flexi}/_${DIRS.flexi}\\|Lightning Pages]] | ${Object.keys(flexis).length} |\n` +
  `| [[Org/${DIRS.qa}/_${DIRS.qa}\\|Quick Actions]] | ${Object.keys(qas).length} |\n` +
  `| [[Org/${DIRS.ap}/_${DIRS.ap}\\|Approval Processes]] | ${Object.keys(aps).length} |\n` +
  `| [[Org/${DIRS.page}/_${DIRS.page}\\|Paginas Visualforce]] | ${Object.keys(vfPages).length} |\n` +
  `| [[Org/${DIRS.vfc}/_${DIRS.vfc}\\|Componentes Visualforce]] | ${Object.keys(vfComps).length} |\n` +
  (namespaces.size && cfg.ignorarGerenciados ? `\nNamespaces gerenciados ignorados: ${[...namespaces].sort().join(', ')}\n` : '');

// ---------- saude da org (producao, semanal): nota propria + secao nas notas de objeto ----------
aplicarSaude({ notes, objects, cfg, SRC, STATE, link, tlink, frontmatter, esc, num, DIRS, noteName });

// ---------- selo da org no topo de cada nota ----------
// Logo abaixo do titulo, para saber qual org se esta vendo (no Obsidian e no site).
// _Org.md ja traz a org no titulo; Uso da Org.md tem a sua (uso.org).
const selo = `> **Org:** ${cfg.org}${cfg.orgDescricao ? ` (${cfg.orgDescricao})` : ''}`;
for (const k of Object.keys(notes)) {
  if (k === '_Org.md' || k === 'Uso da Org.md' || k === NOTA_SAUDE) continue;
  notes[k] = notes[k].replace(/^(# [^\n]*\n)\n/m, `$1\n${selo}\n\n`);
}

// ---------- diff com estado anterior + escrita ----------
// Carimbo de data e numeros de uso mudam todo dia: ficam fora do hash para nao marcar tudo como alterado.
const hash = (s) =>
  crypto
    .createHash('sha1')
    // remove a linha inteira (com a quebra), para o texto ficar igual ao de uma nota sem uso
    .update(semSaude(s).replace(/^Ultima sincronizacao:.*$/m, '').replace(/^uso(_\w+)?: .*\n/gm, '').replace(/^\*\*Uso em produção:\*\*.*\n\n/m, ''))
    .digest('hex');
fs.mkdirSync(STATE, { recursive: true });
const stateFile = path.join(STATE, 'hashes.json');
const prev = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : null;
// Org do sync anterior. Se mudou, o diff compararia duas orgs diferentes: vira marco, nao lista de mudancas.
const orgFile = path.join(STATE, 'org.txt');
const prevOrg = fs.existsSync(orgFile) ? fs.readFileSync(orgFile, 'utf8').trim() : null;
const trocouOrg = Boolean(prev && prevOrg && prevOrg !== cfg.org);
const curr = Object.fromEntries(Object.entries(notes).map(([k, v]) => [k, hash(v)]));

const MARCA = 'gerado_por: wallstorm-vault';
if (fs.existsSync(OUT) && fs.readdirSync(OUT).length) {
  const idx = path.join(OUT, '_Org.md');
  if (!fs.existsSync(idx) || !fs.readFileSync(idx, 'utf8').includes(MARCA)) {
    throw new Error(`${OUT} existe e nao foi criada pelo WallStorm Vault. Geracao abortada para nao apagar notas.`);
  }
}
fs.rmSync(OUT, { recursive: true, force: true });
for (const [rel, content] of Object.entries(notes)) {
  const f = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, content);
}
fs.writeFileSync(stateFile, JSON.stringify(curr, null, 1));
fs.writeFileSync(orgFile, cfg.org);

const comparar = prev && !trocouOrg;
const added = comparar ? Object.keys(curr).filter((k) => !prev[k]) : [];
const removed = comparar ? Object.keys(prev).filter((k) => !curr[k]) : [];
const changed = comparar ? Object.keys(curr).filter((k) => prev[k] && prev[k] !== curr[k] && !k.startsWith('_') && !k.includes('/_') && k !== 'Uso da Org.md' && k !== NOTA_SAUDE) : [];

const changelog = path.join(VAULT, 'Changelog.md');
if (!fs.existsSync(changelog)) fs.writeFileSync(changelog, '# Changelog da Org\n\nRegistro automatico de cada sincronizacao (mais recente no topo).\n\n<!-- entradas -->\n');
const auditFile = path.join(STATE, 'audit-latest.md');
const audit = fs.existsSync(auditFile) ? fs.readFileSync(auditFile, 'utf8') : '';
const toLink = (rel) => `[[Org/${rel.replace(/\.md$/, '')}|${path.basename(rel, '.md').replace(/ \(org\)$/, '')}]]`;
const entry =
  `## ${stamp} UTC - ${cfg.org}\n\n` +
  (trocouOrg
    ? `**Troca de org: ${prevOrg} → ${cfg.org}.** Nova base: ${Object.keys(notes).length} notas. As diferenças entre as duas orgs não entram como mudanças; a partir do próximo sync o diff volta a valer.\n\n`
    : prev
    ? `Novos: ${added.length} · Alterados: ${changed.length} · Removidos: ${removed.length}\n\n` +
      (added.length ? `**Novos**\n${added.map((r) => `- ${toLink(r)}`).join('\n')}\n\n` : '') +
      (changed.length ? `**Alterados**\n${changed.map((r) => `- ${toLink(r)}`).join('\n')}\n\n` : '') +
      (removed.length ? `**Removidos**\n${removed.map((r) => `- \`${r}\``).join('\n')}\n\n` : '')
    : `Carga inicial: ${Object.keys(notes).length} notas geradas.\n\n`) +
  audit;
if (!prev || trocouOrg || added.length || changed.length || removed.length || audit) {
  const txt = fs.readFileSync(changelog, 'utf8');
  fs.writeFileSync(changelog, txt.replace('<!-- entradas -->\n', `<!-- entradas -->\n${entry}\n`));
}
if (fs.existsSync(auditFile)) fs.rmSync(auditFile);

console.log(
  `OK ${cfg.org}: ${Object.keys(objects).length} objetos, ${Object.keys(flows).length} flows, ${Object.keys(classes).length} classes, ` +
    `${Object.keys(triggers).length} triggers, ${Object.keys(lwcs).length} lwc, ${Object.keys(perms).length} permsets, ${Object.keys(cperms).length} custom perms, ${Object.keys(flexis).length} lightning pages, ${Object.keys(qas).length} quick actions, ${Object.keys(aps).length} approval processes, ` +
    `${Object.keys(vfPages).length} vf pages, ${Object.keys(vfComps).length} vf components -> ${Object.keys(notes).length} notas` +
    (trocouOrg ? ` | troca de org ${prevOrg} -> ${cfg.org}` : prev ? ` | +${added.length} ~${changed.length} -${removed.length}` : ' | carga inicial'),
);
