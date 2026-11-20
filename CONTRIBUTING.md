# Como contribuir

Obrigado pelo interesse. Issues, ideias e pull requests são bem-vindos.

## Regra número 1: nada de dado de org real

Este repositório é público. Em issue, PR, teste, print ou mensagem de commit, **não coloque**:
- notas geradas da sua org;
- nomes de objetos, campos ou flows customizados da sua empresa;
- nomes, e-mails ou Ids de usuários;
- domínios, tenant IDs, URLs internas ou o seu `config.yml`.

Para mostrar um problema, reproduza com um XML mínimo e fictício, como os de `exemplo/`.

## Ambiente

```bash
cd sync
npm ci
npm test
```

O teste roda o gerador com os metadados de `exemplo/` e o cofre de `cofre-exemplo/`. Tudo fica em `.teste/`, fora do Git. Não precisa de org.

## Mudou o gerador?

1. Acrescente em `exemplo/salesforce/force-app/main/default` o XML mínimo do caso (formato do `sf project retrieve`).
2. Acrescente um `caso(...)` em `sync/teste.mjs` que confira a nota gerada.
3. Rode `npm test`.

## Padrões

- Node 22, ESM (`.mjs`), sem build. Dependência nova só com motivo forte: hoje são duas (`fast-xml-parser` e `yaml`).
- Toda leitura da org passa pelo `sf` CLI. Nada de token em memória do script, nada de credencial em arquivo.
- Só leitura na org: retrieve, SOQL, contagens. Nenhum DML, deploy ou mudança de configuração.
- Nada de valor de registro nas notas: só metadados e contagens.
- Textos para quem usa (notas, docs, mensagens): português, frases curtas, datas AAAA-MM-DD. Comentários de código podem ficar sem acento.
- Config nova: valor padrão seguro, documentado em `config.example.yml` e `docs/configuracao.md`.

## Pull request

- Um assunto por PR.
- Descreva o que muda e como testou (o modelo do PR ajuda).
- O CI roda `node --check`, `npm test` e confere se nenhum arquivo de org entrou no Git.

## Segurança

Achou uma falha que pode expor dados de uma org? Não abra issue pública. Veja [SECURITY.md](SECURITY.md).
