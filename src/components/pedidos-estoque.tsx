import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { showDbError } from "@/lib/db-error";
import { formatBRL, formatDateTime } from "@/lib/db-types";
import { equipamentosQuery, fornecedoresQuery, ordensQuery, profilesQuery, setoresQuery } from "@/lib/queries";
import { useSessaoUsuario } from "@/lib/sessao";
import { estoqueItensQuery } from "@/lib/estoque";
import { enviarArquivoSolicitacao } from "@/lib/ferramenta-solicitacoes";
import {
  PEDIDO_STATUS, PRIORIDADES_PEDIDO, PRIORIDADE_PEDIDO_LABEL, calcularIndicadoresPedidos, itensAComprar,
  montarListaCompras, pedidoAberto, pedidoAtrasado, pedidoItensQuery, pedidoStatusQuery, pedidosQuery, pendenteCompra,
  type Pedido, type PedidoItem,
} from "@/lib/estoque-pedidos";
import {
  NovoPedidoDialog, PedidoDetalheDialog, PrioridadePedidoBadge, StatusPedidoBadge, numero, useNomeStatus,
  usePapeisPedido,
} from "@/components/pedido-estoque-dialogs";
import { CompartilharListaDialog } from "@/components/compartilhar-lista-compras";
import { Filter, Plus, Settings2, Share2 } from "lucide-react";

const TODOS = "todos";
const NENHUM = "__nenhum";
const hoje = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const ABAS = [
  ["todos", "Todos"], ["meus", "Meus Pedidos"], ["aprovacao", "Aguardando Aprovação"], ["separacao", "Separação"],
  ["prontos", "Prontos para Retirada"], ["comprar", "A Comprar"], ["recebidos", "Recebidos Parcialmente"],
  ["atendidos", "Atendidos Parcialmente"], ["concluidos", "Concluídos"],
] as const;
type Aba = (typeof ABAS)[number][0];

const FILTROS_VAZIOS = {
  solicitante: TODOS, setor: TODOS, equipamento: TODOS, prioridade: TODOS, status: TODOS, item: "", os: "", de: "", ate: "",
};

export function PedidosEstoque() {
  const { mestre, gestao, meuId } = usePapeisPedido();
  const { data: pedidos = [] } = useQuery(pedidosQuery());
  const { data: itens = [] } = useQuery(pedidoItensQuery());
  const { data: pessoas = [] } = useQuery(profilesQuery());
  const { data: setores = [] } = useQuery(setoresQuery());
  const { data: ordens = [] } = useQuery(ordensQuery());
  const { data: equipamentos = [] } = useQuery(equipamentosQuery());
  const nomeStatus = useNomeStatus();

  const [aba, setAba] = useState<Aba>("todos");
  const [f, setF] = useState(FILTROS_VAZIOS);
  const [verFiltros, setVerFiltros] = useState(false);
  const [novo, setNovo] = useState(false);
  const [aberto, setAberto] = useState<string | null>(null);
  const [config, setConfig] = useState(false);

  const ind = calcularIndicadoresPedidos(pedidos, itens);
  const itensDo = (id: string) => itens.filter((i) => i.pedido_id === id);
  const pessoa = (id: string | null) => pessoas.find((x) => x.id === id)?.nome ?? "—";
  const numeroOS = (id: string | null) => ordens.find((o) => o.id === id)?.numero;
  const aComprar = useMemo(() => itensAComprar(pedidos, itens), [pedidos, itens]);

  const naAba = (p: Pedido): boolean => {
    const its = itensDo(p.id);
    switch (aba) {
      case "meus": return p.solicitante_id === meuId;
      case "aprovacao": return p.status === "solicitado" || p.status === "em_analise";
      case "separacao": return p.status === "separando_material";
      case "prontos": return p.status === "pronto_retirada";
      case "recebidos": return pedidoAberto(p) && its.some((i) => Number(i.quantidade_recebida) > 0 && pendenteCompra(i) > 0);
      case "atendidos": return pedidoAberto(p) && its.some((i) => Number(i.quantidade_entregue) > 0);
      case "concluidos": return p.status === "concluido";
      default: return true;
    }
  };

  const filtrados = pedidos.filter((p) => {
    if (!naAba(p)) return false;
    if (f.solicitante !== TODOS && p.solicitante_id !== f.solicitante) return false;
    if (f.setor !== TODOS && p.setor_id !== f.setor) return false;
    if (f.equipamento !== TODOS && p.equipamento_id !== f.equipamento) return false;
    if (f.prioridade !== TODOS && p.prioridade !== f.prioridade) return false;
    if (f.status !== TODOS && p.status !== f.status) return false;
    if (f.item.trim() && !itensDo(p.id).some((i) => i.nome.toLowerCase().includes(f.item.trim().toLowerCase()))) return false;
    if (f.os.trim() && String(numeroOS(p.os_id) ?? "") !== f.os.trim().replace("#", "")) return false;
    if (f.de && p.created_at.slice(0, 10) < f.de) return false;
    if (f.ate && p.created_at.slice(0, 10) > f.ate) return false;
    return true;
  });

  const indicadores: [string, number, boolean][] = [
    ["Pedidos abertos", ind.abertos, false], ["Aguardando aprovação", ind.aguardandoAprovacao, false],
    ["Em separação", ind.emSeparacao, false], ["Prontos para retirada", ind.prontos, false],
    ["Aguardando compra", ind.aguardandoCompra, false], ["Compras parcialmente recebidas", ind.comprasParciais, false],
    ["Parcialmente atendidos", ind.atendidosParcialmente, false], ["Pedidos urgentes", ind.urgentes, ind.urgentes > 0],
    ["Pedidos atrasados", ind.atrasados, ind.atrasados > 0], ["Concluídos no mês", ind.concluidosNoMes, false],
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm text-muted-foreground">Solicite peças, materiais e insumos e acompanhe até a entrega.</div>
        <div className="flex flex-wrap gap-2">
          {mestre && <Button variant="outline" onClick={() => setConfig(true)}><Settings2 className="mr-2 h-4 w-4" /> Regras dos pedidos</Button>}
          <Button onClick={() => setNovo(true)}><Plus className="mr-2 h-4 w-4" /> NOVO PEDIDO</Button>
        </div>
      </div>

      <div className="grid gap-3 grid-cols-2 md:grid-cols-5">
        {indicadores.map(([label, valor, alerta]) => (
          <Card key={label}><CardContent className="p-3">
            <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
            <div className={`text-xl font-bold ${alerta ? "text-destructive" : ""}`}>{valor}</div>
          </CardContent></Card>
        ))}
      </div>

      <Tabs value={aba} onValueChange={(v) => setAba(v as Aba)}>
        <TabsList className="flex-wrap h-auto justify-start">
          {ABAS.map(([k, label]) => (
            <TabsTrigger key={k} value={k}>{label}{k === "comprar" && aComprar.length > 0 ? ` (${aComprar.length})` : ""}</TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {aba === "comprar" ? (
        <AComprar linhas={aComprar} pedidos={pedidos} podeReceber={gestao} onAbrir={setAberto} />
      ) : (
        <>
          <div>
            <Button variant="outline" size="sm" onClick={() => setVerFiltros((v) => !v)}><Filter className="mr-2 h-4 w-4" /> Filtros</Button>
          </div>
          {verFiltros && (
            <Card><CardContent className="grid gap-3 p-3 grid-cols-2 lg:grid-cols-4">
              <Filtro label="Solicitante" valor={f.solicitante} onChange={(v) => setF({ ...f, solicitante: v })} opcoes={pessoas.map((x) => [x.id, x.nome])} />
              <Filtro label="Setor" valor={f.setor} onChange={(v) => setF({ ...f, setor: v })} opcoes={setores.map((x) => [x.id, x.nome])} />
              <Filtro label="Equipamento" valor={f.equipamento} onChange={(v) => setF({ ...f, equipamento: v })} opcoes={equipamentos.map((x) => [x.id, x.nome])} />
              <Filtro label="Prioridade" valor={f.prioridade} onChange={(v) => setF({ ...f, prioridade: v })} opcoes={PRIORIDADES_PEDIDO.map((x) => [x, PRIORIDADE_PEDIDO_LABEL[x]])} />
              <Filtro label="Situação" valor={f.status} onChange={(v) => setF({ ...f, status: v })} opcoes={PEDIDO_STATUS.map((x) => [x, nomeStatus(x)])} />
              <div><Label>Item</Label><Input value={f.item} onChange={(e) => setF({ ...f, item: e.target.value })} /></div>
              <div><Label>Nº da OS</Label><Input inputMode="numeric" value={f.os} onChange={(e) => setF({ ...f, os: e.target.value })} /></div>
              <div className="grid grid-cols-2 gap-2">
                <div><Label>De</Label><Input type="date" value={f.de} onChange={(e) => setF({ ...f, de: e.target.value })} /></div>
                <div><Label>Até</Label><Input type="date" value={f.ate} onChange={(e) => setF({ ...f, ate: e.target.value })} /></div>
              </div>
              <div className="col-span-2 lg:col-span-4"><Button variant="ghost" size="sm" onClick={() => setF(FILTROS_VAZIOS)}>Limpar filtros</Button></div>
            </CardContent></Card>
          )}

          <div className="space-y-2">
            {filtrados.length === 0 && <Card><CardContent className="p-4 text-sm text-muted-foreground">Nenhum pedido nesta lista.</CardContent></Card>}
            {filtrados.map((p) => {
              const os = numeroOS(p.os_id);
              return (
                <button key={p.id} type="button" onClick={() => setAberto(p.id)} className="block w-full rounded-lg border bg-card p-3 text-left hover:bg-muted/50">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">Pedido nº {p.numero}</span>
                    <StatusPedidoBadge status={p.status} />
                    <PrioridadePedidoBadge prioridade={p.prioridade} />
                    {pedidoAtrasado(p) && <Badge variant="outline" className="text-destructive border-destructive">Atrasado</Badge>}
                  </div>
                  <div className="mt-1 text-sm">
                    {itensDo(p.id).map((i) => `${i.quantidade} ${i.unidade} de ${i.nome}`).join(" · ") || "Sem itens"}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {formatDateTime(p.created_at)} · {pessoa(p.solicitante_id)}{os ? ` · OS #${os}` : ""} · atualizado em {formatDateTime(p.updated_at)}
                  </div>
                </button>
              );
            })}
          </div>
        </>
      )}

      <NovoPedidoDialog open={novo} onClose={() => setNovo(false)} />
      <PedidoDetalheDialog pedidoId={aberto} onClose={() => setAberto(null)} />
      {config && <RegrasPedidosDialog onClose={() => setConfig(false)} />}
    </div>
  );
}

function Filtro({ label, valor, onChange, opcoes }: { label: string; valor: string; onChange: (v: string) => void; opcoes: (readonly [string, string])[] }) {
  return (
    <div>
      <Label>{label}</Label>
      <Select value={valor} onValueChange={onChange}>
        <SelectTrigger><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={TODOS}>Todos</SelectItem>
          {opcoes.map(([id, nome]) => <SelectItem key={id} value={id}>{nome}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}

/* ---------------- A Comprar ---------------- */

function AComprar({ linhas, pedidos, podeReceber, onAbrir }: {
  linhas: PedidoItem[]; pedidos: Pedido[]; podeReceber: boolean; onAbrir: (pedidoId: string) => void;
}) {
  const { data: pessoas = [] } = useQuery(profilesQuery());
  const { data: setores = [] } = useQuery(setoresQuery());
  const { data: ordens = [] } = useQuery(ordensQuery());
  const { data: equipamentos = [] } = useQuery(equipamentosQuery());
  const { data: estoque = [] } = useQuery(estoqueItensQuery());
  const { data: fornecedores = [] } = useQuery(fornecedoresQuery());
  const [marcados, setMarcados] = useState<string[]>([]);
  const [receber, setReceber] = useState<PedidoItem[] | null>(null);
  const [compartilhar, setCompartilhar] = useState(false);

  const selecionados = linhas.filter((l) => marcados.includes(l.id));
  const paraLista = (its: PedidoItem[]) => montarListaCompras(its, pedidos, {
    setor: (id) => setores.find((x) => x.id === id)?.nome,
    os: (id) => ordens.find((o) => o.id === id)?.numero,
  });
  const alternar = (id: string, v: boolean) => setMarcados((m) => (v ? [...m, id] : m.filter((x) => x !== id)));

  return (
    <div className="space-y-3">
      {linhas.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm text-muted-foreground">
            {podeReceber ? "Marque somente o que realmente chegou. O restante continua pendente." : "Marque os itens para compartilhar só uma parte da lista."}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setCompartilhar(true)}>
              <Share2 className="h-4 w-4" /> Compartilhar Lista{selecionados.length > 0 ? ` (${selecionados.length})` : ""}
            </Button>
            {podeReceber && (
              <Button disabled={selecionados.length === 0} onClick={() => setReceber(selecionados)}>
                CONFIRMAR RECEBIMENTO DOS SELECIONADOS{selecionados.length > 0 ? ` (${selecionados.length})` : ""}
              </Button>
            )}
          </div>
        </div>
      )}
      {linhas.length === 0 && <Card><CardContent className="p-4 text-sm text-muted-foreground">Nenhum item aguardando compra.</CardContent></Card>}
      {linhas.map((i) => {
        const p = pedidos.find((x) => x.id === i.pedido_id);
        const st = estoque.find((e) => e.id === i.item_id);
        const forn = fornecedores.find((x) => x.id === (i.fornecedor_id ?? st?.fornecedor_id));
        const os = ordens.find((o) => o.id === p?.os_id);
        const ultimo = i.valor_unitario_compra ?? st?.ultimo_custo ?? null;
        return (
          <div key={i.id} className="rounded-lg border bg-card p-3 text-sm">
            <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3">
              <Checkbox className="mt-1" aria-label={`${podeReceber ? "Recebido" : "Selecionar"}: ${i.nome}`} checked={marcados.includes(i.id)} onCheckedChange={(v) => alternar(i.id, v === true)} />
              <div className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{i.nome}</span>
                  {p && <StatusPedidoBadge status={p.status} />}
                  {p && <PrioridadePedidoBadge prioridade={p.prioridade} />}
                </div>
                <div className="grid gap-x-4 gap-y-1 text-xs grid-cols-2 lg:grid-cols-4">
                  <div>Solicitado: <b>{i.quantidade_a_comprar} {i.unidade}</b></div>
                  <div>Já recebido: <b>{i.quantidade_recebida}</b></div>
                  <div>Pendente: <b>{pendenteCompra(i)}</b></div>
                  <div>Pedido: <b>nº {p?.numero ?? "—"}</b></div>
                  <div>Solicitante: {pessoas.find((x) => x.id === p?.solicitante_id)?.nome ?? "—"}</div>
                  <div>Setor: {setores.find((x) => x.id === p?.setor_id)?.nome ?? "—"}</div>
                  <div>OS: {os ? `#${os.numero}` : "—"}</div>
                  <div>Equipamento: {equipamentos.find((x) => x.id === (i.equipamento_id ?? p?.equipamento_id))?.nome ?? "—"}</div>
                  <div>Fornecedor sugerido: {forn?.nome ?? "—"}</div>
                  <div>Último valor: {ultimo != null ? formatBRL(Number(ultimo)) : "—"}</div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {podeReceber && <Button size="sm" variant="outline" onClick={() => setReceber([i])}>MARCAR COMO RECEBIDO</Button>}
                  <Button size="sm" variant="ghost" onClick={() => onAbrir(i.pedido_id)}>Ver pedido</Button>
                </div>
              </div>
            </div>
          </div>
        );
      })}
      {compartilhar && (
        <CompartilharListaDialog completa={paraLista(linhas)} selecionados={paraLista(selecionados)} onClose={() => setCompartilhar(false)} />
      )}
      {receber && <RecebimentoDialog linhas={receber} pedidos={pedidos} onClose={(ok) => { setReceber(null); if (ok) setMarcados([]); }} />}
    </div>
  );
}

function RecebimentoDialog({ linhas, pedidos, onClose }: { linhas: PedidoItem[]; pedidos: Pedido[]; onClose: (ok: boolean) => void }) {
  const qc = useQueryClient();
  const sessao = useSessaoUsuario();
  const { data: estoque = [] } = useQuery(estoqueItensQuery());
  const { data: fornecedores = [] } = useQuery(fornecedoresQuery());
  const [form, setForm] = useState<Record<string, { quantidade: string; valor: string; fornecedor: string }>>(() =>
    Object.fromEntries(linhas.map((i) => {
      const st = estoque.find((e) => e.id === i.item_id);
      const valor = i.valor_unitario_compra ?? st?.ultimo_custo ?? null;
      return [i.id, { quantidade: String(pendenteCompra(i)), valor: valor != null ? String(valor) : "", fornecedor: i.fornecedor_id ?? st?.fornecedor_id ?? "" }];
    })));
  const [data, setData] = useState(hoje());
  const [nota, setNota] = useState("");
  const [observacao, setObservacao] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  const linha = (id: string) => form[id] ?? { quantidade: "", valor: "", fornecedor: "" };
  const set = (id: string, patch: Partial<{ quantidade: string; valor: string; fornecedor: string }>) =>
    setForm((x) => ({ ...x, [id]: { ...linha(id), ...patch } }));
  const total = linhas.reduce((t, i) => t + numero(linha(i.id).quantidade) * numero(linha(i.id).valor), 0);

  async function confirmar() {
    for (const i of linhas) {
      const q = numero(linha(i.id).quantidade);
      if (q <= 0) return toast.error(`Informe a quantidade recebida de ${i.nome}.`);
      if (q > pendenteCompra(i)) return toast.error(`A quantidade de ${i.nome} é maior que a pendente (${pendenteCompra(i)}).`);
    }
    setBusy(true);
    try {
      const comprovante = arquivo ? await enviarArquivoSolicitacao(arquivo) : "";
      const { error } = await supabase.rpc("receber_itens_pedido_estoque", {
        p_itens: linhas.map((i) => ({
          id: i.id, quantidade: numero(linha(i.id).quantidade),
          valor_unitario: linha(i.id).valor.trim() ? numero(linha(i.id).valor) : "", fornecedor_id: linha(i.id).fornecedor,
        })),
        p_data: data || hoje(), p_nota: nota, p_comprovante: comprovante, p_observacao: observacao,
      });
      if (error) return void showDbError(error);
      await qc.invalidateQueries();
      toast.success("Recebimento registrado. Entrada feita no estoque.");
      onClose(true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível registrar o recebimento.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && !busy && onClose(false)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Confirmar recebimento</DialogTitle></DialogHeader>
        <div className="space-y-3">
          {linhas.map((i) => {
            const l = linha(i.id);
            const p = pedidos.find((x) => x.id === i.pedido_id);
            return (
              <div key={i.id} className="rounded-md border p-3 space-y-2">
                <div className="text-sm font-medium">{i.nome} <span className="text-xs font-normal text-muted-foreground">· pedido nº {p?.numero ?? "—"} · pendente {pendenteCompra(i)} {i.unidade}</span></div>
                <div className="grid gap-2 grid-cols-2 sm:grid-cols-4">
                  <div><Label>Qtd. recebida</Label><Input inputMode="decimal" aria-label={`Quantidade recebida de ${i.nome}`} value={l.quantidade} onChange={(e) => set(i.id, { quantidade: e.target.value })} /></div>
                  <div><Label>Valor unitário</Label><Input inputMode="decimal" value={l.valor} onChange={(e) => set(i.id, { valor: e.target.value })} /></div>
                  <div><Label>Valor total</Label><Input disabled value={formatBRL(numero(l.quantidade) * numero(l.valor))} /></div>
                  <div>
                    <Label>Fornecedor</Label>
                    <Select value={l.fornecedor || NENHUM} onValueChange={(v) => set(i.id, { fornecedor: v === NENHUM ? "" : v })}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NENHUM}>Não informado</SelectItem>
                        {fornecedores.map((x) => <SelectItem key={x.id} value={x.id}>{x.nome}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            );
          })}
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label>Data de recebimento</Label><Input type="date" value={data} onChange={(e) => setData(e.target.value)} /></div>
            <div><Label>Nota ou cupom (número)</Label><Input value={nota} onChange={(e) => setNota(e.target.value)} /></div>
            <div><Label>Comprovante (arquivo)</Label><Input type="file" accept="image/*,application/pdf" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} /></div>
            <div><Label>Recebido por</Label><Input disabled value={sessao.perfil?.nome ?? "—"} /></div>
            <div className="sm:col-span-2"><Label>Observação</Label><Textarea rows={2} value={observacao} onChange={(e) => setObservacao(e.target.value)} /></div>
          </div>
          <div className="text-sm">Total deste recebimento: <b>{formatBRL(total)}</b></div>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => onClose(false)} disabled={busy}>Voltar</Button>
          <Button onClick={confirmar} disabled={busy}>{busy ? "Registrando…" : "Confirmar recebimento"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- Regras (Usuário Mestre) ---------------- */

function RegrasPedidosDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const { data: status = [] } = useQuery(pedidoStatusQuery());
  const { data: exige = true } = useQuery({
    queryKey: ["estoque_config", "pedidos"],
    queryFn: async () => {
      const { data, error } = await supabase.from("estoque_config").select("pedidos_exigem_aprovacao").maybeSingle();
      if (error) throw new Error(error.message);
      return data?.pedidos_exigem_aprovacao ?? true;
    },
  });

  async function salvarExige(v: boolean) {
    const { error } = await supabase.from("estoque_config").update({ pedidos_exigem_aprovacao: v }).eq("id", true);
    if (error) return void showDbError(error);
    await qc.invalidateQueries({ queryKey: ["estoque_config"] });
    toast.success(v ? "Pedidos passam a exigir aprovação." : "Pedidos novos são aprovados automaticamente.");
  }

  async function renomear(codigo: string, nome: string, atual: string) {
    const limpo = nome.trim();
    if (!limpo || limpo === atual) return;
    const { error } = await supabase.from("estoque_pedido_status").update({ nome: limpo }).eq("codigo", codigo);
    if (error) return void showDbError(error);
    await qc.invalidateQueries({ queryKey: ["estoque_pedidos", "status"] });
    toast.success("Nome da situação atualizado.");
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Regras dos pedidos de estoque</DialogTitle></DialogHeader>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-md border p-3">
          <div className="min-w-0">
            <div className="text-sm font-medium">Exigir aprovação do Usuário Mestre</div>
            <div className="text-xs text-muted-foreground">Desligado, os pedidos novos já entram como aprovados.</div>
          </div>
          <Switch aria-label="Exigir aprovação" checked={exige} onCheckedChange={salvarExige} />
        </div>
        <div className="space-y-2">
          <div className="text-sm font-semibold">Nomes das situações</div>
          {status.map((s) => (
            <Input key={`${s.codigo}-${s.nome}`} defaultValue={s.nome} aria-label={`Nome da situação ${s.nome}`}
              onBlur={(e) => renomear(s.codigo, e.target.value, s.nome)} />
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
