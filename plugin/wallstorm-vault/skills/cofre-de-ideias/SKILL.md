---
name: cofre-de-ideias
description: Registrar ideia nova no cofre de ideias do WallStorm Vault e analisar na hora se repete, complementa, depende ou conflita com projetos e ideias já registrados, ligando aos objetos e automações da org Salesforce; também para consultar ou reanalisar o cofre. Usar em "registra essa ideia", "nova ideia", "isso já existe?", "o que o cofre tem sobre X?".
---

# Cofre de ideias

Cofre do Obsidian do time com projetos, ideias, sistemas, objetos do Salesforce e as ligações entre eles. A pasta `Org/` é a documentação da org, gerada pelo sync do WallStorm Vault.

## Achar o cofre (nesta ordem)
1. **Modo local:** uma pasta de cofre (com `_Agente/` e `Ideias/`) entre as pastas liberadas na sessão (`additionalDirectories` do `.claude/settings.json`). Se o `settings.json` cita a pasta mas você não consegue ler, a pasta de trabalho ainda não foi marcada como confiável: diga isso à pessoa (abrir o Claude Code nela e aceitar o aviso de confiança).
2. **Modo Git:** a pasta `cofre/content` dentro da pasta de trabalho (criada pelo comando `/wallstorm-vault:cofre`). Rode os comandos `git -C cofre ...` a partir da pasta de trabalho. Antes de ler:
   - Se `git -C cofre status -sb` mostrar commits seus sem envio (`ahead`), rode `git -C cofre pull --rebase` e `git -C cofre push` primeiro.
   - Depois `git -C cofre pull --ff-only`. Se falhar (sem rede), siga com a cópia local e avise em uma linha que a análise pode estar desatualizada.
3. Se não achar nenhum: pergunte o caminho ou sugira `/wallstorm-vault:cofre`. Sem acesso: diga em uma linha, devolva a ideia formatada na resposta e não finja que gravou.

Leia sempre (podem mudar):
- `_Agente/Como analisar.md`: como analisar.
- `Templates/Ideia.md`: o modelo da nota de ideia.
- `Mapa de Integrações.md`, se existir.

Quando o `Como analisar.md` e esta skill divergirem, vale a skill:
- Passo que cita pasta que você não tem: pule sem comentar.
- Não precisa abrir nota por nota: procure por nome (objeto, campo, processo, área) em `Ideias/`, `Projetos/`, `Sistemas/`, `Objetos/` e `Org/`.
- No modo Git, os caminhos do cofre partem de `cofre/content`; os do `git add` partem de `cofre` (`content/Ideias/...`). O clone é parcial (sparse checkout): é normal.

## Registrar uma ideia nova
1. Antes de criar, procure em `Ideias/` e `Projetos/` notas com o mesmo assunto, mesmo com outro nome. Se uma delas já for a mesma ideia (veredito repete), não crie: mostre a nota existente e pergunte se a pessoa quer registrar mesmo assim.
   Título curto (até 60 caracteres, sem `/ \ : * ? " < > |`). Se `Ideias/<título>.md` já existir, não sobrescreva: avise e analise a nota existente (no modo Git, só na resposta). Diga o título na resposta; ele vira o nome do arquivo.
2. Crie `Ideias/<título>.md` a partir de `Templates/Ideia.md`:
   - Troque `{{title}}` pelo título e `{{date}}` pela data de hoje (AAAA-MM-DD).
   - `autor`: quem trouxe a ideia, nome e sobrenome se a pessoa disser (pergunte se não souber). `area`: a área do processo afetado, não a de quem pede. `origem`: `conversa` quando veio pelo chat; reunião, chamado ou link, se a pessoa citar. `ganho`: só se a pessoa disser.
   - Seções: use as palavras da pessoa, sem inventar. "Ideia" sempre. "Como é hoje" e "Onde usar" só com o que ela disse; sem informação, deixe a seção com o título e vazia. Apague os textos de exemplo do modelo (incluindo a linha `AAAA-MM-DD` em Decisões, que fica vazia) e comentários `%% ... %%`, se houver.
3. Para confirmar algo na org: se houver um MCP do Salesforce conectado, só consulta (SOQL), nunca DML nem deploy. Se não houver ou não conectar: diga isso em uma linha e analise só com as notas de `Org/`.
4. Analise na hora seguindo `_Agente/Como analisar.md` e grave o frontmatter (`veredito`, `analisado_em` na hora local) e a seção `## Análise do agente` como ele manda. No modo Git, `analise` fica `pendente` (passo 5). Na nota, liste todas as relações que achar; o limite de 3 vale só para a resposta.
5. **Modo local:** faça também o que o `Como analisar.md` pede fora da nota nova (`relacionados` nas notas ligadas, linha no `Registro de análises.md`).
   **Modo Git:** grave **só a nota nova**. Ela leva a análise completa do passo 4, mas com `analise: pendente`: isso avisa quem cuida do cofre que ainda faltam as ligações nas outras notas e a linha no Registro. Não edite nenhuma outra nota. Confira a identidade do Git com `git -C cofre config user.name` e `git -C cofre config user.email`; se faltar algum, pergunte nome e e-mail de trabalho e grave só neste repositório (`git -C cofre config user.name "..."` e `user.email`). Depois:
   ```bash
   git -C cofre add "content/Ideias/<título>.md"
   git -C cofre commit -m "ideia: <título>"
   git -C cofre push
   ```
   Se o push for recusado: `git -C cofre pull --rebase`, veja se chegou em `Ideias/` alguma ideia igual à nova (se sim, diga na resposta) e `git -C cofre push` de novo. Se o rebase parar com conflito: `git -C cofre rebase --abort` e diga que a nota ficou só no computador. Só depois de o push dar certo, diga que a ideia foi enviada e entra no site e no cofre no próximo sync. Se não der certo, diga que a nota ficou só no computador e qual foi o erro.
6. Responda curto. Primeiro os avisos de uma linha (cofre desatualizado, MCP fora), depois:
   - Veredito (repete, já existe, conflita, depende, complementa ou nova)
   - Até 3 relações principais, cada uma com o porquê
   - O que já está feito ou em andamento que ajuda
   - Sugestões (no máximo 3) e perguntas, se houver
   - No fim, onde a nota foi gravada e se foi enviada
   - **Atenção**, se o veredito for repete, já existe ou conflita, ou se a sugestão pedir licença, custo recorrente (ex.: cobrança por mensagem) ou infraestrutura nova em produção. Mudar flow ou Apex em produção, sozinho, não pede Atenção.

"Já existe" só quando o que existe atende a mesma necessidade para o mesmo público. O mesmo mecanismo servindo outro público (ex.: aviso que vai à equipe e a ideia quer levar ao cliente) é "complementa".

Quando a ideia depende de uma decisão do negócio (não de outro item do cofre), o veredito não é "depende": use a relação mais forte com o cofre e ponha a decisão em Perguntas.

## Consultar o cofre
- Leia `Início.md`, `Mapa de Integrações.md` e as notas ligadas ao tema. Responda citando as notas.
- Reanalisar: troque `analise` para `pendente` na nota e rode o passo 4. No modo Git, só em nota que você mesmo registrou.

## Regras
- Nota nova: pode criar o arquivo direto. Nota existente: edite só o trecho (ler, mudar, gravar), nunca redigitando o arquivo inteiro. Mantenha o fim de linha e a codificação (UTF-8) do arquivo.
- Não exclua nem mova notas. Não altere texto escrito por outra pessoa.
- Nunca edite `Org/`: cite a ideia na resposta se ela deveria aparecer lá.
- Produção: só consulta. Nada de DML, deploy ou mudança de configuração.
- Não grave segredos, tokens, senhas nem dados de clientes no cofre. Nomes de pessoas só em `autor`; na análise, use a área ou o papel.
- Português, frases curtas, datas AAAA-MM-DD.
