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
    // Identidade Sparkvault (violeta eletrico + tempestade). Fonte do sistema, sem Google Fonts.
    // Tokens extras e desenho dos componentes: estilo/custom.scss.
    theme: {
      fontOrigin: "local",
      cdnCaching: false,
      typography: {
        header: "system-ui",
        body: "system-ui",
        code: "ui-monospace",
      },
      colors: {
        lightMode: {
          light: "#f6f5fa",
          lightgray: "#dfd9ec",
          gray: "#6c6482",
          darkgray: "#433d54",
          dark: "#1a1626",
          secondary: "#6d28d9",
          tertiary: "#531bb0",
          highlight: "rgba(109, 40, 217, 0.1)",
          textHighlight: "#fde04780",
        },
        darkMode: {
          light: "#0f0b1a",
          lightgray: "#30284c",
          gray: "#8c81ab",
          darkgray: "#c6bddb",
          dark: "#f1edfb",
          secondary: "#b692fc",
          tertiary: "#d5bfff",
          highlight: "rgba(182, 146, 252, 0.14)",
          textHighlight: "#a1620780",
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
