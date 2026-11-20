# ⚡ Sparkvault

Documentação viva da sua org Salesforce dentro de um cofre do [Obsidian](https://obsidian.md), ligada às ideias e projetos do time.

O Sparkvault baixa os metadados da org pelo `sf` CLI e gera uma nota Markdown para cada objeto, flow, classe Apex, trigger, LWC, permission set, Lightning Page, Quick Action, Approval Process e página Visualforce. As notas se ligam entre si ("Referenciado por"). A cada sincronização, o Changelog registra o que mudou na org.

Opcionalmente, ele também:
- mede o **uso** da org: registros criados por objeto e atividade dos usuários;
- mede a **saúde** da org: campos sem dado, limites, automação, cobertura de código e acesso;
- publica tudo num **site** com login (Quartz + nginx + oauth2-proxy), com tema no estilo Lightning e marca roxa.

Tudo é **somente leitura** na org. Nenhum dado de registro é copiado: só metadados e contagens.

## O que você ganha

- Perguntar "o que mexe no campo X?" e achar a resposta num link, sem abrir o Setup.
- Ver no Changelog o que mudou na org desde ontem, inclusive pelo Setup Audit Trail.
- Registrar ideias no cofre e ligar cada uma aos objetos e automações que ela afeta.
- Dar a um agente de IA (Claude Code, por exemplo) um mapa da org para analisar ideias. Veja [docs/cofre.md](docs/cofre.md).

## Início rápido

Requisitos: Node.js 22+, [Salesforce CLI](https://developer.salesforce.com/tools/salesforcecli) e Git.

```bash
git clone https://github.com/<voce>/sparkvault.git
cd sparkvault/sync
npm ci
npm test                      # gera notas de exemplo sem precisar de org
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
| [Uso e saúde da org](docs/uso-e-saude.md) | O que é medido, quanto demora, o que fica de fora |
| [Site](docs/site.md) | Publicar com login (Docker, Entra ID) |

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `sync/` | Scripts Node: `sync.mjs` (orquestra), `retrieve.mjs`, `generate.mjs`, `publish.mjs`, `uso.mjs`, `saude.mjs`, `site.mjs`, `deploy-sync.mjs`, `agendar.ps1` |
| `salesforce/` | Projeto sfdx só para o retrieve (`manifest/package.xml`) |
| `site/` | Modelo do site: Quartz, tema, componentes, Dockerfile, login |
| `cofre-exemplo/` | Cofre Obsidian de exemplo: modelos de ideia e projeto, guia do agente, painel |
| `exemplo/` | Metadados fictícios para o teste |

Ficam fora do Git: `config.yml`, `vault/`, `salesforce/force-app/`, `sync/.state/`, `site/content/`.

## Segurança e privacidade

- Só leitura na org: `sf project retrieve`, SOQL e contagens.
- Código Apex, markup Visualforce, valores de constantes de flow e registros de Custom Metadata não vão para as notas.
- E-mail, telefone e Ids que aparecem no Setup Audit Trail são mascarados.
- Antes de publicar o site, o `site.mjs` aborta se achar algo com cara de senha, token ou e-mail pessoal.
- As notas descrevem a **sua** org. Elas vão para um cofre ou repositório **privado**, nunca para este repositório.

Mais em [SECURITY.md](SECURITY.md).

## Contribuir

Contribuições são bem-vindas. Leia [CONTRIBUTING.md](CONTRIBUTING.md). Regra principal: nada de dado de org real em issue, PR ou teste.

## Licença

[MIT](LICENSE). Sparkvault não é afiliado à Salesforce nem ao Obsidian. Salesforce, Lightning e Apex são marcas da Salesforce, Inc.
