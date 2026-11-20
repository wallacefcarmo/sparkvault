// Sync completo: retrieve + generate + commit do vault (opcional, config.gitCommit).
// Ponto de entrada unico para: execucao manual, rotina agendada e hook pos-deploy.
// Uso: node sync.mjs [--origem=manual|agendado|deploy]
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync, execSync } from 'node:child_process';

import { HERE, cfg, STATE, VAULT, repoProprio } from './config.mjs';
fs.mkdirSync(STATE, { recursive: true });

const origem = (process.argv.find((a) => a.startsWith('--origem=')) ?? '--origem=manual').split('=')[1];
const LOG = path.join(STATE, 'sync.log');
const LOCK = path.join(STATE, 'sync.lock');
const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const log = (msg) => {
  const line = `[${now()}] [${origem}] ${msg}`;
  console.log(line);
  fs.appendFileSync(LOG, line + '\n');
};

// Lock: evita dois syncs simultaneos (ex.: deploy durante a rotina agendada). Lock com mais de 1h e considerado orfao.
if (fs.existsSync(LOCK) && Date.now() - fs.statSync(LOCK).mtimeMs < 3600e3) {
  log(`Sync ja em andamento (${fs.readFileSync(LOCK, 'utf8').trim()}). Ignorando.`);
  process.exit(0);
}
// --se-necessario (rotina agendada): pula se ja houve sync com sucesso dentro do periodo da frequencia.
// Permite ter dois gatilhos (horario fixo + logon) sem rodar duas vezes no mesmo dia/semana.
const LAST_OK = path.join(STATE, 'last-ok.txt');
if (process.argv.includes('--se-necessario') && fs.existsSync(LAST_OK)) {
  const horas = (Date.now() - Date.parse(fs.readFileSync(LAST_OK, 'utf8').trim())) / 3600e3;
  const janela = cfg.frequencia === 'semanal' ? 6 * 24 : 20;
  if (horas < janela) {
    log(`Ultimo sync ha ${horas.toFixed(1)}h (< ${janela}h para ${cfg.frequencia}). Pulando.`);
    process.exit(0);
  }
}
fs.writeFileSync(LOCK, `pid ${process.pid} desde ${now()}`);

const step = (script, ...args) => {
  const r = spawnSync(process.execPath, [path.join(HERE, script), ...args], { cwd: HERE, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
  if (out) fs.appendFileSync(LOG, out.split(/\r?\n/).map((l) => `    ${l}`).join('\n') + '\n');
  if (r.status !== 0) throw new Error(`${script} falhou (exit ${r.status}): ${out.split(/\r?\n/).slice(-3).join(' | ')}`);
  return out;
};

let code = 0;
try {
  log(`Inicio do sync de ${cfg.org}`);
  step('retrieve.mjs');
  // Uso em producao (so leitura). Falha aqui nao derruba o sync: as notas usam a ultima medicao.
  if (cfg.uso?.ativo) {
    try {
      log(step('uso.mjs').split(/\r?\n/).pop());
    } catch (e) {
      log(`AVISO uso: ${e.message}`);
    }
  }
  // Saude da org (producao, so leitura): demora, entao roda em segundo plano a cada cfg.saude.dias.
  // Este sync usa a medicao anterior; o proximo pega a nova.
  if (cfg.saude?.ativo) {
    const arq = path.join(STATE, 'saude.json');
    const marca = path.join(STATE, 'saude-iniciado.txt');
    const idadeDias = (f) => (fs.existsSync(f) ? (Date.now() - fs.statSync(f).mtimeMs) / 864e5 : Infinity);
    if (idadeDias(arq) >= (cfg.saude.dias ?? 7) - 0.5 && idadeDias(marca) > 2 / 24) {
      fs.writeFileSync(marca, now());
      const saida = fs.openSync(path.join(STATE, 'saude.log'), 'a');
      spawn(process.execPath, [path.join(HERE, 'saude.mjs')], { cwd: HERE, detached: true, windowsHide: true, stdio: ['ignore', saida, saida] }).unref();
      log('Saude da org: medicao iniciada em segundo plano (sync/.state/saude.log)');
    }
  }
  // Changelog sem dado pessoal (e-mail, telefone, Id) mesmo em linhas antigas do audit trail; idempotente
  const limpou = step('pessoal.mjs', path.join(VAULT, 'Changelog.md'));
  if (limpou) log(limpou);
  const out = step('generate.mjs');
  const resumo = out.split(/\r?\n/).reverse().find((l) => l.startsWith('OK ')) ?? 'OK';
  log(resumo);
  if (cfg.cofreDestino) log(step('publish.mjs').split(/\r?\n/).pop());
  // Site: monta content/ com o cofre + Org e faz push do repo do site; falha aqui nao invalida o sync do vault
  if (cfg.site?.publicar) {
    try {
      log(step('site.mjs', '--push').split(/\r?\n/).slice(-2).join(' | '));
    } catch (e) {
      log(`AVISO site: ${e.message}`);
    }
  }
  fs.writeFileSync(LAST_OK, now());

  // Historico da org: commit no repositorio Git do proprio vault (privado), nunca no repo da ferramenta.
  if (cfg.gitCommit) {
    const git = (args) => execSync(`git ${args}`, { cwd: VAULT, encoding: 'utf8' }).trim();
    if (!repoProprio(VAULT, git)) {
      log(`AVISO gitCommit: ${VAULT} nao e um repositorio Git proprio. Rode "git init" nessa pasta. Commit pulado.`);
    } else {
      git('add -A .');
      // So o carimbo "Ultima sincronizacao" do _Org.md mudou = nada real a registrar.
      const staged = git('diff --cached --name-only').split(/\r?\n/).filter(Boolean);
      if (staged.length && staged.every((f) => f === 'Org/_Org.md')) {
        git('reset -q -- Org/_Org.md');
        log('Sem mudancas na org (so o carimbo de data), nada a commitar.');
      } else if (staged.length) {
        const delta = resumo.match(/\| (.+)$/)?.[1] ?? '';
        const msg = `sync(${cfg.org}): ${now().slice(0, 16).replace('T', ' ')} UTC ${delta} [${origem}]`;
        execSync(`git commit -q -m "${msg}"`, { cwd: VAULT });
        log(`Commit: ${msg}`);
      } else {
        log('Sem mudancas no vault, nada a commitar.');
      }
    }
  }
} catch (e) {
  code = 1;
  log(`ERRO: ${e.message}`);
} finally {
  fs.rmSync(LOCK, { force: true });
}
process.exit(code);
