import {
  PRIORIDADE_PEDIDO_LABEL, formatarQuantidade, origemListaCompra, type LinhaListaCompra,
} from "@/lib/estoque-pedidos";

/** Gera o PDF da lista de compras no navegador. Chamar somente no cliente. */
export async function gerarPdfListaCompras(linhas: LinhaListaCompra[], data = new Date()): Promise<Blob> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text("Lista de Compras", 14, 16);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text("Manutenção Xica da Silva", 14, 22);
  doc.text(
    `${data.toLocaleDateString("pt-BR")} - ${linhas.length} ${linhas.length === 1 ? "item pendente" : "itens pendentes"}`,
    14, 27,
  );
  autoTable(doc, {
    startY: 32,
    head: [["#", "Item", "Qtd. pendente", "Unidade", "Prioridade", "Setor / OS"]],
    body: linhas.map((l, n) => [
      String(n + 1), l.nome, formatarQuantidade(l.quantidade), l.unidade, PRIORIDADE_PEDIDO_LABEL[l.prioridade], origemListaCompra(l) || "-",
    ]),
    styles: { fontSize: 9, cellPadding: 2, overflow: "linebreak" },
    headStyles: { fillColor: [30, 41, 59] },
    columnStyles: { 0: { cellWidth: 9 }, 2: { halign: "right", cellWidth: 26 }, 3: { cellWidth: 20 }, 4: { cellWidth: 34 } },
    margin: { left: 14, right: 14 },
  });
  return doc.output("blob");
}

export function baixarArquivo(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** No celular abre o compartilhamento com o arquivo; no computador baixa. */
export async function entregarArquivo(blob: Blob, nome: string) {
  const arquivo = new File([blob], nome, { type: blob.type });
  const toque = matchMedia("(pointer: coarse)").matches;
  if (toque && navigator.canShare?.({ files: [arquivo] })) {
    try {
      await navigator.share({ files: [arquivo], title: nome });
      return;
    } catch (e) {
      if ((e as DOMException).name === "AbortError") return;
    }
  }
  baixarArquivo(blob, nome);
}
