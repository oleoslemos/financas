-- ============================================================
-- Migration Stage 2: Novo Cadastro de Produto (EKO'7 vs MADRESSENZA)
-- + Campos da nova Tabela de Preço (13 colunas):
--   GRADE, VARIAÇÃO, OPCIONAL, VALOR VENDA OPCIONAL,
--   VALOR FÁBRICA OPCIONAL, FORNECEDOR, COD. FORNECEDOR, NCM
-- ============================================================

DO $$
BEGIN
  -- 1. Tabela principal de produtos: bemaviv_produtos
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'bemaviv_produtos') THEN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bemaviv_produtos' AND column_name = 'grade') THEN
      ALTER TABLE public.bemaviv_produtos ADD COLUMN grade TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bemaviv_produtos' AND column_name = 'variacao') THEN
      ALTER TABLE public.bemaviv_produtos ADD COLUMN variacao TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bemaviv_produtos' AND column_name = 'opcional_nome') THEN
      ALTER TABLE public.bemaviv_produtos ADD COLUMN opcional_nome TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bemaviv_produtos' AND column_name = 'opcional_valor_venda') THEN
      ALTER TABLE public.bemaviv_produtos ADD COLUMN opcional_valor_venda NUMERIC DEFAULT 0;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bemaviv_produtos' AND column_name = 'opcional_valor_fabrica') THEN
      ALTER TABLE public.bemaviv_produtos ADD COLUMN opcional_valor_fabrica NUMERIC DEFAULT 0;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bemaviv_produtos' AND column_name = 'fornecedor') THEN
      ALTER TABLE public.bemaviv_produtos ADD COLUMN fornecedor TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bemaviv_produtos' AND column_name = 'cod_fornecedor') THEN
      ALTER TABLE public.bemaviv_produtos ADD COLUMN cod_fornecedor TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bemaviv_produtos' AND column_name = 'ncm') THEN
      ALTER TABLE public.bemaviv_produtos ADD COLUMN ncm TEXT;
    END IF;

    -- Backfill fornecedor e cod_fornecedor a partir dos campos legados bu / cod_group7
    UPDATE public.bemaviv_produtos
    SET
      fornecedor = CASE
        WHEN COALESCE(UPPER(fornecedor), '') <> '' THEN fornecedor
        WHEN UPPER(COALESCE(bu, '') || ' ' || COALESCE(product_line, '') || ' ' || COALESCE(name, '')) LIKE '%MADRESSENZA%' THEN 'MADRESSENZA'
        ELSE 'EKO''7'
      END,
      cod_fornecedor = COALESCE(NULLIF(cod_fornecedor, ''), cod_group7)
    WHERE fornecedor IS NULL OR cod_fornecedor IS NULL;
  END IF;

  -- 2. Fallback para tabela legada v2_produtos (caso exista)
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'v2_produtos') THEN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'v2_produtos' AND column_name = 'grade') THEN
      ALTER TABLE public.v2_produtos ADD COLUMN grade TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'v2_produtos' AND column_name = 'variacao') THEN
      ALTER TABLE public.v2_produtos ADD COLUMN variacao TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'v2_produtos' AND column_name = 'opcional_nome') THEN
      ALTER TABLE public.v2_produtos ADD COLUMN opcional_nome TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'v2_produtos' AND column_name = 'opcional_valor_venda') THEN
      ALTER TABLE public.v2_produtos ADD COLUMN opcional_valor_venda NUMERIC DEFAULT 0;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'v2_produtos' AND column_name = 'opcional_valor_fabrica') THEN
      ALTER TABLE public.v2_produtos ADD COLUMN opcional_valor_fabrica NUMERIC DEFAULT 0;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'v2_produtos' AND column_name = 'fornecedor') THEN
      ALTER TABLE public.v2_produtos ADD COLUMN fornecedor TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'v2_produtos' AND column_name = 'cod_fornecedor') THEN
      ALTER TABLE public.v2_produtos ADD COLUMN cod_fornecedor TEXT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'v2_produtos' AND column_name = 'ncm') THEN
      ALTER TABLE public.v2_produtos ADD COLUMN ncm TEXT;
    END IF;
  END IF;

  -- 3. Tabela de preço: bemaviv_tabela_preco (separação opcional por fornecedor)
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'bemaviv_tabela_preco') THEN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bemaviv_tabela_preco' AND column_name = 'fornecedor') THEN
      ALTER TABLE public.bemaviv_tabela_preco ADD COLUMN fornecedor TEXT DEFAULT 'AMBOS';
    END IF;
  END IF;
END $$;

-- Índices para acelerar filtros por fornecedor, código do fornecedor, grade e NCM
CREATE INDEX IF NOT EXISTS idx_bemaviv_produtos_fornecedor ON public.bemaviv_produtos (fornecedor);
CREATE INDEX IF NOT EXISTS idx_bemaviv_produtos_cod_fornecedor ON public.bemaviv_produtos (cod_fornecedor);
CREATE INDEX IF NOT EXISTS idx_bemaviv_produtos_grade ON public.bemaviv_produtos (grade);
CREATE INDEX IF NOT EXISTS idx_bemaviv_produtos_ncm ON public.bemaviv_produtos (ncm);
