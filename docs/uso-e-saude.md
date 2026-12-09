# Uso e saúde da org

Duas medições opcionais, as duas **somente leitura** e só com contagens. Nenhum valor de registro é lido. Tudo passa pelo `sf` CLI do usuário que roda o sync. Nenhum token é gravado.

As duas podem medir uma org diferente da documentada. Exemplo: notas da sandbox, uso e saúde da produção (`uso.org`, `saude.org`).

Os números ficam fora do hash das notas. Por isso, a medição não vira "Alterados" no Changelog.

## Uso (`uso.ativo: true`)

Roda a cada sync, logo depois do retrieve. Leva uns 5 minutos numa org média (cerca de 300 consultas). Se falhar, o sync segue com a última medição. Manual: `npm run uso`.

Gera:
- Em cada nota de objeto, a linha "Uso" com um nível e os números. O nível conta os registros criados em 90 dias: muito usado (3.000 ou mais), bastante usado (300 ou mais), pouco usado (1 ou mais), só atualizações, sem uso, vazio.
- `Org/Uso da Org.md`: ranking de objetos, usuários (último login, logins e registros criados em 30 dias) e contas de integração.

"Alterados" não entra no nível: integrações costumam regravar tabelas inteiras. Registro criado por automação conta para quem disparou. Objetos filhos criados em massa (`uso.foraDaContaDeUsuario`) ficam fora da conta de cada pessoa.

## Saúde (`saude.ativo: true`)

Leva uns 10 minutos (centenas de contagens). Por isso, o sync dispara a medição em segundo plano a cada `saude.dias` e usa a última medição pronta. Manual: `npm run saude`. Para só alguns objetos: `node saude.mjs --objetos=Account,Invoice__c`. Sem os campos (~40 s): `node saude.mjs --sem-campos`.

Gera `Org/Saúde da Org.md` e uma seção "Saúde dos campos" em cada objeto:

| Tema | O que mede |
|---|---|
| Campos | Preenchimento de cada campo customizado (`COUNT(campo)`; caixa de seleção: quantos marcados), data de criação, onde o campo é usado |
| Limites | Campos, roll-ups e relacionamentos por objeto; armazenamento, API e e-mails da org; histórico semana a semana |
| Automação | Flows por tipo, ativos e inativos, versões demais, Process Builders, Workflow Rules, triggers por objeto |
| Código | Cobertura da org e por classe, versão de API antiga, classes que nada cita |
| Erros | Jobs Apex com falha em 7 dias e jobs agendados por estado (só contagem) |
| Acesso | Licenças em uso e pessoas sem login há 90 dias, quantos usuários têm cada permissão forte, permission sets sem ninguém, perfis sem usuário ativo |

Campo "sem dado" = menos de `limitePreenchimentoPct` preenchido e criado há mais de `idadeMinimaDias`. "Usado em" procura o campo em flows, Apex, LWC, páginas, Quick Actions, aprovações, Visualforce, fórmulas e validações. Classe de teste não conta como uso.

> **Antes de apagar um campo**, confirme fora do WallStorm Vault. A busca não cobre layouts, relatórios, list views nem integrações externas.

O mapa de quem dá cada permissão forte vai para `Org/Acesso (restrito).md`. Essa nota fica só no cofre e nunca vai para o site.

## Permissões necessárias

O usuário do `sf` precisa ler os objetos medidos e, para a saúde, "View Setup and Configuration" e acesso à Tooling API. Sem acesso a um objeto, ele só fica sem número. A medição não falha por isso.
