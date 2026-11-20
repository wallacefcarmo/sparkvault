# Segurança

## Como reportar

Achou algo que pode expor dados de uma org, credenciais ou o conteúdo do site? **Não abra issue pública.** Use o [reporte privado de vulnerabilidade](../../security/advisories/new) do GitHub, na aba *Security* do repositório.

Responda com: o que acontece, como reproduzir (com dados fictícios) e o impacto.

## O que o Sparkvault faz com a sua org

| Faz | Não faz |
|---|---|
| Retrieve de metadados pelo `sf` CLI | DML, deploy, mudança de configuração |
| SOQL de contagem (`COUNT`) e leitura do Setup Audit Trail | Ler valores de registros |
| Gravar notas em `vault/` e no cofre que você escolher | Gravar token, senha ou sessão em arquivo |
| Mascarar e-mail, telefone e Ids do Setup Audit Trail | Copiar código Apex, markup Visualforce, constantes de flow ou registros de Custom Metadata |

## Onde ficam os dados da sua org

- `salesforce/force-app/`: metadados brutos. Podem conter segredos escritos no código Apex. Fora do Git.
- `vault/` e o cofre: as notas. Fora do Git deste repositório. Se versionar, use um repositório privado.
- `sync/.state/`: log, hashes e medições. Fora do Git.
- `site/content/` e o repositório do site: privado. O push é recusado se a pasta do site não for um repositório próprio.

## Travas do site

Antes de publicar, o `sync/site.mjs`:
- aborta se achar algo com cara de senha, chave de API, chave privada, token do GitHub ou do Slack, ou sessão Salesforce;
- aborta se achar e-mail com cara de pessoa (`nome.sobrenome@`);
- mascara Ids de usuário (`005...`);
- ignora notas com `(restrito)` no nome.

O container do site não serve nada sem as variáveis de login: a porta 4180 responde 503.

As travas ajudam, mas não substituem revisar o que vai para o site.
