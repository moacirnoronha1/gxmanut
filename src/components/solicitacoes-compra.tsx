import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { showDbError } from "@/lib/db-error";
import { formatBRL, formatDate, formatDateTime } from "@/lib/db-types";
import { setoresQuery, fornecedoresQuery, profilesQuery } from "@/lib/queries";
import { useSessaoUsuario } from "@/lib/sessao";
import {
  DECISAO_LABEL, DECISOES, PRIORIDADE_COR, PRIORIDADE_LABEL, PRIORIDADES, SOLICITACAO_STATUS,
  SOLICITACAO_STATUS_COR, SOLICITACAO_STATUS_LABEL, abrirArquivoSolicitacao, calcularIndicadores,
  enviarArquivoSolicitacao, exigeJustificativa, solicitacaoHistoricoQuery, solicitacoesQuery,
  type Decisao, type Prioridade, type Solicitacao, type SolicitacaoPatch, type SolicitacaoStatus,
} from "@/lib/ferramenta-solicitacoes";

const nn = (v: string) => (v.trim() === "" ? null : v.trim());
const numOuNull = (v: string) => {
  if (v.trim() === "") return null;
  const n = Number(v.replace(/\./g, "").replace(",", "."));
  const m = Number(v.replace(",", "."));
  return Number.isFinite(m) ? m : Number.isFinite(n) ? n : null;
};
const inteiro = (v: string) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const hoje = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const statusLabel = (s: string) => SOLICITACAO_STATUS_LABEL[s as SolicitacaoStatus] ?? s;
const TODOS = "todos";

function usePapeis() {
  const s = useSessaoUsuario();
  const gestao = s.mestre || s.roles.includes("admin") || s.roles.includes("gestor");
  return { mestre: s.mestre, gestao, meuId: s.perfil?.id ?? null };
}

async function abrir(path: string) {
  try { await abrirArquivoSolicitacao(path); } catch { toast.error("Não foi possível abrir o arquivo."); }
}

/* ---------------- Indicadores ---------------- */

export function IndicadoresSolicitacoes() {
  const { data: lista = [] } = useQuery(solicitacoesQuery());
  const i = calcularIndicadores(lista);
  const itens: [string, string][] = [
    ["Solicitações abertas", String(i.abertas)],
    ["Aguardando aprovação", String(i.aguardandoAprovacao)],
    ["Aguardando compra", String(i.aguardandoCompra)],
    ["Aguardando entrega", String(i.aguardandoEntrega)],
    ["Compradas no mês", String(i.compradasNoMes)],
    ["Valor comprado no mês", formatBRL(i.valorCompradoNoMes)],
  ];
  return (
    <div className="grid gap-3 grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
      {itens.map(([label, value]) => (
        <Card key={label}><CardContent className="p-4">
          <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
          <div className="text-xl font-bold">{value}</div>
        </CardContent></Card>
      ))}
    </div>
  );
}

/* ---------------- Formulário (nova / editar) ---------------- */

const FORM_VAZIO = {
  nome: "", categoria: "", quantidade: "1", setor_id: "", motivo: "", finalidade: "",
  prioridade: "normal" as Prioridade, link_produto: "", marca_modelo: "", valor_estimado: "", observacoes: "",
};

export function SolicitacaoFormDialog({
  open, onClose, editar,
}: { open: boolean; onClose: (salvou: boolean) => void; editar?: Solicitacao | null }) {
  const qc = useQueryClient();
  const { data: setores = [] } = useQuery(setoresQuery());
  const [form, setForm] = useState(FORM_VAZIO);
  const [foto, setFoto] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFoto(null);
    setForm(editar ? {
      nome: editar.nome, categoria: editar.categoria ?? "", quantidade: String(editar.quantidade),
      setor_id: editar.setor_id ?? "", motivo: editar.motivo, finalidade: editar.finalidade ?? "",
      prioridade: editar.prioridade as Prioridade, link_produto: editar.link_produto ?? "",
      marca_modelo: editar.marca_modelo ?? "",
      valor_estimado: editar.valor_estimado != null ? String(editar.valor_estimado) : "",
      observacoes: editar.observacoes ?? "",
    } : FORM_VAZIO);
  }, [open, editar]);

  const set = (p: Partial<typeof FORM_VAZIO>) => setForm((f) => ({ ...f, ...p }));

  async function salvar() {
    if (!form.nome.trim()) return toast.error("Informe o nome da ferramenta.");
    if (inteiro(form.quantidade) < 1) return toast.error("Informe a quantidade solicitada.");
    if (!form.setor_id) return toast.error("Selecione o setor que necessita.");
    if (!form.motivo.trim()) return toast.error("Informe o motivo da solicitação.");
    const link = form.link_produto.trim();
    if (link && !/^https?:\/\//i.test(link)) return toast.error("O link do produto deve começar com http:// ou https://");
    setSaving(true);
    try {
      const foto_path = foto ? await enviarArquivoSolicitacao(foto) : (editar?.foto_path ?? null);
      const payload = {
        nome: form.nome.trim().slice(0, 150), categoria: nn(form.categoria), quantidade: inteiro(form.quantidade),
        setor_id: form.setor_id, motivo: form.motivo.trim().slice(0, 1000), finalidade: nn(form.finalidade),
        prioridade: form.prioridade, link_produto: nn(link), marca_modelo: nn(form.marca_modelo),
        valor_estimado: numOuNull(form.valor_estimado), observacoes: nn(form.observacoes), foto_path,
      };
      const { error } = editar
        ? await supabase.from("ferramenta_solicitacoes")
            .update(editar.status === "alteracao_solicitada" ? { ...payload, status: "solicitada" } : payload)
            .eq("id", editar.id)
        : await supabase.from("ferramenta_solicitacoes").insert(payload);
      if (error) { showDbError(error); return; }
      await qc.invalidateQueries({ queryKey: ["ferramenta_solicitacoes"] });
      toast.success(editar ? "Solicitação atualizada." : "Solicitação enviada para aprovação.");
      onClose(true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose(false)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{editar ? `Editar solicitação nº ${editar.numero}` : "Solicitar compra de ferramenta"}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><Label>Nome da ferramenta *</Label><Input value={form.nome} maxLength={150} onChange={(e) => set({ nome: e.target.value })} /></div>
          <div><Label>Categoria</Label><Input value={form.categoria} maxLength={80} onChange={(e) => set({ categoria: e.target.value })} /></div>
          <div><Label>Quantidade solicitada *</Label><Input type="number" min={1} value={form.quantidade} onChange={(e) => set({ quantidade: e.target.value })} /></div>
          <div>
            <Label>Setor que necessita *</Label>
            <Select value={form.setor_id} onValueChange={(v) => set({ setor_id: v })}>
              <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
              <SelectContent>{setores.filter((s) => s.ativo || s.id === form.setor_id).map((s) => <SelectItem key={s.id} value={s.id}>{s.nome}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div>
            <Label>Nível de prioridade *</Label>
            <Select value={form.prioridade} onValueChange={(v) => set({ prioridade: v as Prioridade })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{PRIORIDADES.map((p) => <SelectItem key={p} value={p}>{PRIORIDADE_LABEL[p]}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="sm:col-span-2"><Label>Motivo da solicitação *</Label><Textarea value={form.motivo} maxLength={1000} onChange={(e) => set({ motivo: e.target.value })} /></div>
          <div className="sm:col-span-2"><Label>Finalidade de uso</Label><Textarea value={form.finalidade} maxLength={1000} onChange={(e) => set({ finalidade: e.target.value })} /></div>
          <div><Label>Marca/modelo desejado</Label><Input value={form.marca_modelo} maxLength={150} onChange={(e) => set({ marca_modelo: e.target.value })} /></div>
          <div><Label>Valor estimado (R$)</Label><Input inputMode="decimal" value={form.valor_estimado} onChange={(e) => set({ valor_estimado: e.target.value })} /></div>
          <div className="sm:col-span-2"><Label>Link do produto</Label><Input value={form.link_produto} maxLength={500} placeholder="https://..." onChange={(e) => set({ link_produto: e.target.value })} /></div>
          <div className="sm:col-span-2">
            <Label>Foto ou referência da ferramenta</Label>
            <Input type="file" accept="image/*,application/pdf" onChange={(e) => setFoto(e.target.files?.[0] ?? null)} />
            {editar?.foto_path && !foto && <p className="mt-1 text-xs text-muted-foreground">Já existe uma foto anexada. Escolha outra para substituir.</p>}
          </div>
          <div className="sm:col-span-2"><Label>Observações</Label><Textarea value={form.observacoes} maxLength={1000} onChange={(e) => set({ observacoes: e.target.value })} /></div>
          <div className="sm:col-span-2 flex justify-end">
            <Button onClick={salvar} disabled={saving}>{saving ? "Enviando…" : editar ? "Salvar" : "Enviar solicitação"}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- Lista com filtros ---------------- */

export function SolicitacoesCompraLista() {
  const { data: lista = [], isLoading } = useQuery(solicitacoesQuery());
  const { data: setores = [] } = useQuery(setoresQuery());
  const { data: pessoas = [] } = useQuery(profilesQuery());
  const [fStatus, setFStatus] = useState(TODOS);
  const [fPrioridade, setFPrioridade] = useState(TODOS);
  const [fSolicitante, setFSolicitante] = useState(TODOS);
  const [fSetor, setFSetor] = useState(TODOS);
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [abertaId, setAbertaId] = useState<string | null>(null);

  const nomePessoa = (id: string | null) => {
    const p = id ? pessoas.find((x) => x.id === id) : null;
    return p ? (p.nome_completo || p.nome || p.username || "—") : "—";
  };
  const nomeSetor = (id: string | null) => (id ? (setores.find((s) => s.id === id)?.nome ?? "—") : "—");
  const solicitantes = useMemo(() => [...new Set(lista.map((s) => s.solicitante_id))], [lista]);

  const filtradas = lista.filter((s) => {
    if (fStatus !== TODOS && s.status !== fStatus) return false;
    if (fPrioridade !== TODOS && s.prioridade !== fPrioridade) return false;
    if (fSolicitante !== TODOS && s.solicitante_id !== fSolicitante) return false;
    if (fSetor !== TODOS && s.setor_id !== fSetor) return false;
    const dia = new Date(s.created_at);
    if (de && dia < new Date(`${de}T00:00:00`)) return false;
    if (ate && dia > new Date(`${ate}T23:59:59`)) return false;
    return true;
  });
  const aberta = abertaId ? (lista.find((s) => s.id === abertaId) ?? null) : null;

  return (
    <div className="space-y-3">
      <h2 className="text-lg font-semibold">Solicitações de Compra</h2>
      <div className="grid gap-2 grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
        <Select value={fStatus} onValueChange={setFStatus}>
          <SelectTrigger aria-label="Status"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={TODOS}>Todos os status</SelectItem>
            {SOLICITACAO_STATUS.map((s) => <SelectItem key={s} value={s}>{SOLICITACAO_STATUS_LABEL[s]}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={fPrioridade} onValueChange={setFPrioridade}>
          <SelectTrigger aria-label="Prioridade"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={TODOS}>Todas as prioridades</SelectItem>
            {PRIORIDADES.map((p) => <SelectItem key={p} value={p}>{PRIORIDADE_LABEL[p]}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={fSolicitante} onValueChange={setFSolicitante}>
          <SelectTrigger aria-label="Solicitante"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={TODOS}>Todos os solicitantes</SelectItem>
            {solicitantes.map((id) => <SelectItem key={id} value={id}>{nomePessoa(id)}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={fSetor} onValueChange={setFSetor}>
          <SelectTrigger aria-label="Setor"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={TODOS}>Todos os setores</SelectItem>
            {setores.map((s) => <SelectItem key={s.id} value={s.id}>{s.nome}</SelectItem>)}
          </SelectContent>
        </Select>
        <Input type="date" aria-label="Período: de" value={de} onChange={(e) => setDe(e.target.value)} />
        <Input type="date" aria-label="Período: até" value={ate} onChange={(e) => setAte(e.target.value)} />
      </div>

      {filtradas.length === 0 ? (
        <Card><CardContent className="p-6 text-sm text-muted-foreground">
          {isLoading ? "Carregando…" : lista.length === 0 ? "Nenhuma solicitação de compra registrada." : "Nenhuma solicitação com esses filtros."}
        </CardContent></Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filtradas.map((s) => (
            <Card key={s.id} className="cursor-pointer transition-colors hover:bg-accent/40" onClick={() => setAbertaId(s.id)}>
              <CardContent className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs text-muted-foreground">Nº {s.numero} · {formatDate(s.created_at)}</div>
                    <div className="font-semibold truncate">{s.nome}</div>
                  </div>
                  <Badge variant="outline" className={SOLICITACAO_STATUS_COR[s.status as SolicitacaoStatus]}>{statusLabel(s.status)}</Badge>
                </div>
                <div className="text-xs text-muted-foreground">
                  Qtd. {s.quantidade} · {nomePessoa(s.solicitante_id)} · {nomeSetor(s.setor_id)}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge variant="outline" className={PRIORIDADE_COR[s.prioridade as Prioridade]}>{PRIORIDADE_LABEL[s.prioridade as Prioridade] ?? s.prioridade}</Badge>
                  <span className="text-muted-foreground">Estimado: {s.valor_estimado != null ? formatBRL(Number(s.valor_estimado)) : "—"}</span>
                  <span className="text-muted-foreground">Pago: {s.valor_total != null ? formatBRL(Number(s.valor_total)) : "—"}</span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <DetalheDialog solicitacao={aberta} onClose={() => setAbertaId(null)} nomePessoa={nomePessoa} nomeSetor={nomeSetor} />
    </div>
  );
}

/* ---------------- Detalhe + ações ---------------- */

function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="text-sm break-words">{children || "—"}</div>
    </div>
  );
}

function DetalheDialog({
  solicitacao: s, onClose, nomePessoa, nomeSetor,
}: {
  solicitacao: Solicitacao | null; onClose: () => void;
  nomePessoa: (id: string | null) => string; nomeSetor: (id: string | null) => string;
}) {
  const qc = useQueryClient();
  const { mestre, gestao, meuId } = usePapeis();
  const { data: fornecedores = [] } = useQuery(fornecedoresQuery());
  const { data: historico = [] } = useQuery({ ...solicitacaoHistoricoQuery(s?.id ?? ""), enabled: !!s });
  const [acao, setAcao] = useState<null | "analisar" | "compra" | "recebimento" | "editar" | "cadastrar" | "cancelar">(null);
  const [busy, setBusy] = useState(false);

  if (!s) return null;
  const st = s.status as SolicitacaoStatus;
  const dono = s.solicitante_id === meuId;
  const fornecedor = fornecedores.find((f) => f.id === s.fornecedor_id)?.nome;

  async function atualizar(patches: SolicitacaoPatch[], ok: string) {
    setBusy(true);
    for (const p of patches) {
      const { error } = await supabase.from("ferramenta_solicitacoes").update(p).eq("id", s!.id);
      if (error) { setBusy(false); await qc.invalidateQueries({ queryKey: ["ferramenta_solicitacoes"] }); showDbError(error); return false; }
    }
    setBusy(false);
    await qc.invalidateQueries({ queryKey: ["ferramenta_solicitacoes"] });
    toast.success(ok);
    return true;
  }

  async function cadastrarFerramenta() {
    setBusy(true);
    const qtd = Math.min(Math.max(s!.quantidade_recebida ?? 1, 1), 50);
    const nome = s!.ferramenta_escolhida || s!.nome;
    const linhas = Array.from({ length: qtd }, (_, i) => ({
      nome,
      categoria: s!.categoria,
      marca: s!.marca ?? s!.marca_modelo,
      modelo: s!.modelo,
      numero_serie: qtd === 1 ? s!.numero_serie : null,
      codigo: s!.patrimonio ? (qtd === 1 ? s!.patrimonio : `${s!.patrimonio}-${String(i + 1).padStart(2, "0")}`) : null,
      setor_id: s!.setor_id,
      fornecedor_id: s!.fornecedor_id,
      valor_aquisicao: s!.valor_unitario,
      data_aquisicao: s!.data_compra,
      status: s!.estado_recebimento === "Com avaria" ? "danificada" : "disponivel",
      observacoes: `Cadastrada a partir da solicitação de compra nº ${s!.numero}.`,
    }));
    const { data, error } = await supabase.from("ferramentas").insert(linhas).select("id");
    if (error) { setBusy(false); showDbError(error); return; }
    await qc.invalidateQueries({ queryKey: ["ferramentas"] });
    setAcao(null);
    await atualizar(
      [{ status: "cadastrada", ferramenta_id: data?.[0]?.id ?? null }, { status: "concluida" }],
      qtd === 1 ? "Ferramenta cadastrada e solicitação concluída." : `${qtd} ferramentas cadastradas e solicitação concluída.`,
    );
  }

  return (
    <>
      <Dialog open onOpenChange={(v) => !v && onClose()}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              Solicitação nº {s.numero}
              <Badge variant="outline" className={SOLICITACAO_STATUS_COR[st]}>{statusLabel(st)}</Badge>
            </DialogTitle>
          </DialogHeader>

          <div className="grid gap-3 sm:grid-cols-2">
            <Campo label="Ferramenta">{s.nome}</Campo>
            <Campo label="Categoria">{s.categoria}</Campo>
            <Campo label="Quantidade solicitada">{s.quantidade}</Campo>
            <Campo label="Setor">{nomeSetor(s.setor_id)}</Campo>
            <Campo label="Prioridade">{PRIORIDADE_LABEL[s.prioridade as Prioridade]}</Campo>
            <Campo label="Solicitante">{nomePessoa(s.solicitante_id)} · {formatDateTime(s.created_at)}</Campo>
            <div className="sm:col-span-2"><Campo label="Motivo">{s.motivo}</Campo></div>
            <div className="sm:col-span-2"><Campo label="Finalidade de uso">{s.finalidade}</Campo></div>
            <Campo label="Marca/modelo desejado">{s.marca_modelo}</Campo>
            <Campo label="Valor estimado">{s.valor_estimado != null ? formatBRL(Number(s.valor_estimado)) : null}</Campo>
            <Campo label="Link do produto">
              {s.link_produto && /^https?:\/\//i.test(s.link_produto)
                ? <a className="underline" href={s.link_produto} target="_blank" rel="noopener noreferrer">Abrir link</a> : null}
            </Campo>
            <Campo label="Foto / referência">
              {s.foto_path ? <button type="button" className="underline" onClick={() => abrir(s.foto_path!)}>Ver arquivo</button> : null}
            </Campo>
            <div className="sm:col-span-2"><Campo label="Observações">{s.observacoes}</Campo></div>
          </div>

          {(s.analisado_em || s.justificativa) && (
            <div className="grid gap-3 border-t pt-3 sm:grid-cols-2">
              <Campo label="Análise">{nomePessoa(s.analisado_por)} · {formatDateTime(s.analisado_em)}</Campo>
              <Campo label="Quantidade aprovada">{s.quantidade_aprovada}</Campo>
              <div className="sm:col-span-2"><Campo label="Justificativa">{s.justificativa}</Campo></div>
            </div>
          )}

          {s.data_compra && (
            <div className="grid gap-3 border-t pt-3 sm:grid-cols-2">
              <Campo label="Fornecedor">{fornecedor}</Campo>
              <Campo label="Ferramenta escolhida">{s.ferramenta_escolhida}</Campo>
              <Campo label="Marca / modelo">{[s.marca, s.modelo].filter(Boolean).join(" · ")}</Campo>
              <Campo label="Quantidade comprada">{s.quantidade_comprada}</Campo>
              <Campo label="Valor unitário">{s.valor_unitario != null ? formatBRL(Number(s.valor_unitario)) : null}</Campo>
              <Campo label="Valor total pago">{s.valor_total != null ? formatBRL(Number(s.valor_total)) : null}</Campo>
              <Campo label="Data da compra">{formatDate(s.data_compra)}</Campo>
              <Campo label="Forma de pagamento">{s.forma_pagamento}</Campo>
              <Campo label="Previsão de entrega">{s.previsao_entrega ? formatDate(s.previsao_entrega) : null}</Campo>
              <Campo label="Comprovante">
                {s.comprovante_path ? <button type="button" className="underline" onClick={() => abrir(s.comprovante_path!)}>Ver comprovante</button> : null}
              </Campo>
              <div className="sm:col-span-2"><Campo label="Observações da compra">{s.compra_observacoes}</Campo></div>
            </div>
          )}

          {s.data_recebimento && (
            <div className="grid gap-3 border-t pt-3 sm:grid-cols-2">
              <Campo label="Quantidade recebida">{s.quantidade_recebida}</Campo>
              <Campo label="Data do recebimento">{formatDate(s.data_recebimento)}</Campo>
              <Campo label="Estado da ferramenta">{s.estado_recebimento}</Campo>
              <Campo label="Responsável pelo recebimento">{nomePessoa(s.recebido_por)}</Campo>
              <Campo label="Número de série">{s.numero_serie}</Campo>
              <Campo label="Patrimônio / código interno">{s.patrimonio}</Campo>
              <Campo label="Foto do recebimento">
                {s.foto_recebimento_path ? <button type="button" className="underline" onClick={() => abrir(s.foto_recebimento_path!)}>Ver foto</button> : null}
              </Campo>
            </div>
          )}

          <div className="border-t pt-3">
            <div className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">Histórico</div>
            <ol className="space-y-1 text-sm">
              {historico.map((h) => (
                <li key={h.id} className="flex flex-wrap justify-between gap-x-3">
                  <span><span className="font-medium">{statusLabel(h.status)}</span>{h.descricao ? ` — ${h.descricao}` : ""}</span>
                  <span className="text-xs text-muted-foreground">{nomePessoa(h.usuario_id)} · {formatDateTime(h.created_at)}</span>
                </li>
              ))}
            </ol>
          </div>

          <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
            {mestre && st === "solicitada" && (
              <Button variant="outline" disabled={busy} onClick={() => atualizar([{ status: "em_analise" }], "Solicitação em análise.")}>Iniciar análise</Button>
            )}
            {mestre && (st === "solicitada" || st === "em_analise") && <Button disabled={busy} onClick={() => setAcao("analisar")}>Analisar</Button>}
            {gestao && (st === "aprovada" || st === "aguardando_compra") && <Button disabled={busy} onClick={() => setAcao("compra")}>Registrar compra</Button>}
            {(st === "compra_realizada" || st === "aguardando_entrega") && <Button disabled={busy} onClick={() => setAcao("recebimento")}>REGISTRAR RECEBIMENTO</Button>}
            {st === "recebida" && (
              <>
                <Button variant="outline" disabled={busy} onClick={() => atualizar([{ status: "concluida" }], "Solicitação concluída.")}>Concluir sem cadastrar</Button>
                <Button disabled={busy} onClick={() => setAcao("cadastrar")}>Cadastrar ferramenta</Button>
              </>
            )}
            {(dono || gestao) && (st === "solicitada" || st === "alteracao_solicitada") && (
              <Button variant="outline" disabled={busy} onClick={() => setAcao("editar")}>{st === "alteracao_solicitada" ? "Alterar e reenviar" : "Editar"}</Button>
            )}
            {((dono && ["solicitada", "em_analise", "alteracao_solicitada"].includes(st)) ||
              (mestre && !["concluida", "cancelada", "rejeitada"].includes(st))) && (
              <Button variant="ghost" disabled={busy} onClick={() => setAcao("cancelar")}>Cancelar solicitação</Button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <SolicitacaoFormDialog open={acao === "editar"} editar={s} onClose={() => setAcao(null)} />
      <AnalisarDialog open={acao === "analisar"} s={s} busy={busy} onClose={() => setAcao(null)}
        onConfirmar={async (d, qtd, just) => {
          const ok =
            d === "rejeitar" ? await atualizar([{ status: "rejeitada", justificativa: just }], "Solicitação rejeitada.")
            : d === "solicitar_alteracao" ? await atualizar([{ status: "alteracao_solicitada", justificativa: just }], "Alteração solicitada.")
            : await atualizar([{ status: "aprovada", quantidade_aprovada: qtd, justificativa: just || null }, { status: "aguardando_compra" }], "Solicitação aprovada.");
          if (ok) setAcao(null);
        }} />
      <CompraDialog open={acao === "compra"} s={s} busy={busy} onClose={() => setAcao(null)}
        onConfirmar={async (p) => { if (await atualizar([{ ...p, status: "compra_realizada" }, { status: "aguardando_entrega" }], "Compra registrada.")) setAcao(null); }} />
      <RecebimentoDialog open={acao === "recebimento"} s={s} busy={busy} meuId={meuId} onClose={() => setAcao(null)}
        onConfirmar={async (p) => { if (await atualizar([{ ...p, status: "recebida" }], "Recebimento registrado.")) setAcao("cadastrar"); }} />

      <AlertDialog open={acao === "cadastrar"} onOpenChange={(v) => !v && setAcao(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Deseja cadastrar automaticamente esta ferramenta no módulo Ferramentas?</AlertDialogTitle>
            <AlertDialogDescription>O cadastro aproveita os dados da solicitação, da compra e do recebimento. Nada precisa ser digitado novamente.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy} onClick={() => { setAcao(null); void atualizar([{ status: "concluida" }], "Solicitação concluída sem cadastro."); }}>Não</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={(e) => { e.preventDefault(); void cadastrarFerramenta(); }}>Sim, cadastrar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={acao === "cancelar"} onOpenChange={(v) => !v && setAcao(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancelar a solicitação nº {s.numero}?</AlertDialogTitle>
            <AlertDialogDescription>A solicitação será encerrada e não poderá ser retomada.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setAcao(null); void atualizar([{ status: "cancelada" }], "Solicitação cancelada."); }}>Cancelar solicitação</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function AnalisarDialog({
  open, s, busy, onClose, onConfirmar,
}: { open: boolean; s: Solicitacao; busy: boolean; onClose: () => void; onConfirmar: (d: Decisao, qtd: number, just: string) => void }) {
  const [decisao, setDecisao] = useState<Decisao>("aprovar");
  const [qtd, setQtd] = useState("1");
  const [just, setJust] = useState("");
  useEffect(() => { if (open) { setDecisao("aprovar"); setQtd(String(Math.max(s.quantidade - 1, 1))); setJust(""); } }, [open, s.quantidade]);

  function confirmar() {
    if (exigeJustificativa(decisao) && !just.trim()) return toast.error("Informe a justificativa.");
    let aprovada = s.quantidade;
    if (decisao === "aprovar_parcial") {
      aprovada = inteiro(qtd);
      if (aprovada < 1 || aprovada >= s.quantidade) return toast.error(`Informe uma quantidade entre 1 e ${s.quantidade - 1}.`);
    }
    onConfirmar(decisao, aprovada, just.trim());
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Analisar solicitação nº {s.numero}</DialogTitle></DialogHeader>
        <div className="grid gap-3">
          <div>
            <Label>Decisão</Label>
            <Select value={decisao} onValueChange={(v) => setDecisao(v as Decisao)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {DECISOES.filter((d) => d !== "aprovar_parcial" || s.quantidade > 1).map((d) => <SelectItem key={d} value={d}>{DECISAO_LABEL[d]}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {decisao === "aprovar_parcial" && (
            <div><Label>Quantidade aprovada (de {s.quantidade})</Label><Input type="number" min={1} max={s.quantidade - 1} value={qtd} onChange={(e) => setQtd(e.target.value)} /></div>
          )}
          <div>
            <Label>Justificativa{exigeJustificativa(decisao) ? " *" : ""}</Label>
            <Textarea value={just} maxLength={1000} onChange={(e) => setJust(e.target.value)} />
          </div>
          <div className="flex justify-end"><Button onClick={confirmar} disabled={busy}>Confirmar</Button></div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CompraDialog({
  open, s, busy, onClose, onConfirmar,
}: { open: boolean; s: Solicitacao; busy: boolean; onClose: () => void; onConfirmar: (p: SolicitacaoPatch) => void }) {
  const { data: fornecedores = [] } = useQuery(fornecedoresQuery());
  const vazio = {
    fornecedor_id: "", ferramenta_escolhida: "", marca: "", modelo: "", quantidade: "1", valor_unitario: "",
    valor_total: "", data_compra: "", forma_pagamento: "", previsao_entrega: "", observacoes: "",
  };
  const [f, setF] = useState(vazio);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    if (!open) return;
    setArquivo(null);
    setF({ ...vazio, ferramenta_escolhida: s.nome, marca: s.marca_modelo ?? "", quantidade: String(s.quantidade_aprovada ?? s.quantidade), data_compra: hoje() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, s.id]);
  const set = (p: Partial<typeof vazio>) => setF((x) => ({ ...x, ...p }));
  const totalSugerido = () => {
    const u = numOuNull(f.valor_unitario);
    return u != null ? (u * inteiro(f.quantidade)).toFixed(2) : "";
  };

  async function confirmar() {
    const qtd = inteiro(f.quantidade);
    const unit = numOuNull(f.valor_unitario);
    if (!f.ferramenta_escolhida.trim()) return toast.error("Informe a ferramenta escolhida.");
    if (qtd < 1) return toast.error("Informe a quantidade comprada.");
    if (unit == null || unit < 0) return toast.error("Informe o valor unitário.");
    if (!f.data_compra) return toast.error("Informe a data da compra.");
    const total = numOuNull(f.valor_total) ?? Number((unit * qtd).toFixed(2));
    setEnviando(true);
    try {
      const comprovante_path = arquivo ? await enviarArquivoSolicitacao(arquivo) : null;
      onConfirmar({
        fornecedor_id: f.fornecedor_id || null, ferramenta_escolhida: f.ferramenta_escolhida.trim(), marca: nn(f.marca),
        modelo: nn(f.modelo), quantidade_comprada: qtd, valor_unitario: unit, valor_total: total, data_compra: f.data_compra,
        forma_pagamento: nn(f.forma_pagamento), previsao_entrega: f.previsao_entrega || null, comprovante_path,
        compra_observacoes: nn(f.observacoes),
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível enviar o comprovante.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Registrar compra — solicitação nº {s.numero}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label>Fornecedor</Label>
            <Select value={f.fornecedor_id} onValueChange={(v) => set({ fornecedor_id: v })}>
              <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
              <SelectContent>{fornecedores.map((x) => <SelectItem key={x.id} value={x.id}>{x.nome}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div><Label>Ferramenta escolhida *</Label><Input value={f.ferramenta_escolhida} maxLength={150} onChange={(e) => set({ ferramenta_escolhida: e.target.value })} /></div>
          <div><Label>Marca</Label><Input value={f.marca} maxLength={80} onChange={(e) => set({ marca: e.target.value })} /></div>
          <div><Label>Modelo</Label><Input value={f.modelo} maxLength={80} onChange={(e) => set({ modelo: e.target.value })} /></div>
          <div><Label>Quantidade comprada *</Label><Input type="number" min={1} value={f.quantidade} onChange={(e) => set({ quantidade: e.target.value })} /></div>
          <div><Label>Valor unitário (R$) *</Label><Input inputMode="decimal" value={f.valor_unitario} onChange={(e) => set({ valor_unitario: e.target.value })} /></div>
          <div><Label>Valor total (R$)</Label><Input inputMode="decimal" value={f.valor_total} placeholder={totalSugerido()} onChange={(e) => set({ valor_total: e.target.value })} /></div>
          <div><Label>Data da compra *</Label><Input type="date" value={f.data_compra} onChange={(e) => set({ data_compra: e.target.value })} /></div>
          <div><Label>Forma de pagamento</Label><Input value={f.forma_pagamento} maxLength={80} placeholder="Pix, cartão, boleto…" onChange={(e) => set({ forma_pagamento: e.target.value })} /></div>
          <div><Label>Previsão de entrega</Label><Input type="date" value={f.previsao_entrega} onChange={(e) => set({ previsao_entrega: e.target.value })} /></div>
          <div className="sm:col-span-2"><Label>Nota, cupom, recibo ou outro comprovante</Label><Input type="file" accept="image/*,application/pdf" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} /></div>
          <div className="sm:col-span-2"><Label>Observações</Label><Textarea value={f.observacoes} maxLength={1000} onChange={(e) => set({ observacoes: e.target.value })} /></div>
          <div className="sm:col-span-2 flex justify-end"><Button onClick={confirmar} disabled={busy || enviando}>Registrar compra</Button></div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const ESTADOS_RECEBIMENTO = ["Nova", "Em bom estado", "Com avaria"];

function RecebimentoDialog({
  open, s, busy, meuId, onClose, onConfirmar,
}: { open: boolean; s: Solicitacao; busy: boolean; meuId: string | null; onClose: () => void; onConfirmar: (p: SolicitacaoPatch) => void }) {
  const { data: pessoas = [] } = useQuery(profilesQuery());
  const vazio = { quantidade: "1", data: "", estado: "Nova", numero_serie: "", patrimonio: "", recebido_por: "" };
  const [f, setF] = useState(vazio);
  const [foto, setFoto] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    if (!open) return;
    setFoto(null);
    setF({ ...vazio, quantidade: String(s.quantidade_comprada ?? s.quantidade), data: hoje(), recebido_por: meuId ?? "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, s.id, meuId]);
  const set = (p: Partial<typeof vazio>) => setF((x) => ({ ...x, ...p }));

  async function confirmar() {
    const qtd = inteiro(f.quantidade);
    if (qtd < 1) return toast.error("Informe a quantidade recebida.");
    if (!f.data) return toast.error("Informe a data do recebimento.");
    if (!f.recebido_por) return toast.error("Selecione o responsável pelo recebimento.");
    setEnviando(true);
    try {
      const foto_recebimento_path = foto ? await enviarArquivoSolicitacao(foto) : null;
      onConfirmar({
        quantidade_recebida: qtd, data_recebimento: f.data, estado_recebimento: f.estado, numero_serie: nn(f.numero_serie),
        patrimonio: nn(f.patrimonio), foto_recebimento_path, recebido_por: f.recebido_por,
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível enviar a foto.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Registrar recebimento — solicitação nº {s.numero}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label>Quantidade recebida *</Label><Input type="number" min={1} value={f.quantidade} onChange={(e) => set({ quantidade: e.target.value })} /></div>
          <div><Label>Data *</Label><Input type="date" value={f.data} onChange={(e) => set({ data: e.target.value })} /></div>
          <div>
            <Label>Estado da ferramenta *</Label>
            <Select value={f.estado} onValueChange={(v) => set({ estado: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{ESTADOS_RECEBIMENTO.map((e) => <SelectItem key={e} value={e}>{e}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div>
            <Label>Responsável pelo recebimento *</Label>
            <Select value={f.recebido_por} onValueChange={(v) => set({ recebido_por: v })}>
              <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
              <SelectContent>{pessoas.map((p) => <SelectItem key={p.id} value={p.id}>{p.nome_completo || p.nome}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div><Label>Número de série</Label><Input value={f.numero_serie} maxLength={80} onChange={(e) => set({ numero_serie: e.target.value })} /></div>
          <div><Label>Patrimônio / código interno</Label><Input value={f.patrimonio} maxLength={80} onChange={(e) => set({ patrimonio: e.target.value })} /></div>
          <div className="sm:col-span-2"><Label>Foto</Label><Input type="file" accept="image/*" capture="environment" onChange={(e) => setFoto(e.target.files?.[0] ?? null)} /></div>
          <div className="sm:col-span-2 flex justify-end"><Button onClick={confirmar} disabled={busy || enviando}>Registrar recebimento</Button></div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
