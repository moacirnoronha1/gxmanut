import { describe, expect, it } from "vitest";
import {
  calcularIndicadoresPedidos, itensAComprar, pedidoAtrasado, pedidoTotalmenteAtendido, pendenteCompra,
  pendenteEntrega, prioridadeDaUrgencia, montarListaCompras, textoListaCompras,
} from "./estoque-pedidos";

const item = (o: Partial<Parameters<typeof pendenteEntrega>[0]> & { pedido_id?: string }) => ({
  pedido_id: "p1", quantidade: 10, quantidade_aprovada: null, quantidade_entregue: 0, quantidade_a_comprar: 0,
  quantidade_recebida: 0, ...o,
});

describe("pedidos de estoque", () => {
  it("pendente = solicitada − recebida acumulada (10 pedidos, 6 recebidos, 4 pendentes)", () => {
    expect(pendenteCompra(item({ quantidade_a_comprar: 10, quantidade_recebida: 6 }))).toBe(4);
  });

  it("mantém em A Comprar só os itens com pendência, sem tirar o pedido inteiro", () => {
    const pedidos = [{ id: "p1", status: "recebido_parcialmente" }, { id: "p2", status: "cancelado" }];
    const itens = [
      { id: "rolamentos", ...item({ quantidade_a_comprar: 10, quantidade_recebida: 10 }) },
      { id: "filtros", ...item({ quantidade_a_comprar: 5, quantidade_recebida: 0 }) },
      { id: "correias", ...item({ quantidade_a_comprar: 3, quantidade_recebida: 3 }) },
      { id: "cancelado", ...item({ pedido_id: "p2", quantidade_a_comprar: 2 }) },
    ];
    expect(itensAComprar(pedidos, itens).map((i) => i.id)).toEqual(["filtros"]);
  });

  it("só considera o pedido atendido quando todos os itens têm pendência zero", () => {
    const quatroProntos = [1, 2, 3, 4].map(() => item({ quantidade_entregue: 10 }));
    expect(pedidoTotalmenteAtendido([...quatroProntos, item({ quantidade_entregue: 6 })])).toBe(false);
    expect(pedidoTotalmenteAtendido([...quatroProntos, item({ quantidade_entregue: 10 })])).toBe(true);
  });

  it("usa a quantidade aprovada quando a aprovação foi parcial", () => {
    expect(pendenteEntrega(item({ quantidade_aprovada: 4, quantidade_entregue: 4 }))).toBe(0);
  });

  it("herda a prioridade da urgência da OS", () => {
    expect(prioridadeDaUrgencia("Extremamente urgente")).toBe("extremamente_urgente");
    expect(prioridadeDaUrgencia("Urgente")).toBe("urgente");
    expect(prioridadeDaUrgencia("Não urgente")).toBe("normal");
  });

  it("marca como atrasado conforme o prazo da prioridade e ignora pedidos encerrados", () => {
    const agora = new Date("2026-12-08T12:00:00Z");
    const ha2dias = "2026-12-06T12:00:00Z";
    expect(pedidoAtrasado({ status: "aprovado", prioridade: "extremamente_urgente", created_at: ha2dias }, agora)).toBe(true);
    expect(pedidoAtrasado({ status: "aprovado", prioridade: "normal", created_at: ha2dias }, agora)).toBe(false);
    expect(pedidoAtrasado({ status: "concluido", prioridade: "extremamente_urgente", created_at: ha2dias }, agora)).toBe(false);
  });

  it("conta os indicadores principais", () => {
    const agora = new Date("2026-12-08T12:00:00Z");
    const base = { prioridade: "normal", created_at: "2026-12-08T10:00:00Z", concluido_em: null };
    const pedidos = [
      { ...base, id: "p1", status: "solicitado" },
      { ...base, id: "p2", status: "recebido_parcialmente", prioridade: "urgente" },
      { ...base, id: "p3", status: "concluido", concluido_em: "2026-12-02T10:00:00Z" },
      { ...base, id: "p4", status: "concluido", concluido_em: "2026-11-02T10:00:00Z" },
    ];
    const itens = [item({ pedido_id: "p2", quantidade_a_comprar: 10, quantidade_recebida: 6 })];
    const i = calcularIndicadoresPedidos(pedidos, itens, agora);
    expect(i).toMatchObject({ abertos: 2, aguardandoAprovacao: 1, aguardandoCompra: 1, comprasParciais: 1, urgentes: 1, concluidosNoMes: 1 });
  });
  it("lista de compras compartilha só a quantidade que ainda falta comprar", () => {
    const pedidos = [
      { id: "p1", prioridade: "normal", setor_id: "s1", os_id: null },
      { id: "p2", prioridade: "extremamente_urgente", setor_id: null, os_id: "o1" },
    ];
    const itens = [
      { pedido_id: "p1", nome: "Filtro", unidade: "UN", quantidade_a_comprar: 10, quantidade_recebida: 6 },
      { pedido_id: "p1", nome: "Correia", unidade: "UN", quantidade_a_comprar: 3, quantidade_recebida: 3 },
      { pedido_id: "p2", nome: "Rolamento", unidade: "PC", quantidade_a_comprar: 2, quantidade_recebida: 0 },
    ];
    const linhas = montarListaCompras(itens, pedidos, { setor: (id) => (id === "s1" ? "Cozinha" : null), os: (id) => (id === "o1" ? 45 : null) });
    expect(linhas).toEqual([
      { nome: "Rolamento", quantidade: 2, unidade: "PC", prioridade: "extremamente_urgente", setor: null, os: 45 },
      { nome: "Filtro", quantidade: 4, unidade: "UN", prioridade: "normal", setor: "Cozinha", os: null },
    ]);
    const texto = textoListaCompras(linhas, new Date(2026, 11, 8));
    expect(texto).toContain("1. Rolamento — 2 PC");
    expect(texto).toContain("Prioridade: Extremamente urgente | OS #45");
    expect(texto).toContain("2. Filtro — 4 UN");
    expect(texto).toContain("Prioridade: Normal | Cozinha");
    expect(texto).not.toContain("Correia");
    expect(texto).not.toContain("10");
  });
});
