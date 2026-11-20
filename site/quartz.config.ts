import { QuartzConfig } from "./quartz/cfg"
import * as Plugin from "./quartz/plugins"
import { TituloDoCorpo } from "./quartz/components/sparkvault/Titulo"

/**
 * Quartz 4 Configuration
 *
 * See https://quartz.jzhao.xyz/configuration for more information.
 */
const config: QuartzConfig = {
  configuration: {
    pageTitle: "Sparkvault",
    pageTitleSuffix: "",
    enableSPA: true,
    enablePopovers: true,
    // sem analytics: o site e interno e nao deve mandar acessos para servico externo
    analytics: null,
    locale: "pt-BR",
    // dominio publico do site, usado em sitemap/RSS
    baseUrl: process.env.SITE_HOST ?? "sparkvault.local",
    ignorePatterns: ["private", "templates", ".obsidian"],
    defaultDateType: "modified",
    // Tema no estilo Lightning. Fonte do sistema, sem Google Fonts.
    // Tokens extras e desenho dos componentes: estilo/custom.scss.
    theme: {
      fontOrigin: "local",
      cdnCaching: false,
      typography: {
        header: "Segoe UI",
        body: "Segoe UI",
        code: "Cascadia Mono",
      },
      colors: {
        lightMode: {
          light: "#f3f5f8",
          lightgray: "#dde1e6",
          gray: "#8a929e",
          darkgray: "#444b55",
          dark: "#181818",
          secondary: "#0176d3",
          tertiary: "#014486",
          highlight: "rgba(1, 118, 211, 0.08)",
          textHighlight: "#fff23688",
        },
        darkMode: {
          light: "#0e1621",
          lightgray: "#2a3a50",
          gray: "#6b7a8f",
          darkgray: "#bac4d2",
          dark: "#e7ecf3",
          secondary: "#6db3f8",
          tertiary: "#a8d1fb",
          highlight: "rgba(109, 179, 248, 0.12)",
          textHighlight: "#b3aa0288",
        },
      },
    },
  },
  plugins: {
    transformers: [
      Plugin.FrontMatter(),
      Plugin.CreatedModifiedDate({
        priority: ["frontmatter", "filesystem"],
      }),
      Plugin.SyntaxHighlighting({
        theme: {
          light: "github-light",
          dark: "github-dark",
        },
        keepBackground: false,
      }),
      Plugin.ObsidianFlavoredMarkdown({ enableInHtmlEmbed: false }),
      Plugin.GitHubFlavoredMarkdown(),
      Plugin.TableOfContents(),
      Plugin.CrawlLinks({ markdownLinkResolution: "shortest" }),
      TituloDoCorpo(),
      Plugin.Description(),
      Plugin.Latex({ renderEngine: "katex" }),
    ],
    filters: [Plugin.RemoveDrafts()],
    emitters: [
      Plugin.AliasRedirects(),
      Plugin.ComponentResources(),
      Plugin.ContentPage(),
      Plugin.FolderPage(),
      Plugin.TagPage(),
      Plugin.ContentIndex({
        enableSiteMap: true,
        enableRSS: false,
      }),
      Plugin.Assets(),
      Plugin.Static(),
      Plugin.Favicon(),
      Plugin.NotFoundPage(),
    ],
  },
}

export default config
