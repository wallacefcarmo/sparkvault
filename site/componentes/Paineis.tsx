// Paineis: deixa as notas longas (pagina inicial, Saude, Uso, Changelog) faceis de ler.
// - "cards": um cartao por secao (##) no topo, com o numero principal e a cor do pior sinal;
//   clicar abre a secao e rola ate ela.
// - secoes (## e ###) viram blocos que abrem e fecham.
// - em qualquer nota, tabela com mais de LONGA linhas ganha filtro e agrupamento
//   (pela coluna que repete valores; da para trocar), com os grupos fechados.
// Tudo no navegador, sobre o HTML que o Quartz ja gerou: o conteudo e o mesmo, so muda a leitura.
import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "../types"
import { TOM } from "./status"

// slug -> modo. "cards": cartoes + secoes; "linha": so secoes (a primeira aberta).
const PAGINAS: Record<string, "cards" | "linha"> = {
  index: "cards",
  "Org/Saúde-da-Org": "cards",
  "Org/Uso-da-Org": "cards",
  "Org/Changelog": "linha",
}

const SCRIPT = `
(() => {
  const LONGA = 15
  const TOM = ${JSON.stringify(TOM)}
  const norm = (s) => String(s ?? "").trim().toLowerCase().normalize("NFD").replace(/[\\u0300-\\u036f]/g, "")
  const tomDeNome = (s) => { const k = norm(s); return Object.hasOwn(TOM, k) ? TOM[k] : "" }
  const dec = (s) => { try { return decodeURIComponent(s) } catch { return s } }
  const tomDe = (el) =>
    el.querySelector(".s-erro") ? "erro" : el.querySelector(".s-espera") ? "espera" : el.querySelector(".s-resolvido") ? "resolvido" : ""
  const numDo = (t) => { const m = /\\((\\d[\\d.]*)\\)\\s*$/.exec(t); return m ? Number(m[1].replace(/\\./g, "")) : null }
  const semNum = (t) => t.replace(/\\s*\\(\\d[\\d.]*\\)\\s*$/, "")
  const fmt = (n) => n.toLocaleString("pt-BR")
  const texto = (td) => (td?.textContent ?? "").trim()

  // ---------- tabelas longas: filtro + agrupamento ----------
  // Coluna de status (pilula) primeiro; senao a primeira que repete bastante valor
  const melhorColuna = (linhas, ncol) => {
    const boas = []
    for (let c = 0; c < ncol; c++) {
      const v = new Set(linhas.map((tr) => texto(tr.cells[c])))
      if (v.size >= 2 && v.size <= Math.max(8, linhas.length / 4) && v.size < linhas.length) boas.push(c)
    }
    const pilula = boas.find((c) => linhas.some((tr) => tr.cells[c]?.querySelector(".situacao")))
    return pilula ?? boas[0] ?? -1
  }
  const colunasAgrupaveis = (linhas, ncol) => {
    const out = []
    for (let c = 0; c < ncol; c++) {
      const v = new Set(linhas.map((tr) => texto(tr.cells[c])))
      if (v.size >= 2 && v.size <= linhas.length / 2) out.push(c)
    }
    return out
  }

  const turbinar = (box) => {
    const tabela = box.querySelector("table")
    const corpo = tabela?.tBodies[0]
    if (!corpo || box.dataset.painel) return
    const linhas = [...corpo.rows]
    if (linhas.length <= LONGA) return
    box.dataset.painel = "1"
    const cab = [...(tabela.tHead?.rows[0]?.cells ?? [])].map((th) => th.textContent.trim())
    const ncol = cab.length || linhas[0].cells.length
    const opcoes = colunasAgrupaveis(linhas, ncol)
    let grupoCol = melhorColuna(linhas, ncol)
    const abertos = new Set()
    // Tabela de ate 30 linhas (ex.: ideias abertas na pagina inicial) vem com os grupos abertos
    const abrirPequena = () => {
      if (grupoCol >= 0 && linhas.length <= 30) for (const tr of linhas) abertos.add(texto(tr.cells[grupoCol]))
    }
    abrirPequena()

    const barra = document.createElement("div")
    barra.className = "tabela-barra"
    const busca = document.createElement("input")
    busca.type = "search"
    busca.placeholder = "Filtrar " + fmt(linhas.length) + " linhas"
    busca.setAttribute("aria-label", "Filtrar tabela")
    barra.appendChild(busca)
    let sel = null
    if (opcoes.length) {
      const lab = document.createElement("label")
      lab.textContent = "Agrupar "
      sel = document.createElement("select")
      const opt0 = document.createElement("option")
      opt0.value = "-1"
      opt0.textContent = "sem agrupar"
      sel.appendChild(opt0)
      for (const c of opcoes) {
        const opt = document.createElement("option")
        opt.value = String(c)
        opt.textContent = "por " + (cab[c] || "coluna " + (c + 1))
        sel.appendChild(opt)
      }
      lab.appendChild(sel)
      barra.appendChild(lab)
    }
    const conta = document.createElement("span")
    conta.className = "tabela-conta"
    conta.setAttribute("aria-live", "polite")
    barra.appendChild(conta)
    box.before(barra)
    if (sel) sel.value = String(grupoCol)

    const montar = () => {
      const q = busca.value.trim().toLowerCase()
      const visivel = (tr) => !q || tr.textContent.toLowerCase().includes(q)
      corpo.querySelectorAll("tr.grupo, tr.tabela-vazia").forEach((g) => g.remove())
      let mostradas = 0
      if (grupoCol < 0) {
        for (const tr of linhas) { const v = visivel(tr); tr.hidden = !v; if (v) mostradas++; corpo.appendChild(tr) }
      } else {
        const grupos = new Map()
        for (const tr of linhas) {
          const k = texto(tr.cells[grupoCol])
          if (!grupos.has(k)) grupos.set(k, [])
          grupos.get(k).push(tr)
        }
        for (const [k, trs] of grupos) {
          const vis = trs.filter(visivel)
          if (!vis.length) { trs.forEach((tr) => { tr.hidden = true; corpo.appendChild(tr) }); continue }
          mostradas += vis.length
          const aberto = abertos.has(k) || (q && vis.length <= 30) || grupos.size === 1
          const g = document.createElement("tr")
          g.className = "grupo" + (aberto ? " aberto" : "")
          const td = document.createElement("td")
          td.colSpan = ncol
          const btn = document.createElement("button")
          btn.type = "button"
          btn.setAttribute("aria-expanded", String(aberto))
          const seta = document.createElement("span")
          seta.className = "seta"
          seta.setAttribute("aria-hidden", "true")
          const nomeEl = document.createElement("span")
          nomeEl.className = "grupo-nome"
          const celula = trs[0].cells[grupoCol]
          const pilulaEl = celula?.querySelector(".situacao")
          if (pilulaEl) {
            const p = document.createElement("span")
            const classeTom = (pilulaEl.className.match(/\\bs-\\w+\\b/) ?? [""])[0]
            p.className = "situacao" + (classeTom ? " " + classeTom : "")
            p.textContent = pilulaEl.textContent.trim()
            nomeEl.appendChild(p)
          } else {
            nomeEl.textContent = texto(celula) || "(vazio)"
          }
          const qtdEl = document.createElement("span")
          qtdEl.className = "grupo-qtd"
          qtdEl.textContent = fmt(vis.length)
          const tomEl = document.createElement("span")
          tomEl.className = "grupo-tom"
          const tom = tomDe({ querySelector: (s) => vis.find((tr) => tr.querySelector(s)) })
          if (tom) {
            tomEl.className = "grupo-tom t-" + tom
            const descTom = tom === "erro" ? "Contém itens críticos" : tom === "espera" ? "Contém alertas" : ""
            if (descTom) { tomEl.title = descTom; tomEl.setAttribute("aria-label", descTom) }
          }
          btn.append(seta, nomeEl, qtdEl, tomEl)
          btn.addEventListener("click", () => {
            abertos.has(k) ? abertos.delete(k) : abertos.add(k)
            montar()
          })
          td.appendChild(btn)
          g.appendChild(td)
          corpo.appendChild(g)
          for (const tr of trs) { tr.hidden = !aberto || !visivel(tr); corpo.appendChild(tr) }
        }
      }
      if (!mostradas) {
        const vazio = document.createElement("tr")
        vazio.className = "tabela-vazia"
        const td = document.createElement("td")
        td.colSpan = ncol
        td.textContent = "Nenhum resultado para esse filtro."
        vazio.appendChild(td)
        corpo.appendChild(vazio)
      }
      conta.textContent = q ? fmt(mostradas) + " de " + fmt(linhas.length) : fmt(linhas.length) + " linhas"
    }
    busca.addEventListener("input", montar)
    sel?.addEventListener("change", () => { grupoCol = Number(sel.value); abertos.clear(); abrirPequena(); montar() })
    montar()
  }

  // ---------- secoes que abrem e fecham ----------
  const embrulhar = (art, nivel, pai, aberto) => {
    const hs = [...pai.children].filter((el) => el.tagName === nivel)
    const blocos = []
    for (const h of hs) {
      const det = document.createElement("details")
      det.className = "secao secao-" + nivel.toLowerCase()
      det.open = aberto(blocos.length)
      const sum = document.createElement("summary")
      h.before(det)
      let el = h.nextSibling
      const fim = (n) => n && n.nodeType === 1 && (n.tagName === nivel || (nivel === "H3" && n.tagName === "H2"))
      sum.appendChild(h)
      det.appendChild(sum)
      while (el && !fim(el)) { const prox = el.nextSibling; det.appendChild(el); el = prox }
      const n = numDo(h.textContent)
      if (n !== null) {
        const b = document.createElement("span")
        b.className = "secao-qtd"
        b.textContent = fmt(n)
        sum.appendChild(b)
      }
      blocos.push({ det, h, n })
    }
    return blocos
  }

  const abrirAte = (alvo) => {
    for (let d = alvo?.closest("details"); d; d = d.parentElement?.closest("details")) d.open = true
  }

  // Numero principal do cartao, nesta ordem:
  // 1) "(N)" no titulo da secao; 2) "**Rotulo:** <pilula>" ou "**Rotulo:** N" na introducao;
  // 3) pior pilula de uma tabela da secao (rotulo = 1a coluna da linha); 4) nada.
  const destaque = (s) => {
    const intro = []
    for (const el of [...s.det.children].slice(1)) {
      if (el.tagName === "DETAILS" || el.classList.contains("table-container") || el.classList.contains("tabela-barra")) break
      intro.push(el)
    }
    // Linha de distribuicao ("<pilula> 14 <pilula> 13 ..."): total + barra por nivel
    for (const p of intro) {
      const pils = [...(p.querySelectorAll?.(".situacao") ?? [])]
      if (pils.length < 2) continue
      const partes = pils.map((pil) => ({
        nome: pil.textContent.trim(),
        n: Number((/^\\s*([\\d.]+)/.exec(pil.nextSibling?.textContent ?? "")?.[1] ?? "0").replace(/\\./g, "")),
        tom: (pil.className.match(/s-(\\w+)/) ?? [])[1] ?? "",
      }))
      const total = partes.reduce((a, x) => a + x.n, 0)
      if (total) return { num: fmt(total), rotulo: "no total", tom: "", partes }
    }
    // Tabela com coluna de status em palavras (ideia, planejado...): conta por status
    const tab = s.det.querySelector(":scope > .table-container table")
    if (tab) {
      const trs = [...(tab.tBodies[0]?.rows ?? [])].filter((tr) => !tr.classList.contains("grupo"))
      const ncol = trs[0]?.cells.length ?? 0
      for (let c = 0; c < ncol; c++) {
        const pils = trs.map((tr) => tr.cells[c]?.querySelector(".situacao")).filter(Boolean)
        if (pils.length < trs.length / 2 || pils.some((p) => /\\d/.test(p.textContent))) continue
        const mapa = new Map()
        for (const p of pils) {
          const k = p.textContent.trim()
          const x = mapa.get(k) ?? { nome: k, n: 0, tom: (p.className.match(/s-(\\w+)/) ?? [])[1] ?? "" }
          x.n++
          mapa.set(k, x)
        }
        if (mapa.size < 2) break
        const partes = [...mapa.values()].sort((a, b) => b.n - a.n)
        return { num: fmt(s.n ?? trs.length), rotulo: "no total", tom: "", partes }
      }
    }
    if (s.n !== null) return { num: fmt(s.n), rotulo: "itens", tom: "" }
    // Secao "... por ...": soma das subsecoes, com barra (ex.: Projetos por status)
    const subs = [...s.det.querySelectorAll(":scope > details.secao-h3")]
    if (/ por /i.test(s.h.textContent) && subs.length) {
      const partes = subs.map((d) => {
        const h = d.querySelector("summary > h3")
        const pil = d.querySelector(".situacao")
        const nome = semNum(h.textContent)
        return { nome, n: numDo(h.textContent) ?? 0, tom: tomDeNome(nome) || ((pil?.className.match(/s-(\\w+)/) ?? [])[1] ?? ""), id: h.id }
      })
      const total = partes.reduce((a, x) => a + x.n, 0)
      if (total) return { num: fmt(total), rotulo: "no total", tom: "", partes: partes.sort((a, b) => b.n - a.n) }
    }
    if (intro.length && intro.every((el) => /^nenhum[a]?\\.?$/i.test(el.textContent.trim()))) return { num: "0", rotulo: "", tom: "" }
    for (const p of intro) {
      const forte = p.querySelector?.("strong")
      if (!forte) continue
      const pil = p.querySelector(".situacao")
      const rotulo = forte.textContent.replace(/:\\s*$/, "")
      if (pil) return { num: pil.textContent.trim(), rotulo, tom: tomDe(p) }
      const m = /^\\s*([\\d.,%]+)/.exec((forte.nextSibling?.textContent ?? ""))
      if (m) return { num: m[1], rotulo, tom: "" }
    }
    for (const t of ["s-erro", "s-espera"]) {
      const pil = s.det.querySelector(":scope > .table-container tr:not(.grupo) ." + t)
      if (pil) {
        const tr = pil.closest("tr")
        return { num: pil.textContent.trim(), rotulo: texto(tr.cells[0]), tom: t.slice(2) }
      }
    }
    const linhas = s.det.querySelectorAll(":scope > .table-container tbody tr:not(.grupo)").length
    if (linhas && !s.det.querySelector(":scope > details.secao-h3")) return { num: fmt(linhas), rotulo: "na lista", tom: "" }
    const itens = s.det.querySelectorAll(":scope > ul > li").length
    if (itens) return { num: fmt(itens), rotulo: "na lista", tom: "" }
    return { num: null, rotulo: "", tom: "" }
  }

  const cartoes = (lugar, secoes) => {
    lugar.innerHTML = ""
    for (const s of secoes) {
      const subs = [...s.det.querySelectorAll(":scope > details.secao-h3")].map((d) => {
        const h = d.querySelector("summary > h3")
        return { nome: semNum(h.textContent), n: numDo(h.textContent), tom: tomDe(d), id: h.id }
      })
      const { num, rotulo, tom: tomNum, partes } = destaque(s)
      if (partes) {
        // distribuicao vira as linhas do cartao, com a barra empilhada acima
        subs.length = 0
        for (const x of partes) subs.push({ nome: x.nome, n: x.n, tom: x.tom === "erro" || x.tom === "espera" ? x.tom : "", id: x.id ?? s.h.id })
      }
      const tom = partes ? "" : tomDe(s.det)
      const a = document.createElement("a")
      a.href = "#" + s.h.id
      a.dataset.routerIgnore = ""
      a.className = "painel-card" + (tom ? " t-" + tom : "") + (num === null ? " sem-num" : "")
      a.innerHTML =
        '<span class="pc-titulo"></span>' +
        (num !== null ? '<strong class="pc-num' + (tomNum ? " t-" + tomNum : "") + '"></strong><span class="pc-rotulo"></span>' : "") +
        '<span class="pc-subs"></span>'
      a.querySelector(".pc-titulo").textContent = semNum(s.h.textContent)
      if (num !== null) {
        a.querySelector(".pc-num").textContent = num
        a.querySelector(".pc-rotulo").textContent = rotulo
      } else if (!subs.length) {
        const ver = document.createElement("span")
        ver.className = "pc-rotulo pc-ver"
        ver.textContent = "Ver seção →"
        a.querySelector(".pc-titulo").after(ver)
      }
      if (partes) {
        const total = partes.reduce((t, x) => t + x.n, 0)
        const barra = document.createElement("span")
        barra.className = "pc-barra"
        for (const x of partes.filter((x) => x.n)) {
          const seg = document.createElement("span")
          seg.className = "s-" + x.tom
          seg.style.flexGrow = String(x.n)
          seg.title = x.nome + ": " + fmt(x.n) + " (" + Math.round((x.n * 100) / total) + "%)"
          barra.appendChild(seg)
        }
        a.querySelector(".pc-rotulo").after(barra)
      }
      const ul = a.querySelector(".pc-subs")
      for (const x of subs) {
        const li = document.createElement("span")
        li.className = "pc-sub" + (x.tom ? " t-" + x.tom : "") + (x.n === 0 ? " zero" : "")
        li.dataset.alvo = x.id
        li.innerHTML = '<b></b><span></span>'
        li.querySelector("b").textContent = x.n !== null ? fmt(x.n) : "•"
        li.querySelector("span").textContent = x.nome
        ul.appendChild(li)
      }
      a.addEventListener("click", (e) => {
        e.preventDefault()
        const sub = e.target.closest(".pc-sub")?.dataset.alvo
        const alvo = document.getElementById(sub || s.h.id)
        abrirAte(alvo)
        alvo?.scrollIntoView({ block: "start" })
        history.replaceState(null, "", "#" + (sub || s.h.id))
      })
      lugar.appendChild(a)
    }
  }

  const montarPagina = () => {
    const art = document.querySelector(".center article")
    if (!art || art.dataset.painel) return
    art.dataset.painel = "1"
    art.querySelectorAll(".table-container").forEach(turbinar)
    const lugar = document.querySelector(".center .painel-cards")
    const modo = lugar?.dataset.modo
    if (!modo) return
    const secoes = embrulhar(art, "H2", art, (i) => modo === "cards" || i === 0)
    for (const s of secoes) embrulhar(art, "H3", s.det, () => true)
    if (modo === "cards") {
      cartoes(lugar, secoes)
      // Pagina inicial: os cartoes novos substituem a faixa de KPIs gerada pelo site.mjs
      art.querySelectorAll(":scope > .kpis").forEach((k) => k.remove())
    }
    if (location.hash) abrirAte(document.getElementById(dec(location.hash.slice(1))))
  }

  // Link do sumario (ou #ancora) para dentro de secao fechada: abre antes de rolar
  document.addEventListener("click", (e) => {
    const a = e.target.closest('a[href*="#"]')
    if (!a) return
    const id = dec(a.hash.slice(1))
    const alvo = id && document.getElementById(id)
    if (alvo && alvo.closest(".center article")) abrirAte(alvo)
  }, true)

  document.addEventListener("nav", montarPagina)
  montarPagina()
})()
`

// Mapa (mermaid) ampliado. O "expandir" do Quartz 4.5.2 centraliza usando metade do tamanho do
// desenho; com o mapa de dependencias (alto) ele abria fora da tela, em branco. Aqui o botao abre
// um visualizador proprio: ajustado a largura (ou inteiro, se couber legivel), arrastar para mover,
// roda do mouse ou botoes para zoom, Esc ou clique fora para fechar.
const MAPA_AMPLIADO = `
(() => {
  if (window.__mapaAmpliado) return
  window.__mapaAmpliado = true
  let aberto = null
  let focoAnterior = null

  const fechar = () => {
    if (!aberto) return
    aberto.remove()
    aberto = null
    document.documentElement.classList.remove("mapa-aberto")
    if (focoAnterior && typeof focoAnterior.focus === "function") focoAnterior.focus()
    focoAnterior = null
  }

  const abrir = (svgOriginal) => {
    fechar()
    focoAnterior = document.activeElement
    const vb = svgOriginal.viewBox?.baseVal
    const w = vb?.width || svgOriginal.getBoundingClientRect().width
    const h = vb?.height || svgOriginal.getBoundingClientRect().height
    const svg = svgOriginal.cloneNode(true)
    svg.removeAttribute("style")
    svg.setAttribute("width", w)
    svg.setAttribute("height", h)

    const fundo = document.createElement("div")
    fundo.className = "mapa-modal"
    fundo.setAttribute("role", "dialog")
    fundo.setAttribute("aria-modal", "true")
    fundo.setAttribute("aria-label", "Mapa ampliado")
    fundo.innerHTML =
      '<div class="mapa-caixa"><div class="mapa-palco"><div class="mapa-conteudo"></div></div>' +
      '<div class="mapa-controles">' +
      '<button type="button" data-acao="menos" aria-label="Diminuir">−</button>' +
      '<button type="button" data-acao="largura">Largura</button>' +
      '<button type="button" data-acao="inteiro">Inteiro</button>' +
      '<button type="button" data-acao="mais" aria-label="Aumentar">+</button>' +
      '<button type="button" data-acao="fechar" aria-label="Fechar">✕</button>' +
      '</div><p class="mapa-dica">Arraste para mover · roda do mouse para zoom · Esc fecha</p></div>'
    const palco = fundo.querySelector(".mapa-palco")
    const conteudo = fundo.querySelector(".mapa-conteudo")
    conteudo.appendChild(svg)
    document.body.appendChild(fundo)
    document.documentElement.classList.add("mapa-aberto")
    aberto = fundo

    let escala = 1, x = 0, y = 0
    const aplicar = () => { conteudo.style.transform = "translate(" + x + "px," + y + "px) scale(" + escala + ")" }
    const limitar = (e) => Math.min(4, Math.max(0.05, e))
    const ajustar = (modo) => {
      const W = palco.clientWidth, H = palco.clientHeight, m = 24
      const inteiro = Math.min((W - m) / w, (H - m) / h)
      const largura = Math.min((W - m) / w, 1.5)
      escala = limitar(modo === "inteiro" || (modo === "auto" && inteiro >= 0.5) ? Math.min(inteiro, 1.5) : largura)
      x = (W - w * escala) / 2
      y = h * escala <= H ? (H - h * escala) / 2 : m / 2
      aplicar()
    }
    const zoom = (fator, cx, cy) => {
      const nova = limitar(escala * fator)
      if (cx === undefined) { cx = palco.clientWidth / 2; cy = palco.clientHeight / 2 }
      x = cx - ((cx - x) * nova) / escala
      y = cy - ((cy - y) * nova) / escala
      escala = nova
      aplicar()
    }

    let arrasto = null
    palco.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return
      arrasto = { px: e.clientX - x, py: e.clientY - y }
      palco.setPointerCapture(e.pointerId)
      palco.classList.add("arrastando")
    })
    palco.addEventListener("pointermove", (e) => {
      if (!arrasto) return
      x = e.clientX - arrasto.px
      y = e.clientY - arrasto.py
      aplicar()
    })
    const soltar = () => { arrasto = null; palco.classList.remove("arrastando") }
    palco.addEventListener("pointerup", soltar)
    palco.addEventListener("pointercancel", soltar)
    palco.addEventListener("wheel", (e) => {
      e.preventDefault()
      const r = palco.getBoundingClientRect()
      zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top)
    }, { passive: false })
    fundo.addEventListener("click", (e) => {
      if (e.target === fundo) return fechar()
      const acao = e.target.closest("button")?.dataset.acao
      if (acao === "mais") zoom(1.25)
      else if (acao === "menos") zoom(1 / 1.25)
      else if (acao === "largura" || acao === "inteiro") ajustar(acao)
      else if (acao === "fechar") fechar()
    })
    fundo.addEventListener("keydown", (e) => {
      if (e.key !== "Tab") return
      const botoes = [...fundo.querySelectorAll("button")]
      if (!botoes.length) return
      const primeiro = botoes[0], ultimo = botoes[botoes.length - 1]
      if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus() }
      else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus() }
    })
    ajustar("auto")
    fundo.querySelector('[data-acao="fechar"]').focus()
  }

  // Captura antes do listener do Quartz no botao e impede o popup dele
  document.addEventListener("click", (e) => {
    const btn = e.target.closest?.(".expand-button")
    const svg = btn?.closest("pre")?.querySelector("code.mermaid svg, .mermaid svg, svg[id^='mermaid']")
    if (!svg) return
    e.preventDefault()
    e.stopImmediatePropagation()
    abrir(svg)
  }, true)
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") fechar() })
  document.addEventListener("nav", fechar)
})()
`

export default (() => {
  const Paineis: QuartzComponent = ({ fileData }: QuartzComponentProps) => {
    const modo = PAGINAS[fileData.slug ?? ""]
    return <div class="painel-cards" data-modo={modo} hidden={!modo}></div>
  }
  // ";" entre os dois: sem ele o segundo (...)() vira chamada do resultado do primeiro
  Paineis.afterDOMLoaded = SCRIPT + ";" + MAPA_AMPLIADO
  return Paineis
}) satisfies QuartzComponentConstructor
