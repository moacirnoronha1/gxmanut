CREATE TABLE public.ferramenta_solicitacoes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  numero BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
  nome TEXT NOT NULL,
  categoria TEXT,
  quantidade INTEGER NOT NULL DEFAULT 1 CHECK (quantidade > 0),
  setor_id UUID REFERENCES public.setores(id) ON DELETE SET NULL,
  motivo TEXT NOT NULL,
  finalidade TEXT,
  prioridade TEXT NOT NULL DEFAULT 'normal' CHECK (prioridade IN ('normal','urgente','extremamente_urgente')),
  foto_path TEXT,
  link_produto TEXT,
  marca_modelo TEXT,
  valor_estimado NUMERIC(12,2),
  observacoes TEXT,
  solicitante_id UUID NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id),
  status TEXT NOT NULL DEFAULT 'solicitada' CHECK (status IN ('solicitada','em_analise','alteracao_solicitada','aprovada','rejeitada','aguardando_compra','compra_realizada','aguardando_entrega','recebida','cadastrada','concluida','cancelada')),
  quantidade_aprovada INTEGER,
  justificativa TEXT,
  analisado_por UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  analisado_em TIMESTAMPTZ,
  fornecedor_id UUID REFERENCES public.fornecedores(id) ON DELETE SET NULL,
  ferramenta_escolhida TEXT,
  marca TEXT,
  modelo TEXT,
  quantidade_comprada INTEGER,
  valor_unitario NUMERIC(12,2),
  valor_total NUMERIC(12,2),
  data_compra DATE,
  forma_pagamento TEXT,
  previsao_entrega DATE,
  comprovante_path TEXT,
  compra_observacoes TEXT,
  comprado_por UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  quantidade_recebida INTEGER,
  data_recebimento DATE,
  estado_recebimento TEXT,
  numero_serie TEXT,
  patrimonio TEXT,
  foto_recebimento_path TEXT,
  recebido_por UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ferramenta_id UUID REFERENCES public.ferramentas(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.ferramenta_solicitacoes TO authenticated;
GRANT ALL ON public.ferramenta_solicitacoes TO service_role;
ALTER TABLE public.ferramenta_solicitacoes ENABLE ROW LEVEL SECURITY;

CREATE POLICY ferramenta_solicitacoes_read ON public.ferramenta_solicitacoes FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid()) OR private.is_mestre(auth.uid()));
CREATE POLICY ferramenta_solicitacoes_insert ON public.ferramenta_solicitacoes FOR INSERT TO authenticated
  WITH CHECK (solicitante_id = auth.uid() AND status = 'solicitada'
    AND (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid()) OR private.is_mestre(auth.uid())));
CREATE POLICY ferramenta_solicitacoes_update ON public.ferramenta_solicitacoes FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid()) OR private.is_mestre(auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid()) OR private.is_mestre(auth.uid()));
CREATE POLICY ferramenta_solicitacoes_delete ON public.ferramenta_solicitacoes FOR DELETE TO authenticated
  USING (private.is_mestre(auth.uid()));

CREATE TABLE public.ferramenta_solicitacao_historico (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  solicitacao_id UUID NOT NULL REFERENCES public.ferramenta_solicitacoes(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  descricao TEXT,
  usuario_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ferramenta_solicitacao_historico_sol_idx ON public.ferramenta_solicitacao_historico (solicitacao_id, created_at);

GRANT SELECT ON public.ferramenta_solicitacao_historico TO authenticated;
GRANT ALL ON public.ferramenta_solicitacao_historico TO service_role;
ALTER TABLE public.ferramenta_solicitacao_historico ENABLE ROW LEVEL SECURITY;
CREATE POLICY ferramenta_solicitacao_historico_read ON public.ferramenta_solicitacao_historico FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid()) OR private.is_mestre(auth.uid()));

-- Regras de transição (quem pode fazer o quê)
CREATE OR REPLACE FUNCTION private.tg_ferramenta_solicitacao_validar()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  uid UUID := auth.uid();
  mestre BOOLEAN;
  gestao BOOLEAN;
BEGIN
  NEW.updated_at := now();
  IF uid IS NULL THEN RETURN NEW; END IF;
  NEW.solicitante_id := OLD.solicitante_id;
  mestre := private.is_mestre(uid);
  gestao := mestre OR private.is_gestor_or_admin(uid);

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status IN ('concluida','cancelada','rejeitada') THEN
      RAISE EXCEPTION 'Esta solicitação já foi encerrada.';
    END IF;
    IF NEW.status IN ('em_analise','aprovada','rejeitada','alteracao_solicitada') THEN
      IF NOT mestre THEN RAISE EXCEPTION 'Somente o Usuário Mestre pode analisar solicitações de compra.'; END IF;
      IF OLD.status NOT IN ('solicitada','em_analise') THEN RAISE EXCEPTION 'Esta solicitação já foi analisada.'; END IF;
      IF NEW.status IN ('rejeitada','alteracao_solicitada') AND coalesce(btrim(NEW.justificativa),'') = '' THEN
        RAISE EXCEPTION 'Informe a justificativa.';
      END IF;
      IF NEW.status <> 'em_analise' THEN
        NEW.analisado_por := uid; NEW.analisado_em := now();
      END IF;
    ELSIF NEW.status = 'aguardando_compra' THEN
      IF NOT gestao OR OLD.status <> 'aprovada' THEN RAISE EXCEPTION 'A solicitação precisa ser aprovada antes da compra.'; END IF;
    ELSIF NEW.status = 'compra_realizada' THEN
      IF NOT gestao THEN RAISE EXCEPTION 'Você não tem permissão para registrar a compra.'; END IF;
      IF OLD.status NOT IN ('aprovada','aguardando_compra') THEN RAISE EXCEPTION 'A solicitação precisa ser aprovada antes da compra.'; END IF;
      NEW.comprado_por := uid;
    ELSIF NEW.status = 'aguardando_entrega' THEN
      IF NOT gestao OR OLD.status <> 'compra_realizada' THEN RAISE EXCEPTION 'Registre a compra primeiro.'; END IF;
    ELSIF NEW.status = 'recebida' THEN
      IF OLD.status NOT IN ('compra_realizada','aguardando_entrega') THEN RAISE EXCEPTION 'Registre a compra antes do recebimento.'; END IF;
    ELSIF NEW.status = 'cadastrada' THEN
      IF OLD.status <> 'recebida' THEN RAISE EXCEPTION 'Registre o recebimento primeiro.'; END IF;
    ELSIF NEW.status = 'concluida' THEN
      IF OLD.status NOT IN ('recebida','cadastrada') THEN RAISE EXCEPTION 'Registre o recebimento primeiro.'; END IF;
    ELSIF NEW.status = 'cancelada' THEN
      IF NOT mestre AND NOT (OLD.solicitante_id = uid AND OLD.status IN ('solicitada','em_analise','alteracao_solicitada')) THEN
        RAISE EXCEPTION 'Você não pode cancelar esta solicitação.';
      END IF;
    ELSIF NEW.status = 'solicitada' THEN
      IF OLD.status <> 'alteracao_solicitada' OR (OLD.solicitante_id <> uid AND NOT mestre) THEN
        RAISE EXCEPTION 'Você não pode reenviar esta solicitação.';
      END IF;
    END IF;
  ELSIF NOT gestao THEN
    IF NOT (OLD.solicitante_id = uid AND OLD.status IN ('solicitada','alteracao_solicitada')) THEN
      RAISE EXCEPTION 'Você não pode alterar esta solicitação.';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER tg_ferramenta_solicitacao_validar BEFORE UPDATE ON public.ferramenta_solicitacoes
  FOR EACH ROW EXECUTE FUNCTION private.tg_ferramenta_solicitacao_validar();

-- Histórico + avisos
CREATE OR REPLACE FUNCTION private.tg_ferramenta_solicitacao_registrar()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  uid UUID := auth.uid();
  quem TEXT;
  titulo TEXT;
  msg TEXT;
  descr TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.ferramenta_solicitacao_historico (solicitacao_id, status, descricao, usuario_id)
    VALUES (NEW.id, NEW.status, 'Solicitação registrada', coalesce(uid, NEW.solicitante_id));
    SELECT coalesce(nullif(nome_completo,''), nullif(nome,''), username, 'Um usuário') INTO quem
      FROM public.profiles WHERE id = NEW.solicitante_id;
    INSERT INTO public.notificacoes (user_id, tipo, prioridade, titulo, mensagem, url)
    SELECT p.id, 'aprovacao', 'normal',
      'Compra de ferramenta nº ' || NEW.numero || ' aguardando aprovação',
      coalesce(quem,'Um usuário') || ' solicitou ' || NEW.quantidade || ' x ' || NEW.nome || '. Motivo: ' || NEW.motivo,
      '/ferramentas'
    FROM public.profiles p WHERE p.is_master = true AND p.id <> NEW.solicitante_id;
    RETURN NEW;
  END IF;

  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;

  descr := CASE NEW.status
    WHEN 'aprovada' THEN CASE WHEN NEW.quantidade_aprovada IS NOT NULL AND NEW.quantidade_aprovada < NEW.quantidade
      THEN 'Aprovada parcialmente: ' || NEW.quantidade_aprovada || ' de ' || NEW.quantidade ELSE 'Aprovada' END
    WHEN 'rejeitada' THEN 'Rejeitada: ' || coalesce(NEW.justificativa,'')
    WHEN 'alteracao_solicitada' THEN 'Alteração solicitada: ' || coalesce(NEW.justificativa,'')
    WHEN 'solicitada' THEN 'Solicitação reenviada após alteração'
    ELSE NULL END;
  INSERT INTO public.ferramenta_solicitacao_historico (solicitacao_id, status, descricao, usuario_id)
  VALUES (NEW.id, NEW.status, descr, uid);

  titulo := CASE NEW.status
    WHEN 'aprovada' THEN 'Compra de ferramenta nº ' || NEW.numero || ' aprovada'
    WHEN 'rejeitada' THEN 'Compra de ferramenta nº ' || NEW.numero || ' rejeitada'
    WHEN 'alteracao_solicitada' THEN 'Compra de ferramenta nº ' || NEW.numero || ' precisa de alteração'
    WHEN 'compra_realizada' THEN 'Compra da ferramenta nº ' || NEW.numero || ' realizada'
    WHEN 'recebida' THEN 'Ferramenta da solicitação nº ' || NEW.numero || ' chegou'
    WHEN 'concluida' THEN 'Solicitação de ferramenta nº ' || NEW.numero || ' concluída'
    ELSE NULL END;
  IF titulo IS NOT NULL AND NEW.solicitante_id IS DISTINCT FROM uid THEN
    msg := NEW.nome || coalesce(' — ' || descr, '');
    INSERT INTO public.notificacoes (user_id, tipo, prioridade, titulo, mensagem, url)
    VALUES (NEW.solicitante_id, 'ferramenta_compra', 'normal', titulo, msg, '/ferramentas');
  END IF;
  IF NEW.status = 'solicitada' THEN
    INSERT INTO public.notificacoes (user_id, tipo, prioridade, titulo, mensagem, url)
    SELECT p.id, 'aprovacao', 'normal',
      'Compra de ferramenta nº ' || NEW.numero || ' reenviada para aprovação', NEW.nome, '/ferramentas'
    FROM public.profiles p WHERE p.is_master = true AND p.id IS DISTINCT FROM uid;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER tg_ferramenta_solicitacao_registrar AFTER INSERT OR UPDATE ON public.ferramenta_solicitacoes
  FOR EACH ROW EXECUTE FUNCTION private.tg_ferramenta_solicitacao_registrar();

REVOKE ALL ON FUNCTION private.tg_ferramenta_solicitacao_validar() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.tg_ferramenta_solicitacao_registrar() FROM PUBLIC, anon, authenticated;