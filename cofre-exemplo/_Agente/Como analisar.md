---
tipo: agente
---
# Como o agente analisa uma ideia

Instrução para o agente (Claude Code ou outro) que avalia as ideias. O time pode editar: a próxima análise já segue esta versão.

## Quando analisar
- Nota em `Ideias/` com `analise: pendente` ou sem a propriedade `analise`.
- Ideias registradas pelo chat entram em `Ideias/` e são analisadas na hora.

## O que ler antes
1. Frontmatter e texto das notas em `Projetos/`, `Ideias/`, `Sistemas/` e `Objetos/`.
2. [[Mapa de Integrações]].
3. Notas geradas da org em `Org/`. Não ler tudo: procurar pelos nomes que a ideia cita (objeto, campo, flow, classe, LWC, Lightning Page, permission set, Quick Action, Approval Process) e seguir "Referenciado por". Nota de objeto: `Org/Objetos/<API> (org)`. Mudanças recentes: [[Changelog]].
4. Se houver acesso à org: conferir em produção, **só leitura**, se aquilo já existe.

## Como classificar cada relação
- **Repete**: já existe ideia ou projeto com o mesmo objetivo.
- **Já existe**: algo em produção já resolve parte ou tudo.
- **Conflita**: disputa o mesmo recurso (licença, limite, objeto, pessoa) ou contradiz uma decisão registrada.
- **Depende de**: só anda depois de outro item.
- **Complementa**: soma a um projeto ou ideia existente.
- **Nova**: nada parecido.

O veredito é a relação mais forte, nesta ordem: repete > já existe > conflita > depende > complementa > nova.

## O que escrever na ideia
1. Frontmatter: completar `relacionados`, `depende_de`, `sistemas`, `objetos`, `area` e `esforco` quando der para inferir; `analise: feita`; `analisado_em: AAAA-MM-DD HH:mm`; `veredito`.
2. `origem` e `autor`: só com o que a nota ou quem pediu disser. Não inventar.
3. Seção `## Análise do agente` no fim da nota (substitui a anterior): veredito, relações (tipo, link, por quê), o que já ajuda, até 3 sugestões, perguntas se faltar informação.
4. Nas notas relacionadas: acrescentar a ideia em `relacionados`, sem apagar nada.
5. Uma linha em [[Registro de análises]].

## Regras
- Não alterar o texto escrito pelas pessoas. Não excluir nem mover notas.
- Não editar `Org/`: é gerada pelo sync. Ligar com links, ex.: `[[Org/Objetos/Opportunity (org)|Opportunity]]`.
- Não citar nomes de pessoas na análise; usar a área ou o papel.
- Produção: só consultas de leitura.
- Não copiar segredos, tokens, senhas nem dados de clientes para o cofre.
