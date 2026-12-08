import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

type Tabelas = Database["public"]["Tables"];
export type Pedido = Tabelas["estoque_pedidos"]["Row"];
export type PedidoItem = Tabelas["estoque_pedido_itens"]["Row"];
export type PedidoHistorico = Tabelas["estoque_pedido_historico"]["Row"];
export type PedidoEntrega = Tabelas["estoque_pedido_entregas"]["Row"];
export type PedidoStatusRow = Tabelas["estoque_pedido_status"]["Row"];

export const PEDIDO_STATUS = [
  "solicitado", "em_analise", "aprovado", "aprovado_parcialmente", "separando_material", "pronto_retirada",
  "atendido_parcialmente", "aguardando_compra", "comprado_parcialmente", "comprado", "recebido_parcialmente",
  "recebido", "entregue", "concluido", "rejeitado", "cancelado",
] as const;
export type PedidoStatus = (typeof PEDIDO_STATUS)[number];

const COR_INFO = "text-sky-600 border-sky-600";
const COR_OK = "text-emerald-600 border-emerald-600";
const COR_ALERTA = "text-amber-600 border-amber-600";
const COR_COMPRA = "text-orange-600 border-orange-600";
const COR_FIM = "text-muted-foreground border-muted-foreground";
export const PEDIDO_STATUS_COR: Record<PedidoStatus, string> = {
  solicitado: COR_INFO, em_analise: COR_INFO, aprovado: COR_OK, aprovado_parcialmente: COR_ALERTA,
  separando_material: COR_INFO, pronto_retirada: COR_OK, atendido_parcialmente: COR_ALERTA,
  aguardando_compra: COR_COMPRA, comprado_parcialmente: COR_COMPRA, comprado: COR_COMPRA,
  recebido_parcialmente: COR_ALERTA, recebido: COR_OK, entregue: COR_OK, concluido: COR_FIM,
  rejeitado: "text-red-600 border-red-600", cancelado: COR_FIM,
};

export const PRIORIDADES_PEDIDO = ["normal", "urgente", "extremamente_urgente"] as const;
export type PrioridadePedido = (typeof PRIORIDADES_PEDIDO)[number];
export const PRIORIDADE_PEDIDO_LABEL: Record<PrioridadePedido, string> = {
  normal: "Normal", urgente: "Urgente", extremamente_urgente: "Extremamente urgente",
};
export const PRIORIDADE_PEDIDO_COR: Record<PrioridadePedido, string> = {
  normal: COR_FIM, urgente: COR_ALERTA, extremamente_urgente: "text-red-600 border-red-600",
};

/** Prioridade herdada da urgência da OS. */
export function prioridadeDaUrgencia(nome: string | null | undefined): PrioridadePedido {
  const n = (nome ?? "").toLowerCase();
  if (n.includes("extrem")) return "extremamente_urgente";
  if (n.includes("urgente") && !n.includes("não") && !n.includes("nao")) return "urgente";
  return "normal";
}

type Qtds = Pick<PedidoItem, "quantidade" | "quantidade_aprovada" | "quantidade_entregue" | "quantidade_a_comprar" | "quantidade_recebida">;

/** Quantidade que o pedido deve atender (aprovada, ou a solicitada enquanto não há análise). */
export const quantidadeAlvo = (i: Pick<Qtds, "quantidade" | "quantidade_aprovada">) => Number(i.quantidade_aprovada ?? i.quantidade);
/** Quanto ainda falta entregar ao solicitante. */
export const pendenteEntrega = (i: Qtds) => Math.max(0, quantidadeAlvo(i) - Number(i.quantidade_entregue));
/** Regra da lista A Comprar: quantidade a comprar − recebida acumulada = pendente. */
export const pendenteCompra = (i: Pick<Qtds, "quantidade_a_comprar" | "quantidade_recebida">) =>
  Math.max(0, Number(i.quantidade_a_comprar) - Number(i.quantidade_recebida));
/** O pedido só é concluído quando todos os itens estão com pendência zero. */
export const pedidoTotalmenteAtendido = (itens: Qtds[]) => itens.length > 0 && itens.every((i) => pendenteEntrega(i) === 0);

const ENCERRADOS: string[] = ["concluido", "cancelado", "rejeitado"];
export const pedidoAberto = (p: Pick<Pedido, "status">) => !ENCERRADOS.includes(p.status);

/** Enquanto houver quantidade pendente, o item continua em A Comprar. */
export function itensAComprar<I extends Pick<PedidoItem, "pedido_id" | "quantidade_a_comprar" | "quantidade_recebida">>(
  pedidos: Pick<Pedido, "id" | "status">[], itens: I[],
): I[] {
  const fora = new Set(pedidos.filter((p) => p.status === "cancelado" || p.status === "rejeitado").map((p) => p.id));
  return itens.filter((i) => pendenteCompra(i) > 0 && !fora.has(i.pedido_id));
}

/** Linha da lista de compras para compartilhar: só o que ainda falta comprar. */
export type LinhaListaCompra = { nome: string; quantidade: number; unidade: string; prioridade: PrioridadePedido; setor: string | null; os: number | null };

const ORDEM_PRIORIDADE: Record<PrioridadePedido, number> = { extremamente_urgente: 0, urgente: 1, normal: 2 };
const prioridadeValida = (v: string | undefined): PrioridadePedido =>
  (PRIORIDADES_PEDIDO as readonly string[]).includes(v ?? "") ? (v as PrioridadePedido) : "normal";

/** Monta a lista de compras: itens com pendência > 0, com a quantidade que falta (a comprar − recebida), mais urgentes primeiro. */
export function montarListaCompras(
  itens: Pick<PedidoItem, "pedido_id" | "nome" | "unidade" | "quantidade_a_comprar" | "quantidade_recebida">[],
  pedidos: Pick<Pedido, "id" | "prioridade" | "setor_id" | "os_id">[],
  nomes: { setor: (id: string | null) => string | null | undefined; os: (id: string | null) => number | null | undefined },
): LinhaListaCompra[] {
  const linhas: LinhaListaCompra[] = [];
  for (const i of itens) {
    const quantidade = pendenteCompra(i);
    if (quantidade <= 0) continue;
    const p = pedidos.find((x) => x.id === i.pedido_id);
    linhas.push({
      nome: i.nome, quantidade, unidade: i.unidade, prioridade: prioridadeValida(p?.prioridade),
      setor: nomes.setor(p?.setor_id ?? null) ?? null, os: nomes.os(p?.os_id ?? null) ?? null,
    });
  }
  return linhas.sort((a, b) => ORDEM_PRIORIDADE[a.prioridade] - ORDEM_PRIORIDADE[b.prioridade]);
}

export const formatarQuantidade = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
/** "Setor / OS #n", somente com o que existir. */
export const origemListaCompra = (l: Pick<LinhaListaCompra, "setor" | "os">) =>
  [l.setor, l.os != null ? `OS #${l.os}` : null].filter(Boolean).join(" / ");

/** Texto da lista de compras para WhatsApp, copiar e compartilhar. */
export function textoListaCompras(linhas: LinhaListaCompra[], data = new Date()): string {
  const corpo = linhas.map((l, n) => {
    const origem = origemListaCompra(l);
    return `${n + 1}. ${l.nome} — ${formatarQuantidade(l.quantidade)} ${l.unidade}\n   Prioridade: ${PRIORIDADE_PEDIDO_LABEL[l.prioridade]}${origem ? ` | ${origem}` : ""}`;
  });
  return [
    "*LISTA DE COMPRAS — Manutenção Xica da Silva*",
    `${data.toLocaleDateString("pt-BR")} · ${linhas.length} ${linhas.length === 1 ? "item pendente" : "itens pendentes"}`,
    "", ...corpo,
  ].join("\n");
}

/** Prazo para atender, em horas, conforme a prioridade. */
export const PRAZO_HORAS: Record<PrioridadePedido, number> = { extremamente_urgente: 24, urgente: 72, normal: 168 };
export function pedidoAtrasado(p: Pick<Pedido, "status" | "prioridade" | "created_at">, agora = new Date()): boolean {
  if (!pedidoAberto(p)) return false;
  const prazo = PRAZO_HORAS[p.prioridade as PrioridadePedido] ?? PRAZO_HORAS.normal;
  return agora.getTime() - new Date(p.created_at).getTime() > prazo * 3600_000;
}

export function calcularIndicadoresPedidos(
  pedidos: Pick<Pedido, "id" | "status" | "prioridade" | "created_at" | "concluido_em">[],
  itens: Pick<PedidoItem, "pedido_id" | "quantidade_a_comprar" | "quantidade_recebida" | "quantidade_entregue">[],
  agora = new Date(),
) {
  const abertos = pedidos.filter(pedidoAberto);
  const idsAbertos = new Set(abertos.map((p) => p.id));
  const doPedido = (id: string) => itens.filter((i) => i.pedido_id === id);
  const conta = (...st: string[]) => pedidos.filter((p) => st.includes(p.status)).length;
  const mes = `${agora.getFullYear()}-${agora.getMonth()}`;
  return {
    abertos: abertos.length,
    aguardandoAprovacao: conta("solicitado", "em_analise"),
    emSeparacao: conta("separando_material"),
    prontos: conta("pronto_retirada"),
    aguardandoCompra: new Set(itensAComprar(pedidos, itens).filter((i) => idsAbertos.has(i.pedido_id)).map((i) => i.pedido_id)).size,
    comprasParciais: abertos.filter((p) => doPedido(p.id).some((i) => Number(i.quantidade_recebida) > 0 && pendenteCompra(i) > 0)).length,
    atendidosParcialmente: abertos.filter((p) => doPedido(p.id).some((i) => Number(i.quantidade_entregue) > 0)).length,
    urgentes: abertos.filter((p) => p.prioridade !== "normal").length,
    atrasados: abertos.filter((p) => pedidoAtrasado(p, agora)).length,
    concluidosNoMes: pedidos.filter((p) => {
      if (p.status !== "concluido" || !p.concluido_em) return false;
      const d = new Date(p.concluido_em);
      return `${d.getFullYear()}-${d.getMonth()}` === mes;
    }).length,
  };
}

async function lista<T>(q: PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data ?? [];
}

export const pedidosQuery = () =>
  queryOptions({
    queryKey: ["estoque_pedidos"],
    queryFn: () => lista<Pedido>(supabase.from("estoque_pedidos").select("*").order("created_at", { ascending: false }).limit(500)),
  });

export const pedidoItensQuery = () =>
  queryOptions({
    queryKey: ["estoque_pedidos", "itens"],
    queryFn: () => lista<PedidoItem>(supabase.from("estoque_pedido_itens").select("*").order("created_at").limit(3000)),
  });

export const pedidoStatusQuery = () =>
  queryOptions({
    queryKey: ["estoque_pedidos", "status"],
    staleTime: 5 * 60_000,
    queryFn: () => lista<PedidoStatusRow>(supabase.from("estoque_pedido_status").select("*").order("ordem")),
  });

export const pedidoHistoricoQuery = (id: string) =>
  queryOptions({
    queryKey: ["estoque_pedidos", "historico", id],
    queryFn: () => lista<PedidoHistorico>(supabase.from("estoque_pedido_historico").select("*").eq("pedido_id", id).order("created_at")),
  });

export const pedidosDaOSQuery = (osId: string) =>
  queryOptions({
    queryKey: ["estoque_pedidos", "os", osId],
    queryFn: async () => {
      const pedidos = await lista<Pedido>(supabase.from("estoque_pedidos").select("*").eq("os_id", osId).order("numero"));
      const ids = pedidos.map((p) => p.id);
      if (ids.length === 0) return { pedidos, itens: [] as PedidoItem[], entregas: [] as PedidoEntrega[] };
      const [itens, entregas] = await Promise.all([
        lista<PedidoItem>(supabase.from("estoque_pedido_itens").select("*").in("pedido_id", ids).order("created_at")),
        lista<PedidoEntrega>(supabase.from("estoque_pedido_entregas").select("*").in("pedido_id", ids)),
      ]);
      return { pedidos, itens, entregas };
    },
  });
