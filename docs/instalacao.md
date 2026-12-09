# Instalação

Do zero ao primeiro sync. Leva uns 15 minutos. O primeiro retrieve demora mais numa org grande.

## 1. Requisitos

| Ferramenta | Versão | Como instalar |
|---|---|---|
| Node.js | 22 ou mais novo | https://nodejs.org |
| Salesforce CLI (`sf`) | atual | `npm install -g @salesforce/cli` |
| Git | qualquer | https://git-scm.com |
| Obsidian | opcional | https://obsidian.md |

Na org, o seu usuário precisa de "API Enabled" e de acesso à Metadata API. Em geral isso é um perfil de admin ou a permissão "Modify Metadata Through Metadata API Functions". O WallStorm Vault só lê, mas a Salesforce exige essa permissão para o retrieve. Para o Setup Audit Trail no Changelog, também "View Setup and Configuration".

> Rode numa máquina sua ou num servidor do time. A autenticação fica no `sf` CLI do usuário que roda o sync, nunca no repositório.

## 2. Baixar e testar

```bash
git clone https://github.com/wallacefcarmo/wallstorm-vault.git
cd wallstorm-vault/sync
npm ci
npm test
```

O teste gera notas a partir de metadados fictícios (`exemplo/`), sem org. Se terminar com `28 casos ok`, o ambiente está pronto.

## 3. Entrar na org

Escolha um alias (nome curto). Ele vai para o `config.yml`.

```bash
sf org login web -a MinhaOrg
```

Sandbox:

```bash
sf org login web -a MinhaSandbox -r https://test.salesforce.com
```

Confira com `sf org list`.

## 4. Configurar

Na raiz do repositório:

```bash
cp config.example.yml config.yml
```

O mínimo é trocar `org` pelo seu alias. O resto já vem com valores que funcionam. Todas as chaves estão em [configuracao.md](configuracao.md).

O `config.yml` fica fora do Git: cada pessoa ou máquina tem o seu.

### O que baixar da org

`salesforce/manifest/package.xml` diz o que o retrieve traz: todos os objetos customizados, os objetos padrão mais comuns, flows, Apex, LWC, Aura, permission sets, páginas e mais. Para incluir outro objeto padrão (ex.: `WorkOrder`), acrescente um `<members>` na lista de `CustomObject`.

## 5. Primeiro sync

```bash
cd sync
npm run sync
```

O sync:
1. faz o retrieve dos metadados para `salesforce/force-app/` (fora do Git);
2. lê o Setup Audit Trail desde a última execução (na primeira, os últimos 7 dias);
3. gera as notas em `vault/Org/` e acrescenta uma entrada em `vault/Changelog.md`;
4. se configurado: publica no cofre, mede uso e saúde, monta o site.

Log de todas as execuções: `sync/.state/sync.log`. Um lock impede dois syncs ao mesmo tempo.

## 6. Abrir no Obsidian

Duas opções:

- **Cofre próprio:** abra a pasta `vault/` como cofre no Obsidian.
- **Cofre do time:** coloque o caminho do cofre em `cofreDestino`. O sync espelha `vault/Org` em `<cofre>/Org`. Ele só mexe nessa pasta, e só se ela não existir ou se ele mesmo a criou. Para começar um cofre do time, copie `cofre-exemplo/`. Veja [cofre.md](cofre.md).

## 7. Histórico da org (opcional)

O Git deste repositório ignora `vault/`, porque as notas descrevem a sua org. Para ter o histórico, transforme `vault/` num repositório **próprio e privado**:

```bash
cd vault
git init
```

Depois ligue `gitCommit: true` no `config.yml`. A cada sync com mudança, entra um commit `sync(<org>): ...` nesse repositório. Se quiser backup, ligue um remoto privado nele. O sync não faz push.

## 8. Rotina agendada

### Windows

```bash
npm run agendar
```

Isso cria a tarefa **WallStorm Vault Sync** no Agendador de Tarefas, com o `frequencia`, `horario` e `diaSemana` do config. Ela tem dois gatilhos: o horário e o logon (5 minutos depois). Os dois existem porque a tarefa precisa da sessão aberta para usar a autenticação do `sf`. Com `--se-necessario`, não roda duas vezes no mesmo período.

Rode de novo depois de mudar o config. Para remover:

```bash
powershell -NoProfile -ExecutionPolicy Bypass -File agendar.ps1 -Remover
```

### macOS e Linux

Use o cron do seu usuário (`crontab -e`). Ele precisa enxergar o `node` e o `sf`:

```cron
30 6 * * * cd /caminho/para/wallstorm-vault/sync && PATH=/usr/local/bin:$PATH node sync.mjs --origem=agendado --se-necessario
```

## 9. Sync depois de cada deploy (opcional)

`sync/deploy-sync.mjs` substitui o `sf project deploy start`. Ele faz o deploy e, se a org alvo for a do config, dispara o sync em segundo plano. Aceita os mesmos argumentos:

```bash
node /caminho/para/wallstorm-vault/sync/deploy-sync.mjs --source-dir force-app/main/default/classes -o MinhaOrg
```

Deploys feitos por outros caminhos (VS Code, outras pessoas, Setup) entram no próximo sync agendado, pelo retrieve e pelo Setup Audit Trail.

## 10. Próximos passos

- Ligar `uso` e `saude`: [uso-e-saude.md](uso-e-saude.md).
- Publicar o site para o time: [site.md](site.md).

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| `Config nao encontrado` | Copie `config.example.yml` para `config.yml` na raiz |
| `No authorization information found` | Rode de novo o `sf org login web` com o alias do config |
| Retrieve demora ou estoura o tempo | Org grande: tire do `package.xml` os tipos que não usa |
| `Org existe e nao foi criada pelo WallStorm Vault` | Já existe uma pasta `Org/` no cofre feita à mão. Renomeie essa pasta ou escolha outro cofre |
| Objeto padrão sem nota | Acrescente o objeto no `package.xml` |
