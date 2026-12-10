// Rodape discreto, no lugar do "Feito com Quartz".
import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "../types"
import { pathToRoot } from "../../util/path"

const Rodape: QuartzComponent = ({ cfg, fileData }: QuartzComponentProps) => {
  const raiz = pathToRoot(fileData.slug!)
  return (
    <footer class="rodape">
      <span>{cfg.pageTitle || "WallStorm Vault"} · ideias + org Salesforce</span>
      <a href={`${raiz}/org/changelog`}>Últimas mudanças</a>
    </footer>
  )
}

// Links antigos (enderecos com maiusculas, acentos e "---"): na pagina 404, leva ao endereco
// padronizado (mesma regra do site/slug.mjs) ou ao nome curto de site.slugs.
Rodape.afterDOMLoaded = `
const ANTIGOS = {
  "org/_org": "org/visao-geral",
  "org/saude-da-org": "org/saude",
  "org/uso-da-org": "org/uso",
}
function enderecoNovo() {
  if (document.body.dataset.slug !== "404") return
  let p
  try {
    p = decodeURIComponent(location.pathname)
  } catch {
    return
  }
  const chave = p
    .split("/")
    .map((s) =>
      s
        .normalize("NFD")
        .replace(/[\\u0300-\\u036f]/g, "")
        .toLowerCase()
        .replace(/&/g, "-e-")
        .replace(/%/g, "-pct")
        .replace(/[^a-z0-9._]+/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, ""),
    )
    .filter(Boolean)
    .join("/")
    .replace(/\\.html$/, "")
  const destino = "/" + (ANTIGOS[chave] ?? chave)
  if (destino !== location.pathname) location.replace(destino + location.search + location.hash)
}
document.addEventListener("nav", enderecoNovo)
`

export default (() => Rodape) satisfies QuartzComponentConstructor
