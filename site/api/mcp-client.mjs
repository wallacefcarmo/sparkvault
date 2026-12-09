// Cliente MCP (Model Context Protocol, JSON-RPC 2.0) sem dependencias externas.
// Suporta transporte stdio (ex.: @salesforce/mcp ou site/api/wallstorm-mcp.mjs) e Streamable HTTP.
import { spawn } from 'node:child_process';
import readline from 'node:readline';

const PROTOCOL_VERSION = '2024-11-05';
const CLIENT_INFO = { name: 'wallstorm-vault-portal', version: '0.1.0' };
const IS_WIN = process.platform === 'win32';

const quoteWinCmd = (a) => {
  const s = String(a);
  if (/[\r\n\0"]/.test(s)) throw new Error('Argumento invalido para processo externo.');
  if (!s.length) return '""';
  return `"${s.replace(/(\\+)$/, '$1$1')}"`;
};

const spawnMcp = (command, args, opts) => {
  // Binario direto (ex.: node): evita shell em todas as plataformas.
  const isNode = command === process.execPath || /(^|[\\/])node(\.exe)?$/i.test(command);
  if (!IS_WIN || isNode) {
    return spawn(command, args, { ...opts, windowsHide: true });
  }
  const line = [command, ...args].map(quoteWinCmd).join(' ');
  return spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${line}"`], {
    ...opts,
    windowsHide: true,
    windowsVerbatimArguments: true,
  });
};

export function extractToolJson(result) {
  if (!result) return null;
  if (result.structuredContent && typeof result.structuredContent === 'object') {
    return result.structuredContent;
  }
  const texts = (result.content ?? [])
    .filter((c) => c?.type === 'text' && typeof c.text === 'string')
    .map((c) => c.text.trim())
    .filter(Boolean);
  for (const t of texts) {
    try {
      return JSON.parse(t);
    } catch {
      const m = t.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
      if (m) {
        try {
          return JSON.parse(m[0]);
        } catch {}
      }
    }
  }
  return { rawText: texts.join('\n') };
}

export async function createStdioMcpClient({ command, args = [], env = {}, cwd, timeoutMs = 30_000 }) {
  const proc = spawnMcp(command, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  let nextId = 1;
  let closed = false;
  const pending = new Map();
  const stderrLines = [];

  proc.stderr.on('data', (chunk) => {
    const lines = String(chunk).split(/\r?\n/).filter(Boolean);
    stderrLines.push(...lines);
    if (stderrLines.length > 30) stderrLines.splice(0, stderrLines.length - 30);
  });

  const rejectAll = (err) => {
    for (const [, p] of pending) {
      clearTimeout(p.timer);
      p.reject(err);
    }
    pending.clear();
  };

  proc.on('error', (err) => {
    closed = true;
    rejectAll(new Error(`Falha ao iniciar servidor MCP (${command}): ${err.message}`));
  });
  proc.on('exit', (code, signal) => {
    closed = true;
    const detalhe = stderrLines.slice(-3).join(' | ');
    rejectAll(
      new Error(
        `Servidor MCP encerrou (${signal ?? `exit ${code}`})${detalhe ? `: ${detalhe}` : ''}`,
      ),
    );
  });

  const rl = readline.createInterface({ input: proc.stdout, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed || !trimmed.startsWith('{')) return;
    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      return;
    }
    if (msg.id == null || !pending.has(msg.id)) return;
    const req = pending.get(msg.id);
    pending.delete(msg.id);
    clearTimeout(req.timer);
    if (msg.error) {
      req.reject(new Error(msg.error.message || `Erro MCP (${msg.error.code ?? 'desconhecido'})`));
    } else {
      req.resolve(msg.result);
    }
  });

  const send = (payload) => {
    if (closed || !proc.stdin.writable) throw new Error('Conexao MCP fechada.');
    proc.stdin.write(JSON.stringify(payload) + '\n');
  };

  const request = (method, params, ms = timeoutMs) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Tempo esgotado na chamada MCP "${method}" (${Math.round(ms / 1000)}s).`));
      }, ms);
      pending.set(id, { resolve, reject, timer });
      try {
        send({ jsonrpc: '2.0', id, method, params });
      } catch (err) {
        clearTimeout(timer);
        pending.delete(id);
        reject(err);
      }
    });

  const close = () => {
    if (closed) return;
    closed = true;
    rl.close();
    try {
      proc.stdin.end();
    } catch {}
    const killer = setTimeout(() => {
      try {
        proc.kill('SIGTERM');
      } catch {}
    }, 300);
    killer.unref?.();
  };

  try {
    const serverInfo = await request('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: CLIENT_INFO,
    });
    send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    return {
      serverInfo,
      listTools: (ms) => request('tools/list', {}, ms),
      callTool: (name, toolArgs = {}, ms = 90_000) =>
        request('tools/call', { name, arguments: toolArgs }, ms),
      close,
    };
  } catch (err) {
    close();
    throw err;
  }
}

export async function createHttpMcpClient({ url, authHeader = '', timeoutMs = 30_000 }) {
  let nextId = 1;
  let sessionId = null;

  const parseBody = async (res) => {
    const ct = res.headers.get('content-type') || '';
    const text = await res.text();
    if (ct.includes('text/event-stream')) {
      const events = text
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trim())
        .filter(Boolean);
      for (let i = events.length - 1; i >= 0; i--) {
        try {
          const parsed = JSON.parse(events[i]);
          if (parsed && (parsed.result !== undefined || parsed.error !== undefined)) return parsed;
        } catch {}
      }
      throw new Error('Resposta SSE do servidor MCP sem payload JSON-RPC.');
    }
    return text ? JSON.parse(text) : {};
  };

  const post = async (payload, ms = timeoutMs) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    try {
      const headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      };
      if (authHeader) headers.Authorization = authHeader;
      if (sessionId) headers['mcp-session-id'] = sessionId;
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: ctrl.signal,
      });
      const sid = res.headers.get('mcp-session-id');
      if (sid) sessionId = sid;
      if (!res.ok) {
        const body = (await res.text()).slice(0, 200);
        throw new Error(`Servidor MCP HTTP ${res.status}${body ? `: ${body}` : ''}`);
      }
      if (payload.id == null) return null;
      const msg = await parseBody(res);
      if (msg.error) throw new Error(msg.error.message || `Erro MCP (${msg.error.code ?? 'desconhecido'})`);
      return msg.result;
    } finally {
      clearTimeout(timer);
    }
  };

  const serverInfo = await post({
    jsonrpc: '2.0',
    id: nextId++,
    method: 'initialize',
    params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: CLIENT_INFO },
  });
  await post({ jsonrpc: '2.0', method: 'notifications/initialized' }).catch(() => {});

  return {
    serverInfo,
    listTools: (ms) => post({ jsonrpc: '2.0', id: nextId++, method: 'tools/list', params: {} }, ms),
    callTool: (name, toolArgs = {}, ms = 90_000) =>
      post({ jsonrpc: '2.0', id: nextId++, method: 'tools/call', params: { name, arguments: toolArgs } }, ms),
    close: () => {},
  };
}
