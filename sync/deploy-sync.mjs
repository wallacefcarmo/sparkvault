// Hook pos-deploy: faz o deploy e, se deu certo na org do config.yml, dispara o sync do WallStorm Vault em background.
// Rodar de dentro de qualquer projeto sfdx (cwd = projeto):
//   node "<wallstorm-vault>/sync/deploy-sync.mjs" [argumentos do sf project deploy start]
// Ex.: node ".../deploy-sync.mjs" --source-dir force-app/main/default/classes/Foo.cls -o MinhaSandbox
// O exit code e o do deploy. O sync roda desacoplado (log em sync/.state/sync.log).
import path from 'node:path';
import { spawn } from 'node:child_process';

import { HERE, cfg, STATE } from './config.mjs';
import { sfSpawnSync, sfSync } from './exec.mjs';
const args = process.argv.slice(2);

const deploy = sfSpawnSync(['project', 'deploy', 'start', ...args], { stdio: 'inherit' });
const code = deploy.status ?? 1;
if (code !== 0) process.exit(code);

const sfJson = (cmdArgs) => {
  try {
    return JSON.parse(sfSync([...cmdArgs, '--json'], { stdio: ['ignore', 'pipe', 'ignore'] })).result;
  } catch {
    return null;
  }
};
const username = (aliasOrUser) => sfJson(['org', 'display', '-o', aliasOrUser])?.username ?? aliasOrUser;

// org alvo do deploy: -o/--target-org explicito ou target-org padrao do projeto atual
const i = args.findIndex((a) => a === '-o' || a === '--target-org' || a.startsWith('--target-org='));
let alvo = i < 0 ? null : args[i].includes('=') ? args[i].split('=')[1] : args[i + 1];
if (!alvo) alvo = sfJson(['config', 'get', 'target-org'])?.[0]?.value ?? null;

if (!alvo || username(alvo) !== username(cfg.org)) {
  console.log(`\nWallStorm Vault: deploy em "${alvo ?? '?'}" (vault acompanha ${cfg.org}). Sync nao disparado.`);
  process.exit(code);
}

const child = spawn(process.execPath, [path.join(HERE, 'sync.mjs'), '--origem=deploy'], { cwd: HERE, detached: true, stdio: 'ignore', windowsHide: true });
child.unref();
console.log(`\nWallStorm Vault: sync de ${cfg.org} iniciado em background. Log: ${path.join(STATE, 'sync.log')}`);
process.exit(code);
