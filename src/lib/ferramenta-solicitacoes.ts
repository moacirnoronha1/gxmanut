import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

export type Solicitacao = Database["public"]["Tables"]["ferramenta_solicitacoes"]["Row"];
export type SolicitacaoHistorico = Database["public"]["Tables"]["ferramenta_solicitacao_historico"]["Row"];

export const SOLICITACAO_STATUS = [
  "solicitada", "em_analise", "alteracao_solicitada", "aprovada", "rejeitada", "aguardando_compra",
  "compra_realizada", "aguardando_entrega", "recebida", "cadastrada", "concluida", "cancelada",
] as const;
export type SolicitacaoStatus = (typeof SOLICITACAO_STATUS)[number];

export const SOLICITACAO_STATUS_LABEL: Record<SolicitacaoStatus, string> = {
  solicitada: "Solicitada",
  em_analise: "Em análise",
  alteracao_solicitada: "Alteração solicitada",
  aprovada: "Aprovada",
  rejeitada: "Rejeitada",
  aguardando_compra: "Aguardando compra",
  compra_realizada: "Compra realizada",
  aguardando_entrega: "Aguardando entrega",
  recebida: "Recebida",
  cadastrada: "Cadastrada",
  concluida: "Concluída",
  cancelada: "Cancelada",
};

export const SOLICITACAO_STATUS_COR: Record<SolicitacaoStatus, string> = {
  solicitada: "text-sky-600 border-sky-600",
  em_analise: "text-sky-700 border-sky-700",
  alteracao_solicitada: "text-amber-600 border-amber-600",
  aprovada: "text-emerald-600 border-emerald-600",
  rejeitada: "text-red-600 border-red-600",
  aguardando_compra: "text-orange-600 border-orange-600",
  compra_realizada: "text-emerald-700 border-emerald-700",
  aguardando_entrega: "text-orange-600 border-orange-600",
  recebida: "text-emerald-600 border-emerald-600",
  cadastrada: "text-emerald-700 border-emerald-700",
  concluida: "text-muted-foreground border-muted-foreground",
  cancelada: "text-muted-foreground border-muted-foreground",
};

export const PRIORIDADES = ["normal", "urgente", "extremamente_urgente"] as const;
export type Prioridade = (typeof PRIORIDADES)[number];
export const PRIORIDADE_LABEL: Record<Prioridade, string> = {
  normal: "Normal",
  urgente: "Urgente",
  extremamente_urgente: "Extremamente urgente",
};
export const PRIORIDADE_COR: Record<Prioridade, string> = {
  normal: "text-muted-foreground border-muted-foreground",
  urgente: "text-amber-600 border-amber-600",
  extremamente_urgente: "text-red-600 border-red-600",
};

export const DECISOES = ["aprovar", "aprovar_parcial", "solicitar_alteracao", "rejeitar"] as const;
export type Decisao = (typeof DECISOES)[number];
export const DECISAO_LABEL: Record<Decisao, string> = {
  aprovar: "Aprovar",
  aprovar_parcial: "Aprovar parcialmente",
  solicitar_alteracao: "Solicitar alteração",
  rejeitar: "Rejeitar",
};

/** Rejeitar ou pedir alteração exige justificativa. */
export function exigeJustificativa(d: Decisao): boolean {
  return d === "rejeitar" || d === "solicitar_alteracao";
}

const ENCERRADAS: string[] = ["concluida", "cancelada", "rejeitada"];

export function calcularIndicadores(lista: Pick<Solicitacao, "status" | "data_compra" | "valor_total">[], agora = new Date()) {
  const mes = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, "0")}`;
  const doMes = lista.filter((s) => s.status !== "cancelada" && (s.data_compra ?? "").startsWith(mes));
  const conta = (...st: string[]) => lista.filter((s) => st.includes(s.status)).length;
  return {
    abertas: lista.filter((s) => !ENCERRADAS.includes(s.status)).length,
    aguardandoAprovacao: conta("solicitada", "em_analise"),
    aguardandoCompra: conta("aprovada", "aguardando_compra"),
    aguardandoEntrega: conta("compra_realizada", "aguardando_entrega"),
    compradasNoMes: doMes.length,
    valorCompradoNoMes: doMes.reduce((t, s) => t + Number(s.valor_total ?? 0), 0),
  };
}

export const solicitacoesQuery = () =>
  queryOptions({
    queryKey: ["ferramenta_solicitacoes"],
    queryFn: async (): Promise<Solicitacao[]> => {
      const { data, error } = await supabase
        .from("ferramenta_solicitacoes").select("*").order("created_at", { ascending: false }).limit(500);
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });

export const solicitacaoHistoricoQuery = (id: string) =>
  queryOptions({
    queryKey: ["ferramenta_solicitacoes", "historico", id],
    queryFn: async (): Promise<SolicitacaoHistorico[]> => {
      const { data, error } = await supabase
        .from("ferramenta_solicitacao_historico").select("*").eq("solicitacao_id", id).order("created_at");
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });

export async function enviarArquivoSolicitacao(file: File): Promise<string> {
  const { data: u } = await supabase.auth.getUser();
  const nome = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80);
  const path = `ferramentas-solicitacoes/${u.user?.id ?? "anon"}/${Date.now()}-${nome}`;
  const { error } = await supabase.storage.from("comprovantes").upload(path, file);
  if (error) throw new Error(error.message);
  return path;
}

export async function abrirArquivoSolicitacao(path: string) {
  const { data, error } = await supabase.storage.from("comprovantes").createSignedUrl(path, 120);
  if (error || !data?.signedUrl) throw new Error(error?.message ?? "Arquivo indisponível");
  window.open(data.signedUrl, "_blank", "noopener");
}

export type SolicitacaoPatch = Database["public"]["Tables"]["ferramenta_solicitacoes"]["Update"];
