# Segurança

## Como reportar

Achou algo que pode expor dados de uma org, credenciais ou o conteúdo do site? **Não abra issue pública.** Use o [reporte privado de vulnerabilidade](../../security/advisories/new) do GitHub, na aba *Security* do repositório.

Responda com: o que acontece, como reproduzir (com dados fictícios) e o impacto.

## O que o WallStorm Vault faz com a sua org

| Faz | Não faz |
|---|---|
| Retrieve de metadados pelo `sf` CLI | DML, deploy, mudança de configuração |
| SOQL de contagem (`COUNT`), leitura do Setup Audit Trail e (opcional) consultas de uso/usuários inativos | Ler dados de clientes ou conteúdo de registros de negócio |
| Gravar notas em `vault/` e no cofre que você escolher | Gravar token, senha ou sessão no repositório |
| Mascarar e-mail, telefone e Ids do Setup Audit Trail | Copiar código Apex, markup Visualforce, constantes de flow ou registros de Custom Metadata |

> **Nota sobre nomes de usuários:** a medição de **Saúde** (`Org/Saúde da Org.md`) é agregada e anônima, e o mapa de permissões críticas (`Org/Acesso (restrito).md`) nunca vai para o site. Já a medição opcional de **Uso** (`Org/Uso da Org.md`, quando `uso.ativo: true`) e a ação ao vivo **Verificar usuários inativos** (em `/Acoes`) exibem nome, perfil, licença e último login dos usuários padrão ativos — ambos protegidos pelo login obrigatório (Entra ID) do site privado.

## Onde ficam os dados da sua org

- `salesforce/force-app/`: metadados brutos. Podem conter segredos escritos no código Apex. Fora do Git.
- `vault/` e o cofre: as notas. Fora do Git deste repositório. Se versionar, use um repositório privado.
- `sync/.state/`: log, hashes e medições. Fora do Git.
- `site/content/` e o repositório do site: privado. O push é recusado se a pasta do site não for um repositório próprio.

## Travas do site e das ações ao vivo (MCP)

Antes de publicar, o `sync/site.mjs`:
- aborta se achar algo com cara de senha, chave de API, chave privada, token do GitHub/OpenAI/AWS/Slack ou sessão Salesforce (em qualquer variação de maiúsculas/minúsculas de extensão textual);
- aborta se achar e-mail com cara de pessoa (`nome.sobrenome@`);
- mascara Ids de usuário (`005...`);
- ignora qualquer arquivo ou subpasta com `(restrito)` no nome, além de symlinks e tentativas de *path traversal*.

No container do site (`site/`):
- **Falha fechada no login:** sem as variáveis do Entra ID, o container não serve o site (porta `4180` responde `503`).
- **Ações ao vivo (`/api/*`):** o micro-backend MCP (`site/api/server.mjs`) escuta apenas em `127.0.0.1:8081` atrás do `nginx` + `oauth2-proxy`, não aceita SOQL arbitrário do navegador, exige cabeçalho anti-CSRF (`X-WallStorm-Action: 1`), valida estritamente o parâmetro `dias` (inteiro `1..3650`) e falha fechado (`503`) quando não configurado.
- **Cabeçalhos:** CSP restrita, sandbox para SVGs, `Cache-Control: private/no-store`, `noindex`, HSTS, `X-Frame-Options: DENY`, `nosniff`, cookies `__Host-wallstorm` com `HttpOnly`, `Secure` e `SameSite=Lax`, e segredos do `oauth2-proxy` passados via variáveis de ambiente.

As travas ajudam, mas não substituem revisar o que vai para o site.
