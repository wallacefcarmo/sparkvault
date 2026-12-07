// Classificador: na pagina de uma pasta de ideias ou projetos (ex.: /Ideias), filtros por
// status, veredito e analise, agrupamento e busca. Cada item da lista ganha as pilulas.
// O servidor manda os campos do frontmatter e os chips com as contagens; o navegador filtra
// a lista que o Quartz ja gerou. A escolha fica na URL (?status=ideia&agrupar=veredito).
import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "../types"
import { FullSlug, resolveRelative } from "../../util/path"
import { TOM, tom } from "./status"

type Faceta = { chave: string; rotulo: string; vazio: string }

const FACETAS: Record<string, Faceta[]> = {
  ideia: [
    { chave: "status", rotulo: "Status", vazio: "sem status" },
    { chave: "veredito", rotulo: "Veredito", vazio: "sem veredito" },
    { chave: "analise", rotulo: "Análise", vazio: "sem análise" },
  ],
  projeto: [
    { chave: "status", rotulo: "Status", vazio: "sem status" },
    { chave: "area", rotulo: "Área", vazio: "sem área" },
  ],
}

const NOMES: Record<string, string> = { ideia: "ideias", projeto: "projetos" }

const texto = (v: unknown): string =>
  v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "").trim()

// Ordem dos valores: a do mapa de cores (fluxo da ideia), depois alfabetica; vazio por ultimo
const ORDEM = Object.keys(TOM)
const norm = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
const ordenar = (a: string, b: string) => {
  if (!a || !b) return a ? -1 : b ? 1 : 0
  const ia = ORDEM.indexOf(norm(a))
  const ib = ORDEM.indexOf(norm(b))
  if (ia >= 0 || ib >= 0) return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib)
  return a.localeCompare(b, "pt-BR")
}

const SCRIPT = `
(() => {
  const fmt = (n) => n.toLocaleString("pt-BR")

  const montar = () => {
    const box = document.querySelector(".center .classificador")
    const lista = document.querySelector(".center .page-listing .section-ul")
    if (!box || !lista || box.dataset.pronto) return
    box.dataset.pronto = "1"
    // Chave = caminho resolvido e decodificado: na navegacao SPA o Quartz troca os links
    // relativos por absolutos (e codificados), entao comparar o href cru nao casa.
    const caminho = (h) => { try { return decodeURIComponent(new URL(h, location.href).pathname).replace(/\\/$/, "") } catch { return h } }
    const dados = Object.fromEntries(Object.entries(JSON.parse(box.dataset.itens)).map(([h, d]) => [caminho(h), d]))
    const facetas = JSON.parse(box.dataset.facetas)
    const nome = box.dataset.nome
    const itens = [...lista.children].filter((li) => li.classList.contains("section-li")).map((li) => {
      const a = li.querySelector(".desc a")
      return { li, a, d: (a && dados[caminho(a.href)]) || {}, titulo: (a?.textContent ?? "").toLowerCase() }
    })

    // Pilulas em cada item, na ordem das facetas. Faceta com um valor so (ex.: todas com
    // analise feita) nao vira pilula: repetiria o mesmo texto em toda linha.
    for (const x of itens) {
      const p = document.createElement("div")
      p.className = "cl-pilulas"
      for (const f of facetas) {
        const v = x.d[f.chave] ?? ""
        if (!v || f.valores.length < 2) continue
        const s = document.createElement("span")
        s.className = "situacao s-" + (Object.hasOwn(f.tons, v) ? f.tons[v] : "fechado")
        s.dataset.f = f.chave
        s.title = f.rotulo
        s.textContent = v
        p.appendChild(s)
      }
      x.li.querySelector(".desc")?.appendChild(p)
    }
    const contaQuartz = document.querySelector(".center .page-listing > p")
    if (contaQuartz) contaQuartz.hidden = true

    const busca = box.querySelector("input[type=search]")
    const sel = box.querySelector("select")
    const conta = box.querySelector(".tabela-conta")
    const limpar = box.querySelector(".cl-limpar")
    const chips = [...box.querySelectorAll(".cl-chip")]
    const marcados = new Map(facetas.map((f) => [f.chave, new Set()]))

    // Estado inicial pela URL
    const url = new URL(location.href)
    for (const f of facetas) for (const v of url.searchParams.getAll(f.chave)) marcados.get(f.chave).add(v)
    busca.value = url.searchParams.get("q") ?? ""
    const ag = url.searchParams.get("agrupar")
    if (ag !== null && [...sel.options].some((o) => o.value === ag)) sel.value = ag

    const passa = (x, ignorar) => {
      const q = busca.value.trim().toLowerCase()
      if (q && !x.titulo.includes(q)) return false
      return facetas.every((f) => {
        const m = marcados.get(f.chave)
        return f.chave === ignorar || !m.size || m.has(x.d[f.chave] ?? "")
      })
    }

    const salvar = () => {
      const u = new URL(location.href)
      for (const f of facetas) u.searchParams.delete(f.chave)
      for (const k of ["q", "agrupar"]) u.searchParams.delete(k)
      for (const f of facetas) for (const v of marcados.get(f.chave)) u.searchParams.append(f.chave, v)
      if (busca.value.trim()) u.searchParams.set("q", busca.value.trim())
      if (sel.value !== box.dataset.agrupar) u.searchParams.set("agrupar", sel.value)
      history.replaceState(history.state, "", u)
    }

    const aplicar = () => {
      // Contagem de cada chip considera os outros filtros (nao o da propria faceta)
      for (const c of chips) {
        const f = c.dataset.f, v = c.dataset.v
        const n = itens.filter((x) => (x.d[f] ?? "") === v && passa(x, f)).length
        const on = marcados.get(f).has(v)
        c.setAttribute("aria-pressed", String(on))
        c.querySelector("b").textContent = fmt(n)
        c.classList.toggle("zero", n === 0 && !on)
      }
      const vis = itens.filter((x) => passa(x))
      lista.querySelectorAll(":scope > .cl-grupo").forEach((g) => g.remove())
      for (const x of itens) x.li.hidden = true
      const g = facetas.find((f) => f.chave === sel.value)
      // A pilula do agrupamento ja esta no cabecalho do grupo
      lista.querySelectorAll(".cl-pilulas > .situacao").forEach((s) => { s.style.display = s.dataset.f === sel.value ? "none" : "" })
      if (!g) {
        for (const x of vis) { x.li.hidden = false; lista.appendChild(x.li) }
      } else {
        // Valor fora da lista do servidor (ex.: subpasta sem frontmatter) cai no grupo vazio
        const ordem = g.valores.includes("") ? g.valores : [...g.valores, ""]
        const de = (x) => { const v = x.d[g.chave] ?? ""; return g.valores.includes(v) ? v : "" }
        for (const v of ordem) {
          const trs = vis.filter((x) => de(x) === v)
          if (!trs.length) continue
          const cab = document.createElement("li")
          cab.className = "cl-grupo"
          cab.innerHTML = '<span class="situacao"></span><span class="cl-grupo-qtd"></span>'
          const pil = cab.querySelector(".situacao")
          pil.className = "situacao s-" + (Object.hasOwn(g.tons, v) ? g.tons[v] : "fechado")
          pil.textContent = v || g.vazio
          cab.querySelector(".cl-grupo-qtd").textContent = fmt(trs.length)
          lista.appendChild(cab)
          for (const x of trs) { x.li.hidden = false; lista.appendChild(x.li) }
        }
      }
      const filtrando = busca.value.trim() || [...marcados.values()].some((m) => m.size)
      conta.textContent = filtrando ? fmt(vis.length) + " de " + fmt(itens.length) + " " + nome : fmt(itens.length) + " " + nome
      limpar.hidden = !filtrando
      if (!vis.length) {
        const vazio = document.createElement("li")
        vazio.className = "cl-grupo cl-nada"
        vazio.textContent = "Nada com esses filtros."
        lista.appendChild(vazio)
      }
      salvar()
    }

    for (const c of chips)
      c.addEventListener("click", () => {
        const m = marcados.get(c.dataset.f)
        m.has(c.dataset.v) ? m.delete(c.dataset.v) : m.add(c.dataset.v)
        aplicar()
      })
    busca.addEventListener("input", aplicar)
    sel.addEventListener("change", aplicar)
    limpar.addEventListener("click", () => {
      for (const m of marcados.values()) m.clear()
      busca.value = ""
      aplicar()
      busca.focus()
    })
    aplicar()
  }

  document.addEventListener("nav", montar)
  montar()
})()
`

const Classificador: QuartzComponent = ({ fileData, allFiles }: QuartzComponentProps) => {
  const slug = fileData.slug ?? ""
  if (!slug.endsWith("index")) return null
  const pasta = slug.slice(0, -"index".length)
  const filhos = allFiles.filter((f) => {
    const s = f.slug ?? ""
    return s.startsWith(pasta) && !s.slice(pasta.length).includes("/") && !s.endsWith("index")
  })

  // Tipo da pasta: o que a maioria das notas tem (ideia, projeto)
  const cont = new Map<string, number>()
  for (const f of filhos) {
    const t = texto(f.frontmatter?.tipo)
    if (FACETAS[t]) cont.set(t, (cont.get(t) ?? 0) + 1)
  }
  const [tipo, qtd] = [...cont.entries()].sort((a, b) => b[1] - a[1])[0] ?? ["", 0]
  if (!tipo || qtd < 2 || qtd < filhos.length / 2) return null
  const facetas = FACETAS[tipo]

  const itens: Record<string, Record<string, string>> = {}
  for (const f of filhos) {
    const fm = (f.frontmatter ?? {}) as Record<string, unknown>
    itens[resolveRelative(slug as FullSlug, f.slug as FullSlug)] = Object.fromEntries(
      facetas.map((c) => [c.chave, texto(fm[c.chave])]),
    )
  }

  const lista = Object.values(itens)
  const comValores = facetas
    .map((c) => {
      const valores = [...new Set(lista.map((d) => d[c.chave]))].sort(ordenar)
      const tons = Object.fromEntries(valores.filter(Boolean).map((v) => [v, tom(v)]))
      return { ...c, valores, tons }
    })
    // Faceta que nao separa nada (todos com o mesmo valor) ainda aparece: mostra o retrato
    .filter((c) => c.valores.some(Boolean))
  if (!comValores.length) return null

  // Area tem texto livre: so vira chip se repete (senao vira lista enorme de 1)
  const facetasVisiveis = comValores.filter((c) => c.chave !== "area" || c.valores.length <= 12)

  return (
    <section
      class="classificador"
      data-itens={JSON.stringify(itens)}
      data-facetas={JSON.stringify(facetasVisiveis)}
      data-nome={NOMES[tipo]}
      data-agrupar={facetasVisiveis[0].chave}
      aria-label={`Filtrar ${NOMES[tipo]}`}
    >
      {facetasVisiveis.map((c) => (
        <div class="cl-faceta" role="group" aria-labelledby={`cl-rotulo-${c.chave}`}>
          <span class="cl-rotulo" id={`cl-rotulo-${c.chave}`}>{c.rotulo}</span>
          <div class="cl-chips">
            {c.valores.map((v) => {
              const n = lista.filter((d) => d[c.chave] === v).length
              return (
                <button type="button" class="cl-chip" data-f={c.chave} data-v={v} aria-pressed="false">
                  <span class={`situacao s-${v && Object.hasOwn(c.tons, v) ? c.tons[v] : "fechado"}`}>{v || c.vazio}</span>
                  <b>{n}</b>
                </button>
              )
            })}
          </div>
        </div>
      ))}
      <div class="tabela-barra cl-barra">
        <input type="search" placeholder={`Buscar ${NOMES[tipo]} pelo título`} aria-label="Buscar pelo título" />
        <label>
          Agrupar
          <select>
            <option value="">sem agrupar</option>
            {facetasVisiveis.map((c) => (
              <option value={c.chave} selected={c === facetasVisiveis[0]}>
                por {c.rotulo.toLowerCase()}
              </option>
            ))}
          </select>
        </label>
        <button type="button" class="cl-limpar" hidden>
          Limpar filtros
        </button>
        <span class="tabela-conta" aria-live="polite">
          {lista.length} {NOMES[tipo]}
        </span>
      </div>
    </section>
  )
}

Classificador.afterDOMLoaded = SCRIPT

export default (() => Classificador) satisfies QuartzComponentConstructor
