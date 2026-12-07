// Cor da pilula de status/veredito.
// O sync/site.mjs repete este mapa para as tabelas da pagina inicial.
const norm = (v: string) =>
  v
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")

export const TOM: Record<string, string> = {
  // status de ideia e projeto
  ideia: "novo",
  prototipo: "novo",
  planejado: "andamento",
  "em desenvolvimento": "andamento",
  "em homologacao": "andamento",
  avaliacao: "espera",
  pausado: "espera",
  "melhoria futura": "espera",
  "em producao": "resolvido",
  "em uso": "resolvido",
  concluido: "resolvido",
  concluida: "resolvido",
  descartado: "fechado",
  descartada: "fechado",
  // veredito da analise
  complementa: "andamento",
  "ja existe": "resolvido",
  depende: "espera",
  conflita: "erro",
  repete: "fechado",
  // analise
  feita: "resolvido",
  pendente: "espera",
}

export function tom(valor: string): string {
  const k = norm(valor)
  return Object.hasOwn(TOM, k) ? TOM[k] : "fechado"
}
