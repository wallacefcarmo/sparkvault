import { QuartzConfig } from "./quartz/cfg"
import * as Plugin from "./quartz/plugins"
import { TituloDoCorpo } from "./quartz/components/wallstorm/Titulo"

/**
 * Quartz 4 Configuration
 *
 * See https://quartz.jzhao.xyz/configuration for more information.
 */
const config: QuartzConfig = {
  configuration: {
    pageTitle: "WallStorm Vault",
    pageTitleSuffix: "",
    enableSPA: true,
    enablePopovers: true,
    // sem analytics: o site e interno e nao deve mandar acessos para servico externo
    analytics: null,
    locale: "pt-BR",
    // dominio publico do site, usado em sitemap/RSS
    baseUrl: process.env.SITE_HOST ?? "wallstorm-vault.local",
    ignorePatterns: ["private", "templates", "Templates", "_Agente", ".obsidian"],
    defaultDateType: "modified",
    // Identidade WallStorm Vault (Storm Navy + Volt Violet). Fonte do sistema, sem Google Fonts.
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
          light: "#f6f7fb",
          lightgray: "#dce1ef",
          gray: "#5a637d",
          darkgray: "#2a324b",
          dark: "#0b132b",
          secondary: "#7c3aed",
          tertiary: "#032d60",
          highlight: "rgba(124, 58, 237, 0.1)",
          textHighlight: "#d8b4fe66",
        },
        darkMode: {
          light: "#0b132b",
          lightgray: "#2a3154",
          gray: "#8f98b8",
          darkgray: "#cfd6ec",
          dark: "#f4f6fc",
          secondary: "#b486fc",
          tertiary: "#d8b4fe",
          highlight: "rgba(159, 92, 246, 0.16)",
          textHighlight: "#7c3aed66",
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
