import { supabase } from '../../lib/supabaseClient'

// ─── TYPES ───────────────────────────────────────────────────────────────────

export type ProductType = 'SIMPLES' | 'VARIACAO' | 'KIT'
export type FornecedorTipo = "EKO'7" | 'MADRESSENZA'

export interface ProductVariation {
  id: string
  name: string // Rótulo da grade/variação (ex: "0,78 x 1,88 x 0,40m" ou "MASCULINO · 34/35")
  sku?: string
  grade?: string | null
  variacao?: string | null
  cost_price: number // Valor Fábrica (R$)
  sale_price: number // Valor Venda (R$)
  opcional_nome?: string | null
  opcional_valor_fabrica?: number | null
  opcional_valor_venda?: number | null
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
  grade?: string | null // GRADE (para item simples ou resumo)
  variacao?: string | null // VARIAÇÃO
  opcional_nome?: string | null // OPCIONAL padrão
  opcional_valor_venda?: number | null // VALOR VENDA OPCIONAL
  opcional_valor_fabrica?: number | null // VALOR FÁBRICA OPCIONAL
  fornecedor?: string | null // FORNECEDOR (EKO'7 | MADRESSENZA)
  cod_fornecedor?: string | null // COD. FORNECEDOR
  ncm?: string | null // NCM
  cod_group7?: string | null // Legado (sincronizado com cod_fornecedor)
  bu?: string | null // Legado (sincronizado com fornecedor)
  unit: string
  cost_price: number // VALOR FÁBRICA (R$) (menor valor quando for Grade)
  sale_price: number // VALOR VENDA (R$) (menor valor quando for Grade)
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

export function formatGradeVariacaoLabel(grade?: string | null, variacao?: string | null): string {
  const parts: string[] = []
  if (grade && grade.trim()) parts.push(grade.trim())
  if (variacao && variacao.trim()) parts.push(variacao.trim())
  return parts.join(' · ')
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

/** Chave de produto pai agrupado por Grade: FORNECEDOR | LINHA | DESCRIÇÃO */
export function buildProductGroupKey(p: {
  fornecedor?: string | null
  bu?: string | null
  product_line?: string | null
  name?: string | null
}): string {
  const forn = normalizeFornecedor(p.fornecedor, p.bu, p.product_line, p.name)
  return [forn, normText(p.product_line), normText(p.name)].join(' | ')
}

/** Chave composta exata de linha individual (para compatibilidade com registros sem variations) */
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

function hydrateVariation(v: ProductVariation): ProductVariation {
  return {
    ...v,
    grade: v.grade ?? null,
    variacao: v.variacao ?? null,
    cost_price: Number(v.cost_price) || 0,
    sale_price: Number(v.sale_price) || 0,
    opcional_nome: v.opcional_nome ?? null,
    opcional_valor_fabrica: v.opcional_valor_fabrica != null ? Number(v.opcional_valor_fabrica) : 0,
    opcional_valor_venda: v.opcional_valor_venda != null ? Number(v.opcional_valor_venda) : 0,
  }
}

function hydrateProduct(raw: V2Product): V2Product {
  const fornecedor = normalizeFornecedor(raw.fornecedor, raw.bu, raw.product_line, raw.name)
  const codFornecedor = raw.cod_fornecedor ?? raw.cod_group7 ?? null
  const variations = Array.isArray(raw.variations) ? raw.variations.map(hydrateVariation) : raw.variations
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
    variations,
    active: raw.active !== undefined ? raw.active : true,
  }
}

// ─── STORAGE KEYS & ERROR TRACKING ──────────────────────────────────────────
const KEY_PRODUCTS = 'v2_produtos_v2_clean'
const SUPABASE_TABLE = 'bemaviv_produtos'
const LEGACY_TABLE = 'v2_produtos'

export let lastSaveProductError: string | null = null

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
    created_at: fullItem.created_at || new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }
}

function extractMissingColumnName(message: string): string | null {
  // PostgREST: "Could not find the 'grade' column of 'bemaviv_produtos' in the schema cache"
  const postgrestMatch = message.match(/Could not find the '([a-zA-Z0-9_]+)' column/)
  if (postgrestMatch) return postgrestMatch[1]
  // Postgres: 'column "grade" of relation "bemaviv_produtos" does not exist'
  const pgMatch = message.match(/column "([a-zA-Z0-9_]+)" of relation/)
  if (pgMatch) return pgMatch[1]
  return null
}

async function upsertPayloadWithFallback(initialRows: Record<string, unknown>[]): Promise<string | null> {
  if (!supabase) {
    return 'Supabase não inicializado neste ambiente.'
  }
  if (initialRows.length === 0) return null

  let currentTable = SUPABASE_TABLE
  let workingRows = initialRows.map((r) => ({ ...r }))
  const strippedColumns = new Set<string>()

  for (let attempt = 0; attempt < 20; attempt++) {
    const { error } = await supabase.from(currentTable).upsert(workingRows)
    if (!error) return null

    const msg = error.message || ''

    // Fallback se bemaviv_produtos ainda não existir e existir v2_produtos
    if (
      currentTable === SUPABASE_TABLE &&
      (msg.includes('does not exist') || msg.includes('Could not find the table')) &&
      msg.includes(SUPABASE_TABLE)
    ) {
      currentTable = LEGACY_TABLE
      continue
    }

    // Remove dinamicamente qualquer coluna inexistente no schema remoto (ex.: antes da migration)
    const missingCol = extractMissingColumnName(msg)
    if (missingCol && !strippedColumns.has(missingCol)) {
      strippedColumns.add(missingCol)
      workingRows = workingRows.map((row) => {
        const copy = { ...row }
        delete copy[missingCol]
        return copy
      })
      continue
    }

    return `Erro ao gravar em ${currentTable}: ${msg} (código: ${error.code || '—'})`
  }

  return `Falha após remover colunas incompatíveis em ${currentTable}.`
}

// ─── CRUD OPERATIONS ─────────────────────────────────────────────────────────

export async function listV2Products(): Promise<V2Product[]> {
  let list: V2Product[] = []

  if (supabase) {
    try {
      const { data, error } = await supabase
        .from(SUPABASE_TABLE)
        .select('*')
        .order('code_sku')
        .range(0, 4999)
      if (!error && data && data.length > 0) {
        list = (data as V2Product[]).map(hydrateProduct)
      } else {
        const { data: legacyData, error: legErr } = await supabase
          .from(LEGACY_TABLE)
          .select('*')
          .order('code_sku')
          .range(0, 4999)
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
  lastSaveProductError = null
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

  try {
    const err = await upsertPayloadWithFallback([toSupabasePayload(fullItem)])
    if (err) {
      console.warn('[saveV2Product]', err)
      lastSaveProductError = err
    }
  } catch (err) {
    lastSaveProductError = String(err)
    console.warn('Supabase product upsert fallback:', err)
  }

  const updatedList = isEdit
    ? current.map((p) => (p.id === id ? fullItem : p))
    : [fullItem, ...current]

  localStorage.setItem(KEY_PRODUCTS, JSON.stringify(updatedList))
  return fullItem
}

/**
 * Salva/atualiza um lote de produtos em chunks no Supabase + localStorage.
 */
export async function saveV2ProductsBatch(
  items: V2Product[],
  options?: { replaceAll?: boolean }
): Promise<V2Product[]> {
  lastSaveProductError = null
  const hydratedItems = items.map(hydrateProduct)

  let byId: Map<string, V2Product>
  if (options?.replaceAll) {
    byId = new Map()
  } else {
    const existing = await listV2Products()
    byId = new Map(existing.map((p) => [p.id, p]))
  }

  for (const item of hydratedItems) {
    byId.set(item.id, item)
  }

  if (hydratedItems.length > 0) {
    const CHUNK_SIZE = 100
    for (let i = 0; i < hydratedItems.length; i += CHUNK_SIZE) {
      const chunk = hydratedItems.slice(i, i + CHUNK_SIZE).map(toSupabasePayload)
      try {
        const err = await upsertPayloadWithFallback(chunk)
        if (err) {
          console.error('[saveV2ProductsBatch]', err)
          lastSaveProductError = err
          break
        }
      } catch (err) {
        lastSaveProductError = String(err)
        console.error('[saveV2ProductsBatch] Exceção:', err)
        break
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

  const rows: string[] = []
  for (const p of products) {
    const fornecedor = normalizeFornecedor(p.fornecedor, p.bu, p.product_line, p.name)
    if (p.type === 'VARIACAO' && p.variations && p.variations.length > 0) {
      for (const v of p.variations) {
        rows.push(
          [
            `"${v.sku || p.code_sku || ''}"`,
            `"${fornecedor}"`,
            `"${p.cod_fornecedor || p.cod_group7 || ''}"`,
            `"${(p.name || '').replace(/"/g, '""')}"`,
            `"${(p.product_line || '').replace(/"/g, '""')}"`,
            `"${(v.grade || v.name || '').replace(/"/g, '""')}"`,
            `"${(v.variacao || '').replace(/"/g, '""')}"`,
            `"${(v.opcional_nome || p.opcional_nome || '').replace(/"/g, '""')}"`,
            `"${(v.cost_price || 0).toFixed(2).replace('.', ',')}"`,
            `"${(v.sale_price || 0).toFixed(2).replace('.', ',')}"`,
            `"${(v.opcional_valor_fabrica || p.opcional_valor_fabrica || 0).toFixed(2).replace('.', ',')}"`,
            `"${(v.opcional_valor_venda || p.opcional_valor_venda || 0).toFixed(2).replace('.', ',')}"`,
            `"${p.ncm || ''}"`,
            `"GRADE"`,
            `"${p.active ? 'Ativo' : 'Inativo'}"`,
          ].join(';')
        )
      }
    } else {
      rows.push(
        [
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
      )
    }
  }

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
