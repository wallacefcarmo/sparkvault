---
description: Baixa ou atualiza o cofre de ideias pelo Git (uma vez, sem rotina agendada). Para quem não tem o cofre sincronizado.
argument-hint: <URL do repositório do site>
allowed-tools: Bash(git clone:*), Bash(git -C cofre:*), Bash(git --version), Bash(gh auth status)
---

Baixe ou atualize o cofre de ideias na pasta de trabalho atual. Não crie tarefa agendada nem rotina: este comando roda uma vez, quando a pessoa pedir.

URL do repositório do site: $ARGUMENTS

1. Se a pessoa já tem o cofre no computador (Obsidian ou pasta sincronizada), pare: diga que não precisa deste comando e que basta liberar a pasta do cofre no `.claude/settings.json` (`additionalDirectories`).
2. Confira o Git com `git --version`. Sem Git: diga para instalar e pare.
3. Sem URL nos argumentos e sem a pasta `cofre`: pergunte a URL do repositório do site (quem cuida do WallStorm Vault sabe) e pare.
4. Se a pasta `cofre` não existir, baixe só o conteúdo:
   ```bash
   git clone --filter=blob:none --sparse <URL> cofre
   git -C cofre sparse-checkout set content
   ```
   Se já existir: `git -C cofre pull --ff-only`.
5. Erro de acesso ("not found", 403, pede senha): diga que falta acesso ao repositório (pedir a quem cuida do site) e, se usar o GitHub, rodar `gh auth login`. Não tente outra conta.
6. Responda em até 3 linhas: onde ficou (`cofre/content`), quantas ideias tem em `cofre/content/Ideias` e que agora é só pedir "registra essa ideia".

Não edite arquivos, não faça push nem reset.
