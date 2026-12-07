// Topo fixo no estilo Lightning: faixa marinho com marca, busca e
// tema; abaixo, as abas do app como no Lightning. A busca e o tema sao os componentes do proprio
// Quartz, so montados aqui dentro.
import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "../types"
import { concatenateResources } from "../../util/resources"
import { pathToRoot } from "../../util/path"
import SearchCtor from "../Search"
import DarkmodeCtor from "../Darkmode"

type Aba = { rotulo: string; destino: string; ativa: (slug: string) => boolean; opcional?: boolean }

const ABAS: Aba[] = [
  { rotulo: "Início", destino: "", ativa: (s) => s === "index" },
  { rotulo: "Ideias", destino: "Ideias/", ativa: (s) => s.startsWith("Ideias/"), opcional: true },
  { rotulo: "Projetos", destino: "Projetos/", ativa: (s) => s.startsWith("Projetos/"), opcional: true },
  { rotulo: "Sistemas", destino: "Sistemas/", ativa: (s) => s.startsWith("Sistemas/"), opcional: true },
  {
    rotulo: "Integrações",
    destino: "Mapa-de-Integrações",
    ativa: (s) => s === "Mapa-de-Integrações",
    opcional: true,
  },
  {
    rotulo: "Org Salesforce",
    destino: "Org/_Org",
    ativa: (s) =>
      s.startsWith("Org/") &&
      s !== "Org/Changelog" &&
      s !== "Org/Uso-da-Org" &&
      s !== "Org/Saúde-da-Org",
  },
  { rotulo: "Saúde", destino: "Org/Saúde-da-Org", ativa: (s) => s === "Org/Saúde-da-Org", opcional: true },
  { rotulo: "Uso", destino: "Org/Uso-da-Org", ativa: (s) => s === "Org/Uso-da-Org", opcional: true },
  { rotulo: "Mudanças", destino: "Org/Changelog", ativa: (s) => s === "Org/Changelog", opcional: true },
  { rotulo: "Ações", destino: "Acoes", ativa: (s) => s === "Acoes", opcional: true },
]

// O Explorer do Quartz chama scrollIntoView na nota ativa, o que rola tambem a janela e esconde o
// titulo sob o topo fixo. Dentro do explorer, rola so a lista, deixando a nota ativa no terco de cima.
const EXPLORER_SEM_ROLAR_PAGINA = `
(() => {
  const original = Element.prototype.scrollIntoView
  Element.prototype.scrollIntoView = function (arg) {
    if (!this.closest || !this.closest(".explorer")) return original.call(this, arg)
    let caixa = this.parentElement
    while (caixa && !caixa.classList.contains("explorer")) {
      const oy = getComputedStyle(caixa).overflowY
      if ((oy === "auto" || oy === "scroll") && caixa.scrollHeight > caixa.clientHeight) break
      caixa = caixa.parentElement
    }
    if (!caixa || caixa.classList.contains("explorer")) return
    const alvo = this.getBoundingClientRect().top - caixa.getBoundingClientRect().top + caixa.scrollTop
    caixa.scrollTo({ top: Math.max(0, alvo - caixa.clientHeight / 3) })
  }
})()
`

// Marca do Sparkvault: cerebro numa nuvem, partido por um raio (mesmo desenho de estilo/icone.svg).
const Marca = () => (
  <svg class="marca-icone" viewBox="0.2 -0.6 34.4 34.4" aria-hidden="true">
    <defs>
      <linearGradient id="sparkvault-nuvem" x1="15%" y1="0%" x2="75%" y2="100%">
        <stop offset="0%" stop-color="#d8b4fe" />
        <stop offset="50%" stop-color="#9f5cf6" />
        <stop offset="100%" stop-color="#6d28d9" />
      </linearGradient>
    </defs>
    <path
      fill="url(#sparkvault-nuvem)"
      d="M9.2 28.5A7.7 7.7 0 0 1 7.6 13.3a9.6 9.6 0 0 1 18-2.3 7.2 7.2 0 0 1-.9 17.5z"
    />
    <g fill="none" stroke="#f5edff" stroke-width="1.5" stroke-linecap="round" opacity=".9">
      <path d="M14.2 12.6c-2.4-.9-4.9.5-5 3-1.6.8-1.9 3.3-.4 4.4-.5 2.3 1.6 4 3.9 3.3.7 1.4 2.4 1.5 3.3.8" />
      <path d="M11.3 17.3c1.2-.2 2.2.4 2.5 1.4M10.6 21.2c.6-.9 1.7-1.2 2.6-.8" />
      <path d="M18.6 12.4c2.5-.7 4.8.9 4.8 3.2 1.6.9 1.7 3.4.2 4.4.4 2.3-1.8 3.9-4 3.1-.6 1.2-1.9 1.5-2.9 1" />
      <path d="M21.4 16.9c-1.2-.1-2.1.6-2.3 1.6M22 21.1c-.7-.8-1.8-1-2.6-.6" />
    </g>
    <path fill="#fff" d="M18.4 8.4 12.6 18h3.6l-1.9 8.6 6.3-10.4h-3.7z" />
  </svg>
)

// Sair: o oauth2-proxy apaga o cookie e volta para a tela de login com o aviso "voce saiu".
// So encerra a sessao no Sparkvault; a conta Microsoft continua aberta nos outros apps.
const SAIR = "/oauth2/sign_out?rd=%2F%3Fsaiu%3D1"

// Quem esta logado: o oauth2-proxy responde o e-mail em /oauth2/userinfo. Sem proxy (build local)
// a chamada falha e o avatar fica escondido.
const USUARIO = `
(async () => {
  try {
    const r = await fetch("/oauth2/userinfo", { credentials: "same-origin" })
    if (!r.ok) return
    const { email, preferredUsername } = await r.json()
    const quem = email || preferredUsername
    if (!quem) return
    const mostrar = () => {
      const el = document.querySelector(".topo-usuario")
      if (!el) return
      el.textContent = quem.trim().charAt(0).toUpperCase()
      el.title = quem
      el.setAttribute("aria-label", "Conectado como " + quem)
      el.hidden = false
    }
    mostrar()
    document.addEventListener("nav", mostrar)
  } catch {}
})()
`

export default (() => {
  const Search = SearchCtor({ enablePreview: true })
  const Darkmode = DarkmodeCtor()

  const Topo: QuartzComponent = (props: QuartzComponentProps) => {
    const slug = props.fileData.slug ?? "index"
    const raiz = pathToRoot(props.fileData.slug!)
    const titulo = props.cfg.pageTitle || "Sparkvault"
    const href = (destino: string) => (destino ? `${raiz}/${destino}` : `${raiz}/`)
    const slugs = new Set(props.allFiles.map((f) => f.slug ?? ""))
    const existe = (destino: string) =>
      !destino ||
      (destino.endsWith("/")
        ? [...slugs].some((s) => s.startsWith(destino))
        : slugs.has(destino))
    const abas = ABAS.filter((a) => !a.opcional || existe(a.destino))

    return (
      <div class="sparkvault-topo">
        <a class="pular-conteudo" href="#quartz-body">
          Pular para o conteúdo
        </a>
        <header class="topo">
          <a class="marca" href={href("")} aria-label={`${titulo} — Início`}>
            <Marca />
            <span>{titulo}</span>
          </a>
          <div class="topo-busca">
            <Search {...props} />
          </div>
          <div class="topo-acoes">
            <Darkmode {...props} />
            <span class="topo-usuario" hidden></span>
            <a class="topo-sair" href={SAIR} data-router-ignore title={`Sair do ${titulo}`} aria-label="Sair">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3M16 16l4-4-4-4M20 12H10" />
              </svg>
            </a>
          </div>
        </header>
        <nav class="abas" aria-label="Seções">
          {abas.map((a) => (
            <a href={href(a.destino)} aria-current={a.ativa(slug) ? "page" : undefined}>
              {a.rotulo}
            </a>
          ))}
        </nav>
      </div>
    )
  }

  Topo.css = concatenateResources(Search.css, Darkmode.css)
  Topo.beforeDOMLoaded = concatenateResources(
    Search.beforeDOMLoaded,
    Darkmode.beforeDOMLoaded,
    EXPLORER_SEM_ROLAR_PAGINA,
  )
  Topo.afterDOMLoaded = concatenateResources(
    Search.afterDOMLoaded,
    Darkmode.afterDOMLoaded,
    USUARIO,
  )
  return Topo
}) satisfies QuartzComponentConstructor
