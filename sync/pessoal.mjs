// Tira dado pessoal do texto do Setup Audit Trail (Changelog): e-mail, telefone, Id de usuario e outros Ids de registro.
// O nome de quem mudou a configuracao fica (e o "quem mudou o que" do Changelog); o resto nao serve para documentar a org.
// Uso: semDadoPessoal(texto). Como script: `node pessoal.mjs <arquivo>` limpa o arquivo no lugar (idempotente).
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/g;
// telefone: +55 27 99999-9999, (27) 99999-9999, 5527999999999 (10 a 13 digitos seguidos)
const TELEFONE = /(?:\+\d{1,3}[\s-]?)?(?:\(\d{2}\)\s?|\b\d{2}[\s-])\d{4,5}-?\d{4}\b|\b\d{10,13}\b/g;
// Id Salesforce (15 ou 18): comeca com 0 e mistura letra e digito. Ex.: 005..., 0mo...
const ID_SF = /\b0[A-Za-z0-9]{14}(?:[A-Za-z0-9]{3})?\b/g;
const ehId = (s) => /\d/.test(s) && /[A-Za-z]/.test(s);

export const semDadoPessoal = (s) =>
  String(s ?? '')
    .replace(EMAIL, '‹e-mail›')
    .replace(TELEFONE, '‹telefone›')
    .replace(ID_SF, (m) => (ehId(m) ? '‹id›' : m));

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arq = process.argv[2];
  if (!arq || !fs.existsSync(arq)) process.exit(0);
  const t = fs.readFileSync(arq, 'utf8');
  const l = semDadoPessoal(t);
  if (l !== t) {
    fs.writeFileSync(arq, l);
    console.log(`Dado pessoal removido de ${arq}.`);
  }
}
