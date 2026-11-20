// Cor da pilula de status/veredito.
// O sync/site.mjs repete este mapa para as tabelas da pagina inicial.
export const TOM: Record<string, string> = {
  // status de ideia e projeto
  ideia: "novo",
  "protótipo": "novo",
  planejado: "andamento",
  "em desenvolvimento": "andamento",
  "em homologação": "andamento",
  "avaliação": "espera",
  pausado: "espera",
  "melhoria futura": "espera",
  "em produção": "resolvido",
  "em uso": "resolvido",
  "concluído": "resolvido",
  descartado: "fechado",
  // veredito da analise
  complementa: "andamento",
  "já existe": "resolvido",
  depende: "espera",
  conflita: "erro",
  repete: "fechado",
  // analise
  feita: "resolvido",
  pendente: "espera",
}

export function tom(valor: string): string {
  return TOM[valor.trim().toLowerCase()] ?? "fechado"
}
