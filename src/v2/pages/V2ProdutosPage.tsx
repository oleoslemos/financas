import React, { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { getCurrentV2User } from '../services/v2AuthService'
import {
  listV2Products,
  saveV2Product,
  deleteV2Product,
  clearAllV2Products,
  exportProductsToCSV,
  normalizeFornecedor,
  generateNextSkuForList,
  formatGradeVariacaoLabel,
  lastSaveProductError,
  V2Product,
  ProductType,
  ProductVariation,
  KitItem,
  FornecedorTipo,
} from '../services/v2ProdutosService'
import { listPriceTables } from '../services/v2TabelaPrecoService'
import {
  Package,
  Plus,
  Search,
  Edit2,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  X,
  Layers,
  Box,
  Boxes,
  ChevronDown,
  ChevronUp,
  Copy,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Download,
  RotateCcw,
  Lock,
  Sparkles,
} from 'lucide-react'

function formatCurrency(val: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0)
}

type Toast = { type: 'success' | 'error'; text: string }
type FornecedorFiltro = 'TODOS' | FornecedorTipo

export function V2ProdutosPage() {
  const navigate = useNavigate()
  const currentUser = getCurrentV2User()

  useEffect(() => {
    if (!currentUser) navigate('/v2/login', { replace: true })
  }, [navigate, currentUser])

  const [products, setProducts] = useState<V2Product[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [filterFornecedor, setFilterFornecedor] = useState<FornecedorFiltro>('TODOS')
  const [filterLine, setFilterLine] = useState<string>('TODAS')
  const [filterGrade, setFilterGrade] = useState<string>('TODAS')
  const [filterType, setFilterType] = useState<string>('TODOS')

  // Expanded rows state (for variations & kit items preview)
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({})

  // Toast state
  const [toast, setToast] = useState<Toast | null>(null)
  const showToast = (t: Toast) => {
    setToast(t)
    setTimeout(() => setToast(null), 4000)
  }

  // Active price table prices
  const [activePrices, setActivePrices] = useState<
    Record<string, { fabrica: number; vendas: number; opcFabrica: number; opcVendas: number }>
  >({})

  // Load data
  const loadData = async () => {
    setLoading(true)
    const data = await listV2Products()
    setProducts(data)

    const tables = await listPriceTables()
    const activeTable = tables.find((t) => t.is_default) || tables.find((t) => t.active) || tables[0]
    if (activeTable) {
      const priceMap: Record<
        string,
        { fabrica: number; vendas: number; opcFabrica: number; opcVendas: number }
      > = {}
      activeTable.items.forEach((item) => {
        const cur = priceMap[item.product_id]
        const fab = item.tabela_fabrica || 0
        const vend = item.tabela_vendas_sul || 0
        if (!cur) {
          priceMap[item.product_id] = {
            fabrica: fab,
            vendas: vend,
            opcFabrica: item.valor_fabrica_opcional || 0,
            opcVendas: item.valor_venda_opcional || 0,
          }
        } else {
          // Para produtos com Grade, exibe o menor preço base da grade
          priceMap[item.product_id] = {
            fabrica: fab > 0 && (cur.fabrica === 0 || fab < cur.fabrica) ? fab : cur.fabrica,
            vendas: vend > 0 && (cur.vendas === 0 || vend < cur.vendas) ? vend : cur.vendas,
            opcFabrica: cur.opcFabrica || item.valor_fabrica_opcional || 0,
            opcVendas: cur.opcVendas || item.valor_venda_opcional || 0,
          }
        }
      })
      setActivePrices(priceMap)
    } else {
      setActivePrices({})
    }

    setLoading(false)
  }

  useEffect(() => {
    loadData()
  }, [])

  const toggleRowExpand = (id: string) => {
    setExpandedRows((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  // Counts separated by Fornecedor (EKO'7 vs MADRESSENZA)
  const fornecedorCounts = useMemo(() => {
    let eko = 0
    let mad = 0
    for (const p of products) {
      const f = normalizeFornecedor(p.fornecedor, p.bu, p.product_line, p.name)
      if (f === 'MADRESSENZA') mad++
      else eko++
    }
    return { total: products.length, eko, mad }
  }, [products])

  // Distinct lines & grades respecting selected Fornecedor tab
  const productsInFornecedor = useMemo(() => {
    if (filterFornecedor === 'TODOS') return products
    return products.filter(
      (p) => normalizeFornecedor(p.fornecedor, p.bu, p.product_line, p.name) === filterFornecedor
    )
  }, [products, filterFornecedor])

  const distinctLines = useMemo(() => {
    const lines = productsInFornecedor
      .flatMap((p) => (p.product_line ? p.product_line.split('|').map((l) => l.trim()) : []))
      .filter((l): l is string => Boolean(l && l.trim()))
    return Array.from(new Set(lines)).sort()
  }, [productsInFornecedor])

  const allDistinctLines = useMemo(() => {
    const lines = products
      .flatMap((p) => (p.product_line ? p.product_line.split('|').map((l) => l.trim()) : []))
      .filter((l): l is string => Boolean(l && l.trim()))
    return Array.from(new Set(lines)).sort()
  }, [products])

  const distinctGrades = useMemo(() => {
    const grades = productsInFornecedor
      .map((p) => (p.grade || '').trim())
      .filter((g): g is string => Boolean(g))
    return Array.from(new Set(grades)).sort()
  }, [productsInFornecedor])

  // Reset line/grade filter when Fornecedor changes and current selection isn't present
  useEffect(() => {
    if (filterLine !== 'TODAS' && !distinctLines.includes(filterLine)) {
      setFilterLine('TODAS')
    }
    if (filterGrade !== 'TODAS' && !distinctGrades.includes(filterGrade)) {
      setFilterGrade('TODAS')
    }
  }, [filterFornecedor, distinctLines, distinctGrades, filterLine, filterGrade])

  // ──────────────────────────────────────────────────────────────────────────
  // MODAL & FORM STATE
  // ──────────────────────────────────────────────────────────────────────────
  const [modalOpen, setModalOpen] = useState(false)
  const [editingProd, setEditingProd] = useState<V2Product | null>(null)
  const [saving, setSaving] = useState(false)

  // Tag input state for Linha do Produto (multi-tag)
  const [lineInput, setLineInput] = useState('')
  const [lineTags, setLineTags] = useState<string[]>([])
  const [lineSuggestionsOpen, setLineSuggestionsOpen] = useState(false)

  const [form, setForm] = useState<{
    code_sku: string
    fornecedor: FornecedorTipo
    name: string // DESCRIÇÃO
    type: ProductType
    product_line: string // LINHA
    grade: string // GRADE
    variacao: string // VARIAÇÃO
    opcional_nome: string // OPCIONAL
    opcional_valor_fabrica: number
    opcional_valor_venda: number
    cod_fornecedor: string // COD. FORNECEDOR
    ncm: string // NCM
    model: string
    unit: string
    cost_price: number // VALOR FÁBRICA (R$)
    sale_price: number // VALOR VENDA (R$)
    dim_width_cm: string
    dim_length_cm: string
    dim_height_cm: string
    active: boolean
    variations: ProductVariation[]
    kit_items: KitItem[]
    kit_price_mode: 'AUTO' | 'MANUAL'
  }>({
    code_sku: '',
    fornecedor: "EKO'7",
    name: '',
    type: 'SIMPLES',
    product_line: '',
    grade: '',
    variacao: '',
    opcional_nome: '',
    opcional_valor_fabrica: 0,
    opcional_valor_venda: 0,
    cod_fornecedor: '',
    ncm: '',
    model: '',
    unit: 'UN',
    cost_price: 0,
    sale_price: 0,
    dim_width_cm: '',
    dim_length_cm: '',
    dim_height_cm: '',
    active: true,
    variations: [],
    kit_items: [],
    kit_price_mode: 'AUTO',
  })

  const openNewModal = () => {
    setEditingProd(null)
    const defaultFornecedor: FornecedorTipo =
      filterFornecedor === 'MADRESSENZA' ? 'MADRESSENZA' : "EKO'7"
    const sku = generateNextSkuForList(products, defaultFornecedor)

    setForm({
      code_sku: sku,
      fornecedor: defaultFornecedor,
      name: '',
      type: 'SIMPLES',
      product_line: '',
      grade: '',
      variacao: '',
      opcional_nome: '',
      opcional_valor_fabrica: 0,
      opcional_valor_venda: 0,
      cod_fornecedor: '',
      ncm: '',
      model: '',
      unit: 'UN',
      cost_price: 0,
      sale_price: 0,
      dim_width_cm: '',
      dim_length_cm: '',
      dim_height_cm: '',
      active: true,
      variations: [],
      kit_items: [],
      kit_price_mode: 'AUTO',
    })
    setLineTags([])
    setLineInput('')
    setModalOpen(true)
  }

  const openEditModal = (p: V2Product) => {
    setEditingProd(p)
    const fornecedor = normalizeFornecedor(p.fornecedor, p.bu, p.product_line, p.name)
    const sku = p.code_sku || generateNextSkuForList(products, fornecedor)
    const currentFabrica = activePrices[p.id]?.fabrica ?? p.cost_price ?? 0
    const currentVendas = activePrices[p.id]?.vendas ?? p.sale_price ?? 0
    const currentOpcFab = activePrices[p.id]?.opcFabrica ?? p.opcional_valor_fabrica ?? 0
    const currentOpcVenda = activePrices[p.id]?.opcVendas ?? p.opcional_valor_venda ?? 0

    setForm({
      code_sku: sku,
      fornecedor,
      name: p.name || '',
      type: p.type || 'SIMPLES',
      product_line: p.product_line || '',
      grade: p.grade || '',
      variacao: p.variacao || '',
      opcional_nome: p.opcional_nome || '',
      opcional_valor_fabrica: currentOpcFab,
      opcional_valor_venda: currentOpcVenda,
      cod_fornecedor: p.cod_fornecedor || p.cod_group7 || '',
      ncm: p.ncm || '',
      model: p.model || '',
      unit: p.unit || 'UN',
      cost_price: currentFabrica,
      sale_price: currentVendas,
      dim_width_cm: p.dim_width_cm != null ? String(p.dim_width_cm) : '',
      dim_length_cm: p.dim_length_cm != null ? String(p.dim_length_cm) : '',
      dim_height_cm: p.dim_height_cm != null ? String(p.dim_height_cm) : '',
      active: p.active,
      variations: p.variations
        ? p.variations.map((v, i) => ({ ...v, sku: v.sku || `${sku}-V${i + 1}` }))
        : [],
      kit_items: p.kit_items ? [...p.kit_items] : [],
      kit_price_mode: p.kit_price_mode || 'AUTO',
    })
    const tags = p.product_line
      ? p.product_line
          .split('|')
          .map((t) => t.trim())
          .filter(Boolean)
      : []
    setLineTags(tags)
    setLineInput('')
    setModalOpen(true)
  }

  const handleChangeFormFornecedor = (novoFornecedor: FornecedorTipo) => {
    setForm((prev) => ({
      ...prev,
      fornecedor: novoFornecedor,
      code_sku: editingProd ? prev.code_sku : generateNextSkuForList(products, novoFornecedor),
    }))
  }

  // ── VARIATION / GRADE FORM HELPERS ──
  const addVariationRow = () => {
    const count = form.variations.length + 1
    const newVar: ProductVariation = {
      id: 'var-' + Date.now() + '-' + count,
      name: `Dimensão ${count}`,
      grade: '',
      variacao: '',
      sku: `${form.code_sku || 'EKO-PRD'}-G${count}`,
      cost_price: form.cost_price || 0,
      sale_price: form.sale_price || 0,
      opcional_nome: form.opcional_nome || null,
      opcional_valor_fabrica: form.opcional_valor_fabrica || 0,
      opcional_valor_venda: form.opcional_valor_venda || 0,
    }
    setForm((prev) => ({ ...prev, variations: [...prev.variations, newVar] }))
  }

  const updateVariationRow = (id: string, field: keyof ProductVariation, value: string | number | null) => {
    setForm((prev) => ({
      ...prev,
      variations: prev.variations.map((v) => {
        if (v.id !== id) return v
        const updated = { ...v, [field]: value }
        if (field === 'grade' || field === 'variacao') {
          updated.name =
            formatGradeVariacaoLabel(
              field === 'grade' ? (value as string | null) : updated.grade,
              field === 'variacao' ? (value as string | null) : updated.variacao
            ) || updated.name
        }
        return updated
      }),
    }))
  }

  const removeVariationRow = (id: string) => {
    setForm((prev) => ({
      ...prev,
      variations: prev.variations.filter((v) => v.id !== id),
    }))
  }

  // ── KIT ITEM FORM HELPERS ──
  const addKitItemRow = (selectedProdId: string) => {
    const prod = products.find((p) => p.id === selectedProdId)
    if (!prod) return

    const newItem: KitItem = {
      product_id: prod.id,
      product_name: prod.grade ? `${prod.name} — ${prod.grade}` : prod.name,
      quantity: 1,
      unit_price: prod.sale_price,
    }
    setForm((prev) => {
      const updatedKit = [...prev.kit_items, newItem]
      const autoPrice = updatedKit.reduce((sum, item) => sum + item.quantity * item.unit_price, 0)
      return {
        ...prev,
        kit_items: updatedKit,
        sale_price: prev.kit_price_mode === 'AUTO' ? autoPrice : prev.sale_price,
      }
    })
  }

  const updateKitItemRow = (index: number, quantity: number, unit_price: number) => {
    setForm((prev) => {
      const updatedKit = prev.kit_items.map((item, idx) =>
        idx === index ? { ...item, quantity, unit_price } : item
      )
      const autoPrice = updatedKit.reduce((sum, item) => sum + item.quantity * item.unit_price, 0)
      return {
        ...prev,
        kit_items: updatedKit,
        sale_price: prev.kit_price_mode === 'AUTO' ? autoPrice : prev.sale_price,
      }
    })
  }

  const removeKitItemRow = (index: number) => {
    setForm((prev) => {
      const updatedKit = prev.kit_items.filter((_, idx) => idx !== index)
      const autoPrice = updatedKit.reduce((sum, item) => sum + item.quantity * item.unit_price, 0)
      return {
        ...prev,
        kit_items: updatedKit,
        sale_price: prev.kit_price_mode === 'AUTO' ? autoPrice : prev.sale_price,
      }
    })
  }

  // ── SAVE & SUBMIT ──
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!form.name.trim()) {
      showToast({ type: 'error', text: 'Preencha a Descrição do Produto.' })
      return
    }

    if (form.type === 'VARIACAO' && form.variations.length === 0) {
      showToast({ type: 'error', text: 'Adicione ao menos 1 variação para o produto.' })
      return
    }

    if (form.type === 'KIT' && form.kit_items.length === 0) {
      showToast({ type: 'error', text: 'Adicione ao menos 1 item no kit.' })
      return
    }

    setSaving(true)

    const isPriceManagedByTable = Boolean(editingProd && activePrices[editingProd.id])
    let finalCostPrice = isPriceManagedByTable
      ? activePrices[editingProd!.id].fabrica
      : Number(form.cost_price) || 0
    let finalSalePrice = isPriceManagedByTable
      ? activePrices[editingProd!.id].vendas
      : Number(form.sale_price) || 0

    if (form.type === 'VARIACAO' && form.variations.length > 0) {
      const sales = form.variations.map((v) => Number(v.sale_price) || 0).filter((s) => s > 0)
      const costs = form.variations.map((v) => Number(v.cost_price) || 0).filter((c) => c > 0)
      if (sales.length > 0) finalSalePrice = Math.min(...sales)
      if (costs.length > 0) finalCostPrice = Math.min(...costs)
    }

    if (form.type === 'KIT' && form.kit_price_mode === 'AUTO') {
      finalSalePrice = form.kit_items.reduce((sum, i) => sum + i.quantity * i.unit_price, 0)
    }

    const pendingTag = lineInput.trim()
    const tagsToSave = [...lineTags]
    if (pendingTag && !tagsToSave.includes(pendingTag)) {
      tagsToSave.push(pendingTag)
    }
    const finalLine = tagsToSave.join(' | ') || 'Geral'
    const codFornecedorClean = form.cod_fornecedor.trim() || null

    await saveV2Product({
      ...(editingProd ? { id: editingProd.id } : {}),
      code_sku: form.code_sku,
      fornecedor: form.fornecedor,
      bu: form.fornecedor,
      name: form.name.trim(),
      type: form.type,
      product_line: finalLine,
      grade:
        form.type === 'VARIACAO'
          ? `${form.variations.length} opções`
          : form.grade.trim() || null,
      variacao: form.type === 'VARIACAO' ? null : form.variacao.trim() || null,
      opcional_nome: form.opcional_nome.trim() || null,
      opcional_valor_fabrica: Number(form.opcional_valor_fabrica) || 0,
      opcional_valor_venda: Number(form.opcional_valor_venda) || 0,
      cod_fornecedor: codFornecedorClean,
      cod_group7: codFornecedorClean,
      ncm: form.ncm.trim() || null,
      model: form.model,
      unit: form.unit,
      cost_price: finalCostPrice,
      sale_price: finalSalePrice,
      dim_width_cm: form.dim_width_cm ? parseFloat(form.dim_width_cm) : null,
      dim_length_cm: form.dim_length_cm ? parseFloat(form.dim_length_cm) : null,
      dim_height_cm: form.dim_height_cm ? parseFloat(form.dim_height_cm) : null,
      variations: form.type === 'VARIACAO' ? form.variations : undefined,
      kit_items: form.type === 'KIT' ? form.kit_items : undefined,
      kit_price_mode: form.kit_price_mode,
      active: form.active,
    })

    setSaving(false)
    setModalOpen(false)
    await loadData()
    if (lastSaveProductError) {
      showToast({
        type: 'error',
        text: `Salvo localmente, mas erro no Supabase: ${lastSaveProductError}`,
      })
    } else {
      showToast({
        type: 'success',
        text: editingProd ? 'Produto atualizado com sucesso!' : 'Produto cadastrado com sucesso!',
      })
    }
  }

  const handleToggleActive = async (p: V2Product) => {
    await saveV2Product({ ...p, active: !p.active })
    await loadData()
    showToast({ type: 'success', text: `Produto ${!p.active ? 'ativado' : 'desativado'} com sucesso!` })
  }

  const handleDelete = async (id: string) => {
    if (window.confirm('Tem certeza que deseja remover este produto?')) {
      await deleteV2Product(id)
      await loadData()
      showToast({ type: 'success', text: 'Produto removido com sucesso.' })
      if (editingProd && editingProd.id === id) {
        setModalOpen(false)
        setEditingProd(null)
      }
    }
  }

  const handleDuplicate = async (p: V2Product) => {
    const fornecedor = normalizeFornecedor(p.fornecedor, p.bu, p.product_line, p.name)
    const nextSku = generateNextSkuForList(products, fornecedor)
    const newName = `${p.name} (Cópia)`

    const duplicatedVariations = p.variations
      ? p.variations.map((v, idx) => ({
          ...v,
          id: 'v-' + Date.now() + '-' + (idx + 1),
          sku: `${nextSku}-V${idx + 1}`,
        }))
      : undefined

    const duplicatedKitItems = p.kit_items ? [...p.kit_items] : undefined

    await saveV2Product({
      code_sku: nextSku,
      fornecedor,
      bu: fornecedor,
      name: newName,
      type: p.type,
      product_line: p.product_line,
      grade: p.grade,
      variacao: p.variacao,
      opcional_nome: p.opcional_nome,
      opcional_valor_fabrica: p.opcional_valor_fabrica,
      opcional_valor_venda: p.opcional_valor_venda,
      cod_fornecedor: p.cod_fornecedor || p.cod_group7 || undefined,
      cod_group7: p.cod_group7 || p.cod_fornecedor || undefined,
      ncm: p.ncm,
      model: p.model,
      unit: p.unit,
      cost_price: p.cost_price,
      sale_price: p.sale_price,
      dim_width_cm: p.dim_width_cm,
      dim_length_cm: p.dim_length_cm,
      dim_height_cm: p.dim_height_cm,
      variations: duplicatedVariations,
      kit_items: duplicatedKitItems,
      kit_price_mode: p.kit_price_mode,
      active: p.active,
    })

    await loadData()
    showToast({
      type: 'success',
      text: `Produto "${newName}" duplicado com sucesso! (SKU: ${nextSku})`,
    })
  }

  const handleWipeDatabase = async () => {
    if (
      window.confirm(
        'ATENÇÃO: Deseja realmente EXCLUIR TODOS OS PRODUTOS do banco de dados e reiniciar o contador de SKU? Esta ação não poderá ser desfeita.'
      )
    ) {
      setLoading(true)
      await clearAllV2Products()
      await loadData()
      showToast({
        type: 'success',
        text: 'Todos os produtos foram excluídos. Contador de SKU reiniciado.',
      })
    }
  }

  // Sort State
  const [sortField, setSortField] = useState<'sku' | 'name' | 'sale_price' | 'line'>('sku')
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc')

  const handleSort = (field: 'sku' | 'name' | 'sale_price' | 'line') => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortField(field)
      setSortDirection('asc')
    }
  }

  // Filtered products
  const filteredProducts = useMemo(() => {
    const q = search.toLowerCase().trim()
    return productsInFornecedor.filter((p) => {
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.code_sku && p.code_sku.toLowerCase().includes(q)) ||
        (p.cod_fornecedor && p.cod_fornecedor.toLowerCase().includes(q)) ||
        (p.cod_group7 && p.cod_group7.toLowerCase().includes(q)) ||
        (p.grade && p.grade.toLowerCase().includes(q)) ||
        (p.variacao && p.variacao.toLowerCase().includes(q)) ||
        (p.opcional_nome && p.opcional_nome.toLowerCase().includes(q)) ||
        (p.ncm && p.ncm.toLowerCase().includes(q)) ||
        (p.product_line && p.product_line.toLowerCase().includes(q))

      const lineTokens = p.product_line ? p.product_line.split('|').map((l) => l.trim()) : []
      const matchesLine = filterLine === 'TODAS' || lineTokens.includes(filterLine)
      const matchesGrade = filterGrade === 'TODAS' || (p.grade || '').trim() === filterGrade
      const matchesType = filterType === 'TODOS' || p.type === filterType

      return matchesSearch && matchesLine && matchesGrade && matchesType
    })
  }, [productsInFornecedor, search, filterLine, filterGrade, filterType])

  // Sorted products
  const sortedProducts = useMemo(() => {
    return [...filteredProducts].sort((a, b) => {
      let comp = 0
      if (sortField === 'sku') {
        const skuA = a.code_sku || ''
        const skuB = b.code_sku || ''
        comp = skuA.localeCompare(skuB, undefined, { numeric: true, sensitivity: 'base' })
      } else if (sortField === 'name') {
        comp = a.name.localeCompare(b.name)
      } else if (sortField === 'sale_price') {
        const valA = activePrices[a.id]?.vendas ?? a.sale_price ?? 0
        const valB = activePrices[b.id]?.vendas ?? b.sale_price ?? 0
        comp = valA - valB
      } else if (sortField === 'line') {
        comp = (a.product_line || '').localeCompare(b.product_line || '')
      }
      return sortDirection === 'asc' ? comp : -comp
    })
  }, [filteredProducts, sortField, sortDirection, activePrices])

  const typeList: (ProductType | 'TODOS')[] = ['TODOS', 'SIMPLES', 'VARIACAO', 'KIT']

  // Pagination (50 produtos por página)
  const ITEMS_PER_PAGE = 50
  const [page, setPage] = useState(1)

  useEffect(() => {
    setPage(1)
  }, [search, filterFornecedor, filterLine, filterGrade, filterType])

  const totalPages = Math.max(1, Math.ceil(sortedProducts.length / ITEMS_PER_PAGE))
  const currentPage = Math.min(page, totalPages)
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE
  const paginatedProducts = sortedProducts.slice(startIndex, startIndex + ITEMS_PER_PAGE)

  return (
    <div
      className="min-h-screen font-sans pb-16"
      style={{ background: 'linear-gradient(135deg, #EEF5F9 0%, #F0F7EE 100%)' }}
    >
      {/* Background Blobs */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden>
        <div
          className="absolute -top-40 -left-40 w-96 h-96 rounded-full opacity-10"
          style={{ background: 'radial-gradient(circle, #0D6BAF, transparent 70%)' }}
        />
        <div
          className="absolute -bottom-40 -right-20 w-96 h-96 rounded-full opacity-10"
          style={{ background: 'radial-gradient(circle, #7DC344, transparent 70%)' }}
        />
      </div>

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-5">
        {/* Title Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h1 className="text-3xl font-black tracking-tight" style={{ color: '#1A2E1A' }}>
              Catálogo de Produtos
            </h1>
            <p className="text-sm font-medium mt-1" style={{ color: '#4A6A4A' }}>
              Cadastre e gerencie produtos separados por Fornecedor (EKO&apos;7 e MADRESSENZA), Grade, Variação e Opcionais.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => exportProductsToCSV(sortedProducts)}
              className="!w-auto flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition shadow-2xs"
              title="Exportar catálogo atual para CSV"
            >
              <Download className="h-4 w-4 text-emerald-600" />
              Exportar CSV
            </button>

            <button
              onClick={handleWipeDatabase}
              className="!w-auto flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold text-red-600 bg-red-50 border border-red-200 hover:bg-red-100 transition shadow-2xs"
              title="Excluir todos os produtos e reiniciar SKU"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Zerar Banco
            </button>

            <button
              onClick={openNewModal}
              className="!w-auto flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold text-white transition shadow-2xs justify-center"
              style={{ background: '#0D6BAF' }}
            >
              <Plus className="h-4 w-4" />
              Novo Produto
            </button>
          </div>
        </div>

        {/* ── SEPARAÇÃO POR FORNECEDOR: EKO'7 vs MADRESSENZA ── */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => setFilterFornecedor('TODOS')}
            className={`!w-full text-left p-4 rounded-2xl border transition shadow-2xs flex items-center justify-between ${
              filterFornecedor === 'TODOS'
                ? '!bg-slate-900 !text-white !border-slate-900 ring-2 ring-slate-300'
                : '!bg-white !text-slate-700 !border-slate-200 hover:!bg-slate-50'
            }`}
          >
            <div>
              <span className="text-[10px] font-black uppercase tracking-wider opacity-75 block">
                Catálogo Unificado
              </span>
              <span className="text-base font-black block mt-0.5">Todos os Fornecedores</span>
            </div>
            <span
              className={`px-3 py-1 rounded-xl text-sm font-black tabular-nums ${
                filterFornecedor === 'TODOS'
                  ? 'bg-white/15 text-white'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              {fornecedorCounts.total}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setFilterFornecedor("EKO'7")}
            className={`!w-full text-left p-4 rounded-2xl border transition shadow-2xs flex items-center justify-between ${
              filterFornecedor === "EKO'7"
                ? '!bg-blue-700 !text-white !border-blue-700 ring-2 ring-blue-300'
                : '!bg-white !text-slate-700 !border-blue-200/80 hover:!bg-blue-50/50'
            }`}
          >
            <div>
              <span
                className={`text-[10px] font-black uppercase tracking-wider block ${
                  filterFornecedor === "EKO'7" ? 'text-blue-100' : 'text-blue-600'
                }`}
              >
                Fornecedor Principal
              </span>
              <span className="text-base font-black block mt-0.5">EKO&apos;7</span>
            </div>
            <span
              className={`px-3 py-1 rounded-xl text-sm font-black tabular-nums ${
                filterFornecedor === "EKO'7"
                  ? 'bg-white/20 text-white'
                  : 'bg-blue-50 text-blue-700 border border-blue-200'
              }`}
            >
              {fornecedorCounts.eko}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setFilterFornecedor('MADRESSENZA')}
            className={`!w-full text-left p-4 rounded-2xl border transition shadow-2xs flex items-center justify-between ${
              filterFornecedor === 'MADRESSENZA'
                ? '!bg-amber-600 !text-white !border-amber-600 ring-2 ring-amber-300'
                : '!bg-white !text-slate-700 !border-amber-200/80 hover:!bg-amber-50/50'
            }`}
          >
            <div>
              <span
                className={`text-[10px] font-black uppercase tracking-wider block ${
                  filterFornecedor === 'MADRESSENZA' ? 'text-amber-100' : 'text-amber-700'
                }`}
              >
                Aromas &amp; Bem-Estar
              </span>
              <span className="text-base font-black block mt-0.5">MADRESSENZA</span>
            </div>
            <span
              className={`px-3 py-1 rounded-xl text-sm font-black tabular-nums ${
                filterFornecedor === 'MADRESSENZA'
                  ? 'bg-white/20 text-white'
                  : 'bg-amber-50 text-amber-800 border border-amber-200'
              }`}
            >
              {fornecedorCounts.mad}
            </span>
          </button>
        </div>

        {/* ── SEARCH & FILTER BAR ── */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="flex flex-col lg:flex-row items-center gap-3 justify-between">
            <div className="relative w-full lg:flex-1 lg:max-w-md">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                placeholder="Buscar por descrição, SKU, cód. fornecedor, grade, opcional, NCM..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 rounded-xl text-xs border border-slate-200 bg-slate-50 outline-none focus:border-blue-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto justify-start lg:justify-end">
              {/* Line Filter Combobox */}
              <div className="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">
                  Linha:
                </span>
                <select
                  value={filterLine}
                  onChange={(e) => setFilterLine(e.target.value)}
                  className="!w-auto !border-0 !bg-transparent !p-0 !pr-4 text-xs font-bold text-slate-800 outline-none cursor-pointer max-w-[190px]"
                >
                  <option value="TODAS">TODAS</option>
                  {distinctLines.map((line) => (
                    <option key={line} value={line}>
                      {line}
                    </option>
                  ))}
                </select>
              </div>

              {/* Grade Filter Combobox */}
              {distinctGrades.length > 0 && (
                <div className="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200">
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">
                    Grade:
                  </span>
                  <select
                    value={filterGrade}
                    onChange={(e) => setFilterGrade(e.target.value)}
                    className="!w-auto !border-0 !bg-transparent !p-0 !pr-4 text-xs font-bold text-slate-800 outline-none cursor-pointer max-w-[170px]"
                  >
                    <option value="TODAS">TODAS</option>
                    {distinctGrades.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Type selector pills */}
              <div className="flex items-center gap-1 overflow-x-auto">
                <span className="text-[11px] font-bold text-slate-400 mr-1 uppercase whitespace-nowrap">
                  Tipo:
                </span>
                {typeList.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setFilterType(t)}
                    className={`!w-auto px-2.5 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                      filterType === t
                        ? '!bg-blue-600 !text-white shadow-2xs'
                        : '!bg-slate-100 !text-slate-600 hover:!bg-slate-200'
                    }`}
                  >
                    {t === 'VARIACAO' ? 'GRADE' : t}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* ── PRODUCTS TABLE ── */}
        {loading ? (
          <div className="py-16 text-center bg-white rounded-2xl border border-slate-200">
            <Loader2 className="h-8 w-8 animate-spin mx-auto text-blue-600 mb-2" />
            <p className="text-sm font-medium text-slate-500">Carregando produtos...</p>
          </div>
        ) : sortedProducts.length === 0 ? (
          <div className="py-16 text-center bg-white rounded-2xl border border-dashed border-slate-200">
            <Package className="h-10 w-10 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-bold text-slate-600">Nenhum produto encontrado</p>
            <p className="text-xs text-slate-400 mt-1">
              Cadastre um novo produto ou importe sua planilha no menu Tabela de Preços.
            </p>
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-black uppercase text-slate-500 tracking-wider">
                    <th
                      onClick={() => handleSort('sku')}
                      className="p-3.5 cursor-pointer hover:bg-slate-100/80 transition select-none group"
                      title="Clique para ordenar por SKU"
                    >
                      <div className="flex items-center gap-1.5">
                        <span>SKU / Fornecedor / Descrição</span>
                        {sortField === 'sku' ? (
                          sortDirection === 'asc' ? (
                            <ArrowUp className="h-3.5 w-3.5 text-blue-600 font-black" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5 text-blue-600 font-black" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 text-slate-300 opacity-0 group-hover:opacity-100 transition" />
                        )}
                      </div>
                    </th>
                    <th className="p-3.5">Grade / Variação / Opcional</th>
                    <th
                      onClick={() => handleSort('line')}
                      className="p-3.5 cursor-pointer hover:bg-slate-100/80 transition select-none group"
                      title="Clique para ordenar por Linha"
                    >
                      <div className="flex items-center gap-1.5">
                        <span>Linha</span>
                        {sortField === 'line' ? (
                          sortDirection === 'asc' ? (
                            <ArrowUp className="h-3.5 w-3.5 text-blue-600 font-black" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5 text-blue-600 font-black" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 text-slate-300 opacity-0 group-hover:opacity-100 transition" />
                        )}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort('sale_price')}
                      className="p-3.5 cursor-pointer hover:bg-slate-100/80 transition select-none group text-right"
                      title="Clique para ordenar por Valor Venda"
                    >
                      <div className="flex items-center justify-end gap-1.5">
                        <span>Fábrica / Venda</span>
                        {sortField === 'sale_price' ? (
                          sortDirection === 'asc' ? (
                            <ArrowUp className="h-3.5 w-3.5 text-blue-600 font-black" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5 text-blue-600 font-black" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 text-slate-300 opacity-0 group-hover:opacity-100 transition" />
                        )}
                      </div>
                    </th>
                    <th className="p-3.5">Status</th>
                    <th className="p-3.5 text-center">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs font-medium text-slate-700">
                  {paginatedProducts.map((p) => {
                    const isExpanded = expandedRows[p.id] || false
                    const hasDetails =
                      (p.variations && p.variations.length > 0) ||
                      (p.kit_items && p.kit_items.length > 0)
                    const fornecedor = normalizeFornecedor(p.fornecedor, p.bu, p.product_line, p.name)
                    const codForn = p.cod_fornecedor || p.cod_group7
                    const fabPrice = activePrices[p.id]?.fabrica ?? p.cost_price ?? 0
                    const salePrice = activePrices[p.id]?.vendas ?? p.sale_price ?? 0
                    const opcVenda = activePrices[p.id]?.opcVendas ?? p.opcional_valor_venda ?? 0

                    return (
                      <React.Fragment key={p.id}>
                        <tr className="hover:bg-slate-50/80 transition">
                          <td className="p-3.5">
                            <div className="flex items-start gap-2">
                              {hasDetails && (
                                <button
                                  type="button"
                                  onClick={() => toggleRowExpand(p.id)}
                                  className="!w-auto text-slate-400 hover:text-slate-700 p-0.5 rounded mt-0.5"
                                >
                                  {isExpanded ? (
                                    <ChevronUp className="h-4 w-4" />
                                  ) : (
                                    <ChevronDown className="h-4 w-4" />
                                  )}
                                </button>
                              )}
                              <div>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span
                                    className={`text-[10px] font-black px-2 py-0.5 rounded border ${
                                      fornecedor === 'MADRESSENZA'
                                        ? 'bg-amber-50 text-amber-800 border-amber-300'
                                        : 'bg-blue-50 text-blue-700 border-blue-200'
                                    }`}
                                  >
                                    {fornecedor}
                                  </span>
                                  <span className="text-[10px] font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded font-mono">
                                    {p.code_sku || 'SKU'}
                                  </span>
                                  {codForn && (
                                    <span
                                      className="text-[10px] font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded font-mono border border-purple-200"
                                      title="Cód. Fornecedor"
                                    >
                                      Cód: {codForn}
                                    </span>
                                  )}
                                  {p.ncm && (
                                    <span
                                      className="text-[10px] font-semibold text-slate-500 bg-slate-50 px-1.5 py-0.5 rounded font-mono border border-slate-200"
                                      title="NCM"
                                    >
                                      NCM {p.ncm}
                                    </span>
                                  )}
                                  {p.type !== 'SIMPLES' && (
                                    <span
                                      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-black uppercase border ${
                                        p.type === 'VARIACAO'
                                          ? 'bg-purple-50 text-purple-700 border-purple-200'
                                          : 'bg-amber-50 text-amber-700 border-amber-200'
                                      }`}
                                    >
                                      {p.type === 'VARIACAO'
                                        ? `GRADE (${p.variations?.length || 0})`
                                        : p.type}
                                    </span>
                                  )}
                                </div>
                                <span className="font-bold text-slate-900 text-sm mt-1 block">
                                  {p.name}
                                </span>
                              </div>
                            </div>
                          </td>

                          <td className="p-3.5 space-y-1">
                            {p.grade ? (
                              <span className="inline-block text-[11px] font-bold text-slate-800 bg-sky-50 border border-sky-200 px-2 py-0.5 rounded-md mr-1">
                                {p.grade}
                              </span>
                            ) : null}
                            {p.variacao ? (
                              <span className="inline-block text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md">
                                Var: {p.variacao}
                              </span>
                            ) : null}
                            {p.opcional_nome ? (
                              <div className="text-[10px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md flex items-center gap-1 w-fit mt-0.5">
                                <Sparkles className="h-3 w-3 text-emerald-600 shrink-0" />
                                <span>
                                  {p.opcional_nome}
                                  {opcVenda > 0 ? ` (+${formatCurrency(opcVenda)})` : ''}
                                </span>
                              </div>
                            ) : null}
                            {!p.grade && !p.variacao && !p.opcional_nome && (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>

                          <td className="p-3.5">
                            <span className="inline-block font-bold text-slate-800 bg-slate-100 px-2.5 py-1 rounded-lg text-[11px]">
                              {p.product_line || 'Geral'}
                            </span>
                          </td>

                          <td className="p-3.5 text-right tabular-nums">
                            <div className="font-black text-emerald-700 text-xs">
                              Venda: {formatCurrency(salePrice)}
                            </div>
                            <div className="text-[10px] font-semibold text-slate-500">
                              Fábrica: {fabPrice > 0 ? formatCurrency(fabPrice) : '—'}
                            </div>
                          </td>

                          <td className="p-3.5">
                            <button
                              type="button"
                              onClick={() => handleToggleActive(p)}
                              className={`!w-auto px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider transition ${
                                p.active
                                  ? '!bg-emerald-100 !text-emerald-800 border border-emerald-200'
                                  : '!bg-slate-100 !text-slate-500 border border-slate-200'
                              }`}
                            >
                              {p.active ? 'Ativo' : 'Inativo'}
                            </button>
                          </td>

                          <td className="p-3.5 text-center">
                            <button
                              type="button"
                              onClick={() => openEditModal(p)}
                              className="!w-auto p-1.5 rounded-lg text-blue-600 hover:bg-blue-100 hover:text-blue-700 transition border border-slate-200 bg-slate-50 shadow-2xs inline-flex items-center justify-center"
                              title="Editar Produto"
                            >
                              <Edit2 className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>

                        {/* EXPANDABLE DETAILS ROW */}
                        {isExpanded && hasDetails && (
                          <tr className="bg-slate-50/70 border-b border-slate-200">
                            <td colSpan={6} className="p-4 pl-12">
                              {p.type === 'VARIACAO' && p.variations && (
                                <div className="space-y-2">
                                  <p className="text-[11px] font-black uppercase tracking-wider text-purple-800">
                                    Grade de Dimensões / Variações &amp; Opcionais ({p.variations.length})
                                  </p>
                                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                                    {p.variations.map((v) => {
                                      const opcNome = v.opcional_nome || p.opcional_nome
                                      const opcVenda = v.opcional_valor_venda ?? p.opcional_valor_venda ?? 0
                                      return (
                                        <div
                                          key={v.id}
                                          className="bg-white p-2.5 rounded-xl border border-purple-100 text-xs shadow-2xs flex justify-between items-start gap-2"
                                        >
                                          <div className="min-w-0">
                                            <p className="font-bold text-slate-800 truncate">
                                              {v.grade || v.name}
                                              {v.variacao ? ` · ${v.variacao}` : ''}
                                            </p>
                                            <p className="text-[10px] text-slate-400 font-mono">{v.sku}</p>
                                            {opcNome && (
                                              <p className="text-[10px] text-emerald-700 font-semibold mt-0.5 truncate">
                                                + {opcNome}{opcVenda > 0 ? ` (${formatCurrency(opcVenda)})` : ''}
                                              </p>
                                            )}
                                          </div>
                                          <div className="text-right shrink-0">
                                            <p className="font-bold text-emerald-700">
                                              {formatCurrency(v.sale_price)}
                                            </p>
                                            <p className="text-[10px] text-slate-400">
                                              Fábrica: {formatCurrency(v.cost_price)}
                                            </p>
                                          </div>
                                        </div>
                                      )
                                    })}
                                  </div>
                                </div>
                              )}

                              {p.type === 'KIT' && p.kit_items && (
                                <div className="space-y-2">
                                  <p className="text-[11px] font-black uppercase tracking-wider text-amber-800">
                                    Componentes do Kit ({p.kit_items.length})
                                  </p>
                                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                                    {p.kit_items.map((item, idx) => (
                                      <div
                                        key={idx}
                                        className="bg-white p-2.5 rounded-xl border border-amber-100 text-xs shadow-2xs flex justify-between items-center"
                                      >
                                        <div>
                                          <p className="font-bold text-slate-800">{item.product_name}</p>
                                          <p className="text-[10px] text-slate-400">
                                            Qtd: {item.quantity}x
                                          </p>
                                        </div>
                                        <div className="text-right">
                                          <p className="font-bold text-emerald-700">
                                            {formatCurrency(item.quantity * item.unit_price)}
                                          </p>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination & Count footer */}
            {!loading && sortedProducts.length > 0 && (
              <div className="flex items-center justify-between p-4 border-t border-slate-100 flex-wrap gap-3 bg-white">
                <p className="text-xs font-medium text-slate-500">
                  Mostrando <span className="font-bold text-slate-700">{startIndex + 1}</span> a{' '}
                  <span className="font-bold text-slate-700">
                    {Math.min(startIndex + ITEMS_PER_PAGE, sortedProducts.length)}
                  </span>{' '}
                  de <span className="font-bold text-slate-700">{sortedProducts.length}</span> produtos
                  {sortedProducts.length !== products.length &&
                    ` (filtrado de ${products.length} no total)`}
                </p>
                {totalPages > 1 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={currentPage === 1}
                      className={`!w-auto px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                        currentPage === 1
                          ? 'border-slate-200 text-slate-300 cursor-not-allowed bg-slate-50'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer bg-white'
                      }`}
                    >
                      Anterior
                    </button>
                    <span className="text-xs font-bold text-slate-700 px-1">
                      Página {currentPage} de {totalPages}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      disabled={currentPage === totalPages}
                      className={`!w-auto px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                        currentPage === totalPages
                          ? 'border-slate-200 text-slate-300 cursor-not-allowed bg-slate-50'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer bg-white'
                      }`}
                    >
                      Próxima
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── MODAL DE PRODUCT CADASTRO / EDIÇÃO ── */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-3xl w-full p-6 shadow-2xl space-y-5 my-8 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <Package className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-900 uppercase tracking-tight">
                    {editingProd ? 'Editar Produto' : 'Novo Produto'}
                  </h3>
                  <p className="text-xs font-medium text-slate-500">
                    Selecione o fornecedor (EKO&apos;7 ou MADRESSENZA) e preencha os dados da nova estrutura.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="!w-auto text-slate-400 hover:text-slate-700 p-1 rounded-xl transition"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              {/* FORNECEDOR SELECTOR: EKO'7 vs MADRESSENZA */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wide">
                  Fornecedor / Marca *
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleChangeFormFornecedor("EKO'7")}
                    className={`p-3 rounded-xl text-xs font-black uppercase transition border flex items-center justify-center gap-2 ${
                      form.fornecedor === "EKO'7"
                        ? '!bg-blue-700 !text-white !border-blue-700 ring-2 ring-blue-300 shadow-2xs'
                        : '!bg-slate-50 !text-slate-700 !border-slate-200 hover:!bg-blue-50/60'
                    }`}
                  >
                    <span>EKO&apos;7</span>
                    <span className="text-[10px] font-normal opacity-80">(Pontuação ativa)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleChangeFormFornecedor('MADRESSENZA')}
                    className={`p-3 rounded-xl text-xs font-black uppercase transition border flex items-center justify-center gap-2 ${
                      form.fornecedor === 'MADRESSENZA'
                        ? '!bg-amber-600 !text-white !border-amber-600 ring-2 ring-amber-300 shadow-2xs'
                        : '!bg-slate-50 !text-slate-700 !border-slate-200 hover:!bg-amber-50/60'
                    }`}
                  >
                    <span>MADRESSENZA</span>
                    <span className="text-[10px] font-normal opacity-80">(Sem ponto)</span>
                  </button>
                </div>
              </div>

              {/* PRODUCT TYPE SELECTOR */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wide">
                  Tipo de Produto *
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, type: 'SIMPLES' })}
                    className={`flex items-center justify-center gap-1.5 p-2.5 rounded-xl text-xs font-black uppercase transition border ${
                      form.type === 'SIMPLES'
                        ? '!bg-blue-600 !text-white !border-blue-600 shadow-2xs ring-2 ring-blue-300'
                        : '!bg-slate-50 !text-slate-700 !border-slate-200 hover:!bg-slate-100'
                    }`}
                  >
                    <Box className="h-4 w-4" />
                    Simples
                  </button>

                  <button
                    type="button"
                    onClick={() => setForm({ ...form, type: 'VARIACAO' })}
                    className={`flex items-center justify-center gap-1.5 p-2.5 rounded-xl text-xs font-black uppercase transition border ${
                      form.type === 'VARIACAO'
                        ? '!bg-purple-600 !text-white !border-purple-600 shadow-2xs ring-2 ring-purple-300'
                        : '!bg-slate-50 !text-slate-700 !border-slate-200 hover:!bg-slate-100'
                    }`}
                  >
                    <Layers className="h-4 w-4" />
                    Com Grade
                  </button>

                  <button
                    type="button"
                    onClick={() => setForm({ ...form, type: 'KIT' })}
                    className={`flex items-center justify-center gap-1.5 p-2.5 rounded-xl text-xs font-black uppercase transition border ${
                      form.type === 'KIT'
                        ? '!bg-amber-600 !text-white !border-amber-600 shadow-2xs ring-2 ring-amber-300'
                        : '!bg-slate-50 !text-slate-700 !border-slate-200 hover:!bg-slate-100'
                    }`}
                  >
                    <Boxes className="h-4 w-4" />
                    KIT / Combo
                  </button>
                </div>
              </div>

              {/* BASIC FIELDS */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-bold text-slate-700">ID / Código SKU</label>
                    <span className="text-[10px] font-black uppercase tracking-wider bg-blue-100 text-blue-700 px-2 py-0.5 rounded-md">
                      Auto
                    </span>
                  </div>
                  <input
                    type="text"
                    readOnly
                    value={form.code_sku || 'Gerado automaticamente'}
                    className="w-full rounded-xl px-3.5 py-2.5 border border-slate-200 bg-slate-100 text-slate-600 font-mono font-bold text-xs outline-none cursor-not-allowed select-none"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Cód. Fornecedor</label>
                  <input
                    type="text"
                    placeholder="Ex: 304003000021"
                    value={form.cod_fornecedor}
                    onChange={(e) => setForm({ ...form, cod_fornecedor: e.target.value })}
                    className="w-full rounded-xl px-3.5 py-2.5 border border-slate-200 font-mono text-xs outline-none focus:border-blue-500 uppercase"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">NCM</label>
                  <input
                    type="text"
                    placeholder="Ex: 9404.29.00"
                    value={form.ncm}
                    onChange={(e) => setForm({ ...form, ncm: e.target.value })}
                    className="w-full rounded-xl px-3.5 py-2.5 border border-slate-200 font-mono text-xs outline-none focus:border-blue-500"
                  />
                </div>

                <div className="md:col-span-3">
                  <label className="block font-bold text-slate-700 mb-1">Descrição Produto *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: DIAMANTE ou FRAGRANCE DIFFUSER AGAPE 250 ML"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full rounded-xl px-3.5 py-2.5 border border-slate-200 font-medium text-sm outline-none focus:border-blue-500"
                  />
                </div>

                {/* GRADE E VARIAÇÃO */}
                <div className="md:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">
                    Grade / Medida (GRADE)
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: 0,88 x 1,88 x 0,40m | BOX 1,38m | PARA COLCHÃO 1,58 X 1,98M"
                    value={form.grade}
                    onChange={(e) => setForm({ ...form, grade: e.target.value })}
                    className="w-full rounded-xl px-3.5 py-2.5 border border-slate-200 font-medium text-xs outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Variação (VARIAÇÃO)
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: 34/35, P, M, G..."
                    value={form.variacao}
                    onChange={(e) => setForm({ ...form, variacao: e.target.value })}
                    className="w-full rounded-xl px-3.5 py-2.5 border border-slate-200 font-medium text-xs outline-none focus:border-blue-500"
                  />
                </div>

                {/* LINHA DO PRODUTO - TAGS / AUTOCOMPLETE */}
                <div className="relative md:col-span-3">
                  <label className="block font-bold text-slate-700 mb-1">
                    Linha do Produto (LINHA)
                  </label>

                  {lineTags.length > 0 && (
                    <div className="flex flex-wrap gap-2 mb-2">
                      {lineTags.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-blue-100 text-blue-700"
                        >
                          {tag}
                          <button
                            type="button"
                            onClick={() => setLineTags(lineTags.filter((t) => t !== tag))}
                            className="!w-auto hover:text-blue-900 focus:outline-none"
                          >
                            &times;
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      required={lineTags.length === 0}
                      placeholder="Digite o nome da Linha e pressione Enter..."
                      value={lineInput}
                      onFocus={() => setLineSuggestionsOpen(true)}
                      onChange={(e) => {
                        setLineInput(e.target.value)
                        setLineSuggestionsOpen(true)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          const val = lineInput.trim()
                          if (val && !lineTags.includes(val)) {
                            setLineTags([...lineTags, val])
                          }
                          setLineInput('')
                          setLineSuggestionsOpen(false)
                        }
                      }}
                      onBlur={() => setTimeout(() => setLineSuggestionsOpen(false), 200)}
                      className="w-full rounded-xl px-3.5 py-2.5 border border-slate-200 font-medium text-sm outline-none focus:border-blue-500"
                    />
                  </div>

                  {lineSuggestionsOpen &&
                    lineInput.trim().length > 0 &&
                    allDistinctLines.filter(
                      (l) => l.toLowerCase().includes(lineInput.toLowerCase()) && !lineTags.includes(l)
                    ).length > 0 && (
                      <div className="absolute z-50 left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-xl shadow-xl max-h-40 overflow-y-auto">
                        {allDistinctLines
                          .filter(
                            (l) => l.toLowerCase().includes(lineInput.toLowerCase()) && !lineTags.includes(l)
                          )
                          .map((line) => (
                            <div
                              key={line}
                              onMouseDown={(e) => {
                                e.preventDefault()
                                if (!lineTags.includes(line)) {
                                  setLineTags([...lineTags, line])
                                }
                                setLineInput('')
                                setLineSuggestionsOpen(false)
                              }}
                              className="px-3.5 py-2 hover:bg-blue-50 cursor-pointer text-xs font-bold text-slate-700 flex items-center justify-between"
                            >
                              <span>{line}</span>
                              <span className="text-[10px] text-blue-600">Adicionar</span>
                            </div>
                          ))}
                      </div>
                    )}
                </div>

                {/* PRICES */}
                {form.type !== 'KIT' && (
                  <div className="md:col-span-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="font-bold text-slate-700">Valor Fábrica (R$)</label>
                        {editingProd && activePrices[editingProd.id] && (
                          <span
                            className="text-[10px] text-slate-400 flex items-center gap-0.5"
                            title="Alterações de preços são feitas na Tabela de Preço"
                          >
                            <Lock className="h-2.5 w-2.5" /> Tabela de Preço
                          </span>
                        )}
                      </div>
                      {editingProd && activePrices[editingProd.id] ? (
                        <div className="w-full rounded-xl px-3.5 py-2.5 border border-slate-200 font-bold text-sm text-slate-700 bg-slate-100 cursor-not-allowed select-none">
                          {formatCurrency(activePrices[editingProd.id].fabrica)}
                        </div>
                      ) : (
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={form.cost_price || ''}
                          onChange={(e) =>
                            setForm({ ...form, cost_price: parseFloat(e.target.value) || 0 })
                          }
                          placeholder="0,00"
                          className="w-full rounded-xl px-3.5 py-2.5 border border-slate-200 font-bold text-sm text-slate-800 outline-none focus:border-blue-500"
                        />
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="font-bold text-emerald-800">Valor Venda (R$)</label>
                        {editingProd && activePrices[editingProd.id] && (
                          <span
                            className="text-[10px] text-slate-400 flex items-center gap-0.5"
                            title="Alterações de preços são feitas na Tabela de Preço"
                          >
                            <Lock className="h-2.5 w-2.5" /> Tabela de Preço
                          </span>
                        )}
                      </div>
                      {editingProd && activePrices[editingProd.id] ? (
                        <div className="w-full rounded-xl px-3.5 py-2.5 border border-slate-200 font-bold text-sm text-emerald-800 bg-slate-100 cursor-not-allowed select-none">
                          {formatCurrency(activePrices[editingProd.id].vendas)}
                        </div>
                      ) : (
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={form.sale_price || ''}
                          onChange={(e) =>
                            setForm({ ...form, sale_price: parseFloat(e.target.value) || 0 })
                          }
                          placeholder="0,00"
                          className="w-full rounded-xl px-3.5 py-2.5 border border-slate-200 font-bold text-sm text-emerald-800 outline-none focus:border-emerald-500"
                        />
                      )}
                    </div>
                  </div>
                )}

                {/* OPCIONAL E PREÇOS OPCIONAIS */}
                <div className="md:col-span-3 bg-emerald-50/60 p-3.5 rounded-2xl border border-emerald-200 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-black uppercase text-emerald-900 tracking-wide">
                    <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Opcional do Produto (Ex: Eletrônicos / Quântica + Vibro)</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1 text-[11px]">
                        Descrição do Opcional
                      </label>
                      <input
                        type="text"
                        placeholder="Ex: ELETRÔNICOS [QUÂNTICA + VIBRO e CROMO]"
                        value={form.opcional_nome}
                        onChange={(e) => setForm({ ...form, opcional_nome: e.target.value })}
                        className="w-full rounded-xl px-3 py-2 border border-emerald-200 bg-white font-medium text-xs outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1 text-[11px]">
                        Valor Fábrica Opcional (R$)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0,00"
                        value={form.opcional_valor_fabrica || ''}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            opcional_valor_fabrica: parseFloat(e.target.value) || 0,
                          })
                        }
                        className="w-full rounded-xl px-3 py-2 border border-emerald-200 bg-white font-bold text-xs text-slate-800 outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-emerald-800 mb-1 text-[11px]">
                        Valor Venda Opcional (R$)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0,00"
                        value={form.opcional_valor_venda || ''}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            opcional_valor_venda: parseFloat(e.target.value) || 0,
                          })
                        }
                        className="w-full rounded-xl px-3 py-2 border border-emerald-200 bg-white font-bold text-xs text-emerald-800 outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* ── MODE 2: GRADE / VARIAÇÕES ── */}
              {form.type === 'VARIACAO' && (
                <div className="bg-purple-50/60 p-4 rounded-2xl border border-purple-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-xs font-black uppercase text-purple-900 tracking-wide flex items-center gap-1.5">
                        <Layers className="h-4 w-4 text-purple-700" />
                        Grade de Dimensões / Variações ({form.variations.length})
                      </h4>
                    </div>
                    <button
                      type="button"
                      onClick={addVariationRow}
                      className="!w-auto px-3 py-1.5 rounded-xl text-xs font-bold bg-purple-600 text-white hover:bg-purple-700 transition flex items-center gap-1 shadow-2xs"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Adicionar Item na Grade
                    </button>
                  </div>

                  <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                    {form.variations.map((v) => (
                      <div
                        key={v.id}
                        className="bg-white p-3 rounded-xl border border-purple-200 text-xs space-y-2 shadow-2xs"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                          <div className="sm:col-span-2">
                            <label className="block font-bold text-slate-700 text-[10px] mb-0.5">
                              Grade / Dimensão (ex: 0,88 x 1,88 x 0,40m)
                            </label>
                            <input
                              type="text"
                              value={v.grade ?? v.name}
                              onChange={(e) => updateVariationRow(v.id, 'grade', e.target.value)}
                              className="w-full rounded-lg px-2.5 py-1.5 border border-slate-200 font-semibold"
                            />
                          </div>
                          <div>
                            <label className="block font-bold text-slate-700 text-[10px] mb-0.5">
                              Variação (ex: 34/35)
                            </label>
                            <input
                              type="text"
                              value={v.variacao || ''}
                              onChange={(e) => updateVariationRow(v.id, 'variacao', e.target.value)}
                              className="w-full rounded-lg px-2.5 py-1.5 border border-slate-200 font-semibold"
                            />
                          </div>
                          <div>
                            <label className="font-bold text-slate-700 text-[10px] block mb-0.5">
                              SKU Grade
                            </label>
                            <input
                              type="text"
                              readOnly
                              value={v.sku || `${form.code_sku}-G`}
                              className="w-full rounded-lg px-2.5 py-1.5 border border-slate-200 bg-slate-50 font-mono text-slate-600 text-xs cursor-not-allowed select-none"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end">
                          <div>
                            <label className="block font-bold text-slate-600 text-[10px] mb-0.5">
                              Valor Fábrica (R$)
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              value={v.cost_price}
                              onChange={(e) =>
                                updateVariationRow(v.id, 'cost_price', parseFloat(e.target.value) || 0)
                              }
                              className="w-full rounded-lg px-2.5 py-1 border border-slate-200"
                            />
                          </div>
                          <div>
                            <label className="block font-bold text-emerald-800 text-[10px] mb-0.5">
                              Valor Venda (R$)
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              value={v.sale_price}
                              onChange={(e) =>
                                updateVariationRow(v.id, 'sale_price', parseFloat(e.target.value) || 0)
                              }
                              className="w-full rounded-lg px-2.5 py-1 border border-slate-200 font-bold text-emerald-800"
                            />
                          </div>
                          <div className="col-span-2 sm:col-span-2">
                            <label className="block font-bold text-emerald-700 text-[10px] mb-0.5">
                              Opcional (+ Venda R$)
                            </label>
                            <div className="flex gap-1">
                              <input
                                type="text"
                                placeholder="Descrição opcional"
                                value={v.opcional_nome || ''}
                                onChange={(e) =>
                                  updateVariationRow(v.id, 'opcional_nome', e.target.value)
                                }
                                className="flex-1 rounded-lg px-2 py-1 border border-emerald-200 text-[11px]"
                              />
                              <input
                                type="number"
                                step="0.01"
                                placeholder="R$"
                                value={v.opcional_valor_venda || ''}
                                onChange={(e) =>
                                  updateVariationRow(
                                    v.id,
                                    'opcional_valor_venda',
                                    parseFloat(e.target.value) || 0
                                  )
                                }
                                className="w-20 rounded-lg px-2 py-1 border border-emerald-200 font-bold text-emerald-800"
                              />
                            </div>
                          </div>
                          <div className="flex items-end justify-end">
                            <button
                              type="button"
                              onClick={() => removeVariationRow(v.id)}
                              className="!w-auto text-red-500 hover:text-red-700 p-1 flex items-center gap-1 font-bold text-[10px]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Remover
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ── MODE 3: KIT / COMBO ── */}
              {form.type === 'KIT' && (
                <div className="bg-amber-50/60 p-4 rounded-2xl border border-amber-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-xs font-black uppercase text-amber-900 tracking-wide flex items-center gap-1.5">
                        <Boxes className="h-4 w-4 text-amber-700" />
                        Componentes do Kit / Combo ({form.kit_items.length})
                      </h4>
                    </div>
                  </div>

                  {/* Add Product selector to Kit */}
                  <div className="flex gap-2">
                    <select
                      id="kitProdSelect"
                      className="flex-1 rounded-xl px-3 py-2 border border-amber-300 text-xs font-bold bg-white text-slate-800 outline-none"
                    >
                      <option value="">Selecione um produto para incluir no Kit...</option>
                      {products
                        .filter((p) => p.id !== editingProd?.id)
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.code_sku} - {p.name}
                            {p.grade ? ` (${p.grade})` : ''} ({formatCurrency(p.sale_price)})
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        const sel = (document.getElementById('kitProdSelect') as HTMLSelectElement)
                          ?.value
                        if (sel) addKitItemRow(sel)
                      }}
                      className="!w-auto px-3.5 py-2 bg-amber-600 text-white rounded-xl text-xs font-bold hover:bg-amber-700 transition"
                    >
                      + Incluir no Kit
                    </button>
                  </div>

                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {form.kit_items.map((item, idx) => (
                      <div
                        key={idx}
                        className="bg-white p-3 rounded-xl border border-amber-200 text-xs flex items-center justify-between shadow-2xs"
                      >
                        <div>
                          <p className="font-bold text-slate-900">{item.product_name}</p>
                          <p className="text-[10px] text-slate-400">
                            Preço Unitário: {formatCurrency(item.unit_price)}
                          </p>
                        </div>

                        <div className="flex items-center gap-3">
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] font-bold text-slate-500">Qtd:</span>
                            <input
                              type="number"
                              min="1"
                              value={item.quantity}
                              onChange={(e) =>
                                updateKitItemRow(
                                  idx,
                                  parseInt(e.target.value, 10) || 1,
                                  item.unit_price
                                )
                              }
                              className="w-14 text-center font-bold py-1 rounded-lg border border-slate-200"
                            />
                          </div>

                          <span className="font-black text-emerald-800 text-xs w-24 text-right">
                            {formatCurrency(item.quantity * item.unit_price)}
                          </span>

                          <button
                            type="button"
                            onClick={() => removeKitItemRow(idx)}
                            className="!w-auto text-red-500 hover:text-red-700 p-1"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="pt-2 border-t border-amber-200/60 flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-4 text-xs font-bold text-amber-900">
                      <span>Cálculo do Preço:</span>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="kit_price_mode"
                          checked={form.kit_price_mode === 'AUTO'}
                          onChange={() => {
                            const autoPrice = form.kit_items.reduce(
                              (sum, i) => sum + i.quantity * i.unit_price,
                              0
                            )
                            setForm({ ...form, kit_price_mode: 'AUTO', sale_price: autoPrice })
                          }}
                        />
                        Automático (Soma dos itens)
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="kit_price_mode"
                          checked={form.kit_price_mode === 'MANUAL'}
                          onChange={() => setForm({ ...form, kit_price_mode: 'MANUAL' })}
                        />
                        Manual (Desconto Kit)
                      </label>
                    </div>

                    <div className="text-right">
                      <span className="text-[10px] text-amber-800 font-bold uppercase block">
                        Valor Venda Kit
                      </span>
                      {form.kit_price_mode === 'AUTO' ? (
                        <span className="text-base font-black text-emerald-800">
                          {formatCurrency(
                            form.kit_items.reduce((sum, i) => sum + i.quantity * i.unit_price, 0)
                          )}
                        </span>
                      ) : (
                        <input
                          type="number"
                          step="0.01"
                          value={form.sale_price}
                          onChange={(e) =>
                            setForm({ ...form, sale_price: parseFloat(e.target.value) || 0 })
                          }
                          className="w-28 text-right font-black text-sm py-1 rounded-lg border border-amber-300 text-emerald-800 bg-white"
                        />
                      )}
                    </div>
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {editingProd && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          handleDuplicate(editingProd)
                          setModalOpen(false)
                        }}
                        className="!w-auto p-2.5 rounded-xl border border-purple-200 bg-purple-50 text-purple-700 hover:bg-purple-100 transition shadow-2xs"
                        title="Duplicar Produto"
                      >
                        <Copy className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(editingProd.id)}
                        className="!w-auto p-2.5 rounded-xl border border-red-200 bg-red-50 text-red-600 hover:bg-red-100 transition shadow-2xs"
                        title="Excluir Produto"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="!w-auto px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 border border-slate-200 hover:bg-slate-50"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="!w-auto px-6 py-2.5 rounded-xl text-xs font-bold text-white shadow-sm"
                    style={{ background: '#0D6BAF' }}
                  >
                    {saving ? 'Salvando...' : 'Salvar Produto'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Toast ── */}
      {toast && (
        <div
          className="fixed bottom-6 left-1/2 -translate-x-1/2 flex items-center gap-2.5 px-5 py-3 rounded-2xl shadow-xl text-sm font-bold z-50 transition-all"
          style={{
            background: toast.type === 'success' ? '#EBF5E8' : '#FEE8E8',
            border: `1px solid ${toast.type === 'success' ? '#C8E6C0' : '#FFCDD2'}`,
            color: toast.type === 'success' ? '#3A7A2A' : '#C62828',
          }}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          {toast.text}
        </div>
      )}
    </div>
  )
}
