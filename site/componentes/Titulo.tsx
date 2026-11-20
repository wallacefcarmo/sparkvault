// Titulo da nota sem repeticao. As notas do cofre e da Org comecam com um "# Titulo" proprio, e o
// Quartz ainda mostra o nome do arquivo em cima: o titulo aparecia duas vezes.
// O transformer tira esse primeiro H1 do corpo e guarda; o componente mostra ele no lugar do
// titulo padrao (mantendo formatacao, como `codigo`). Sem H1 no inicio, vale o titulo normal.
import { Root, Element } from "hast"
import { QuartzTransformerPlugin } from "../../plugins/types"
import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "../types"
import { htmlToJsx } from "../../util/jsx"
import { classNames } from "../../util/lang"

declare module "vfile" {
  interface DataMap {
    tituloH1: Element
  }
}

const vazio = (n: Root["children"][number]) => n.type === "text" && n.value.trim() === ""

export const TituloDoCorpo: QuartzTransformerPlugin = () => ({
  name: "TituloDoCorpo",
  htmlPlugins() {
    return [
      () => (tree: Root, file) => {
        const i = tree.children.findIndex((n) => !vazio(n))
        const primeiro = tree.children[i]
        if (primeiro?.type === "element" && primeiro.tagName === "h1") {
          file.data.tituloH1 = primeiro
          tree.children.splice(i, 1)
        }
      },
    ]
  },
})

const Titulo: QuartzComponent = ({ fileData, displayClass }: QuartzComponentProps) => {
  const h1 = fileData.tituloH1
  const classe = classNames(displayClass, "article-title")
  if (h1) {
    const { id: _id, ...resto } = h1.properties ?? {}
    return htmlToJsx(fileData.filePath!, {
      type: "root",
      children: [{ ...h1, properties: { ...resto, className: [classe] } }],
    })
  }
  const titulo = fileData.frontmatter?.title
  return titulo ? <h1 class={classe}>{titulo}</h1> : null
}

Titulo.css = `
.article-title {
  margin: 2rem 0 0 0;
}
`

export default (() => Titulo) satisfies QuartzComponentConstructor
