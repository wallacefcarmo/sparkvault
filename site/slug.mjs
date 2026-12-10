// Endereços do site padronizados: minúsculas, sem acento, palavras separadas por um hífen só.
// Ex.: "Guia do time" -> "guia-do-time" (antes: "Guia-do-time"); "Saúde da Org" -> "saude-da-org".
// Roda no build (Dockerfile), depois do clone do Quartz. Muda o sluggify do Quartz, que vale para
// arquivos, links e tags ao mesmo tempo (os links continuam batendo com as páginas).
// Também mantém o nome original da pasta no título da página de pasta ("Pasta: Ideias", não "ideias").
// Uso: node slug.mjs [pasta do Quartz]
import fs from 'node:fs';
import path from 'node:path';

const raiz = path.resolve(process.argv[2] ?? '.');
const trocar = (rel, de, para) => {
  const f = path.join(raiz, rel);
  const txt = fs.readFileSync(f, 'utf8');
  if (txt.includes('// slug-padrao')) return false; // ja aplicado
  if (!de.test(txt)) throw new Error(`slug.mjs: trecho esperado nao encontrado em ${rel} (versao do Quartz mudou?)`);
  fs.writeFileSync(f, txt.replace(de, para));
  console.log(`slug.mjs: ${rel} ajustado`);
  return true;
};

trocar(
  'quartz/util/path.ts',
  /function sluggify\(s: string\): string \{[\s\S]*?\n\}\n/,
  `function sluggify(s: string): string {
  // slug-padrao - minusculas, sem acento, um hifen entre palavras
  return s
    .split("/")
    .map((segment) =>
      segment
        .normalize("NFD")
        .replace(/[\\u0300-\\u036f]/g, "")
        .toLowerCase()
        .replace(/&/g, "-e-")
        .replace(/%/g, "-pct")
        .replace(/[^a-z0-9._]+/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, ""),
    )
    .join("/") // always use / as sep
    .replace(/\\/$/, "")
}
`,
);

const pasta = trocar(
  'quartz/plugins/emitters/folderPage.tsx',
  /title: `\$\{i18n\(locale\)\.pages\.folderContent\.folder\}: \$\{folder\}`,/,
  'title: `${i18n(locale).pages.folderContent.folder}: ${nomeDaPasta(folder, content)}`, // slug-padrao',
);
if (pasta) fs.appendFileSync(
  path.join(raiz, 'quartz/plugins/emitters/folderPage.tsx'),
  `
// slug-padrao - nome da pasta como esta no conteudo (com maiusculas e acentos), nao o slug
function nomeDaPasta(folder: string, content: ProcessedContent[]): string {
  const n = folder.split("/").length
  for (const [, file] of content) {
    const rel = file.data.relativePath
    if (rel && file.data.slug?.startsWith(folder + "/")) return rel.split("/").slice(0, n).join("/")
  }
  return folder
}
`,
);
