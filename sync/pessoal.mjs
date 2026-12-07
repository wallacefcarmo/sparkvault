// Tira dado pessoal do texto do Setup Audit Trail (Changelog): e-mail, telefone, Id de usuario e outros Ids de registro.
// O nome de quem mudou a configuracao fica (e o "quem mudou o que" do Changelog); o resto nao serve para documentar a org.
// Uso: semDadoPessoal(texto). Como script: `node pessoal.mjs <arquivo>` limpa o arquivo no lugar (idempotente).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/g;
// telefone: +55 11 99999-9999, (11) 99999-9999, 11 99999-9999, +5511999999999, 5511999999999
// Evita falsos positivos com timestamps Unix e codigos numericos puros fora de contexto de telefone.
const TELEFONE =
  /\+\d{1,3}(?:[\s-]\(\d{2,3}\)|[\s-]\d{2,3})[\s-]?\d{3,5}[\s-]?\d{4}\b|\+[1-9]\d{9,14}\b|\(\d{2,3}\)\s?\d{3,5}-?\d{4}\b|\b[1-9]\d[\s-](?:\d{4,5}-\d{4}|9\d{4}\s\d{4})\b|\b55[1-9]\d(?:9\d{8}|[2-5]\d{7})\b/g;
const TELEFONE_CTX = /(\b(?:(?:tele)?fone|phone|mobile|celular|whatsapp|sms|tel)\b(?:\s+(?:number|n[uú]mero))?(?:\s+(?:from|to|de|para))?[\s:=#-]+)\+?\d{10,13}\b/gi;
const TELEFONE_CTX_PAR = /(‹telefone›\s+(?:to|para|->|→)\s+)\+?\d{10,13}\b/gi;
// Id Salesforce (15 ou 18): comeca com 0 e mistura letra e digito. Ex.: 005..., 0mo...
const ID_SF = /\b0[A-Za-z0-9]{14}(?:[A-Za-z0-9]{3})?\b/g;
const ehId = (s) => /\d/.test(s) && /[A-Za-z]/.test(s);

export const semDadoPessoal = (s) =>
  String(s ?? '')
    .replace(EMAIL, '‹e-mail›')
    .replace(TELEFONE, '‹telefone›')
    .replace(TELEFONE_CTX, '$1‹telefone›')
    .replace(TELEFONE_CTX_PAR, '$1‹telefone›')
    .replace(ID_SF, (m) => (ehId(m) ? '‹id›' : m));

if (process.argv[1] && path.resolve(fileURLToPath(import.meta.url)).toLowerCase() === path.resolve(process.argv[1]).toLowerCase()) {
  const arq = process.argv[2];
  if (!arq || !fs.existsSync(arq)) process.exit(0);
  const t = fs.readFileSync(arq, 'utf8');
  const l = semDadoPessoal(t);
  if (l !== t) {
    fs.writeFileSync(arq, l);
    console.log(`Dado pessoal removido de ${arq}.`);
  }
}
