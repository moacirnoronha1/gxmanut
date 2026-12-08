import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { textoListaCompras, type LinhaListaCompra } from "@/lib/estoque-pedidos";
import { entregarArquivo, gerarPdfListaCompras } from "@/lib/lista-compras-pdf";
import { Copy, FileDown, MessageCircle, Share2 } from "lucide-react";

type Escopo = "completa" | "selecionados";

export function CompartilharListaDialog({ completa, selecionados, onClose }: {
  completa: LinhaListaCompra[]; selecionados: LinhaListaCompra[]; onClose: () => void;
}) {
  const [escopo, setEscopo] = useState<Escopo>(selecionados.length > 0 ? "selecionados" : "completa");
  const linhas = escopo === "selecionados" ? selecionados : completa;
  const texto = textoListaCompras(linhas);
  const [pdf, setPdf] = useState<Blob | null>(null);
  const [nativo, setNativo] = useState(false);
  const vazio = linhas.length === 0;

  useEffect(() => setNativo(typeof navigator.share === "function"), []);

  // O PDF fica pronto antes do toque, para o celular não bloquear o download.
  useEffect(() => {
    let ativo = true;
    setPdf(null);
    if (linhas.length === 0) return;
    gerarPdfListaCompras(linhas)
      .then((b) => { if (ativo) setPdf(b); })
      .catch(() => { if (ativo) toast.error("Não foi possível gerar o PDF."); });
    return () => { ativo = false; };
    // "texto" muda exatamente quando o conteúdo da lista muda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texto]);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto);
      toast.success("Lista copiada.");
    } catch {
      const area = document.createElement("textarea");
      area.value = texto;
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      if (ok) toast.success("Lista copiada.");
      else toast.error("Não foi possível copiar. Selecione o texto e copie manualmente.");
    }
  }

  function whatsapp() {
    window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, "_blank", "noopener");
  }

  async function compartilhar() {
    try {
      await navigator.share({ title: "Lista de Compras", text: texto });
    } catch (e) {
      if ((e as DOMException).name !== "AbortError") toast.error("Não foi possível abrir o compartilhamento.");
    }
  }

  function baixarPdf() {
    if (!pdf) return;
    const d = new Date();
    const data = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    void entregarArquivo(pdf, `lista-de-compras-${data}.pdf`);
  }

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Compartilhar lista de compras</DialogTitle>
          <DialogDescription>Somente itens ainda pendentes, com a quantidade que falta comprar.</DialogDescription>
        </DialogHeader>

        <RadioGroup value={escopo} onValueChange={(v) => setEscopo(v as Escopo)} className="gap-2">
          <div className="flex items-center gap-2">
            <RadioGroupItem value="completa" id="lista-completa" />
            <Label htmlFor="lista-completa">Lista completa ({completa.length})</Label>
          </div>
          <div className="flex items-center gap-2">
            <RadioGroupItem value="selecionados" id="lista-selecionados" disabled={selecionados.length === 0} />
            <Label htmlFor="lista-selecionados" className={selecionados.length === 0 ? "text-muted-foreground" : ""}>
              Somente itens selecionados ({selecionados.length})
            </Label>
          </div>
        </RadioGroup>
        {selecionados.length === 0 && (
          <p className="text-xs text-muted-foreground">Para enviar só alguns itens, marque-os na lista antes de compartilhar.</p>
        )}

        <pre data-testid="texto-lista-compras" className="max-h-56 overflow-auto whitespace-pre-wrap rounded-md border bg-muted p-3 text-xs">
          {vazio ? "Nenhum item pendente." : texto}
        </pre>

        <div className="grid grid-cols-2 gap-2">
          <Button disabled={vazio} onClick={whatsapp}><MessageCircle className="h-4 w-4" /> WhatsApp</Button>
          <Button variant="outline" disabled={vazio} onClick={copiar}><Copy className="h-4 w-4" /> Copiar texto</Button>
          <Button variant="outline" disabled={vazio || !pdf} onClick={baixarPdf}>
            <FileDown className="h-4 w-4" /> {vazio || pdf ? "PDF" : "Gerando PDF…"}
          </Button>
          {nativo && (
            <Button variant="outline" disabled={vazio} onClick={compartilhar}><Share2 className="h-4 w-4" /> Compartilhar</Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
