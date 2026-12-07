// Execucao segura de comandos externos (git e sf), sem interpolacao em shell.
// No Windows, sf e um .cmd: o Node 22+ rejeita execFile direto em .cmd (EINVAL), entao
// passamos por cmd.exe /d /s /c com windowsVerbatimArguments e quoting explicito por argumento.
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const quoteWin = (a) => {
  const s = String(a);
  if (/[\r\n\0"]/.test(s)) throw new Error('Argumento invalido para execucao no Windows.');
  return `"${s.replace(/(\\+)$/, '$1$1')}"`;
};

export const sfCmd = (args) => {
  const list = args.map(String);
  if (process.platform === 'win32') {
    const cmdLine = `"${['sf', ...list].map(quoteWin).join(' ')}"`;
    return { file: 'cmd.exe', args: ['/d', '/s', '/c', cmdLine], opts: { windowsVerbatimArguments: true } };
  }
  return { file: 'sf', args: list, opts: {} };
};

export const git = (args, opts = {}) => {
  const out = execFileSync('git', args.map(String), { encoding: 'utf8', ...opts });
  return typeof out === 'string' ? out.trim() : out;
};

export const gitNoDir = (cwd) => (args, opts = {}) => git(args, { cwd, ...opts });

export const sfSync = (args, opts = {}) => {
  const c = sfCmd(args);
  return execFileSync(c.file, c.args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...c.opts, ...opts });
};

export const sfSpawnSync = (args, opts = {}) => {
  const c = sfCmd(args);
  return spawnSync(c.file, c.args, { ...c.opts, ...opts });
};

export const sfJson = async (args, opts = {}) => {
  const c = sfCmd(args);
  try {
    const { stdout } = await execFileAsync(c.file, c.args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...c.opts, ...opts });
    return JSON.parse(stdout);
  } catch (e) {
    let msg = e.message;
    try {
      const j = JSON.parse(e.stdout);
      msg = j.message ?? j[0]?.message ?? msg;
    } catch {}
    throw new Error(String(msg).split(/\r?\n/)[0]);
  }
};
