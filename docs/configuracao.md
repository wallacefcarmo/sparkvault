# Configuração

Tudo fica em `config.yml`, na raiz, fora do Git. Comece copiando `config.example.yml`.

Caminhos relativos partem da raiz do repositório. Caminhos absolutos também valem.
Para usar outro arquivo (ex.: duas orgs na mesma máquina), defina `WALLSTORM_CONFIG=outro.yml` antes do comando.

## Geral

| Chave | Padrão | O que faz |
|---|---|---|
| `org` | (obrigatória) | Alias do `sf` CLI da org documentada |
| `orgDescricao` | vazio | Texto ao lado do nome da org em cada nota (ex.: `produção`) |
| `salesforceProject` | `salesforce` | Projeto sfdx usado no retrieve |
| `manifest` | `salesforce/manifest/package.xml` | O que o retrieve baixa |
| `vault` | `vault` | Onde as notas são geradas |
| `estado` | `sync/.state` | Arquivos de controle: log, lock, hashes, medições |
| `gitCommit` | `false` | Commit no repositório Git do próprio `vault` a cada sync. O vault precisa ter `git init` |
| `cofreDestino` | vazio | Cofre Obsidian que recebe a cópia de `Org/`. Vazio = não publica |
| `ignorarGerenciados` | `true` | Pula itens de pacotes gerenciados (`ns__Campo__c`) |
| `mermaidMaxNos` | `120` | Acima disso, o flow fica sem diagrama |
| `picklistMaxValores` | `20` | Quantos valores de picklist listar por campo |

Trocar `org` é seguro. O primeiro sync depois da troca grava um marco "Troca de org" no Changelog, sem listar as diferenças entre as duas orgs. O Setup Audit Trail passa a olhar os últimos 7 dias da org nova.

## Rotina agendada

| Chave | Padrão | O que faz |
|---|---|---|
| `frequencia` | `diaria` | `diaria` ou `semanal` |
| `horario` | `06:30` | Hora local (HH:mm) |
| `diaSemana` | `segunda` | Só para `semanal`: `domingo` a `sabado`, sem acento |

## Uso da org (`uso`)

| Chave | Padrão | O que faz |
|---|---|---|
| `uso.ativo` | `false` | Mede o uso a cada sync |
| `uso.org` | `org` | Org medida. Útil quando as notas vêm da sandbox e o uso vem da produção |
| `uso.foraDaContaDeUsuario` | `[]` | Objetos filhos criados em massa por automação. Não contam nos "criados" de cada pessoa |

## Saúde da org (`saude`)

| Chave | Padrão | O que faz |
|---|---|---|
| `saude.ativo` | `false` | Mede a saúde em segundo plano |
| `saude.org` | `uso.org`, senão `org` | Org medida |
| `saude.dias` | `7` | De quantos em quantos dias medir |
| `saude.limitePreenchimentoPct` | `1` | Campo abaixo disso (% preenchido) conta como "sem dado" |
| `saude.idadeMinimaDias` | `90` | Campo mais novo que isso não é avaliado |
| `saude.minimoRegistros` | `50` | Objeto com menos registros fica fora da lista de campos sem dado |
| `saude.apiMinima` | `50` | Classes abaixo dessa versão de API aparecem como antigas |
| `saude.versoesFlowMax` | `10` | Flows com mais versões aparecem na lista de limpeza |

## Site (`site`)

| Chave | Padrão | O que faz |
|---|---|---|
| `site.dir` | vazio | Pasta do repositório do site. Vazio = não monta |
| `site.titulo` | `WallStorm Vault` | Título da página inicial |
| `site.descricao` | texto padrão | Primeira frase da página inicial |
| `site.pastasCofre` | `[]` | Pastas do cofre que vão para o site, além de `Org/` |
| `site.notasCofre` | `[]` | Notas avulsas da raiz do cofre que vão para o site |
| `site.titulos` | `{}` | Nome exibido no site, sem renomear a nota (`"Guia do time.md": "Como usar"`) |
| `site.slugs` | `{}` | Endereço curto no site, sem renomear a nota (`"Guia do time.md": guia`). `Org/_Org`, `Saúde da Org` e `Uso da Org` já saem como `org/visao-geral`, `org/saude` e `org/uso` |
| `site.publicar` | `false` | Commit e push do repositório do site no fim de cada sync |

Endereços do site: o build padroniza todos (minúsculas, sem acento, um hífen entre palavras; `site/slug.mjs`). Links antigos com maiúsculas ou acentos chegam ao endereço novo pela página 404.

`site.dir` precisa ser um repositório Git **próprio e privado** para o push. Detalhes em [site.md](site.md).
