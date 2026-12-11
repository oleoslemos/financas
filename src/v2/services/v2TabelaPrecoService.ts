import * as XLSX from 'xlsx'
import { supabase } from '../../lib/supabaseClient'
import {
  listV2Products,
  saveV2ProductsBatch,
  normalizeFornecedor,
  buildProductCompositeKey,
  getSkuPrefixForFornecedor,
  V2Product,
  FornecedorTipo,
} from './v2ProdutosService'

// ─── TYPES ───────────────────────────────────────────────────────────────────

export type PriceTableFornecedor = FornecedorTipo | 'AMBOS'

export interface V2PriceTableItem {
  product_id: string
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
  return normalizeFornecedor(item.fornecedor, item.bu, item.product_line, item.product_name) === 'MADRESSENZA'
}

export function inferTableFornecedor(items: V2PriceTableItem[], explicit?: string | null): PriceTableFornecedor {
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
 * Cálculo: Tabela Vendas Sul + % Reajuste
 * Regra determinística formal (B1):
 * - base = vendas_sul * (1 + reajuste/100)
 * - v = trunc(base)
 * - u = v mod 10
 * - se u = 0: mantém v (já termina em 0)
 * - se 1 <= u <= 5: v - u + 5 (arredonda para final 5)
 * - se 6 <= u <= 9: v - u + 10 (arredonda para a próxima dezena)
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

/**
 * Regra: "Tabela Fábrica (R$)" / "Valor Ponto" = Resultado com 5 casas decimais.
 */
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
          const meta = (t.metadata && typeof t.metadata === 'object' ? t.metadata : {}) as Record<string, unknown>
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

  // Fallback se coluna fornecedor ainda não existir em bemaviv_tabela_preco
  if (error.message?.includes('fornecedor')) {
    const { fornecedor: _omit, ...fallbackPayload } = payload
    void _omit
    const { error: retryErr } = await supabase.from(SUPABASE_TABLE).upsert(fallbackPayload)
    if (!retryErr) return null
    return `[savePriceTable] ERRO ao salvar em "${SUPABASE_TABLE}": ${retryErr.message}`
  }

  return `[savePriceTable] ERRO ao salvar em "${SUPABASE_TABLE}": ${error.message} (code: ${error.code}, details: ${error.details}, hint: ${error.hint})`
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

function productToPriceTableItem(
  p: V2Product,
  reajustePercent: number,
  valorPonto: number
): V2PriceTableItem {
  const forn = normalizeFornecedor(p.fornecedor, p.bu, p.product_line, p.name)
  const isMad = forn === 'MADRESSENZA'
  const valOpcVenda = Number(p.opcional_valor_venda) || 0
  return {
    product_id: p.id,
    sku: p.code_sku || 'SKU',
    product_name: p.name,
    product_line: p.product_line || 'Geral',
    grade: p.grade || null,
    variacao: p.variacao || null,
    opcional: p.opcional_nome || null,
    valor_venda_opcional: valOpcVenda,
    valor_fabrica_opcional: Number(p.opcional_valor_fabrica) || 0,
    sugestao_vendas_opcional: valOpcVenda > 0 ? calcSugestaoVendas(valOpcVenda, reajustePercent) : 0,
    fornecedor: forn,
    cod_fornecedor: p.cod_fornecedor || p.cod_group7 || null,
    ncm: p.ncm || null,
    cod_group7: p.cod_group7 || p.cod_fornecedor || undefined,
    bu: forn,
    tabela_fabrica: p.cost_price || 0,
    tabela_vendas_sul: p.sale_price || 0,
    sugestao_vendas: calcSugestaoVendas(p.sale_price || 0, reajustePercent),
    ponto: isMad ? 0 : calcPonto(p.cost_price || 0, valorPonto),
  }
}

/**
 * Cria uma nova Tabela de Preço incluindo os produtos já cadastrados no menu Produtos
 * (com suporte a separação por fornecedor: AMBOS, EKO'7 ou MADRESSENZA).
 */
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
    ? eligibleProducts.map((p) => productToPriceTableItem(p, reajustePercent, valorPonto))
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
 * Adiciona produtos ausentes a uma Tabela de Preço existente com 1 clique
 */
export async function syncMissingProductsToPriceTable(tableId: string): Promise<V2PriceTable | null> {
  const tables = await listPriceTables()
  const table = tables.find((t) => t.id === tableId)
  if (!table) return null

  const allProducts = await listV2Products()
  const existingProductIds = new Set(table.items.map((i) => i.product_id))
  const tblForn = table.fornecedor || 'AMBOS'

  const missingProducts = allProducts.filter((p) => {
    if (p.active === false || existingProductIds.has(p.id)) return false
    if (tblForn === 'AMBOS') return true
    return normalizeFornecedor(p.fornecedor, p.bu, p.product_line, p.name) === tblForn
  })

  if (missingProducts.length === 0) return table

  const newItems = missingProducts.map((p) =>
    productToPriceTableItem(p, table.reajuste_percent, table.valor_ponto || 0)
  )

  return savePriceTable({
    ...table,
    items: [...table.items, ...newItems],
  })
}

/**
 * Atualiza os preços de fábrica e venda de um produto em todas as tabelas de preço ativas,
 * recalculando sugestão de vendas e pontuação.
 */
export async function updateProductPricesInPriceTables(
  productId: string,
  costPrice: number,
  salePrice: number
): Promise<void> {
  const tables = await listPriceTables()
  for (const table of tables) {
    const itemIndex = (table.items || []).findIndex((i) => i.product_id === productId)
    if (itemIndex >= 0) {
      const updatedItems = [...table.items]
      const oldItem = updatedItems[itemIndex]
      const isMad = isMadressenzaItem(oldItem)
      updatedItems[itemIndex] = {
        ...oldItem,
        tabela_fabrica: costPrice,
        tabela_vendas_sul: salePrice,
        sugestao_vendas: calcSugestaoVendas(salePrice, table.reajuste_percent),
        ponto: isMad ? 0 : calcPonto(costPrice, table.valor_ponto || 0),
      }
      await savePriceTable({
        ...table,
        items: updatedItems,
      })
    }
  }
}

// ─── FERRAMENTA DE IMPORTAÇÃO (PLANILHA 13 COLUNAS + XLS/XLSX/CSV/COLAR) ─────

export interface ParsedImportRow {
  sku?: string // ID / SKU
  product_name: string // DESCRIÇÃO
  grade?: string // GRADE
  tabela_vendas_sul: number // VALOR VENDA
  variacao?: string // VARIAÇÃO
  opcional?: string // OPCIONAL
  valor_venda_opcional?: number // VALOR VENDA OPCIONAL
  product_line: string // LINHA
  fornecedor?: string // FORNECEDOR
  cod_fornecedor?: string // COD. FORNECEDOR
  ncm?: string // NCM
  tabela_fabrica: number // VALOR FÁBRICA
  valor_fabrica_opcional?: number // VALOR FÁBRICA OPCIONAL
  sugestao_vendas?: number
  // Legado mantido para compatibilidade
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
      // Formato BR: 1.234,56
      normalized = str.replace(/\./g, '').replace(',', '.')
    } else {
      // Formato US: 1,234.56
      normalized = str.replace(/,/g, '')
    }
  } else if (lastComma >= 0) {
    // Vírgula decimal: 1234,56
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

    // Regras específicas ANTES das genéricas (evita colisão entre OPCIONAL vs VALOR VENDA OPCIONAL etc.)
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
    // Regra de negócio: itens com VALOR VENDA = 0 devem ser desconsiderados na importação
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

/**
 * Faz o parse de um arquivo .xlsx / .xls / .csv (todas as abas) no formato novo de 13 colunas
 * ou formatos legados compatíveis, desconsiderando itens com VALOR VENDA = 0.
 */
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

    // Encontrar linha de cabeçalho (normalmente linha 0)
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
  }
}

/**
 * Parse detalhado de texto colado (CSV, TSV ou espaços duplos) com contagem de itens zerados ignorados.
 */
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

    // Fallback posicional sem cabeçalho:
    // Se tiver >= 11 colunas, assume a nova estrutura de 13 colunas:
    // ID | DESCRIÇÃO | GRADE | VALOR VENDA | VARIAÇÃO | OPCIONAL | VALOR VENDA OPCIONAL | LINHA | FORNECEDOR | COD. FORNECEDOR | NCM | VALOR FÁBRICA | VALOR FÁBRICA OPCIONAL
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
      // Formatos legados de 4-7 colunas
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
        if (cols[0].toUpperCase().startsWith('EKO-') || cols[0].toUpperCase().startsWith('MAD-') || cols[0].toUpperCase().startsWith('PRD-')) {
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
 * Executa a importação em lote:
 * 1. Cadastra novos produtos ou atualiza existentes em bemaviv_produtos (sem duplicar linhas/grades/variações).
 * 2. Atualiza ou substitui os itens da Tabela de Preço alvo (ou cria uma nova tabela se solicitado).
 */
export async function executeImportToCatalogAndTable(
  rows: ParsedImportRow[],
  targetTableId: string,
  options?: ExecuteImportOptions
): Promise<{ registeredCount: number; updatedCount: number; skippedCount: number; table: V2PriceTable }> {
  const validRows = rows.filter((r) => Number(r.tabela_vendas_sul) > 0 && Boolean(r.product_name?.trim()))
  const skippedCount = rows.length - validRows.length

  const existingProducts = await listV2Products()

  // Índices para evitar colisões (chave composta = FORNECEDOR | LINHA | DESCRIÇÃO | GRADE | VARIAÇÃO)
  const bySku = new Map<string, V2Product>()
  const byComposite = new Map<string, V2Product>()
  let maxEkoSeq = 0
  let maxMadSeq = 0

  for (const p of existingProducts) {
    if (p.code_sku) {
      const upperSku = p.code_sku.toUpperCase()
      bySku.set(upperSku, p)
      const numMatch = upperSku.match(/(\d+)$/)
      if (numMatch) {
        const n = parseInt(numMatch[1], 10)
        if (!isNaN(n)) {
          if (upperSku.startsWith('MAD-PRD')) maxMadSeq = Math.max(maxMadSeq, n)
          else maxEkoSeq = Math.max(maxEkoSeq, n)
        }
      }
    }
    byComposite.set(buildProductCompositeKey(p), p)
  }

  let registeredCount = 0
  let updatedCount = 0
  const toSaveBatch: V2Product[] = []
  const importedProductsOrder: V2Product[] = []
  const nowIso = new Date().toISOString()

  validRows.forEach((row, idx) => {
    const fornecedor = normalizeFornecedor(row.fornecedor, row.bu, row.product_line, row.product_name)
    const codFornecedor = row.cod_fornecedor || row.cod_group7 || null
    const rowKey = buildProductCompositeKey({
      fornecedor,
      product_line: row.product_line,
      name: row.product_name,
      grade: row.grade,
      variacao: row.variacao,
    })

    const found =
      (row.sku ? bySku.get(row.sku.trim().toUpperCase()) : undefined) ||
      byComposite.get(rowKey)

    if (!found) {
      const prefix = getSkuPrefixForFornecedor(fornecedor)
      const seq = prefix === 'MAD-PRD' ? ++maxMadSeq : ++maxEkoSeq
      const generatedSku = row.sku?.trim() || `${prefix}-${String(seq).padStart(3, '0')}`
      const newProduct: V2Product = {
        id: `prod-${Date.now()}-${idx}`,
        code_sku: generatedSku,
        name: row.product_name.trim(),
        type: 'SIMPLES',
        product_line: row.product_line || 'Geral',
        grade: row.grade || null,
        variacao: row.variacao || null,
        opcional_nome: row.opcional || null,
        opcional_valor_venda: row.valor_venda_opcional ?? 0,
        opcional_valor_fabrica: row.valor_fabrica_opcional ?? 0,
        fornecedor,
        cod_fornecedor: codFornecedor,
        ncm: row.ncm || null,
        cod_group7: codFornecedor,
        bu: fornecedor,
        unit: 'UN',
        cost_price: row.tabela_fabrica || 0,
        sale_price: row.tabela_vendas_sul || 0,
        active: true,
        created_at: nowIso,
      }
      bySku.set(newProduct.code_sku.toUpperCase(), newProduct)
      byComposite.set(rowKey, newProduct)
      toSaveBatch.push(newProduct)
      importedProductsOrder.push(newProduct)
      registeredCount++
    } else {
      const updatedProduct: V2Product = {
        ...found,
        product_line: row.product_line || found.product_line,
        grade: row.grade !== undefined ? row.grade || null : found.grade,
        variacao: row.variacao !== undefined ? row.variacao || null : found.variacao,
        opcional_nome: row.opcional !== undefined ? row.opcional || null : found.opcional_nome,
        opcional_valor_venda:
          row.valor_venda_opcional !== undefined ? row.valor_venda_opcional : found.opcional_valor_venda,
        opcional_valor_fabrica:
          row.valor_fabrica_opcional !== undefined ? row.valor_fabrica_opcional : found.opcional_valor_fabrica,
        fornecedor,
        bu: fornecedor,
        cod_fornecedor: codFornecedor ?? found.cod_fornecedor,
        cod_group7: codFornecedor ?? found.cod_group7,
        ncm: row.ncm !== undefined ? row.ncm || null : found.ncm,
        cost_price: row.tabela_fabrica > 0 ? row.tabela_fabrica : found.cost_price,
        sale_price: row.tabela_vendas_sul > 0 ? row.tabela_vendas_sul : found.sale_price,
        active: true,
      }
      byComposite.set(rowKey, updatedProduct)
      toSaveBatch.push(updatedProduct)
      importedProductsOrder.push(updatedProduct)
      updatedCount++
    }
  })

  if (toSaveBatch.length > 0) {
    await saveV2ProductsBatch(toSaveBatch)
  }

  // Agora atualiza ou cria a Tabela de Preço alvo
  const tables = await listPriceTables()
  let targetTable = tables.find((t) => t.id === targetTableId) || null

  if (options?.createNewTableName?.trim()) {
    const newTblForn = options.newTableFornecedor || inferTableFornecedor(
      importedProductsOrder.map((p) => productToPriceTableItem(p, 0, 3000))
    )
    const filteredForTbl =
      newTblForn === 'AMBOS'
        ? importedProductsOrder
        : importedProductsOrder.filter((p) => normalizeFornecedor(p.fornecedor, p.bu) === newTblForn)

    const newItems = filteredForTbl.map((p) => productToPriceTableItem(p, 0, 3000))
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
    const newItems = importedProductsOrder.map((p) => productToPriceTableItem(p, 0, 3000))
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
    const filteredForTbl =
      tblForn === 'AMBOS'
        ? importedProductsOrder
        : importedProductsOrder.filter((p) => normalizeFornecedor(p.fornecedor, p.bu) === tblForn)
    const replacedItems = filteredForTbl.map((p) =>
      productToPriceTableItem(p, targetTable!.reajuste_percent, targetTable!.valor_ponto || 0)
    )
    targetTable = await savePriceTable({
      ...targetTable,
      items: replacedItems,
    })
  } else {
    // Mescla: atualiza itens existentes da tabela com os dados novos e adiciona os novos produtos importados
    const importedMap = new Map(importedProductsOrder.map((p) => [p.id, p]))
    const existingIdsInTable = new Set<string>()

    const updatedExistingItems = (targetTable.items || []).map((item) => {
      existingIdsInTable.add(item.product_id)
      const prod = importedMap.get(item.product_id)
      if (!prod) return item
      return productToPriceTableItem(prod, targetTable!.reajuste_percent, targetTable!.valor_ponto || 0)
    })

    const tblForn = targetTable.fornecedor || 'AMBOS'
    const newlyAddedItems = importedProductsOrder
      .filter((p) => {
        if (existingIdsInTable.has(p.id)) return false
        if (tblForn === 'AMBOS') return true
        return normalizeFornecedor(p.fornecedor, p.bu) === tblForn
      })
      .map((p) => productToPriceTableItem(p, targetTable!.reajuste_percent, targetTable!.valor_ponto || 0))

    targetTable = await savePriceTable({
      ...targetTable,
      items: [...updatedExistingItems, ...newlyAddedItems],
    })
  }

  return { registeredCount, updatedCount, skippedCount, table: targetTable }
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

// ─── SALVAR TABELA ESTRUTURADA IMPORTADA DO PDF ─────────────────────────────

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
