-- ============================================================
-- Migration: Data de Aprovação / Fechamento do Pedido de Venda
-- Separa dataEmissao (data original da proposta) de
-- "dataAprovacao" (data em que a proposta virou pedido),
-- garantindo competência correta nas metas mensais e visibilidade
-- do tempo entre proposta e pedido.
-- ============================================================

ALTER TABLE public.bemaviv_pedidos_venda
  ADD COLUMN IF NOT EXISTS "dataAprovacao" TEXT;

-- Backfill opcional para pedidos já aprovados/faturados/entregues sem dataAprovacao
UPDATE public.bemaviv_pedidos_venda
SET "dataAprovacao" = "dataEmissao"
WHERE "dataAprovacao" IS NULL
  AND status IN ('aprovado', 'faturado', 'entregue')
  AND "dataEmissao" IS NOT NULL;
