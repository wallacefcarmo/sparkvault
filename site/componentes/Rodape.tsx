// Rodape discreto, no lugar do "Feito com Quartz".
import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "../types"
import { pathToRoot } from "../../util/path"

const Rodape: QuartzComponent = ({ fileData }: QuartzComponentProps) => {
  const raiz = pathToRoot(fileData.slug!)
  return (
    <footer class="rodape">
      <span>Sparkvault · ideias + org Salesforce</span>
      <a href={`${raiz}/Org/Changelog`}>Últimas mudanças</a>
    </footer>
  )
}

export default (() => Rodape) satisfies QuartzComponentConstructor
