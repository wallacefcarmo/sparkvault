// Painel de destaques no topo de ideias e projetos, como o cabecalho de registro do Lightning:
// os campos do frontmatter (status, veredito, esforco...) e as ligacoes (sistemas, objetos).
import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "../types"
import { QuartzPluginData } from "../../plugins/vfile"
import { FullSlug, resolveRelative } from "../../util/path"
import { tom } from "./status"

type Campo = { chave: string; rotulo: string; pilula?: boolean }

const CAMPOS: Record<string, Campo[]> = {
  ideia: [
    { chave: "status", rotulo: "Status", pilula: true },
    { chave: "veredito", rotulo: "Veredito", pilula: true },
    { chave: "esforco", rotulo: "Esforço" },
    { chave: "area", rotulo: "Área" },
    { chave: "criado", rotulo: "Criado" },
    { chave: "analise", rotulo: "Análise", pilula: true },
  ],
  projeto: [
    { chave: "status", rotulo: "Status", pilula: true },
    { chave: "area", rotulo: "Área" },
    { chave: "empresa", rotulo: "Empresa" },
    { chave: "atualizado", rotulo: "Atualizado" },
  ],
}

const LISTAS: Campo[] = [
  { chave: "sistemas", rotulo: "Sistemas" },
  { chave: "objetos", rotulo: "Objetos" },
  { chave: "relacionados", rotulo: "Relacionados" },
]

const texto = (v: unknown): string =>
  v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "").trim()

// "[[Nome]]" ou "[[Nome|apelido]]" -> nome da nota
const alvo = (v: string) => v.replace(/^\[\[|\]\]$/g, "").split("|")[0].trim()

const nomeArquivo = (f: QuartzPluginData) =>
  (f.filePath ?? "")
    .replace(/\\/g, "/")
    .split("/")
    .pop()
    ?.replace(/\.md$/, "")

const Destaques: QuartzComponent = ({ fileData, allFiles }: QuartzComponentProps) => {
  const fm = (fileData.frontmatter ?? {}) as Record<string, unknown>
  const campos = CAMPOS[texto(fm.tipo)]
  if (!campos) return null

  const preenchidos = campos.filter((c) => texto(fm[c.chave]))
  const listas = LISTAS.map((c) => ({
    ...c,
    itens: (Array.isArray(fm[c.chave]) ? (fm[c.chave] as unknown[]) : [])
      .map((v) => alvo(texto(v)))
      .filter(Boolean),
  })).filter((c) => c.itens.length)
  const ganho = texto(fm.ganho)

  const link = (nome: string, chave: string) => {
    const f =
      allFiles.find((a) => nomeArquivo(a) === nome) ??
      (chave === "objetos" ? allFiles.find((a) => nomeArquivo(a) === `${nome} (org)`) : undefined)
    return f?.slug ? (
      <a class="internal chip" href={resolveRelative(fileData.slug!, f.slug as FullSlug)}>
        {nome}
      </a>
    ) : (
      <span class="chip sem-nota" title="Sem nota no cofre">
        {nome}
      </span>
    )
  }

  return (
    <section class="destaques-painel" aria-label="Resumo do registro">
      {preenchidos.length > 0 && (
        <dl class="destaques">
          {preenchidos.map((c) => {
            const v = texto(fm[c.chave])
            return (
              <div>
                <dt>{c.rotulo}</dt>
                <dd>{c.pilula ? <span class={`situacao s-${tom(v)}`}>{v}</span> : v}</dd>
              </div>
            )
          })}
        </dl>
      )}
      {ganho && (
        <p class="ganho">
          <strong>Ganho:</strong> {ganho}
        </p>
      )}
      {listas.map((c) => (
        <div class="ligacoes">
          <span class="ligacoes-rotulo">{c.rotulo}</span>
          <div class="chips">{c.itens.map((item) => link(item, c.chave))}</div>
        </div>
      ))}
    </section>
  )
}

export default (() => Destaques) satisfies QuartzComponentConstructor
