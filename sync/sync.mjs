// Sync completo: retrieve + generate + commit do vault (opcional, config.gitCommit).
// Ponto de entrada unico para: execucao manual, rotina agendada e hook pos-deploy.
// Uso: node sync.mjs [--origem=manual|agendado|deploy]
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

import { HERE, cfg, STATE, VAULT, repoProprio } from './config.mjs';
import { gitNoDir } from './exec.mjs';
fs.mkdirSync(STATE, { recursive: true });

const origem = (process.argv.find((a) => a.startsWith('--origem=')) ?? '--origem=manual').split('=')[1];
const LOG = path.join(STATE, 'sync.log');
const LOCK = path.join(STATE, 'sync.lock');
const LOCK_TTL = 3600e3;
const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const log = (msg) => {
  const line = `[${now()}] [${origem}] ${msg}`;
  console.log(line);
  fs.appendFileSync(LOG, line + '\n');
};

// Lock atomico (flag wx): evita dois syncs simultaneos (ex.: deploy durante a rotina agendada).
// Lock com mais de 1h ou cujo PID nao esta mais vivo e considerado orfao.
const pidVivo = (pid) => {
  if (!pid || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
};
const meuLock = `pid ${process.pid} desde ${now()}`;
const adquirirLock = () => {
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    try {
      fs.writeFileSync(LOCK, meuLock, { flag: 'wx' });
      return true;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let idade = 0;
      let dono = '';
      try {
        idade = Date.now() - fs.statSync(LOCK).mtimeMs;
        dono = fs.readFileSync(LOCK, 'utf8').trim();
      } catch (se) {
        if (se.code === 'ENOENT') continue;
        throw se;
      }
      const pid = Number(dono.match(/^pid (\d+)\b/)?.[1] ?? 0);
      if (pidVivo(pid) || (idade < LOCK_TTL && !pid)) {
        log(`Sync ja em andamento (${dono || 'sem info'}). Ignorando.`);
        return false;
      }
      log(`Lock orfao removido (${dono || 'sem info'}, ${(idade / 3600e3).toFixed(1)}h).`);
      fs.rmSync(LOCK, { force: true });
    }
  }
  log('Sync ja em andamento (corrida no lock). Ignorando.');
  return false;
};

if (!adquirirLock()) process.exit(0);

const step = (script, ...args) => {
  const r = spawnSync(process.execPath, [path.join(HERE, script), ...args], { cwd: HERE, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
  if (out) fs.appendFileSync(LOG, out.split(/\r?\n/).map((l) => `    ${l}`).join('\n') + '\n');
  if (r.status !== 0) throw new Error(`${script} falhou (exit ${r.status}): ${out.split(/\r?\n/).slice(-3).join(' | ')}`);
  return out;
};

const rodar = () => {
  // --se-necessario (rotina agendada): pula se ja houve sync com sucesso dentro do periodo da frequencia.
  // Permite ter dois gatilhos (horario fixo + logon) sem rodar duas vezes no mesmo dia/semana.
  const LAST_OK = path.join(STATE, 'last-ok.txt');
  if (process.argv.includes('--se-necessario') && fs.existsSync(LAST_OK)) {
    const horas = (Date.now() - Date.parse(fs.readFileSync(LAST_OK, 'utf8').trim())) / 3600e3;
    const janela = cfg.frequencia === 'semanal' ? 6 * 24 : 20;
    if (horas < janela) {
      log(`Ultimo sync ha ${horas.toFixed(1)}h (< ${janela}h para ${cfg.frequencia}). Pulando.`);
      return;
    }
  }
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
      try {
        spawn(process.execPath, [path.join(HERE, 'saude.mjs')], { cwd: HERE, detached: true, windowsHide: true, stdio: ['ignore', saida, saida] }).unref();
      } finally {
        fs.closeSync(saida);
      }
      log('Saude da org: medicao iniciada em segundo plano (sync/.state/saude.log)');
    }
  }
  const out = step('generate.mjs');
  // Changelog sem dado pessoal (e-mail, telefone, Id), inclusive no audit trail recem-anexado; idempotente
  const limpou = step('pessoal.mjs', path.join(VAULT, 'Changelog.md'));
  if (limpou) log(limpou);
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
    const git = gitNoDir(VAULT);
    if (!repoProprio(VAULT, git)) {
      log(`AVISO gitCommit: ${VAULT} nao e um repositorio Git proprio. Rode "git init" nessa pasta. Commit pulado.`);
    } else {
      git(['add', '-A', '.']);
      // So o carimbo "Ultima sincronizacao" do _Org.md mudou = nada real a registrar.
      const staged = git(['diff', '--cached', '--name-only']).split(/\r?\n/).filter(Boolean);
      if (staged.length && staged.every((f) => f === 'Org/_Org.md')) {
        git(['reset', '-q', '--', 'Org/_Org.md']);
        log('Sem mudancas na org (so o carimbo de data), nada a commitar.');
      } else if (staged.length) {
        const delta = resumo.match(/\| (.+)$/)?.[1] ?? '';
        const msg = `sync(${cfg.org}): ${now().slice(0, 16).replace('T', ' ')} UTC ${delta} [${origem}]`;
        git(['commit', '-q', '-m', msg]);
        log(`Commit: ${msg}`);
      } else {
        log('Sem mudancas no vault, nada a commitar.');
      }
    }
  }
};

let code = 0;
try {
  rodar();
} catch (e) {
  code = 1;
  log(`ERRO: ${e.message}`);
} finally {
  try {
    if (fs.existsSync(LOCK) && fs.readFileSync(LOCK, 'utf8') === meuLock) fs.rmSync(LOCK, { force: true });
  } catch {}
}
process.exit(code);
