// Notas de saude da org, a partir de sync/.state/saude.json (gerado pelo saude.mjs, em producao, so leitura).
// - Nota "Saude da Org": limites da org e por objeto, campos sem dado (candidatos a remover e pouco usados mas referenciados).
// - Em cada nota de objeto: secao "Saude dos campos" antes de "Record Types".
// Referencias de campo: busca o nome do campo nos metadados extraidos (flows, Apex, triggers, LWC, Lightning Pages,
// Quick Actions, Approval Processes, Visualforce, formulas e validacoes). Permission sets nao contam.
import fs from 'node:fs';
import path from 'node:path';

export const NOTA_SAUDE = 'Saúde da Org.md';
// Nota so do cofre (o site.mjs ignora "(restrito)"): de onde vem cada permissao forte
export const NOTA_ACESSO = 'Acesso (restrito).md';
const SECAO = '## Saúde dos campos';
// Para o hash do changelog: a secao muda toda semana e nao deve marcar o objeto como alterado
// Linha "Produção (saúde)" nas notas de Apex, trigger, flow e permission set: tambem fica fora do hash
const LINHA = '**Produção (saúde):**';
// Tudo depois desta marca (nota restrita) e medicao semanal: fora do hash
const MARCA = '<!-- saude: medicao semanal -->';
export const semSaude = (s) =>
  s
    .replace(new RegExp(`^${SECAO}[\\s\\S]*?(?=^## )`, 'm'), '')
    .replace(/^\*\*Produção \(saúde\):\*\*.*\n\n/m, '')
    .replace(/^<!-- saude: medicao semanal -->[\s\S]*$/m, '');

const pct = (n, total) => (total ? (100 * n) / total : 0);
const fmtPct = (p) => (p === 0 ? '0%' : p < 0.1 ? '<0,1%' : `${p.toLocaleString('pt-BR', { maximumFractionDigits: p < 10 ? 1 : 0 })}%`);
const tom = (p) => (p >= 90 ? 'erro' : p >= 70 ? 'espera' : 'resolvido');
const pilulaPct = (p) => `<span class="situacao s-${tom(p)}">${fmtPct(p)}</span>`;
const lerTexto = (f) => {
  try {
    return fs.readFileSync(f, 'utf8');
  } catch {
    return '';
  }
};
const ls = (d) => (fs.existsSync(d) ? fs.readdirSync(d) : []);

// Metadados como texto, com o link da nota de cada um
function corpus(SRC, link, objects) {
  const itens = [];
  // classe de teste conta a parte: campo citado so em teste na pratica nao e usado
  const add = (texto, rotulo, arquivo) => texto && itens.push({ texto, rotulo, arquivo, teste: arquivo.endsWith('.cls') && /@isTest/i.test(texto) });
  const simples = [
    ['flows', '.flow-meta.xml', 'flow'],
    ['classes', '.cls', 'apex'],
    ['triggers', '.trigger', 'trigger'],
    ['flexipages', '.flexipage-meta.xml', 'flexi'],
    ['quickActions', '.quickAction-meta.xml', 'qa'],
    ['approvalProcesses', '.approvalProcess-meta.xml', 'ap'],
    ['pages', '.page', 'page'],
    ['components', '.component', 'vfc'],
  ];
  for (const [dir, ext, kind] of simples) {
    for (const f of ls(path.join(SRC, dir)).filter((f) => f.endsWith(ext))) add(lerTexto(path.join(SRC, dir, f)), link(kind, f.slice(0, -ext.length)), path.join(dir, f));
  }
  for (const c of ls(path.join(SRC, 'lwc'))) {
    const d = path.join(SRC, 'lwc', c);
    if (!fs.statSync(d).isDirectory()) continue;
    const t = ls(d).filter((f) => /\.(js|html)$/.test(f)).map((f) => lerTexto(path.join(d, f))).join('\n');
    add(t, link('lwc', c), path.join('lwc', c));
  }
  // Aura nao tem nota: entra so como referencia (componente que chama controller Apex)
  for (const c of ls(path.join(SRC, 'aura'))) {
    const d = path.join(SRC, 'aura', c);
    if (!fs.statSync(d).isDirectory()) continue;
    const t = ls(d).filter((f) => /\.(cmp|app|js|evt|intf)$/.test(f)).map((f) => lerTexto(path.join(d, f))).join('\n');
    add(t, `Aura \`${c}\``, path.join('aura', c));
  }
  // formulas e validacoes ficam no objeto: o link aponta para a nota do objeto
  for (const o of ls(path.join(SRC, 'objects'))) {
    for (const [sub, rot] of [['fields', 'fórmula'], ['validationRules', 'validação']]) {
      for (const f of ls(path.join(SRC, 'objects', o, sub))) {
        const nome = f.replace(/\.(field|validationRule)-meta\.xml$/, '');
        const r = objects[o] ? link('obj', o, `${o} (${rot} ${nome})`) : `\`${o}.${nome}\``;
        add(lerTexto(path.join(SRC, 'objects', o, sub, f)), r, path.join('objects', o, sub, f));
      }
    }
  }
  return itens;
}

export function aplicarSaude({ notes, objects, cfg, SRC, STATE, link, tlink, frontmatter, esc, num, DIRS, noteName }) {
  const arq = path.join(STATE, 'saude.json');
  if (!fs.existsSync(arq)) return;
  const saude = JSON.parse(fs.readFileSync(arq, 'utf8'));
  const hist = fs.existsSync(path.join(STATE, 'saude-historico.json')) ? JSON.parse(fs.readFileSync(path.join(STATE, 'saude-historico.json'), 'utf8')) : [];
  const LIM = cfg.saude?.limitePreenchimentoPct ?? 1;
  const IDADE = cfg.saude?.idadeMinimaDias ?? 90;
  const MIN_REG = cfg.saude?.minimoRegistros ?? 50;
  const corte = new Date(Date.now() - IDADE * 864e5).toISOString().slice(0, 10);
  const docs = corpus(SRC, link, objects);
  const objLink = (o, tabela) => (objects[o] ? (tabela ? tlink : link)('obj', o) : `\`${o}\``);

  // referencias de um campo nos metadados (sem a propria definicao do campo). O mesmo nome de campo existe em
  // varios objetos (ex.: Status__c), entao o metadado tambem precisa citar o objeto (Invoice__c, Invoice__r) ou ser dele.
  const refsDe = (o, campo) => {
    const re = new RegExp(`\\b${campo}\\b`, 'i');
    const reObj = new RegExp(`\\b${o}\\b|\\b${o.replace(/__c$/, '')}__r\\b`, 'i');
    const pasta = path.join('objects', o) + path.sep;
    const proprio = path.join('objects', o, 'fields', `${campo}.field-meta.xml`);
    const achados = docs.filter((d) => d.arquivo !== proprio && re.test(d.texto) && (d.arquivo.startsWith(pasta) || reObj.test(d.texto)));
    const refs = [...new Set(achados.filter((d) => !d.teste).map((d) => d.rotulo))].sort();
    refs.testes = achados.filter((d) => d.teste).length;
    return refs;
  };

  const poucos = []; // { o, campo, info, p, refs }
  const vazios = [];
  const soQa = [];
  const erros = [];
  for (const [o, v] of Object.entries(saude.objetos ?? {})) {
    if (v.existe === false) {
      soQa.push(o);
      continue;
    }
    if (v.erro) {
      erros.push([o, v.erro]);
      continue;
    }
    if (!v.total) {
      vazios.push(o);
      continue;
    }
    const baixos = Object.entries(v.campos ?? {})
      .map(([campo, info]) => ({ o, campo, info, p: pct(info.preenchidos, v.total) }))
      .filter((x) => x.p < LIM && (!x.info.criado || x.info.criado <= corte))
      .sort((a, b) => a.p - b.p || a.campo.localeCompare(b.campo));
    for (const x of baixos) x.refs = refsDe(o, x.campo);

    // secao na nota do objeto
    const k = `${DIRS.obj}/${noteName('obj', o)}.md`;
    if (notes[k]) {
      const lim = v.limites ?? {};
      const fmtLim = (l, rot) => (l ? `**${rot}:** ${l.usado} de ${l.max} ${pilulaPct(pct(l.usado, l.max))}` : '');
      const linhaLim = [fmtLim(lim.CustomFields, 'Campos customizados'), fmtLim(lim.RollupSummary, 'Roll-ups'), fmtLim(lim.CustomRelationship, 'Relacionamentos')]
        .filter(Boolean)
        .join(' · ');
      const medidos = Object.keys(v.campos ?? {}).length;
      const secao =
        `${SECAO} (produção, ${saude.geradoEm})\n\n` +
        (linhaLim ? linhaLim + '\n\n' : '') +
        `${num(medidos)} campos medidos em ${num(v.total)} registros` +
        (v.naoMedidos?.length ? ` · ${v.naoMedidos.length} sem medição (fórmula, numeração automática ou texto longo)` : '') +
        ` · [[Org/Saúde da Org|ver a org toda]]\n\n` +
        (v.total < MIN_REG
          ? `_Poucos registros (${v.total}): preenchimento não avaliado._\n\n`
          : baixos.length
            ? `Campos com menos de ${LIM}% preenchido, criados há mais de ${IDADE} dias (caixa de seleção: marcados):\n\n` +
              `| Campo | Tipo | Preenchido | Criado em | Usado em |\n|---|---|---|---|---|\n` +
              baixos
                .map((x) => `| \`${x.campo}\` | ${esc(x.info.tipo)} | ${num(x.info.preenchidos)} (${fmtPct(x.p)}) | ${x.info.criado ?? '-'} | ${x.refs.length ? x.refs.slice(0, 3).map((r) => r.replace('|', '\\|')).join(', ') + (x.refs.length > 3 ? ` +${x.refs.length - 3}` : '') : x.refs.testes ? `_só em ${x.refs.testes} teste(s)_` : '_nenhum metadado_'} |`)
                .join('\n') +
              '\n\n'
            : `_Nenhum campo abaixo de ${LIM}% preenchido._\n\n`);
      notes[k] = notes[k].includes('\n## Record Types') ? notes[k].replace('\n## Record Types', `\n${secao}## Record Types`) : notes[k] + '\n' + secao;
    }
    if (v.total >= MIN_REG) poucos.push(...baixos);
  }

  // link no indice da org, ao lado do uso
  if (notes['_Org.md']) notes['_Org.md'] = notes['_Org.md'].replace(/^(Ultima sincronizacao:.*)$/m, `$1 · [[Org/Saúde da Org|Saúde]]`);

  // ---- nota Saude da Org
  const limOrg = Object.entries(saude.limites ?? {});
  const ant = hist.filter((h) => h.data < saude.geradoEm).pop();
  const tabLimOrg = limOrg.length
    ? '| Limite | Usado | Máximo | Uso | Medição anterior |\n|---|---|---|---|---|\n' +
      limOrg
        .sort((a, b) => pct(b[1].usado, b[1].max) - pct(a[1].usado, a[1].max))
        .map(([k, l]) => `| ${esc(l.rotulo)} | ${num(l.usado)} | ${num(l.max)} | ${pilulaPct(pct(l.usado, l.max))} | ${ant?.limites?.[k] != null ? `${num(ant.limites[k])} (${ant.data})` : '-'} |`)
        .join('\n') +
      '\n'
    : '_Sem medição._\n';
  const comLim = Object.entries(saude.objetos ?? {})
    .filter(([, v]) => v.limites)
    .map(([o, v]) => {
      const l = v.limites;
      const ps = ['CustomFields', 'RollupSummary', 'CustomRelationship'].map((t) => (l[t] ? pct(l[t].usado, l[t].max) : 0));
      return { o, l, maior: Math.max(...ps) };
    })
    .filter((x) => x.maior >= 50)
    .sort((a, b) => b.maior - a.maior);
  const cel = (l) => (l ? `${l.usado}/${l.max} ${pilulaPct(pct(l.usado, l.max))}` : '-');
  const semRef = poucos.filter((x) => !x.refs.length);
  const comRef = poucos.filter((x) => x.refs.length);
  const linhaCampo = (x, refs) =>
    `| ${objLink(x.o, true)} | \`${x.campo}\` | ${esc(x.info.tipo)} | ${num(x.info.preenchidos)} (${fmtPct(x.p)}) | ${x.info.criado ?? '-'} |` +
    (refs ? ` ${x.refs.slice(0, 3).map((r) => r.replace('|', '\\|')).join(', ')}${x.refs.length > 3 ? ` +${x.refs.length - 3}` : ''} |` : '');
  const objsMedidos = Object.values(saude.objetos ?? {}).filter((v) => v.total != null);
  const nMedidos = objsMedidos.reduce((s, v) => s + Object.keys(v.campos ?? {}).length, 0);

  notes[NOTA_SAUDE] =
    frontmatter({ tipo: 'indice', org: saude.org, data: saude.geradoEm, tags: ['org/saude'] }) +
    `# Saúde da Org\n\n` +
    `Medida em **produção** (${saude.org}) em ${saude.geradoEm}, só leitura: contagens, sem ler valor de registro. Roda 1x por semana.\n\n` +
    `**Resumo:** ${num(objsMedidos.length)} objetos e ${num(nMedidos)} campos medidos · ` +
    `${semRef.length} campos sem dado e sem uso nos metadados · ${comRef.length} pouco usados mas referenciados · ` +
    `${comLim.filter((x) => x.maior >= 90).length} objetos no limite de campos, roll-ups ou relacionamentos\n\n` +
    `## Limites da org\n\n${tabLimOrg}\n` +
    `## Limites por objeto\n\nObjetos com algum limite acima de 50%. Roll-up no limite impede criar outro resumo no objeto.\n\n` +
    (comLim.length
      ? '| Objeto | Campos customizados | Roll-ups | Relacionamentos |\n|---|---|---|---|\n' +
        comLim.map((x) => `| ${objLink(x.o, true)} | ${cel(x.l.CustomFields)} | ${cel(x.l.RollupSummary)} | ${cel(x.l.CustomRelationship)} |`).join('\n') +
        '\n\n'
      : '_Nenhum._\n\n') +
    `## Campos sem dado\n\n` +
    `Campos customizados com menos de ${LIM}% dos registros preenchidos (caixa de seleção: marcados), criados há mais de ${IDADE} dias, ` +
    `em objetos com pelo menos ${MIN_REG} registros. "Usado em" procura o nome do campo nos metadados extraídos: flows, Apex, LWC, ` +
    `Lightning Pages, Quick Actions, aprovações, Visualforce, fórmulas e validações. **Não cobre** layouts, relatórios, list views ` +
    `nem integrações externas (ERP, portal): confirmar antes de apagar.\n\n` +
    `### Candidatos a remover (${semRef.length})\n\nSem dado e sem nenhum metadado que use (fora classes de teste).\n\n` +
    (semRef.length
      ? '| Objeto | Campo | Tipo | Preenchido | Criado em | Observação |\n|---|---|---|---|---|---|\n' +
        semRef.map((x) => `${linhaCampo(x, false)} ${x.refs.testes ? `citado só em ${x.refs.testes} classe(s) de teste` : ''} |`).join('\n') +
        '\n\n'
      : '_Nenhum._\n\n') +
    `### Pouco usados, mas referenciados (${comRef.length})\n\nAlgo usa o campo e quase ninguém preenche: automação parada, campo esquecido no processo ou preenchido só em caso raro.\n\n` +
    (comRef.length
      ? '| Objeto | Campo | Tipo | Preenchido | Criado em | Usado em |\n|---|---|---|---|---|---|\n' + comRef.map((x) => linhaCampo(x, true)).join('\n') + '\n\n'
      : '_Nenhum._\n\n') +
    (vazios.length ? `## Objetos sem registro em produção (${vazios.length})\n\n${vazios.sort().map((o) => objLink(o)).join(', ')}\n\n` : '') +
    (soQa.length ? `## Objetos que não existem em produção (${soQa.length})\n\n${soQa.sort().map((o) => objLink(o)).join(', ')}\n\n` : '') +
    (erros.length ? `## Não medidos\n\n${erros.map(([o, e]) => `- ${objLink(o)}: ${esc(e)}`).join('\n')}\n\n` : '') +
    automacaoECodigo({ saude, notes, objects, cfg, docs, link, tlink, esc, num, DIRS }) +
    secAcesso({ saude, notes, link, tlink, esc, num, DIRS, frontmatter });
}

// ---------- acesso: licencas, permissoes fortes, permission sets e perfis sem ninguem ----------
// So contagens por perfil, permission set e licenca. Nenhum usuario e nomeado.
// O mapa de quem da cada permissao forte (e quais contas de integracao estao paradas) vai para a nota
// NOTA_ACESSO, que fica so no cofre: o site.mjs ignora "(restrito)".
const PODER_ROTULO = {
  ModifyAllData: 'Modify All Data (alterar e apagar tudo)',
  ViewAllData: 'View All Data (ver tudo)',
  ManageUsers: 'Manage Users (criar usuários e dar acesso)',
  AssignPermissionSets: 'Assign Permission Sets (dar permission set)',
  ManageProfilesPermissionsets: 'Manage Profiles and Permission Sets (mudar perfis)',
  ViewAllUsers: 'View All Users (ver todos os usuários)',
  ModifyMetadata: 'Modify Metadata (mudar metadados pela API)',
  AuthorApex: 'Author Apex (publicar código)',
  CustomizeApplication: 'Customize Application (mudar configuração)',
  BulkApiHardDelete: 'Bulk API Hard Delete (apagar sem lixeira)',
};
const integracao = (lic) => /integration/i.test(lic);
const convidado = (lic) => /guest/i.test(lic);

function secAcesso({ saude, notes, link, tlink, esc, num, DIRS, frontmatter }) {
  const a = saude.acesso;
  if (!a) return '';
  const temNota = (nome) => Boolean(notes[`${DIRS.perm}/${nome}.md`]);
  const lkPs = (nome, tabela) => (temNota(nome) ? (tabela ? tlink : link)('perm', nome) : `\`${String(nome ?? '').replace(/`/g, "'").replace(/\|/g, '\\|')}\``);
  // "Nome (tipo, pacote x, n)"; n = usuarios ativos, opcional
  const origemTxt = (o, tabela, n) => {
    const cont = n != null ? `, ${n}` : '';
    if (o.origem == null) return `origem não identificada (conferir no Setup${cont})`;
    const nome = o.tipo === 'permission set' && !o.pacote ? lkPs(o.origem, tabela) : esc(o.origem);
    return `${nome} (${o.tipo}${o.pacote ? `, pacote ${esc(o.pacote)}` : ''}${cont})`;
  };
  const linkRestrito = `[[Org/${NOTA_ACESSO.replace(/\.md$/, '')}|${NOTA_ACESSO.replace(/\.md$/, '')}]]`;

  // linha de producao nas notas de permission set (fora do hash)
  for (const p of a.permsets ?? []) {
    const k = `${DIRS.perm}/${p.api}.md`;
    const txt = `${p.ativos} usuário(s) ativo(s) com atribuição direta` + (p.viaGrupo ? ` · ${p.viaGrupo} por grupo` : '');
    if (notes[k]) notes[k] = notes[k].replace(/^(# [^\n]*\n\n)/m, `$1${LINHA} ${txt} · [[Org/Saúde da Org|ver saúde]]\n\n`);
  }

  // licencas. "Sem login" so para licenca de pessoa: integracao fica na nota restrita, convidado de site nao faz login.
  const lics = (a.licencas ?? [])
    .filter((l) => l.usadas > 0)
    .map((l) => ({ ...l, semLogin: a.porLicenca?.[l.nome]?.semLogin ?? null, pessoa: !integracao(l.nome) && !convidado(l.nome) }))
    .sort((x, y) => y.usadas - x.usadas);
  const pessoasParadas = lics.filter((l) => l.pessoa).reduce((s, l) => s + (l.semLogin ?? 0), 0);
  const licPs = (a.licencasPs ?? []).sort((x, y) => pct(y.usadas, y.total) - pct(x.usadas, x.total));
  const poderes = Object.entries(PODER_ROTULO).filter(([k]) => a.poderes?.[k]);
  const psSem = (a.permsets ?? []).filter((p) => !p.ativos && !p.viaGrupo).sort((x, y) => x.api.localeCompare(y.api));
  const perfisSem = (a.perfis ?? []).filter((p) => p.customizado && !p.ativos && p.nome !== '-').sort((x, y) => x.nome.localeCompare(y.nome));
  const somaPerfis = (a.perfis ?? []).reduce((s, p) => s + p.ativos, 0);

  // ---- nota restrita (so no cofre)
  const chave = (o) => `${o.tipo}|${o.origem}`;
  const comMAD = new Set((a.poderes?.ModifyAllData?.origens ?? []).map(chave));
  const modTudo = (a.modificarTudo ?? []).filter((m) => !comMAD.has(chave(m)));
  const modCom = modTudo.filter((m) => m.ativos > 0).sort((x, y) => y.objetos - x.objetos);
  // sem ninguem ativo: so os da org (pacote interno da Salesforce e origem nao resolvida so poluem a lista)
  const modSem = modTudo.filter((m) => !m.ativos && m.origem != null && !m.pacote);
  const origens = (k) => {
    const os = [...(a.poderes[k].origens ?? [])].sort((x, y) => y.ativos - x.ativos);
    return os.map((o) => origemTxt(o, true, o.ativos)).join(', ') || '-';
  };
  const perfisDaLic = (lic) => new Set((a.perfis ?? []).filter((p) => p.licenca === lic).map((p) => p.nome));
  const poderesDoPerfil = (perfis) =>
    poderes.filter(([k]) => (a.poderes[k].origens ?? []).some((o) => o.tipo === 'perfil' && perfis.has(o.origem))).map(([k]) => k);
  const integParadas = lics
    .filter((l) => integracao(l.nome) && l.semLogin)
    .map((l) => {
      const perfis = perfisDaLic(l.nome);
      const mods = (a.modificarTudo ?? []).filter((m) => m.tipo === 'perfil' && perfis.has(m.origem)).reduce((s, m) => s + m.objetos, 0);
      return { ...l, poderes: poderesDoPerfil(perfis), mods };
    });

  notes[NOTA_ACESSO] =
    frontmatter({ tipo: 'indice', org: saude.org, data: saude.geradoEmAutomacao ?? saude.geradoEm, tags: ['org/saude', 'restrito'] }) +
    `# Acesso (restrito)\n\n` +
    `${MARCA}\n` +
    `**Só no cofre.** Esta nota não vai para o site: mostra quem dá cada permissão forte e quais contas de integração estão paradas. ` +
    `Não copiar para fora do cofre. Medida em produção (${saude.org}) em ${saude.geradoEmAutomacao ?? saude.geradoEm}; só contagens, nenhum usuário nomeado. ` +
    `Resumo público em [[Org/Saúde da Org|Saúde da Org]].\n\n` +
    `## Permissões fortes: de onde vêm\n\nUsuários ativos por origem. Um usuário pode estar em mais de uma origem. Lista não exaustiva.\n\n` +
    (poderes.length
      ? '| Permissão | Usuários ativos | Vem de (usuários) |\n|---|---|---|\n' + poderes.map(([k, r]) => `| ${r} | ${a.poderes[k].ativos} | ${origens(k)} |`).join('\n') + '\n\n'
      : '_Sem medição._\n\n') +
    `## "Modificar todos" em objetos (${modCom.length})\n\nPerfis e permission sets (inclusive de pacote) que dão "Modificar todos" em algum objeto, ` +
    `fora os que já têm Modify All Data: quem tem altera e apaga qualquer registro daquele objeto, sem olhar o dono. ` +
    `Pacotes \`force\` e \`sfdcInternalInt\` são da própria Salesforce, dados a usuários de sistema da plataforma: não dá para mudar.\n\n` +
    (modCom.length
      ? '| Origem | Objetos | Usuários ativos |\n|---|---|---|\n' + modCom.map((m) => `| ${origemTxt(m, true)} | ${m.objetos} | ${m.ativos} |`).join('\n') + '\n\n'
      : '_Nenhum._\n\n') +
    (modSem.length ? `Também dão "Modificar todos", mas hoje sem ninguém ativo: ${modSem.map((m) => origemTxt(m)).join(', ')}.\n\n` : '') +
    `## Contas de integração paradas (${integParadas.reduce((s, l) => s + l.semLogin, 0)})\n\n` +
    `Contas ativas de licença de integração sem login há 90 dias. Conta parada com permissão forte é alvo: se não for usada, desativar.\n\n` +
    (integParadas.length
      ? '| Licença | Paradas / ativas | Permissões fortes do perfil | "Modificar todos" (objetos) |\n|---|---|---|---|\n' +
        integParadas
          .map((l) => `| ${esc(l.nome)} | ${l.semLogin} / ${a.porLicenca?.[l.nome]?.ativos ?? '-'} | ${l.poderes.join(', ') || '-'} | ${l.mods || '-'} |`)
          .join('\n') +
        '\n\n'
      : '_Nenhuma._\n\n');

  // ---- secao publica na nota Saude da Org
  return (
    `## Acesso\n\n` +
    `**Usuários ativos:** ${a.ativos ?? '-'} · ${pessoasParadas} pessoa(s) com licença e sem login há 90 dias · ` +
    `${a.poderes?.ModifyAllData?.ativos ?? '-'} com Modify All Data · ${psSem.length} permission sets sem ninguém\n\n` +
    `Só contagens por perfil, permission set e licença: nenhum usuário é nomeado. Quem é quem: Setup > Users. ` +
    `De onde vem cada permissão forte e as contas de integração paradas: nota ${linkRestrito}, só no cofre.\n\n` +
    (a.ativos && somaPerfis < a.ativos ? `_${a.ativos - somaPerfis} usuário(s) ativo(s) em perfil que a consulta não identifica._\n\n` : '') +
    `### Licenças em uso\n\nPessoa ativa que não entra há 90 dias ocupa licença à toa. Licenças de integração e de convidado de site ficam sem essa coluna.\n\n` +
    (lics.length
      ? '| Licença | Usadas | Total | Uso | Pessoas sem login há 90 dias |\n|---|---|---|---|---|\n' +
        lics.map((l) => `| ${esc(l.nome)} | ${num(l.usadas)} | ${num(l.total)} | ${pilulaPct(pct(l.usadas, l.total))} | ${l.pessoa && l.semLogin != null ? l.semLogin : '-'} |`).join('\n') +
        '\n\n'
      : '_Sem medição._\n\n') +
    (licPs.length ? `Licenças de permission set em uso: ` + licPs.map((l) => `${esc(l.nome)} ${num(l.usadas)}/${num(l.total)}`).join(' · ') + '\n\n' : '') +
    `### Permissões fortes\n\nUsuários ativos com cada permissão. Modify All Data e View All Data passam por cima do compartilhamento: manter o mínimo. Lista não exaustiva.\n\n` +
    (poderes.length ? '| Permissão | Usuários ativos |\n|---|---|\n' + poderes.map(([k, r]) => `| ${r} | ${a.poderes[k].ativos} |`).join('\n') + '\n\n' : '_Sem medição._\n\n') +
    `### Permission sets sem ninguém (${psSem.length})\n\nCriados na org (fora pacotes), sem usuário ativo atribuído, direto ou por grupo. Se não forem voltar, podem sair.\n\n` +
    (psSem.length ? psSem.map((p) => lkPs(p.api)).join(', ') + '\n\n' : '_Nenhum._\n\n') +
    `### Perfis customizados sem usuário ativo (${perfisSem.length})\n\n` +
    (perfisSem.length ? perfisSem.map((p) => `${esc(p.nome)} (${esc(p.licenca)})`).join(', ') + '\n\n' : '_Nenhum._\n\n')
  );
}

// ---------- automacao, codigo e erros ----------
function automacaoECodigo({ saude, notes, objects, cfg, docs, link, tlink, esc, num, DIRS }) {
  const { automacao, codigo, erros } = saude;
  if (!automacao && !codigo) return '';
  const temNota = (kind, nome) => Boolean(notes[`${DIRS[kind]}/${nome}.md`]);
  const lk = (kind, nome, tabela) => (temNota(kind, nome) ? (tabela ? tlink : link)(kind, nome) : `\`${nome}\``);
  const pctCob = (x) => (x.cobertas != null ? pct(x.cobertas, x.cobertas + x.descobertas) : null);
  const API_MIN = cfg.saude?.apiMinima ?? 50;
  const VERSOES_MAX = cfg.saude?.versoesFlowMax ?? 10;

  // linha de producao nas notas de Apex, trigger e flow (fica fora do hash)
  const poeLinha = (kind, nome, txt) => {
    const k = `${DIRS[kind]}/${nome}.md`;
    if (notes[k]) notes[k] = notes[k].replace(/^(# [^\n]*\n\n)/m, `$1${LINHA} ${txt} · [[Org/Saúde da Org|ver saúde]]\n\n`);
  };
  for (const c of codigo?.classes ?? []) {
    const p = pctCob(c);
    poeLinha('apex', c.nome, `API ${c.api}` + (p != null ? ` · cobertura ${fmtPct(p)}` : ' · sem cobertura medida') + (c.ativa ? '' : ' · inativa'));
  }
  for (const t of automacao?.triggers ?? []) {
    const p = pctCob(t);
    poeLinha('trigger', t.nome, `${t.ativo ? 'ativo' : 'inativo'} · API ${t.api}` + (p != null ? ` · cobertura ${fmtPct(p)}` : ''));
  }
  for (const f of automacao?.flows ?? []) poeLinha('flow', f.nome, `${f.ativo ? 'ativo' : 'inativo'}` + (f.versoes ? ` · ${f.versoes} versões` : ''));

  // --- automacao
  const flows = automacao?.flows ?? [];
  const pb = flows.filter((f) => f.tipo === 'Workflow');
  const inativos = flows.filter((f) => !f.ativo && f.tipo !== 'Workflow');
  const muitasVersoes = flows.filter((f) => (f.versoes ?? 0) >= VERSOES_MAX).sort((a, b) => b.versoes - a.versoes);
  const porTipo = {};
  for (const f of flows) {
    const t = f.tipo === 'Workflow' ? 'Process Builder' : f.gatilho?.startsWith('Record') ? 'Flow de registro' : f.gatilho === 'Scheduled' ? 'Flow agendado' : f.tipo === 'Flow' ? 'Flow de tela' : 'Flow autolançado';
    porTipo[t] ??= { ativos: 0, inativos: 0 };
    porTipo[t][f.ativo ? 'ativos' : 'inativos']++;
  }
  // automacao por objeto: triggers ativos + flows de registro ativos + Process Builder ativo + Workflow Rules
  const porLabel = new Map([
    ...Object.entries(objects).map(([o, v]) => [String(v?.meta?.label ?? o).toLowerCase(), o]),
    ...Object.entries(automacao?.rotulos ?? {}),
  ]);
  const porObj = {};
  const conta = (o, campo) => {
    porObj[o] ??= { triggers: 0, flows: 0, pb: 0, wfr: 0 };
    porObj[o][campo]++;
  };
  for (const t of (automacao?.triggers ?? []).filter((t) => t.ativo)) conta(t.objeto, 'triggers');
  for (const f of flows.filter((f) => f.ativo && f.objeto && (f.gatilho?.startsWith('Record') || f.tipo === 'Workflow'))) {
    conta(porLabel.get(f.objeto.toLowerCase()) ?? f.objeto, f.tipo === 'Workflow' ? 'pb' : 'flows');
  }
  for (const [o, n] of Object.entries(automacao?.workflowRules ?? {})) for (let i = 0; i < n; i++) conta(o, 'wfr');
  const objsAuto = Object.entries(porObj)
    .map(([o, v]) => ({ o, ...v, total: v.triggers + v.flows + v.pb + v.wfr }))
    .filter((x) => x.total >= 3 || x.triggers > 1 || (x.pb && (x.flows || x.triggers)))
    .sort((a, b) => b.total - a.total);
  const alertaObj = (x) =>
    [x.triggers > 1 && 'mais de um trigger', x.pb && 'Process Builder ativo', x.pb && (x.flows || x.triggers) && 'PB junto com flow/trigger'].filter(Boolean).join(', ');

  const secAuto =
    `## Automação\n\n` +
    `| Tipo | Ativos | Inativos |\n|---|---|---|\n` +
    Object.entries(porTipo)
      .sort()
      .map(([t, v]) => `| ${t} | ${v.ativos} | ${v.inativos} |`)
      .join('\n') +
    `\n\nWorkflow Rules fora de pacote gerenciado: ${Object.values(automacao?.workflowRules ?? {}).reduce((s, n) => s + n, 0)}.\n\n` +
    `### Process Builder (${pb.length})\n\nLegado: a Salesforce não dá mais suporte. Migrar para flow de registro (ferramenta "Migrate to Flow").\n\n` +
    (pb.length ? pb.map((f) => `- ${lk('flow', f.nome)}: ${f.ativo ? '**ativo**' : 'inativo'}${f.objeto ? ` · ${esc(f.objeto)}` : ''}`).join('\n') + '\n\n' : '_Nenhum._\n\n') +
    `### Objetos com mais automação (${objsAuto.length})\n\nVárias automações no mesmo objeto deixam a ordem de execução difícil de prever e somam nos limites de cada transação.\n\n` +
    (objsAuto.length
      ? '| Objeto | Triggers | Flows de registro | Process Builder | Workflow Rules | Atenção |\n|---|---|---|---|---|---|\n' +
        objsAuto.map((x) => `| ${objects[x.o] ? tlink('obj', x.o) : esc(x.o)} | ${x.triggers} | ${x.flows} | ${x.pb} | ${x.wfr} | ${alertaObj(x)} |`).join('\n') +
        '\n\n'
      : '_Nenhum._\n\n') +
    `### Flows com ${VERSOES_MAX} versões ou mais (${muitasVersoes.length})\n\nCada flow aceita até 50 versões. Apagar as antigas inativas libera espaço e limpa o histórico.\n\n` +
    (muitasVersoes.length ? '| Flow | Versões | Ativo |\n|---|---|---|\n' + muitasVersoes.map((f) => `| ${lk('flow', f.nome, true)} | ${f.versoes} | ${f.ativo ? 'sim' : 'não'} |`).join('\n') + '\n\n' : '_Nenhum._\n\n') +
    `### Flows inativos (${inativos.length})\n\nSem versão ativa. Se não forem voltar, podem sair da org.\n\n` +
    (inativos.length ? inativos.map((f) => `${lk('flow', f.nome)} (${f.alterado})`).join(', ') + '\n\n' : '_Nenhum._\n\n');

  // --- codigo
  const classes = codigo?.classes ?? [];
  const testes = new Set(docs.filter((d) => d.teste).map((d) => path.basename(d.arquivo, '.cls')));
  const reais = classes.filter((c) => !testes.has(c.nome) && c.ativa);
  const semCob = reais.filter((c) => c.cobertas === 0 && c.descobertas > 0).sort((a, b) => b.descobertas - a.descobertas);
  const baixa = reais.filter((c) => c.cobertas > 0 && pctCob(c) < 75).sort((a, b) => b.descobertas - a.descobertas);
  const apiVelha = [...reais, ...(automacao?.triggers ?? [])].filter((c) => c.api && c.api < API_MIN).sort((a, b) => a.api - b.api);
  // classe sem uso: nenhum outro metadado cita o nome (fora as classes de teste) e nao e ponto de entrada externo
  const porArquivo = new Map(docs.map((d) => [d.arquivo, d]));
  const entrada = /\bglobal\b|@RestResource|\bwebservice\b|implements[^{]*\b(Schedulable|Messaging\.InboundEmailHandler|Auth\.RegistrationHandler|SandboxPostCopy|InstallHandler|Process\.Plugin)\b/i;
  const semUso = reais
    .filter((c) => {
      const proprio = porArquivo.get(path.join('classes', `${c.nome}.cls`));
      if (!proprio || entrada.test(proprio.texto)) return false;
      const re = new RegExp(`\\b${c.nome}\\b`, 'i');
      return !docs.some((d) => d !== proprio && !d.teste && re.test(d.texto));
    })
    .sort((a, b) => a.nome.localeCompare(b.nome));
  const linhasCob = (lista) =>
    '| Classe | Linhas sem cobertura | Cobertura | API |\n|---|---|---|---|\n' +
    lista.map((c) => `| ${lk('apex', c.nome, true)} | ${num(c.descobertas)} | ${fmtPct(pctCob(c))} | ${c.api} |`).join('\n') +
    '\n\n';
  const cobOrg = codigo?.coberturaOrg;
  const secCodigo =
    `## Código\n\n` +
    `**Cobertura de testes da org:** ${cobOrg != null ? `<span class="situacao s-${cobOrg >= 75 ? 'resolvido' : 'erro'}">${cobOrg}%</span>` : '-'} ` +
    `(mínimo de 75% para publicar em produção) · ${reais.length} classes, ${testes.size} de teste\n\n` +
    `A cobertura vem da última vez que os testes rodaram na org` +
    (codigo?.coberturaAtualizada ? ` (registro mais recente: ${codigo.coberturaAtualizada}; ${num(codigo.coberturaRegistros)} classes e triggers com medição)` : '') +
    `. Classe publicada sem rodar os testes depois aparece com 0% ou sem medição. Rodar todos os testes (Setup > Apex Test Execution) atualiza os números.\n\n` +
    `### Classes sem nenhuma cobertura (${semCob.length})\n\n` +
    (semCob.length ? linhasCob(semCob.slice(0, 25)) + (semCob.length > 25 ? `_E mais ${semCob.length - 25}._\n\n` : '') : '_Nenhuma._\n\n') +
    `### Cobertura abaixo de 75% (${baixa.length})\n\n` +
    (baixa.length ? linhasCob(baixa.slice(0, 25)) + (baixa.length > 25 ? `_E mais ${baixa.length - 25}._\n\n` : '') : '_Nenhuma._\n\n') +
    `### Versão de API antiga (abaixo de ${API_MIN}) (${apiVelha.length})\n\nVersões 30 e anteriores foram desligadas pela Salesforce; as antigas perdem recursos e correções.\n\n` +
    (apiVelha.length ? apiVelha.map((c) => `${lk(c.objeto ? 'trigger' : 'apex', c.nome)} (${c.api})`).join(', ') + '\n\n' : '_Nenhuma._\n\n') +
    `### Classes possivelmente sem uso (${semUso.length})\n\nNenhum flow, classe, trigger, LWC, Aura, página ou Quick Action cita o nome (fora classes de teste), e a classe não é ponto de entrada externo (global, REST, agendável). Confirmar antes de apagar: pode ser chamada por job agendado, script anônimo ou integração.\n\n` +
    (semUso.length ? semUso.map((c) => lk('apex', c.nome)).join(', ') + '\n\n' : '_Nenhuma._\n\n');

  // --- erros e rotinas
  const jobs = erros?.jobs ?? [];
  const ag = erros?.agendados ?? [];
  const estados = {};
  for (const a of ag) estados[a.estado] = (estados[a.estado] ?? 0) + 1;
  const fora = ag.filter((a) => !['WAITING', 'ACQUIRED', 'EXECUTING'].includes(a.estado));
  const secErros =
    `## Erros e rotinas\n\n` +
    `### Jobs Apex com falha nos últimos 7 dias (${jobs.length})\n\nSó contagem por classe; a mensagem de erro não é lida. Detalhes em Setup > Apex Jobs.\n\n` +
    (jobs.length
      ? '| Classe | Tipo | Status | Jobs | Erros |\n|---|---|---|---|---|\n' +
        jobs
          .sort((a, b) => b.erros - a.erros || b.jobs - a.jobs)
          .map((j) => `| ${lk('apex', j.classe, true)} | ${esc(j.tipo)} | ${esc(j.status)} | ${j.jobs} | ${j.erros} |`)
          .join('\n') +
        '\n\n'
      : '_Nenhum._\n\n') +
    `### Jobs agendados (${ag.length})\n\n${Object.entries(estados).map(([e, n]) => `${e}: ${n}`).join(' · ') || '-'}\n\n` +
    (fora.length
      ? `Fora do normal (pausados, com erro ou bloqueados):\n\n| Job | Tipo | Estado | Última execução |\n|---|---|---|---|\n` +
        fora.map((a) => `| ${esc(a.nome)} | ${esc(a.tipo)} | ${a.estado} | ${a.anterior || '-'} |`).join('\n') +
        '\n\n'
      : '');

  return `---\n\n_Automação, código e erros medidos em ${saude.geradoEmAutomacao ?? saude.geradoEm}._\n\n` + secAuto + secCodigo + secErros;
}
