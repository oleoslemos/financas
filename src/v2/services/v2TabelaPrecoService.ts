import * as XLSX from 'xlsx'
import { supabase } from '../../lib/supabaseClient'
import {
  listV2Products,
  saveV2ProductsBatch,
  lastSaveProductError,
  normalizeFornecedor,
  buildProductGroupKey,
  formatGradeVariacaoLabel,
  getSkuPrefixForFornecedor,
  V2Product,
  ProductVariation,
  FornecedorTipo,
} from './v2ProdutosService'

// ─── TYPES ───────────────────────────────────────────────────────────────────

export type PriceTableFornecedor = FornecedorTipo | 'AMBOS'

export interface V2PriceTableItem {
  product_id: string
  variation_id?: string | null // ID da Grade/Variação dentro do produto pai
  sku: string
  product_name: string // DESCRIÇÃO
  product_line: string // LINHA
  grade?: string | null // GRADE
  variacao?: string | null // VARIAÇÃO
  opcional?: string | null // OPCIONAL
  valor_venda_opcional?: number | null // VALOR VENDA OPCIONAL
  valor_fabrica_opcional?: number | null // VALOR FÁBRICA OPCIONAL
  sugestao_vendas_opcional?: number | null // Sugestão de Venda do Opcional (com reajuste)
  fornecedor?: string | null // FORNECEDOR (EKO'7 | MADRESSENZA)
  cod_fornecedor?: string | null // COD. FORNECEDOR
  ncm?: string | null // NCM
  cod_group7?: string | null
  bu?: string | null
  tabela_fabrica: number // VALOR FÁBRICA
  tabela_vendas_sul: number // VALOR VENDA
  sugestao_vendas: number // VALOR VENDA com reajuste + arredondamento B1
  ponto?: number
}

export interface V2PriceTable {
  id: string
  name: string
  fornecedor?: PriceTableFornecedor
  reajuste_percent: number
  valor_ponto?: number
  items: V2PriceTableItem[]
  active: boolean
  is_default?: boolean
  created_at: string
  updated_at: string
}

export interface GroupedTableProduct {
  groupKey: string
  productId: string
  productName: string
  productLine: string
  fornecedor: FornecedorTipo
  codFornecedor?: string | null
  sku: string
  items: V2PriceTableItem[]
  minPrice: number
  maxPrice: number
  hasOpcional: boolean
}

// ─── STORAGE KEYS & CONSTANTS ────────────────────────────────────────────────
const KEY_PRICE_TABLES = 'v2_price_tables_v2'
export const SUPABASE_TABLE = 'bemaviv_tabela_preco'

// ─── HELPERS DE FORNECEDOR E CÁLCULOS ────────────────────────────────────────

export function isMadressenzaItem(item: {
  fornecedor?: string | null
  bu?: string | null
  product_line?: string | null
  product_name?: string | null
}): boolean {
  return (
    normalizeFornecedor(item.fornecedor, item.bu, item.product_line, item.product_name) ===
    'MADRESSENZA'
  )
}

export function inferTableFornecedor(
  items: V2PriceTableItem[],
  explicit?: string | null
): PriceTableFornecedor {
  if (explicit === "EKO'7" || explicit === 'MADRESSENZA' || explicit === 'AMBOS') {
    return explicit
  }
  if (!items || items.length === 0) return 'AMBOS'
  let hasEko = false
  let hasMad = false
  for (const it of items) {
    if (isMadressenzaItem(it)) hasMad = true
    else hasEko = true
    if (hasEko && hasMad) return 'AMBOS'
  }
  if (hasMad) return 'MADRESSENZA'
  if (hasEko) return "EKO'7"
  return 'AMBOS'
}

/**
 * Agrupa os itens de uma Tabela de Preço por Produto Pai (FORNECEDOR | LINHA | DESCRIÇÃO),
 * permitindo na Proposta selecionar o produto e depois escolher a Grade e o Opcional.
 */
export function groupPriceTableItemsByProduct(
  items: V2PriceTableItem[]
): GroupedTableProduct[] {
  const groups = new Map<string, GroupedTableProduct>()

  for (const item of items || []) {
    const forn = normalizeFornecedor(
      item.fornecedor,
      item.bu,
      item.product_line,
      item.product_name
    )
    const groupKey = buildProductGroupKey({
      fornecedor: forn,
      product_line: item.product_line,
      name: item.product_name,
    })

    const price = Number(item.sugestao_vendas) || Number(item.tabela_vendas_sul) || 0
    const hasOpc = Boolean(
      item.opcional && (Number(item.valor_venda_opcional) || Number(item.sugestao_vendas_opcional)) > 0
    )

    const existing = groups.get(groupKey)
    if (!existing) {
      groups.set(groupKey, {
        groupKey,
        productId: item.product_id,
        productName: item.product_name,
        productLine: item.product_line || 'Geral',
        fornecedor: forn,
        codFornecedor: item.cod_fornecedor || item.cod_group7 || null,
        sku: (item.sku || 'SKU').replace(/-[VG]\d+$/i, ''),
        items: [item],
        minPrice: price,
        maxPrice: price,
        hasOpcional: hasOpc,
      })
    } else {
      existing.items.push(item)
      if (price > 0 && (existing.minPrice === 0 || price < existing.minPrice)) {
        existing.minPrice = price
      }
      if (price > existing.maxPrice) {
        existing.maxPrice = price
      }
      if (hasOpc) existing.hasOpcional = true
    }
  }

  return Array.from(groups.values())
}

/**
 * Cálculo: Tabela Vendas Sul + % Reajuste (Regra B1)
 */
export function calcSugestaoVendas(tabelaVendasSul: number, reajustePercent: number): number {
  if (!tabelaVendasSul || tabelaVendasSul <= 0) return 0

  const raw = tabelaVendasSul * (1 + (reajustePercent || 0) / 100)
  const v = Math.floor(raw)
  const u = Math.abs(v) % 10

  if (u === 0) {
    return v
  } else if (u >= 1 && u <= 5) {
    return v - u + 5
  } else {
    return v - u + 10
  }
}

export function calcPonto(tabelaFabrica: number, valorPonto: number): number {
  if (!valorPonto || valorPonto <= 0 || !tabelaFabrica || tabelaFabrica <= 0) return 0
  const raw = tabelaFabrica / valorPonto
  return Number(raw.toFixed(5))
}

export function formatPonto(val: number): string {
  if (val === undefined || val === null || isNaN(val)) return '0,00000'
  return val.toFixed(5).replace('.', ',')
}

// ─── CRUD OPERATIONS ─────────────────────────────────────────────────────────

export async function listPriceTables(): Promise<V2PriceTable[]> {
  let list: V2PriceTable[] = []

  if (supabase) {
    try {
      const { data, error } = await supabase
        .from(SUPABASE_TABLE)
        .select('*')
        .order('created_at', { ascending: false })
      if (!error && data && data.length > 0) {
        list = data.map((t: Record<string, unknown>) => {
          const items = Array.isArray(t.items) ? (t.items as V2PriceTableItem[]) : []
          const meta = (t.metadata && typeof t.metadata === 'object'
            ? t.metadata
            : {}) as Record<string, unknown>
          const rawForn = (t.fornecedor as string | undefined) || (meta.fornecedor as string | undefined)
          return {
            ...(t as unknown as V2PriceTable),
            items,
            fornecedor: inferTableFornecedor(items, rawForn),
            active: t.active !== undefined ? Boolean(t.active) : true,
          }
        })
      }
    } catch {
      // fallback to localStorage
    }
  }

  if (list.length === 0) {
    try {
      const raw = localStorage.getItem(KEY_PRICE_TABLES)
      if (raw) list = JSON.parse(raw) as V2PriceTable[]
    } catch {
      // ignore malformed JSON
    }
  }

  return list
}

export let lastSavePriceTableError: string | null = null

async function upsertPriceTableToSupabase(fullTable: V2PriceTable): Promise<string | null> {
  if (!supabase) {
    return '[savePriceTable] Supabase não inicializado — salvando apenas no localStorage.'
  }

  const payload: Record<string, unknown> = {
    id: fullTable.id,
    name: fullTable.name,
    fornecedor: fullTable.fornecedor || 'AMBOS',
    reajuste_percent: fullTable.reajuste_percent,
    valor_ponto: fullTable.valor_ponto,
    items: fullTable.items,
    active: fullTable.active,
    is_default: fullTable.is_default,
    updated_at: fullTable.updated_at,
  }

  const { error } = await supabase.from(SUPABASE_TABLE).upsert(payload)
  if (!error) return null

  if (error.message?.includes('fornecedor')) {
    const { fornecedor: _omit, ...fallbackPayload } = payload
    void _omit
    const { error: retryErr } = await supabase.from(SUPABASE_TABLE).upsert(fallbackPayload)
    if (!retryErr) return null
    return `[savePriceTable] ERRO ao salvar em "${SUPABASE_TABLE}": ${retryErr.message}`
  }

  return `[savePriceTable] ERRO ao salvar em "${SUPABASE_TABLE}": ${error.message} (code: ${error.code})`
}

export async function savePriceTable(
  table: Omit<V2PriceTable, 'id' | 'created_at' | 'updated_at'> & { id?: string }
): Promise<V2PriceTable> {
  lastSavePriceTableError = null
  const current = await listPriceTables()
  const isEdit = Boolean(table.id)
  const id = table.id || 'tbl-' + Date.now()
  const valorPonto = table.valor_ponto !== undefined ? Number(table.valor_ponto) : 0

  const updatedItems: V2PriceTableItem[] = (table.items || []).map((item) => {
    const forn = normalizeFornecedor(item.fornecedor, item.bu, item.product_line, item.product_name)
    const isMad = forn === 'MADRESSENZA'
    const valOpcVenda = Number(item.valor_venda_opcional) || 0
    return {
      ...item,
      fornecedor: forn,
      bu: forn,
      cod_fornecedor: item.cod_fornecedor ?? item.cod_group7 ?? null,
      cod_group7: item.cod_group7 ?? item.cod_fornecedor ?? null,
      sugestao_vendas: calcSugestaoVendas(item.tabela_vendas_sul, table.reajuste_percent),
      sugestao_vendas_opcional:
        valOpcVenda > 0 ? calcSugestaoVendas(valOpcVenda, table.reajuste_percent) : 0,
      ponto: isMad ? 0 : calcPonto(item.tabela_fabrica, valorPonto),
    }
  })

  const fullTable: V2PriceTable = {
    ...table,
    id,
    fornecedor: table.fornecedor || inferTableFornecedor(updatedItems),
    valor_ponto: valorPonto,
    is_default: table.is_default ?? current.length === 0,
    items: updatedItems,
    created_at: table.id
      ? current.find((c) => c.id === table.id)?.created_at || new Date().toISOString()
      : new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }

  try {
    const errMsg = await upsertPriceTableToSupabase(fullTable)
    if (errMsg) {
      console.warn(errMsg)
      lastSavePriceTableError = errMsg
    }
  } catch (err) {
    const msg = `[savePriceTable] EXCEÇÃO: ${String(err)}`
    console.error(msg)
    lastSavePriceTableError = msg
  }

  const updatedList = isEdit
    ? current.map((t) => (t.id === id ? fullTable : t))
    : [fullTable, ...current]

  localStorage.setItem(KEY_PRICE_TABLES, JSON.stringify(updatedList))
  return fullTable
}

export async function renamePriceTable(id: string, newName: string): Promise<V2PriceTable | null> {
  const trimmed = newName.trim()
  if (!trimmed) return null

  const current = await listPriceTables()
  const table = current.find((t) => t.id === id)
  if (!table) return null

  return savePriceTable({
    ...table,
    name: trimmed,
  })
}

export async function setDefaultPriceTable(id: string): Promise<V2PriceTable[]> {
  const current = await listPriceTables()
  const updatedList: V2PriceTable[] = current.map((t) => ({
    ...t,
    is_default: t.id === id,
    active: t.id === id ? true : t.active,
    updated_at: new Date().toISOString(),
  }))

  localStorage.setItem(KEY_PRICE_TABLES, JSON.stringify(updatedList))

  if (supabase) {
    try {
      for (const t of updatedList) {
        await upsertPriceTableToSupabase(t)
      }
    } catch (err) {
      console.warn('Supabase setDefaultPriceTable error:', err)
    }
  }

  return updatedList
}

export async function getDefaultPriceTable(): Promise<V2PriceTable | null> {
  const list = await listPriceTables()
  if (list.length === 0) return null
  return list.find((t) => t.is_default) || list.find((t) => t.active) || list[0]
}

export async function deletePriceTable(id: string): Promise<void> {
  if (supabase) {
    try {
      await supabase.from(SUPABASE_TABLE).delete().eq('id', id)
    } catch (err) {
      console.warn('Supabase price table delete error:', err)
    }
  }
  const current = await listPriceTables()
  const filtered = current.filter((t) => t.id !== id)
  const wasDefault = current.find((t) => t.id === id)?.is_default
  if (wasDefault && filtered.length > 0) {
    filtered[0].is_default = true
  }
  localStorage.setItem(KEY_PRICE_TABLES, JSON.stringify(filtered))
}

/**
 * Converte um produto (Simples ou com Grade em `variations`) em linhas de Tabela de Preço.
 */
export function productToPriceTableItems(
  p: V2Product,
  reajustePercent: number,
  valorPonto: number
): V2PriceTableItem[] {
  const forn = normalizeFornecedor(p.fornecedor, p.bu, p.product_line, p.name)
  const isMad = forn === 'MADRESSENZA'

  if (p.type === 'VARIACAO' && Array.isArray(p.variations) && p.variations.length > 0) {
    return p.variations.map((v, idx) => {
      const valOpcVenda =
        v.opcional_valor_venda != null
          ? Number(v.opcional_valor_venda)
          : Number(p.opcional_valor_venda) || 0
      const valOpcFab =
        v.opcional_valor_fabrica != null
          ? Number(v.opcional_valor_fabrica)
          : Number(p.opcional_valor_fabrica) || 0
      const opcNome = v.opcional_nome ?? p.opcional_nome ?? null
      const fab = Number(v.cost_price) || 0
      const sul = Number(v.sale_price) || 0
      return {
        product_id: p.id,
        variation_id: v.id,
        sku: v.sku || `${p.code_sku || 'SKU'}-G${idx + 1}`,
        product_name: p.name,
        product_line: p.product_line || 'Geral',
        grade: v.grade ?? v.name ?? null,
        variacao: v.variacao ?? null,
        opcional: opcNome,
        valor_venda_opcional: valOpcVenda,
        valor_fabrica_opcional: valOpcFab,
        sugestao_vendas_opcional:
          valOpcVenda > 0 ? calcSugestaoVendas(valOpcVenda, reajustePercent) : 0,
        fornecedor: forn,
        cod_fornecedor: p.cod_fornecedor || p.cod_group7 || null,
        ncm: p.ncm || null,
        cod_group7: p.cod_group7 || p.cod_fornecedor || undefined,
        bu: forn,
        tabela_fabrica: fab,
        tabela_vendas_sul: sul,
        sugestao_vendas: calcSugestaoVendas(sul, reajustePercent),
        ponto: isMad ? 0 : calcPonto(fab, valorPonto),
      }
    })
  }

  const valOpcVenda = Number(p.opcional_valor_venda) || 0
  return [
    {
      product_id: p.id,
      variation_id: null,
      sku: p.code_sku || 'SKU',
      product_name: p.name,
      product_line: p.product_line || 'Geral',
      grade: p.grade || null,
      variacao: p.variacao || null,
      opcional: p.opcional_nome || null,
      valor_venda_opcional: valOpcVenda,
      valor_fabrica_opcional: Number(p.opcional_valor_fabrica) || 0,
      sugestao_vendas_opcional:
        valOpcVenda > 0 ? calcSugestaoVendas(valOpcVenda, reajustePercent) : 0,
      fornecedor: forn,
      cod_fornecedor: p.cod_fornecedor || p.cod_group7 || null,
      ncm: p.ncm || null,
      cod_group7: p.cod_group7 || p.cod_fornecedor || undefined,
      bu: forn,
      tabela_fabrica: p.cost_price || 0,
      tabela_vendas_sul: p.sale_price || 0,
      sugestao_vendas: calcSugestaoVendas(p.sale_price || 0, reajustePercent),
      ponto: isMad ? 0 : calcPonto(p.cost_price || 0, valorPonto),
    },
  ]
}

export async function createPriceTableWithAllProducts(
  name: string,
  reajustePercent: number,
  isDefault: boolean = false,
  valorPonto: number = 3000,
  copyAllProducts: boolean = true,
  fornecedorFilter: PriceTableFornecedor = 'AMBOS'
): Promise<V2PriceTable> {
  const products = await listV2Products()
  const currentTables = await listPriceTables()

  const eligibleProducts = products.filter((p) => {
    if (p.active === false) return false
    if (fornecedorFilter === 'AMBOS') return true
    return normalizeFornecedor(p.fornecedor, p.bu, p.product_line, p.name) === fornecedorFilter
  })

  const items: V2PriceTableItem[] = copyAllProducts
    ? eligibleProducts.flatMap((p) => productToPriceTableItems(p, reajustePercent, valorPonto))
    : []

  const shouldBeDefault = isDefault || currentTables.length === 0

  const newTable = await savePriceTable({
    name,
    fornecedor: fornecedorFilter,
    reajuste_percent: reajustePercent,
    valor_ponto: valorPonto,
    items,
    active: true,
    is_default: shouldBeDefault,
  })

  if (shouldBeDefault && currentTables.length > 0) {
    await setDefaultPriceTable(newTable.id)
  }

  return newTable
}

/**
 * Adiciona produtos ou grades ausentes a uma Tabela de Preço existente
 */
export async function syncMissingProductsToPriceTable(
  tableId: string
): Promise<V2PriceTable | null> {
  const tables = await listPriceTables()
  const table = tables.find((t) => t.id === tableId)
  if (!table) return null

  const allProducts = await listV2Products()
  const tblForn = table.fornecedor || 'AMBOS'

  const existingKeys = new Set(
    (table.items || []).map(
      (i) =>
        `${i.product_id}::${i.variation_id || ''}::${(i.grade || '').toUpperCase()}::${(i.variacao || '').toUpperCase()}`
    )
  )

  const newItems: V2PriceTableItem[] = []
  for (const p of allProducts) {
    if (p.active === false) continue
    if (
      tblForn !== 'AMBOS' &&
      normalizeFornecedor(p.fornecedor, p.bu, p.product_line, p.name) !== tblForn
    ) {
      continue
    }
    const expanded = productToPriceTableItems(p, table.reajuste_percent, table.valor_ponto || 0)
    for (const candidate of expanded) {
      const k = `${candidate.product_id}::${candidate.variation_id || ''}::${(candidate.grade || '').toUpperCase()}::${(candidate.variacao || '').toUpperCase()}`
      if (!existingKeys.has(k)) {
        existingKeys.add(k)
        newItems.push(candidate)
      }
    }
  }

  if (newItems.length === 0) return table

  return savePriceTable({
    ...table,
    items: [...table.items, ...newItems],
  })
}

export async function updateProductPricesInPriceTables(
  productId: string,
  costPrice: number,
  salePrice: number
): Promise<void> {
  const tables = await listPriceTables()
  for (const table of tables) {
    let changed = false
    const updatedItems = (table.items || []).map((oldItem) => {
      if (oldItem.product_id !== productId || oldItem.variation_id) return oldItem
      changed = true
      const isMad = isMadressenzaItem(oldItem)
      return {
        ...oldItem,
        tabela_fabrica: costPrice,
        tabela_vendas_sul: salePrice,
        sugestao_vendas: calcSugestaoVendas(salePrice, table.reajuste_percent),
        ponto: isMad ? 0 : calcPonto(costPrice, table.valor_ponto || 0),
      }
    })
    if (changed) {
      await savePriceTable({
        ...table,
        items: updatedItems,
      })
    }
  }
}

// ─── FERRAMENTA DE IMPORTAÇÃO (PLANILHA 13 COLUNAS + XLS/XLSX/CSV/COLAR) ─────

export interface ParsedImportRow {
  sku?: string
  product_name: string
  grade?: string
  tabela_vendas_sul: number
  variacao?: string
  opcional?: string
  valor_venda_opcional?: number
  product_line: string
  fornecedor?: string
  cod_fornecedor?: string
  ncm?: string
  tabela_fabrica: number
  valor_fabrica_opcional?: number
  sugestao_vendas?: number
  cod_group7?: string
  bu?: string
  sheet_name?: string
}

export interface ImportParseSummary {
  rows: ParsedImportRow[]
  skippedZeroCount: number
  totalReadCount: number
  sheetNames: string[]
  ekoCount: number
  madressenzaCount: number
  groupedProductsCount: number
}

function normalizeHeaderToken(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim()
}

export function parseCurrencyValue(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : 0
  }
  if (raw === null || raw === undefined) return 0
  const str = String(raw).replace(/[R$\s]/g, '').trim()
  if (!str) return 0

  const lastComma = str.lastIndexOf(',')
  const lastDot = str.lastIndexOf('.')

  let normalized = str
  if (lastComma >= 0 && lastDot >= 0) {
    if (lastComma > lastDot) {
      normalized = str.replace(/\./g, '').replace(',', '.')
    } else {
      normalized = str.replace(/,/g, '')
    }
  } else if (lastComma >= 0) {
    normalized = str.replace(',', '.')
  } else if (lastDot >= 0) {
    const dotCount = (str.match(/\./g) || []).length
    if (dotCount > 1) {
      normalized = str.replace(/\./g, '')
    }
  }

  const val = parseFloat(normalized)
  return Number.isFinite(val) ? val : 0
}

interface ColumnMap {
  colSku: number
  colName: number
  colGrade: number
  colVenda: number
  colVariacao: number
  colOpcional: number
  colVendaOpc: number
  colLine: number
  colFornecedor: number
  colCodFornecedor: number
  colNcm: number
  colFabrica: number
  colFabricaOpc: number
  colSug: number
}

function detectColumnMap(headerCells: string[]): ColumnMap {
  const map: ColumnMap = {
    colSku: -1,
    colName: -1,
    colGrade: -1,
    colVenda: -1,
    colVariacao: -1,
    colOpcional: -1,
    colVendaOpc: -1,
    colLine: -1,
    colFornecedor: -1,
    colCodFornecedor: -1,
    colNcm: -1,
    colFabrica: -1,
    colFabricaOpc: -1,
    colSug: -1,
  }

  headerCells.forEach((rawCell, idx) => {
    const norm = normalizeHeaderToken(rawCell)
    if (!norm) return

    if (norm === 'ID' || norm === 'SKU' || norm === 'CODIGO SKU' || norm === 'COD SKU') {
      map.colSku = idx
    } else if (norm.includes('VALOR VENDA OPCIONAL') || norm.includes('VENDA OPCIONAL')) {
      map.colVendaOpc = idx
    } else if (norm.includes('VALOR FABRICA OPCIONAL') || norm.includes('FABRICA OPCIONAL')) {
      map.colFabricaOpc = idx
    } else if (
      norm.includes('COD. FORNECEDOR') ||
      norm.includes('COD FORNECEDOR') ||
      norm.includes('CODIGO FORNECEDOR') ||
      norm.includes('GROUP7') ||
      norm.includes('COD_GROUP')
    ) {
      map.colCodFornecedor = idx
    } else if (norm === 'FORNECEDOR' || norm === 'BU' || norm.startsWith('BU ')) {
      map.colFornecedor = idx
    } else if (norm === 'NCM') {
      map.colNcm = idx
    } else if (norm === 'GRADE' || norm.includes('DIMENS')) {
      map.colGrade = idx
    } else if (norm === 'VARIACAO' || norm === 'VARIACOES') {
      map.colVariacao = idx
    } else if (norm === 'OPCIONAL' || norm === 'OPCIONAIS') {
      map.colOpcional = idx
    } else if (norm.includes('SUGEST')) {
      map.colSug = idx
    } else if (norm.includes('FABRICA') || norm.includes('CUSTO')) {
      map.colFabrica = idx
    } else if (norm.includes('VALOR VENDA') || norm.includes('SUL') || norm === 'VENDA') {
      map.colVenda = idx
    } else if (norm.includes('LINHA')) {
      map.colLine = idx
    } else if (norm.includes('DESCRIC') || norm.includes('PRODUTO') || norm === 'NOME') {
      map.colName = idx
    }
  })

  return map
}

function hasValidHeader(map: ColumnMap): boolean {
  return map.colName >= 0 && (map.colVenda >= 0 || map.colFabrica >= 0 || map.colLine >= 0)
}

function cleanStr(val: unknown): string {
  if (val === null || val === undefined) return ''
  return String(val).trim()
}

function buildParsedRowFromCells(
  cells: string[],
  colMap: ColumnMap,
  sheetName?: string
): { row: ParsedImportRow | null; skippedZero: boolean } {
  const name = cleanStr(colMap.colName >= 0 ? cells[colMap.colName] : '')
  if (!name) return { row: null, skippedZero: false }

  const venda = colMap.colVenda >= 0 ? parseCurrencyValue(cells[colMap.colVenda]) : 0
  if (venda <= 0) {
    return { row: null, skippedZero: true }
  }

  const fabrica = colMap.colFabrica >= 0 ? parseCurrencyValue(cells[colMap.colFabrica]) : 0
  const vendaOpc = colMap.colVendaOpc >= 0 ? parseCurrencyValue(cells[colMap.colVendaOpc]) : 0
  const fabricaOpc = colMap.colFabricaOpc >= 0 ? parseCurrencyValue(cells[colMap.colFabricaOpc]) : 0
  const sug = colMap.colSug >= 0 ? parseCurrencyValue(cells[colMap.colSug]) : 0

  const lineRaw = cleanStr(colMap.colLine >= 0 ? cells[colMap.colLine] : '')
  const line = lineRaw || (sheetName ? sheetName.trim() : 'Geral')
  const fornecedorRaw = cleanStr(colMap.colFornecedor >= 0 ? cells[colMap.colFornecedor] : '')
  const fornecedor = normalizeFornecedor(fornecedorRaw, undefined, line, name)
  const codFornecedor = cleanStr(colMap.colCodFornecedor >= 0 ? cells[colMap.colCodFornecedor] : '')
  const sku = cleanStr(colMap.colSku >= 0 ? cells[colMap.colSku] : '')
  const grade = cleanStr(colMap.colGrade >= 0 ? cells[colMap.colGrade] : '')
  const variacao = cleanStr(colMap.colVariacao >= 0 ? cells[colMap.colVariacao] : '')
  const opcional = cleanStr(colMap.colOpcional >= 0 ? cells[colMap.colOpcional] : '')
  const ncm = cleanStr(colMap.colNcm >= 0 ? cells[colMap.colNcm] : '')

  return {
    skippedZero: false,
    row: {
      sku: sku || undefined,
      product_name: name,
      grade: grade || undefined,
      tabela_vendas_sul: venda,
      variacao: variacao || undefined,
      opcional: opcional || undefined,
      valor_venda_opcional: vendaOpc > 0 ? vendaOpc : undefined,
      product_line: line,
      fornecedor,
      cod_fornecedor: codFornecedor || undefined,
      ncm: ncm || undefined,
      tabela_fabrica: fabrica,
      valor_fabrica_opcional: fabricaOpc > 0 ? fabricaOpc : undefined,
      sugestao_vendas: sug > 0 ? sug : undefined,
      cod_group7: codFornecedor || undefined,
      bu: fornecedor,
      sheet_name: sheetName,
    },
  }
}

function countGroupedProducts(rows: ParsedImportRow[]): number {
  const keys = new Set<string>()
  for (const r of rows) {
    keys.add(
      buildProductGroupKey({
        fornecedor: r.fornecedor,
        bu: r.bu,
        product_line: r.product_line,
        name: r.product_name,
      })
    )
  }
  return keys.size
}

export function parseWorkbookImport(buffer: ArrayBuffer): ImportParseSummary {
  const wb = XLSX.read(buffer, { type: 'array' })
  const rows: ParsedImportRow[] = []
  let skippedZeroCount = 0
  let totalReadCount = 0
  let ekoCount = 0
  let madressenzaCount = 0

  for (const sheetName of wb.SheetNames) {
    const sheet = wb.Sheets[sheetName]
    if (!sheet) continue
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' })
    if (!matrix || matrix.length < 2) continue

    let headerIdx = -1
    let colMap: ColumnMap | null = null
    for (let r = 0; r < Math.min(5, matrix.length); r++) {
      const cells = (matrix[r] || []).map(cleanStr)
      const candidate = detectColumnMap(cells)
      if (hasValidHeader(candidate)) {
        headerIdx = r
        colMap = candidate
        break
      }
    }

    if (headerIdx < 0 || !colMap) continue

    for (let r = headerIdx + 1; r < matrix.length; r++) {
      const rawRow = matrix[r]
      if (!rawRow || rawRow.length === 0) continue
      const cells = rawRow.map((cell) => {
        if (typeof cell === 'number') return String(cell)
        return cleanStr(cell)
      })
      if (cells.every((c) => !c)) continue

      totalReadCount++
      const { row, skippedZero } = buildParsedRowFromCells(cells, colMap, sheetName)
      if (skippedZero) {
        skippedZeroCount++
        continue
      }
      if (row) {
        rows.push(row)
        if (row.fornecedor === 'MADRESSENZA') madressenzaCount++
        else ekoCount++
      }
    }
  }

  return {
    rows,
    skippedZeroCount,
    totalReadCount,
    sheetNames: wb.SheetNames,
    ekoCount,
    madressenzaCount,
    groupedProductsCount: countGroupedProducts(rows),
  }
}

export function parseImportTextDetailed(rawText: string): ImportParseSummary {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  if (lines.length === 0) {
    return {
      rows: [],
      skippedZeroCount: 0,
      totalReadCount: 0,
      sheetNames: [],
      ekoCount: 0,
      madressenzaCount: 0,
      groupedProductsCount: 0,
    }
  }

  const splitCols = (line: string): string[] => {
    let cols: string[] = []
    if (line.includes('\t')) cols = line.split('\t')
    else if (line.includes(';')) cols = line.split(';')
    else cols = line.split(/\s{2,}/)
    return cols.map((c) => c.trim().replace(/^"|"$/g, ''))
  }

  const headerCols = splitCols(lines[0])
  const headerMap = detectColumnMap(headerCols)
  const isHeader = hasValidHeader(headerMap)

  const rows: ParsedImportRow[] = []
  let skippedZeroCount = 0
  let totalReadCount = 0
  let ekoCount = 0
  let madressenzaCount = 0

  const dataLines = isHeader ? lines.slice(1) : lines

  for (const line of dataLines) {
    const cols = splitCols(line)
    if (cols.length < 2) continue
    totalReadCount++

    if (isHeader) {
      const { row, skippedZero } = buildParsedRowFromCells(cols, headerMap)
      if (skippedZero) {
        skippedZeroCount++
        continue
      }
      if (row) {
        rows.push(row)
        if (row.fornecedor === 'MADRESSENZA') madressenzaCount++
        else ekoCount++
      }
      continue
    }

    let row: ParsedImportRow | null = null
    if (cols.length >= 11) {
      const venda = parseCurrencyValue(cols[3])
      if (venda <= 0) {
        skippedZeroCount++
        continue
      }
      const lineVal = cleanStr(cols[7]) || 'Geral'
      const forn = normalizeFornecedor(cols[8], undefined, lineVal, cols[1])
      const codForn = cleanStr(cols[9])
      const fabOpc = parseCurrencyValue(cols[12])
      const vendaOpc = parseCurrencyValue(cols[6])
      row = {
        sku: cleanStr(cols[0]) || undefined,
        product_name: cleanStr(cols[1]),
        grade: cleanStr(cols[2]) || undefined,
        tabela_vendas_sul: venda,
        variacao: cleanStr(cols[4]) || undefined,
        opcional: cleanStr(cols[5]) || undefined,
        valor_venda_opcional: vendaOpc > 0 ? vendaOpc : undefined,
        product_line: lineVal,
        fornecedor: forn,
        cod_fornecedor: codForn || undefined,
        ncm: cleanStr(cols[10]) || undefined,
        tabela_fabrica: parseCurrencyValue(cols[11]),
        valor_fabrica_opcional: fabOpc > 0 ? fabOpc : undefined,
        cod_group7: codForn || undefined,
        bu: forn,
      }
    } else {
      let sku = ''
      let name = ''
      let lineName = ''
      let codFornecedor = ''
      let fornecedor = ''
      let fab = 0
      let sul = 0
      let sug = 0

      if (cols.length === 4) {
        name = cols[0] || ''
        lineName = cols[1] || ''
        fab = parseCurrencyValue(cols[2])
        sul = parseCurrencyValue(cols[3])
      } else if (cols.length === 5) {
        if (
          cols[0].toUpperCase().startsWith('EKO-') ||
          cols[0].toUpperCase().startsWith('MAD-') ||
          cols[0].toUpperCase().startsWith('PRD-')
        ) {
          sku = cols[0]
          name = cols[1] || ''
          lineName = cols[2] || ''
          fab = parseCurrencyValue(cols[3])
          sul = parseCurrencyValue(cols[4])
        } else {
          name = cols[0] || ''
          lineName = cols[1] || ''
          fab = parseCurrencyValue(cols[2])
          sul = parseCurrencyValue(cols[3])
          sug = parseCurrencyValue(cols[4])
        }
      } else if (cols.length === 6) {
        const p4 = parseCurrencyValue(cols[4])
        const p5 = parseCurrencyValue(cols[5])
        const p2 = parseCurrencyValue(cols[2])
        const p3 = parseCurrencyValue(cols[3])

        if (p4 > 0 || p5 > 0) {
          codFornecedor = cols[0] || ''
          fornecedor = cols[1] || ''
          name = cols[2] || ''
          lineName = cols[3] || ''
          fab = p4
          sul = p5
        } else if (p2 > 0 || p3 > 0) {
          name = cols[0] || ''
          lineName = cols[1] || ''
          fab = p2
          sul = p3
          codFornecedor = cols[4] || ''
          fornecedor = cols[5] || ''
        } else {
          sku = cols[0]
          name = cols[1] || ''
          lineName = cols[2] || ''
          fab = parseCurrencyValue(cols[3])
          sul = parseCurrencyValue(cols[4])
          sug = parseCurrencyValue(cols[5])
        }
      } else if (cols.length >= 7) {
        const hasSku =
          cols[0].toUpperCase().startsWith('EKO-') ||
          cols[0].toUpperCase().startsWith('MAD-') ||
          cols[0].toUpperCase().startsWith('PRD-')
        if (hasSku) {
          sku = cols[0]
          name = cols[1] || ''
          lineName = cols[2] || ''
          fab = parseCurrencyValue(cols[3])
          sul = parseCurrencyValue(cols[4])
          codFornecedor = cols[5] || ''
          fornecedor = cols[6] || ''
          if (cols[7]) sug = parseCurrencyValue(cols[7])
        } else {
          codFornecedor = cols[0] || ''
          fornecedor = cols[1] || ''
          name = cols[2] || ''
          lineName = cols[3] || ''
          fab = parseCurrencyValue(cols[4])
          sul = parseCurrencyValue(cols[5])
          if (cols[6]) sug = parseCurrencyValue(cols[6])
        }
      }

      if (name) {
        if (sul <= 0) {
          skippedZeroCount++
          continue
        }
        const resolvedForn = normalizeFornecedor(fornecedor, undefined, lineName, name)
        row = {
          sku: sku || undefined,
          product_name: name,
          product_line: lineName || 'Geral',
          fornecedor: resolvedForn,
          cod_fornecedor: codFornecedor || undefined,
          cod_group7: codFornecedor || undefined,
          bu: resolvedForn,
          tabela_fabrica: fab,
          tabela_vendas_sul: sul,
          sugestao_vendas: sug > 0 ? sug : undefined,
        }
      }
    }

    if (row && row.product_name) {
      rows.push(row)
      if (row.fornecedor === 'MADRESSENZA') madressenzaCount++
      else ekoCount++
    }
  }

  return {
    rows,
    skippedZeroCount,
    totalReadCount,
    sheetNames: ['Texto Colado'],
    ekoCount,
    madressenzaCount,
    groupedProductsCount: countGroupedProducts(rows),
  }
}

export function parseImportText(rawText: string): ParsedImportRow[] {
  return parseImportTextDetailed(rawText).rows
}

export interface ExecuteImportOptions {
  replaceTableItems?: boolean
  createNewTableName?: string
  newTableFornecedor?: PriceTableFornecedor
}

/**
 * Executa a importação agrupando os produtos como GRADE:
 * 1. Agrupa as linhas válidas por (FORNECEDOR | LINHA | DESCRIÇÃO):
 *    - Produtos com múltiplas grades/variações viram 1 Produto Pai (`type: 'VARIACAO'`) com `variations`.
 *    - Produtos de item único viram 1 Produto Simples (`type: 'SIMPLES'`).
 * 2. Grava em lote em `bemaviv_produtos` (retornando `productSaveError` se o Supabase falhar).
 * 3. Popula a Tabela de Preço com cada linha da grade vinculada a `(product_id, variation_id)`.
 */
export async function executeImportToCatalogAndTable(
  rows: ParsedImportRow[],
  targetTableId: string,
  options?: ExecuteImportOptions
): Promise<{
  registeredCount: number
  updatedCount: number
  skippedCount: number
  priceItemsCount: number
  productSaveError: string | null
  table: V2PriceTable
}> {
  const validRows = rows.filter(
    (r) => Number(r.tabela_vendas_sul) > 0 && Boolean(r.product_name?.trim())
  )
  const skippedCount = rows.length - validRows.length

  const existingProducts = await listV2Products()
  const byGroupKey = new Map<string, V2Product>()
  let maxEkoSeq = 0
  let maxMadSeq = 0

  for (const p of existingProducts) {
    byGroupKey.set(buildProductGroupKey(p), p)
    if (p.code_sku) {
      const upperSku = p.code_sku.toUpperCase()
      const numMatch = upperSku.match(/(\d+)$/)
      if (numMatch) {
        const n = parseInt(numMatch[1], 10)
        if (!isNaN(n)) {
          if (upperSku.startsWith('MAD-PRD')) maxMadSeq = Math.max(maxMadSeq, n)
          else maxEkoSeq = Math.max(maxEkoSeq, n)
        }
      }
    }
  }

  // Agrupar linhas da planilha por Produto Pai (FORNECEDOR | LINHA | DESCRIÇÃO)
  const rowGroups = new Map<string, ParsedImportRow[]>()
  for (const r of validRows) {
    const gk = buildProductGroupKey({
      fornecedor: r.fornecedor,
      bu: r.bu,
      product_line: r.product_line,
      name: r.product_name,
    })
    const arr = rowGroups.get(gk)
    if (arr) arr.push(r)
    else rowGroups.set(gk, [r])
  }

  let registeredCount = 0
  let updatedCount = 0
  const toSaveBatch: V2Product[] = []
  const nowIso = new Date().toISOString()
  let groupIdx = 0

  for (const [groupKey, groupRows] of rowGroups.entries()) {
    const first = groupRows[0]
    const fornecedor = normalizeFornecedor(
      first.fornecedor,
      first.bu,
      first.product_line,
      first.product_name
    )
    const found = byGroupKey.get(groupKey)

    const parentId = found?.id || `prod-${Date.now()}-${groupIdx++}`
    let parentSku = found?.code_sku || ''
    if (!parentSku) {
      const prefix = getSkuPrefixForFornecedor(fornecedor)
      const seq = prefix === 'MAD-PRD' ? ++maxMadSeq : ++maxEkoSeq
      parentSku = `${prefix}-${String(seq).padStart(3, '0')}`
    }

    const codFornecedor =
      groupRows.map((r) => r.cod_fornecedor || r.cod_group7).find(Boolean) ||
      found?.cod_fornecedor ||
      found?.cod_group7 ||
      null
    const ncm = groupRows.map((r) => r.ncm).find(Boolean) || found?.ncm || null
    const opcNomePadrao =
      groupRows.map((r) => r.opcional).find(Boolean) || found?.opcional_nome || null

    const minSale = Math.min(...groupRows.map((r) => Number(r.tabela_vendas_sul) || 0))
    const positiveCosts = groupRows.map((r) => Number(r.tabela_fabrica) || 0).filter((c) => c > 0)
    const minCost = positiveCosts.length > 0 ? Math.min(...positiveCosts) : 0

    const existingVarsMap = new Map<string, ProductVariation>()
    if (found?.variations) {
      for (const ev of found.variations) {
        const vk = `${(ev.grade || ev.name || '').toUpperCase()}::${(ev.variacao || '').toUpperCase()}`
        existingVarsMap.set(vk, ev)
      }
    }

    const hasGrade =
      groupRows.length > 1 ||
      Boolean(first.grade) ||
      Boolean(first.variacao) ||
      found?.type === 'VARIACAO'

    let productToSave: V2Product

    if (groupRows.length > 1 || found?.type === 'VARIACAO') {
      const variations: ProductVariation[] = groupRows.map((gr, vIdx) => {
        const vk = `${(gr.grade || '').toUpperCase()}::${(gr.variacao || '').toUpperCase()}`
        const prevVar = existingVarsMap.get(vk)
        const label =
          formatGradeVariacaoLabel(gr.grade, gr.variacao) || `Opção ${vIdx + 1}`
        return {
          id: prevVar?.id || `var-${parentId}-${vIdx + 1}`,
          name: label,
          sku: gr.sku?.trim() || prevVar?.sku || `${parentSku}-G${vIdx + 1}`,
          grade: gr.grade || null,
          variacao: gr.variacao || null,
          cost_price: Number(gr.tabela_fabrica) || 0,
          sale_price: Number(gr.tabela_vendas_sul) || 0,
          opcional_nome: gr.opcional || null,
          opcional_valor_fabrica: Number(gr.valor_fabrica_opcional) || 0,
          opcional_valor_venda: Number(gr.valor_venda_opcional) || 0,
        }
      })

      productToSave = {
        id: parentId,
        code_sku: parentSku,
        name: first.product_name.trim(),
        type: 'VARIACAO',
        product_line: first.product_line || found?.product_line || 'Geral',
        grade: `${variations.length} opções`,
        variacao: null,
        opcional_nome: opcNomePadrao,
        opcional_valor_fabrica:
          Number(groupRows.find((r) => r.valor_fabrica_opcional)?.valor_fabrica_opcional) || 0,
        opcional_valor_venda:
          Number(groupRows.find((r) => r.valor_venda_opcional)?.valor_venda_opcional) || 0,
        fornecedor,
        cod_fornecedor: codFornecedor,
        ncm,
        cod_group7: codFornecedor,
        bu: fornecedor,
        unit: found?.unit || 'UN',
        cost_price: minCost,
        sale_price: minSale,
        variations,
        active: true,
        created_at: found?.created_at || nowIso,
      }
    } else {
      productToSave = {
        id: parentId,
        code_sku: first.sku?.trim() || parentSku,
        name: first.product_name.trim(),
        type: 'SIMPLES',
        product_line: first.product_line || found?.product_line || 'Geral',
        grade: first.grade || null,
        variacao: first.variacao || null,
        opcional_nome: first.opcional || null,
        opcional_valor_fabrica: Number(first.valor_fabrica_opcional) || 0,
        opcional_valor_venda: Number(first.valor_venda_opcional) || 0,
        fornecedor,
        cod_fornecedor: codFornecedor,
        ncm,
        cod_group7: codFornecedor,
        bu: fornecedor,
        unit: found?.unit || 'UN',
        cost_price: Number(first.tabela_fabrica) || 0,
        sale_price: Number(first.tabela_vendas_sul) || 0,
        variations: hasGrade ? undefined : undefined,
        active: true,
        created_at: found?.created_at || nowIso,
      }
    }

    if (found) updatedCount++
    else registeredCount++

    byGroupKey.set(groupKey, productToSave)
    toSaveBatch.push(productToSave)
  }

  if (toSaveBatch.length > 0) {
    await saveV2ProductsBatch(toSaveBatch)
  }
  const productSaveError = lastSaveProductError

  // Agora monta ou atualiza a Tabela de Preço alvo expandindo cada variação em linhas vinculadas
  const tables = await listPriceTables()
  let targetTable = tables.find((t) => t.id === targetTableId) || null

  const buildItemsForTable = (
    prods: V2Product[],
    reajuste: number,
    valorPonto: number,
    fornFilter: PriceTableFornecedor
  ): V2PriceTableItem[] => {
    return prods
      .filter(
        (p) =>
          fornFilter === 'AMBOS' ||
          normalizeFornecedor(p.fornecedor, p.bu, p.product_line, p.name) === fornFilter
      )
      .flatMap((p) => productToPriceTableItems(p, reajuste, valorPonto))
  }

  if (options?.createNewTableName?.trim()) {
    const newTblForn = options.newTableFornecedor || 'AMBOS'
    const newItems = buildItemsForTable(toSaveBatch, 0, 3000, newTblForn)
    targetTable = await savePriceTable({
      name: options.createNewTableName.trim(),
      fornecedor: newTblForn,
      reajuste_percent: 0,
      valor_ponto: 3000,
      items: newItems,
      active: true,
      is_default: tables.length === 0,
    })
  } else if (!targetTable) {
    const newItems = buildItemsForTable(toSaveBatch, 0, 3000, 'AMBOS')
    targetTable = await savePriceTable({
      name: 'Tabela de Preço Principal 2026',
      fornecedor: 'AMBOS',
      reajuste_percent: 0,
      valor_ponto: 3000,
      items: newItems,
      active: true,
      is_default: true,
    })
  } else if (options?.replaceTableItems) {
    const tblForn = targetTable.fornecedor || 'AMBOS'
    const replacedItems = buildItemsForTable(
      toSaveBatch,
      targetTable.reajuste_percent,
      targetTable.valor_ponto || 0,
      tblForn
    )
    targetTable = await savePriceTable({
      ...targetTable,
      items: replacedItems,
    })
  } else {
    const tblForn = targetTable.fornecedor || 'AMBOS'
    const freshImportedItems = buildItemsForTable(
      toSaveBatch,
      targetTable.reajuste_percent,
      targetTable.valor_ponto || 0,
      tblForn
    )
    const freshByKey = new Map<string, V2PriceTableItem>()
    for (const fi of freshImportedItems) {
      const k = `${fi.product_id}::${fi.variation_id || ''}::${(fi.grade || '').toUpperCase()}`
      freshByKey.set(k, fi)
    }

    const keptKeys = new Set<string>()
    const mergedExisting = (targetTable.items || []).map((old) => {
      const k = `${old.product_id}::${old.variation_id || ''}::${(old.grade || '').toUpperCase()}`
      keptKeys.add(k)
      return freshByKey.get(k) || old
    })
    const remainingFresh = freshImportedItems.filter((fi) => {
      const k = `${fi.product_id}::${fi.variation_id || ''}::${(fi.grade || '').toUpperCase()}`
      return !keptKeys.has(k)
    })

    targetTable = await savePriceTable({
      ...targetTable,
      items: [...mergedExisting, ...remainingFresh],
    })
  }

  return {
    registeredCount,
    updatedCount,
    skippedCount,
    priceItemsCount: targetTable.items.length,
    productSaveError,
    table: targetTable,
  }
}

// ─── EXPORTAÇÃO DE TABELA DE PREÇO PARA CSV ──────────────────────────────────

export function exportPriceTableToCSV(table: V2PriceTable): void {
  const headers = [
    'SKU',
    'FORNECEDOR',
    'COD. FORNECEDOR',
    'DESCRIÇÃO PRODUTO',
    'LINHA DO PRODUTO',
    'GRADE',
    'VARIAÇÃO',
    'OPCIONAL',
    'VALOR FÁBRICA (R$)',
    'PONTO',
    'VALOR VENDA (R$)',
    'SUGESTÃO DE VENDAS (R$)',
    'VALOR FÁBRICA OPCIONAL (R$)',
    'VALOR VENDA OPCIONAL (R$)',
    'SUGESTÃO VENDA OPCIONAL (R$)',
    'NCM',
  ]

  const rows = (table.items || []).map((item) => {
    const isMad = isMadressenzaItem(item)
    const ponto = isMad ? 0 : calcPonto(item.tabela_fabrica, table.valor_ponto || 0)
    const forn = normalizeFornecedor(item.fornecedor, item.bu, item.product_line, item.product_name)
    const valOpcVenda = Number(item.valor_venda_opcional) || 0
    const sugOpc = valOpcVenda > 0 ? calcSugestaoVendas(valOpcVenda, table.reajuste_percent) : 0

    return [
      `"${item.sku || ''}"`,
      `"${forn}"`,
      `"${item.cod_fornecedor || item.cod_group7 || ''}"`,
      `"${(item.product_name || '').replace(/"/g, '""')}"`,
      `"${(item.product_line || '').replace(/"/g, '""')}"`,
      `"${(item.grade || '').replace(/"/g, '""')}"`,
      `"${(item.variacao || '').replace(/"/g, '""')}"`,
      `"${(item.opcional || '').replace(/"/g, '""')}"`,
      `"${(item.tabela_fabrica || 0).toFixed(2).replace('.', ',')}"`,
      `"${!isMad && table.valor_ponto && table.valor_ponto > 0 ? formatPonto(ponto) : '0,00000'}"`,
      `"${(item.tabela_vendas_sul || 0).toFixed(2).replace('.', ',')}"`,
      `"${(item.sugestao_vendas || 0).toFixed(2).replace('.', ',')}"`,
      `"${(item.valor_fabrica_opcional || 0).toFixed(2).replace('.', ',')}"`,
      `"${valOpcVenda.toFixed(2).replace('.', ',')}"`,
      `"${sugOpc.toFixed(2).replace('.', ',')}"`,
      `"${item.ncm || ''}"`,
    ].join(';')
  })

  const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\n')
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.setAttribute('href', url)
  link.setAttribute(
    'download',
    `TabelaPreco_${(table.name || 'Export').replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.csv`
  )
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}

export async function saveStructuredPriceTable(doc: {
  versao: string
  titulo: string
  regras_comerciais: Record<string, unknown>
  tabelas_matriz: Record<string, unknown>
  items_planos: ParsedImportRow[]
}): Promise<V2PriceTable> {
  const tableId = 'tbl-' + doc.versao.toLowerCase().replace(/[^a-z0-9]/g, '_')
  const valorPontoPadrao = 3000

  const items: V2PriceTableItem[] = doc.items_planos
    .filter((item) => item.tabela_vendas_sul > 0)
    .map((item) => {
      const forn = normalizeFornecedor(item.fornecedor, item.bu, item.product_line, item.product_name)
      const isMad = forn === 'MADRESSENZA'
      return {
        product_id: 'prd-' + Math.random().toString(36).substring(2, 9),
        sku: item.sku || 'SKU',
        product_name: item.product_name,
        product_line: item.product_line,
        grade: item.grade || null,
        variacao: item.variacao || null,
        opcional: item.opcional || null,
        valor_venda_opcional: item.valor_venda_opcional || 0,
        valor_fabrica_opcional: item.valor_fabrica_opcional || 0,
        fornecedor: forn,
        bu: forn,
        cod_fornecedor: item.cod_fornecedor || item.cod_group7 || null,
        cod_group7: item.cod_group7 || item.cod_fornecedor || null,
        ncm: item.ncm || null,
        tabela_fabrica: item.tabela_fabrica,
        tabela_vendas_sul: item.tabela_vendas_sul,
        sugestao_vendas: item.tabela_vendas_sul,
        ponto: isMad ? 0 : calcPonto(item.tabela_fabrica, valorPontoPadrao),
      }
    })

  const priceTable: V2PriceTable = {
    id: tableId,
    name: doc.titulo,
    fornecedor: inferTableFornecedor(items),
    reajuste_percent: 0,
    valor_ponto: valorPontoPadrao,
    items,
    active: true,
    is_default: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }

  if (supabase) {
    try {
      const payload: Record<string, unknown> = {
        id: priceTable.id,
        nome: doc.titulo,
        name: doc.titulo,
        versao: doc.versao,
        regras_comerciais: doc.regras_comerciais,
        tabelas_matriz: doc.tabelas_matriz,
        items: priceTable.items,
        ativa: true,
        active: true,
        is_default: true,
        metadata: {
          total_itens: items.length,
          categorias: Object.keys(doc.tabelas_matriz),
          regras_comerciais: doc.regras_comerciais,
          fornecedor: priceTable.fornecedor,
        },
        updated_at: new Date().toISOString(),
      }
      await supabase.from(SUPABASE_TABLE).upsert(payload)
    } catch (e) {
      console.warn('Erro ao salvar no Supabase:', e)
    }
  }

  await savePriceTable(priceTable)
  await setDefaultPriceTable(priceTable.id)

  return priceTable
}
