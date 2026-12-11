import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { getCurrentV2User, canEditProductPrices } from '../services/v2AuthService'
import { normalizeFornecedor, FornecedorTipo } from '../services/v2ProdutosService'
import {
  listPriceTables,
  savePriceTable,
  deletePriceTable,
  renamePriceTable,
  setDefaultPriceTable,
  createPriceTableWithAllProducts,
  syncMissingProductsToPriceTable,
  calcSugestaoVendas,
  calcPonto,
  formatPonto,
  isMadressenzaItem,
  parseImportTextDetailed,
  parseWorkbookImport,
  executeImportToCatalogAndTable,
  exportPriceTableToCSV,
  lastSavePriceTableError,
  V2PriceTable,
  V2PriceTableItem,
  ParsedImportRow,
  ImportParseSummary,
  PriceTableFornecedor,
} from '../services/v2TabelaPrecoService'
import {
  Tag,
  Plus,
  Search,
  Upload,
  Download,
  RefreshCw,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  X,
  FileSpreadsheet,
  Percent,
  Coins,
  Sparkles,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Edit2,
  Star,
  FileUp,
} from 'lucide-react'

function formatCurrency(val: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0)
}

type Toast = { type: 'success' | 'error'; text: string }
type FornecedorFiltro = 'TODOS' | FornecedorTipo

export function V2TabelaPrecoPage() {
  const navigate = useNavigate()
  const currentUser = getCurrentV2User()
  const canEditPrices = canEditProductPrices(currentUser)

  useEffect(() => {
    if (!currentUser) navigate('/v2/login', { replace: true })
  }, [navigate, currentUser])

  const [tables, setTables] = useState<V2PriceTable[]>([])
  const [selectedTableId, setSelectedTableId] = useState<string>('')
  const [selectedTable, setSelectedTable] = useState<V2PriceTable | null>(null)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [filterFornecedor, setFilterFornecedor] = useState<FornecedorFiltro>('TODOS')
  const [filterLine, setFilterLine] = useState<string>('TODAS')

  // Edit item prices state (Restrito a suelenjalves e leoslemos)
  const [editingItem, setEditingItem] = useState<{
    item: V2PriceTableItem
    tabela_fabrica: number
    tabela_vendas_sul: number
    valor_fabrica_opcional: number
    valor_venda_opcional: number
  } | null>(null)
  const [savingItemPrice, setSavingItemPrice] = useState(false)

  // Toast
  const [toast, setToast] = useState<Toast | null>(null)
  const showToast = (t: Toast) => {
    setToast(t)
    setTimeout(() => setToast(null), 5000)
  }

  // Modals state - Criar Tabela
  const [createModalOpen, setCreateModalOpen] = useState(false)
  const [newTableName, setNewTableName] = useState('')
  const [newTableFornecedor, setNewTableFornecedor] = useState<PriceTableFornecedor>('AMBOS')
  const [newTableReajuste, setNewTableReajuste] = useState<number>(0)
  const [newTableValorPonto, setNewTableValorPonto] = useState<number>(3000)
  const [newTableIsDefault, setNewTableIsDefault] = useState(false)
  const [newTableCopyAll, setNewTableCopyAll] = useState(true)
  const [creatingTable, setCreatingTable] = useState(false)

  // Timer ref para debounce de salvamento automático
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current)
    }
  }, [])

  // Modal state - Renomear Tabela
  const [renameModalOpen, setRenameModalOpen] = useState(false)
  const [renameTableName, setRenameTableName] = useState('')
  const [renamingTable, setRenamingTable] = useState(false)

  // Import Modal state
  const [importModalOpen, setImportModalOpen] = useState(false)
  const [importTabMode, setImportTabMode] = useState<'file' | 'paste'>('file')
  const [importFileName, setImportFileName] = useState('')
  const [importRawText, setImportRawText] = useState('')
  const [importSummary, setImportSummary] = useState<ImportParseSummary | null>(null)
  const [parsedRows, setParsedRows] = useState<ParsedImportRow[]>([])
  const [importTargetMode, setImportTargetMode] = useState<'existing' | 'new'>('existing')
  const [importReplaceItems, setImportReplaceItems] = useState<boolean>(true)
  const [importNewTableName, setImportNewTableName] = useState('Tabela de Preços 2026')
  const [importNewTableFornecedor, setImportNewTableFornecedor] =
    useState<PriceTableFornecedor>('AMBOS')
  const [importing, setImporting] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  // Pagination state
  const ITEMS_PER_PAGE = 50
  const [page, setPage] = useState(1)

  useEffect(() => {
    setPage(1)
  }, [search, filterFornecedor, filterLine, selectedTableId])

  // Sorting
  const [sortField, setSortField] = useState<
    'sku' | 'name' | 'line' | 'fabrica' | 'ponto' | 'sul' | 'sugestao'
  >('sku')
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc')

  const handleSort = (
    field: 'sku' | 'name' | 'line' | 'fabrica' | 'ponto' | 'sul' | 'sugestao'
  ) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortField(field)
      setSortDirection('asc')
    }
  }

  // Load tables
  const loadData = async (forceSelectId?: string) => {
    setLoading(true)
    const list = await listPriceTables()
    setTables(list)

    if (list.length > 0) {
      const activeTbl =
        (forceSelectId ? list.find((t) => t.id === forceSelectId) : null) ||
        list.find((t) => t.id === selectedTableId) ||
        list.find((t) => t.is_default) ||
        list.find((t) => t.active) ||
        list[0]
      setSelectedTableId(activeTbl.id)
      setSelectedTable(activeTbl)
    } else {
      setSelectedTableId('')
      setSelectedTable(null)
    }

    setLoading(false)
  }

  useEffect(() => {
    loadData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (selectedTableId && tables.length > 0) {
      const found = tables.find((t) => t.id === selectedTableId) || null
      setSelectedTable(found)
    }
  }, [selectedTableId, tables])

  // Handle Creating a New Price Table
  const handleCreatePriceTable = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newTableName.trim()) {
      showToast({ type: 'error', text: 'Informe o nome da tabela de preço.' })
      return
    }

    setCreatingTable(true)
    const valorPontoNum = typeof newTableValorPonto === 'number' ? newTableValorPonto : 0
    const created = await createPriceTableWithAllProducts(
      newTableName.trim(),
      newTableReajuste,
      newTableIsDefault,
      valorPontoNum,
      newTableCopyAll,
      newTableFornecedor
    )
    setCreatingTable(false)
    setCreateModalOpen(false)
    setNewTableName('')
    setNewTableFornecedor('AMBOS')
    setNewTableReajuste(0)
    setNewTableValorPonto(3000)
    setNewTableIsDefault(false)
    setNewTableCopyAll(true)

    await loadData(created.id)

    if (lastSavePriceTableError) {
      showToast({
        type: 'error',
        text: `Tabela criada localmente, mas erro no Supabase: ${lastSavePriceTableError}`,
      })
    } else {
      showToast({
        type: 'success',
        text: `Tabela "${created.name}" criada com sucesso contendo ${created.items.length} produtos!`,
      })
    }
  }

  // Handle Opening Rename Modal
  const openRenameModal = (table: V2PriceTable) => {
    setRenameTableName(table.name)
    setRenameModalOpen(true)
  }

  // Handle Renaming Price Table
  const handleRenameTable = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedTable) return
    const trimmed = renameTableName.trim()
    if (!trimmed) {
      showToast({ type: 'error', text: 'Informe um nome válido para a tabela de preço.' })
      return
    }

    setRenamingTable(true)
    const updated = await renamePriceTable(selectedTable.id, trimmed)
    setRenamingTable(false)

    if (updated) {
      setSelectedTable(updated)
      setTables((prev) => prev.map((t) => (t.id === updated.id ? updated : t)))
      setRenameModalOpen(false)
      showToast({
        type: 'success',
        text: `Tabela renomeada para "${updated.name}" com sucesso!`,
      })
    } else {
      showToast({ type: 'error', text: 'Erro ao renomear a tabela de preço.' })
    }
  }

  // Handle Setting Default Price Table
  const handleSetDefaultTable = async (tableId: string) => {
    setLoading(true)
    const updatedList = await setDefaultPriceTable(tableId)
    setTables(updatedList)
    const current = updatedList.find((t) => t.id === tableId) || null
    setSelectedTable(current)
    setLoading(false)
    if (current) {
      showToast({
        type: 'success',
        text: `Tabela "${current.name}" definida como a Tabela Padrão do sistema!`,
      })
    }
  }

  // Handle Sync Missing Products
  const handleSyncMissingProducts = async () => {
    if (!selectedTable) return
    setLoading(true)
    const updated = await syncMissingProductsToPriceTable(selectedTable.id)
    await loadData(selectedTable.id)
    setLoading(false)
    if (updated) {
      showToast({
        type: 'success',
        text: 'Produtos ausentes sincronizados com sucesso!',
      })
    }
  }

  // Handle Live Reajuste % Update com debounce para salvar
  const handleReajustePercentChange = (newPercent: number) => {
    if (!selectedTable) return
    const updated: V2PriceTable = {
      ...selectedTable,
      reajuste_percent: newPercent,
    }
    setSelectedTable(updated)
    setTables((prev) => prev.map((t) => (t.id === updated.id ? updated : t)))

    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current)
    saveTimeoutRef.current = setTimeout(async () => {
      await savePriceTable(updated)
    }, 400)
  }

  // Handle Live Valor Ponto Update com debounce para salvar
  const handleValorPontoChange = (newValorPonto: number) => {
    if (!selectedTable) return
    const updated: V2PriceTable = {
      ...selectedTable,
      valor_ponto: newValorPonto,
    }
    setSelectedTable(updated)
    setTables((prev) => prev.map((t) => (t.id === updated.id ? updated : t)))

    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current)
    saveTimeoutRef.current = setTimeout(async () => {
      await savePriceTable(updated)
    }, 400)
  }

  // Handle Deleting Price Table
  const handleDeleteTable = async () => {
    if (!selectedTable) return
    if (window.confirm(`Tem certeza que deseja excluir a tabela "${selectedTable.name}"?`)) {
      await deletePriceTable(selectedTable.id)
      setSelectedTableId('')
      setSelectedTable(null)
      await loadData()
      showToast({ type: 'success', text: 'Tabela de preço removida com sucesso.' })
    }
  }

  // Handle File Upload (.xlsx / .xls / .csv)
  const handleImportFileChange = async (file: File | null) => {
    if (!file) return
    try {
      const buffer = await file.arrayBuffer()
      const summary = parseWorkbookImport(buffer)
      setImportFileName(file.name)
      setImportSummary(summary)
      setParsedRows(summary.rows)
      if (summary.rows.length === 0) {
        showToast({
          type: 'error',
          text: 'Nenhum item válido com VALOR VENDA > 0 encontrado nesta planilha.',
        })
      }
    } catch (err) {
      console.error('Erro ao ler arquivo Excel/CSV:', err)
      showToast({
        type: 'error',
        text: 'Erro ao ler o arquivo. Verifique se é um .xlsx, .xls ou .csv válido.',
      })
    }
  }

  // Handle Import Text Preview
  const handleParseImport = () => {
    const summary = parseImportTextDetailed(importRawText)
    setImportSummary(summary)
    setParsedRows(summary.rows)
  }

  // Handle Execute Import
  const handleExecuteImport = async () => {
    if (parsedRows.length === 0) {
      showToast({ type: 'error', text: 'Nenhuma linha válida para importar.' })
      return
    }

    if (importTargetMode === 'new' && !importNewTableName.trim()) {
      showToast({ type: 'error', text: 'Informe o nome da nova tabela de preço.' })
      return
    }

    setImporting(true)
    const targetId = importTargetMode === 'existing' ? selectedTableId || '' : ''
    const res = await executeImportToCatalogAndTable(parsedRows, targetId, {
      replaceTableItems: importTargetMode === 'existing' && importReplaceItems,
      createNewTableName: importTargetMode === 'new' ? importNewTableName.trim() : undefined,
      newTableFornecedor: importTargetMode === 'new' ? importNewTableFornecedor : undefined,
    })
    setImporting(false)
    setImportModalOpen(false)
    setImportRawText('')
    setImportFileName('')
    setImportSummary(null)
    setParsedRows([])

    await loadData(res.table?.id)

    const skippedTxt =
      importSummary && importSummary.skippedZeroCount > 0
        ? ` (${importSummary.skippedZeroCount} zerados desconsiderados)`
        : ''

    if (res.productSaveError) {
      showToast({
        type: 'error',
        text: `Tabela salva (${res.priceItemsCount} itens), mas erro ao gravar Produtos no Supabase: ${res.productSaveError}`,
      })
    } else {
      showToast({
        type: 'success',
        text: `Importação concluída! ${res.registeredCount} produtos cadastrados e ${res.updatedCount} atualizados em Produtos (${res.priceItemsCount} itens na tabela)${skippedTxt}.`,
      })
    }
  }

  // Handle Open Edit Item Price
  const handleOpenEditItemPrice = (item: V2PriceTableItem) => {
    if (!canEditPrices) return
    setEditingItem({
      item,
      tabela_fabrica: item.tabela_fabrica || 0,
      tabela_vendas_sul: item.tabela_vendas_sul || 0,
      valor_fabrica_opcional: item.valor_fabrica_opcional || 0,
      valor_venda_opcional: item.valor_venda_opcional || 0,
    })
  }

  // Handle Save Item Price in Selected Table
  const handleSaveItemPrice = async () => {
    if (!editingItem || !selectedTable || !canEditPrices) return

    const updatedFabrica = Number(editingItem.tabela_fabrica) || 0
    const updatedSul = Number(editingItem.tabela_vendas_sul) || 0
    const updatedOpcFab = Number(editingItem.valor_fabrica_opcional) || 0
    const updatedOpcVenda = Number(editingItem.valor_venda_opcional) || 0

    const updatedItems = (selectedTable.items || []).map((i) => {
      if (
        i.product_id === editingItem.item.product_id &&
        (i.variation_id || '') === (editingItem.item.variation_id || '') &&
        (i.grade || '') === (editingItem.item.grade || '') &&
        (i.sku === editingItem.item.sku || !i.sku)
      ) {
        const isMad = isMadressenzaItem(i)
        return {
          ...i,
          tabela_fabrica: updatedFabrica,
          tabela_vendas_sul: updatedSul,
          valor_fabrica_opcional: updatedOpcFab,
          valor_venda_opcional: updatedOpcVenda,
          sugestao_vendas: calcSugestaoVendas(updatedSul, selectedTable.reajuste_percent),
          sugestao_vendas_opcional:
            updatedOpcVenda > 0
              ? calcSugestaoVendas(updatedOpcVenda, selectedTable.reajuste_percent)
              : 0,
          ponto: isMad ? 0 : calcPonto(updatedFabrica, selectedTable.valor_ponto || 0),
        }
      }
      return i
    })

    setSavingItemPrice(true)
    const saved = await savePriceTable({
      ...selectedTable,
      items: updatedItems,
    })
    setSelectedTable(saved)
    setTables((prev) => prev.map((t) => (t.id === saved.id ? saved : t)))
    setSavingItemPrice(false)
    setEditingItem(null)
    showToast({
      type: 'success',
      text: `Preços atualizados com sucesso na tabela "${selectedTable.name}"!`,
    })
  }

  // Filter & Sort Items in Selected Table
  const items = useMemo(() => selectedTable?.items || [], [selectedTable])

  const fornecedorCounts = useMemo(() => {
    let eko = 0
    let mad = 0
    for (const i of items) {
      if (isMadressenzaItem(i)) mad++
      else eko++
    }
    return { total: items.length, eko, mad }
  }, [items])

  const itemsInFornecedor = useMemo(() => {
    if (filterFornecedor === 'TODOS') return items
    return items.filter(
      (i) =>
        normalizeFornecedor(i.fornecedor, i.bu, i.product_line, i.product_name) === filterFornecedor
    )
  }, [items, filterFornecedor])

  const distinctLines = useMemo(() => {
    return Array.from(new Set(itemsInFornecedor.map((i) => i.product_line).filter(Boolean))).sort()
  }, [itemsInFornecedor])

  useEffect(() => {
    if (filterLine !== 'TODAS' && !distinctLines.includes(filterLine)) {
      setFilterLine('TODAS')
    }
  }, [filterFornecedor, distinctLines, filterLine])

  const filteredItems = useMemo(() => {
    const q = search.toLowerCase().trim()
    return itemsInFornecedor.filter((i) => {
      const matchesSearch =
        !q ||
        i.product_name.toLowerCase().includes(q) ||
        (i.sku && i.sku.toLowerCase().includes(q)) ||
        (i.cod_fornecedor && i.cod_fornecedor.toLowerCase().includes(q)) ||
        (i.cod_group7 && i.cod_group7.toLowerCase().includes(q)) ||
        (i.grade && i.grade.toLowerCase().includes(q)) ||
        (i.variacao && i.variacao.toLowerCase().includes(q)) ||
        (i.opcional && i.opcional.toLowerCase().includes(q)) ||
        (i.ncm && i.ncm.toLowerCase().includes(q)) ||
        (i.product_line && i.product_line.toLowerCase().includes(q))

      const matchesLine = filterLine === 'TODAS' || i.product_line === filterLine

      return matchesSearch && matchesLine
    })
  }, [itemsInFornecedor, search, filterLine])

  const sortedItems = useMemo(() => {
    return [...filteredItems].sort((a, b) => {
      let comp = 0
      if (sortField === 'sku') {
        comp = (a.sku || '').localeCompare(b.sku || '', undefined, {
          numeric: true,
          sensitivity: 'base',
        })
      } else if (sortField === 'name') {
        comp = a.product_name.localeCompare(b.product_name)
      } else if (sortField === 'line') {
        comp = (a.product_line || '').localeCompare(b.product_line || '')
      } else if (sortField === 'fabrica') {
        comp = (a.tabela_fabrica || 0) - (b.tabela_fabrica || 0)
      } else if (sortField === 'ponto') {
        const pA = isMadressenzaItem(a)
          ? 0
          : calcPonto(a.tabela_fabrica, selectedTable?.valor_ponto || 0)
        const pB = isMadressenzaItem(b)
          ? 0
          : calcPonto(b.tabela_fabrica, selectedTable?.valor_ponto || 0)
        comp = pA - pB
      } else if (sortField === 'sul') {
        comp = (a.tabela_vendas_sul || 0) - (b.tabela_vendas_sul || 0)
      } else if (sortField === 'sugestao') {
        const sA = calcSugestaoVendas(a.tabela_vendas_sul, selectedTable?.reajuste_percent || 0)
        const sB = calcSugestaoVendas(b.tabela_vendas_sul, selectedTable?.reajuste_percent || 0)
        comp = sA - sB
      }
      return sortDirection === 'asc' ? comp : -comp
    })
  }, [filteredItems, sortField, sortDirection, selectedTable])

  const totalPages = Math.max(1, Math.ceil(sortedItems.length / ITEMS_PER_PAGE))
  const currentPage = Math.min(page, totalPages)
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE
  const paginatedItems = sortedItems.slice(startIndex, startIndex + ITEMS_PER_PAGE)

  return (
    <div
      className="min-h-screen font-sans pb-16"
      style={{ background: 'linear-gradient(135deg, #EEF5F9 0%, #F0F7EE 100%)' }}
    >
      {/* Background Blobs */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden>
        <div
          className="absolute -top-40 -left-40 w-96 h-96 rounded-full opacity-10"
          style={{ background: 'radial-gradient(circle, #8B5CF6, transparent 70%)' }}
        />
        <div
          className="absolute -bottom-40 -right-20 w-96 h-96 rounded-full opacity-10"
          style={{ background: 'radial-gradient(circle, #10B981, transparent 70%)' }}
        />
      </div>

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-5">
        {/* Title Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h1 className="text-3xl font-black tracking-tight" style={{ color: '#1A2E1A' }}>
              Tabelas de Preço
            </h1>
            <p className="text-sm font-medium mt-1" style={{ color: '#4A6A4A' }}>
              Gerencie tabelas EKO&apos;7 e MADRESSENZA, importe planilhas Excel (.xlsx) e controle reajustes e opcionais.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedTable && (
              <>
                <button
                  type="button"
                  onClick={() => exportPriceTableToCSV(selectedTable)}
                  className="!w-auto flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition shadow-2xs"
                  title="Exportar Tabela de Preço Atual para CSV"
                >
                  <Download className="h-4 w-4 text-emerald-600" />
                  Exportar CSV
                </button>

                <button
                  type="button"
                  onClick={handleSyncMissingProducts}
                  className="!w-auto flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 transition shadow-2xs"
                  title="Sincronizar produtos ausentes nesta tabela"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Sincronizar Produtos
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => {
                setImportTargetMode(tables.length > 0 ? 'existing' : 'new')
                setImportModalOpen(true)
              }}
              className="!w-auto flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold text-purple-700 bg-purple-50 border border-purple-200 hover:bg-purple-100 transition shadow-2xs"
              title="Importar planilha (.xlsx / .csv) ou dados copiados"
            >
              <Upload className="h-4 w-4 text-purple-600" />
              Importar Planilha (.xlsx)
            </button>

            <button
              type="button"
              onClick={() => {
                setNewTableName('')
                setNewTableFornecedor('AMBOS')
                setNewTableReajuste(0)
                setNewTableValorPonto(3000)
                setNewTableIsDefault(false)
                setNewTableCopyAll(true)
                setCreateModalOpen(true)
              }}
              className="!w-auto flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold text-white transition shadow-sm justify-center"
              style={{ background: '#8B5CF6' }}
            >
              <Plus className="h-4 w-4" />
              Criar Tabela de Preço
            </button>
          </div>
        </div>

        {/* ── TABLE SELECTOR & REAJUSTE CONTROL BAR ── */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                Tabela de Preço Ativa:
              </label>
              {tables.length === 0 ? (
                <p className="text-xs text-slate-400 font-bold">Nenhuma tabela cadastrada</p>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={selectedTableId}
                    onChange={(e) => setSelectedTableId(e.target.value)}
                    className="!w-full sm:!w-auto rounded-xl px-4 py-2.5 border border-purple-200 text-sm font-black bg-purple-50/50 text-purple-900 outline-none focus:ring-2 focus:ring-purple-400 min-w-64 cursor-pointer"
                  >
                    {tables.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.is_default ? '⭐ ' : ''}
                        {t.name} ({t.items.length} itens
                        {t.fornecedor && t.fornecedor !== 'AMBOS' ? ` · ${t.fornecedor}` : ''} -{' '}
                        {t.reajuste_percent}% Reajuste
                        {t.valor_ponto ? ` - Ponto: ${t.valor_ponto}` : ''})
                        {t.is_default ? ' [PADRÃO]' : ''}
                      </option>
                    ))}
                  </select>
                  {selectedTable && (
                    <>
                      <button
                        type="button"
                        onClick={() => openRenameModal(selectedTable)}
                        className="!w-auto flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-purple-50 hover:text-purple-700 hover:border-purple-200 transition shadow-2xs"
                        title="Renomear o nome desta Tabela de Preço"
                      >
                        <Edit2 className="h-3.5 w-3.5 text-purple-600" /> Renomear
                      </button>
                      {selectedTable.is_default ? (
                        <span
                          className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-black bg-amber-50 text-amber-800 border border-amber-300 shadow-2xs"
                          title="Tabela padrão do sistema"
                        >
                          <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-500" /> Tabela Padrão
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSetDefaultTable(selectedTable.id)}
                          className="!w-auto flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold text-slate-600 bg-white border border-slate-200 hover:bg-amber-50 hover:text-amber-800 hover:border-amber-300 transition shadow-2xs"
                          title="Definir esta tabela como padrão do sistema"
                        >
                          <Star className="h-3.5 w-3.5 text-slate-400" /> Definir Padrão
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-4 sm:pt-0 sm:pl-4 sm:border-l border-slate-200">
              <div>
                <label className="block text-[11px] font-bold text-purple-900 uppercase tracking-wider mb-1 flex items-center gap-1">
                  <Percent className="h-3 w-3 text-purple-600" /> Percentual Reajuste (%):
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    step="0.1"
                    value={selectedTable?.reajuste_percent ?? ''}
                    onChange={(e) => handleReajustePercentChange(parseFloat(e.target.value) || 0)}
                    className="w-24 rounded-xl px-3 py-1.5 border border-purple-300 font-black text-sm text-purple-900 bg-white outline-none focus:ring-2 focus:ring-purple-400"
                  />
                  <span className="text-xs font-bold text-purple-700">%</span>
                </div>
              </div>
              <div className="pl-4 border-l border-slate-200">
                <label className="block text-[11px] font-bold text-indigo-900 uppercase tracking-wider mb-1 flex items-center gap-1">
                  <Coins className="h-3 w-3 text-indigo-600" /> Valor Ponto (EKO&apos;7):
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="Ex: 3000"
                    value={selectedTable?.valor_ponto ?? ''}
                    onChange={(e) => handleValorPontoChange(parseFloat(e.target.value) || 0)}
                    className="w-28 rounded-xl px-3 py-1.5 border border-indigo-300 font-black text-sm text-indigo-900 bg-white outline-none focus:ring-2 focus:ring-indigo-400"
                  />
                </div>
              </div>
            </div>
          </div>

          {selectedTable && (
            <div className="flex items-center gap-3 border-t lg:border-t-0 pt-3 lg:pt-0 border-slate-100 justify-end">
              <div className="text-right pr-2">
                <span className="text-[10px] font-bold text-slate-400 uppercase block">
                  Total Itens
                </span>
                <span className="text-lg font-black text-slate-800">
                  {selectedTable.items.length} itens
                </span>
              </div>
              <button
                type="button"
                onClick={handleDeleteTable}
                className="!w-auto p-2 rounded-xl text-red-500 hover:bg-red-50 hover:text-red-700 transition"
                title="Excluir esta Tabela de Preço"
              >
                <Trash2 className="h-5 w-5" />
              </button>
            </div>
          )}
        </div>

        {/* ── SEPARAÇÃO EKO'7 vs MADRESSENZA DENTRO DA TABELA ── */}
        {selectedTable && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setFilterFornecedor('TODOS')}
              className={`!w-auto px-4 py-2 rounded-xl text-xs font-black border transition flex items-center gap-2 ${
                filterFornecedor === 'TODOS'
                  ? '!bg-slate-900 !text-white !border-slate-900 shadow-2xs'
                  : '!bg-white !text-slate-700 !border-slate-200 hover:!bg-slate-50'
              }`}
            >
              <span>Todos</span>
              <span className="px-1.5 py-0.5 rounded-md text-[10px] bg-black/10 tabular-nums">
                {fornecedorCounts.total}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setFilterFornecedor("EKO'7")}
              className={`!w-auto px-4 py-2 rounded-xl text-xs font-black border transition flex items-center gap-2 ${
                filterFornecedor === "EKO'7"
                  ? '!bg-blue-700 !text-white !border-blue-700 shadow-2xs'
                  : '!bg-white !text-blue-800 !border-blue-200 hover:!bg-blue-50'
              }`}
            >
              <span>EKO&apos;7</span>
              <span className="px-1.5 py-0.5 rounded-md text-[10px] bg-black/10 tabular-nums">
                {fornecedorCounts.eko}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setFilterFornecedor('MADRESSENZA')}
              className={`!w-auto px-4 py-2 rounded-xl text-xs font-black border transition flex items-center gap-2 ${
                filterFornecedor === 'MADRESSENZA'
                  ? '!bg-amber-600 !text-white !border-amber-600 shadow-2xs'
                  : '!bg-white !text-amber-800 !border-amber-200 hover:!bg-amber-50'
              }`}
            >
              <span>MADRESSENZA</span>
              <span className="px-1.5 py-0.5 rounded-md text-[10px] bg-black/10 tabular-nums">
                {fornecedorCounts.mad}
              </span>
            </button>
          </div>
        )}

        {/* ── SEARCH & FILTER BAR ── */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="flex flex-col lg:flex-row items-center gap-3 justify-between">
            <div className="relative w-full lg:flex-1 lg:max-w-lg">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                placeholder="Buscar por descrição, SKU, cód. fornecedor, grade, variação, opcional ou linha..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 rounded-xl text-xs border border-slate-200 bg-slate-50 outline-none focus:border-purple-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto justify-start lg:justify-end">
              {/* Line Filter Combobox */}
              <div className="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">
                  Linha:
                </span>
                <select
                  value={filterLine}
                  onChange={(e) => setFilterLine(e.target.value)}
                  className="!w-auto !border-0 !bg-transparent !p-0 !pr-4 text-xs font-bold text-slate-800 outline-none cursor-pointer max-w-[200px]"
                >
                  <option value="TODAS">TODAS</option>
                  {distinctLines.map((line) => (
                    <option key={line} value={line}>
                      {line}
                    </option>
                  ))}
                </select>
              </div>

              {/* Sort Selector */}
              <div className="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">
                  Ordenar por:
                </span>
                <select
                  value={`${sortField}-${sortDirection}`}
                  onChange={(e) => {
                    const [f, d] = e.target.value.split('-') as [
                      'sku' | 'name' | 'line' | 'fabrica' | 'ponto' | 'sul' | 'sugestao',
                      'asc' | 'desc',
                    ]
                    setSortField(f)
                    setSortDirection(d)
                  }}
                  className="!w-auto !border-0 !bg-transparent !p-0 !pr-4 text-xs font-bold text-slate-800 outline-none cursor-pointer max-w-[220px]"
                >
                  <option value="sku-asc">SKU (Crescente)</option>
                  <option value="sku-desc">SKU (Decrescente)</option>
                  <option value="name-asc">Descrição (A ➔ Z)</option>
                  <option value="name-desc">Descrição (Z ➔ A)</option>
                  <option value="fabrica-asc">Menor Valor Fábrica</option>
                  <option value="fabrica-desc">Maior Valor Fábrica</option>
                  <option value="ponto-asc">Menor Ponto</option>
                  <option value="ponto-desc">Maior Ponto</option>
                  <option value="sul-asc">Menor Valor Venda</option>
                  <option value="sul-desc">Maior Valor Venda</option>
                  <option value="sugestao-desc">Maior Sugestão Vendas</option>
                  <option value="sugestao-asc">Menor Sugestão Vendas</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* ── PRICE TABLE GRID ── */}
        {loading ? (
          <div className="py-16 text-center bg-white rounded-2xl border border-slate-200">
            <Loader2 className="h-8 w-8 animate-spin mx-auto text-purple-600 mb-2" />
            <p className="text-sm font-medium text-slate-500">Carregando tabelas de preço...</p>
          </div>
        ) : !selectedTable || sortedItems.length === 0 ? (
          <div className="py-16 text-center bg-white rounded-2xl border border-dashed border-slate-200">
            <Tag className="h-10 w-10 text-purple-300 mx-auto mb-2" />
            <p className="text-sm font-bold text-slate-700">
              {!selectedTable
                ? 'Nenhuma tabela de preço selecionada'
                : 'Nenhum item encontrado com os filtros atuais'}
            </p>
            <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
              {!selectedTable
                ? 'Clique em "Importar Planilha (.xlsx)" ou "Criar Tabela de Preço" para iniciar.'
                : 'Ajuste os filtros acima ou clique em "Sincronizar Produtos".'}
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
                    >
                      <div className="flex items-center gap-1.5">
                        <span>SKU / Fornecedor</span>
                        {sortField === 'sku' ? (
                          sortDirection === 'asc' ? (
                            <ArrowUp className="h-3.5 w-3.5 text-purple-600" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5 text-purple-600" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 text-slate-300 opacity-0 group-hover:opacity-100 transition" />
                        )}
                      </div>
                    </th>

                    <th
                      onClick={() => handleSort('name')}
                      className="p-3.5 cursor-pointer hover:bg-slate-100/80 transition select-none group"
                    >
                      <div className="flex items-center gap-1.5">
                        <span>Descrição / Grade / Opcional</span>
                        {sortField === 'name' ? (
                          sortDirection === 'asc' ? (
                            <ArrowUp className="h-3.5 w-3.5 text-purple-600" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5 text-purple-600" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 text-slate-300 opacity-0 group-hover:opacity-100 transition" />
                        )}
                      </div>
                    </th>

                    <th
                      onClick={() => handleSort('line')}
                      className="p-3.5 cursor-pointer hover:bg-slate-100/80 transition select-none group"
                    >
                      <div className="flex items-center gap-1.5">
                        <span>Linha</span>
                        {sortField === 'line' ? (
                          sortDirection === 'asc' ? (
                            <ArrowUp className="h-3.5 w-3.5 text-purple-600" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5 text-purple-600" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 text-slate-300 opacity-0 group-hover:opacity-100 transition" />
                        )}
                      </div>
                    </th>

                    <th
                      onClick={() => handleSort('fabrica')}
                      className="p-3.5 cursor-pointer hover:bg-slate-100/80 transition select-none group"
                    >
                      <div className="flex items-center gap-1.5">
                        <span>Valor Fábrica (R$)</span>
                        {sortField === 'fabrica' ? (
                          sortDirection === 'asc' ? (
                            <ArrowUp className="h-3.5 w-3.5 text-purple-600" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5 text-purple-600" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 text-slate-300 opacity-0 group-hover:opacity-100 transition" />
                        )}
                      </div>
                    </th>

                    <th
                      onClick={() => handleSort('ponto')}
                      className="p-3.5 cursor-pointer hover:bg-slate-100/80 transition select-none group"
                      title="Ponto = Valor Fábrica / Valor Ponto (MADRESSENZA sempre 0)"
                    >
                      <div className="flex items-center gap-1.5">
                        <span>Ponto</span>
                        {sortField === 'ponto' ? (
                          sortDirection === 'asc' ? (
                            <ArrowUp className="h-3.5 w-3.5 text-purple-600" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5 text-purple-600" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 text-slate-300 opacity-0 group-hover:opacity-100 transition" />
                        )}
                      </div>
                    </th>

                    <th
                      onClick={() => handleSort('sul')}
                      className="p-3.5 cursor-pointer hover:bg-slate-100/80 transition select-none group"
                    >
                      <div className="flex items-center gap-1.5">
                        <span>Valor Venda (R$)</span>
                        {sortField === 'sul' ? (
                          sortDirection === 'asc' ? (
                            <ArrowUp className="h-3.5 w-3.5 text-purple-600" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5 text-purple-600" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 text-slate-300 opacity-0 group-hover:opacity-100 transition" />
                        )}
                      </div>
                    </th>

                    <th
                      onClick={() => handleSort('sugestao')}
                      className="p-3.5 cursor-pointer bg-emerald-50/70 text-emerald-900 border-l border-emerald-100 hover:bg-emerald-100/70 transition select-none group"
                    >
                      <div className="flex items-center gap-1.5">
                        <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
                        <span>Sugestão Vendas (R$)</span>
                        {sortField === 'sugestao' ? (
                          sortDirection === 'asc' ? (
                            <ArrowUp className="h-3.5 w-3.5 text-emerald-700" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5 text-emerald-700" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 text-emerald-400 opacity-0 group-hover:opacity-100 transition" />
                        )}
                      </div>
                    </th>

                    {canEditPrices && <th className="p-3.5 text-center">AÇÕES</th>}
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100 text-xs font-medium text-slate-700">
                  {paginatedItems.map((item, idx) => {
                    const isMad = isMadressenzaItem(item)
                    const forn = normalizeFornecedor(
                      item.fornecedor,
                      item.bu,
                      item.product_line,
                      item.product_name
                    )
                    const codForn = item.cod_fornecedor || item.cod_group7
                    const sugestaoCalculada = calcSugestaoVendas(
                      item.tabela_vendas_sul,
                      selectedTable.reajuste_percent
                    )
                    const pontoCalculado = isMad
                      ? 0
                      : calcPonto(item.tabela_fabrica, selectedTable.valor_ponto || 0)
                    const valOpcVenda = Number(item.valor_venda_opcional) || 0
                    const valOpcFab = Number(item.valor_fabrica_opcional) || 0
                    const sugOpc =
                      valOpcVenda > 0
                        ? calcSugestaoVendas(valOpcVenda, selectedTable.reajuste_percent)
                        : 0

                    return (
                      <tr key={`${item.product_id}-${idx}`} className="hover:bg-purple-50/30 transition">
                        <td className="p-3.5">
                          <div className="flex flex-col gap-1 items-start">
                            <div className="flex items-center gap-1 flex-wrap">
                              <span
                                className={`text-[9px] font-black px-1.5 py-0.5 rounded border ${
                                  isMad
                                    ? 'bg-amber-50 text-amber-800 border-amber-300'
                                    : 'bg-blue-50 text-blue-700 border-blue-200'
                                }`}
                              >
                                {forn}
                              </span>
                              <span className="text-[10px] font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded font-mono border border-purple-200">
                                {item.sku || 'SKU'}
                              </span>
                            </div>
                            {codForn && (
                              <span className="text-[9px] font-bold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded font-mono">
                                Cód: {codForn}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="p-3.5 space-y-1">
                          <div className="font-bold text-slate-900 text-sm">{item.product_name}</div>
                          <div className="flex flex-wrap items-center gap-1">
                            {item.grade && (
                              <span className="text-[10px] font-bold text-sky-800 bg-sky-50 border border-sky-200 px-1.5 py-0.5 rounded">
                                {item.grade}
                              </span>
                            )}
                            {item.variacao && (
                              <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded">
                                Var: {item.variacao}
                              </span>
                            )}
                            {item.opcional && (
                              <span className="text-[10px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                                + {item.opcional}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="p-3.5">
                          <span className="inline-block font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded text-[11px]">
                            {item.product_line || 'Geral'}
                          </span>
                        </td>

                        <td className="p-3.5 font-medium text-slate-600 tabular-nums">
                          <div>{item.tabela_fabrica > 0 ? formatCurrency(item.tabela_fabrica) : '—'}</div>
                          {valOpcFab > 0 && (
                            <div className="text-[10px] text-emerald-700 font-semibold">
                              + Opc: {formatCurrency(valOpcFab)}
                            </div>
                          )}
                        </td>

                        <td className="p-3.5">
                          {isMad ? (
                            <span
                              className="font-mono text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-lg inline-block"
                              title="Itens Madressenza possuem 0 pontos"
                            >
                              0,00000
                            </span>
                          ) : selectedTable.valor_ponto && selectedTable.valor_ponto > 0 ? (
                            <span className="font-mono font-bold text-indigo-700 bg-indigo-50/70 border border-indigo-200/60 px-2.5 py-1 rounded-lg text-xs inline-block">
                              {formatPonto(pontoCalculado)}
                            </span>
                          ) : (
                            <span className="text-slate-400 font-normal text-xs">-</span>
                          )}
                        </td>

                        <td className="p-3.5 font-bold text-blue-700 tabular-nums">
                          <div>{formatCurrency(item.tabela_vendas_sul)}</div>
                          {valOpcVenda > 0 && (
                            <div className="text-[10px] text-emerald-700 font-semibold">
                              + Opc: {formatCurrency(valOpcVenda)}
                            </div>
                          )}
                        </td>

                        <td className="p-3.5 font-black text-emerald-800 text-sm bg-emerald-50/40 border-l border-emerald-100 tabular-nums">
                          <div>{formatCurrency(sugestaoCalculada)}</div>
                          {sugOpc > 0 && (
                            <div className="text-[10px] text-emerald-700 font-bold">
                              + Opc: {formatCurrency(sugOpc)}
                            </div>
                          )}
                        </td>

                        {canEditPrices && (
                          <td className="p-3.5 text-center">
                            <button
                              type="button"
                              onClick={() => handleOpenEditItemPrice(item)}
                              className="!w-auto px-2.5 py-1.5 rounded-lg text-xs font-bold text-purple-700 bg-purple-50 hover:bg-purple-100 border border-purple-200 transition inline-flex items-center gap-1 shadow-2xs cursor-pointer"
                              title="Alterar preços deste item nesta tabela"
                            >
                              <Edit2 className="h-3 w-3" />
                              <span>Editar Preço</span>
                            </button>
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination & Count footer */}
            {!loading && sortedItems.length > 0 && (
              <div className="flex items-center justify-between p-4 border-t border-slate-100 flex-wrap gap-3 bg-white">
                <p className="text-xs font-medium text-slate-500">
                  Mostrando <span className="font-bold text-slate-700">{startIndex + 1}</span> a{' '}
                  <span className="font-bold text-slate-700">
                    {Math.min(startIndex + ITEMS_PER_PAGE, sortedItems.length)}
                  </span>{' '}
                  de <span className="font-bold text-slate-700">{sortedItems.length}</span> itens
                  {sortedItems.length !== items.length &&
                    ` (filtrado de ${items.length} no total)`}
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

      {/* ── MODAL EDITAR PREÇOS DO ITEM NESTA TABELA ── */}
      {editingItem && selectedTable && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-5 my-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
                  <Edit2 className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 uppercase">
                    Editar Preços do Produto
                  </h3>
                  <p className="text-xs text-slate-500">
                    Tabela: <strong className="text-purple-700">{selectedTable.name}</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="!w-auto text-slate-400 hover:text-slate-700 p-1 rounded-xl"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* PRODUCT INFO CARD */}
            <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 space-y-1.5 text-xs">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded text-[10px]">
                  {editingItem.item.sku || 'SKU'}
                </span>
                <span className="font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded text-[10px]">
                  {normalizeFornecedor(
                    editingItem.item.fornecedor,
                    editingItem.item.bu,
                    editingItem.item.product_line,
                    editingItem.item.product_name
                  )}
                </span>
                <span className="font-bold text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded text-[10px]">
                  {editingItem.item.product_line || 'Geral'}
                </span>
                {editingItem.item.grade && (
                  <span className="font-bold text-sky-700 bg-sky-50 border border-sky-200 px-2 py-0.5 rounded text-[10px]">
                    {editingItem.item.grade}
                  </span>
                )}
              </div>
              <p className="font-bold text-slate-900 text-sm">{editingItem.item.product_name}</p>
              {editingItem.item.opcional && (
                <p className="text-[11px] font-semibold text-emerald-800">
                  Opcional: {editingItem.item.opcional}
                </p>
              )}
            </div>

            {/* EDITABLE PRICE INPUTS */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Valor Fábrica (R$) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={editingItem.tabela_fabrica || ''}
                  onChange={(e) =>
                    setEditingItem({
                      ...editingItem,
                      tabela_fabrica: parseFloat(e.target.value) || 0,
                    })
                  }
                  placeholder="0,00"
                  className="w-full rounded-xl px-3.5 py-2.5 border border-slate-300 font-bold text-sm text-slate-800 outline-none focus:border-purple-500"
                />
              </div>

              <div>
                <label className="block font-bold text-emerald-800 mb-1">Valor Venda (R$) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={editingItem.tabela_vendas_sul || ''}
                  onChange={(e) =>
                    setEditingItem({
                      ...editingItem,
                      tabela_vendas_sul: parseFloat(e.target.value) || 0,
                    })
                  }
                  placeholder="0,00"
                  className="w-full rounded-xl px-3.5 py-2.5 border border-slate-300 font-bold text-sm text-emerald-800 outline-none focus:border-emerald-500"
                />
              </div>

              {editingItem.item.opcional && (
                <>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      Fábrica Opcional (R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={editingItem.valor_fabrica_opcional || ''}
                      onChange={(e) =>
                        setEditingItem({
                          ...editingItem,
                          valor_fabrica_opcional: parseFloat(e.target.value) || 0,
                        })
                      }
                      placeholder="0,00"
                      className="w-full rounded-xl px-3.5 py-2 border border-emerald-200 font-bold text-sm text-slate-800 outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-emerald-800 mb-1">
                      Venda Opcional (R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={editingItem.valor_venda_opcional || ''}
                      onChange={(e) =>
                        setEditingItem({
                          ...editingItem,
                          valor_venda_opcional: parseFloat(e.target.value) || 0,
                        })
                      }
                      placeholder="0,00"
                      className="w-full rounded-xl px-3.5 py-2 border border-emerald-200 font-bold text-sm text-emerald-800 outline-none focus:border-emerald-500"
                    />
                  </div>
                </>
              )}
            </div>

            {/* LIVE CALCULATION PREVIEWS */}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200/60">
                <p className="text-[10px] font-bold uppercase text-indigo-700 tracking-wider">
                  Novo Ponto Calculado
                </p>
                <p className="text-base font-black text-indigo-900 font-mono mt-0.5">
                  {isMadressenzaItem(editingItem.item)
                    ? '0,00000 (Madressenza)'
                    : selectedTable.valor_ponto && selectedTable.valor_ponto > 0
                    ? formatPonto(calcPonto(editingItem.tabela_fabrica, selectedTable.valor_ponto))
                    : '-'}
                </p>
              </div>

              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                <p className="text-[10px] font-bold uppercase text-emerald-700 tracking-wider">
                  Nova Sugestão Vendas
                </p>
                <p className="text-base font-black text-emerald-900 mt-0.5">
                  {formatCurrency(
                    calcSugestaoVendas(
                      editingItem.tabela_vendas_sul,
                      selectedTable.reajuste_percent
                    )
                  )}
                </p>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="!w-auto px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 border border-slate-200 hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={savingItemPrice}
                onClick={handleSaveItemPrice}
                className="!w-auto px-6 py-2.5 rounded-xl text-xs font-bold text-white shadow-sm bg-purple-600 hover:bg-purple-700 transition flex items-center gap-1.5 cursor-pointer"
              >
                {savingItemPrice ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Salvando...</span>
                  </>
                ) : (
                  <span>Salvar Preços nesta Tabela</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL CRIAR TABELA DE PREÇO ── */}
      {createModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
                  <Tag className="h-5 w-5" />
                </div>
                <h3 className="text-base font-black text-slate-900 uppercase">
                  Criar Tabela de Preço
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                className="!w-auto text-slate-400 hover:text-slate-700 p-1 rounded-xl"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={handleCreatePriceTable}
              className="space-y-4 text-xs font-bold text-slate-700"
            >
              <div>
                <label className="block mb-1">Nome da Tabela de Preço *</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Tabela 2026 EKO'7, Tabela Madressenza..."
                  value={newTableName}
                  onChange={(e) => setNewTableName(e.target.value)}
                  className="w-full rounded-xl px-3.5 py-2.5 border border-slate-200 font-medium text-sm outline-none focus:border-purple-500"
                />
              </div>

              <div>
                <label className="block mb-1.5">Fornecedor / Escopo dos Produtos *</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['AMBOS', "EKO'7", 'MADRESSENZA'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setNewTableFornecedor(f)}
                      className={`p-2 rounded-xl border text-[11px] font-black transition ${
                        newTableFornecedor === f
                          ? '!bg-purple-600 !text-white !border-purple-600'
                          : '!bg-slate-50 !text-slate-700 !border-slate-200 hover:!bg-slate-100'
                      }`}
                    >
                      {f === 'AMBOS' ? 'Ambas' : f}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block mb-1">Percentual Reajuste (%) *</label>
                <input
                  type="number"
                  step="0.1"
                  required
                  placeholder="Ex: 0"
                  value={newTableReajuste}
                  onChange={(e) => setNewTableReajuste(parseFloat(e.target.value) || 0)}
                  className="w-full rounded-xl px-3.5 py-2.5 border border-slate-200 font-medium text-sm outline-none focus:border-purple-500"
                />
              </div>

              <div>
                <label className="block mb-1">Valor Ponto (EKO&apos;7)</label>
                <div className="relative">
                  <Coins className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="Ex: 3000"
                    value={newTableValorPonto}
                    onChange={(e) => {
                      const val = e.target.value === '' ? 0 : parseFloat(e.target.value) || 0
                      setNewTableValorPonto(val)
                    }}
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 font-medium text-sm outline-none focus:border-purple-500"
                  />
                </div>
              </div>

              <div className="p-3 bg-amber-50/70 rounded-xl border border-amber-200/80">
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={newTableIsDefault}
                    onChange={(e) => setNewTableIsDefault(e.target.checked)}
                    className="h-4 w-4 rounded text-amber-600 cursor-pointer"
                  />
                  <div>
                    <span className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                      <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-500" />
                      Definir como Tabela Padrão
                    </span>
                  </div>
                </label>
              </div>

              <div className="p-3 bg-purple-50/70 rounded-xl border border-purple-200/80">
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={newTableCopyAll}
                    onChange={(e) => setNewTableCopyAll(e.target.checked)}
                    className="h-4 w-4 rounded text-purple-600 cursor-pointer"
                  />
                  <div>
                    <span className="text-xs font-bold text-purple-950 flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 text-purple-600" />
                      Copiar produtos ativos do catálogo
                    </span>
                  </div>
                </label>
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(false)}
                  className="!w-auto px-4 py-2.5 rounded-xl text-slate-600 border border-slate-200 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={creatingTable}
                  className="!w-auto px-6 py-2.5 rounded-xl text-white font-bold bg-purple-600 hover:bg-purple-700 transition"
                >
                  {creatingTable ? 'Criando...' : 'Criar Tabela'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL RENOMEAR TABELA DE PREÇO ── */}
      {renameModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
                  <Edit2 className="h-5 w-5" />
                </div>
                <h3 className="text-base font-black text-slate-900 uppercase">
                  Renomear Tabela de Preço
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRenameModalOpen(false)}
                className="!w-auto text-slate-400 hover:text-slate-700 p-1 rounded-xl"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={handleRenameTable}
              className="space-y-4 text-xs font-bold text-slate-700"
            >
              <div>
                <label className="block mb-1">Nome da Tabela de Preço *</label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={renameTableName}
                  onChange={(e) => setRenameTableName(e.target.value)}
                  className="w-full rounded-xl px-3.5 py-2.5 border border-slate-200 font-medium text-sm outline-none focus:border-purple-500"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setRenameModalOpen(false)}
                  className="!w-auto px-4 py-2.5 rounded-xl text-slate-600 border border-slate-200 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={renamingTable || !renameTableName.trim()}
                  className="!w-auto px-6 py-2.5 rounded-xl text-white font-bold bg-purple-600 hover:bg-purple-700 transition"
                >
                  {renamingTable ? 'Salvando...' : 'Salvar Nome'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL IMPORTAR PRODUTOS E PREÇOS (.XLSX / .CSV / COLAR) ── */}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-5xl w-full p-6 shadow-2xl space-y-5 my-6 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
                  <FileSpreadsheet className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 uppercase">
                    Importar Nova Planilha de Produtos &amp; Preços
                  </h3>
                  <p className="text-xs text-slate-500">
                    Compatível com todas as abas do formato novo de 13 colunas (EKO&apos;7 + MADRESSENZA). Itens com VALOR VENDA = 0 são desconsiderados automaticamente.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="!w-auto text-slate-400 hover:text-slate-700 p-1 rounded-xl"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* MODO DE ENTRADA: ARQUIVO XLSX/CSV ou COLAR TEXTO */}
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <button
                type="button"
                onClick={() => setImportTabMode('file')}
                className={`!w-auto px-4 py-2 rounded-xl text-xs font-black transition ${
                  importTabMode === 'file'
                    ? '!bg-purple-600 !text-white'
                    : '!bg-slate-100 !text-slate-600 hover:!bg-slate-200'
                }`}
              >
                1. Enviar Arquivo (.xlsx / .csv)
              </button>
              <button
                type="button"
                onClick={() => setImportTabMode('paste')}
                className={`!w-auto px-4 py-2 rounded-xl text-xs font-black transition ${
                  importTabMode === 'paste'
                    ? '!bg-purple-600 !text-white'
                    : '!bg-slate-100 !text-slate-600 hover:!bg-slate-200'
                }`}
              >
                2. Colar Dados do Excel / Google Sheets
              </button>
            </div>

            {importTabMode === 'file' ? (
              <div className="space-y-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => handleImportFileChange(e.target.files?.[0] || null)}
                />
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="border-2 border-dashed border-purple-300 rounded-2xl p-6 text-center bg-purple-50/40 hover:bg-purple-50 cursor-pointer transition space-y-2"
                >
                  <FileUp className="h-8 w-8 text-purple-600 mx-auto" />
                  <p className="text-sm font-black text-purple-950">
                    {importFileName
                      ? `Arquivo selecionado: ${importFileName}`
                      : 'Clique aqui para selecionar a planilha (.xlsx, .xls ou .csv)'}
                  </p>
                  <p className="text-xs text-slate-500">
                    Lê todas as abas automaticamente (15 abas EKO&apos;7 + aba MADRESSENZA), incluindo Grade, Variação, Opcional, Valor Fábrica, Cód. Fornecedor e NCM.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <label className="block text-xs font-bold text-slate-700">
                  Cole as linhas copiadas (com cabeçalho de 13 colunas ou formato legado):
                </label>
                <textarea
                  rows={5}
                  value={importRawText}
                  onChange={(e) => setImportRawText(e.target.value)}
                  placeholder={`DESCRIÇÃO\tGRADE\tVALOR VENDA\tVARIAÇÃO\tOPCIONAL\tVALOR VENDA OPCIONAL\tLINHA\tFORNECEDOR\tCOD. FORNECEDOR\tNCM\tVALOR FÁBRICA\tVALOR FÁBRICA OPCIONAL`}
                  className="w-full rounded-2xl p-3 border border-slate-200 font-mono text-xs outline-none focus:border-purple-500 bg-slate-50"
                />
                <button
                  type="button"
                  onClick={handleParseImport}
                  className="!w-auto px-4 py-2 rounded-xl text-xs font-bold text-purple-700 bg-purple-50 border border-purple-200 hover:bg-purple-100"
                >
                  Processar Pré-visualização ({parsedRows.length} válidos)
                </button>
              </div>
            )}

            {/* RESUMO DO PROCESSAMENTO */}
            {importSummary && (
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-xs">
                <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
                  <span className="text-[10px] font-bold uppercase text-indigo-700 block">
                    Produtos (Grade)
                  </span>
                  <span className="text-lg font-black text-indigo-900">
                    {importSummary.groupedProductsCount}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                  <span className="text-[10px] font-bold uppercase text-emerald-700 block">
                    Linhas Tabela
                  </span>
                  <span className="text-lg font-black text-emerald-900">
                    {importSummary.rows.length}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-blue-50 border border-blue-200">
                  <span className="text-[10px] font-bold uppercase text-blue-700 block">EKO&apos;7</span>
                  <span className="text-lg font-black text-blue-900">
                    {importSummary.ekoCount}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                  <span className="text-[10px] font-bold uppercase text-amber-700 block">
                    MADRESSENZA
                  </span>
                  <span className="text-lg font-black text-amber-900">
                    {importSummary.madressenzaCount}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-100 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase text-slate-600 block">
                    Zerados Ignorados
                  </span>
                  <span className="text-lg font-black text-slate-800">
                    {importSummary.skippedZeroCount}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-purple-50 border border-purple-200">
                  <span className="text-[10px] font-bold uppercase text-purple-700 block">
                    Abas Lidas
                  </span>
                  <span className="text-lg font-black text-purple-900">
                    {importSummary.sheetNames.length}
                  </span>
                </div>
              </div>
            )}

            {/* DESTINO DA IMPORTAÇÃO */}
            {parsedRows.length > 0 && (
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3 text-xs">
                <span className="font-black uppercase text-slate-700 block">
                  Destino na Tabela de Preço
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label
                    className={`p-3 rounded-xl border cursor-pointer flex items-start gap-2.5 ${
                      importTargetMode === 'existing'
                        ? 'bg-white border-purple-400 ring-2 ring-purple-100'
                        : 'bg-white/60 border-slate-200'
                    }`}
                  >
                    <input
                      type="radio"
                      name="importTarget"
                      checked={importTargetMode === 'existing'}
                      onChange={() => setImportTargetMode('existing')}
                      className="mt-0.5"
                    />
                    <div>
                      <span className="font-black text-slate-900 block">
                        Atualizar tabela selecionada
                        {selectedTable ? ` (${selectedTable.name})` : ''}
                      </span>
                      <label className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] text-slate-600 font-semibold">
                        <input
                          type="checkbox"
                          checked={importReplaceItems}
                          onChange={(e) => setImportReplaceItems(e.target.checked)}
                        />
                        Substituir itens anteriores pelos da planilha
                      </label>
                    </div>
                  </label>

                  <label
                    className={`p-3 rounded-xl border cursor-pointer flex items-start gap-2.5 ${
                      importTargetMode === 'new'
                        ? 'bg-white border-purple-400 ring-2 ring-purple-100'
                        : 'bg-white/60 border-slate-200'
                    }`}
                  >
                    <input
                      type="radio"
                      name="importTarget"
                      checked={importTargetMode === 'new'}
                      onChange={() => setImportTargetMode('new')}
                      className="mt-0.5"
                    />
                    <div className="flex-1 space-y-1.5">
                      <span className="font-black text-slate-900 block">
                        Criar nova tabela de preço com esta planilha
                      </span>
                      {importTargetMode === 'new' && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          <input
                            type="text"
                            value={importNewTableName}
                            onChange={(e) => setImportNewTableName(e.target.value)}
                            placeholder="Nome da nova tabela..."
                            className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold"
                          />
                          <select
                            value={importNewTableFornecedor}
                            onChange={(e) =>
                              setImportNewTableFornecedor(e.target.value as PriceTableFornecedor)
                            }
                            className="!w-auto px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-bold bg-white"
                          >
                            <option value="AMBOS">Ambas</option>
                            <option value="EKO'7">Somente EKO&apos;7</option>
                            <option value="MADRESSENZA">Somente MADRESSENZA</option>
                          </select>
                        </div>
                      )}
                    </div>
                  </label>
                </div>
              </div>
            )}

            {/* PREVIEW GRID */}
            {parsedRows.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-slate-700 uppercase">
                  Pré-visualização ({Math.min(100, parsedRows.length)} de {parsedRows.length} itens):
                </h4>
                <div className="max-h-60 overflow-y-auto rounded-xl border border-slate-200 text-xs">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-slate-100 text-[10px] font-black uppercase text-slate-500 sticky top-0">
                      <tr>
                        <th className="p-2">FORNECEDOR</th>
                        <th className="p-2">DESCRIÇÃO</th>
                        <th className="p-2">GRADE / VARIAÇÃO</th>
                        <th className="p-2">OPCIONAL</th>
                        <th className="p-2">LINHA</th>
                        <th className="p-2 text-right">FÁBRICA</th>
                        <th className="p-2 text-right">VENDA</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium">
                      {parsedRows.slice(0, 100).map((r, i) => (
                        <tr key={i} className="hover:bg-slate-50">
                          <td className="p-2">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-black border ${
                                r.fornecedor === 'MADRESSENZA'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-blue-50 text-blue-700 border-blue-200'
                              }`}
                            >
                              {r.fornecedor || "EKO'7"}
                            </span>
                          </td>
                          <td className="p-2 font-bold text-slate-900">{r.product_name}</td>
                          <td className="p-2 text-[11px] text-slate-600">
                            {r.grade || '—'}
                            {r.variacao ? ` (${r.variacao})` : ''}
                          </td>
                          <td className="p-2 text-[11px] text-emerald-700">
                            {r.opcional
                              ? `${r.opcional} (+${formatCurrency(r.valor_venda_opcional || 0)})`
                              : '—'}
                          </td>
                          <td className="p-2 text-slate-600">{r.product_line}</td>
                          <td className="p-2 text-right">
                            {r.tabela_fabrica > 0 ? formatCurrency(r.tabela_fabrica) : '—'}
                          </td>
                          <td className="p-2 text-right font-bold text-emerald-700">
                            {formatCurrency(r.tabela_vendas_sul)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-slate-100 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="!w-auto px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 border border-slate-200 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={importing || parsedRows.length === 0}
                onClick={handleExecuteImport}
                className="!w-auto px-6 py-2.5 rounded-xl text-xs font-bold text-white shadow-sm bg-purple-600 hover:bg-purple-700 transition flex items-center gap-2"
              >
                {importing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Importando ({parsedRows.length} itens)...</span>
                  </>
                ) : (
                  <span>Confirmar Importação ({parsedRows.length} itens)</span>
                )}
              </button>
            </div>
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
