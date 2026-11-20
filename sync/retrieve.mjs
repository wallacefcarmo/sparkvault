// Retrieve dos metadados da org (config.yml) + consulta ao SetupAuditTrail desde a ultima execucao.
// Somente leitura na org.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { semDadoPessoal } from './pessoal.mjs';

import { cfg, STATE, SF_PROJECT, caminho } from './config.mjs';
const SFDIR = SF_PROJECT;
fs.mkdirSync(STATE, { recursive: true });

const run = (cmd, opts = {}) => execSync(cmd, { cwd: SFDIR, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...opts });

// 1. retrieve limpo (remove arquivos apagados na org)
const fa = path.join(SFDIR, 'force-app');
// Limpa o conteudo (nao a pasta em si: no Windows um terminal/editor aberto dentro dela bloqueia o rm).
fs.mkdirSync(fa, { recursive: true });
for (const e of fs.readdirSync(fa)) fs.rmSync(path.join(fa, e), { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
console.log(`Retrieve de ${cfg.org}...`);
run(`sf project retrieve start -x "${caminho(cfg.manifest)}" -o ${cfg.org} --wait 30 --json`);
console.log('Retrieve concluido.');

// 2. SetupAuditTrail desde a ultima execucao
const lastFile = path.join(STATE, 'last-run.txt');
// Org trocada no config: a data da ultima execucao e da org antiga, entao olha os ultimos 7 dias da nova.
const orgFile = path.join(STATE, 'org.txt');
const trocouOrg = fs.existsSync(orgFile) && fs.readFileSync(orgFile, 'utf8').trim() !== cfg.org;
const since = !trocouOrg && fs.existsSync(lastFile)
  ? fs.readFileSync(lastFile, 'utf8').trim()
  : new Date(Date.now() - 7 * 864e5).toISOString().replace(/\.\d+Z$/, 'Z');
const startedAt = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const soql = `SELECT CreatedDate, CreatedBy.Name, Action, Section, Display FROM SetupAuditTrail WHERE CreatedDate > ${since} ORDER BY CreatedDate DESC LIMIT 500`;
try {
  const res = JSON.parse(run(`sf data query -o ${cfg.org} --json -q "${soql}"`));
  // Ignora ruido de processos internos (recalculo de permission set group etc.)
  const rows = (res.result?.records ?? []).filter((r) => r.CreatedBy?.Name && r.CreatedBy.Name !== 'Automated Process'); // sem usuario = upgrade de pacote gerenciado
  if (rows.length) {
    const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
    const md =
      `**Setup Audit Trail desde ${since} (${rows.length})**\n\n| Quando | Quem | Secao | Acao |\n|---|---|---|---|\n` +
      rows.map((r) => `| ${r.CreatedDate.slice(0, 16).replace('T', ' ')} | ${esc(r.CreatedBy?.Name)} | ${esc(r.Section)} | ${esc(semDadoPessoal(r.Display))} |`).join('\n') +
      '\n\n';
    fs.writeFileSync(path.join(STATE, 'audit-latest.md'), md);
  }
  console.log(`Audit trail: ${rows.length} registros desde ${since}.`);
} catch (e) {
  console.warn('Falha ao consultar SetupAuditTrail:', e.message.split('\n')[0]);
}
fs.writeFileSync(lastFile, startedAt);
