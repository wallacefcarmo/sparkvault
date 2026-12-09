// Acoes ao vivo na org Salesforce via micro-backend MCP (/api/*).
// Renderiza o painel completo na pagina /Acoes (com "Analisar Saude da Org" e "Usuarios inativos")
// e um atalho discreto nas paginas de Saude e Uso.
// Todo conteudo retornado pela API e montado com textContent/DOM (sem innerHTML com dados da org).
import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "../types"
import { pathToRoot } from "../../util/path"

const PRESETS = [15, 30, 60, 90, 180]

const SCRIPT = `
(() => {
  const fmt = (n) => Number(n).toLocaleString("pt-BR")
  const el = (tag, cls, text) => {
    const node = document.createElement(tag)
    if (cls) node.className = cls
    if (text !== undefined && text !== null) node.textContent = String(text)
    return node
  }
  const pilula = (texto, tom) => el("span", "situacao s-" + (tom || "fechado"), texto)
  const tomPct = (p) => (p >= 90 ? "erro" : p >= 70 ? "espera" : "resolvido")

  // Exportacao CSV segura contra CSV Formula Injection (=, +, -, @, tab, cr)
  const csvCel = (v) => {
    let s = String(v ?? "")
    if (/^[=+\\-@\\t\\r]/.test(s)) s = "'" + s
    return '"' + s.replace(/"/g, '""') + '"'
  }
  const baixarCsv = (nome, cabecalho, linhas) => {
    const conteudo = "\\uFEFF" + [cabecalho, ...linhas].map((r) => r.map(csvCel).join(";")).join("\\r\\n")
    const blob = new Blob([conteudo], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = nome
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const montar = () => {
    const root = document.querySelector(".center .acoes-painel")
    if (!root || root.dataset.pronto) return
    root.dataset.pronto = "1"

    const raiz = root.dataset.raiz || "."
    const temSaude = root.dataset.temSaude === "1"
    const statusBox = root.querySelector(".acoes-status")
    const btnHealth = root.querySelector('[data-acao="healthcheck"]')
    const btnHealthForcar = root.querySelector('[data-acao="healthcheck-forcar"]')
    const outHealth = root.querySelector(".acoes-health-out")

    const formInativos = root.querySelector(".acoes-inativos-form")
    const inpDias = root.querySelector('input[name="dias"]')
    const chkNunca = root.querySelector('input[name="nunca"]')
    const btnInativos = root.querySelector('[data-acao="inativos"]')
    const outInativos = root.querySelector(".acoes-inativos-out")
    const presetBtns = [...root.querySelectorAll(".acao-preset")]

    let habilitado = false

    const setOcupado = (btn, ocupado, rotulo) => {
      if (!btn) return
      btn.disabled = ocupado || !habilitado
      btn.setAttribute("aria-busy", String(ocupado))
      const sp = btn.querySelector("span")
      if (sp && rotulo) sp.textContent = rotulo
    }

    const mostrarErro = (alvo, msg) => {
      alvo.replaceChildren()
      const box = el("div", "acao-alerta erro", msg)
      box.setAttribute("role", "alert")
      alvo.appendChild(box)
    }

    const postAcao = async (url, payload) => {
      const res = await fetch(url, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-WallStorm-Action": "1",
        },
        body: JSON.stringify(payload || {}),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.erro || "Falha na consulta (HTTP " + res.status + ").")
      return data
    }

    // ---------- status do micro-backend MCP ----------
    const carregarStatus = async () => {
      try {
        const res = await fetch("/api/status", { credentials: "same-origin" })
        if (!res.ok) throw new Error("API indisponível neste modo (build estático).")
        const st = await res.json()
        habilitado = Boolean(st.habilitado)
        statusBox.replaceChildren()
        if (habilitado) {
          statusBox.append(
            pilula(st.modo === "demo" ? "Modo demonstração" : "MCP conectado", st.modo === "demo" ? "espera" : "resolvido"),
            el(
              "span",
              "acoes-status-txt",
              "Org: " + (st.org || "-") + " · provedor MCP: " + (st.provedorMcp || "wallstorm") + " · somente leitura",
            ),
          )
        } else {
          statusBox.append(
            pilula("Não configurado", "fechado"),
            el("span", "acoes-status-txt", st.motivo || "Configure SF_ORG ou MCP_URL no container para habilitar as ações ao vivo."),
          )
        }
      } catch {
        habilitado = false
        statusBox.replaceChildren(
          pilula("Site estático", "fechado"),
          el("span", "acoes-status-txt", "Micro-backend MCP não detectado em /api/status (ok em preview estático local)."),
        )
      }
      if (btnHealth) btnHealth.disabled = !habilitado
      if (btnInativos) btnInativos.disabled = !habilitado
    }

    // ---------- renderizacao: Analisar Saude da Org ----------
    const renderHealth = (d) => {
      outHealth.replaceChildren()
      const meta = el(
        "p",
        "acao-meta",
        "Org " + (d.org || "-") + " · atualizado em " + (d.geradoEm || "-") + " UTC" + (d.emCache ? " (cache 60s)" : "") + (d.modo === "demo" ? " · dados fictícios de demonstração" : ""),
      )
      outHealth.appendChild(meta)

      // 1) Resumo executivo: Salesforce Security Health Check
      const shc = d.securityHealthCheck || {}
      const blocoShc = el("div", "shc-resumo")
      const score = shc.score
      const cls = shc.classificacao || { texto: "Indisponível", tom: "fechado" }

      const medidor = el("div", "shc-medidor t-" + cls.tom)
      medidor.append(
        el("strong", "shc-score", score != null ? score + "%" : "—"),
        pilula(cls.texto, cls.tom),
        el("span", "shc-sub", "Security Health Check"),
      )

      const detalhesShc = el("div", "shc-info")
      detalhesShc.appendChild(el("h3", "shc-titulo", "Resumo de Segurança (Salesforce Health Check)"))
      const barra = el("div", "shc-barra")
      const fill = el("span", "shc-barra-fill s-" + cls.tom)
      fill.style.width = Math.max(0, Math.min(100, Number(score ?? 0))) + "%"
      barra.appendChild(fill)
      detalhesShc.appendChild(barra)

      const tot = shc.totais || {}
      const chipsRisco = el("div", "shc-chips")
      const itensContagem = [
        ["Alto risco", tot.alto ?? 0, "erro"],
        ["Médio risco", tot.medio ?? 0, "espera"],
        ["Baixo risco", tot.baixo ?? 0, "andamento"],
        ["Informativo", tot.informativo ?? 0, "fechado"],
      ]
      for (const [rot, n, tom] of itensContagem) {
        const c = el("span", "shc-chip")
        c.append(pilula(rot, n ? tom : "fechado"), el("b", null, fmt(n)))
        chipsRisco.appendChild(c)
      }
      detalhesShc.appendChild(chipsRisco)
      blocoShc.append(medidor, detalhesShc)
      outHealth.appendChild(blocoShc)

      // Tabela expansivel de riscos do Security Health Check
      const riscos = Array.isArray(shc.riscos) ? shc.riscos : []
      if (riscos.length) {
        const det = el("details", "acao-detalhes")
        det.open = (tot.alto ?? 0) > 0
        det.appendChild(el("summary", null, "Ver riscos do Security Health Check (" + fmt(riscos.length) + ")"))
        const wrap = el("div", "table-container")
        const tab = el("table")
        const thead = el("thead")
        const trh = el("tr")
        for (const h of ["Severidade", "Grupo", "Configuração", "Na org", "Recomendado"]) trh.appendChild(el("th", null, h))
        thead.appendChild(trh)
        const tbody = el("tbody")
        for (const r of riscos) {
          const tr = el("tr")
          const tdSev = el("td")
          tdSev.appendChild(pilula(r.severidade, r.tom))
          tr.append(
            tdSev,
            el("td", null, r.grupo),
            el("td", null, r.configuracao),
            el("td", null, r.valorOrg),
            el("td", null, r.valorPadrao),
          )
          tbody.appendChild(tr)
        }
        tab.append(thead, tbody)
        wrap.appendChild(tab)
        det.appendChild(wrap)
        outHealth.appendChild(det)
      }

      // 2) Resumo ao vivo da saude WallStorm Vault (automacao, codigo, erros, limites, licencas)
      const sv = d.wallstorm || {}
      const grade = el("div", "acao-kpis")
      const addKpi = (valor, rotulo, tom, detalhe) => {
        const card = el("div", "acao-kpi" + (tom ? " t-" + tom : ""))
        card.append(el("strong", null, valor), el("span", "acao-kpi-rotulo", rotulo))
        if (detalhe) card.appendChild(el("small", "acao-kpi-det", detalhe))
        grade.appendChild(card)
      }
      const cob = sv.codigo?.coberturaOrg
      addKpi(
        cob != null ? cob + "%" : "—",
        "Cobertura Apex",
        cob == null ? "" : cob >= 80 ? "resolvido" : cob >= 75 ? "espera" : "erro",
        "Mínimo Salesforce: 75%",
      )
      const auto = sv.automacao || {}
      addKpi(
        fmt(auto.flowsAtivos ?? 0),
        "Flows ativos",
        auto.processBuildersAtivos ? "espera" : "resolvido",
        fmt(auto.flowsInativos ?? 0) + " inativos · " + fmt(auto.processBuildersAtivos ?? 0) + " Process Builders",
      )
      const erros = sv.erros || {}
      addKpi(
        fmt(erros.jobsFalhos7d ?? 0),
        "Jobs com falha (7d)",
        (erros.jobsFalhos7d ?? 0) > 0 ? "erro" : "resolvido",
        fmt(erros.totalErros7d ?? 0) + " erro(s) somados",
      )
      addKpi(
        sv.usuariosSemLogin90d != null ? fmt(sv.usuariosSemLogin90d) : "—",
        "Ativos sem login (>90d)",
        (sv.usuariosSemLogin90d ?? 0) > 0 ? "espera" : "resolvido",
        "Usuários padrão ativos",
      )
      outHealth.appendChild(grade)

      // Limites e licencas lado a lado
      const cols = el("div", "acao-colunas")
      if (sv.limites?.length) {
        const box = el("div", "acao-subcard")
        box.appendChild(el("h4", null, "Limites da org"))
        for (const l of sv.limites) {
          const linha = el("div", "acao-medida")
          const topo = el("div", "acao-medida-topo")
          topo.append(el("span", null, l.rotulo), pilula(l.pct.toLocaleString("pt-BR") + "%", tomPct(l.pct)))
          const b = el("div", "acao-medida-barra")
          const f = el("span", "s-" + tomPct(l.pct))
          f.style.width = Math.min(100, l.pct) + "%"
          b.appendChild(f)
          linha.append(topo, b, el("small", null, fmt(l.usado) + " / " + fmt(l.max)))
          box.appendChild(linha)
        }
        cols.appendChild(box)
      }
      if (sv.licencas?.length) {
        const box = el("div", "acao-subcard")
        box.appendChild(el("h4", null, "Licenças em uso"))
        for (const l of sv.licencas.slice(0, 6)) {
          const linha = el("div", "acao-medida")
          const topo = el("div", "acao-medida-topo")
          topo.append(el("span", null, l.nome), pilula(l.pct.toLocaleString("pt-BR") + "%", tomPct(l.pct)))
          const b = el("div", "acao-medida-barra")
          const f = el("span", "s-" + tomPct(l.pct))
          f.style.width = Math.min(100, l.pct) + "%"
          b.appendChild(f)
          linha.append(topo, b, el("small", null, fmt(l.usadas) + " / " + fmt(l.total)))
          box.appendChild(linha)
        }
        cols.appendChild(box)
      }
      if (cols.childNodes.length) outHealth.appendChild(cols)

      if (d.avisos?.length) {
        const av = el("div", "acao-alerta aviso")
        av.appendChild(el("strong", null, "Avisos parciais: "))
        av.appendChild(document.createTextNode(d.avisos.join(" · ")))
        outHealth.appendChild(av)
      }
      if (temSaude) {
        const rod = el("p", "acao-link-nota")
        const a = el("a", "internal", "Abrir relatório completo de Saúde da Org (campos sem dado e histórico) →")
        a.href = raiz + "/Org/Saúde-da-Org"
        rod.appendChild(a)
        outHealth.appendChild(rod)
      }
    }

    const rodarHealth = async (forcar) => {
      setOcupado(btnHealth, true, "Consultando org via MCP…")
      if (btnHealthForcar) btnHealthForcar.hidden = true
      try {
        const dados = await postAcao("/api/acoes/healthcheck", { forcar: Boolean(forcar) })
        renderHealth(dados)
        if (btnHealthForcar) btnHealthForcar.hidden = false
      } catch (e) {
        mostrarErro(outHealth, e.message)
      } finally {
        setOcupado(btnHealth, false, "Analisar Saúde da Org")
      }
    }

    btnHealth?.addEventListener("click", () => rodarHealth(false))
    btnHealthForcar?.addEventListener("click", () => rodarHealth(true))

    // ---------- renderizacao: Usuarios inativos ----------
    const renderInativos = (d) => {
      outInativos.replaceChildren()
      const dias = d.parametros?.dias ?? 30
      outInativos.appendChild(
        el(
          "p",
          "acao-meta",
          "Org " + (d.org || "-") + " · sem login há mais de " + fmt(dias) + " dia(s) · consultado em " + (d.geradoEm || "-") + " UTC" + (d.modo === "demo" ? " · dados fictícios de demonstração" : ""),
        ),
      )

      const kpis = el("div", "acao-kpis")
      const addKpi = (v, r, tom) => {
        const card = el("div", "acao-kpi" + (tom ? " t-" + tom : ""))
        card.append(el("strong", null, v), el("span", "acao-kpi-rotulo", r))
        kpis.appendChild(card)
      }
      addKpi(fmt(d.total ?? 0), "Usuários inativos", (d.total ?? 0) > 0 ? "espera" : "resolvido")
      addKpi(fmt(d.nuncaEntraram ?? 0), "Nunca entraram", (d.nuncaEntraram ?? 0) > 0 ? "erro" : "resolvido")
      addKpi(fmt((d.porPerfil || []).length), "Perfis afetados", "")
      addKpi(fmt((d.porLicenca || []).length), "Licenças afetadas", "")
      outInativos.appendChild(kpis)

      const usuarios = Array.isArray(d.usuarios) ? d.usuarios : []
      if (!usuarios.length) {
        outInativos.appendChild(el("div", "acao-alerta ok", "Nenhum usuário ativo encontrado sem login há mais de " + fmt(dias) + " dias."))
        return
      }

      let filtroPerfil = ""
      let filtroLicenca = ""

      // Resumo clicavel por Perfil e por Licenca
      const resumo = el("div", "acao-resumo-grupos")
      const montarGrupo = (titulo, lista, getter, setter) => {
        if (!lista?.length) return
        const row = el("div", "acao-grupo-linha")
        row.appendChild(el("span", "acao-grupo-rotulo", titulo))
        const chips = el("div", "acao-grupo-chips")
        for (const item of lista) {
          const btn = el("button", "cl-chip")
          btn.type = "button"
          btn.setAttribute("aria-pressed", "false")
          btn.append(el("span", null, item.nome), el("b", null, fmt(item.quantidade)))
          btn.addEventListener("click", () => {
            setter(getter() === item.nome ? "" : item.nome)
            atualizarTabela()
          })
          btn.dataset.grupoNome = item.nome
          chips.appendChild(btn)
        }
        row.appendChild(chips)
        resumo.appendChild(row)
        return chips
      }
      const chipsPerfil = montarGrupo("Por perfil", d.porPerfil, () => filtroPerfil, (v) => { filtroPerfil = v })
      const chipsLicenca = montarGrupo("Por licença", d.porLicenca, () => filtroLicenca, (v) => { filtroLicenca = v })
      outInativos.appendChild(resumo)

      // Barra de filtro + exportar CSV
      const barra = el("div", "tabela-barra")
      const busca = el("input")
      busca.type = "search"
      busca.placeholder = "Filtrar por nome, perfil, licença ou papel"
      busca.setAttribute("aria-label", "Filtrar usuários inativos")
      const btnLimpar = el("button", "cl-limpar", "Limpar filtros")
      btnLimpar.type = "button"
      btnLimpar.hidden = true
      const btnCsv = el("button", "acao-btn-secundario", "Exportar CSV")
      btnCsv.type = "button"
      const conta = el("span", "tabela-conta")
      conta.setAttribute("aria-live", "polite")
      barra.append(busca, btnLimpar, btnCsv, conta)
      outInativos.appendChild(barra)

      const wrap = el("div", "table-container")
      const tab = el("table")
      const thead = el("thead")
      const trh = el("tr")
      for (const h of ["Usuário", "Perfil", "Licença", "Papel", "Último login", "Dias sem acesso"]) trh.appendChild(el("th", null, h))
      thead.appendChild(trh)
      const tbody = el("tbody")
      tab.append(thead, tbody)
      wrap.appendChild(tab)
      outInativos.appendChild(wrap)

      let visiveis = usuarios
      const atualizarTabela = () => {
        const q = busca.value.trim().toLowerCase()
        visiveis = usuarios.filter((u) => {
          if (filtroPerfil && u.perfil !== filtroPerfil) return false
          if (filtroLicenca && u.licenca !== filtroLicenca) return false
          if (q && !(u.nome + " " + u.perfil + " " + u.licenca + " " + u.papel).toLowerCase().includes(q)) return false
          return true
        })
        for (const b of chipsPerfil?.querySelectorAll("button") ?? []) {
          b.setAttribute("aria-pressed", String(b.dataset.grupoNome === filtroPerfil))
        }
        for (const b of chipsLicenca?.querySelectorAll("button") ?? []) {
          b.setAttribute("aria-pressed", String(b.dataset.grupoNome === filtroLicenca))
        }
        const filtrando = Boolean(q || filtroPerfil || filtroLicenca)
        btnLimpar.hidden = !filtrando
        conta.textContent = filtrando ? fmt(visiveis.length) + " de " + fmt(usuarios.length) + " usuários" : fmt(usuarios.length) + " usuários"

        tbody.replaceChildren()
        if (!visiveis.length) {
          const tr = el("tr", "tabela-vazia")
          const td = el("td", null, "Nenhum usuário corresponde aos filtros.")
          td.colSpan = 6
          tr.appendChild(td)
          tbody.appendChild(tr)
          return
        }
        for (const u of visiveis) {
          const tr = el("tr")
          const tdDias = el("td")
          if (u.nuncaEntrou) {
            tdDias.appendChild(pilula("Nunca entrou", "erro"))
          } else {
            const tom = u.diasSemLogin >= 90 ? "erro" : u.diasSemLogin >= 30 ? "espera" : "andamento"
            tdDias.appendChild(pilula(fmt(u.diasSemLogin) + " dias", tom))
          }
          tr.append(
            el("td", null, u.nome),
            el("td", null, u.perfil),
            el("td", null, u.licenca),
            el("td", null, u.papel),
            el("td", null, u.ultimoLogin || "nunca"),
            tdDias,
          )
          tbody.appendChild(tr)
        }
      }

      busca.addEventListener("input", atualizarTabela)
      btnLimpar.addEventListener("click", () => {
        filtroPerfil = ""
        filtroLicenca = ""
        busca.value = ""
        atualizarTabela()
        busca.focus()
      })
      btnCsv.addEventListener("click", () => {
        baixarCsv(
          "usuarios-inativos-" + dias + "d.csv",
          ["Usuário", "Perfil", "Licença", "Papel", "Último login", "Dias sem acesso"],
          visiveis.map((u) => [u.nome, u.perfil, u.licenca, u.papel, u.ultimoLogin || "nunca", u.nuncaEntrou ? "Nunca entrou" : u.diasSemLogin]),
        )
      })
      atualizarTabela()
    }

    for (const p of presetBtns) {
      p.addEventListener("click", () => {
        if (inpDias) inpDias.value = p.dataset.dias
        for (const b of presetBtns) b.setAttribute("aria-pressed", String(b === p))
      })
    }
    inpDias?.addEventListener("input", () => {
      for (const b of presetBtns) b.setAttribute("aria-pressed", String(b.dataset.dias === inpDias.value))
    })

    formInativos?.addEventListener("submit", async (e) => {
      e.preventDefault()
      const dias = Number(inpDias?.value || 30)
      if (!Number.isInteger(dias) || dias < 1 || dias > 3650) {
        mostrarErro(outInativos, "Informe um número inteiro de dias entre 1 e 3650.")
        return
      }
      setOcupado(btnInativos, true, "Consultando SOQL via MCP…")
      try {
        const dados = await postAcao("/api/acoes/usuarios-inativos", {
          dias,
          incluirNuncaLogaram: Boolean(chkNunca?.checked ?? true),
        })
        renderInativos(dados)
      } catch (err) {
        mostrarErro(outInativos, err.message)
      } finally {
        setOcupado(btnInativos, false, "Verificar usuários inativos")
      }
    })

    carregarStatus()
  }

  document.addEventListener("nav", montar)
  montar()
})()
`

export default (() => {
  const Acoes: QuartzComponent = ({ fileData, allFiles }: QuartzComponentProps) => {
    const slug = fileData.slug ?? ""
    const raiz = pathToRoot(fileData.slug!)
    const slugs = new Set(allFiles.map((f) => f.slug ?? ""))

    // Atalho rapido nas paginas estaticas de Saude e Uso para abrir o painel ao vivo
    if ((slug === "Org/Saúde-da-Org" || slug === "Org/Uso-da-Org") && slugs.has("Acoes")) {
      return (
        <div class="acao-atalho">
          <span>Quer consultar os números em tempo real direto na org via MCP?</span>
          <a class="internal acao-atalho-link" href={`${raiz}/Acoes`}>
            Abrir Ações ao vivo →
          </a>
        </div>
      )
    }

    if (slug !== "Acoes") return null

    const temSaude = slugs.has("Org/Saúde-da-Org") ? "1" : "0"
    return (
      <section class="acoes-painel" data-raiz={raiz} data-tem-saude={temSaude} aria-label="Ações ao vivo na org Salesforce">
        <div class="acoes-status" aria-live="polite">
          <span class="situacao s-fechado">Verificando conexão MCP…</span>
        </div>

        <article class="acao-card">
          <header class="acao-card-cab">
            <div>
              <h2>Analisar Saúde da Org</h2>
              <p>
                Dispara o <strong>Health Check</strong> pelo WallStorm Vault (via MCP, somente leitura) com o{" "}
                <strong>Salesforce Security Health Check</strong> (score 0–100% e riscos) como resumo executivo, além de
                limites, automação, cobertura Apex, jobs com falha e licenças.
              </p>
            </div>
            <div class="acao-card-botoes">
              <button type="button" class="acao-btn" data-acao="healthcheck" disabled>
                <span>Analisar Saúde da Org</span>
              </button>
              <button type="button" class="acao-btn-secundario" data-acao="healthcheck-forcar" hidden>
                Atualizar agora
              </button>
            </div>
          </header>
          <div class="acoes-health-out" aria-live="polite"></div>
        </article>

        <article class="acao-card">
          <header class="acao-card-cab">
            <div>
              <h2>Verificar usuários inativos</h2>
              <p>
                Executa uma consulta <strong>SOQL somente leitura</strong> na org para listar usuários padrão ativos sem
                login há mais de <strong>X dias</strong>, com resumo clicável por perfil e licença e exportação CSV.
              </p>
            </div>
          </header>
          <form class="acoes-inativos-form">
            <div class="acao-campos">
              <label class="acao-campo">
                <span>Sem login há mais de (dias)</span>
                <input type="number" name="dias" min="1" max="3650" step="1" value="30" required />
              </label>
              <div class="acao-presets" role="group" aria-label="Atalhos de período">
                {PRESETS.map((d) => (
                  <button
                    type="button"
                    class="acao-preset"
                    data-dias={String(d)}
                    aria-pressed={d === 30 ? "true" : "false"}
                  >
                    {d}d
                  </button>
                ))}
              </div>
              <label class="acao-check">
                <input type="checkbox" name="nunca" checked />
                <span>Incluir quem nunca entrou</span>
              </label>
              <button type="submit" class="acao-btn" data-acao="inativos" disabled>
                <span>Verificar usuários inativos</span>
              </button>
            </div>
          </form>
          <div class="acoes-inativos-out" aria-live="polite"></div>
        </article>
      </section>
    )
  }

  Acoes.afterDOMLoaded = SCRIPT
  return Acoes
}) satisfies QuartzComponentConstructor
