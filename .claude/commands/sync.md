---
description: Roda o sync do WallStorm Vault uma vez agora (retrieve da org, notas, cofre e site), sem abrir janela.
allowed-tools: Bash(node sync/sync.mjs:*), Bash(tail -n 20 sync/.state/sync.log)
---

Rode o sync do WallStorm Vault uma vez, a partir da raiz do projeto:

```bash
node sync/sync.mjs --origem=manual
```

- Rode em segundo plano (pode levar alguns minutos) e espere terminar; não fique consultando antes.
- Se aparecer "Sync ja em andamento", diga isso e pare: outro sync está rodando.
- No fim, leia `tail -n 20 sync/.state/sync.log` e responda em até 5 linhas: resultado (ok ou erro), novos/alterados/removidos, se o site foi enviado e se chegaram ideias pelo Git ("ideia vinda do Git copiada para o cofre").
- Erro de autenticação do `sf`: peça `sf org login web -a <alias do config.yml>` e pare.

A org é só leitura: o sync só consulta. Não rode deploy nem altere nada na org.
