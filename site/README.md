# Site do WallStorm Vault

Modelo do site: Quartz v4.5.2 + nginx + oauth2-proxy (login Entra ID) num container.

Copie esta pasta para um repositório **seu e privado** e aponte `site.dir` do `config.yml` para ele. O `sync/site.mjs` preenche `content/`. Passo a passo em [docs/site.md](../docs/site.md) no repositório do WallStorm Vault.

| Arquivo | O que faz |
|---|---|
| `quartz.config.ts` | Config do Quartz: pt-BR, sem analytics, sem RSS, sem imagens OG |
| `quartz.layout.ts` | Topo fixo + explorer à esquerda; grafo, sumário e backlinks à direita |
| `estilo/custom.scss` | Tema estilo Lightning + identidade WallStorm, claro e escuro |
| `estilo/icone.svg` | Ícone WallStorm (vira `icon.png` e favicon no build) |
| `login/` | Telas de login e de erro do oauth2-proxy |
| `componentes/Topo.tsx` | Barra com marca, busca, tema, inicial do usuário, botão Sair e abas |
| `componentes/Destaques.tsx` | Cabeçalho de ideia e projeto: status, veredito, esforço, sistemas, objetos |
| `componentes/Titulo.tsx` | Usa o `# Título` da nota como título da página |
| `componentes/Rodape.tsx` | Rodapé |
| `componentes/Classificador.tsx` | Páginas das pastas de ideias e projetos: filtros por status, veredito e análise, agrupamento e busca. A escolha fica na URL |
| `componentes/Paineis.tsx` | Cartões e seções que abrem e fecham nas notas de saúde, uso e changelog; filtro em tabelas longas |
| `componentes/Acoes.tsx` | Aba **Ações ao vivo**: botões de Health Check (Security Health Check + saúde WallStorm Vault) e usuários inativos via MCP |
| `componentes/status.ts` | Cores das pílulas de status |
| `api/` | Cliente MCP (`mcp-client.mjs`), servidor MCP somente-leitura (`wallstorm-mcp.mjs`) e micro-backend HTTP (`server.mjs` em `127.0.0.1:8081`) |
| `Dockerfile`, `entrypoint.sh`, `nginx*.conf` | Build e runtime. Sem as variáveis de login, responde 503 |
| `.env.example` | Variáveis do container |
