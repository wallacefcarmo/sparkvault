# Site

Publica o cofre e a pasta `Org/` num site com login. Ele usa o [Quartz](https://quartz.jzhao.xyz) v4.5.2 para gerar o HTML. O nginx serve o site atrás do [oauth2-proxy](https://oauth2-proxy.github.io/oauth2-proxy/), com login Microsoft Entra ID. Tudo roda num container só.

O tema segue o estilo Lightning com identidade **WallStorm** (Storm Navy / Deep Lightning e Volt Violet, claro e escuro, fonte do sistema). A marca traz uma nuvem carregada com raio elétrico.

## Como funciona

```
cofre + vault/Org --(sync/site.mjs)--> repo privado do site/content --(push)--> hospedagem Docker --> https://seu-site
```

O `sync/site.mjs`:
1. copia do cofre as pastas de `site.pastasCofre`, as notas de `site.notasCofre` e a pasta `Org/`;
2. pula as notas com `(restrito)` no nome e as pastas ocultas;
3. **aborta** se achar algo com cara de segredo (senha, token, chave privada, sessão Salesforce) ou de e-mail pessoal (`nome.sobrenome@`);
4. mascara Ids de usuário (`005...`);
5. gera a página inicial: aguardando análise, ideias abertas, mapa de dependências, ideias por objeto, ideias paradas, projetos por status, últimas mudanças;
6. com `--push`, faz commit e push do repositório do site. A hospedagem reconstrói a cada push.

## Passo a passo

### 1. Repositório privado do site

O conteúdo descreve a sua org. Por isso, ele vai para um repositório **seu e privado**, nunca para este.

```bash
mkdir ../meu-site
cp -r site/. ../meu-site/
cd ../meu-site
git init
git add -A
git commit -m "site"
```

Crie o repositório privado no GitHub (ou outro Git) e faça o push. Para trazer melhorias do WallStorm Vault depois, copie de novo os arquivos de `site/`.

### 2. Config

No `config.yml` do WallStorm Vault:

```yaml
site:
  dir: ../meu-site
  titulo: WallStorm Vault
  pastasCofre: [Ideias, Projetos, Sistemas, Objetos]
  notasCofre: ["Início.md", "Mapa de Integrações.md"]
  publicar: false
```

Monte e confira o conteúdo:

```bash
cd sync
npm run site
```

Veja `../meu-site/content`. Quando estiver bom, rode `npm run site:push` ou ligue `publicar: true` para enviar a cada sync.

O push só acontece se `site.dir` for um repositório Git próprio. Uma pasta dentro do repositório do WallStorm Vault é recusada.

### 3. Login (Microsoft Entra ID)

No portal do Azure, em **App registrations > New registration**:
1. Tipo de conta: single tenant.
2. Redirect URI (Web): `https://<seu-dominio>/oauth2/callback`.
3. Em **Certificates & secrets**, crie um client secret.
4. Em **API permissions**, deixe as delegadas `openid`, `email` e `profile`.

Recomendado: na Enterprise Application criada, ligue **Properties > Assignment required = Yes** e atribua as pessoas ou um grupo em **Users and groups**. Quem não estiver atribuído nem chega ao site. A mudança vale na hora, sem redeploy.

Outro provedor (Google, GitHub, Okta): o oauth2-proxy suporta. Ajuste os parâmetros de `site/entrypoint.sh`. Contribuições para deixar isso configurável são bem-vindas.

### 4. Hospedagem

Qualquer lugar que construa um `Dockerfile` e termine HTTPS na frente: Coolify, Render, Fly.io, Railway, uma VM com Docker e Caddy.

- Build: `Dockerfile` na raiz do repositório do site.
- Porta exposta: `4180`.
- Variáveis: as de `.env.example`. Marque `ENTRA_CLIENT_SECRET` e `COOKIE_SECRET` como secretas.
- Deploy automático a cada push.

| Variável | O que é |
|---|---|
| `SITE_HOST` | Domínio, sem `https://` |
| `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET` | Do App Registration |
| `COOKIE_SECRET` | 32 bytes aleatórios em base64 url-safe (comando em `.env.example`) |
| `ALLOWED_EMAILS` | Opcional. Lista de e-mails liberados; se preenchida, só esses entram |
| `ALLOWED_EMAIL_DOMAINS` | Opcional. Domínio liberado (padrão: qualquer conta do tenant) |

Sem as variáveis de login, o container **não serve o site**: a porta 4180 responde 503.

Teste local do build:

```bash
docker build -t meu-site .
docker run --rm -p 4180:4180 meu-site
```

Sem variáveis, deve responder 503. Isso confirma que o site falha fechado.

## Segurança do site

- Login obrigatório. Sessão de 7 dias (`--cookie-expire=168h`). Para derrubar todo mundo na hora, troque `COOKIE_SECRET` e faça redeploy.
- Tirar alguém de `ALLOWED_EMAILS` exige redeploy, e a sessão aberta vale até vencer. Prefira o "Assignment required" do Entra.
- Cabeçalhos: `noindex`, HSTS, sem iframe (`X-Frame-Options DENY`), `nosniff`.
- "Sair" encerra só a sessão do site. A conta Microsoft continua aberta.

## Ações ao vivo via MCP (opcional)

A aba **Ações** (`/Acoes`) traz dois botões somente-leitura executados sob demanda atrás do login Entra ID:

1. **Analisar Saúde da Org:** executa via MCP o **Salesforce Security Health Check** (score 0–100% e riscos via Tooling API) como resumo executivo junto aos indicadores ao vivo do WallStorm Vault (limites, automação, cobertura Apex, jobs com falha em 7 dias e licenças).
2. **Verificar usuários inativos:** consulta SOQL parametrizada (`dias` inteiro de 1 a 3650 + opção de incluir quem nunca entrou), com resumo clicável por perfil/licença, busca na tabela e exportação CSV segura.

Como ativar:
- O micro-backend (`site/api/server.mjs`) roda apenas em `127.0.0.1:8081`, atrás do `nginx` e do `oauth2-proxy`. Sem configuração, falha fechado (o portal continua 100% estático).
- **Com `sf` CLI no container:** construa a imagem com `--build-arg INSTALL_SF_CLI=true` e informe `SF_ORG` + `SFDX_AUTH_URL` (secret somente leitura) nas variáveis do host (provedor padrão `MCP_PROVIDER=wallstorm`).
- **Com `@salesforce/mcp` oficial:** defina `MCP_PROVIDER=salesforce` (usa apenas ferramentas de leitura: `run_soql_query`, `list_all_orgs`, `get_username`).
- **Com servidor MCP externo (sidecar):** defina `MCP_URL` (Streamable HTTP).
- **Preview/demo sem org:** defina `WALLSTORM_API_DEMO=1` para testar a interface com dados fictícios.

## Personalizar

| O quê | Onde |
|---|---|
| Cores, fonte, desenho dos componentes | `estilo/custom.scss` |
| Ícone (vira favicon no build) | `estilo/icone.svg` |
| Nome na barra e no login | `componentes/Topo.tsx`, `login/sign_in.html`, `quartz.config.ts` |
| Abas do topo | `ABAS` em `componentes/Topo.tsx` |
| Cores das pílulas de status | `componentes/status.ts` e o mapa `TOM` em `sync/site.mjs` |
| Páginas com painéis e filtros | `PAGINAS` em `componentes/Paineis.tsx` |
