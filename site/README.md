# Site do Sparkvault

Modelo do site: Quartz v4.5.2 + nginx + oauth2-proxy (login Entra ID) num container.

Copie esta pasta para um repositório **seu e privado** e aponte `site.dir` do `config.yml` para ele. O `sync/site.mjs` preenche `content/`. Passo a passo em [docs/site.md](../docs/site.md) no repositório do Sparkvault.

| Arquivo | O que faz |
|---|---|
| `quartz.config.ts` | Config do Quartz: pt-BR, sem analytics, sem RSS, sem imagens OG |
| `quartz.layout.ts` | Topo fixo + explorer à esquerda; grafo, sumário e backlinks à direita |
| `estilo/custom.scss` | Tema estilo Lightning, claro e escuro |
| `estilo/icone.svg` | Ícone roxo (vira `icon.png` e favicon no build) |
| `login/` | Telas de login e de erro do oauth2-proxy |
| `componentes/Topo.tsx` | Barra com marca, busca, tema, inicial do usuário, botão Sair e abas |
| `componentes/Destaques.tsx` | Cabeçalho de ideia e projeto: status, veredito, esforço, sistemas, objetos |
| `componentes/Titulo.tsx` | Usa o `# Título` da nota como título da página |
| `componentes/Rodape.tsx` | Rodapé |
| `componentes/Classificador.tsx` | Páginas das pastas de ideias e projetos: filtros por status, veredito e análise, agrupamento e busca. A escolha fica na URL |
| `componentes/Paineis.tsx` | Cartões e seções que abrem e fecham nas notas de saúde, uso e changelog; filtro em tabelas longas |
| `componentes/status.ts` | Cores das pílulas de status |
| `Dockerfile`, `entrypoint.sh`, `nginx*.conf` | Build e runtime. Sem as variáveis de login, responde 503 |
| `.env.example` | Variáveis do container |
