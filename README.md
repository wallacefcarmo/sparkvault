<p align="center">
  <img src="docs/assets/wallstorm-vault-banner.svg" alt="WallStorm Vault" width="840" />
</p>

<h1 align="center">WallStorm Vault</h1>

<p align="center">
  Documentação viva da sua org Salesforce no <a href="https://obsidian.md">Obsidian</a>, ligada às ideias e projetos do time — com painel web Lightning e ações ao vivo via MCP.
</p>

<p align="center">
  <a href="https://github.com/wallacefcarmo/wallstorm-vault/actions/workflows/ci.yml"><img src="https://github.com/wallacefcarmo/wallstorm-vault/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licença-MIT-7c3aed" alt="Licença MIT" /></a>
  <img src="https://img.shields.io/badge/Node.js-22%2B-059669" alt="Node.js 22+" />
  <img src="https://img.shields.io/badge/Salesforce-Somente%20Leitura-0176d3" alt="Salesforce Somente Leitura" />
</p>

---

O WallStorm Vault baixa os metadados da org pelo `sf` CLI e gera uma nota Markdown para cada objeto, flow, classe Apex, trigger, LWC, permission set, Lightning Page, Quick Action, Approval Process e página Visualforce. As notas se ligam entre si ("Referenciado por") e desenham diagramas Mermaid de flows. A cada sincronização, o Changelog registra o que mudou na org.

Opcionalmente, ele também:
- mede o **uso** da org: registros criados por objeto e atividade dos usuários;
- mede a **saúde** da org: campos sem dado, limites, automação, cobertura de código e acesso;
- publica tudo num **portal web** com login (Quartz + nginx + `oauth2-proxy`), com tema no estilo Lightning e identidade WallStorm;
- executa **ações ao vivo via MCP** direto na tela do portal (aba **Ações**): **Analisar Saúde da Org** (Salesforce Security Health Check + resumo WallStorm Vault) e **Verificar usuários inativos há mais de X dias** (SOQL parametrizado, resumo por perfil/licença e exportação CSV).

Tudo é **somente leitura** na org. Nenhum dado de negócio de registro é copiado: só metadados, contagens e consultas de governança.

## Arquitetura

```mermaid
flowchart LR
  SF["Org Salesforce\n(somente leitura)"] -->|sf CLI / Metadata & SOQL| SYNC["sync/\n(Node 22, ESM)"]
  SYNC -->|gera notas + Changelog| VAULT["Cofre Obsidian\n(Org/ + Ideias + Projetos)"]
  VAULT -->|contexto estruturado| AI["Agente de IA\n(análise de ideias)"]
  VAULT -->|sync/site.mjs| SITE["Portal Web Quartz\n(Nginx + oauth2-proxy)"]
  SITE <-->|/api/* via MCP| MCP["Micro-backend MCP\n(Health Check + Usuários Inativos)"]
  MCP -->|somente leitura| SF
```

## O que você ganha

- Perguntar "o que mexe no campo X?" e achar a resposta num link, sem abrir o Setup.
- Ver no Changelog o que mudou na org desde ontem, inclusive pelo Setup Audit Trail.
- Registrar ideias no cofre e ligar cada uma aos objetos e automações que ela afeta.
- Dar a um agente de IA (Claude Code ou outro) um mapa da org para analisar ideias. Veja [docs/cofre.md](docs/cofre.md).
- Rodar Health Check e levantar usuários inativos sob demanda direto no portal com login Entra ID.

## Início rápido

Requisitos: Node.js 22+, [Salesforce CLI](https://developer.salesforce.com/tools/salesforcecli) e Git.

```bash
git clone https://github.com/wallacefcarmo/wallstorm-vault.git
cd wallstorm-vault/sync
npm ci
npm test                      # gera notas de exemplo e testa a API MCP sem precisar de org
sf org login web -a MinhaOrg  # entra na org (use -r https://test.salesforce.com para sandbox)
cd ..
cp config.example.yml config.yml
cd sync
npm run sync
```

As notas aparecem em `vault/Org`. Abra a pasta `vault` como cofre no Obsidian, ou aponte `cofreDestino` para o cofre do time.

Passo a passo completo: [docs/instalacao.md](docs/instalacao.md).

## Documentação

| Guia | Conteúdo |
|---|---|
| [Instalação](docs/instalacao.md) | Do zero ao primeiro sync, rotina agendada e hook pós-deploy |
| [Configuração](docs/configuracao.md) | Todas as chaves do `config.yml` |
| [Cofre e ideias](docs/cofre.md) | Estrutura do cofre, modelo de ideia, uso com agente de IA |
| [Modo Git](docs/modo-git.md) | Registrar ideias pelo Claude Code sem o cofre sincronizado (plugin, Git, importação no sync) |
| [Uso e saúde da org](docs/uso-e-saude.md) | O que é medido, quanto demora, o que fica de fora |
| [Site e Ações MCP](docs/site.md) | Publicar com login (Docker, Entra ID) e habilitar ações ao vivo via MCP |

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `sync/` | Scripts Node: `sync.mjs` (orquestra), `retrieve.mjs`, `generate.mjs`, `publish.mjs`, `uso.mjs`, `saude.mjs`, `site.mjs`, `deploy-sync.mjs`, `exec.mjs`, `agendar.ps1` |
| `salesforce/` | Projeto sfdx só para o retrieve (`manifest/package.xml`) |
| `site/` | Modelo do portal: Quartz, tema Lightning, componentes (`Acoes.tsx`, `Paineis.tsx`, `Classificador.tsx`...), micro-backend MCP (`api/`), Dockerfile, login |
| `plugin/wallstorm-vault/` | Plugin do Claude Code: skill `cofre-de-ideias` e comando `/wallstorm-vault:cofre` (modo Git) |
| `cofre-exemplo/` | Cofre Obsidian de exemplo: modelos de ideia e projeto, guia do agente, painel |
| `exemplo/` | Metadados fictícios para o teste |

Ficam fora do Git: `config.yml`, `vault/`, `salesforce/force-app/`, `sync/.state/`, `site/content/`.

## Segurança e privacidade

- Só leitura na org: `sf project retrieve`, SOQL e contagens.
- Código Apex, markup Visualforce, valores de constantes de flow e registros de Custom Metadata não vão para as notas.
- E-mail, telefone e Ids que aparecem no Setup Audit Trail são mascarados.
- Antes de publicar o site, o `sync/site.mjs` aborta se achar algo com cara de senha, token ou e-mail pessoal, e ignora arquivos/pastas com `(restrito)`.
- O container falha fechado (`503`) sem Entra ID, e o micro-backend MCP (`127.0.0.1:8081`) falha fechado sem configuração de org.
- As notas descrevem a **sua** org. Elas vão para um cofre ou repositório **privado**, nunca para este repositório.

Mais em [SECURITY.md](SECURITY.md).

## Contribuir

Contribuições são bem-vindas. Leia [CONTRIBUTING.md](CONTRIBUTING.md). Regra principal: nada de dado de org real em issue, PR ou teste.

## Licença

[MIT](LICENSE). WallStorm Vault não é afiliado à Salesforce nem ao Obsidian. Salesforce, Lightning e Apex são marcas da Salesforce, Inc.

<p align="center">
  <img src="docs/assets/wallstorm-avatar.png" alt="WallStorm" width="28" height="28" />
  <sub>Suíte <strong>WallStorm</strong> · criado por <a href="https://github.com/wallacefcarmo">@wallacefcarmo</a></sub>
</p>
