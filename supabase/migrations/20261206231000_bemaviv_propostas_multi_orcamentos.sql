-- Migration: 20261206231000_bemaviv_propostas_multi_orcamentos.sql
-- Suporte a múltiplos orçamentos dentro de uma mesma proposta e separação Proposta vs Pedido de Venda

ALTER TABLE public.bemaviv_pedidos_venda
  ADD COLUMN IF NOT EXISTS orcamentos JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS orcamento_aprovado_id TEXT,
  ADD COLUMN IF NOT EXISTS origem_cancelamento TEXT;
