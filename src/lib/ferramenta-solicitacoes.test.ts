import { describe, expect, it } from "vitest";
import { calcularIndicadores, exigeJustificativa } from "./ferramenta-solicitacoes";

describe("solicitações de compra de ferramenta", () => {
  it("exige justificativa ao rejeitar ou solicitar alteração", () => {
    expect(exigeJustificativa("rejeitar")).toBe(true);
    expect(exigeJustificativa("solicitar_alteracao")).toBe(true);
    expect(exigeJustificativa("aprovar")).toBe(false);
    expect(exigeJustificativa("aprovar_parcial")).toBe(false);
  });

  it("calcula os indicadores da aba Ferramentas", () => {
    const s = (status: string, data_compra: string | null = null, valor_total: number | null = null) =>
      ({ status, data_compra, valor_total });
    const r = calcularIndicadores(
      [
        s("solicitada"), s("em_analise"), s("aprovada"), s("aguardando_compra"),
        s("aguardando_entrega", "2026-12-03", 150), s("concluida", "2026-12-01", 50.5),
        s("concluida", "2026-11-30", 999), s("rejeitada"), s("cancelada"),
      ],
      new Date(2026, 11, 8),
    );
    expect(r.abertas).toBe(5);
    expect(r.aguardandoAprovacao).toBe(2);
    expect(r.aguardandoCompra).toBe(2);
    expect(r.aguardandoEntrega).toBe(1);
    expect(r.compradasNoMes).toBe(2);
    expect(r.valorCompradoNoMes).toBe(200.5);
  });
});
