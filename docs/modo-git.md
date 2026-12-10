# Modo Git: registrar ideias sem o cofre sincronizado

Para quem não tem o cofre do Obsidian no computador (sem Obsidian Sync, sem pasta compartilhada). A pessoa baixa só o conteúdo do repositório do site pelo Git, registra ideias com o Claude Code e envia por push. O sync de quem cuida do cofre traz essas ideias para o cofre.

Nada roda sozinho no computador da pessoa: sem rotina agendada, sem janela abrindo.

## Como funciona

```
colega                          repo do site (privado)           quem cuida do cofre
/wallstorm-vault:cofre  --->  clone parcial (content/)
"registra essa ideia"   --->  commit + push em content/Ideias
                                                      <---  sync: site.mjs --push
                                                            git pull no repo do site
                                                            copia ideia nova para Ideias/ do cofre
                                                            publica o site (ideia em "Aguardando análise")
```

1. O comando `/wallstorm-vault:cofre <URL>` (plugin em `plugin/wallstorm-vault`) faz um clone parcial do repositório do site, só a pasta `content/`, em `./cofre` dentro da pasta de trabalho.
2. A skill `cofre-de-ideias` acha o cofre em `cofre/content`, atualiza a cópia, analisa a ideia seguindo `_Agente/Como analisar.md` e grava **só a nota nova** em `content/Ideias/`, com a análise e `analise: pendente`. Depois faz commit e push.
3. No próximo sync, `sync/site.mjs --push` faz `git pull` no repositório do site e copia para `Ideias/` do cofre cada ideia que nunca foi exportada por ele (lista em `sync/.state/site-exportado.json`).
4. A ideia aparece em "Aguardando análise" na página inicial. Quem cuida do cofre liga a ideia às outras notas e registra no `Registro de análises`.

## Preparar (quem cuida do cofre)

1. Site publicado com repositório próprio e privado (veja [Site e Ações MCP](site.md)) e `site.publicar: true`.
2. No `config.yml`, inclua `_Agente` e `Templates` em `site.pastasCofre`. A skill precisa deles na cópia Git; o Quartz não publica essas pastas (`ignorePatterns` em `site/quartz.config.ts`).
   ```yaml
   site:
     pastasCofre: [Ideias, Projetos, Sistemas, Objetos, _Agente, Templates]
   ```
3. Rode um sync com push. Ele cria `sync/.state/site-exportado.json`. **Sem esse arquivo, nenhuma ideia vinda do Git é importada**: é o que separa "ideia nova de um colega" de "nota que o próprio sync publicou".
4. Dê escrita no repositório do site a quem vai usar o modo Git. A permissão vale para o repositório inteiro.
5. Publique o plugin `plugin/wallstorm-vault` para o time (biblioteca da organização no Claude, ou um marketplace próprio).

O sync é manual por padrão: `/sync` no Claude Code (comando em `.claude/commands/sync.md`) ou `npm run sync` em `sync/`. A rotina agendada (`sync/agendar.ps1`) é opcional e roda escondida (`conhost --headless`). As ideias do Git só chegam ao cofre quando o sync roda.

## Usar (colega)

**Precisa de:** Claude Code, Git, acesso de escrita ao repositório do site e login no Git (no GitHub: `gh auth login`).

1. Instale o plugin `wallstorm-vault`.
2. Crie uma pasta de trabalho, abra o Claude Code nela e aceite o aviso de confiança.
3. Rode `/wallstorm-vault:cofre <URL do repositório do site>`. O cofre fica em `cofre/content`.
4. Peça "registra essa ideia: ...". A skill responde com veredito, relações e sugestões, e só diz "enviada" depois que o push deu certo.
5. Para atualizar a cópia sem registrar nada: rode `/wallstorm-vault:cofre` de novo.

## Regras e travas

- O colega só grava notas novas em `Ideias/`. Não edita notas de outras pessoas nem `Org/`.
- Edição pelo Git de uma nota que o sync já publicou não entra no cofre: o próximo sync volta o site ao que está no cofre.
- Push recusado (alguém enviou antes): a skill faz `pull --rebase`, confere se chegou ideia igual e envia de novo.
- Conflito no rebase (ex.: mesma ideia com o mesmo nome): `rebase --abort`; a nota fica só no computador e a skill avisa.
- Commit que não subiu fica pendente: no próximo pedido a skill envia antes de tudo.
- Na importação, fica de fora (com aviso no log do sync) a nota sem `tipo: ideia`, com nome já usado no cofre ou com cara de segredo ou de e-mail pessoal. Nada no cofre é sobrescrito.
- O push do site também envia commits de syncs anteriores que falharam, e faz rebase com `--autostash` quando é recusado.

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| `/wallstorm-vault:cofre` falha com "Repository not found" ou pede senha | Falta acesso ao repositório ou login no Git |
| "Não achei o cofre" | Rodar `/wallstorm-vault:cofre` na pasta de trabalho, ou conferir o aviso de confiança |
| Ideia enviada não aparece no site | Ela entra no próximo sync de quem cuida do cofre |
| Log do sync: "veio do Git com nome já usado no cofre" | Já existe nota com esse nome. Renomear no repositório do site e rodar o sync de novo |
| Log do sync: "git pull falhou" | O sync segue; as ideias do Git entram no próximo. Conferir acesso do repositório do site |
| Push do site falha com a conta errada | Com várias contas no GitHub CLI, fixe a conta só no repositório do site: `git -C site config --local --add credential.https://github.com.helper ''` e depois `git -C site config --local --add credential.https://github.com.helper '!f() { test "$1" = get && echo username=SUA_CONTA && echo "password=$(gh auth token --user SUA_CONTA)"; }; f'` (a linha vazia zera o helper global) |
