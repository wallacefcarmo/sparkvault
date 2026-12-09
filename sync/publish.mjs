// Publica vault/Org (gerado) no cofre Obsidian de destino (config.cofreDestino), em <cofre>/Org,
// e o vault/Changelog.md em <cofre>/Org/Changelog.md.
// Espelho incremental: so grava arquivos com conteudo diferente e apaga o que nao existe mais na origem,
// para nao gerar trafego desnecessario no Obsidian Sync.
// Seguranca: so mexe em <cofre>/Org, e so se ela ainda nao existir ou ja tiver sido criada pelo sync.
import fs from 'node:fs';
import path from 'node:path';

import { cfg, VAULT } from './config.mjs';
if (!cfg.cofreDestino) {
  console.log('Publicacao: cofreDestino vazio no config.yml, nada a fazer.');
  process.exit(0);
}
if (!fs.existsSync(cfg.cofreDestino)) throw new Error(`cofreDestino nao encontrado: ${cfg.cofreDestino}`);

const SRC = path.join(VAULT, 'Org');
const DST = path.join(cfg.cofreDestino, 'Org');
const MARCA = 'gerado_por: wallstorm-vault';

if (fs.existsSync(DST)) {
  const idx = path.join(DST, '_Org.md');
  if (!fs.existsSync(idx) || !fs.readFileSync(idx, 'utf8').includes(MARCA)) {
    throw new Error(`${DST} existe e nao foi criada pelo WallStorm Vault. Publicacao abortada para nao apagar notas.`);
  }
}

// mapa relativo -> conteudo (Buffer) do que deve existir no destino
const want = new Map();
const walk = (dir, rel = '') => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = path.join(rel, e.name);
    if (e.isDirectory()) walk(path.join(dir, e.name), r);
    else want.set(r, fs.readFileSync(path.join(dir, e.name)));
  }
};
walk(SRC);
const changelog = path.join(VAULT, 'Changelog.md');
if (fs.existsSync(changelog)) want.set('Changelog.md', fs.readFileSync(changelog));

let gravados = 0;
let removidos = 0;
for (const [rel, buf] of want) {
  const f = path.join(DST, rel);
  if (fs.existsSync(f) && fs.readFileSync(f).equals(buf)) continue;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, buf);
  gravados++;
}

// remove o que sobrou no destino (arquivos e pastas vazias)
const prune = (dir, rel = '') => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = path.join(rel, e.name);
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      prune(full, r);
      if (!fs.readdirSync(full).length) fs.rmdirSync(full);
    } else if (!want.has(r)) {
      fs.rmSync(full);
      removidos++;
    }
  }
};
prune(DST);

console.log(`Publicado em ${DST}: ${gravados} gravados, ${removidos} removidos, ${want.size} no total.`);
