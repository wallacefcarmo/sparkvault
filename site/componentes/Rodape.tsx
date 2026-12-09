// Rodape discreto, no lugar do "Feito com Quartz".
import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "../types"
import { pathToRoot } from "../../util/path"

const Rodape: QuartzComponent = ({ cfg, fileData }: QuartzComponentProps) => {
  const raiz = pathToRoot(fileData.slug!)
  return (
    <footer class="rodape">
      <span>{cfg.pageTitle || "WallStorm Vault"} · ideias + org Salesforce</span>
      <a href={`${raiz}/Org/Changelog`}>Últimas mudanças</a>
    </footer>
  )
}

export default (() => Rodape) satisfies QuartzComponentConstructor
