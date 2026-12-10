# Cofre e ideias

O WallStorm Vault gera a pasta `Org/`. O resto do cofre é do time: ideias, projetos, sistemas, notas manuais de objeto. A página inicial do site e o painel do Obsidian leem o frontmatter dessas notas.

Para começar, copie `cofre-exemplo/` para onde o time guarda o cofre e aponte `cofreDestino` para ele.

## Estrutura

| Pasta ou nota | Conteúdo |
|---|---|
| `Org/` | **Gerada.** Uma nota por metadado + `Changelog.md`. Nunca editar: o sync sobrescreve |
| `Ideias/` | Uma nota por ideia (template `Templates/Ideia.md`) |
| `Projetos/` | Uma nota por projeto (template `Templates/Projeto.md`) |
| `Sistemas/` | Sistemas fora do Salesforce (ERP, portal, BI) |
| `Objetos/` | Notas manuais sobre objetos (`Opportunity.md`): regras de negócio, donos, dúvidas |
| `Início.md`, `Mapa de Integrações.md` | Índice e mapa geral |
| `Painel.base` | Tabelas do Obsidian (Bases): projetos por status, ideias, fila de análise |
| `_Agente/` | Guia do agente de IA e registro das análises |

As notas geradas de objeto se chamam `Org/Objetos/<API> (org).md`. Assim, `[[Opportunity]]` continua apontando para a nota manual. A nota gerada traz o link para a manual na seção "No cofre".

## Frontmatter que o site usa

**Ideia** (`Ideias/`, `tipo: ideia`)

| Campo | Uso |
|---|---|
| `status` | `ideia`, `avaliação`, `planejado`... `melhoria futura` fica parada de propósito; `concluído` e `descartado` fecham |
| `analise` | `pendente` ou `feita`. Pendente entra em "Aguardando análise" |
| `veredito` | `repete`, `já existe`, `conflita`, `depende`, `complementa`, `nova` |
| `objetos` | Objetos da org citados. Vazio = "Ideias sem ligação com a org" |
| `relacionados`, `depende_de` | Links para outras notas. `depende_de` desenha o mapa de dependências |
| `esforco`, `ganho`, `area`, `sistemas` | Colunas das tabelas |
| `origem`, `autor`, `criado` | De onde veio, quem trouxe, quando |
| `voltar_quando` | Para `melhoria futura`: a condição para retomar |

Ideia aberta sem mudança há mais de 21 dias aparece em "Ideias paradas".

**Projeto** (`Projetos/`, `tipo: projeto`): `status`, `area`, `sistemas`, `objetos`, `relacionados`, `depende_de`, `atualizado`. Status `em produção` ou `em uso` contam como em produção.

## Com um agente de IA

`_Agente/Como analisar.md` explica a um agente como analisar uma ideia. O agente procura ideias e projetos parecidos, acha na pasta `Org/` o que a ideia afeta e responde com um veredito. O time edita esse arquivo. A próxima análise já segue a versão nova.

Exemplo com o [Claude Code](https://claude.com/claude-code). Numa pasta de trabalho, crie `.claude/settings.json`:

```json
{
  "permissions": {
    "additionalDirectories": ["C:\\caminho\\para\\o\\cofre"]
  }
}
```

E um `CLAUDE.md` na mesma pasta:

```markdown
# Cofre do time

Cofre Obsidian em C:\caminho\para\o\cofre. A pasta Org/ é a documentação da org Salesforce, gerada pelo WallStorm Vault.

Para registrar ou analisar uma ideia: seguir _Agente/Como analisar.md e o modelo Templates/Ideia.md.
Nunca editar Org/. Não excluir nem mover notas. Não gravar segredos nem dados de clientes no cofre.
```

Depois é só pedir: "registra essa ideia: ..." ou "isso já existe na org?".

O plugin `plugin/wallstorm-vault` traz a skill `cofre-de-ideias` com esse padrão pronto. Quem não tem o cofre no computador pode usar o [modo Git](modo-git.md): baixa o cofre pelo repositório do site e envia as ideias por push.

### Consultar a org ao vivo (opcional)

O servidor MCP oficial da Salesforce (`@salesforce/mcp`) deixa o agente rodar SOQL. Limite as ferramentas a consulta e fixe a versão. Exemplo de `.mcp.json`:

```json
{
  "mcpServers": {
    "salesforce": {
      "command": "npx",
      "args": [
        "-y", "@salesforce/mcp@0.30.15",
        "--orgs", "MinhaOrg",
        "--tools", "run_soql_query,list_all_orgs,get_username,resume_tool_operation",
        "--no-telemetry"
      ]
    }
  }
}
```

Antes de trocar a versão, confira as ferramentas com `npx @salesforce/mcp@<versão> --help`.

## Regras que valem para todo cofre

- Nunca editar `Org/`. Para falar de um metadado, use um link, ex.: `[[Org/Objetos/Opportunity (org)|Opportunity]]`.
- Não gravar segredos, tokens, senhas ou dados de clientes no cofre.
- `Org/Acesso (restrito).md` (gerada pela medição de saúde) mostra de onde vem cada permissão forte. Ela fica só no cofre: o site ignora toda nota com `(restrito)` no nome.
