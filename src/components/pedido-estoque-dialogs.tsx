import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { showDbError } from "@/lib/db-error";
import { formatBRL, formatDateTime, type OS } from "@/lib/db-types";
import { equipamentosQuery, ordensQuery, profilesQuery, setoresQuery, urgenciasQuery } from "@/lib/queries";
import { useSessaoUsuario } from "@/lib/sessao";
import { UNIDADES_ESTOQUE, disponivel, estoqueCategoriasQuery, estoqueItensQuery, type EstoqueItem } from "@/lib/estoque";
import { abrirArquivoSolicitacao, enviarArquivoSolicitacao } from "@/lib/ferramenta-solicitacoes";
import {
  PEDIDO_STATUS_COR, PRIORIDADES_PEDIDO, PRIORIDADE_PEDIDO_COR, PRIORIDADE_PEDIDO_LABEL, pedidoAberto,
  pedidoHistoricoQuery, pedidoItensQuery, pedidoStatusQuery, pedidosDaOSQuery, pedidosQuery, pendenteCompra,
  pendenteEntrega, prioridadeDaUrgencia, quantidadeAlvo,
  type Pedido, type PedidoItem, type PedidoStatus, type PrioridadePedido,
} from "@/lib/estoque-pedidos";
import { AlertTriangle, PackagePlus, Plus, Trash2 } from "lucide-react";

const NOVO = "__novo";
const NENHUM = "__nenhum";
export const numero = (v: string) => {
  const n = Number(v.trim().replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};
const agoraLocal = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

export function usePapeisPedido() {
  const s = useSessaoUsuario();
  const gestao = s.mestre || s.roles.includes("admin") || s.roles.includes("gestor");
  return { mestre: s.mestre, gestao, meuId: s.perfil?.id ?? null };
}

export function useNomeStatus() {
  const { data: lista = [] } = useQuery(pedidoStatusQuery());
  return (codigo: string) => lista.find((s) => s.codigo === codigo)?.nome ?? codigo;
}

export function StatusPedidoBadge({ status }: { status: string }) {
  const nome = useNomeStatus();
  return <Badge variant="outline" className={PEDIDO_STATUS_COR[status as PedidoStatus] ?? ""}>{nome(status)}</Badge>;
}

export function PrioridadePedidoBadge({ prioridade }: { prioridade: string }) {
  if (prioridade === "normal") return null;
  const p = prioridade as PrioridadePedido;
  return <Badge variant="outline" className={PRIORIDADE_PEDIDO_COR[p] ?? ""}>{PRIORIDADE_PEDIDO_LABEL[p] ?? prioridade}</Badge>;
}

/* ---------------- Novo pedido ---------------- */

interface Linha {
  key: number; item_id: string; nome: string; descricao: string; categoria_id: string; quantidade: string;
  unidade: string; motivo: string; observacao: string; referencia: string; foto: File | null; equipamento_id: string;
}
const linhaVazia = (key: number): Linha => ({
  key, item_id: "", nome: "", descricao: "", categoria_id: "", quantidade: "1", unidade: "un", motivo: "",
  observacao: "", referencia: "", foto: null, equipamento_id: "",
});

export function NovoPedidoDialog({ open, onClose, os }: { open: boolean; onClose: () => void; os?: OS | null }) {
  const qc = useQueryClient();
  const sessao = useSessaoUsuario();
  const { data: setores = [] } = useQuery(setoresQuery());
  const { data: ordens = [] } = useQuery(ordensQuery());
  const { data: equipamentos = [] } = useQuery(equipamentosQuery());
  const { data: urgencias = [] } = useQuery(urgenciasQuery());
  const { data: estoque = [] } = useQuery(estoqueItensQuery());
  const { data: categorias = [] } = useQuery(estoqueCategoriasQuery());

  const [setorId, setSetorId] = useState("");
  const [osId, setOsId] = useState("");
  const [equipId, setEquipId] = useState("");
  const [prioridade, setPrioridade] = useState<PrioridadePedido>("normal");
  const [observacao, setObservacao] = useState("");
  const [linhas, setLinhas] = useState<Linha[]>([linhaVazia(1)]);
  const [saving, setSaving] = useState(false);

  const prioridadeDaOS = (o: OS | null | undefined) =>
    prioridadeDaUrgencia(urgencias.find((u) => u.id === o?.urgencia_id)?.nome);

  useEffect(() => {
    if (!open) return;
    setLinhas([linhaVazia(1)]);
    setObservacao("");
    setOsId(os?.id ?? "");
    setEquipId(os?.equipamento_id ?? "");
    setSetorId(os?.setor_id ?? "");
    setPrioridade(os ? prioridadeDaOS(os) : "normal");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, os?.id, urgencias.length]);

  function escolherOS(id: string) {
    const o = ordens.find((x) => x.id === id);
    setOsId(o?.id ?? "");
    if (!o) return;
    if (o.equipamento_id) setEquipId(o.equipamento_id);
    if (o.setor_id) setSetorId(o.setor_id);
    const herdada = prioridadeDaOS(o);
    if (herdada !== "normal") setPrioridade(herdada);
  }

  const setLinha = (key: number, patch: Partial<Linha>) =>
    setLinhas((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  function escolherItem(key: number, valor: string) {
    const it = estoque.find((e) => e.id === valor);
    setLinha(key, { item_id: valor, unidade: it?.unidade ?? "un", nome: it?.nome ?? "" });
  }

  async function salvar() {
    for (const l of linhas) {
      if (!l.item_id) return toast.error("Escolha o item de cada linha.");
      if (l.item_id === NOVO && !l.nome.trim()) return toast.error("Informe o nome do item não cadastrado.");
      if (numero(l.quantidade) <= 0) return toast.error("Informe a quantidade de cada item.");
      if (!l.motivo.trim()) return toast.error("Informe o motivo de cada item.");
    }
    setSaving(true);
    try {
      const itens = [];
      for (const l of linhas) {
        const novo = l.item_id === NOVO;
        itens.push({
          item_id: novo ? "" : l.item_id, nome: l.nome, descricao: l.descricao, categoria_id: l.categoria_id,
          quantidade: numero(l.quantidade), unidade: l.unidade, motivo: l.motivo, observacao: l.observacao,
          referencia: l.referencia, equipamento_id: l.equipamento_id,
          foto_path: novo && l.foto ? await enviarArquivoSolicitacao(l.foto) : "",
        });
      }
      const { error } = await supabase.rpc("criar_pedido_estoque", {
        p_pedido: { setor_id: setorId, os_id: osId, equipamento_id: equipId, prioridade, observacao },
        p_itens: itens,
      });
      if (error) return void showDbError(error);
      await qc.invalidateQueries();
      toast.success("Pedido de estoque criado.");
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar o pedido.");
    } finally {
      setSaving(false);
    }
  }

  const osAbertas = ordens.filter((o) => !o.concluida_em || o.id === osId);

  return (
    <Dialog open={open} onOpenChange={(v) => !v && !saving && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader><DialogTitle>Novo pedido de estoque</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2 rounded-md bg-muted px-3 py-2 text-sm">
            Solicitante: <b>{sessao.perfil?.nome ?? "—"}</b> · número, data e hora são registrados automaticamente.
          </div>
          <div>
            <Label>Ordem de Serviço</Label>
            <Select value={osId || NENHUM} onValueChange={(v) => escolherOS(v === NENHUM ? "" : v)} disabled={!!os}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NENHUM}>Sem OS</SelectItem>
                {osAbertas.map((o) => <SelectItem key={o.id} value={o.id}>#{o.numero} — {o.titulo}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Prioridade</Label>
            <Select value={prioridade} onValueChange={(v) => setPrioridade(v as PrioridadePedido)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {PRIORIDADES_PEDIDO.map((p) => <SelectItem key={p} value={p}>{PRIORIDADE_PEDIDO_LABEL[p]}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Setor</Label>
            <Select value={setorId || NENHUM} onValueChange={(v) => setSetorId(v === NENHUM ? "" : v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NENHUM}>Não informado</SelectItem>
                {setores.filter((s) => s.ativo || s.id === setorId).map((s) => <SelectItem key={s.id} value={s.id}>{s.nome}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Equipamento</Label>
            <Select value={equipId || NENHUM} onValueChange={(v) => setEquipId(v === NENHUM ? "" : v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NENHUM}>Não informado</SelectItem>
                {equipamentos.map((e) => <SelectItem key={e.id} value={e.id}>{e.nome}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="sm:col-span-2">
            <Label>Observação geral</Label>
            <Textarea rows={2} value={observacao} onChange={(e) => setObservacao(e.target.value)} />
          </div>
        </div>

        <div className="space-y-3">
          <div className="text-sm font-semibold">Itens do pedido</div>
          {linhas.map((l, idx) => {
            const it = estoque.find((e) => e.id === l.item_id);
            const novo = l.item_id === NOVO;
            return (
              <div key={l.key} className="rounded-md border p-3 space-y-3">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
                  <div className="min-w-0">
                    <Label>Item {idx + 1}</Label>
                    <Select value={l.item_id || NENHUM} onValueChange={(v) => escolherItem(l.key, v === NENHUM ? "" : v)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NENHUM}>Escolha o item…</SelectItem>
                        <SelectItem value={NOVO}>ITEM NÃO CADASTRADO</SelectItem>
                        {estoque.filter((e) => e.ativo).map((e) => (
                          <SelectItem key={e.id} value={e.id}>{e.nome}{e.codigo ? ` (${e.codigo})` : ""}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <Button variant="ghost" size="icon" aria-label="Remover item" disabled={linhas.length === 1}
                    onClick={() => setLinhas((ls) => ls.filter((x) => x.key !== l.key))}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>

                {it && <InfoEstoque item={it} pedir={numero(l.quantidade)} />}

                {novo && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div><Label>Nome</Label><Input value={l.nome} onChange={(e) => setLinha(l.key, { nome: e.target.value })} /></div>
                    <div>
                      <Label>Categoria</Label>
                      <Select value={l.categoria_id || NENHUM} onValueChange={(v) => setLinha(l.key, { categoria_id: v === NENHUM ? "" : v })}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NENHUM}>Não informada</SelectItem>
                          {categorias.filter((c) => c.ativo).map((c) => <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="sm:col-span-2"><Label>Descrição</Label><Input value={l.descricao} onChange={(e) => setLinha(l.key, { descricao: e.target.value })} /></div>
                    <div><Label>Referência (link, marca ou modelo)</Label><Input value={l.referencia} onChange={(e) => setLinha(l.key, { referencia: e.target.value })} /></div>
                    <div><Label>Foto</Label><Input type="file" accept="image/*" onChange={(e) => setLinha(l.key, { foto: e.target.files?.[0] ?? null })} /></div>
                    <div className="sm:col-span-2">
                      <Label>Equipamento onde será utilizado</Label>
                      <Select value={l.equipamento_id || NENHUM} onValueChange={(v) => setLinha(l.key, { equipamento_id: v === NENHUM ? "" : v })}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NENHUM}>O mesmo do pedido</SelectItem>
                          {equipamentos.map((e) => <SelectItem key={e.id} value={e.id}>{e.nome}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}

                <div className="grid gap-3 grid-cols-2 sm:grid-cols-4">
                  <div><Label>Quantidade</Label><Input inputMode="decimal" value={l.quantidade} onChange={(e) => setLinha(l.key, { quantidade: e.target.value })} /></div>
                  <div>
                    <Label>Unidade</Label>
                    {novo ? (
                      <Select value={l.unidade} onValueChange={(v) => setLinha(l.key, { unidade: v })}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>{UNIDADES_ESTOQUE.map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}</SelectContent>
                      </Select>
                    ) : <Input value={l.unidade} disabled />}
                  </div>
                  <div className="col-span-2"><Label>Motivo da solicitação</Label><Input value={l.motivo} onChange={(e) => setLinha(l.key, { motivo: e.target.value })} /></div>
                  <div className="col-span-2 sm:col-span-4"><Label>Observação</Label><Input value={l.observacao} onChange={(e) => setLinha(l.key, { observacao: e.target.value })} /></div>
                </div>
              </div>
            );
          })}
          <Button variant="outline" onClick={() => setLinhas((ls) => [...ls, linhaVazia(Math.max(...ls.map((x) => x.key)) + 1)])}>
            <Plus className="mr-2 h-4 w-4" /> Adicionar item
          </Button>
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>Fechar</Button>
          <Button onClick={salvar} disabled={saving}>{saving ? "Enviando…" : "Enviar pedido"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function InfoEstoque({ item, pedir }: { item: EstoqueItem; pedir: number }) {
  const disp = disponivel(item);
  const dados: [string, string][] = [
    ["Saldo atual", `${item.quantidade} ${item.unidade}`],
    ["Reservado", String(item.quantidade_reservada)],
    ["Disponível", String(disp)],
    ["Estoque mínimo", String(item.estoque_minimo)],
    ["Localização", item.localizacao ?? "—"],
    ["Último custo", item.ultimo_custo != null ? formatBRL(Number(item.ultimo_custo)) : "—"],
    ["Custo médio", Number(item.custo_medio) > 0 ? formatBRL(Number(item.custo_medio)) : "—"],
  ];
  return (
    <div className="rounded-md bg-muted p-3 text-xs">
      <div className="grid gap-x-4 gap-y-1 grid-cols-2 sm:grid-cols-4">
        {dados.map(([k, v]) => <div key={k}><span className="text-muted-foreground">{k}:</span> <b>{v}</b></div>)}
      </div>
      {pedir > disp && (
        <div className="mt-2 flex items-center gap-1 font-semibold text-destructive">
          <AlertTriangle className="h-3.5 w-3.5" /> ESTOQUE INSUFICIENTE — Solicitado: {pedir} · Disponível: {Math.max(0, disp)}
        </div>
      )}
    </div>
  );
}

/* ---------------- Detalhe do pedido ---------------- */

type Decisao = "aprovar" | "aprovar_parcial" | "rejeitar";

export function PedidoDetalheDialog({ pedidoId, onClose }: { pedidoId: string | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { mestre, gestao, meuId } = usePapeisPedido();
  const { data: pedidos = [] } = useQuery(pedidosQuery());
  const { data: todosItens = [] } = useQuery(pedidoItensQuery());
  const { data: estoque = [] } = useQuery(estoqueItensQuery());
  const { data: pessoas = [] } = useQuery(profilesQuery());
  const { data: setores = [] } = useQuery(setoresQuery());
  const { data: ordens = [] } = useQuery(ordensQuery());
  const { data: equipamentos = [] } = useQuery(equipamentosQuery());
  const { data: historico = [] } = useQuery({ ...pedidoHistoricoQuery(pedidoId ?? ""), enabled: !!pedidoId });
  const nomeStatus = useNomeStatus();

  const [busy, setBusy] = useState(false);
  const [decisao, setDecisao] = useState<Decisao | null>(null);
  const [justificativa, setJustificativa] = useState("");
  const [qtds, setQtds] = useState<Record<string, string>>({});
  const [cancelando, setCancelando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [entregar, setEntregar] = useState(false);

  useEffect(() => {
    setDecisao(null); setJustificativa(""); setQtds({}); setCancelando(false); setMotivo(""); setEntregar(false);
  }, [pedidoId]);

  const p = pedidos.find((x) => x.id === pedidoId) ?? null;
  const itens = todosItens.filter((i) => i.pedido_id === pedidoId);
  const pessoa = (id: string | null) => pessoas.find((x) => x.id === id)?.nome ?? "—";
  const os = ordens.find((o) => o.id === p?.os_id);

  async function rodar(acao: () => PromiseLike<{ error: { message: string } | null }>, ok: string): Promise<boolean> {
    setBusy(true);
    try {
      const { error } = await acao();
      if (error) { showDbError(error); return false; }
      await qc.invalidateQueries();
      toast.success(ok);
      return true;
    } finally {
      setBusy(false);
    }
  }

  if (!p) {
    return <Dialog open={!!pedidoId} onOpenChange={(v) => !v && onClose()}><DialogContent><DialogHeader><DialogTitle>Pedido</DialogTitle></DialogHeader><div className="text-sm text-muted-foreground">Carregando…</div></DialogContent></Dialog>;
  }

  const aberto = pedidoAberto(p);
  const emAnalise = p.status === "solicitado" || p.status === "em_analise";
  const atendendo = aberto && !emAnalise && gestao;
  const dono = p.solicitante_id === meuId;
  const temParaEntregar = itens.some((i) => pendenteEntrega(i) > 0 && i.item_id);

  async function confirmarAnalise() {
    if (!decisao || !p) return;
    if (decisao !== "aprovar" && !justificativa.trim()) return toast.error("Informe a justificativa.");
    const quantidades: Record<string, number> = {};
    if (decisao === "aprovar_parcial") for (const i of itens) quantidades[i.id] = numero(qtds[i.id] ?? String(i.quantidade));
    const ok = await rodar(() => supabase.rpc("analisar_pedido_estoque", {
      p_pedido_id: p.id, p_decisao: decisao, p_justificativa: justificativa, p_quantidades: quantidades,
    }), "Análise registrada.");
    if (ok) setDecisao(null);
  }

  const andamento = (status: string, ok: string, m = "") =>
    rodar(() => supabase.rpc("andamento_pedido_estoque", { p_pedido_id: p.id, p_status: status, p_motivo: m }), ok);
  const falta = (itemId: string, opcao: string, ok: string) =>
    rodar(() => supabase.rpc("tratar_falta_item_pedido", { p_item_id: itemId, p_opcao: opcao }), ok);

  return (
    <Dialog open onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            Pedido nº {p.numero} <StatusPedidoBadge status={p.status} /> <PrioridadePedidoBadge prioridade={p.prioridade} />
          </DialogTitle>
        </DialogHeader>

        <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
          <div><span className="text-muted-foreground">Solicitante:</span> {pessoa(p.solicitante_id)}</div>
          <div><span className="text-muted-foreground">Criado em:</span> {formatDateTime(p.created_at)}</div>
          <div><span className="text-muted-foreground">Setor:</span> {setores.find((s) => s.id === p.setor_id)?.nome ?? "—"}</div>
          <div><span className="text-muted-foreground">OS:</span> {os ? `#${os.numero} — ${os.titulo}` : "—"}</div>
          <div><span className="text-muted-foreground">Equipamento:</span> {equipamentos.find((e) => e.id === p.equipamento_id)?.nome ?? "—"}</div>
          <div><span className="text-muted-foreground">Última atualização:</span> {formatDateTime(p.updated_at)}</div>
          {p.observacao && <div className="sm:col-span-2"><span className="text-muted-foreground">Observação:</span> {p.observacao}</div>}
          {p.justificativa && <div className="sm:col-span-2"><span className="text-muted-foreground">Justificativa:</span> {p.justificativa}</div>}
        </dl>

        <div className="space-y-2">
          <div className="text-sm font-semibold">Itens</div>
          {itens.map((i) => {
            const st = estoque.find((e) => e.id === i.item_id);
            const pend = pendenteEntrega(i);
            const reservado = Number(i.quantidade_separada);
            const livre = st ? Math.max(0, disponivel(st)) : 0;
            const emCompra = pendenteCompra(i);
            const possivel = Math.min(pend, reservado + livre);
            const semCobertura = pend - reservado - Math.min(livre, Math.max(0, pend - reservado)) - emCompra;
            return (
              <div key={i.id} className="rounded-md border p-3 text-sm space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 font-medium">
                    {i.nome} {!i.item_id && <Badge variant="outline" className="ml-1">Não cadastrado</Badge>}
                  </div>
                  {pend === 0 && <Badge variant="outline" className="text-emerald-600 border-emerald-600">Atendido</Badge>}
                </div>
                <div className="grid gap-x-4 gap-y-1 text-xs grid-cols-2 sm:grid-cols-3">
                  <div>Solicitado: <b>{i.quantidade} {i.unidade}</b></div>
                  {i.quantidade_aprovada != null && <div>Aprovado: <b>{i.quantidade_aprovada}</b></div>}
                  <div>Reservado: <b>{reservado}</b></div>
                  <div>Entregue: <b>{i.quantidade_entregue}</b></div>
                  <div>Pendente: <b>{pend}</b></div>
                  {Number(i.quantidade_a_comprar) > 0 && <div>Compra: <b>{i.quantidade_recebida}</b> de <b>{i.quantidade_a_comprar}</b> recebidos</div>}
                  {st && <div>Disponível no estoque: <b>{livre}</b></div>}
                </div>
                <div className="text-xs text-muted-foreground">
                  Motivo: {i.motivo}{i.observacao ? ` · ${i.observacao}` : ""}{i.descricao ? ` · ${i.descricao}` : ""}{i.referencia ? ` · Ref.: ${i.referencia}` : ""}
                </div>
                {i.foto_path && (
                  <Button size="sm" variant="link" className="h-auto p-0" onClick={() => abrirArquivoSolicitacao(i.foto_path!).catch(() => toast.error("Não foi possível abrir a foto."))}>Ver foto</Button>
                )}

                {decisao === "aprovar_parcial" && (
                  <div className="flex items-center gap-2">
                    <Label className="shrink-0">Quantidade aprovada</Label>
                    <Input className="w-28" inputMode="decimal" value={qtds[i.id] ?? String(i.quantidade)}
                      onChange={(e) => setQtds((q) => ({ ...q, [i.id]: e.target.value }))} />
                  </div>
                )}

                {atendendo && pend > 0 && semCobertura > 0 && (
                  <div className="rounded-md border border-destructive/40 bg-destructive/5 p-2 space-y-2">
                    <div className="flex items-center gap-1 text-xs font-semibold text-destructive">
                      <AlertTriangle className="h-3.5 w-3.5" /> ESTOQUE INSUFICIENTE — Solicitado: {pend} · Disponível: {possivel}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {possivel > 0 && (
                        <Button size="sm" variant="outline" disabled={busy} onClick={async () => {
                          if (await falta(i.id, "reservar", "Restante enviado para compra.")) setEntregar(true);
                        }}>Entregar {possivel} e comprar {pend - possivel}</Button>
                      )}
                      {possivel > 0 && (
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => falta(i.id, "reservar", "Reservado. Restante enviado para compra.")}>
                          Reservar {possivel} e comprar {pend - possivel}
                        </Button>
                      )}
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => falta(i.id, "comprar_tudo", "Item enviado para A Comprar.")}>
                        Enviar tudo para compra
                      </Button>
                    </div>
                  </div>
                )}
                {mestre && !i.item_id && aberto && (
                  <Button size="sm" variant="outline" disabled={busy}
                    onClick={() => rodar(() => supabase.rpc("cadastrar_item_pedido_no_estoque", { p_item_id: i.id }), "Item cadastrado no Estoque de Manutenção.")}>
                    <PackagePlus className="mr-2 h-4 w-4" /> Cadastrar no estoque
                  </Button>
                )}
              </div>
            );
          })}
        </div>

        {mestre && emAnalise && (
          <div className="rounded-md border p-3 space-y-3">
            <div className="text-sm font-semibold">Aprovação</div>
            <div className="flex flex-wrap gap-2">
              {p.status === "solicitado" && (
                <Button size="sm" variant="ghost" disabled={busy}
                  onClick={() => rodar(() => supabase.rpc("analisar_pedido_estoque", { p_pedido_id: p.id, p_decisao: "em_analise", p_justificativa: "", p_quantidades: {} }), "Pedido em análise.")}>
                  Marcar em análise
                </Button>
              )}
              <Button size="sm" variant={decisao === "aprovar" ? "default" : "outline"} onClick={() => setDecisao("aprovar")}>APROVAR</Button>
              <Button size="sm" variant={decisao === "aprovar_parcial" ? "default" : "outline"} onClick={() => setDecisao("aprovar_parcial")}>APROVAR PARCIALMENTE</Button>
              <Button size="sm" variant={decisao === "rejeitar" ? "destructive" : "outline"} onClick={() => setDecisao("rejeitar")}>REJEITAR</Button>
            </div>
            {decisao && (
              <>
                {decisao === "aprovar_parcial" && <div className="text-xs text-muted-foreground">Ajuste acima a quantidade aprovada de cada item.</div>}
                <div>
                  <Label>Justificativa{decisao === "aprovar" ? " (opcional)" : ""}</Label>
                  <Textarea rows={2} value={justificativa} onChange={(e) => setJustificativa(e.target.value)} />
                </div>
                <Button size="sm" disabled={busy} onClick={confirmarAnalise}>Confirmar</Button>
              </>
            )}
          </div>
        )}

        {atendendo && (
          <div className="flex flex-wrap gap-2">
            {p.status !== "separando_material" && p.status !== "pronto_retirada" && temParaEntregar && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => andamento("separando_material", "Material em separação.")}>SEPARAR MATERIAL</Button>
            )}
            {p.status !== "pronto_retirada" && temParaEntregar && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => andamento("pronto_retirada", "Solicitante avisado: pronto para retirada.")}>PRONTO PARA RETIRADA</Button>
            )}
            {temParaEntregar && <Button size="sm" disabled={busy} onClick={() => setEntregar(true)}>REGISTRAR RETIRADA</Button>}
            {p.status === "aguardando_compra" && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => andamento("comprado", "Compra registrada.")}>Marcar como comprado</Button>
            )}
          </div>
        )}

        {aberto && (dono || gestao) && (
          cancelando ? (
            <div className="rounded-md border p-3 space-y-2">
              <Label>Motivo do cancelamento</Label>
              <Textarea rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
              <div className="text-xs text-muted-foreground">O material reservado volta a ficar disponível no estoque.</div>
              <div className="flex gap-2">
                <Button size="sm" variant="destructive" disabled={busy || !motivo.trim()} onClick={async () => {
                  if (await andamento("cancelado", "Pedido cancelado.", motivo)) setCancelando(false);
                }}>Confirmar cancelamento</Button>
                <Button size="sm" variant="outline" onClick={() => setCancelando(false)}>Voltar</Button>
              </div>
            </div>
          ) : (
            <div><Button size="sm" variant="ghost" className="text-destructive" onClick={() => setCancelando(true)}>Cancelar pedido</Button></div>
          )
        )}

        <div className="space-y-2">
          <div className="text-sm font-semibold">Histórico</div>
          <ol className="space-y-2 border-l pl-4 text-sm">
            {historico.map((h) => (
              <li key={h.id}>
                <div>{h.acao}</div>
                <div className="text-xs text-muted-foreground">
                  {formatDateTime(h.created_at)} · {pessoa(h.usuario_id)}{h.status ? ` · ${nomeStatus(h.status)}` : ""}{h.observacao ? ` · ${h.observacao}` : ""}
                </div>
              </li>
            ))}
          </ol>
        </div>

        {entregar && <EntregaDialog pedido={p} itens={itens} onClose={() => setEntregar(false)} />}
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- Retirada ---------------- */

function EntregaDialog({ pedido, itens, onClose }: { pedido: Pedido; itens: PedidoItem[]; onClose: () => void }) {
  const qc = useQueryClient();
  const sessao = useSessaoUsuario();
  const { data: pessoas = [] } = useQuery(profilesQuery());
  const { data: estoque = [] } = useQuery(estoqueItensQuery());
  const { data: ordens = [] } = useQuery(ordensQuery());
  const entregaveis = itens.filter((i) => i.item_id && pendenteEntrega(i) > 0);
  const maximo = (i: PedidoItem) => {
    const st = estoque.find((e) => e.id === i.item_id);
    return Math.min(pendenteEntrega(i), Number(i.quantidade_separada) + (st ? Math.max(0, disponivel(st)) : 0));
  };
  const [retirou, setRetirou] = useState(pedido.solicitante_id);
  const [quando, setQuando] = useState(agoraLocal());
  const [qtds, setQtds] = useState<Record<string, string>>(() => Object.fromEntries(entregaveis.map((i) => [i.id, String(maximo(i))])));
  const [busy, setBusy] = useState(false);
  const os = ordens.find((o) => o.id === pedido.os_id);

  async function confirmar() {
    const lista = entregaveis.map((i) => ({ id: i.id, quantidade: numero(qtds[i.id] ?? "0") })).filter((x) => x.quantidade > 0);
    if (lista.length === 0) return toast.error("Informe a quantidade entregue.");
    setBusy(true);
    const { error } = await supabase.rpc("entregar_pedido_estoque", {
      p_pedido_id: pedido.id, p_retirado_por: retirou, p_entregue_em: new Date(quando).toISOString(), p_itens: lista,
    });
    setBusy(false);
    if (error) return void showDbError(error);
    await qc.invalidateQueries();
    toast.success("Retirada registrada e baixa feita no estoque.");
    onClose();
  }

  return (
    <Dialog open onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Retirada do pedido nº {pedido.numero}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label>Quem retirou</Label>
            <Select value={retirou} onValueChange={setRetirou}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{pessoas.filter((x) => x.ativo || x.id === retirou).map((x) => <SelectItem key={x.id} value={x.id}>{x.nome}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div><Label>Data e hora</Label><Input type="datetime-local" value={quando} onChange={(e) => setQuando(e.target.value)} /></div>
          <div className="sm:col-span-2 text-sm text-muted-foreground">
            Quem entregou: <b>{sessao.perfil?.nome ?? "—"}</b> · OS relacionada: <b>{os ? `#${os.numero}` : "nenhuma"}</b>
            {os ? " — o custo do material entra automaticamente na OS." : ""}
          </div>
        </div>
        <div className="space-y-2">
          {entregaveis.length === 0 && <div className="text-sm text-muted-foreground">Nenhum item disponível para entrega.</div>}
          {entregaveis.map((i) => (
            <div key={i.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-md border p-2 text-sm">
              <div className="min-w-0">
                <div className="truncate font-medium">{i.nome}</div>
                <div className="text-xs text-muted-foreground">Pendente {pendenteEntrega(i)} {i.unidade} · pode entregar agora {maximo(i)}</div>
              </div>
              <Input className="w-24" inputMode="decimal" aria-label={`Quantidade entregue de ${i.nome}`} value={qtds[i.id] ?? ""}
                onChange={(e) => setQtds((q) => ({ ...q, [i.id]: e.target.value }))} />
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>Voltar</Button>
          <Button onClick={confirmar} disabled={busy}>Confirmar retirada</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- Dentro da OS ---------------- */

export function MateriaisSolicitadosOS({ os }: { os: OS }) {
  const { data } = useQuery(pedidosDaOSQuery(os.id));
  const [novo, setNovo] = useState(false);
  const [aberto, setAberto] = useState<string | null>(null);
  const pedidos = data?.pedidos ?? [];
  const custo = (itemId: string) =>
    (data?.entregas ?? []).filter((e) => e.pedido_item_id === itemId).reduce((t, e) => t + Number(e.valor_total ?? 0), 0);

  return (
    <Card>
      <CardContent className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold">Materiais solicitados</div>
          {!os.concluida_em && <Button size="sm" onClick={() => setNovo(true)}><Plus className="mr-2 h-4 w-4" /> SOLICITAR MATERIAL</Button>}
        </div>
        {pedidos.length === 0 && <div className="text-sm text-muted-foreground">Nenhum material solicitado para esta OS.</div>}
        {pedidos.map((p) => (
          <button key={p.id} type="button" onClick={() => setAberto(p.id)} className="block w-full rounded-md border p-3 text-left text-sm hover:bg-muted/50">
            <div className="flex flex-wrap items-center gap-2 font-medium">Pedido nº {p.numero} <StatusPedidoBadge status={p.status} /></div>
            <div className="mt-2 space-y-1">
              {(data?.itens ?? []).filter((i) => i.pedido_id === p.id).map((i) => (
                <div key={i.id} className="grid grid-cols-2 gap-x-3 text-xs sm:grid-cols-5">
                  <div className="col-span-2 font-medium sm:col-span-1">{i.nome}</div>
                  <div>Solicitado: {quantidadeAlvo(i)} {i.unidade}</div>
                  <div>Entregue: {i.quantidade_entregue}</div>
                  <div>Pendente: {pendenteEntrega(i)}</div>
                  <div>Custo: {formatBRL(custo(i.id))}</div>
                </div>
              ))}
            </div>
          </button>
        ))}
      </CardContent>
      <NovoPedidoDialog open={novo} onClose={() => setNovo(false)} os={os} />
      <PedidoDetalheDialog pedidoId={aberto} onClose={() => setAberto(null)} />
    </Card>
  );
}
