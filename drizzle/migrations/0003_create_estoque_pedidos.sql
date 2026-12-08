ALTER TABLE public.estoque_config ADD COLUMN pedidos_exigem_aprovacao BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE public.estoque_pedido_status (
  codigo TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  ordem INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, UPDATE ON public.estoque_pedido_status TO authenticated;
GRANT ALL ON public.estoque_pedido_status TO service_role;
ALTER TABLE public.estoque_pedido_status ENABLE ROW LEVEL SECURITY;
CREATE POLICY estoque_pedido_status_read ON public.estoque_pedido_status FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid()) OR private.is_mestre(auth.uid()));
CREATE POLICY estoque_pedido_status_update ON public.estoque_pedido_status FOR UPDATE TO authenticated
  USING (private.is_mestre(auth.uid())) WITH CHECK (private.is_mestre(auth.uid()));

INSERT INTO public.estoque_pedido_status (codigo, nome, ordem) VALUES
  ('solicitado','Solicitado',1),('em_analise','Em análise',2),('aprovado','Aprovado',3),
  ('aprovado_parcialmente','Aprovado parcialmente',4),('separando_material','Separando material',5),
  ('pronto_retirada','Pronto para retirada',6),('atendido_parcialmente','Atendido parcialmente',7),
  ('aguardando_compra','Aguardando compra',8),('comprado_parcialmente','Comprado parcialmente',9),
  ('comprado','Comprado',10),('recebido_parcialmente','Recebido parcialmente',11),('recebido','Recebido',12),
  ('entregue','Entregue',13),('concluido','Concluído',14),('rejeitado','Rejeitado',15),('cancelado','Cancelado',16);

CREATE TABLE public.estoque_pedidos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  numero BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
  solicitante_id UUID NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id),
  setor_id UUID REFERENCES public.setores(id) ON DELETE SET NULL,
  os_id UUID REFERENCES public.ordens_servico(id) ON DELETE SET NULL,
  equipamento_id UUID REFERENCES public.equipamentos(id) ON DELETE SET NULL,
  prioridade TEXT NOT NULL DEFAULT 'normal' CHECK (prioridade IN ('normal','urgente','extremamente_urgente')),
  observacao TEXT,
  status TEXT NOT NULL DEFAULT 'solicitado' REFERENCES public.estoque_pedido_status(codigo),
  justificativa TEXT,
  analisado_por UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  analisado_em TIMESTAMPTZ,
  concluido_em TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX estoque_pedidos_solicitante_idx ON public.estoque_pedidos (solicitante_id);
CREATE INDEX estoque_pedidos_os_idx ON public.estoque_pedidos (os_id);
CREATE INDEX estoque_pedidos_status_idx ON public.estoque_pedidos (status);
CREATE INDEX estoque_pedidos_setor_idx ON public.estoque_pedidos (setor_id);
CREATE INDEX estoque_pedidos_equipamento_idx ON public.estoque_pedidos (equipamento_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.estoque_pedidos TO authenticated;
GRANT ALL ON public.estoque_pedidos TO service_role;
ALTER TABLE public.estoque_pedidos ENABLE ROW LEVEL SECURITY;
CREATE POLICY estoque_pedidos_read ON public.estoque_pedidos FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid()) OR private.is_mestre(auth.uid()));
CREATE POLICY estoque_pedidos_insert ON public.estoque_pedidos FOR INSERT TO authenticated
  WITH CHECK (solicitante_id = auth.uid() AND status = 'solicitado'
    AND (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid()) OR private.is_mestre(auth.uid())));
CREATE POLICY estoque_pedidos_update ON public.estoque_pedidos FOR UPDATE TO authenticated
  USING (private.is_gestor_or_admin(auth.uid()) OR solicitante_id = auth.uid())
  WITH CHECK (private.is_gestor_or_admin(auth.uid()) OR solicitante_id = auth.uid());
CREATE POLICY estoque_pedidos_delete ON public.estoque_pedidos FOR DELETE TO authenticated
  USING (private.is_mestre(auth.uid()));

CREATE TABLE public.estoque_pedido_itens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id UUID NOT NULL REFERENCES public.estoque_pedidos(id) ON DELETE CASCADE,
  item_id UUID REFERENCES public.estoque_itens(id) ON DELETE SET NULL,
  nome TEXT NOT NULL,
  descricao TEXT,
  categoria_id UUID REFERENCES public.estoque_categorias(id) ON DELETE SET NULL,
  quantidade NUMERIC NOT NULL CHECK (quantidade > 0),
  unidade TEXT NOT NULL DEFAULT 'un',
  motivo TEXT NOT NULL,
  observacao TEXT,
  foto_path TEXT,
  referencia TEXT,
  equipamento_id UUID REFERENCES public.equipamentos(id) ON DELETE SET NULL,
  quantidade_aprovada NUMERIC,
  quantidade_separada NUMERIC NOT NULL DEFAULT 0,
  quantidade_entregue NUMERIC NOT NULL DEFAULT 0,
  quantidade_a_comprar NUMERIC NOT NULL DEFAULT 0,
  quantidade_recebida NUMERIC NOT NULL DEFAULT 0,
  valor_unitario_compra NUMERIC,
  fornecedor_id UUID REFERENCES public.fornecedores(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX estoque_pedido_itens_pedido_idx ON public.estoque_pedido_itens (pedido_id);
CREATE INDEX estoque_pedido_itens_item_idx ON public.estoque_pedido_itens (item_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.estoque_pedido_itens TO authenticated;
GRANT ALL ON public.estoque_pedido_itens TO service_role;
ALTER TABLE public.estoque_pedido_itens ENABLE ROW LEVEL SECURITY;
CREATE POLICY estoque_pedido_itens_read ON public.estoque_pedido_itens FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid()) OR private.is_mestre(auth.uid()));
CREATE POLICY estoque_pedido_itens_insert ON public.estoque_pedido_itens FOR INSERT TO authenticated
  WITH CHECK (private.is_gestor_or_admin(auth.uid()) OR EXISTS (SELECT 1 FROM public.estoque_pedidos p
    WHERE p.id = pedido_id AND p.solicitante_id = auth.uid() AND p.status = 'solicitado'));
CREATE POLICY estoque_pedido_itens_update ON public.estoque_pedido_itens FOR UPDATE TO authenticated
  USING (private.is_gestor_or_admin(auth.uid()) OR EXISTS (SELECT 1 FROM public.estoque_pedidos p
    WHERE p.id = pedido_id AND p.solicitante_id = auth.uid() AND p.status = 'solicitado'))
  WITH CHECK (private.is_gestor_or_admin(auth.uid()) OR EXISTS (SELECT 1 FROM public.estoque_pedidos p
    WHERE p.id = pedido_id AND p.solicitante_id = auth.uid() AND p.status = 'solicitado'));
CREATE POLICY estoque_pedido_itens_delete ON public.estoque_pedido_itens FOR DELETE TO authenticated
  USING (private.is_mestre(auth.uid()));

CREATE TABLE public.estoque_pedido_entregas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id UUID NOT NULL REFERENCES public.estoque_pedidos(id) ON DELETE CASCADE,
  pedido_item_id UUID NOT NULL REFERENCES public.estoque_pedido_itens(id) ON DELETE CASCADE,
  quantidade NUMERIC NOT NULL CHECK (quantidade > 0),
  retirado_por UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  entregue_por UUID DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE SET NULL,
  entregue_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  os_id UUID REFERENCES public.ordens_servico(id) ON DELETE SET NULL,
  movimentacao_id UUID REFERENCES public.estoque_movimentacoes(id) ON DELETE SET NULL,
  valor_total NUMERIC,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX estoque_pedido_entregas_pedido_idx ON public.estoque_pedido_entregas (pedido_id);
CREATE INDEX estoque_pedido_entregas_item_idx ON public.estoque_pedido_entregas (pedido_item_id);
GRANT SELECT, INSERT ON public.estoque_pedido_entregas TO authenticated;
GRANT ALL ON public.estoque_pedido_entregas TO service_role;
ALTER TABLE public.estoque_pedido_entregas ENABLE ROW LEVEL SECURITY;
CREATE POLICY estoque_pedido_entregas_read ON public.estoque_pedido_entregas FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid()) OR private.is_mestre(auth.uid()));
CREATE POLICY estoque_pedido_entregas_insert ON public.estoque_pedido_entregas FOR INSERT TO authenticated
  WITH CHECK (private.is_gestor_or_admin(auth.uid()) AND entregue_por = auth.uid());

CREATE TABLE public.estoque_pedido_historico (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id UUID NOT NULL REFERENCES public.estoque_pedidos(id) ON DELETE CASCADE,
  status TEXT,
  acao TEXT NOT NULL,
  quantidade NUMERIC,
  observacao TEXT,
  usuario_id UUID DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX estoque_pedido_historico_pedido_idx ON public.estoque_pedido_historico (pedido_id, created_at);
GRANT SELECT, INSERT ON public.estoque_pedido_historico TO authenticated;
GRANT ALL ON public.estoque_pedido_historico TO service_role;
ALTER TABLE public.estoque_pedido_historico ENABLE ROW LEVEL SECURITY;
CREATE POLICY estoque_pedido_historico_read ON public.estoque_pedido_historico FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = auth.uid()) OR private.is_mestre(auth.uid()));
CREATE POLICY estoque_pedido_historico_insert ON public.estoque_pedido_historico FOR INSERT TO authenticated
  WITH CHECK (usuario_id = auth.uid() AND (private.is_gestor_or_admin(auth.uid()) OR EXISTS (
    SELECT 1 FROM public.estoque_pedidos p WHERE p.id = pedido_id AND p.solicitante_id = auth.uid())));

-- Regras de transição
CREATE OR REPLACE FUNCTION private.tg_estoque_pedido_validar()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  uid UUID := auth.uid();
  mestre BOOLEAN;
  gestao BOOLEAN;
  dono BOOLEAN;
  exige BOOLEAN;
  r RECORD;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF uid IS NOT NULL THEN
      NEW.status := 'solicitado';
      NEW.solicitante_id := uid;
    END IF;
    RETURN NEW;
  END IF;

  NEW.updated_at := now();
  IF uid IS NULL THEN RETURN NEW; END IF;
  NEW.solicitante_id := OLD.solicitante_id;
  mestre := private.is_mestre(uid);
  gestao := mestre OR private.is_gestor_or_admin(uid);
  dono := OLD.solicitante_id = uid;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status IN ('concluido','cancelado','rejeitado') THEN
      RAISE EXCEPTION 'Este pedido já foi encerrado.';
    END IF;
    IF NEW.status IN ('em_analise','aprovado','aprovado_parcialmente','rejeitado') THEN
      IF OLD.status NOT IN ('solicitado','em_analise') THEN RAISE EXCEPTION 'Este pedido já foi analisado.'; END IF;
      SELECT pedidos_exigem_aprovacao INTO exige FROM public.estoque_config WHERE id;
      IF NOT mestre AND NOT (NEW.status = 'aprovado' AND OLD.status = 'solicitado' AND dono AND NOT coalesce(exige, true)) THEN
        RAISE EXCEPTION 'Somente o Usuário Mestre pode analisar pedidos de estoque.';
      END IF;
      IF NEW.status IN ('aprovado_parcialmente','rejeitado') AND coalesce(btrim(NEW.justificativa),'') = '' THEN
        RAISE EXCEPTION 'Informe a justificativa.';
      END IF;
      IF mestre AND NEW.status <> 'em_analise' THEN
        NEW.analisado_por := uid; NEW.analisado_em := now();
      END IF;
    ELSIF NEW.status = 'cancelado' THEN
      IF NOT gestao AND NOT dono THEN RAISE EXCEPTION 'Você não pode cancelar este pedido.'; END IF;
      IF coalesce(btrim(NEW.justificativa),'') = '' THEN RAISE EXCEPTION 'Informe o motivo do cancelamento.'; END IF;
      FOR r IN SELECT id, item_id, quantidade_separada FROM public.estoque_pedido_itens
               WHERE pedido_id = OLD.id AND quantidade_separada > 0 AND item_id IS NOT NULL LOOP
        INSERT INTO public.estoque_movimentacoes (item_id, tipo, quantidade, motivo, os_id, usuario_id)
        VALUES (r.item_id, 'cancelamento_reserva', r.quantidade_separada,
                'Pedido nº ' || OLD.numero || ' cancelado', OLD.os_id, uid);
      END LOOP;
      UPDATE public.estoque_pedido_itens SET quantidade_separada = 0 WHERE pedido_id = OLD.id AND quantidade_separada > 0;
    ELSE
      IF NOT gestao THEN RAISE EXCEPTION 'Você não tem permissão para atender pedidos de estoque.'; END IF;
      IF OLD.status IN ('solicitado','em_analise') THEN RAISE EXCEPTION 'O pedido precisa ser aprovado primeiro.'; END IF;
      IF NEW.status = 'concluido' THEN
        IF EXISTS (SELECT 1 FROM public.estoque_pedido_itens i WHERE i.pedido_id = OLD.id
                   AND coalesce(i.quantidade_aprovada, i.quantidade) > i.quantidade_entregue) THEN
          RAISE EXCEPTION 'O pedido só pode ser concluído quando todos os itens estiverem atendidos.';
        END IF;
        NEW.concluido_em := now();
      END IF;
    END IF;
  ELSIF NOT gestao AND NOT (dono AND OLD.status = 'solicitado') THEN
    RAISE EXCEPTION 'Você não pode alterar este pedido.';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER tg_estoque_pedido_validar BEFORE INSERT OR UPDATE ON public.estoque_pedidos
  FOR EACH ROW EXECUTE FUNCTION private.tg_estoque_pedido_validar();

-- Histórico + avisos
CREATE OR REPLACE FUNCTION private.tg_estoque_pedido_registrar()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  uid UUID := auth.uid();
  quem TEXT;
  exige BOOLEAN;
  nome_status TEXT;
  titulo TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.estoque_pedido_historico (pedido_id, status, acao, observacao, usuario_id)
    VALUES (NEW.id, NEW.status, 'Pedido criado', NEW.observacao, coalesce(uid, NEW.solicitante_id));
    SELECT coalesce(nullif(nome_completo,''), nullif(nome,''), username, 'Um usuário') INTO quem
      FROM public.profiles WHERE id = NEW.solicitante_id;
    SELECT pedidos_exigem_aprovacao INTO exige FROM public.estoque_config WHERE id;
    INSERT INTO public.notificacoes (user_id, tipo, prioridade, titulo, mensagem, url)
    SELECT p.id, CASE WHEN coalesce(exige, true) THEN 'aprovacao' ELSE 'pedido_estoque' END, 'normal',
      'Pedido de estoque nº ' || NEW.numero || CASE WHEN coalesce(exige, true) THEN ' aguardando aprovação' ELSE ' criado' END,
      coalesce(quem,'Um usuário') || ' solicitou material do estoque.', '/estoque?aba=pedidos'
    FROM public.profiles p
    WHERE p.id <> NEW.solicitante_id AND (p.is_master = true OR EXISTS (
      SELECT 1 FROM public.user_roles r WHERE r.user_id = p.id AND r.role IN ('admin','gestor','mestre')));
    RETURN NEW;
  END IF;

  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;

  SELECT nome INTO nome_status FROM public.estoque_pedido_status WHERE codigo = NEW.status;
  INSERT INTO public.estoque_pedido_historico (pedido_id, status, acao, observacao, usuario_id)
  VALUES (NEW.id, NEW.status, 'Situação alterada para ' || coalesce(nome_status, NEW.status),
          CASE WHEN NEW.status IN ('rejeitado','cancelado','aprovado_parcialmente') THEN NEW.justificativa END, uid);

  titulo := CASE NEW.status
    WHEN 'aprovado' THEN 'Pedido de estoque nº ' || NEW.numero || ' aprovado'
    WHEN 'aprovado_parcialmente' THEN 'Pedido de estoque nº ' || NEW.numero || ' aprovado parcialmente'
    WHEN 'rejeitado' THEN 'Pedido de estoque nº ' || NEW.numero || ' rejeitado'
    WHEN 'atendido_parcialmente' THEN 'Pedido de estoque nº ' || NEW.numero || ' atendido parcialmente'
    WHEN 'pronto_retirada' THEN 'Material do pedido nº ' || NEW.numero || ' pronto para retirada'
    WHEN 'aguardando_compra' THEN 'Pedido de estoque nº ' || NEW.numero || ' tem itens a comprar'
    WHEN 'recebido_parcialmente' THEN 'Parte da compra do pedido nº ' || NEW.numero || ' chegou'
    WHEN 'recebido' THEN 'Compra do pedido nº ' || NEW.numero || ' totalmente recebida'
    WHEN 'concluido' THEN 'Pedido de estoque nº ' || NEW.numero || ' concluído'
    WHEN 'cancelado' THEN 'Pedido de estoque nº ' || NEW.numero || ' cancelado'
    ELSE NULL END;
  IF titulo IS NOT NULL THEN
    INSERT INTO public.notificacoes (user_id, tipo, prioridade, titulo, mensagem, url)
    SELECT DISTINCT p.id, 'pedido_estoque', 'normal', titulo,
      coalesce(nullif(btrim(CASE WHEN NEW.status IN ('rejeitado','cancelado','aprovado_parcialmente') THEN NEW.justificativa END),''),
               'Acompanhe em Estoque › Pedidos de Estoque.'), '/estoque?aba=pedidos'
    FROM public.profiles p
    WHERE p.id IS DISTINCT FROM uid AND (
      p.id = NEW.solicitante_id
      OR (NEW.status IN ('aguardando_compra','cancelado') AND (p.is_master = true OR EXISTS (
        SELECT 1 FROM public.user_roles r WHERE r.user_id = p.id AND r.role IN ('admin','gestor','mestre')))));
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER tg_estoque_pedido_registrar AFTER INSERT OR UPDATE ON public.estoque_pedidos
  FOR EACH ROW EXECUTE FUNCTION private.tg_estoque_pedido_registrar();

REVOKE ALL ON FUNCTION private.tg_estoque_pedido_validar() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.tg_estoque_pedido_registrar() FROM PUBLIC, anon, authenticated;

-- ===== Ações (rodam com as permissões de quem chama) =====

CREATE OR REPLACE FUNCTION public.criar_pedido_estoque(p_pedido JSONB, p_itens JSONB)
RETURNS UUID LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_id UUID; it JSONB; v_item_id UUID; v_nome TEXT; v_un TEXT; v_cat UUID; v_q NUMERIC; v_motivo TEXT;
BEGIN
  IF jsonb_typeof(p_itens) IS DISTINCT FROM 'array' OR jsonb_array_length(p_itens) = 0 THEN
    RAISE EXCEPTION 'Adicione pelo menos um item ao pedido.';
  END IF;
  INSERT INTO public.estoque_pedidos (setor_id, os_id, equipamento_id, prioridade, observacao)
  VALUES (nullif(p_pedido->>'setor_id','')::uuid, nullif(p_pedido->>'os_id','')::uuid,
          nullif(p_pedido->>'equipamento_id','')::uuid, coalesce(nullif(p_pedido->>'prioridade',''),'normal'),
          nullif(btrim(p_pedido->>'observacao'),''))
  RETURNING id INTO v_id;

  FOR it IN SELECT * FROM jsonb_array_elements(p_itens) LOOP
    v_item_id := nullif(it->>'item_id','')::uuid;
    v_q := nullif(it->>'quantidade','')::numeric;
    v_motivo := nullif(btrim(it->>'motivo'),'');
    IF v_q IS NULL OR v_q <= 0 THEN RAISE EXCEPTION 'Informe a quantidade de cada item.'; END IF;
    IF v_motivo IS NULL THEN RAISE EXCEPTION 'Informe o motivo de cada item.'; END IF;
    IF v_item_id IS NOT NULL THEN
      SELECT nome, unidade, categoria_id INTO v_nome, v_un, v_cat FROM public.estoque_itens WHERE id = v_item_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'Item de estoque não encontrado.'; END IF;
    ELSE
      v_nome := nullif(btrim(it->>'nome'),'');
      IF v_nome IS NULL THEN RAISE EXCEPTION 'Informe o nome do item não cadastrado.'; END IF;
      v_un := coalesce(nullif(it->>'unidade',''),'un');
      v_cat := nullif(it->>'categoria_id','')::uuid;
    END IF;
    INSERT INTO public.estoque_pedido_itens (pedido_id, item_id, nome, descricao, categoria_id, quantidade, unidade,
      motivo, observacao, foto_path, referencia, equipamento_id)
    VALUES (v_id, v_item_id, v_nome, nullif(btrim(it->>'descricao'),''), v_cat, v_q, v_un, v_motivo,
      nullif(btrim(it->>'observacao'),''), nullif(it->>'foto_path',''), nullif(btrim(it->>'referencia'),''),
      coalesce(nullif(it->>'equipamento_id','')::uuid, nullif(p_pedido->>'equipamento_id','')::uuid));
    INSERT INTO public.estoque_pedido_historico (pedido_id, status, acao, quantidade, observacao)
    VALUES (v_id, 'solicitado', v_q || ' ' || v_un || ' de ' || v_nome || ' solicitados', v_q, v_motivo);
  END LOOP;

  IF NOT coalesce((SELECT pedidos_exigem_aprovacao FROM public.estoque_config WHERE id), true) THEN
    UPDATE public.estoque_pedidos SET status = 'aprovado' WHERE id = v_id;
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.analisar_pedido_estoque(p_pedido_id UUID, p_decisao TEXT, p_justificativa TEXT, p_quantidades JSONB)
RETURNS VOID LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_just TEXT := nullif(btrim(coalesce(p_justificativa,'')),'');
BEGIN
  IF NOT private.is_mestre(auth.uid()) THEN
    RAISE EXCEPTION 'Somente o Usuário Mestre pode analisar pedidos de estoque.';
  END IF;
  IF p_decisao = 'em_analise' THEN
    UPDATE public.estoque_pedidos SET status = 'em_analise' WHERE id = p_pedido_id AND status = 'solicitado';
  ELSIF p_decisao = 'aprovar' THEN
    UPDATE public.estoque_pedido_itens SET quantidade_aprovada = quantidade WHERE pedido_id = p_pedido_id;
    UPDATE public.estoque_pedidos SET status = 'aprovado', justificativa = v_just WHERE id = p_pedido_id;
  ELSIF p_decisao = 'aprovar_parcial' THEN
    IF v_just IS NULL THEN RAISE EXCEPTION 'Informe a justificativa.'; END IF;
    UPDATE public.estoque_pedido_itens i SET quantidade_aprovada =
      least(i.quantidade, greatest(0, coalesce(nullif(p_quantidades->>(i.id::text),'')::numeric, i.quantidade)))
    WHERE i.pedido_id = p_pedido_id;
    IF NOT EXISTS (SELECT 1 FROM public.estoque_pedido_itens WHERE pedido_id = p_pedido_id AND quantidade_aprovada < quantidade) THEN
      RAISE EXCEPTION 'Na aprovação parcial, reduza a quantidade de pelo menos um item.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.estoque_pedido_itens WHERE pedido_id = p_pedido_id AND quantidade_aprovada > 0) THEN
      RAISE EXCEPTION 'Nenhuma quantidade aprovada. Use Rejeitar.';
    END IF;
    UPDATE public.estoque_pedidos SET status = 'aprovado_parcialmente', justificativa = v_just WHERE id = p_pedido_id;
  ELSIF p_decisao = 'rejeitar' THEN
    IF v_just IS NULL THEN RAISE EXCEPTION 'Informe a justificativa.'; END IF;
    UPDATE public.estoque_pedidos SET status = 'rejeitado', justificativa = v_just WHERE id = p_pedido_id;
  ELSE
    RAISE EXCEPTION 'Decisão inválida.';
  END IF;
END $$;

-- Reserva o que existe em estoque para um item do pedido; devolve a quantidade reservada agora
CREATE OR REPLACE FUNCTION public.pedido_estoque_reservar_item(p_item_id UUID)
RETURNS NUMERIC LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_i public.estoque_pedido_itens%ROWTYPE; v_p public.estoque_pedidos%ROWTYPE; v_disp NUMERIC; v_q NUMERIC;
BEGIN
  IF NOT private.is_gestor_or_admin(auth.uid()) THEN RAISE EXCEPTION 'Você não tem permissão para atender pedidos de estoque.'; END IF;
  SELECT * INTO v_i FROM public.estoque_pedido_itens WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND OR v_i.item_id IS NULL THEN RETURN 0; END IF;
  SELECT * INTO v_p FROM public.estoque_pedidos WHERE id = v_i.pedido_id;
  IF v_p.status IN ('solicitado','em_analise','rejeitado','cancelado','concluido') THEN RETURN 0; END IF;
  SELECT quantidade - quantidade_reservada INTO v_disp FROM public.estoque_itens WHERE id = v_i.item_id FOR UPDATE;
  v_q := least(coalesce(v_i.quantidade_aprovada, v_i.quantidade) - v_i.quantidade_entregue - v_i.quantidade_separada, coalesce(v_disp, 0));
  IF v_q IS NULL OR v_q <= 0 THEN RETURN 0; END IF;
  INSERT INTO public.estoque_movimentacoes (item_id, tipo, quantidade, motivo, os_id, equipamento_id)
  VALUES (v_i.item_id, 'reserva', v_q, 'Reservado para o pedido nº ' || v_p.numero, v_p.os_id, v_i.equipamento_id);
  UPDATE public.estoque_pedido_itens SET quantidade_separada = quantidade_separada + v_q WHERE id = p_item_id;
  INSERT INTO public.estoque_pedido_historico (pedido_id, status, acao, quantidade)
  VALUES (v_p.id, v_p.status, v_q || ' ' || v_i.unidade || ' de ' || v_i.nome || ' reservados', v_q);
  RETURN v_q;
END $$;

CREATE OR REPLACE FUNCTION public.pedido_estoque_atualizar_status(p_pedido_id UUID, p_evento TEXT)
RETURNS TEXT LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_todos BOOLEAN; v_compra BOOLEAN; v_novo TEXT;
BEGIN
  IF NOT private.is_gestor_or_admin(auth.uid()) THEN RAISE EXCEPTION 'Você não tem permissão para atender pedidos de estoque.'; END IF;
  v_todos := NOT EXISTS (SELECT 1 FROM public.estoque_pedido_itens WHERE pedido_id = p_pedido_id
                         AND coalesce(quantidade_aprovada, quantidade) > quantidade_entregue);
  v_compra := EXISTS (SELECT 1 FROM public.estoque_pedido_itens WHERE pedido_id = p_pedido_id
                      AND quantidade_a_comprar > quantidade_recebida);
  v_novo := CASE
    WHEN v_todos THEN 'concluido'
    WHEN p_evento = 'entrega' THEN 'atendido_parcialmente'
    WHEN p_evento = 'recebimento' THEN CASE WHEN v_compra THEN 'recebido_parcialmente' ELSE 'recebido' END
    WHEN p_evento = 'falta' AND v_compra THEN 'aguardando_compra'
    ELSE NULL END;
  IF v_novo IS NOT NULL THEN
    UPDATE public.estoque_pedidos SET status = v_novo WHERE id = p_pedido_id AND status IS DISTINCT FROM v_novo;
  END IF;
  RETURN v_novo;
END $$;

CREATE OR REPLACE FUNCTION public.andamento_pedido_estoque(p_pedido_id UUID, p_status TEXT, p_motivo TEXT)
RETURNS VOID LANGUAGE plpgsql SET search_path = public AS $$
DECLARE r RECORD;
BEGIN
  IF p_status = 'cancelado' THEN
    UPDATE public.estoque_pedidos SET status = 'cancelado', justificativa = nullif(btrim(coalesce(p_motivo,'')),'')
    WHERE id = p_pedido_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Você não pode cancelar este pedido.'; END IF;
    RETURN;
  END IF;
  IF p_status NOT IN ('separando_material','pronto_retirada','comprado_parcialmente','comprado') THEN
    RAISE EXCEPTION 'Situação inválida.';
  END IF;
  IF NOT private.is_gestor_or_admin(auth.uid()) THEN RAISE EXCEPTION 'Você não tem permissão para atender pedidos de estoque.'; END IF;
  UPDATE public.estoque_pedidos SET status = p_status WHERE id = p_pedido_id AND status IS DISTINCT FROM p_status;
  IF p_status IN ('separando_material','pronto_retirada') THEN
    FOR r IN SELECT id FROM public.estoque_pedido_itens WHERE pedido_id = p_pedido_id LOOP
      PERFORM public.pedido_estoque_reservar_item(r.id);
    END LOOP;
  END IF;
END $$;

-- Estoque insuficiente: 'reservar' (reserva o que existe e manda o restante para compra) ou 'comprar_tudo'
CREATE OR REPLACE FUNCTION public.tratar_falta_item_pedido(p_item_id UUID, p_opcao TEXT)
RETURNS VOID LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_i public.estoque_pedido_itens%ROWTYPE; v_p public.estoque_pedidos%ROWTYPE; v_falta NUMERIC;
BEGIN
  IF NOT private.is_gestor_or_admin(auth.uid()) THEN RAISE EXCEPTION 'Você não tem permissão para atender pedidos de estoque.'; END IF;
  SELECT * INTO v_i FROM public.estoque_pedido_itens WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Item do pedido não encontrado.'; END IF;
  SELECT * INTO v_p FROM public.estoque_pedidos WHERE id = v_i.pedido_id;
  IF v_p.status IN ('solicitado','em_analise') THEN RAISE EXCEPTION 'O pedido precisa ser aprovado primeiro.'; END IF;
  IF v_p.status IN ('rejeitado','cancelado','concluido') THEN RAISE EXCEPTION 'Este pedido já foi encerrado.'; END IF;

  IF p_opcao = 'reservar' THEN
    PERFORM public.pedido_estoque_reservar_item(p_item_id);
    SELECT * INTO v_i FROM public.estoque_pedido_itens WHERE id = p_item_id;
  ELSIF p_opcao = 'comprar_tudo' THEN
    IF v_i.quantidade_separada > 0 AND v_i.item_id IS NOT NULL THEN
      INSERT INTO public.estoque_movimentacoes (item_id, tipo, quantidade, motivo, os_id)
      VALUES (v_i.item_id, 'cancelamento_reserva', v_i.quantidade_separada, 'Pedido nº ' || v_p.numero || ' enviado para compra', v_p.os_id);
      UPDATE public.estoque_pedido_itens SET quantidade_separada = 0 WHERE id = p_item_id;
      v_i.quantidade_separada := 0;
    END IF;
  ELSE
    RAISE EXCEPTION 'Opção inválida.';
  END IF;

  v_falta := coalesce(v_i.quantidade_aprovada, v_i.quantidade) - v_i.quantidade_entregue - v_i.quantidade_separada;
  IF v_falta <= 0 THEN RETURN; END IF;
  UPDATE public.estoque_pedido_itens SET quantidade_a_comprar = quantidade_recebida + v_falta WHERE id = p_item_id;
  INSERT INTO public.estoque_pedido_historico (pedido_id, status, acao, quantidade)
  VALUES (v_p.id, v_p.status, v_falta || ' ' || v_i.unidade || ' de ' || v_i.nome || ' enviados para compra', v_falta);
  PERFORM public.pedido_estoque_atualizar_status(v_p.id, 'falta');
END $$;

CREATE OR REPLACE FUNCTION public.entregar_pedido_estoque(p_pedido_id UUID, p_retirado_por UUID, p_entregue_em TIMESTAMPTZ, p_itens JSONB)
RETURNS TEXT LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_p public.estoque_pedidos%ROWTYPE; v_i public.estoque_pedido_itens%ROWTYPE; it JSONB;
  v_q NUMERIC; v_lib NUMERIC; v_mov UUID; v_val NUMERIC; v_n INTEGER := 0; v_quem TEXT;
  v_quando TIMESTAMPTZ := coalesce(p_entregue_em, now());
BEGIN
  IF NOT private.is_gestor_or_admin(auth.uid()) THEN RAISE EXCEPTION 'Você não tem permissão para entregar material.'; END IF;
  SELECT * INTO v_p FROM public.estoque_pedidos WHERE id = p_pedido_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pedido não encontrado.'; END IF;
  IF v_p.status IN ('solicitado','em_analise') THEN RAISE EXCEPTION 'O pedido precisa ser aprovado primeiro.'; END IF;
  IF v_p.status IN ('rejeitado','cancelado','concluido') THEN RAISE EXCEPTION 'Este pedido já foi encerrado.'; END IF;
  IF p_retirado_por IS NULL THEN RAISE EXCEPTION 'Informe quem retirou o material.'; END IF;
  SELECT coalesce(nullif(nome_completo,''), nullif(nome,''), username) INTO v_quem FROM public.profiles WHERE id = p_retirado_por;

  FOR it IN SELECT * FROM jsonb_array_elements(coalesce(p_itens,'[]'::jsonb)) LOOP
    v_q := nullif(it->>'quantidade','')::numeric;
    CONTINUE WHEN v_q IS NULL OR v_q <= 0;
    SELECT * INTO v_i FROM public.estoque_pedido_itens WHERE id = (it->>'id')::uuid AND pedido_id = p_pedido_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Item do pedido não encontrado.'; END IF;
    IF v_i.item_id IS NULL THEN RAISE EXCEPTION 'O item "%" ainda não está cadastrado no estoque.', v_i.nome; END IF;
    IF v_q > coalesce(v_i.quantidade_aprovada, v_i.quantidade) - v_i.quantidade_entregue THEN
      RAISE EXCEPTION 'Quantidade maior que a pendente para "%".', v_i.nome;
    END IF;
    v_lib := least(v_i.quantidade_separada, v_q);
    IF v_lib > 0 THEN
      INSERT INTO public.estoque_movimentacoes (item_id, tipo, quantidade, motivo, os_id)
      VALUES (v_i.item_id, 'cancelamento_reserva', v_lib, 'Retirada do pedido nº ' || v_p.numero, v_p.os_id);
    END IF;
    INSERT INTO public.estoque_movimentacoes (item_id, tipo, quantidade, motivo, os_id, equipamento_id, data, observacao)
    VALUES (v_i.item_id, 'saida', v_q, 'Pedido de estoque nº ' || v_p.numero, v_p.os_id,
            coalesce(v_i.equipamento_id, v_p.equipamento_id), (v_quando AT TIME ZONE 'America/Sao_Paulo')::date,
            'Retirado por ' || coalesce(v_quem, '—'))
    RETURNING id, valor_total INTO v_mov, v_val;
    INSERT INTO public.estoque_pedido_entregas (pedido_id, pedido_item_id, quantidade, retirado_por, entregue_por, entregue_em, os_id, movimentacao_id, valor_total)
    VALUES (p_pedido_id, v_i.id, v_q, p_retirado_por, auth.uid(), v_quando, v_p.os_id, v_mov, v_val);
    UPDATE public.estoque_pedido_itens SET quantidade_entregue = quantidade_entregue + v_q,
      quantidade_separada = quantidade_separada - v_lib WHERE id = v_i.id;
    INSERT INTO public.estoque_pedido_historico (pedido_id, status, acao, quantidade, observacao)
    VALUES (p_pedido_id, v_p.status, v_q || ' ' || v_i.unidade || ' de ' || v_i.nome || ' entregues. Pendente: ' ||
            (coalesce(v_i.quantidade_aprovada, v_i.quantidade) - v_i.quantidade_entregue - v_q), v_q,
            'Retirado por ' || coalesce(v_quem, '—'));
    v_n := v_n + 1;
  END LOOP;
  IF v_n = 0 THEN RAISE EXCEPTION 'Informe a quantidade entregue.'; END IF;
  RETURN public.pedido_estoque_atualizar_status(p_pedido_id, 'entrega');
END $$;

CREATE OR REPLACE FUNCTION public.cadastrar_item_pedido_no_estoque(p_item_id UUID)
RETURNS UUID LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_i public.estoque_pedido_itens%ROWTYPE; v_novo UUID;
BEGIN
  IF NOT private.is_mestre(auth.uid()) THEN RAISE EXCEPTION 'Somente o Usuário Mestre pode cadastrar o item no estoque.'; END IF;
  SELECT * INTO v_i FROM public.estoque_pedido_itens WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Item do pedido não encontrado.'; END IF;
  IF v_i.item_id IS NOT NULL THEN RETURN v_i.item_id; END IF;
  INSERT INTO public.estoque_itens (nome, categoria_id, unidade, observacoes)
  VALUES (v_i.nome, v_i.categoria_id, v_i.unidade, v_i.descricao) RETURNING id INTO v_novo;
  UPDATE public.estoque_pedido_itens SET item_id = v_novo WHERE id = p_item_id;
  INSERT INTO public.estoque_pedido_historico (pedido_id, acao) VALUES (v_i.pedido_id, v_i.nome || ' cadastrado no estoque');
  RETURN v_novo;
END $$;

-- Recebimento de compra: só o que foi marcado, na quantidade informada
CREATE OR REPLACE FUNCTION public.receber_itens_pedido_estoque(p_itens JSONB, p_data DATE, p_nota TEXT, p_comprovante TEXT, p_observacao TEXT)
RETURNS INTEGER LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_i public.estoque_pedido_itens%ROWTYPE; v_p public.estoque_pedidos%ROWTYPE; it JSONB;
  v_q NUMERIC; v_val NUMERIC; v_forn UUID; v_res NUMERIC; v_n INTEGER := 0; v_pedidos UUID[] := '{}'; v_pid UUID;
BEGIN
  IF NOT private.is_gestor_or_admin(auth.uid()) THEN RAISE EXCEPTION 'Você não tem permissão para receber material.'; END IF;
  FOR it IN SELECT * FROM jsonb_array_elements(coalesce(p_itens,'[]'::jsonb)) LOOP
    v_q := nullif(it->>'quantidade','')::numeric;
    IF v_q IS NULL OR v_q <= 0 THEN RAISE EXCEPTION 'Informe a quantidade recebida de cada item marcado.'; END IF;
    SELECT * INTO v_i FROM public.estoque_pedido_itens WHERE id = (it->>'id')::uuid FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Item do pedido não encontrado.'; END IF;
    SELECT * INTO v_p FROM public.estoque_pedidos WHERE id = v_i.pedido_id FOR UPDATE;
    IF v_p.status IN ('rejeitado','cancelado') THEN RAISE EXCEPTION 'O pedido nº % foi encerrado.', v_p.numero; END IF;
    IF v_q > v_i.quantidade_a_comprar - v_i.quantidade_recebida THEN
      RAISE EXCEPTION 'Quantidade recebida maior que a pendente para "%".', v_i.nome;
    END IF;
    v_val := nullif(it->>'valor_unitario','')::numeric;
    v_forn := nullif(it->>'fornecedor_id','')::uuid;
    IF v_i.item_id IS NULL THEN
      INSERT INTO public.estoque_itens (nome, categoria_id, unidade, observacoes)
      VALUES (v_i.nome, v_i.categoria_id, v_i.unidade, v_i.descricao) RETURNING id INTO v_i.item_id;
      UPDATE public.estoque_pedido_itens SET item_id = v_i.item_id WHERE id = v_i.id;
    END IF;
    INSERT INTO public.estoque_movimentacoes (item_id, tipo, quantidade, valor_unitario, fornecedor_id, data, nota_numero,
      comprovante_url, observacao, motivo, os_id, equipamento_id)
    VALUES (v_i.item_id, 'entrada', v_q, v_val, v_forn, coalesce(p_data, CURRENT_DATE), nullif(btrim(coalesce(p_nota,'')),''),
      nullif(p_comprovante,''), nullif(btrim(coalesce(p_observacao,'')),''), 'Compra do pedido nº ' || v_p.numero,
      v_p.os_id, v_i.equipamento_id);
    v_res := CASE WHEN v_p.status = 'concluido' THEN 0 ELSE
      least(v_q, greatest(0, coalesce(v_i.quantidade_aprovada, v_i.quantidade) - v_i.quantidade_entregue - v_i.quantidade_separada)) END;
    IF v_res > 0 THEN
      INSERT INTO public.estoque_movimentacoes (item_id, tipo, quantidade, motivo, os_id)
      VALUES (v_i.item_id, 'reserva', v_res, 'Reservado para o pedido nº ' || v_p.numero, v_p.os_id);
    END IF;
    UPDATE public.estoque_pedido_itens SET quantidade_recebida = quantidade_recebida + v_q,
      quantidade_separada = quantidade_separada + v_res,
      valor_unitario_compra = coalesce(v_val, valor_unitario_compra), fornecedor_id = coalesce(v_forn, fornecedor_id)
    WHERE id = v_i.id;
    INSERT INTO public.estoque_pedido_historico (pedido_id, status, acao, quantidade, observacao)
    VALUES (v_p.id, v_p.status, v_q || ' ' || v_i.unidade || ' de ' || v_i.nome || ' recebidos. Pendente: ' ||
            (v_i.quantidade_a_comprar - v_i.quantidade_recebida - v_q), v_q, nullif(btrim(coalesce(p_observacao,'')),''));
    IF NOT v_p.id = ANY (v_pedidos) THEN v_pedidos := v_pedidos || v_p.id; END IF;
    v_n := v_n + 1;
  END LOOP;
  IF v_n = 0 THEN RAISE EXCEPTION 'Marque pelo menos um item recebido.'; END IF;
  FOREACH v_pid IN ARRAY v_pedidos LOOP
    IF (SELECT status FROM public.estoque_pedidos WHERE id = v_pid) <> 'concluido' THEN
      PERFORM public.pedido_estoque_atualizar_status(v_pid, 'recebimento');
    END IF;
  END LOOP;
  RETURN v_n;
END $$;

REVOKE ALL ON FUNCTION public.criar_pedido_estoque(JSONB, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.analisar_pedido_estoque(UUID, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pedido_estoque_reservar_item(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pedido_estoque_atualizar_status(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.andamento_pedido_estoque(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.tratar_falta_item_pedido(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.entregar_pedido_estoque(UUID, UUID, TIMESTAMPTZ, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cadastrar_item_pedido_no_estoque(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.receber_itens_pedido_estoque(JSONB, DATE, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.criar_pedido_estoque(JSONB, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.analisar_pedido_estoque(UUID, TEXT, TEXT, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pedido_estoque_reservar_item(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pedido_estoque_atualizar_status(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.andamento_pedido_estoque(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tratar_falta_item_pedido(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.entregar_pedido_estoque(UUID, UUID, TIMESTAMPTZ, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cadastrar_item_pedido_no_estoque(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.receber_itens_pedido_estoque(JSONB, DATE, TEXT, TEXT, TEXT) TO authenticated;