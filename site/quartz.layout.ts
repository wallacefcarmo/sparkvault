import { PageLayout, SharedLayout } from "./quartz/cfg"
import * as Component from "./quartz/components"
// Componentes proprios (pasta componentes/ deste repo, copiada pelo Dockerfile)
import Topo from "./quartz/components/wallstorm/Topo"
import Destaques from "./quartz/components/wallstorm/Destaques"
import Titulo from "./quartz/components/wallstorm/Titulo"
import Rodape from "./quartz/components/wallstorm/Rodape"
import Paineis from "./quartz/components/wallstorm/Paineis"
import Classificador from "./quartz/components/wallstorm/Classificador"
import Acoes from "./quartz/components/wallstorm/Acoes"

// components shared across all pages
export const sharedPageComponents: SharedLayout = {
  head: Component.Head(),
  header: [],
  afterBody: [],
  footer: Rodape(),
}

// Topo fixo (marca, busca, tema e abas), no estilo Lightning.
// Fica na lateral esquerda so para entrar na pagina; o CSS o prende no alto da tela.
const topo = Topo()

// components for pages that display a single page (e.g. a single note)
export const defaultContentPageLayout: PageLayout = {
  beforeBody: [
    Component.ConditionalRender({
      component: Component.Breadcrumbs({ rootName: "Início" }),
      condition: (page) => page.fileData.slug !== "index",
    }),
    Titulo(),
    Component.ContentMeta(),
    Destaques(),
    Component.TagList(),
    Paineis(),
    Acoes(),
  ],
  left: [topo, Component.Explorer()],
  right: [
    Component.Graph(),
    Component.DesktopOnly(Component.TableOfContents()),
    Component.Backlinks(),
  ],
}

// components for pages that display lists of pages  (e.g. tags or folders)
export const defaultListPageLayout: PageLayout = {
  beforeBody: [
    Component.Breadcrumbs({ rootName: "Início" }),
    Component.ArticleTitle(),
    Component.ContentMeta(),
    // Pastas de ideias e projetos: filtros por status, veredito e analise
    Classificador(),
  ],
  left: [topo, Component.Explorer()],
  right: [],
}
