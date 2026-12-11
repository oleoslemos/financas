import { useState, useEffect, useMemo, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  TrendingUp,
  DollarSign,
  ShoppingBag,
  Award,
  Target,
  ArrowUpRight,
  Settings,
  Calendar,
  Users,
  AlertCircle,
  Loader2,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Star,
  Layers,
  Package,
} from 'lucide-react'
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts'
import { useSupabase } from '../../hooks/useSupabase'
import { listPedidosVenda, getDataReferenciaPedido, type PedidoVenda, type PedidoVendaItem } from '../services/v2PedidoVendasService'
import {
  listRepresentantes,
  listRepresentativeGoals,
  type Representante,
} from '../services/v2SettingsService'
import { listV2Products, type V2Product } from '../services/v2ProdutosService'
import {
  listPriceTables,
  calcPonto,
  type V2PriceTable,
  type V2PriceTableItem,
} from '../services/v2TabelaPrecoService'

const MONTH_NAMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
]

const MONTH_SHORT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']

// Statuses que representam vendas reais confirmadas na V2
const SOLD_STATUSES = new Set(['aprovado', 'faturado', 'entregue'])

type MarcaFiltro = 'todos' | 'eko7' | 'madressenza'

/** Classifica um item/produto na unidade de negócio Eko'7 ou Madressenza. */
function normalizeBuCategory(
  bu?: string | null,
  productLine?: string | null,
  productName?: string | null
): 'eko7' | 'madressenza' {
  const norm = (val?: string | null) =>
    (val || '')
      .toUpperCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()

  const buNorm = norm(bu)
  if (buNorm.includes('MADRESSENZA')) return 'madressenza'
  if (buNorm.includes('EKO')) return 'eko7'

  const lineNorm = norm(productLine)
  if (lineNorm.includes('MADRESSENZA')) return 'madressenza'

  const nameNorm = norm(productName)
  if (nameNorm.includes('MADRESSENZA')) return 'madressenza'

  return 'eko7'
}

export function V2PainelVendasPage() {
  const supabase = useSupabase()
  const navigate = useNavigate()

  const [periodoModo, setPeriodoModo] = useState<'mes' | 'ano' | 'tudo'>('mes')
  const [selectedYear, setSelectedYear] = useState(() => new Date().getFullYear())
  const [selectedMonth, setSelectedMonth] = useState(() => new Date().getMonth() + 1)
  const [selectedRepId, setSelectedRepId] = useState<string>('todos')
  const [selectedMarca, setSelectedMarca] = useState<MarcaFiltro>('todos')
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)

  // Representantes e Metas carregadas de Configurações > Metas Mensais
  const [representantes, setRepresentantes] = useState<Representante[]>([])
  const [goalsMap, setGoalsMap] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(false)

  // Pedidos, produtos e tabelas de preço para cálculo de BU (Eko'7 / Madressenza) e pontuação
  const [pedidos, setPedidos] = useState<PedidoVenda[]>([])
  const [produtos, setProdutos] = useState<V2Product[]>([])
  const [tabelasPreco, setTabelasPreco] = useState<V2PriceTable[]>([])

  const fmt = (v: number) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v)

  const fmtPontos = (v: number) =>
    v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 5 })

  // 1. Carregar Metas do Ano Selecionado (da tabela bem_aviv_representative_goals)
  const loadGoals = useCallback(async () => {
    try {
      // 1.1 Carregar lista de representantes
      const reps = await listRepresentantes()
      setRepresentantes(reps)

      // 1.2 Buscar metas na tabela bem_aviv_representative_goals
      let goalsRows: Array<{ representative_id: string; month: string; sales_goal: number | null }> = []

      if (supabase) {
        try {
          const { data, error } = await supabase
            .from('bem_aviv_representative_goals')
            .select('representative_id, month, sales_goal')
            .gte('month', `${selectedYear}-01-01`)
            .lte('month', `${selectedYear}-12-01`)

          if (!error && data) {
            goalsRows = data as Array<{ representative_id: string; month: string; sales_goal: number | null }>
          }
        } catch (err) {
          console.warn('Erro ao consultar bem_aviv_representative_goals no Supabase:', err)
        }
      }

      // Fallback local se estiver offline ou sem retorno
      if (goalsRows.length === 0 && reps.length > 0) {
        for (const rep of reps) {
          const cached = await listRepresentativeGoals(rep.id, selectedYear)
          goalsRows.push(...cached)
        }
      }

      // 1.3 Mapear mês a mês (1 a 12) somando metas conforme filtro de representante
      const map: Record<string, number> = {}
      for (let m = 1; m <= 12; m++) {
        const monthDate = `${selectedYear}-${String(m).padStart(2, '0')}-01`
        const filtered =
          selectedRepId && selectedRepId !== 'todos'
            ? goalsRows.filter((g) => g.representative_id === selectedRepId && g.month === monthDate)
            : goalsRows.filter((g) => g.month === monthDate)

        const totalMetaMes = filtered.reduce((acc, curr) => acc + (Number(curr.sales_goal) || 0), 0)
        map[String(m)] = totalMetaMes
      }

      setGoalsMap(map)
    } catch (e) {
      console.error('Erro ao carregar metas comerciais:', e)
    }
  }, [supabase, selectedYear, selectedRepId])

  // 2. Carregar Pedidos de Venda, Produtos e Tabelas de Preço
  const loadOrders = useCallback(async () => {
    setLoading(true)
    try {
      const [ordersList, productsList, tablesList] = await Promise.all([
        listPedidosVenda(),
        listV2Products(),
        listPriceTables(),
      ])
      setPedidos(ordersList)
      setProdutos(productsList)
      setTabelasPreco(tablesList)
    } catch (e) {
      console.error('Erro ao carregar dados comerciais v2:', e)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadGoals()
  }, [loadGoals])

  useEffect(() => {
    void loadOrders()
  }, [loadOrders])

  // Índices rápidos de produtos e tabelas de preço para lookup de BU e pontuação
  const catalogIndex = useMemo(() => {
    const productsById = new Map<string, V2Product>()
    const productsByName = new Map<string, V2Product>()
    for (const prod of produtos) {
      if (prod.id) productsById.set(prod.id, prod)
      if (prod.name) productsByName.set(prod.name.trim().toLowerCase(), prod)
    }

    const defaultTable =
      tabelasPreco.find((t) => t.is_default && t.active) ||
      tabelasPreco.find((t) => t.is_default) ||
      tabelasPreco.find((t) => t.active) ||
      tabelasPreco[0] ||
      null

    const globalTableItemsById = new Map<string, { item: V2PriceTableItem; valorPonto: number }>()
    const globalTableItemsByName = new Map<string, { item: V2PriceTableItem; valorPonto: number }>()

    const tablesOrdered = defaultTable
      ? [defaultTable, ...tabelasPreco.filter((t) => t.id !== defaultTable.id)]
      : tabelasPreco

    for (const tbl of tablesOrdered) {
      const vp = Number(tbl.valor_ponto) || 0
      for (const it of tbl.items || []) {
        if (it.product_id && !globalTableItemsById.has(it.product_id)) {
          globalTableItemsById.set(it.product_id, { item: it, valorPonto: vp })
        }
        if (it.product_name && !globalTableItemsByName.has(it.product_name.trim().toLowerCase())) {
          globalTableItemsByName.set(it.product_name.trim().toLowerCase(), { item: it, valorPonto: vp })
        }
      }
    }

    return {
      productsById,
      productsByName,
      defaultTable,
      globalTableItemsById,
      globalTableItemsByName,
    }
  }, [produtos, tabelasPreco])

  const resolveItemMeta = useCallback(
    (item: PedidoVendaItem, pedido: PedidoVenda) => {
      const baseProductId = (item.produto_id || '').replace(/::OPC$/, '')
      const nameKey = (item.produto_nome || '').trim().toLowerCase()
      const prod =
        (baseProductId ? catalogIndex.productsById.get(baseProductId) : undefined) ||
        (nameKey ? catalogIndex.productsByName.get(nameKey) : undefined)

      const orderTable =
        tabelasPreco.find(
          (t) =>
            (pedido.tabela_preco_id && t.id === pedido.tabela_preco_id) ||
            (pedido.tabela_preco_nome && t.name === pedido.tabela_preco_nome)
        ) || catalogIndex.defaultTable

      const orderTblItem = orderTable?.items?.find(
        (ti) =>
          (baseProductId && ti.product_id === baseProductId) ||
          (nameKey && ti.product_name?.trim().toLowerCase() === nameKey)
      )

      const fallbackTblEntry =
        (baseProductId ? catalogIndex.globalTableItemsById.get(baseProductId) : undefined) ||
        (nameKey ? catalogIndex.globalTableItemsByName.get(nameKey) : undefined)

      const tblItem = orderTblItem || fallbackTblEntry?.item
      const valorPonto =
        (orderTable && Number(orderTable.valor_ponto) > 0 ? Number(orderTable.valor_ponto) : 0) ||
        fallbackTblEntry?.valorPonto ||
        0

      const buCategory = normalizeBuCategory(
        tblItem?.fornecedor ?? tblItem?.bu ?? prod?.fornecedor ?? prod?.bu,
        tblItem?.product_line ?? prod?.product_line,
        item.produto_nome
      )

      let unitPoints = 0
      if (buCategory !== 'madressenza') {
        if (tblItem?.ponto != null && Number(tblItem.ponto) > 0) {
          unitPoints = Number(tblItem.ponto)
        } else if (valorPonto > 0) {
          const baseFabrica =
            Number(item.preco_fabrica) ||
            Number(tblItem?.tabela_fabrica) ||
            Number(prod?.cost_price) ||
            0
          unitPoints = calcPonto(baseFabrica, valorPonto)
        }
      }

      const qtd = Number(item.quantidade) || 0
      const itemPoints = unitPoints * qtd
      const itemRevenue = Number(item.total ?? qtd * Number(item.preco_unitario || 0))

      return { buCategory, itemPoints, itemRevenue, qtd }
    },
    [catalogIndex, tabelasPreco]
  )

  /** Calcula a parcela de receita e pontuação de um pedido conforme o filtro de marca/BU ativo. */
  const evaluateOrderForMarca = useCallback(
    (pedido: PedidoVenda, marca: MarcaFiltro) => {
      const items = pedido.itens || []
      let points = 0

      if (marca === 'todos') {
        for (const it of items) {
          points += resolveItemMeta(it, pedido).itemPoints
        }
        return {
          matches: true,
          revenue: Number(pedido.total) || 0,
          points,
          matchedItems: items.map((it) => ({ item: it, meta: resolveItemMeta(it, pedido) })),
        }
      }

      const resolved = items.map((it) => ({ item: it, meta: resolveItemMeta(it, pedido) }))
      const matchedItems = resolved.filter((entry) => entry.meta.buCategory === marca)

      if (matchedItems.length === 0) {
        return { matches: false, revenue: 0, points: 0, matchedItems: [] }
      }

      for (const entry of matchedItems) {
        points += entry.meta.itemPoints
      }

      if (matchedItems.length === resolved.length) {
        return { matches: true, revenue: Number(pedido.total) || 0, points, matchedItems }
      }

      const allItemsSum = resolved.reduce((acc, e) => acc + e.meta.itemRevenue, 0)
      const matchedItemsSum = matchedItems.reduce((acc, e) => acc + e.meta.itemRevenue, 0)
      const proportionalRevenue =
        allItemsSum > 0 ? (Number(pedido.total) || 0) * (matchedItemsSum / allItemsSum) : matchedItemsSum

      return { matches: true, revenue: proportionalRevenue, points, matchedItems }
    },
    [resolveItemMeta]
  )

  // Nome do representante selecionado (se filtrado)
  const repSelecionadoNome = useMemo(() => {
    if (selectedRepId === 'todos') return null
    return representantes.find((r) => r.id === selectedRepId)?.name || null
  }, [selectedRepId, representantes])

  // Filtragem de pedidos pelo representante e período
  const pedidosFiltrados = useMemo(() => {
    return pedidos.filter((p) => {
      if (repSelecionadoNome) {
        if ((p.vendedor_nome || '').trim().toUpperCase() !== repSelecionadoNome.trim().toUpperCase()) {
          return false
        }
      }

      const refData = getDataReferenciaPedido(p)
      if (!refData) return false
      const ano = Number(refData.slice(0, 4))
      const mes = Number(refData.slice(5, 7))

      if (periodoModo === 'mes') {
        return ano === selectedYear && mes === selectedMonth
      } else if (periodoModo === 'ano') {
        return ano === selectedYear
      }
      return true // 'tudo'
    })
  }, [pedidos, repSelecionadoNome, periodoModo, selectedYear, selectedMonth])

  // Vendas confirmadas no período filtrado + aplicação do filtro Eko'7 / Madressenza
  const pedidosConfirmadosAvaliados = useMemo(() => {
    return pedidosFiltrados
      .filter((p) => SOLD_STATUSES.has((p.status || '').toLowerCase()))
      .map((pedido) => ({
        pedido,
        evalResult: evaluateOrderForMarca(pedido, selectedMarca),
      }))
      .filter((entry) => entry.evalResult.matches)
  }, [pedidosFiltrados, evaluateOrderForMarca, selectedMarca])

  // Faturamento, pontuação e métricas realizadas
  const faturamentoRealizado = useMemo(() => {
    return pedidosConfirmadosAvaliados.reduce((acc, entry) => acc + entry.evalResult.revenue, 0)
  }, [pedidosConfirmadosAvaliados])

  const pontuacaoTotal = useMemo(() => {
    return pedidosConfirmadosAvaliados.reduce((acc, entry) => acc + entry.evalResult.points, 0)
  }, [pedidosConfirmadosAvaliados])

  const totalPedidos = pedidosConfirmadosAvaliados.length
  const ticketMedio = totalPedidos > 0 ? faturamentoRealizado / totalPedidos : 0

  // Meta calculada para o período selecionado (lendo de Configurações > Metas)
  const metaPeriodo = useMemo(() => {
    if (periodoModo === 'mes') {
      return goalsMap[String(selectedMonth)] ?? 0
    } else {
      return Object.values(goalsMap).reduce((a, b) => a + (b || 0), 0)
    }
  }, [periodoModo, selectedMonth, goalsMap])

  const atingimentoMeta = metaPeriodo > 0 ? (faturamentoRealizado / metaPeriodo) * 100 : 0
  const faltamValor = Math.max(0, metaPeriodo - faturamentoRealizado)

  // Cálculos de Ritmo e Projeções
  const agora = new Date()
  const totalDiasNoMes = new Date(selectedYear, selectedMonth, 0).getDate()
  const diaAtualNoMes =
    selectedYear === agora.getFullYear() && selectedMonth === agora.getMonth() + 1
      ? agora.getDate()
      : selectedYear < agora.getFullYear() || (selectedYear === agora.getFullYear() && selectedMonth < agora.getMonth() + 1)
      ? totalDiasNoMes
      : 1
  const diasRestantes = Math.max(1, totalDiasNoMes - diaAtualNoMes)

  const ritmoAtualPorDia = diaAtualNoMes > 0 ? faturamentoRealizado / diaAtualNoMes : 0
  const ritmoNecessarioPorDia = diasRestantes > 0 ? faltamValor / diasRestantes : 0
  const projecaoRitmoAtual = ritmoAtualPorDia * totalDiasNoMes
  const percentualProjecao = metaPeriodo > 0 ? (projecaoRitmoAtual / metaPeriodo) * 100 : 0

  const esperadoAteHoje = metaPeriodo > 0 ? (metaPeriodo / totalDiasNoMes) * diaAtualNoMes : 0
  const pacePercentageOfDay = totalDiasNoMes > 0 ? (diaAtualNoMes / totalDiasNoMes) * 100 : 0
  const estaAbaixoDoRitmo = metaPeriodo > 0 && atingimentoMeta < pacePercentageOfDay * 0.85

  const nomeMesAtivo = MONTH_NAMES[selectedMonth - 1] || 'Mês'

  // Histórico de vendas mês a mês para o ano selecionado
  const evolucaoMeses = useMemo(() => {
    return Array.from({ length: 12 }, (_, i) => {
      const mesNum = i + 1
      const mesPrefix = `${selectedYear}-${String(mesNum).padStart(2, '0')}`

      const vendasMes = pedidos
        .filter((p) => {
          if (!SOLD_STATUSES.has((p.status || '').toLowerCase())) return false
          if (repSelecionadoNome) {
            if ((p.vendedor_nome || '').trim().toUpperCase() !== repSelecionadoNome.trim().toUpperCase()) return false
          }
          return getDataReferenciaPedido(p).startsWith(mesPrefix)
        })
        .reduce((sum, p) => sum + evaluateOrderForMarca(p, selectedMarca).revenue, 0)

      const metaMes = goalsMap[String(mesNum)] ?? 0

      return {
        mes: MONTH_SHORT[i],
        mesNum,
        vendas: Math.round(vendasMes),
        meta: Math.round(metaMes),
        taxa: metaMes > 0 ? Math.round((vendasMes / metaMes) * 100) : 0,
      }
    })
  }, [selectedYear, pedidos, repSelecionadoNome, goalsMap, evaluateOrderForMarca, selectedMarca])

  // Mix de Produtos Mais Vendidos (extraído dos itens dos pedidos confirmados filtrados)
  const produtosDestaque = useMemo(() => {
    const map: Record<string, { qtd: number; valor: number; buCategory: 'eko7' | 'madressenza' }> = {}

    for (const { evalResult } of pedidosConfirmadosAvaliados) {
      for (const { item, meta } of evalResult.matchedItems) {
        const nome = item.produto_nome || 'Produto sem descrição'
        if (!map[nome]) {
          map[nome] = { qtd: 0, valor: 0, buCategory: meta.buCategory }
        }
        map[nome].qtd += meta.qtd
        map[nome].valor += meta.itemRevenue
      }
    }

    const totalVal = Object.values(map).reduce((a, b) => a + b.valor, 0) || 1
    const lista = Object.entries(map).map(([nome, d]) => ({
      nome,
      qtd: d.qtd,
      valor: d.valor,
      buCategory: d.buCategory,
      fatia: Math.round((d.valor / totalVal) * 100),
    }))

    lista.sort((a, b) => b.valor - a.valor)
    return lista.slice(0, 5)
  }, [pedidosConfirmadosAvaliados])

  // Anos disponíveis para seleção
  const anosDisponiveis = [selectedYear - 1, selectedYear, selectedYear + 1]

  const marcaLabel =
    selectedMarca === 'eko7'
      ? "Eko'7"
      : selectedMarca === 'madressenza'
      ? 'Madressenza'
      : 'Todas'

  const activeMobileSummary = [
    periodoModo === 'mes'
      ? `${MONTH_SHORT[selectedMonth - 1]}/${selectedYear}`
      : periodoModo === 'ano'
      ? `Ano ${selectedYear}`
      : 'Todo período',
    selectedMarca !== 'todos' ? marcaLabel : null,
    repSelecionadoNome ? repSelecionadoNome.split(' ')[0] : null,
  ]
    .filter(Boolean)
    .join(' · ')

  const activeExtraFiltersCount =
    (selectedMarca !== 'todos' ? 1 : 0) + (selectedRepId !== 'todos' ? 1 : 0)

  return (
    <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 py-4 sm:py-6 font-sans">
      {/* ── HEADER DA HISTÓRIA COMERCIAL ───────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3">
          <div style={{ background: '#EFF6FF', border: '1.5px solid #BFDBFE', padding: '10px', borderRadius: 12 }}>
            <TrendingUp size={22} color="#1D4ED8" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 style={{ margin: 0, fontSize: 20, fontWeight: 900, color: '#0F172A' }}>
                Painel Comercial & Storytelling de Vendas
              </h1>
              {loading && <Loader2 size={16} className="animate-spin text-blue-600" />}
            </div>
            <p style={{ margin: '2px 0 0', fontSize: 12, color: '#64748B' }}>
              Acompanhamento de vendas reais com base nas metas configuradas mês a mês.
            </p>
          </div>
        </div>

        {/* Desktop: Seletor de Período | Mobile: Botão retrátil de Filtros */}
        <div className="flex items-center gap-2 w-full md:w-auto justify-between md:justify-end">
          {/* Toggle mobile para exibir/ocultar filtros em telas pequenas */}
          <button
            type="button"
            onClick={() => setMobileFiltersOpen((prev) => !prev)}
            className="md:hidden !w-full flex items-center justify-between gap-2 !px-3.5 !py-2.5 !rounded-xl !border !border-slate-200 !bg-white !text-slate-800 !shadow-xs"
          >
            <span className="flex items-center gap-2 text-xs font-extrabold">
              <SlidersHorizontal size={14} className="text-blue-600" />
              Filtros
              {activeExtraFiltersCount > 0 && (
                <span className="inline-flex items-center justify-center px-1.5 py-0.5 text-[10px] font-black rounded-full bg-blue-100 text-blue-700">
                  +{activeExtraFiltersCount}
                </span>
              )}
            </span>
            <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 truncate">
              {activeMobileSummary}
              {mobileFiltersOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </span>
          </button>

          {/* Desktop: Período Mês / Ano / Todo Período */}
          <div className="hidden md:flex bg-slate-200/80 p-1 rounded-xl gap-0.5">
            <button
              type="button"
              onClick={() => setPeriodoModo('mes')}
              style={{
                padding: '6px 14px',
                borderRadius: 8,
                border: 'none',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                background: periodoModo === 'mes' ? '#FFFFFF' : 'transparent',
                color: periodoModo === 'mes' ? '#0F172A' : '#64748B',
                boxShadow: periodoModo === 'mes' ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
              }}
            >
              Mês
            </button>
            <button
              type="button"
              onClick={() => setPeriodoModo('ano')}
              style={{
                padding: '6px 14px',
                borderRadius: 8,
                border: 'none',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                background: periodoModo === 'ano' ? '#FFFFFF' : 'transparent',
                color: periodoModo === 'ano' ? '#0F172A' : '#64748B',
                boxShadow: periodoModo === 'ano' ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
              }}
            >
              Ano ({selectedYear})
            </button>
            <button
              type="button"
              onClick={() => setPeriodoModo('tudo')}
              style={{
                padding: '6px 14px',
                borderRadius: 8,
                border: 'none',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                background: periodoModo === 'tudo' ? '#FFFFFF' : 'transparent',
                color: periodoModo === 'tudo' ? '#0F172A' : '#64748B',
                boxShadow: periodoModo === 'tudo' ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
              }}
            >
              Todo Período
            </button>
          </div>
        </div>
      </div>

      {/* ── BARRA DE FILTROS OTIMIZADA (OCULTA POR PADRÃO EM TELAS PEQUENAS) ── */}
      <div
        className={`${mobileFiltersOpen ? 'block' : 'hidden'} md:block mb-5`}
        style={{
          background: '#FFFFFF',
          padding: '12px 16px',
          borderRadius: 14,
          border: '1.5px solid #E2E8F0',
          boxShadow: '0 1px 3px rgba(15, 23, 42, 0.03)',
        }}
      >
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          {/* Controles de Filtro */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:flex md:flex-wrap md:items-center gap-2.5">
            {/* Seletor de Período no Mobile */}
            <div className="sm:col-span-2 md:hidden">
              <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-1">
                Período
              </span>
              <div className="grid grid-cols-3 bg-slate-100 p-1 rounded-xl gap-1">
                {(['mes', 'ano', 'tudo'] as const).map((modo) => (
                  <button
                    key={modo}
                    type="button"
                    onClick={() => setPeriodoModo(modo)}
                    style={{
                      padding: '6px 8px',
                      borderRadius: 8,
                      border: 'none',
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: 'pointer',
                      background: periodoModo === modo ? '#FFFFFF' : 'transparent',
                      color: periodoModo === modo ? '#0F172A' : '#64748B',
                      boxShadow: periodoModo === modo ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                    }}
                  >
                    {modo === 'mes' ? 'Mês' : modo === 'ano' ? `Ano (${selectedYear})` : 'Tudo'}
                  </button>
                ))}
              </div>
            </div>

            <span className="hidden xl:inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 mr-1">
              <Calendar size={14} /> Filtros:
            </span>

            {/* Ano */}
            <div className="flex flex-col md:flex-row md:items-center gap-1">
              <span className="md:hidden text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                Ano
              </span>
              <select
                aria-label="Ano"
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="!w-full md:!w-auto"
                style={{
                  padding: '6px 12px',
                  borderRadius: 8,
                  border: '1.5px solid #CBD5E1',
                  fontSize: 12,
                  fontWeight: 800,
                  color: '#0F172A',
                  background: '#F8FAFC',
                  outline: 'none',
                  cursor: 'pointer',
                }}
              >
                {anosDisponiveis.map((y) => (
                  <option key={y} value={y}>
                    Ano {y}
                  </option>
                ))}
              </select>
            </div>

            {/* Mês */}
            {periodoModo === 'mes' && (
              <div className="flex flex-col md:flex-row md:items-center gap-1">
                <span className="md:hidden text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                  Mês
                </span>
                <select
                  aria-label="Mês"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(Number(e.target.value))}
                  className="!w-full md:!w-auto"
                  style={{
                    padding: '6px 12px',
                    borderRadius: 8,
                    border: '1.5px solid #BFDBFE',
                    fontSize: 12,
                    fontWeight: 800,
                    color: '#1D4ED8',
                    background: '#EFF6FF',
                    outline: 'none',
                    cursor: 'pointer',
                  }}
                >
                  {MONTH_NAMES.map((name, i) => (
                    <option key={i + 1} value={i + 1}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Representante */}
            {representantes.length > 0 && (
              <div className="flex flex-col md:flex-row md:items-center gap-1.5">
                <span className="md:hidden text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                  Representante
                </span>
                <div className="flex items-center gap-1.5">
                  <Users size={14} className="hidden md:inline text-slate-400 shrink-0" />
                  <select
                    aria-label="Representante"
                    value={selectedRepId}
                    onChange={(e) => setSelectedRepId(e.target.value)}
                    className="!w-full md:!w-[210px]"
                    style={{
                      padding: '6px 12px',
                      borderRadius: 8,
                      border: '1.5px solid #CBD5E1',
                      fontSize: 12,
                      fontWeight: 700,
                      color: '#334155',
                      background: '#F8FAFC',
                      outline: 'none',
                      cursor: 'pointer',
                    }}
                  >
                    <option value="todos">Todos os Representantes</option>
                    {representantes.map((rep) => (
                      <option key={rep.id} value={rep.id}>
                        {rep.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* Filtro de BU / Marca: Eko'7 vs Madressenza */}
            <div className="flex flex-col md:flex-row md:items-center gap-1.5">
              <span className="md:hidden text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                Linha / Marca
              </span>
              <div className="flex items-center gap-1.5">
                <Layers size={14} className="hidden md:inline text-slate-400 shrink-0" />
                <select
                  aria-label="Marca ou Unidade de Negócio"
                  value={selectedMarca}
                  onChange={(e) => setSelectedMarca(e.target.value as MarcaFiltro)}
                  className="!w-full md:!w-auto"
                  style={{
                    padding: '6px 12px',
                    borderRadius: 8,
                    border:
                      selectedMarca === 'eko7'
                        ? '1.5px solid #93C5FD'
                        : selectedMarca === 'madressenza'
                        ? '1.5px solid #FCD34D'
                        : '1.5px solid #CBD5E1',
                    fontSize: 12,
                    fontWeight: 800,
                    color:
                      selectedMarca === 'eko7'
                        ? '#1D4ED8'
                        : selectedMarca === 'madressenza'
                        ? '#B45309'
                        : '#334155',
                    background:
                      selectedMarca === 'eko7'
                        ? '#EFF6FF'
                        : selectedMarca === 'madressenza'
                        ? '#FFFBEB'
                        : '#F8FAFC',
                    outline: 'none',
                    cursor: 'pointer',
                  }}
                >
                  <option value="todos">Todas (Eko&apos;7 + Madressenza)</option>
                  <option value="eko7">Somente Eko&apos;7</option>
                  <option value="madressenza">Somente Madressenza</option>
                </select>
              </div>
            </div>
          </div>

          {/* Indicador de meta configurada em Configurações > Metas Mensais */}
          <div className="flex items-center justify-between lg:justify-end gap-2.5 pt-2.5 lg:pt-0 border-t lg:border-t-0 border-slate-100 text-xs text-slate-600 shrink-0">
            <span>
              Meta{' '}
              <strong>
                {periodoModo === 'mes'
                  ? `${MONTH_SHORT[selectedMonth - 1]}/${selectedYear}`
                  : periodoModo === 'ano'
                  ? `Ano ${selectedYear}`
                  : 'Histórico'}
              </strong>
              :{' '}
              <span style={{ fontWeight: 900, color: metaPeriodo > 0 ? '#16A34A' : '#94A3B8' }}>
                {metaPeriodo > 0 ? fmt(metaPeriodo) : 'Sem meta'}
              </span>
            </span>

            <button
              type="button"
              onClick={() => navigate('/v2/configuracoes?tab=metas')}
              title="Ir para Configurações > Metas Mensais"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: '5px 10px',
                borderRadius: 7,
                background: '#F1F5F9',
                border: '1px solid #CBD5E1',
                color: '#475569',
                fontSize: 11,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Settings size={12} />
              Metas
            </button>
          </div>
        </div>
      </div>

      {/* ── CARD PRINCIPAL DE META MENSAL / RITMO COMERCIAL ── */}
      <div
        className="p-5 sm:p-7 mb-5"
        style={{
          background: '#FFFFFF',
          borderRadius: 20,
          border: '1.5px solid #E2E8F0',
          boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
        }}
      >
        {/* Badges superiores: Status do Ritmo + Meta do Mês + Filtro BU */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
          {metaPeriodo > 0 ? (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '4px 12px',
                borderRadius: 6,
                background: estaAbaixoDoRitmo ? '#FEFCE8' : '#F0FDF4',
                border: `1.2px solid ${estaAbaixoDoRitmo ? '#FEF08A' : '#BBF7D0'}`,
                fontSize: 12,
                fontWeight: 800,
                color: estaAbaixoDoRitmo ? '#A16207' : '#15803D',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              {estaAbaixoDoRitmo ? '⚠ ATENÇÃO · ABAIXO DO RITMO' : '✓ PARABÉNS · NO RITMO DA META'}
            </span>
          ) : (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '4px 12px',
                borderRadius: 6,
                background: '#F1F5F9',
                border: '1.2px solid #CBD5E1',
                fontSize: 12,
                fontWeight: 800,
                color: '#64748B',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              <AlertCircle size={14} /> SEM META CONFIGURADA
            </span>
          )}

          <span style={{ fontSize: 13, color: '#64748B', fontWeight: 600 }}>
            Meta do mês:{' '}
            <strong style={{ color: '#0F172A' }}>
              {metaPeriodo > 0 ? fmt(metaPeriodo) : 'R$ 0,00'}
            </strong>
          </span>

          {selectedMarca !== 'todos' && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: '3px 10px',
                borderRadius: 999,
                fontSize: 11,
                fontWeight: 800,
                background: selectedMarca === 'eko7' ? '#EFF6FF' : '#FFFBEB',
                color: selectedMarca === 'eko7' ? '#1D4ED8' : '#B45309',
                border: `1px solid ${selectedMarca === 'eko7' ? '#BFDBFE' : '#FDE68A'}`,
              }}
            >
              Linha: {marcaLabel}
            </span>
          )}
        </div>

        {/* Título de impacto: Mês, faltam R$ e dias restantes */}
        <h2 style={{ margin: '0 0 6px', fontSize: 24, fontWeight: 800, color: '#0F172A', lineHeight: 1.28 }}>
          {metaPeriodo === 0 ? (
            `${nomeMesAtivo} ainda não possui meta configurada em Configurações > Metas Mensais.`
          ) : atingimentoMeta >= 100 ? (
            `🎉 ${nomeMesAtivo} atingiu a meta: superada em ${fmt(faturamentoRealizado - metaPeriodo)}!`
          ) : (
            `${nomeMesAtivo} está ${estaAbaixoDoRitmo ? 'bem abaixo' : 'próximo'} da meta: faltam ${fmt(faltamValor)} em ${diasRestantes} dias.`
          )}
        </h2>

        {/* Subtítulo estimulante: Quanto precisa vender por dia vs ritmo atual */}
        <p style={{ margin: '0 0 20px', fontSize: 13, color: '#64748B', lineHeight: 1.6 }}>
          {metaPeriodo > 0 ? (
            <>
              Seria preciso vender <strong style={{ color: '#0F172A', fontWeight: 700 }}>{fmt(ritmoNecessarioPorDia)} por dia</strong> daqui até o fim do mês. O ritmo atual é de <strong style={{ color: '#0F172A', fontWeight: 700 }}>{fmt(ritmoAtualPorDia)} por dia</strong>.
            </>
          ) : (
            <>
              Cadastre a meta mensal da equipe em <strong>Configurações &gt; Metas Mensais</strong> para habilitar as projeções diárias e o cálculo de ritmo.
            </>
          )}
        </p>

        {/* Linha com valores de realização e meta */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <span style={{ fontSize: 22, fontWeight: 900, color: '#0F172A' }}>
              {fmt(faturamentoRealizado)}
            </span>
            <span style={{ fontSize: 13, color: '#64748B', fontWeight: 600 }}>
              realizados {metaPeriodo > 0 ? `· ${atingimentoMeta.toFixed(1)}% da meta` : ''}
            </span>
          </div>

          <span style={{ fontSize: 13, color: '#64748B', fontWeight: 600 }}>
            {metaPeriodo > 0 ? `Meta ${fmt(metaPeriodo)}` : 'Sem meta'}
          </span>
        </div>

        {/* Barra de Progresso com Marcador Flutuante "Esperado até hoje" */}
        <div style={{ position: 'relative', paddingTop: 28, marginBottom: 10 }}>
          {metaPeriodo > 0 && (
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: `${Math.min(92, Math.max(8, pacePercentageOfDay))}%`,
                transform: 'translateX(-50%)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                pointerEvents: 'none',
                transition: 'left 0.3s ease',
              }}
            >
              <span
                style={{
                  borderRadius: 20,
                  background: '#0F172A',
                  color: '#FFFFFF',
                  fontSize: 11,
                  fontWeight: 800,
                  padding: '4px 10px',
                  whiteSpace: 'nowrap',
                  boxShadow: '0 2px 4px rgba(0,0,0,0.15)',
                }}
              >
                Esperado até hoje · {fmt(esperadoAteHoje)}
              </span>
              <div
                style={{
                  width: 0,
                  height: 0,
                  borderLeft: '5px solid transparent',
                  borderRight: '5px solid transparent',
                  borderTop: '5px solid #0F172A',
                }}
              />
            </div>
          )}

          {/* Trilho da Barra */}
          <div
            style={{
              height: 10,
              width: '100%',
              background: '#EFF6FF',
              borderRadius: 10,
              overflow: 'hidden',
              border: '1px solid #DBEAFE',
            }}
          >
            <div
              style={{
                height: '100%',
                width: `${Math.min(100, atingimentoMeta)}%`,
                background: '#1D4ED8',
                borderRadius: 10,
                transition: 'width 0.5s ease',
              }}
            />
          </div>
        </div>

        {/* Legenda explicativa */}
        <p style={{ margin: '0 0 18px', fontSize: 12, color: '#94A3B8' }}>
          Acompanhamento das vendas confirmadas em <strong>v2_pedidos_venda</strong> frente à meta cadastrada em <strong>Configurações &gt; Metas Mensais</strong>.
        </p>

        {/* ── 3 MINI CARDS DE ESTÍMULO (FALTAM, PRECISA VENDER POR DIA, SE MANTIVER O RITMO) ── */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
          {/* Card 1: Faltam */}
          <div
            style={{
              background: '#F8FAFC',
              borderRadius: 14,
              padding: '14px 18px',
              border: '1px solid #E2E8F0',
            }}
          >
            <span style={{ fontSize: 11, fontWeight: 800, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              FALTAM
            </span>
            <p style={{ margin: '4px 0 0', fontSize: 21, fontWeight: 900, color: '#0F172A' }}>
              {fmt(faltamValor)}
            </p>
          </div>

          {/* Card 2: Precisa Vender Por Dia */}
          <div
            style={{
              background: '#F8FAFC',
              borderRadius: 14,
              padding: '14px 18px',
              border: '1px solid #E2E8F0',
            }}
          >
            <span style={{ fontSize: 11, fontWeight: 800, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              PRECISA VENDER POR DIA
            </span>
            <p style={{ margin: '4px 0 0', fontSize: 21, fontWeight: 900, color: '#0F172A' }}>
              {fmt(ritmoNecessarioPorDia)}
            </p>
          </div>

          {/* Card 3: Se Mantiver o Ritmo */}
          <div
            style={{
              background: '#F8FAFC',
              borderRadius: 14,
              padding: '14px 18px',
              border: '1px solid #E2E8F0',
            }}
          >
            <span style={{ fontSize: 11, fontWeight: 800, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              SE MANTIVER O RITMO
            </span>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginTop: 4 }}>
              <span style={{ fontSize: 21, fontWeight: 900, color: '#0F172A' }}>
                {fmt(projecaoRitmoAtual)}
              </span>
              {metaPeriodo > 0 && (
                <span style={{ fontSize: 13, color: '#64748B', fontWeight: 700 }}>
                  · {percentualProjecao.toFixed(0)}% da meta
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ── CARDS DE KPIS NARRATIVOS (5 CARDS INCLUINDO TOTAL DE PONTUAÇÃO) ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 mb-6">
        <div style={{ background: '#FFFFFF', padding: '16px 18px', borderRadius: 16, border: '1.5px solid #E2E8F0', boxShadow: '0 1px 3px rgba(0,0,0,0.04)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 11, fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>Faturamento Realizado</span>
            <span style={{ padding: 6, borderRadius: 8, background: '#EFF6FF', color: '#1D4ED8' }}><DollarSign size={16} /></span>
          </div>
          <p style={{ margin: '8px 0 0', fontSize: 20, fontWeight: 900, color: '#0F172A' }}>{fmt(faturamentoRealizado)}</p>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 6, fontSize: 11, color: '#16A34A', fontWeight: 700 }}>
            <ArrowUpRight size={13} /> Total faturado / aprovado
          </div>
        </div>

        <div style={{ background: '#FFFFFF', padding: '16px 18px', borderRadius: 16, border: '1.5px solid #E2E8F0', boxShadow: '0 1px 3px rgba(0,0,0,0.04)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 11, fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>Total de Pedidos</span>
            <span style={{ padding: 6, borderRadius: 8, background: '#F0FDF4', color: '#16A34A' }}><ShoppingBag size={16} /></span>
          </div>
          <p style={{ margin: '8px 0 0', fontSize: 20, fontWeight: 900, color: '#0F172A' }}>{totalPedidos}</p>
          <p style={{ margin: '6px 0 0', fontSize: 11, color: '#64748B', fontWeight: 500 }}>pedidos confirmados no período</p>
        </div>

        <div style={{ background: '#FFFFFF', padding: '16px 18px', borderRadius: 16, border: '1.5px solid #E2E8F0', boxShadow: '0 1px 3px rgba(0,0,0,0.04)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 11, fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>Ticket Médio por Venda</span>
            <span style={{ padding: 6, borderRadius: 8, background: '#FAF5FF', color: '#9333EA' }}><Award size={16} /></span>
          </div>
          <p style={{ margin: '8px 0 0', fontSize: 20, fontWeight: 900, color: '#0F172A' }}>{fmt(ticketMedio)}</p>
          <p style={{ margin: '6px 0 0', fontSize: 11, color: '#64748B', fontWeight: 500 }}>por pedido faturado</p>
        </div>

        <div style={{ background: '#FFFFFF', padding: '16px 18px', borderRadius: 16, border: '1.5px solid #E2E8F0', boxShadow: '0 1px 3px rgba(0,0,0,0.04)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 11, fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>Atingimento da Meta</span>
            <span style={{ padding: 6, borderRadius: 8, background: '#FFFBEB', color: '#D97706' }}><Target size={16} /></span>
          </div>
          <p style={{ margin: '8px 0 0', fontSize: 20, fontWeight: 900, color: '#0F172A' }}>
            {metaPeriodo > 0 ? `${atingimentoMeta.toFixed(1)}%` : '—'}
          </p>
          <p style={{ margin: '6px 0 0', fontSize: 11, color: atingimentoMeta >= 100 ? '#16A34A' : '#D97706', fontWeight: 700 }}>
            {metaPeriodo === 0
              ? 'Defina a meta em configurações'
              : atingimentoMeta >= 100
              ? 'Meta atingida!'
              : `Faltam ${fmt(faltamValor)}`}
          </p>
        </div>

        {/* Card 5: Total de Pontuação do Mês */}
        <div style={{ background: '#FFFFFF', padding: '16px 18px', borderRadius: 16, border: '1.5px solid #E0E7FF', boxShadow: '0 1px 3px rgba(79,70,229,0.06)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 11, fontWeight: 800, color: '#4338CA', textTransform: 'uppercase' }}>
              {periodoModo === 'mes' ? 'Pontuação do Mês' : 'Total de Pontuação'}
            </span>
            <span style={{ padding: 6, borderRadius: 8, background: '#EEF2FF', color: '#4F46E5' }}><Star size={16} /></span>
          </div>
          <p style={{ margin: '8px 0 0', fontSize: 20, fontWeight: 900, color: '#0F172A' }}>
            {fmtPontos(pontuacaoTotal)}{' '}
            <span style={{ fontSize: 12, fontWeight: 800, color: '#4F46E5' }}>pts</span>
          </p>
          <p style={{ margin: '6px 0 0', fontSize: 11, color: '#64748B', fontWeight: 500 }}>
            {selectedMarca === 'madressenza'
              ? 'Madressenza não gera pontos'
              : periodoModo === 'mes'
              ? "pontos Eko'7 acumulados no mês"
              : "pontos Eko'7 no período"}
          </p>
        </div>
      </div>

      {/* ── EVOLUÇÃO TEMPORAL + MIX DE PRODUTOS MAIS VENDIDOS ──────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Gráfico de Evolução com as Metas do Ano */}
        <div style={{ background: '#FFFFFF', padding: '22px 24px', borderRadius: 18, border: '1.5px solid #E2E8F0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 10, flexWrap: 'wrap' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#0F172A' }}>Evolução de Vendas x Meta Configurada</h3>
              <p style={{ margin: '2px 0 0', fontSize: 12, color: '#64748B' }}>
                Histórico dos 12 meses de {selectedYear}
                {selectedMarca !== 'todos' ? ` · ${marcaLabel}` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/v2/configuracoes?tab=metas')}
              style={{
                fontSize: 11,
                fontWeight: 700,
                padding: '5px 12px',
                borderRadius: 8,
                background: '#EFF6FF',
                color: '#1D4ED8',
                border: '1px solid #BFDBFE',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <Settings size={13} />
              Configurar Metas
            </button>
          </div>

          <div style={{ height: 260, width: '100%' }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={evolucaoMeses} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F5F9" />
                <XAxis dataKey="mes" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `R$${Math.round(v / 1000)}k`}
                />
                <Tooltip
                  formatter={(value: unknown) => [fmt(Number(value)), '']}
                  labelFormatter={(lbl) => `Mês: ${lbl}`}
                  contentStyle={{ borderRadius: 8, fontSize: 12, border: '1px solid #E2E8F0' }}
                />
                <Bar dataKey="meta" fill="#E2E8F0" radius={[4, 4, 0, 0]} name="Meta Configurada" maxBarSize={28} />
                <Bar dataKey="vendas" fill="#2563EB" radius={[4, 4, 0, 0]} name="Vendas Realizadas" maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div style={{ display: 'flex', gap: 16, justifyContent: 'center', marginTop: 12, fontSize: 11, color: '#64748B' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span style={{ width: 10, height: 10, borderRadius: 2, background: '#2563EB' }} /> Vendas Realizadas (v2)
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span style={{ width: 10, height: 10, borderRadius: 2, background: '#E2E8F0' }} /> Meta Mensal
            </span>
          </div>
        </div>

        {/* Mix de Produtos mais Vendidos (no lugar de Formas de Pagamento) */}
        <div style={{ background: '#FFFFFF', padding: '22px 24px', borderRadius: 18, border: '1.5px solid #E2E8F0', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14, gap: 10 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#0F172A' }}>Mix de Produtos mais Vendidos</h3>
              <p style={{ margin: '2px 0 0', fontSize: 12, color: '#64748B' }}>
                Top 5 produtos líderes nas vendas confirmadas do período
              </p>
            </div>
            <span style={{ padding: 7, borderRadius: 9, background: '#EFF6FF', color: '#1D4ED8', flexShrink: 0 }}>
              <Package size={16} />
            </span>
          </div>

          {produtosDestaque.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: 1 }}>
              {produtosDestaque.map((p, idx) => (
                <div
                  key={p.nome}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '10px 14px',
                    borderRadius: 12,
                    background: '#F8FAFC',
                    border: '1px solid #E2E8F0',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
                    <span
                      style={{
                        width: 26,
                        height: 26,
                        borderRadius: 8,
                        background: idx === 0 ? '#FEF08A' : idx === 1 ? '#E2E8F0' : '#FFFFFF',
                        color: '#0F172A',
                        fontSize: 11,
                        fontWeight: 900,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        border: '1px solid #CBD5E1',
                        flexShrink: 0,
                      }}
                    >
                      #{idx + 1}
                    </span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <p
                        title={p.nome}
                        style={{
                          margin: 0,
                          fontSize: 12,
                          fontWeight: 700,
                          color: '#0F172A',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {p.nome}
                      </p>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 800,
                            padding: '1px 6px',
                            borderRadius: 4,
                            background: p.buCategory === 'madressenza' ? '#FEF3C7' : '#DBEAFE',
                            color: p.buCategory === 'madressenza' ? '#B45309' : '#1D4ED8',
                          }}
                        >
                          {p.buCategory === 'madressenza' ? 'MADRESSENZA' : "EKO'7"}
                        </span>
                        <span style={{ fontSize: 11, color: '#64748B' }}>
                          {p.qtd} {p.qtd === 1 ? 'unidade' : 'unidades'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexShrink: 0 }}>
                    <div style={{ textAlign: 'right' }}>
                      <p style={{ margin: 0, fontSize: 13, fontWeight: 800, color: '#0F172A' }}>{fmt(p.valor)}</p>
                      <p style={{ margin: '1px 0 0', fontSize: 11, color: '#16A34A', fontWeight: 700 }}>{p.fatia}% do mix</p>
                    </div>

                    <div className="hidden sm:block" style={{ width: 56, height: 6, background: '#E2E8F0', borderRadius: 4, overflow: 'hidden' }}>
                      <div style={{ height: '100%', width: `${p.fatia}%`, background: '#2563EB', borderRadius: 4 }} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ padding: '48px 16px', textAlign: 'center', color: '#94A3B8', fontSize: 13, flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              Nenhum item vendido nos pedidos confirmados do período selecionado.
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
