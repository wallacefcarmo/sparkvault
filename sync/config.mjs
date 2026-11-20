// Carrega o config.yml (ou o arquivo em SPARKVAULT_CONFIG) e resolve os caminhos.
// Caminhos do config sao relativos a raiz do repositorio, ou absolutos.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..');
export const caminho = (p) => path.resolve(ROOT, p);

const arquivo = caminho(process.env.SPARKVAULT_CONFIG ?? 'config.yml');
if (!fs.existsSync(arquivo)) {
  console.error(`Config nao encontrado: ${arquivo}\nCopie config.example.yml para config.yml e ajuste (veja docs/instalacao.md).`);
  process.exit(1);
}
export const cfg = YAML.parse(fs.readFileSync(arquivo, 'utf8')) ?? {};
if (!cfg.org) {
  console.error(`${arquivo}: "org" (alias do sf CLI) e obrigatorio.`);
  process.exit(1);
}
cfg.cofreDestino = cfg.cofreDestino ? caminho(cfg.cofreDestino) : '';

export const STATE = caminho(cfg.estado ?? 'sync/.state');
export const VAULT = caminho(cfg.vault ?? 'vault');
export const SF_PROJECT = caminho(cfg.salesforceProject ?? 'salesforce');

// Repositorio Git proprio da pasta (toplevel == pasta)? Notas da org e conteudo do site nunca vao para o repo da ferramenta.
export const repoProprio = (dir, git) => {
  try {
    const topo = git('rev-parse --show-toplevel');
    return path.resolve(topo).toLowerCase() === path.resolve(dir).toLowerCase();
  } catch {
    return false;
  }
};
