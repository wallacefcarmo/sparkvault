// Monta o conteudo do site (Quartz) a partir do cofre Obsidian + Org/ e gera a pagina inicial.
// Saida: <site.dir>/content (espelho incremental). Com --push, commita e envia o repo do site
// (a hospedagem reconstroi a partir dele). O repo do site precisa ser proprio e privado.
// Uso: node site.mjs [--push]
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import YAML from 'yaml';

import { ROOT, cfg, repoProprio } from './config.mjs';
const S = cfg.site ?? {};
if (!cfg.cofreDestino || !S.dir) {
  console.log('Site: cofreDestino ou site.dir vazio no config.yml, nada a fazer.');
  process.exit(0);
}
const COFRE = cfg.cofreDestino;
const SITE = path.resolve(ROOT, S.dir);
const OUT = path.join(SITE, 'content');
// "(restrito)" no nome: nota so do cofre (ex.: Org/Acesso (restrito).md, mapa de permissoes fortes)
const ignorar = (rel) => /(^|[\\/])_Modelo de ideia\.md$/.test(rel) || /(^|[\\/])\./.test(rel) || /\(restrito\)\.md$/i.test(rel);

// ---------- coleta: rel -> Buffer ----------
const want = new Map();
const mtimes = new Map(); // rel -> Date, para achar ideias paradas
const walk = (abs, rel) => {
  for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
    const r = path.join(rel, e.name);
    if (ignorar(r)) continue;
    const f = path.join(abs, e.name);
    if (e.isDirectory()) walk(f, r);
    else if (/\.(md|png|jpe?g|gif|svg|webp|pdf)$/i.test(e.name)) {
      want.set(r, fs.readFileSync(f));
      mtimes.set(r, fs.statSync(f).mtime);
    }
  }
};
for (const p of [...(S.pastasCofre ?? []), 'Org']) {
  const abs = path.join(COFRE, p);
  if (fs.existsSync(abs)) walk(abs, p);
  else console.warn(`Site: pasta nao encontrada no cofre: ${p}`);
}
for (const n of S.notasCofre ?? []) {
  const abs = path.join(COFRE, n);
  if (fs.existsSync(abs)) want.set(n, fs.readFileSync(abs));
}

// ---------- trava contra segredos ----------
const SEGREDO = [
  /\b(api[_-]?key|client[_-]?secret|secret|token|senha|password|pwd)\b\s*[:=]\s*["']?[A-Za-z0-9_\-+/=.]{12,}/i,
  /\bAKIA[0-9A-Z]{16}\b/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/,
  /\b00D[A-Za-z0-9]{12,15}![A-Za-z0-9._]{20,}/, // sessao Salesforce
];
const suspeitos = [...want].filter(([r, b]) => r.endsWith('.md') && SEGREDO.some((re) => re.test(b.toString('utf8')))).map(([r]) => r);
if (suspeitos.length) {
  console.error(`Site: possivel segredo em ${suspeitos.length} nota(s), publicacao abortada:\n- ${suspeitos.join('\n- ')}`);
  process.exit(2);
}

// ---------- trava contra dados pessoais ----------
// Id de usuario (005...) vem do SetupAuditTrail no Changelog ("assigned to user X (UserID: ...)"): no site sai mascarado.
const ID_USUARIO = /\b005[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?\b/g;
for (const [r, b] of want) {
  if (!r.endsWith('.md')) continue;
  const t = b.toString('utf8');
  const limpo = t.replace(ID_USUARIO, '005…');
  if (limpo !== t) want.set(r, Buffer.from(limpo, 'utf8'));
}
// E-mail com cara de pessoa (nome.sobrenome@ ou nome_sobrenome@) aborta. Caixa funcional (chamados@, helpdesk@) passa.
const EMAIL_PESSOAL = /\b[A-Za-z0-9]+[._][A-Za-z0-9._-]*@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/;
const pessoais = [...want].filter(([r, b]) => r.endsWith('.md') && EMAIL_PESSOAL.test(b.toString('utf8'))).map(([r]) => r);
if (pessoais.length) {
  console.error(`Site: possivel e-mail pessoal em ${pessoais.length} nota(s), publicacao abortada:\n- ${pessoais.join('\n- ')}`);
  process.exit(2);
}

// ---------- pagina inicial ----------
const fm = (buf) => {
  const m = buf.toString('utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  try {
    return m ? YAML.parse(m[1]) ?? {} : {};
  } catch {
    return {};
  }
};
const notas = [...want].filter(([r]) => r.endsWith('.md')).map(([r, b]) => ({ rel: r.replace(/\\/g, '/'), nome: path.basename(r, '.md'), fm: fm(b), mtime: mtimes.get(r) }));
const lk = (n) => `[[${n.rel.replace(/\.md$/, '')}\\|${n.nome}]]`;
const cel = (v) => (Array.isArray(v) ? v.join(', ') : String(v ?? '')).replace(/\[\[([^\]|]+)(\|[^\]]*)?\]\]/g, '$1').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
// Pilula de status/veredito (mesmo mapa de site/componentes/status.ts)
const TOM = {
  ideia: 'novo', 'protótipo': 'novo',
  planejado: 'andamento', 'em desenvolvimento': 'andamento', 'em homologação': 'andamento', complementa: 'andamento',
  'avaliação': 'espera', pausado: 'espera', 'melhoria futura': 'espera', depende: 'espera',
  'em produção': 'resolvido', 'em uso': 'resolvido', 'concluído': 'resolvido', 'já existe': 'resolvido',
  conflita: 'erro', descartado: 'fechado', repete: 'fechado',
};
const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const pilula = (v) => {
  const t = cel(v);
  return t ? `<span class="situacao s-${TOM[t.toLowerCase()] ?? 'fechado'}">${esc(t)}</span>` : '';
};
// cols: [rotulo, chave, 'pilula'?]
const tabela = (lista, cols) =>
  lista.length
    ? `| Nota | ${cols.map((c) => c[0]).join(' | ')} |\n|---|${cols.map(() => '---').join('|')}|\n` +
      lista.map((n) => `| ${lk(n)} | ${cols.map((c) => (c[2] === 'pilula' ? pilula(n.fm[c[1]]) : cel(n.fm[c[1]]))).join(' | ')} |`).join('\n') + '\n'
    : '_Nenhuma._\n';
const fechado = (s) => ['concluído', 'concluida', 'concluída', 'descartado', 'descartada'].includes(String(s ?? '').toLowerCase());
const ideias = notas.filter((n) => n.rel.startsWith('Ideias/') && n.fm.tipo === 'ideia');
const projetos = notas.filter((n) => n.rel.startsWith('Projetos/'));
const pendentes = ideias.filter((n) => n.fm.analise !== 'feita');
const abertas = ideias.filter((n) => !fechado(n.fm.status) && n.fm.status !== 'melhoria futura').sort((a, b) => String(b.fm.criado ?? '').localeCompare(String(a.fm.criado ?? '')));
const futuras = ideias.filter((n) => n.fm.status === 'melhoria futura');
const ordemStatus = ['em desenvolvimento', 'em homologação', 'planejado', 'avaliação', 'ideia', 'pausado', 'em produção', 'melhoria futura', 'concluído', 'descartado'];
const projPorStatus = Object.entries(Object.groupBy(projetos, (n) => n.fm.status ?? 'sem status')).sort(
  ([a], [b]) => (ordemStatus.indexOf(a) + 99) % 99 - (ordemStatus.indexOf(b) + 99) % 99,
);

// ---------- ideias x org e mapa de dependencias ----------
const nomeLink = (v) => String(v ?? '').replace(/^\[\[|\]\]$/g, '').split('|')[0].trim();
const lista = (v) => (Array.isArray(v) ? v : v ? [v] : []).map(nomeLink).filter(Boolean);
const lkNome = (pasta, nome) => (want.has(path.join(pasta, `${nome}.md`)) ? `[[${pasta}/${nome}\\|${nome}]]` : nome);
const vivas = ideias.filter((n) => !fechado(n.fm.status));

// ideias por objeto: o mesmo objeto em varias ideias e sinal de conflito ou de juntar
const porObjeto = new Map();
for (const n of vivas) for (const o of lista(n.fm.objetos)) porObjeto.set(o, [...(porObjeto.get(o) ?? []), n]);
const tabObjetos = porObjeto.size
  ? '| Objeto | Ideias | Quantas |\n|---|---|---|\n' +
    [...porObjeto]
      .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
      .map(([o, l]) => `| ${lkNome('Objetos', o)} | ${l.map(lk).join(', ')} | ${l.length} |`)
      .join('\n') + '\n'
  : '_Nenhuma._\n';
const semOrg = abertas.filter((n) => !lista(n.fm.objetos).length);
const DIAS_PARADA = 21;
const limite = Date.now() - DIAS_PARADA * 864e5;
const paradas = abertas
  .filter((n) => n.mtime && n.mtime.getTime() < limite)
  .sort((a, b) => a.mtime - b.mtime)
  .map((n) => ({ ...n, fm: { ...n.fm, parada_desde: n.mtime.toISOString().slice(0, 10) } }));

// mapa: "depende de" (linha cheia) e ideia aberta -> projeto relacionado (pontilhada)
const projNomes = new Set(projetos.map((n) => n.nome));
const ideiaNomes = new Set(ideias.map((n) => n.nome));
const ids = new Map();
const id = (nome) => {
  if (!ids.has(nome)) ids.set(nome, `n${ids.size}`);
  return ids.get(nome);
};
const arestas = new Set();
for (const n of [...projetos, ...vivas]) for (const d of lista(n.fm.depende_de)) arestas.add(`  ${id(n.nome)} -->|depende de| ${id(d)}`);
for (const n of abertas) for (const r of lista(n.fm.relacionados)) if (projNomes.has(r)) arestas.add(`  ${id(n.nome)} -.-> ${id(r)}`);
const classe = (nome) => (projNomes.has(nome) ? 'projeto' : ideiaNomes.has(nome) ? 'ideia' : 'outro');
const mapa = arestas.size
  ? '```mermaid\nflowchart LR\n' +
    [...ids].map(([nome, i]) => `  ${i}["${nome.replace(/"/g, '#quot;')}"]:::${classe(nome)}`).join('\n') + '\n' +
    [...arestas].join('\n') + '\n' +
    // fundo translucido e sem cor de texto: o texto segue o tema (claro ou escuro)
    '  classDef projeto fill:#0176d326,stroke:#0176d3,stroke-width:2px\n' +
    '  classDef ideia fill:#dd7a0126,stroke:#dd7a01,stroke-width:2px\n' +
    '  classDef outro fill:#74747426,stroke:#747474,stroke-width:2px\n' +
    '```\n'
  : '_Sem dependências registradas._\n';

// ultimas entradas do changelog da org (so cabecalho e contagem)
const chg = want.get(path.join('Org', 'Changelog.md'))?.toString('utf8') ?? '';
const entradas = [...chg.matchAll(/^## (.+)\r?\n\r?\n(.+)$/gm)].slice(0, 5).map((m) => `- **${m[1]}**: ${m[2]}`);

const hoje = new Date().toISOString().slice(0, 16).replace('T', ' ');
const ativo = (s) => !fechado(s) && !['em produção', 'em uso', 'melhoria futura', 'pausado'].includes(String(s ?? '').toLowerCase());
const emProducao = projetos.filter((n) => ['em produção', 'em uso'].includes(String(n.fm.status ?? '').toLowerCase()));
// cartoes de resumo (HTML cru, o Quartz renderiza); cada um leva a secao dele mais abaixo
const kpi = (n, rotulo, ancora, tom) => `<a class="kpi ${tom}" href="#${ancora}"><strong>${n}</strong><span>${rotulo}</span></a>`;
const kpis =
  '<div class="kpis">' +
  kpi(pendentes.length, 'Aguardando análise', 'aguardando-análise', pendentes.length ? 'espera' : 'resolvido') +
  kpi(abertas.length, 'Ideias abertas', 'ideias-abertas', 'novo') +
  kpi(projetos.filter((n) => ativo(n.fm.status)).length, 'Projetos em andamento', 'projetos-por-status', '') +
  kpi(emProducao.length, 'Projetos em produção', 'projetos-por-status', 'resolvido') +
  '</div>';
const st = ['Status', 'status', 'pilula'];
const index =
  `---\ntitle: ${S.titulo ?? 'Sparkvault'}\n---\n` +
  `${S.descricao ?? 'Ideias do time ligadas à documentação viva da org Salesforce'} (${cfg.org}${cfg.orgDescricao ? `, ${cfg.orgDescricao}` : ''}). Atualizado em ${hoje} UTC.\n\n` +
  `${kpis}\n\n` +
  `**Navegar:** [[Início]] · [[Mapa de Integrações]] · [[Org/_Org|Org Salesforce]] · [[Org/Uso da Org|Uso da org]] · [[Org/Changelog|Mudanças na org]]\n\n` +
  `## Aguardando análise\n\n${tabela(pendentes, [st, ['Criado', 'criado']])}\n` +
  `## Ideias abertas\n\n${tabela(abertas, [st, ['Veredito', 'veredito', 'pilula'], ['Esforço', 'esforco'], ['Ganho', 'ganho'], ['Objetos', 'objetos']])}\n` +
  `## Mapa de dependências\n\nProjetos em azul, ideias em laranja, restrições e outros em cinza. Linha cheia: depende de. Pontilhada: ideia aberta ligada ao projeto.\n\n${mapa}\n` +
  `## Ideias por objeto\n\n${tabObjetos}\n` +
  `## Ideias sem ligação com a org (${semOrg.length})\n\nIdeias abertas sem objeto da org preenchido. O agente completa na próxima análise.\n\n${tabela(semOrg, [st, ['Relacionados', 'relacionados']])}\n` +
  `## Ideias paradas (${paradas.length})\n\nIdeias abertas sem alteração há mais de ${DIAS_PARADA} dias.\n\n${tabela(paradas, [st, ['Sem mexer desde', 'parada_desde'], ['Veredito', 'veredito', 'pilula']])}\n` +
  `## Projetos por status\n\n` +
  projPorStatus.map(([st, l]) => `### ${st} (${l.length})\n\n${tabela(l, [['Área', 'area'], ['Sistemas', 'sistemas'], ['Atualizado', 'atualizado']])}`).join('\n') + '\n' +
  `## Melhorias futuras (${futuras.length})\n\n${tabela(futuras, [['Voltar quando', 'voltar_quando']])}\n` +
  `## Últimas mudanças na org\n\n${entradas.join('\n') || '_Sem registros._'}\n\nHistórico completo: [[Org/Changelog|Changelog]].\n`;
want.set('index.md', Buffer.from(index, 'utf8'));

// ---------- espelho incremental em content/ ----------
fs.mkdirSync(OUT, { recursive: true });
let gravados = 0;
let removidos = 0;
for (const [rel, buf] of want) {
  const f = path.join(OUT, rel);
  if (fs.existsSync(f) && fs.readFileSync(f).equals(buf)) continue;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, buf);
  gravados++;
}
const prune = (dir, rel = '') => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = path.join(rel, e.name);
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      prune(full, r);
      if (!fs.readdirSync(full).length) fs.rmdirSync(full);
    } else if (!want.has(r)) {
      fs.rmSync(full);
      removidos++;
    }
  }
};
prune(OUT);
console.log(`Site: content/ com ${want.size} arquivos (${gravados} gravados, ${removidos} removidos).`);

// ---------- commit + push do repo do site ----------
if (process.argv.includes('--push')) {
  const git = (a) => execSync(`git ${a}`, { cwd: SITE, encoding: 'utf8' }).trim();
  // Conteudo do site descreve a sua org: so vai para um repo proprio (privado), nunca para o repo da ferramenta
  if (!repoProprio(SITE, git) || path.resolve(SITE).toLowerCase() === path.resolve(ROOT).toLowerCase()) {
    console.error(`Site: ${SITE} nao e um repositorio Git proprio. Push cancelado (veja docs/site.md).`);
    process.exit(2);
  }
  git('add -A content');
  // so a data da pagina inicial mudou = nada a publicar
  const mudou = git('diff --cached --name-only').split(/\r?\n/).filter(Boolean);
  if (!mudou.length || (mudou.length === 1 && mudou[0] === 'content/index.md' && git('diff --cached --numstat') === '1\t1\tcontent/index.md')) {
    git('reset -q');
    console.log('Site: sem mudancas de conteudo, nada a enviar.');
  } else {
    execSync(`git commit -q -m "conteudo: ${hoje} UTC (${mudou.length} arquivos)"`, { cwd: SITE });
    git('push -q');
    console.log(`Site: ${mudou.length} arquivos enviados; a hospedagem reconstroi o site.`);
  }
}
