import { supabase } from '../../lib/supabaseClient'

// ─── TYPES ───────────────────────────────────────────────────────────────────

export type ProductType = 'SIMPLES' | 'VARIACAO' | 'KIT'
export type FornecedorTipo = "EKO'7" | 'MADRESSENZA'

export interface ProductVariation {
  id: string
  name: string
  sku?: string
  cost_price: number // Tabela Fábrica
  sale_price: number // Tabela Vendas Sul
  dim_width_cm?: number | null
  dim_length_cm?: number | null
  dim_height_cm?: number | null
}

export interface KitItem {
  product_id: string
  variation_id?: string
  product_name: string
  quantity: number
  unit_price: number
}

export interface V2Product {
  id: string
  code_sku: string
  name: string // DESCRIÇÃO
  type: ProductType
  category?: string
  product_line?: string // LINHA
  model?: string
  grade?: string | null // GRADE (ex: 0,78 x 1,88 x 0,40m, BOX 0,88m)
  variacao?: string | null // VARIAÇÃO (ex: 34/35, 36/37)
  opcional_nome?: string | null // OPCIONAL (ex: ELETRÔNICOS [QUÂNTICA + VIBRO e CROMO])
  opcional_valor_venda?: number | null // VALOR VENDA OPCIONAL
  opcional_valor_fabrica?: number | null // VALOR FÁBRICA OPCIONAL
  fornecedor?: string | null // FORNECEDOR (EKO'7 | MADRESSENZA)
  cod_fornecedor?: string | null // COD. FORNECEDOR
  ncm?: string | null // NCM
  cod_group7?: string | null // Legado (sincronizado com cod_fornecedor)
  bu?: string | null // Legado (sincronizado com fornecedor)
  unit: string
  cost_price: number // VALOR FÁBRICA (R$)
  sale_price: number // VALOR VENDA (R$)
  dim_width_cm?: number | null
  dim_length_cm?: number | null
  dim_height_cm?: number | null
  variations?: ProductVariation[]
  kit_items?: KitItem[]
  kit_price_mode?: 'AUTO' | 'MANUAL'
  active: boolean
  created_at: string
}

// ─── HELPERS ─────────────────────────────────────────────────────────────────

const normText = (val?: string | null): string =>
  (val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim()

export function normalizeFornecedor(
  fornecedor?: string | null,
  bu?: string | null,
  productLine?: string | null,
  name?: string | null
): FornecedorTipo {
  const candidates = [fornecedor, bu, productLine, name].map(normText)
  for (const c of candidates) {
    if (c.includes('MADRESSENZA')) return 'MADRESSENZA'
  }
  return "EKO'7"
}

export function getSkuPrefixForFornecedor(fornecedor?: string | null): 'EKO-PRD' | 'MAD-PRD' {
  return normText(fornecedor).includes('MADRESSENZA') ? 'MAD-PRD' : 'EKO-PRD'
}

export function generateNextSkuForList(products: V2Product[], fornecedor?: string | null): string {
  const prefix = getSkuPrefixForFornecedor(fornecedor)
  let maxNum = 0
  for (const p of products) {
    const sku = (p.code_sku || '').toUpperCase()
    if (!sku.startsWith(prefix)) continue
    const match = sku.match(/(\d+)$/)
    if (match) {
      const n = parseInt(match[1], 10)
      if (!isNaN(n) && n > maxNum) maxNum = n
    }
  }
  return `${prefix}-${String(maxNum + 1).padStart(3, '0')}`
}

export function getProductFullLabel(p: {
  name?: string | null
  grade?: string | null
  variacao?: string | null
}): string {
  const parts: string[] = []
  if (p.name) parts.push(p.name.trim())
  if (p.grade && p.grade.trim()) parts.push(p.grade.trim())
  if (p.variacao && p.variacao.trim()) parts.push(`Var: ${p.variacao.trim()}`)
  return parts.join(' — ')
}

export function buildProductCompositeKey(p: {
  fornecedor?: string | null
  bu?: string | null
  product_line?: string | null
  name?: string | null
  grade?: string | null
  variacao?: string | null
}): string {
  const forn = normalizeFornecedor(p.fornecedor, p.bu, p.product_line, p.name)
  return [
    forn,
    normText(p.product_line),
    normText(p.name),
    normText(p.grade),
    normText(p.variacao),
  ].join(' | ')
}

function hydrateProduct(raw: V2Product): V2Product {
  const fornecedor = normalizeFornecedor(raw.fornecedor, raw.bu, raw.product_line, raw.name)
  const codFornecedor = raw.cod_fornecedor ?? raw.cod_group7 ?? null
  return {
    ...raw,
    fornecedor,
    bu: raw.bu || fornecedor,
    cod_fornecedor: codFornecedor,
    cod_group7: raw.cod_group7 ?? codFornecedor,
    grade: raw.grade || null,
    variacao: raw.variacao || null,
    opcional_nome: raw.opcional_nome || null,
    opcional_valor_venda: raw.opcional_valor_venda != null ? Number(raw.opcional_valor_venda) : 0,
    opcional_valor_fabrica: raw.opcional_valor_fabrica != null ? Number(raw.opcional_valor_fabrica) : 0,
    ncm: raw.ncm || null,
    cost_price: Number(raw.cost_price) || 0,
    sale_price: Number(raw.sale_price) || 0,
    active: raw.active !== undefined ? raw.active : true,
  }
}

// ─── STORAGE KEYS ─────────────────────────────────────────────────────────────
const KEY_PRODUCTS = 'v2_produtos_v2_clean'
const SUPABASE_TABLE = 'bemaviv_produtos'
const LEGACY_TABLE = 'v2_produtos'

const STAGE2_OPTIONAL_COLUMNS = [
  'grade',
  'variacao',
  'opcional_nome',
  'opcional_valor_venda',
  'opcional_valor_fabrica',
  'fornecedor',
  'cod_fornecedor',
  'ncm',
  'cod_group7',
  'bu',
] as const

function toSupabasePayload(fullItem: V2Product): Record<string, unknown> {
  const fornecedor = normalizeFornecedor(fullItem.fornecedor, fullItem.bu, fullItem.product_line, fullItem.name)
  const codFornecedor = fullItem.cod_fornecedor || fullItem.cod_group7 || null
  return {
    id: fullItem.id,
    code_sku: fullItem.code_sku,
    name: fullItem.name,
    type: fullItem.type,
    product_line: fullItem.product_line || null,
    model: fullItem.model || null,
    grade: fullItem.grade || null,
    variacao: fullItem.variacao || null,
    opcional_nome: fullItem.opcional_nome || null,
    opcional_valor_venda: fullItem.opcional_valor_venda ?? 0,
    opcional_valor_fabrica: fullItem.opcional_valor_fabrica ?? 0,
    fornecedor,
    cod_fornecedor: codFornecedor,
    ncm: fullItem.ncm || null,
    cod_group7: codFornecedor,
    bu: fornecedor,
    unit: fullItem.unit || 'UN',
    cost_price: fullItem.cost_price,
    sale_price: fullItem.sale_price,
    dim_width_cm: fullItem.dim_width_cm || null,
    dim_length_cm: fullItem.dim_length_cm || null,
    dim_height_cm: fullItem.dim_height_cm || null,
    variations: fullItem.variations || null,
    kit_items: fullItem.kit_items || null,
    kit_price_mode: fullItem.kit_price_mode || 'AUTO',
    active: fullItem.active,
    updated_at: new Date().toISOString(),
  }
}

async function upsertPayloadWithFallback(rows: Record<string, unknown>[]): Promise<void> {
  if (!supabase || rows.length === 0) return

  const { error: upsertErr } = await supabase.from(SUPABASE_TABLE).upsert(rows)
  if (!upsertErr) return

  const msg = upsertErr.message || ''
  const missingOptionalCol = STAGE2_OPTIONAL_COLUMNS.some((col) => msg.includes(col))
  if (missingOptionalCol) {
    // Fallback caso a migration SQL ainda não tenha sido aplicada no banco remoto
    const strippedRows = rows.map((row) => {
      const copy = { ...row }
      for (const col of STAGE2_OPTIONAL_COLUMNS) {
        if (msg.includes(col) || !['cod_group7', 'bu'].includes(col)) {
          delete copy[col]
        }
      }
      return copy
    })
    const { error: retryErr } = await supabase.from(SUPABASE_TABLE).upsert(strippedRows)
    if (retryErr) {
      console.warn('Supabase product upsert retry warning:', retryErr)
    }
  } else {
    console.warn('Supabase product upsert warning:', upsertErr)
  }
}

// ─── CRUD OPERATIONS ─────────────────────────────────────────────────────────

export async function listV2Products(): Promise<V2Product[]> {
  let list: V2Product[] = []

  if (supabase) {
    try {
      const { data, error } = await supabase.from(SUPABASE_TABLE).select('*').order('code_sku')
      if (!error && data && data.length > 0) {
        list = (data as V2Product[]).map(hydrateProduct)
      } else {
        const { data: legacyData, error: legErr } = await supabase.from(LEGACY_TABLE).select('*').order('code_sku')
        if (!legErr && legacyData && legacyData.length > 0) {
          list = (legacyData as V2Product[]).map(hydrateProduct)
        }
      }
    } catch (err) {
      console.warn('Erro ao listar produtos do Supabase:', err)
    }
  }

  if (list.length === 0) {
    try {
      const raw = localStorage.getItem(KEY_PRODUCTS)
      if (raw) {
        const parsed = JSON.parse(raw) as V2Product[]
        list = parsed.map(hydrateProduct)
      }
    } catch {
      // ignore malformed localStorage
    }
  }

  // Ensure all products have an auto-generated SKU if missing
  let countEko = 1
  let countMad = 1
  return list.map((p) => {
    if (!p.code_sku) {
      const prefix = getSkuPrefixForFornecedor(p.fornecedor || p.bu)
      const seq = prefix === 'MAD-PRD' ? countMad++ : countEko++
      return { ...p, code_sku: `${prefix}-${String(seq).padStart(3, '0')}` }
    }
    return p
  })
}

export async function saveV2Product(
  item: Omit<V2Product, 'id' | 'created_at'> & { id?: string }
): Promise<V2Product> {
  const current = await listV2Products()
  const isEdit = Boolean(item.id)
  const id = item.id || 'prod-' + Date.now()
  const fornecedor = normalizeFornecedor(item.fornecedor, item.bu, item.product_line, item.name)
  const autoSku = item.code_sku || generateNextSkuForList(current, fornecedor)
  const codFornecedor = item.cod_fornecedor ?? item.cod_group7 ?? null

  const fullItem = hydrateProduct({
    ...item,
    id,
    code_sku: autoSku,
    fornecedor,
    bu: fornecedor,
    cod_fornecedor: codFornecedor,
    cod_group7: codFornecedor,
    unit: item.unit || 'UN',
    created_at: item.id
      ? current.find((c) => c.id === item.id)?.created_at || new Date().toISOString()
      : new Date().toISOString(),
  })

  if (supabase) {
    try {
      await upsertPayloadWithFallback([toSupabasePayload(fullItem)])
    } catch (err) {
      console.warn('Supabase product upsert fallback:', err)
    }
  }

  const updatedList = isEdit
    ? current.map((p) => (p.id === id ? fullItem : p))
    : [fullItem, ...current]

  localStorage.setItem(KEY_PRODUCTS, JSON.stringify(updatedList))
  return fullItem
}

/**
 * Salva/atualiza um lote de produtos em chunks (para importação rápida da planilha com ~925 itens).
 */
export async function saveV2ProductsBatch(items: V2Product[]): Promise<V2Product[]> {
  const existing = await listV2Products()
  const byId = new Map<string, V2Product>(existing.map((p) => [p.id, p]))
  const hydratedItems = items.map(hydrateProduct)

  for (const item of hydratedItems) {
    byId.set(item.id, item)
  }

  if (supabase && hydratedItems.length > 0) {
    const CHUNK_SIZE = 100
    for (let i = 0; i < hydratedItems.length; i += CHUNK_SIZE) {
      const chunk = hydratedItems.slice(i, i + CHUNK_SIZE).map(toSupabasePayload)
      try {
        await upsertPayloadWithFallback(chunk)
      } catch (err) {
        console.warn('Supabase batch product upsert fallback:', err)
      }
    }
  }

  const merged = Array.from(byId.values())
  localStorage.setItem(KEY_PRODUCTS, JSON.stringify(merged))
  return merged
}

export async function deleteV2Product(id: string): Promise<void> {
  if (supabase) {
    try {
      await supabase.from(SUPABASE_TABLE).delete().eq('id', id)
    } catch (err) {
      console.warn('Supabase product delete error:', err)
    }
  }
  const current = await listV2Products()
  const filtered = current.filter((p) => p.id !== id)
  localStorage.setItem(KEY_PRODUCTS, JSON.stringify(filtered))
}

export async function clearAllV2Products(): Promise<void> {
  if (supabase) {
    try {
      await supabase.from(SUPABASE_TABLE).delete().neq('id', '00000000-0000-0000-0000-000000000000')
    } catch (err) {
      console.warn('Supabase wipe products error:', err)
    }
  }
  localStorage.removeItem(KEY_PRODUCTS)
}

export async function getDistinctProductLines(fornecedorFilter?: string): Promise<string[]> {
  const prods = await listV2Products()
  const filtered =
    fornecedorFilter && fornecedorFilter !== 'TODOS'
      ? prods.filter((p) => normalizeFornecedor(p.fornecedor, p.bu, p.product_line, p.name) === fornecedorFilter)
      : prods

  const lines = filtered
    .flatMap((p) => (p.product_line ? p.product_line.split('|').map((l) => l.trim()) : []))
    .filter((l): l is string => Boolean(l && l.trim()))
  return Array.from(new Set(lines)).sort()
}

// ─── CSV EXPORT UTILITY ───────────────────────────────────────────────────────

export function exportProductsToCSV(products: V2Product[]): void {
  const headers = [
    'SKU',
    'FORNECEDOR',
    'COD. FORNECEDOR',
    'DESCRIÇÃO',
    'LINHA',
    'GRADE',
    'VARIAÇÃO',
    'OPCIONAL',
    'VALOR FÁBRICA (R$)',
    'VALOR VENDA (R$)',
    'VALOR FÁBRICA OPCIONAL (R$)',
    'VALOR VENDA OPCIONAL (R$)',
    'NCM',
    'TIPO',
    'STATUS',
  ]

  const rows = products.map((p) => {
    const fornecedor = normalizeFornecedor(p.fornecedor, p.bu, p.product_line, p.name)
    return [
      `"${p.code_sku || ''}"`,
      `"${fornecedor}"`,
      `"${p.cod_fornecedor || p.cod_group7 || ''}"`,
      `"${(p.name || '').replace(/"/g, '""')}"`,
      `"${(p.product_line || '').replace(/"/g, '""')}"`,
      `"${(p.grade || '').replace(/"/g, '""')}"`,
      `"${(p.variacao || '').replace(/"/g, '""')}"`,
      `"${(p.opcional_nome || '').replace(/"/g, '""')}"`,
      `"${(p.cost_price || 0).toFixed(2).replace('.', ',')}"`,
      `"${(p.sale_price || 0).toFixed(2).replace('.', ',')}"`,
      `"${(p.opcional_valor_fabrica || 0).toFixed(2).replace('.', ',')}"`,
      `"${(p.opcional_valor_venda || 0).toFixed(2).replace('.', ',')}"`,
      `"${p.ncm || ''}"`,
      `"${p.type || 'SIMPLES'}"`,
      `"${p.active ? 'Ativo' : 'Inativo'}"`,
    ].join(';')
  })

  const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\n')
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.setAttribute('href', url)
  link.setAttribute('download', `Produtos_BemAviv_${new Date().toISOString().slice(0, 10)}.csv`)
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}
