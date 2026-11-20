// Hook pos-deploy: faz o deploy e, se deu certo na org do config.yml, dispara o sync do Sparkvault em background.
// Rodar de dentro de qualquer projeto sfdx (cwd = projeto):
//   node "<sparkvault>/sync/deploy-sync.mjs" [argumentos do sf project deploy start]
// Ex.: node ".../deploy-sync.mjs" --source-dir force-app/main/default/classes/Foo.cls -o MinhaSandbox
// O exit code e o do deploy. O sync roda desacoplado (log em sync/.state/sync.log).
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync, execSync } from 'node:child_process';

import { HERE, cfg, STATE } from './config.mjs';
const args = process.argv.slice(2);

const quote = (a) => (/[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
const deploy = spawnSync('sf', ['project', 'deploy', 'start', ...args].map(quote), { stdio: 'inherit', shell: true });
const code = deploy.status ?? 1;
if (code !== 0) process.exit(code);

const sfJson = (cmd) => {
  try {
    return JSON.parse(execSync(`sf ${cmd} --json`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })).result;
  } catch {
    return null;
  }
};
const username = (aliasOrUser) => sfJson(`org display -o ${quote(aliasOrUser)}`)?.username ?? aliasOrUser;

// org alvo do deploy: -o/--target-org explicito ou target-org padrao do projeto atual
const i = args.findIndex((a) => a === '-o' || a === '--target-org' || a.startsWith('--target-org='));
let alvo = i < 0 ? null : args[i].includes('=') ? args[i].split('=')[1] : args[i + 1];
if (!alvo) alvo = sfJson('config get target-org')?.[0]?.value ?? null;

if (!alvo || username(alvo) !== username(cfg.org)) {
  console.log(`\nSparkvault: deploy em "${alvo ?? '?'}" (vault acompanha ${cfg.org}). Sync nao disparado.`);
  process.exit(code);
}

const child = spawn(process.execPath, [path.join(HERE, 'sync.mjs'), '--origem=deploy'], { cwd: HERE, detached: true, stdio: 'ignore', windowsHide: true });
child.unref();
console.log(`\nSparkvault: sync de ${cfg.org} iniciado em background. Log: ${path.join(STATE, 'sync.log')}`);
process.exit(code);
