// Monta o conteudo do site (Quartz) a partir do cofre Obsidian + Org/ e gera a pagina inicial.
// Saida: <site.dir>/content (espelho incremental). Com --push, commita e envia o repo do site
// (a hospedagem reconstroi a partir dele). O repo do site precisa ser proprio e privado.
// Uso: node site.mjs [--push]
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

import { ROOT, STATE, cfg, repoProprio } from './config.mjs';
import { gitNoDir } from './exec.mjs';
const S = cfg.site ?? {};
if (!cfg.cofreDestino || !S.dir) {
  console.log('Site: cofreDestino ou site.dir vazio no config.yml, nada a fazer.');
  process.exit(0);
}
const COFRE = cfg.cofreDestino;
const SITE = path.resolve(ROOT, S.dir);
const OUT = path.join(SITE, 'content');
// "(restrito)" no caminho: nota ou pasta so do cofre (qualquer extensao ou subpasta)
const ignorar = (rel) => /(^|[\\/])_Modelo de ideia\.md$/i.test(rel) || /(^|[\\/])\./.test(rel) || /\(restrito\)/i.test(rel);
const dentroDe = (base, alvo) => {
  const rel = path.relative(base, alvo);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};
const ehTexto = (r) => /\.(md|svg|txt|json|ya?ml|csv)$/i.test(r);
const ehMd = (r) => /\.md$/i.test(r);

// ---------- travas (segredo e e-mail pessoal) ----------
const SEGREDO = [
  /(?:\*\*|\*|`|\b)(api[_-]?key|client[_-]?secret|secret|token|senha|password|pwd)(?:\*\*|\*|`)?\s*[:=]\s*`?["']?[A-Za-z0-9_\-+/=.]{12,}/i,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  /\bAIza[0-9A-Za-z_-]{35}\b/,
  /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}\b/,
  /\b00D[A-Za-z0-9]{12,15}![A-Za-z0-9._]{20,}/, // sessao Salesforce
];
// E-mail com cara de pessoa (nome.sobrenome@ ou nome_sobrenome@) aborta. Caixa funcional (chamados@, helpdesk@) passa.
const EMAIL_PESSOAL = /(?<![A-Za-z0-9._-])[A-Za-z0-9]+(?:[._][A-Za-z0-9-]+)+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/;

// ---------- ideias que chegaram pelo Git (modo Git, docs/modo-git.md) ----------
// Quem nao tem o cofre sincronizado registra a ideia direto em content/Ideias do repo do site.
// Antes de montar o espelho: puxa o repo e copia para o cofre as notas que o sync nunca exportou
// (sem isso o espelho apagaria a ideia). O que ja foi exportado fica em <estado>/site-exportado.json.
const EXPORTADO = path.join(STATE, 'site-exportado.json');
const exportado = fs.existsSync(EXPORTADO) ? new Set(JSON.parse(fs.readFileSync(EXPORTADO, 'utf8'))) : null;
if (process.argv.includes('--push') && fs.existsSync(path.join(SITE, '.git')) && repoProprio(SITE, gitNoDir(SITE))) {
  try {
    gitNoDir(SITE)(['pull', '-q', '--ff-only'], { stdio: 'pipe' });
  } catch (e) {
    console.warn(`Site: git pull falhou; ideias do Git ficam para o proximo sync: ${String(e.stderr || e.message).trim().split(/\r?\n/)[0]}`);
  }
}
const dirIdeias = path.join(OUT, 'Ideias');
if (exportado && fs.existsSync(dirIdeias)) {
  for (const e of fs.readdirSync(dirIdeias, { withFileTypes: true })) {
    const rel = `Ideias/${e.name}`;
    if (!e.isFile() || !ehMd(e.name) || ignorar(rel) || exportado.has(rel)) continue;
    const txt = fs.readFileSync(path.join(dirIdeias, e.name), 'utf8');
    const destino = path.join(COFRE, 'Ideias', e.name);
    if (!/^---\r?\n[\s\S]*?^tipo:\s*ideia\s*$/m.test(txt)) console.warn(`Site: ${rel} veio do Git sem tipo: ideia, ficou de fora.`);
    else if (fs.existsSync(destino)) console.warn(`Site: ${rel} veio do Git com nome ja usado no cofre, ficou de fora.`);
    else if (SEGREDO.some((re) => re.test(txt)) || EMAIL_PESSOAL.test(txt)) console.warn(`Site: ${rel} veio do Git com segredo ou e-mail pessoal, ficou de fora.`);
    else {
      fs.mkdirSync(path.dirname(destino), { recursive: true });
      fs.writeFileSync(destino, txt);
      console.log(`Site: ideia vinda do Git copiada para o cofre: ${rel}`);
    }
  }
}

// ---------- coleta: rel -> Buffer ----------
const want = new Map();
const mtimes = new Map(); // rel -> Date, para achar ideias paradas
const walk = (abs, rel) => {
  for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
    if (e.isSymbolicLink()) continue;
    const r = path.join(rel, e.name);
    if (ignorar(r)) continue;
    const f = path.resolve(abs, e.name);
    if (!dentroDe(COFRE, f)) continue;
    if (e.isDirectory()) walk(f, r);
    else if (/\.(md|png|jpe?g|gif|svg|webp|pdf)$/i.test(e.name)) {
      want.set(r, fs.readFileSync(f));
      mtimes.set(r, fs.statSync(f).mtime);
    }
  }
};
for (const p of [...(S.pastasCofre ?? []), 'Org']) {
  const abs = path.resolve(COFRE, p);
  const rel = path.relative(COFRE, abs);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || ignorar(rel)) {
    console.warn(`Site: pasta ignorada ou fora do cofre: ${p}`);
    continue;
  }
  if (fs.existsSync(abs) && !fs.lstatSync(abs).isSymbolicLink() && fs.lstatSync(abs).isDirectory()) walk(abs, rel);
  else console.warn(`Site: pasta nao encontrada no cofre: ${p}`);
}
for (const n of S.notasCofre ?? []) {
  const abs = path.resolve(COFRE, n);
  const rel = path.relative(COFRE, abs);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || ignorar(rel)) {
    console.warn(`Site: nota ignorada ou fora do cofre: ${n}`);
    continue;
  }
  if (fs.existsSync(abs) && !fs.lstatSync(abs).isSymbolicLink() && fs.lstatSync(abs).isFile()) {
    want.set(rel, fs.readFileSync(abs));
    mtimes.set(rel, fs.statSync(abs).mtime);
  }
}

// ---------- titulos no site (site.titulos: "nota.md": "Titulo") ----------
// Troca o nome exibido (explorer, titulo, H1 e links [[nota]]) sem renomear a nota no cofre.
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
for (const [arq, titulo] of Object.entries(S.titulos ?? {})) {
  const rel = path.normalize(String(arq));
  const nome = path.basename(rel, path.extname(rel));
  const t = String(titulo).replace(/[\r\n"]/g, ' ').trim();
  if (!want.has(rel) || !ehMd(rel) || !t) continue;
  let txt = want.get(rel).toString('utf8');
  const temFm = /^---\r?\n[\s\S]*?\r?\n---/.test(txt);
  txt = temFm
    ? txt.replace(/^---\r?\n(?:title:[^\n]*\n)?/, () => `---\ntitle: "${t}"\n`)
    : `---\ntitle: "${t}"\n---\n${txt}`;
  txt = txt.replace(/^# .*$/m, () => `# ${t}`);
  want.set(rel, Buffer.from(txt, 'utf8'));
  const link = new RegExp(`\\[\\[${escRe(nome)}(#[^\\]|]*)?\\]\\]`, 'g');
  for (const [r, b] of want) {
    if (!ehMd(r)) continue;
    const antes = b.toString('utf8');
    const depois = antes
      .split('\n')
      .map((l) => l.replace(link, (_, anc = '') => `[[${nome}${anc}${/^\s*\|/.test(l) ? '\\|' : '|'}${t}]]`))
      .join('\n');
    if (depois !== antes) want.set(r, Buffer.from(depois, 'utf8'));
  }
}

// ---------- endereco curto no site (site.slugs: "nota.md": "pasta/nome") ----------
// Grava a nota com outro nome so no site, sem renomear no cofre. Os links [[nota]] passam a apontar
// para o nome novo e mantem o texto que aparecia. As notas geradas da Org tem nome curto por padrao
// (as abas do site apontam para eles). O resto dos enderecos o Quartz padroniza no build
// (minusculas, sem acento, um hifen: site/slug.mjs).
const SLUGS_PADRAO = { 'Org/_Org.md': 'Org/visao-geral', 'Org/Saúde da Org.md': 'Org/saude', 'Org/Uso da Org.md': 'Org/uso' };
const nomeOriginal = new Map(); // rel novo -> nome que aparece (sem extensao)
const renomeado = new Map(); // rel original -> rel novo
for (const [arq, destino] of Object.entries({ ...SLUGS_PADRAO, ...(S.slugs ?? {}) })) {
  const rel = path.normalize(String(arq));
  const novo = path.normalize(`${String(destino).replace(/\.md$/i, '')}.md`);
  if (!want.has(rel) || !ehMd(rel)) continue;
  if (!dentroDe(SITE, path.join(OUT, novo)) || want.has(novo)) {
    console.warn(`Site: endereco curto ignorado para ${arq}: ${destino}`);
    continue;
  }
  const nome = path.basename(rel, path.extname(rel));
  let txt = want.get(rel).toString('utf8');
  if (!/^---\r?\n[\s\S]*?^title:/m.test(txt.split(/\r?\n---/)[0])) {
    txt = /^---\r?\n/.test(txt) ? txt.replace(/^---\r?\n/, () => `---\ntitle: "${nome}"\n`) : `---\ntitle: "${nome}"\n---\n${txt}`;
  }
  want.delete(rel);
  want.set(novo, Buffer.from(txt, 'utf8'));
  if (mtimes.has(rel)) mtimes.set(novo, mtimes.get(rel));
  nomeOriginal.set(novo, nome);
  renomeado.set(rel, novo);
  const alvoNovo = novo.replace(/\\/g, '/').replace(/\.md$/i, '');
  const alvos = [...new Set([rel.replace(/\\/g, '/').replace(/\.md$/i, ''), nome])].map(escRe).join('|');
  const link = new RegExp(`\\[\\[(${alvos})(#[^\\]|\\\\]*)?(\\\\?\\|[^\\]]*)?\\]\\]`, 'g');
  for (const [r, b] of want) {
    if (!ehMd(r)) continue;
    const antes = b.toString('utf8');
    const depois = antes
      .split('\n')
      .map((l) =>
        l.replace(link, (_, alvo, anc = '', apelido) =>
          apelido ? `[[${alvoNovo}${anc}${apelido}]]` : `[[${alvoNovo}${anc}${/^\s*\|/.test(l) ? '\\|' : '|'}${path.basename(alvo)}]]`,
        ),
      )
      .join('\n');
    if (depois !== antes) want.set(r, Buffer.from(depois, 'utf8'));
  }
}

// ---------- trava contra segredos ----------
const suspeitos = [...want].filter(([r, b]) => ehTexto(r) && SEGREDO.some((re) => re.test(b.toString('utf8')))).map(([r]) => r);
if (suspeitos.length) {
  console.error(`Site: possivel segredo em ${suspeitos.length} nota(s), publicacao abortada:\n- ${suspeitos.join('\n- ')}`);
  process.exit(2);
}

// ---------- trava contra dados pessoais ----------
// Id de usuario (005...) vem do SetupAuditTrail no Changelog ("assigned to user X (UserID: ...)"): no site sai mascarado.
const ID_USUARIO = /\b005[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?\b/g;
for (const [r, b] of want) {
  if (!ehTexto(r)) continue;
  const t = b.toString('utf8');
  const limpo = t.replace(ID_USUARIO, '005…');
  if (limpo !== t) want.set(r, Buffer.from(limpo, 'utf8'));
}
const pessoais = [...want].filter(([r, b]) => ehTexto(r) && EMAIL_PESSOAL.test(b.toString('utf8'))).map(([r]) => r);
if (pessoais.length) {
  console.error(`Site: possivel e-mail pessoal em ${pessoais.length} nota(s), publicacao abortada:\n- ${pessoais.join('\n- ')}`);
  process.exit(2);
}

// ---------- pagina inicial ----------
const fm = (buf) => {
  const m = buf.toString('utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  try {
    return m ? YAML.parse(m[1], { logLevel: 'error' }) ?? {} : {};
  } catch {
    return {};
  }
};
const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const norm = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
const notas = [...want]
  .filter(([r]) => /\.md$/i.test(r))
  .map(([r, b]) => ({ rel: r.replace(/\\/g, '/'), nome: nomeOriginal.get(r) ?? path.basename(r, path.extname(r)), fm: fm(b), mtime: mtimes.get(r) }));
const lk = (n) => `[[${n.rel.replace(/\.md$/i, '')}\\|${esc(n.nome.replace(/\|/g, '\\|'))}]]`;
const textoLimpo = (v) => (Array.isArray(v) ? v.join(', ') : String(v ?? '')).replace(/\[\[([^\]|]+)(\|[^\]]*)?\]\]/g, '$1').replace(/\r?\n/g, ' ');
const cel = (v) => esc(textoLimpo(v).replace(/\|/g, '\\|'));
// Pilula de status/veredito (mesmo mapa de site/componentes/status.ts)
const TOM = {
  ideia: 'novo', prototipo: 'novo',
  planejado: 'andamento', 'em desenvolvimento': 'andamento', 'em homologacao': 'andamento', complementa: 'andamento',
  avaliacao: 'espera', pausado: 'espera', 'melhoria futura': 'espera', depende: 'espera', pendente: 'espera',
  'em producao': 'resolvido', 'em uso': 'resolvido', concluido: 'resolvido', concluida: 'resolvido', 'ja existe': 'resolvido', feita: 'resolvido',
  conflita: 'erro', descartado: 'fechado', descartada: 'fechado', repete: 'fechado',
};
const tomDe = (v) => {
  const k = norm(v);
  return Object.hasOwn(TOM, k) ? TOM[k] : 'fechado';
};
const pilula = (v) => {
  const t = textoLimpo(v).trim();
  return t ? `<span class="situacao s-${tomDe(t)}">${esc(t.replace(/\|/g, '\\|'))}</span>` : '';
};
// cols: [rotulo, chave, 'pilula'?]
const tabela = (lista, cols) =>
  lista.length
    ? `| Nota | ${cols.map((c) => c[0]).join(' | ')} |\n|---|${cols.map(() => '---').join('|')}|\n` +
      lista.map((n) => `| ${lk(n)} | ${cols.map((c) => (c[2] === 'pilula' ? pilula(n.fm[c[1]]) : cel(n.fm[c[1]]))).join(' | ')} |`).join('\n') + '\n'
    : '_Nenhuma._\n';
const fechado = (s) => ['concluido', 'concluida', 'descartado', 'descartada'].includes(norm(s));
const ideias = notas.filter((n) => n.rel.startsWith('Ideias/') && n.fm.tipo === 'ideia');
const projetos = notas.filter((n) => n.rel.startsWith('Projetos/'));
const pendentes = ideias.filter((n) => n.fm.analise !== 'feita');
const abertas = ideias.filter((n) => !fechado(n.fm.status) && norm(n.fm.status) !== 'melhoria futura').sort((a, b) => String(b.fm.criado ?? '').localeCompare(String(a.fm.criado ?? '')));
const futuras = ideias.filter((n) => norm(n.fm.status) === 'melhoria futura');
const ordemStatus = ['em desenvolvimento', 'em homologação', 'planejado', 'protótipo', 'avaliação', 'ideia', 'pausado', 'em produção', 'em uso', 'melhoria futura', 'concluído', 'descartado'].map(norm);
const rankStatus = (s) => {
  const i = ordemStatus.indexOf(norm(s));
  return i < 0 ? 99 : i;
};
const projPorStatus = Object.entries(Object.groupBy(projetos, (n) => n.fm.status ?? 'sem status')).sort(([a], [b]) => rankStatus(a) - rankStatus(b));

// ---------- ideias x org e mapa de dependencias ----------
const nomeLink = (v) => String(v ?? '').replace(/^\[\[|\]\]$/g, '').split('|')[0].trim();
const lista = (v) => (Array.isArray(v) ? v : v ? [v] : []).map(nomeLink).filter(Boolean);
const lkNome = (pasta, nome) => (want.has(path.join(pasta, `${nome}.md`)) ? `[[${pasta}/${nome}\\|${esc(nome.replace(/\|/g, '\\|'))}]]` : esc(nome.replace(/\|/g, '\\|')));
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
const mermaidLabel = (s) => String(s ?? '').replace(/```/g, "'''").replace(/\r?\n/g, ' ').replace(/"/g, '#quot;').trim();
const mapa = arestas.size
  ? '```mermaid\nflowchart LR\n' +
    [...ids].map(([nome, i]) => `  ${i}["${mermaidLabel(nome)}"]:::${classe(nome)}`).join('\n') + '\n' +
    [...arestas].join('\n') + '\n' +
    // fundo translucido e sem cor de texto: o texto segue o tema (claro ou escuro)
    '  classDef projeto fill:#0176d326,stroke:#0176d3,stroke-width:2px\n' +
    '  classDef ideia fill:#dd7a0126,stroke:#dd7a01,stroke-width:2px\n' +
    '  classDef outro fill:#74747426,stroke:#747474,stroke-width:2px\n' +
    '```\n'
  : '_Sem dependências registradas._\n';

// ultimas entradas do changelog da org (so cabecalho e contagem)
const chg = want.get(path.join('Org', 'Changelog.md'))?.toString('utf8') ?? '';
const entradas = [...chg.matchAll(/^## (.+)\r?\n\r?\n(.+)$/gm)].slice(0, 5).map((m) => `- **${esc(m[1])}**: ${esc(m[2])}`);

const hoje = new Date().toISOString().slice(0, 16).replace('T', ' ');
const ativo = (s) => !fechado(s) && !['em producao', 'em uso', 'melhoria futura', 'pausado'].includes(norm(s));
const emProducao = projetos.filter((n) => ['em producao', 'em uso'].includes(norm(n.fm.status)));
// cartoes de resumo (HTML cru, o Quartz renderiza); cada um leva a secao dele mais abaixo
const kpi = (n, rotulo, ancora, tom) => `<a class="kpi ${tom}" href="#${ancora}"><strong>${n}</strong><span>${rotulo}</span></a>`;
const kpis =
  '<div class="kpis">' +
  kpi(pendentes.length, 'Aguardando análise', 'aguardando-análise', pendentes.length ? 'espera' : 'resolvido') +
  kpi(abertas.length, 'Ideias abertas', 'ideias-abertas', 'novo') +
  kpi(projetos.filter((n) => ativo(n.fm.status)).length, 'Projetos em andamento', 'projetos-por-status', '') +
  kpi(emProducao.length, 'Projetos em produção', 'projetos-por-status', 'resolvido') +
  '</div>';
// Link para uma nota pelo nome no cofre, ja com o endereco curto de site.slugs (ou null se nao existe)
const linkNota = (rel, texto) => {
  const r = renomeado.get(path.normalize(rel)) ?? path.normalize(rel);
  return want.has(r) && `[[${r.replace(/\\/g, '/').replace(/\.md$/i, '')}|${texto}]]`;
};
const nav = [
  want.has('Início.md') && '[[Início|Guia do cofre]]',
  want.has('Mapa de Integrações.md') && '[[Mapa de Integrações]]',
  linkNota('Org/_Org.md', 'Org Salesforce'),
  linkNota('Org/Uso da Org.md', 'Uso da org'),
  linkNota('Org/Saúde da Org.md', 'Saúde da org'),
  want.has(path.join('Org', 'Changelog.md')) && '[[Org/Changelog|Mudanças na org]]',
  '[[Acoes|Ações ao vivo]]',
].filter(Boolean);
const st = ['Status', 'status', 'pilula'];
const index =
  `---\ntitle: ${S.titulo ?? 'WallStorm Vault'}\n---\n` +
  `${esc(S.descricao ?? 'Ideias do time ligadas à documentação viva da org Salesforce')} (${esc(cfg.org)}${cfg.orgDescricao ? `, ${esc(cfg.orgDescricao)}` : ''}). Atualizado em ${hoje} UTC.\n\n` +
  `${kpis}\n\n` +
  (nav.length ? `**Navegar:** ${nav.join(' · ')}\n\n` : '') +
  `## Aguardando análise\n\n${tabela(pendentes, [st, ['Criado', 'criado']])}\n` +
  `## Ideias abertas\n\n${tabela(abertas, [st, ['Veredito', 'veredito', 'pilula'], ['Esforço', 'esforco'], ['Ganho', 'ganho'], ['Objetos', 'objetos']])}\n` +
  `## Mapa de dependências\n\nProjetos em azul, ideias em laranja, restrições e outros em cinza. Linha cheia: depende de. Pontilhada: ideia aberta ligada ao projeto.\n\n${mapa}\n` +
  `## Ideias por objeto\n\n${tabObjetos}\n` +
  `## Ideias sem ligação com a org (${semOrg.length})\n\nIdeias abertas sem objeto da org preenchido. O agente completa na próxima análise.\n\n${tabela(semOrg, [st, ['Relacionados', 'relacionados']])}\n` +
  `## Ideias paradas (${paradas.length})\n\nIdeias abertas sem alteração há mais de ${DIAS_PARADA} dias.\n\n${tabela(paradas, [st, ['Sem mexer desde', 'parada_desde'], ['Veredito', 'veredito', 'pilula']])}\n` +
  `## Projetos por status\n\n` +
  projPorStatus.map(([st, l]) => `### ${esc(st)} (${l.length})\n\n${tabela(l, [['Área', 'area'], ['Sistemas', 'sistemas'], ['Atualizado', 'atualizado']])}`).join('\n') + '\n' +
  `## Melhorias futuras (${futuras.length})\n\n${tabela(futuras, [['Voltar quando', 'voltar_quando']])}\n` +
  `## Últimas mudanças na org\n\n${entradas.join('\n') || '_Sem registros._'}\n\nHistórico completo: [[Org/Changelog|Changelog]].\n`;
want.set('index.md', Buffer.from(index, 'utf8'));
// Pagina interativa de acoes ao vivo via MCP (componentes/Acoes.tsx)
const acoesMd =
  `---\ntitle: Ações ao vivo\n---\n` +
  `# Ações ao vivo na org\n\n` +
  `Consultas **somente leitura** executadas sob demanda via MCP diretamente na org Salesforce (${esc(cfg.org)}${cfg.orgDescricao ? `, ${esc(cfg.orgDescricao)}` : ''}). Nenhum dado é alterado na org.\n`;
want.set('Acoes.md', Buffer.from(acoesMd, 'utf8'));

// ---------- espelho incremental em content/ ----------
fs.mkdirSync(OUT, { recursive: true });
let gravados = 0;
let removidos = 0;
for (const [rel, buf] of want) {
  const f = path.resolve(OUT, rel);
  if (!dentroDe(OUT, f)) {
    console.warn(`Site: caminho fora de content/ ignorado: ${rel}`);
    continue;
  }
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
fs.mkdirSync(path.dirname(EXPORTADO), { recursive: true });
fs.writeFileSync(EXPORTADO, JSON.stringify([...want.keys()].map((r) => r.replace(/\\/g, '/')).sort(), null, 0));

// ---------- commit + push do repo do site ----------
if (process.argv.includes('--push')) {
  const git = gitNoDir(SITE);
  // Conteudo do site descreve a sua org: so vai para um repo proprio (privado), nunca para o repo da ferramenta
  if (!repoProprio(SITE, git) || path.resolve(SITE).toLowerCase() === path.resolve(ROOT).toLowerCase()) {
    console.error(`Site: ${SITE} nao e um repositorio Git proprio. Push cancelado (veja docs/site.md).`);
    process.exit(2);
  }
  git(['add', '-A', 'content']);
  // so a data da pagina inicial mudou = nada a publicar
  const mudou = git(['diff', '--cached', '--name-only']).split(/\r?\n/).filter(Boolean);
  const soData = !mudou.length || (mudou.length === 1 && mudou[0] === 'content/index.md' && git(['diff', '--cached', '--numstat']) === '1\t1\tcontent/index.md');
  if (soData) git(['reset', '-q']);
  else git(['commit', '-q', '-m', `conteudo: ${hoje} UTC (${mudou.length} arquivos)`]);
  // Commits de syncs anteriores cujo push falhou tambem sobem agora
  let pendentes = 0;
  try {
    pendentes = Number(git(['rev-list', '--count', '@{u}..HEAD'], { stdio: 'pipe' }));
  } catch {}
  if (!pendentes) {
    console.log('Site: sem mudancas de conteudo, nada a enviar.');
  } else {
    try {
      try {
        git(['push', '-q'], { stdio: 'pipe' });
      } catch (e) {
        // Recusado porque alguem enviou antes (ex.: ideia pelo modo Git): rebase e tenta de novo
        if (!/rejected|fetch first|non-fast-forward/i.test(String(e.stderr || e.message))) throw e;
        git(['pull', '-q', '--rebase', '--autostash'], { stdio: 'pipe' });
        git(['push', '-q'], { stdio: 'pipe' });
      }
    } catch (e) {
      console.error(`Site: push falhou; ${pendentes} commit(s) ficam para o proximo sync: ${String(e.stderr || e.message).trim().split(/\r?\n/)[0]}`);
      process.exit(1);
    }
    console.log(`Site: ${soData ? 0 : mudou.length} arquivos novos e ${pendentes} commit(s) enviados; a hospedagem reconstroi o site.`);
  }
}
