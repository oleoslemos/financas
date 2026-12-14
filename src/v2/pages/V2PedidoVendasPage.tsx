import React, { useState, useEffect, useMemo, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  ClipboardList,
  Edit3,
  Search,
  Eye,
  CheckCircle,
  Truck,
  RotateCcw,
  XCircle,
  Plus,
  Scale,
  Printer,
  MessageCircle,
  DollarSign,
  User,
  ShoppingBag,
  CreditCard,
  FileSpreadsheet,
  Trash2,
  X,
  UserPlus,
  AlertTriangle,
  Info,
  Calendar,
  Copy,
  Clock,
  PackageCheck,
  FileText,
} from 'lucide-react'
import { formatarMoeda } from '../../modules/lib/money'
import { formatarData, hoje, somarDias } from '../../modules/lib/datas'
import { supabase } from '../../lib/supabaseClient'
import { useCompany } from '../../context/CompanyContext'
import { getCurrentV2User } from '../services/v2AuthService'
import {
  listPedidosVenda,
  savePedidoVenda,
  updatePedidoVenda,
  aprovarPedidoVenda,
  faturarPedidoVenda,
  entregarPedidoVenda,
  cancelarPedidoVenda,
  voltarPedidoVendaStatus,
  excluirPedidoVenda,
  syncPedidosVendaComSupabase,
  getOrcamentosDaProposta,
  getDataReferenciaPedido,
  calcDiasEntrePropostaEAprovacao,
  PedidoVenda,
  PedidoVendaItem,
  OrcamentoProposta,
  StatusVenda,
  CanalVenda,
} from '../services/v2PedidoVendasService'
import {
  listV2Products,
  V2Product,
  formatGradeVariacaoLabel,
} from '../services/v2ProdutosService'
import {
  listPriceTables,
  V2PriceTable,
  V2PriceTableItem,
  GroupedTableProduct,
  groupPriceTableItemsByProduct,
} from '../services/v2TabelaPrecoService'
import { listContasBancarias, ContaBancaria } from '../services/v2ContasBancariasService'
import { fetchClients, createClient, BemAvivClient } from '../services/v2ClientesService'
import { V2OrcamentosComparisonModal } from '../components/V2OrcamentosComparisonModal'
import { GradeOpcionalConfigurator } from '../components/GradeOpcionalConfigurator'
import { buildWhatsappUrlWithText } from '../../lib/whatsapp'

const FORMAS_PAGAMENTO: string[] = [
  'Pix',
  'Boleto',
  'Cartão Débito',
  'Cartão Crédito',
  'Dinheiro',
];

/** Extrai o número de parcelas embutido na forma de pagamento (ex: "Cartão Crédito 3x" → 3) */
function extrairParcelasDaForma(forma: string): number {
  const match = forma.match(/(\d+)x/i)
  return match ? parseInt(match[1], 10) : 1
}

const ABAS_PROPOSTAS: { value: 'proposta' | 'cancelado'; label: string }[] = [
  { value: 'proposta', label: 'EM NEGOCIAÇÃO' },
  { value: 'cancelado', label: 'CANCELADAS' },
]

const ABAS_PEDIDOS: { value: 'todos' | StatusVenda; label: string }[] = [
  { value: 'todos', label: 'TODOS' },
  { value: 'aprovado', label: 'APROVADOS' },
  { value: 'faturado', label: 'RECEBIDOS' },
  { value: 'entregue', label: 'ENTREGUES' },
  { value: 'cancelado', label: 'CANCELADOS' },
]

const MESES_LISTA = [
  { num: '01', short: 'JAN' },
  { num: '02', short: 'FEV' },
  { num: '03', short: 'MAR' },
  { num: '04', short: 'ABR' },
  { num: '05', short: 'MAI' },
  { num: '06', short: 'JUN' },
  { num: '07', short: 'JUL' },
  { num: '08', short: 'AGO' },
  { num: '09', short: 'SET' },
  { num: '10', short: 'OUT' },
  { num: '11', short: 'NOV' },
  { num: '12', short: 'DEZ' },
]

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS PARA FORMATAÇÃO DO NÚMERO DA VENDA: #YYYYMMDDSEQ (Ex: #20261021001)
// ─────────────────────────────────────────────────────────────────────────────
export function gerarNumeroVenda(pedidosExistentes: PedidoVenda[], dataEmissao: string = hoje()): string {
  const ano = dataEmissao.slice(0, 4) || '2026'
  const mes = dataEmissao.slice(5, 7) || '10'
  const dia = dataEmissao.slice(8, 10) || '01'
  const prefixo = `#${ano}${mes}${dia}`

  let maiorSeq = 0
  for (const p of pedidosExistentes) {
    if (!p.numero) continue
    const limpo = p.numero.replace(/^#/, '').replace(/^PV-/, '')
    if (limpo.startsWith(`${ano}${mes}${dia}`)) {
      const seqParte = limpo.slice(8) // pula os 8 dígitos de YYYYMMDD
      const num = parseInt(seqParte, 10)
      if (!isNaN(num) && num > maiorSeq) {
        maiorSeq = num
      }
    }
  }

  const seqFormatado = String(maiorSeq + 1).padStart(3, '0')
  return `${prefixo}${seqFormatado}`
}

export function formatarNumeroVendaExibicao(numero: string): string {
  if (!numero) return '#202610001'
  // Remove # e PV- para normalizar; depois exibe com # apenas
  const limpo = numero.replace(/^#/, '').replace(/^PV-/, '')
  return `#${limpo}`
}

// ─────────────────────────────────────────────────────────────────────────────
// COMPONENTE: CAMPO DE PRODUTO VINCULADO À TABELA SELECIONADA (AGRUPADO POR GRADE)
// ─────────────────────────────────────────────────────────────────────────────
interface ProdutoSearchInputProps {
  item: PedidoVendaItem
  index: number
  tabelaPrecoAtiva: V2PriceTable | null
  onSelectProductGroup: (index: number, group: GroupedTableProduct) => void
}

function ProdutoSearchInput({
  item,
  index,
  tabelaPrecoAtiva,
  onSelectProductGroup,
}: ProdutoSearchInputProps) {
  const [buscaTexto, setBuscaTexto] = useState(item.produto_nome || '')
  const [isOpen, setIsOpen] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setBuscaTexto(item.produto_nome || '')
  }, [item.produto_nome])

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const groupedCatalog = useMemo(() => {
    return groupPriceTableItemsByProduct(tabelaPrecoAtiva?.items || [])
  }, [tabelaPrecoAtiva])

  const produtosFiltrados = useMemo(() => {
    if (!buscaTexto.trim()) return groupedCatalog.slice(0, 15)
    const termo = buscaTexto
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
    const norm = (s?: string | null) =>
      (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

    return groupedCatalog
      .filter((g) => {
        if (
          norm(g.productName).includes(termo) ||
          norm(g.sku).includes(termo) ||
          norm(g.codFornecedor).includes(termo) ||
          norm(g.fornecedor).includes(termo) ||
          norm(g.productLine).includes(termo)
        ) {
          return true
        }
        return g.items.some(
          (opt) =>
            norm(opt.grade).includes(termo) ||
            norm(opt.variacao).includes(termo) ||
            norm(opt.opcional).includes(termo) ||
            norm(opt.sku).includes(termo)
        )
      })
      .slice(0, 25)
  }, [groupedCatalog, buscaTexto])

  return (
    <div className="space-y-1 relative" ref={dropdownRef}>
      <label className="text-[11px] font-bold uppercase text-slate-500 flex items-center justify-between gap-2">
        <span>
          Produto da Tabela ({tabelaPrecoAtiva?.name || 'Nenhuma tabela'}) *
        </span>
        {item.produto_id && (
          <span className="text-[10px] text-emerald-600 font-bold bg-emerald-50 px-1.5 py-0.2 rounded shrink-0">
            ✓ Selecionado
          </span>
        )}
      </label>

      <div className="relative">
        <input
          type="text"
          value={buscaTexto}
          onChange={(e) => {
            setBuscaTexto(e.target.value)
            setIsOpen(true)
          }}
          onFocus={() => setIsOpen(true)}
          placeholder={
            groupedCatalog.length === 0
              ? 'Nenhum produto vinculado nesta tabela de preço...'
              : 'Digite o nome, linha, grade ou SKU da tabela ativa...'
          }
          className="w-full rounded-xl border border-slate-200 bg-white pl-3.5 pr-8 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 shadow-2xs transition"
        />
        <Search
          size={14}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
        />
      </div>

      {isOpen && (
        <div className="absolute top-full left-0 right-0 mt-1 z-30 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl py-1 divide-y divide-slate-100">
          {groupedCatalog.length === 0 ? (
            <div className="px-4 py-4 text-center text-xs text-amber-700 bg-amber-50/50 font-semibold">
              A tabela <strong>{tabelaPrecoAtiva?.name || 'selecionada'}</strong> não possui produtos vinculados. Importe ou sincronize produtos em Tabela de Preço.
            </div>
          ) : produtosFiltrados.length > 0 ? (
            produtosFiltrados.map((g) => (
              <button
                key={g.groupKey}
                type="button"
                onClick={() => {
                  onSelectProductGroup(index, g)
                  setIsOpen(false)
                }}
                className="w-full text-left px-3.5 py-2.5 hover:bg-indigo-50/80 transition flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 truncate">{g.productName}</p>
                  <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-slate-500 flex-wrap">
                    <span
                      className={`px-1 rounded font-bold ${
                        g.fornecedor === 'MADRESSENZA'
                          ? 'bg-amber-50 text-amber-800'
                          : 'bg-blue-50 text-blue-700'
                      }`}
                    >
                      {g.fornecedor}
                    </span>
                    <span className="bg-slate-100 px-1 rounded font-mono">{g.sku}</span>
                    <span>Linha: {g.productLine}</span>
                    {g.items.length > 1 && (
                      <span className="bg-purple-50 text-purple-700 px-1.5 rounded font-bold">
                        Grade: {g.items.length} opções
                      </span>
                    )}
                    {g.hasOpcional && (
                      <span className="bg-emerald-50 text-emerald-700 px-1.5 rounded font-bold">
                        + Opcional
                      </span>
                    )}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-xs font-black text-indigo-700 block tabular-nums">
                    {g.items.length > 1 && g.minPrice !== g.maxPrice
                      ? `a partir de ${formatarMoeda(g.minPrice)}`
                      : formatarMoeda(g.minPrice)}
                  </span>
                  <span className="text-[9px] text-slate-400 font-medium">Sugestão Tabela</span>
                </div>
              </button>
            ))
          ) : (
            <div className="px-4 py-3 text-center text-xs text-slate-400 font-medium">
              Nenhum produto encontrado nesta tabela com este termo.
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// COMPONENTE PRINCIPAL
// ─────────────────────────────────────────────────────────────────────────────
export interface V2PedidoVendasPageProps {
  modo?: 'propostas' | 'pedidos'
}

export function V2PedidoVendasPage({ modo = 'propostas' }: V2PedidoVendasPageProps) {
  const dataHoje = hoje()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const isModoPropostas = modo === 'propostas'

  // State: View Mode ('lista' | 'formulario')
  const [viewMode, setViewMode] = useState<'lista' | 'formulario'>('lista')

  // State: Filter and Search
  const [busca, setBusca] = useState('')
  const [filtroStatus, setFiltroStatus] = useState<'todos' | StatusVenda>(
    isModoPropostas ? 'proposta' : 'todos'
  )
  const [filtroAno, setFiltroAno] = useState<number>(() => Number(dataHoje.slice(0, 4)) || 2026)
  const [filtroMesNum, setFiltroMesNum] = useState<string>(() => dataHoje.slice(5, 7) || '10')

  // State: Data
  const [pedidos, setPedidos] = useState<PedidoVenda[]>([])
  const [produtosDisponiveis, setProdutosDisponiveis] = useState<V2Product[]>([])
  const [tabelasPreco, setTabelasPreco] = useState<V2PriceTable[]>([])
  const [contasBancarias, setContasBancarias] = useState<ContaBancaria[]>([])
  const [clientes, setClientes] = useState<BemAvivClient[]>([])
  const [loading, setLoading] = useState(true)

  // State: Comparison Modal (orçamentos internos da proposta OU até 5 propostas do mesmo cliente)
  const [isCompareModalOpen, setIsCompareModalOpen] = useState(false)
  const [selectedPropostaIds, setSelectedPropostaIds] = useState<string[]>([])
  const [compareAId, setCompareAId] = useState<string | null>(null)
  const [compareBId, setCompareBId] = useState<string | null>(null)
  const [comparePropostaAlvo, setComparePropostaAlvo] = useState<PedidoVenda | null>(null)
  const [compareOrcamentosPreview, setCompareOrcamentosPreview] = useState<OrcamentoProposta[] | undefined>(undefined)

  // State: Drawer de Detalhes / Visualização / Ações
  const [visualizandoPedido, setVisualizandoPedido] = useState<PedidoVenda | null>(null)
  const [drawerOrcIdx, setDrawerOrcIdx] = useState<number>(0)

  // Contexto da Empresa
  const { activeCompanyId } = useCompany()

  // State: Modal de Confirmação de Entrega & Tarefas no CRM (D+3 e D+10)
  const [isModalEntregaOpen, setIsModalEntregaOpen] = useState(false)
  const [pedidoParaEntrega, setPedidoParaEntrega] = useState<PedidoVenda | null>(null)
  const [dataEntregaEfetiva, setDataEntregaEfetiva] = useState(() => dataHoje)
  const [salvandoEntrega, setSalvandoEntrega] = useState(false)

  // State: Modal de Confirmação de Proposta / Pedido com Data de Aprovação
  const [confirmModalData, setConfirmModalData] = useState<{
    proposta: PedidoVenda
    orcamento?: OrcamentoProposta
    cancelIds?: string[]
  } | null>(null)
  const [confirmDataAprovacao, setConfirmDataAprovacao] = useState(() => dataHoje)
  const [confirmandoPedido, setConfirmandoPedido] = useState(false)

  // State: Form (Novo / Edição)
  const [pedidoEdicao, setPedidoEdicao] = useState<PedidoVenda | null>(null)
  const [formCanal, setFormCanal] = useState<CanalVenda>('distribuicao')
  const [formClienteId, setFormClienteId] = useState<string | undefined>(undefined)
  const [formClienteNome, setFormClienteNome] = useState('')
  const [formClienteDocumento, setFormClienteDocumento] = useState('')
  const [formClienteCidade, setFormClienteCidade] = useState('')
  const [formTabelaPrecoNome, setFormTabelaPrecoNome] = useState('')
  const [formDataEntrega, setFormDataEntrega] = useState(() => somarDias(dataHoje, 10))
  const [formFormaPagamento, setFormFormaPagamento] = useState('Pix')
  const [formNumeroParcelas, setFormNumeroParcelas] = useState(1)
  const [formDataEmissao, setFormDataEmissao] = useState(() => dataHoje)
  const [formNumeroManual, setFormNumeroManual] = useState('')
  const [formDataVencimento, setFormDataVencimento] = useState(() => dataHoje)
  const [formFrete, setFormFrete] = useState<number>(0)
  const [formContaEntradaTag, setFormContaEntradaTag] = useState('')
  const [formObservacao, setFormObservacao] = useState('')
  const [formItens, setFormItens] = useState<PedidoVendaItem[]>([])
  const [expandedGradeIdx, setExpandedGradeIdx] = useState<number | null>(null)

  // State: parcelas para simulação sem desconto (padrão 1)
  const [formParcelasSemDesconto, setFormParcelasSemDesconto] = useState(1)


  const [formDesconto5xPercentual, setFormDesconto5xPercentual] = useState<number>(5)
  const [formDescontoVistaPercentual, setFormDescontoVistaPercentual] = useState<number>(10)
  const [formCondicaoSelecionada, setFormCondicaoSelecionada] = useState<'sem_desconto' | 'ate_5x' | 'a_vista'>('sem_desconto')

  // State: Múltiplos orçamentos dentro da mesma Proposta
  const [formOrcamentos, setFormOrcamentos] = useState<OrcamentoProposta[]>([])
  const [activeOrcIdx, setActiveOrcIdx] = useState<number>(0)
  const [formOrcamentoNome, setFormOrcamentoNome] = useState<string>('Orçamento 1')
  const [formOrcamentoId, setFormOrcamentoId] = useState<string>(() => crypto.randomUUID())

  // State: Autocomplete Cliente
  const [clienteBuscaTexto, setClienteBuscaTexto] = useState('')
  const [isClienteDropdownOpen, setIsClienteDropdownOpen] = useState(false)
  const clienteDropdownRef = useRef<HTMLDivElement>(null)

  // State: Modal Cadastro Rápido de Cliente
  const [isNovoClienteModalOpen, setIsNovoClienteModalOpen] = useState(false)
  const [novoClienteNome, setNovoClienteNome] = useState('')
  const [novoClienteDataNasc, setNovoClienteDataNasc] = useState('')
  const [novoClienteTelefone, setNovoClienteTelefone] = useState('')
  const [novoClienteCpf, setNovoClienteCpf] = useState('')
  const [novoClienteCidade, setNovoClienteCidade] = useState('')
  const [salvandoCliente, setSalvandoCliente] = useState(false)
  const [erroCliente, setErroCliente] = useState<string | null>(null)

  // Carregar dados
  const loadData = async () => {
    setLoading(true)
    try {
      const [p, prods, tbls, ctas, clisRes] = await Promise.all([
        listPedidosVenda(),
        listV2Products(),
        listPriceTables(),
        listContasBancarias(),
        fetchClients(null),
      ])
      setPedidos(p)
      setProdutosDisponiveis(prods.filter((pr) => pr.active))
      setTabelasPreco(tbls.filter((t) => t.active))
      setContasBancarias(ctas.filter((c) => c.ativo))
      if (clisRes.data) {
        setClientes(clisRes.data)
      }
    } finally {
      setLoading(false)
    }
  }

  const [isSyncing, setIsSyncing] = useState(false)
  const handleSincronizarNuvem = async () => {
    setIsSyncing(true)
    try {
      const res = await syncPedidosVendaComSupabase()
      await loadData()
      if (res.ok) {
        if (res.count > 0) {
          alert(`${res.count} pedido(s) sincronizados com a nuvem com sucesso!`)
        } else {
          alert('Todos os pedidos já estão sincronizados com a nuvem!')
        }
      } else if (res.error) {
        alert('Erro ao sincronizar: ' + res.error)
      }
    } finally {
      setIsSyncing(false)
    }
  }

  useEffect(() => {
    void loadData()
  }, [])

  // Resetar estado ao alternar entre o menu Propostas e o menu Pedidos de Venda
  useEffect(() => {
    setViewMode('lista')
    setVisualizandoPedido(null)
    setDrawerOrcIdx(0)
    setSelectedPropostaIds([])
    setFiltroStatus(isModoPropostas ? 'proposta' : 'todos')
  }, [isModoPropostas])

  // Fechar dropdown de cliente ao clicar fora
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        clienteDropdownRef.current &&
        !clienteDropdownRef.current.contains(event.target as Node)
      ) {
        setIsClienteDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // Tabela de Preço Ativa no formulário + produtos agrupados vinculados a ela
  const tabelaPrecoAtiva = useMemo(() => {
    if (tabelasPreco.length === 0) return null
    if (!formTabelaPrecoNome) {
      return (
        tabelasPreco.find((t) => t.is_default && t.active) ||
        tabelasPreco.find((t) => t.is_default) ||
        tabelasPreco[0] ||
        null
      )
    }
    return tabelasPreco.find((t) => t.name === formTabelaPrecoNome) || null
  }, [tabelasPreco, formTabelaPrecoNome])

  const groupedTableProducts = useMemo(() => {
    return groupPriceTableItemsByProduct(tabelaPrecoAtiva?.items || [])
  }, [tabelaPrecoAtiva])

  // Filtro de clientes para autocomplete
  const clientesFiltrados = useMemo(() => {
    if (!clienteBuscaTexto.trim()) return clientes.slice(0, 8)
    const termo = clienteBuscaTexto.toLowerCase().trim()
    return clientes
      .filter(
        (c) =>
          c.full_name.toLowerCase().includes(termo) ||
          (c.cpf && c.cpf.includes(termo)) ||
          (c.address_city && c.address_city.toLowerCase().includes(termo))
      )
      .slice(0, 10)
  }, [clientes, clienteBuscaTexto])

  // Separação por módulo: Propostas vs Pedidos de Venda
  const pedidosDoModo = useMemo(() => {
    return pedidos.filter((p) => {
      if (isModoPropostas) {
        return p.status === 'proposta' || (p.status === 'cancelado' && p.origem_cancelamento === 'proposta')
      }
      // Pedidos de venda: apenas pedidos confirmados (aprovado, faturado, entregue) ou pedidos cancelados
      return (
        p.status === 'aprovado' ||
        p.status === 'faturado' ||
        p.status === 'entregue' ||
        (p.status === 'cancelado' && p.origem_cancelamento !== 'proposta')
      )
    })
  }, [pedidos, isModoPropostas])

  // Filter and Search logic para a lista
  const pedidosFiltrados = useMemo(() => {
    return pedidosDoModo.filter((p) => {
      if (filtroStatus === 'todos') {
        if (p.status === 'cancelado') return false
      } else if (p.status !== filtroStatus) {
        return false
      }

      const refData = getDataReferenciaPedido(p)
      if (refData) {
        const anoPed = refData.slice(0, 4)
        const mesPed = refData.slice(5, 7)
        if (Number(anoPed) !== filtroAno) return false
        if (mesPed !== filtroMesNum) return false
      }

      if (busca.trim()) {
        const q = busca.toLowerCase()
        const matchNum = p.numero.toLowerCase().includes(q)
        const matchCli = p.cliente_nome.toLowerCase().includes(q)
        const matchCid = (p.cliente_cidade || '').toLowerCase().includes(q)
        const matchDoc = (p.cliente_documento || '').toLowerCase().includes(q)
        const matchObs = (p.observacao || '').toLowerCase().includes(q)
        if (!matchNum && !matchCli && !matchCid && !matchDoc && !matchObs) return false
      }

      return true
    })
  }, [pedidosDoModo, filtroStatus, filtroAno, filtroMesNum, busca])

  // Contagem para as abas
  const contagemAbas = useMemo(() => {
    const counts: Record<string, number> = {
      todos: 0,
      proposta: 0,
      aprovado: 0,
      faturado: 0,
      entregue: 0,
      cancelado: 0,
    }
    for (const p of pedidosDoModo) {
      const refData = getDataReferenciaPedido(p)
      if (refData) {
        const anoPed = refData.slice(0, 4)
        const mesPed = refData.slice(5, 7)
        if (Number(anoPed) !== filtroAno || mesPed !== filtroMesNum) continue
      }
      if (p.status !== 'cancelado') {
        counts.todos = (counts.todos || 0) + 1
      }
      if (counts[p.status] !== undefined) {
        counts[p.status] += 1
      }
    }
    return counts
  }, [pedidosDoModo, filtroAno, filtroMesNum])

  // Métricas de Indicadores (KPIs)
  const kpis = useMemo(() => {
    let orcadoValor = 0
    let orcadoCount = 0
    let totalOrcamentosCount = 0
    let confirmadasValor = 0
    let confirmadasCount = 0
    let canceladasPropostaCount = 0
    let aprovadoValor = 0
    let aprovadoCount = 0
    let faturadoValor = 0
    let faturadoCount = 0
    let entregueValor = 0
    let entregueCount = 0

    for (const p of pedidos) {
      const refData = getDataReferenciaPedido(p)
      if (refData) {
        const anoPed = refData.slice(0, 4)
        const mesPed = refData.slice(5, 7)
        if (Number(anoPed) !== filtroAno || mesPed !== filtroMesNum) continue
      }
      if (p.status === 'proposta') {
        orcadoValor += p.total
        orcadoCount++
        totalOrcamentosCount += getOrcamentosDaProposta(p).length
      } else if (p.status === 'aprovado') {
        aprovadoValor += p.total
        aprovadoCount++
        confirmadasValor += p.total
        confirmadasCount++
      } else if (p.status === 'faturado') {
        faturadoValor += p.total
        faturadoCount++
        confirmadasValor += p.total
        confirmadasCount++
      } else if (p.status === 'entregue') {
        entregueValor += p.total
        entregueCount++
        confirmadasValor += p.total
        confirmadasCount++
      } else if (p.status === 'cancelado' && p.origem_cancelamento === 'proposta') {
        canceladasPropostaCount++
      }
    }

    return {
      orcadoValor,
      orcadoCount,
      totalOrcamentosCount,
      confirmadasValor,
      confirmadasCount,
      canceladasPropostaCount,
      aprovadoValor,
      aprovadoCount,
      faturadoValor,
      faturadoCount,
      entregueValor,
      entregueCount,
      totalPedidosValor: aprovadoValor + faturadoValor + entregueValor,
      totalPedidosCount: aprovadoCount + faturadoCount + entregueCount,
    }
  }, [pedidos, filtroAno, filtroMesNum])

  // ──────────────────────────────────────────────────────────────────────────
  // COMPARAÇÃO: SELECIONAR ATÉ 5 PROPOSTAS DO MESMO CLIENTE OU ORÇAMENTOS INTERNOS
  // ──────────────────────────────────────────────────────────────────────────
  const handleToggleSelectProposta = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation()
    const ped = pedidos.find((p) => p.id === id)
    if (!ped) return

    setSelectedPropostaIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((item) => item !== id)
      }

      if (prev.length > 0) {
        const primeiroSelecionado = pedidos.find((p) => p.id === prev[0])
        const mesmoCliente =
          primeiroSelecionado &&
          (primeiroSelecionado.cliente_id && ped.cliente_id
            ? primeiroSelecionado.cliente_id === ped.cliente_id
            : primeiroSelecionado.cliente_nome.toLowerCase().trim() === ped.cliente_nome.toLowerCase().trim())

        if (!mesmoCliente) {
          alert(
            `Você pode selecionar até 5 propostas do mesmo cliente para comparar.\n\nCliente selecionado: ${primeiroSelecionado?.cliente_nome}\nTentativa: ${ped.cliente_nome}`
          )
          return prev
        }

        if (prev.length >= 5) {
          alert('Limite máximo de 5 propostas para comparação atingido.')
          return prev
        }
      }

      return [...prev, id]
    })
  }

  // Abrir modal de comparação entre propostas selecionadas na lista
  const handleOpenComparar = (idA?: string, idB?: string) => {
    setComparePropostaAlvo(null)
    setCompareOrcamentosPreview(undefined)
    if (idA) {
      setCompareAId(idA)
      setCompareBId(idB || (selectedPropostaIds.find((id) => id !== idA) ?? null))
    } else if (selectedPropostaIds.length >= 2) {
      setCompareAId(selectedPropostaIds[0])
      setCompareBId(selectedPropostaIds[1])
    } else if (selectedPropostaIds.length === 1) {
      setCompareAId(selectedPropostaIds[0])
      setCompareBId(null)
    } else {
      setCompareAId(null)
      setCompareBId(null)
    }
    setIsCompareModalOpen(true)
  }

  // Abrir modal de comparação dos orçamentos internos de uma Proposta específica
  const handleOpenCompararProposta = (proposta: PedidoVenda, e?: React.MouseEvent) => {
    if (e) e.stopPropagation()
    setCompareOrcamentosPreview(undefined)
    setComparePropostaAlvo(proposta)
    setIsCompareModalOpen(true)
  }

  // Helper para buscar preços da tabela de preços
  const getPrecosDoProduto = (prodId: string, tabelaNome?: string) => {
    const nomeTbl = tabelaNome || formTabelaPrecoNome
    const tbl = tabelasPreco.find((t) => t.name === nomeTbl) || tabelasPreco.find((t) => t.is_default) || tabelasPreco[0]
    const prod = produtosDisponiveis.find((p) => p.id === prodId)

    if (!prod) {
      return { precoFabrica: 0, precoVenda: 0, precoSugestao: 0 }
    }

    const itemTbl = tbl?.items?.find(
      (it) =>
        it.product_id === prod.id ||
        (prod.code_sku && it.sku && it.sku === prod.code_sku) ||
        (it.product_name.toLowerCase() === prod.name.toLowerCase() &&
          (it.grade || '') === (prod.grade || '') &&
          (it.product_line || '') === (prod.product_line || ''))
    )

    if (itemTbl) {
      const precoFabrica = Number(itemTbl.tabela_fabrica) || Number(prod.cost_price) || 0
      const precoVenda = Number(itemTbl.tabela_vendas_sul) || Number(prod.sale_price) || 0
      const precoSugestao = Number(itemTbl.sugestao_vendas) || precoVenda || Number(prod.sale_price) || 0
      return { precoFabrica, precoVenda, precoSugestao }
    }

    return {
      precoFabrica: Number(prod.cost_price) || 0,
      precoVenda: Number(prod.sale_price) || 0,
      precoSugestao: Number(prod.sale_price) || 0,
    }
  }

  const getEmptyItem = (): PedidoVendaItem => ({
    produto_id: '',
    produto_nome: '',
    quantidade: 0,
    preco_tabela: 0,
    preco_unitario: 0,
    preco_fabrica: 0,
    preco_venda_minimo: 0,
    desconto_percentual: 0,
    total: 0,
  })

  const getNomeTabelaPadrao = () => {
    const tabelaPadrao =
      tabelasPreco.find((t) => t.is_default && t.active) ||
      tabelasPreco.find((t) => t.is_default) ||
      tabelasPreco[0]
    return tabelaPadrao ? tabelaPadrao.name : 'Tabela Padrão Distribuidor'
  }

  const buildOrcamentoFromFormState = (id: string, nome: string): OrcamentoProposta => {
    const subtotalVal = formItens.reduce((acc, it) => acc + (it.quantidade || 0) * (it.preco_unitario || 0), 0)
    const desc5x = Math.max(0, Math.min(100, formDesconto5xPercentual))
    const descVista = Math.max(0, Math.min(100, formDescontoVistaPercentual))
    const tot5x = Math.round(subtotalVal * (1 - desc5x / 100) * 100) / 100
    const totVista = Math.round(subtotalVal * (1 - descVista / 100) * 100) / 100
    const totSemDesc = formItens.reduce((acc, it) => acc + (it.total || 0), 0)
    const totBase =
      formCondicaoSelecionada === 'ate_5x'
        ? tot5x
        : formCondicaoSelecionada === 'a_vista'
        ? totVista
        : totSemDesc
    const freteVal = Number(formFrete) || 0

    return {
      id,
      nome: nome.trim() || 'Orçamento 1',
      tabela_preco_nome: formTabelaPrecoNome,
      formaPagamento: formFormaPagamento,
      numeroParcelas: Math.max(1, Number(formNumeroParcelas) || 1),
      parcelasSemDesconto: formParcelasSemDesconto,
      frete: freteVal,
      observacao: formObservacao.trim() || null,
      subtotal: subtotalVal,
      descontoTotal: Math.max(0, subtotalVal - totBase),
      total: totBase + freteVal,
      desconto5xPercentual: formDesconto5xPercentual,
      total5x: tot5x + freteVal,
      descontoVistaPercentual: formDescontoVistaPercentual,
      totalVista: totVista + freteVal,
      condicaoSelecionada: formCondicaoSelecionada,
      itens: formItens,
    }
  }

  const loadOrcamentoIntoForm = (orc: OrcamentoProposta) => {
    setFormOrcamentoId(orc.id || crypto.randomUUID())
    setFormOrcamentoNome(orc.nome || 'Orçamento 1')
    setFormTabelaPrecoNome(orc.tabela_preco_nome || getNomeTabelaPadrao())
    setFormFormaPagamento(orc.formaPagamento || 'Boleto')
    setFormNumeroParcelas(Math.max(orc.numeroParcelas || 1, extrairParcelasDaForma(orc.formaPagamento || '')))
    setFormParcelasSemDesconto(orc.parcelasSemDesconto || 1)
    setFormFrete(orc.frete || 0)
    setFormObservacao(orc.observacao || '')
    setFormDesconto5xPercentual(orc.desconto5xPercentual ?? 5)
    setFormDescontoVistaPercentual(orc.descontoVistaPercentual ?? 10)
    setFormCondicaoSelecionada(orc.condicaoSelecionada ?? 'sem_desconto')

    const itensCarregados =
      orc.itens && orc.itens.length > 0
        ? orc.itens.map((it) => {
            const precos = getPrecosDoProduto(it.produto_id, orc.tabela_preco_nome)
            return {
              ...it,
              preco_fabrica: it.preco_fabrica ?? precos.precoFabrica,
              preco_venda_minimo: it.preco_venda_minimo ?? precos.precoVenda,
              preco_tabela: it.preco_tabela || precos.precoSugestao,
            }
          })
        : [getEmptyItem()]
    setFormItens(itensCarregados)
  }

  const syncActiveOrcamento = (baseList = formOrcamentos, idx = activeOrcIdx): OrcamentoProposta[] => {
    const snapshot = buildOrcamentoFromFormState(formOrcamentoId, formOrcamentoNome)
    if (baseList.length === 0) return [snapshot]
    return baseList.map((o, i) => (i === idx ? snapshot : o))
  }

  const handleSwitchOrcamento = (targetIdx: number) => {
    if (targetIdx === activeOrcIdx || targetIdx < 0 || targetIdx >= formOrcamentos.length) return
    const updated = syncActiveOrcamento()
    setFormOrcamentos(updated)
    setActiveOrcIdx(targetIdx)
    loadOrcamentoIntoForm(updated[targetIdx])
  }

  const handleAddOrcamento = () => {
    const updated = syncActiveOrcamento()
    const novoOrc: OrcamentoProposta = {
      id: crypto.randomUUID(),
      nome: `Orçamento ${updated.length + 1}`,
      tabela_preco_nome: getNomeTabelaPadrao(),
      formaPagamento: 'Boleto',
      numeroParcelas: 1,
      parcelasSemDesconto: 1,
      frete: 0,
      observacao: '',
      subtotal: 0,
      descontoTotal: 0,
      total: 0,
      desconto5xPercentual: 5,
      total5x: 0,
      descontoVistaPercentual: 10,
      totalVista: 0,
      condicaoSelecionada: 'sem_desconto',
      itens: [getEmptyItem()],
    }
    const next = [...updated, novoOrc]
    setFormOrcamentos(next)
    setActiveOrcIdx(next.length - 1)
    loadOrcamentoIntoForm(novoOrc)
  }

  const handleDuplicarOrcamentoAtual = () => {
    const updated = syncActiveOrcamento()
    const atual = updated[activeOrcIdx]
    const clone: OrcamentoProposta = {
      ...atual,
      id: crypto.randomUUID(),
      nome: `Orçamento ${updated.length + 1}`,
      itens: atual.itens.map((it) => ({ ...it })),
    }
    const next = [...updated, clone]
    setFormOrcamentos(next)
    setActiveOrcIdx(next.length - 1)
    loadOrcamentoIntoForm(clone)
  }

  const handleRemoveOrcamento = (idx: number) => {
    if (formOrcamentos.length <= 1) return
    const updated = syncActiveOrcamento()
    const next = updated.filter((_, i) => i !== idx)
    const nextIdx = Math.min(
      idx === activeOrcIdx ? Math.max(0, idx - 1) : idx < activeOrcIdx ? activeOrcIdx - 1 : activeOrcIdx,
      next.length - 1
    )
    setFormOrcamentos(next)
    setActiveOrcIdx(nextIdx)
    loadOrcamentoIntoForm(next[nextIdx])
  }

  const handleCompararOrcamentosNoForm = () => {
    const updated = syncActiveOrcamento()
    setFormOrcamentos(updated)
    setComparePropostaAlvo(null)
    setCompareOrcamentosPreview(updated)
    setIsCompareModalOpen(true)
  }

  // Iniciar formulário de nova proposta (sempre cria uma Proposta, tanto em Propostas quanto em Pedidos de Venda)
  const handleNovoPedido = () => {
    if (!isModoPropostas) {
      navigate('/v2/propostas?novo=1')
      return
    }
    setPedidoEdicao(null)
    setFormCanal('distribuicao')

    const nomeTabelaPadrao = getNomeTabelaPadrao()

    // Cliente
    setFormClienteId(undefined)
    setFormClienteNome('')
    setFormClienteDocumento('')
    setFormClienteCidade('')
    setClienteBuscaTexto('')

    // Datas e conta
    setFormDataEntrega(somarDias(dataHoje, 10))
    setFormDataEmissao(dataHoje)
    setFormNumeroManual('')
    setFormDataVencimento(dataHoje)
    setFormContaEntradaTag(contasBancarias[0]?.nome ? `#${contasBancarias[0].nome}` : '#Inter')

    const primeiroOrc: OrcamentoProposta = {
      id: crypto.randomUUID(),
      nome: 'Orçamento 1',
      tabela_preco_nome: nomeTabelaPadrao,
      formaPagamento: 'Boleto',
      numeroParcelas: 1,
      parcelasSemDesconto: 1,
      frete: 0,
      observacao: '',
      subtotal: 0,
      descontoTotal: 0,
      total: 0,
      desconto5xPercentual: 5,
      total5x: 0,
      descontoVistaPercentual: 10,
      totalVista: 0,
      condicaoSelecionada: 'sem_desconto',
      itens: [getEmptyItem()],
    }

    setFormOrcamentos([primeiroOrc])
    setActiveOrcIdx(0)
    loadOrcamentoIntoForm(primeiroOrc)
    setViewMode('formulario')
  }

  const handleNovoPedidoRef = useRef(handleNovoPedido)
  handleNovoPedidoRef.current = handleNovoPedido

  // Abrir formulário automaticamente quando vier de /v2/propostas?novo=1
  useEffect(() => {
    if (isModoPropostas && !loading && searchParams.get('novo') === '1') {
      handleNovoPedidoRef.current()
      setSearchParams({}, { replace: true })
    }
  }, [isModoPropostas, loading, searchParams, setSearchParams])

  // Iniciar edição de proposta ou pedido existente
  const handleEditarPedido = (pedido: PedidoVenda) => {
    setPedidoEdicao(pedido)
    setFormCanal(pedido.canal)
    setFormClienteId(pedido.cliente_id)
    setFormClienteNome(pedido.cliente_nome)
    setClienteBuscaTexto(pedido.cliente_nome)
    setFormClienteDocumento(pedido.cliente_documento || '')
    setFormClienteCidade(pedido.cliente_cidade || '')
    setFormDataEntrega(pedido.dataPrevistaEntrega || somarDias(dataHoje, 10))
    setFormDataEmissao(pedido.dataEmissao || dataHoje)
    setFormNumeroManual(pedido.numero || '')
    setFormDataVencimento(pedido.dataVencimento || pedido.dataEmissao || dataHoje)
    setFormContaEntradaTag(pedido.contaEntradaTag || '')

    const orcs = getOrcamentosDaProposta(pedido)
    const idxAprovado = pedido.orcamento_aprovado_id
      ? orcs.findIndex((o) => o.id === pedido.orcamento_aprovado_id)
      : 0
    const initialOrcIdx = idxAprovado >= 0 ? idxAprovado : 0
    setFormOrcamentos(orcs)
    setActiveOrcIdx(initialOrcIdx)
    loadOrcamentoIntoForm(orcs[initialOrcIdx])

    setVisualizandoPedido(null)
    setViewMode('formulario')
  }

  // ──────────────────────────────────────────────────────────────────────────
  // AÇÃO DUPLICAR COMO NOVA PROPOSTA
  // ──────────────────────────────────────────────────────────────────────────
  const handleDuplicarPedido = (original: PedidoVenda) => {
    setPedidoEdicao(null) // Cria como nova proposta
    setFormCanal(original.canal)
    setFormClienteId(original.cliente_id)
    setFormClienteNome(original.cliente_nome)
    setClienteBuscaTexto(original.cliente_nome)
    setFormClienteDocumento(original.cliente_documento || '')
    setFormClienteCidade(original.cliente_cidade || '')
    setFormDataEntrega(somarDias(dataHoje, 10))
    setFormDataEmissao(dataHoje)
    setFormNumeroManual('')
    setFormDataVencimento(dataHoje)
    setFormContaEntradaTag(original.contaEntradaTag || '')

    const orcsOriginais = getOrcamentosDaProposta(original).map((orc, idx) => ({
      ...orc,
      id: crypto.randomUUID(),
      nome: orc.nome || `Orçamento ${idx + 1}`,
      observacao:
        idx === 0
          ? orc.observacao
            ? `[Cópia de ${formatarNumeroVendaExibicao(original.numero)}] ${orc.observacao}`
            : `[Cópia de ${formatarNumeroVendaExibicao(original.numero)}]`
          : orc.observacao || '',
      itens: (orc.itens || []).map((it) => ({ ...it })),
    }))

    setFormOrcamentos(orcsOriginais)
    setActiveOrcIdx(0)
    loadOrcamentoIntoForm(orcsOriginais[0])

    setVisualizandoPedido(null)
    setViewMode('formulario')
  }

  // Abrir modal para confirmar data de aprovação ao converter Proposta em Pedido
  const handleConfirmarOrcamentoDaProposta = async (propostaId: string, orcamentoId: string) => {
    const proposta = pedidos.find((p) => p.id === propostaId)
    if (!proposta) return
    const orcs = getOrcamentosDaProposta(proposta)
    const orc = orcs.find((o) => o.id === orcamentoId) || orcs[0]
    setConfirmDataAprovacao(dataHoje)
    setConfirmModalData({
      proposta,
      orcamento: orc,
    })
  }

  // Abrir modal para confirmar data de aprovação (fluxo de lista, drawer ou comparação entre propostas)
  const handleAprovar = async (id: string, cancelIds?: string[]) => {
    const pedidoAprovado = pedidos.find((p) => p.id === id)
    if (!pedidoAprovado) return
    setConfirmDataAprovacao(dataHoje)
    setConfirmModalData({
      proposta: pedidoAprovado,
      cancelIds,
    })
  }

  const handleExecutarConfirmacaoProposta = async () => {
    if (!confirmModalData || !confirmDataAprovacao || confirmandoPedido) return
    setConfirmandoPedido(true)
    try {
      const { proposta, orcamento, cancelIds } = confirmModalData
      const res = await aprovarPedidoVenda(proposta.id, orcamento?.id, confirmDataAprovacao)
      if (res.ok) {
        if (cancelIds && cancelIds.length > 0) {
          for (const cancelId of cancelIds) {
            try {
              await cancelarPedidoVenda(cancelId)
            } catch (err) {
              console.error(`Erro ao cancelar proposta comparada ${cancelId}:`, err)
            }
          }
        }
        await loadData()
        setConfirmModalData(null)
        setIsCompareModalOpen(false)
        setComparePropostaAlvo(null)
        setVisualizandoPedido(null)
      } else {
        alert(res.erro)
      }
    } finally {
      setConfirmandoPedido(false)
    }
  }

  const handleFaturar = async (id: string) => {
    const gerarParcelado = confirm(
      'Deseja gerar parcelas no Financeiro?\n\nOK → Gerar parcelamento\nCancelar → Parcela única (padrão)'
    )

    if (!confirm('Confirma o recebimento desta venda?')) return

    const res = await faturarPedidoVenda(id)
    if (res.ok) {
      if (gerarParcelado && formParcelasSemDesconto > 1) {
        // TODO: chamar serviço de geração de parcelas quando implementado
        // await gerarParcelasFinanceiro(id, formParcelasSemDesconto)
        alert(`Recebido! ${formParcelasSemDesconto} parcelas serão geradas no Financeiro.`)
      }
      await loadData()
      if (visualizandoPedido && visualizandoPedido.id === id) {
        setVisualizandoPedido((prev) => (prev ? { ...prev, status: 'faturado' } : null))
      }
    } else {
      alert(res.erro)
    }
  }

  // ──────────────────────────────────────────────────────────────────────────
  // AÇÃO ENTREGAR: PREENCHER DATA E AGENDAR TAREFAS NO CRM PARA D+3 E D+10
  // ──────────────────────────────────────────────────────────────────────────
  const handleAbrirModalEntrega = (pedido: PedidoVenda) => {
    setPedidoParaEntrega(pedido)
    setDataEntregaEfetiva(hoje())
    setIsModalEntregaOpen(true)
  }

  const handleConfirmarEntrega = async () => {
    if (!pedidoParaEntrega) return
    if (!dataEntregaEfetiva) {
      alert('Por favor, informe a data da entrega.')
      return
    }

    setSalvandoEntrega(true)
    try {
      // 1. Atualizar status da venda para 'entregue' e salvar data de entrega
      const res = await entregarPedidoVenda(pedidoParaEntrega.id, dataEntregaEfetiva)
      if (!res.ok) {
        alert(res.erro)
        setSalvandoEntrega(false)
        return
      }

      // 2. Calcular datas D+3 e D+10 a partir da data de entrega
      const dataD3 = somarDias(dataEntregaEfetiva, 3)
      const dataD10 = somarDias(dataEntregaEfetiva, 10)
      const dataD3Iso = `${dataD3}T10:00:00.000Z`
      const dataD10Iso = `${dataD10}T10:00:00.000Z`

      // 3. Roteiro dos produtos conforme pedido
      const nomesProdutos =
        pedidoParaEntrega.itens && pedidoParaEntrega.itens.length > 0
          ? pedidoParaEntrega.itens
              .map((it) => `${it.produto_nome}${it.quantidade > 1 ? ` (${it.quantidade} un)` : ''}`)
              .join(', ')
          : 'Produtos do pedido'

      const currentUser = getCurrentV2User()
      const userName = currentUser?.full_name || currentUser?.username || 'Sistema V2'

      // 4. Localizar ou vincular cliente em bem_aviv_clients
      let clienteId = pedidoParaEntrega.cliente_id
      let clienteObj = clientes.find((c) => c.id === clienteId)

      if (!clienteObj) {
        const nomeBuscado = pedidoParaEntrega.cliente_nome.trim().toLowerCase()
        clienteObj = clientes.find((c) => c.full_name.trim().toLowerCase() === nomeBuscado)
        if (clienteObj) clienteId = clienteObj.id
      }

      if (!clienteObj && supabase) {
        try {
          const { data: found } = await supabase
            .from('bem_aviv_clients')
            .select('*')
            .ilike('full_name', `%${pedidoParaEntrega.cliente_nome.trim()}%`)
            .limit(1)
            .maybeSingle()
          if (found) {
            clienteObj = found as BemAvivClient
            clienteId = found.id
          }
        } catch {}
      }

      // Se ainda não existir no cadastro de clientes, criar para garantir o CRM
      if (!clienteObj) {
        const payloadNovoCli: any = {
          full_name: pedidoParaEntrega.cliente_nome.trim(),
          cpf: pedidoParaEntrega.cliente_documento?.trim() || '',
          address_city: pedidoParaEntrega.cliente_cidade?.trim() || null,
          company_id: activeCompanyId || null,
          client_status: 'CLIENTE - COLCHÃO/DIVERSOS',
          commercial_stage: 'FECHADO DEMAIS PRODUTOS',
          next_followup_at: dataD3Iso,
          next_followup_status: 'PENDENTE',
          next_followup_note: `RESUMO: Pós-venda D+3 (Benefícios)\nQuestionar quais os benefícios que sentiu no uso do produto: ${nomesProdutos} (Venda ${formatarNumeroVendaExibicao(pedidoParaEntrega.numero)})`,
        }
        const created = await createClient(payloadNovoCli)
        if (created.data) {
          clienteObj = created.data
          clienteId = created.data.id
        }
      }

      // 5. Se o cliente estiver cadastrado, registrar as tarefas no CRM
      if (clienteId && supabase) {
        const companyIdFinal = activeCompanyId || clienteObj?.company_id || null

        // 5.1 Atualizar o próximo retorno do cliente para D+3
        await supabase
          .from('bem_aviv_clients')
          .update({
            next_followup_at: dataD3Iso,
            next_followup_status: 'PENDENTE',
            next_followup_note: `RESUMO: Pós-venda D+3 (Benefícios do produto)\nQuestionar quais os benefícios que sentiu no uso do(s) produto(s): ${nomesProdutos} (Venda ${formatarNumeroVendaExibicao(pedidoParaEntrega.numero)})`,
          })
          .eq('id', clienteId)

        // 5.2 Inserir tarefa D+3 na tabela unificada de follow-ups
        await supabase.from('bem_aviv_client_followups').insert({
          company_id: companyIdFinal,
          client_id: clienteId,
          contacted_at: dataD3Iso,
          channel: 'AGENDAMENTO',
          result: 'PENDENTE|Pós-venda D+3: Benefícios do produto',
          notes: `Questionar quais os benefícios que sentiu no uso do produto ou dos produtos conforme pedido: ${nomesProdutos} (Venda ${formatarNumeroVendaExibicao(pedidoParaEntrega.numero)})`,
          created_by_name: userName,
        })

        // 5.3 Inserir tarefa D+10 na tabela unificada de follow-ups
        await supabase.from('bem_aviv_client_followups').insert({
          company_id: companyIdFinal,
          client_id: clienteId,
          contacted_at: dataD10Iso,
          channel: 'AGENDAMENTO',
          result: 'PENDENTE|Pós-venda D+10: Benefícios do produto',
          notes: `Questionar quais os benefícios que sentiu no uso do produto ou dos produtos após 10 dias de uso: ${nomesProdutos} (Venda ${formatarNumeroVendaExibicao(pedidoParaEntrega.numero)})`,
          created_by_name: userName,
        })
      }

      // 6. Atualizar bem_aviv_sales_orders se existir no Supabase
      if (supabase) {
        try {
          await supabase
            .from('bem_aviv_sales_orders')
            .update({
              status: 'ENTREGUE',
              delivered_at: dataEntregaEfetiva,
            })
            .or(`id.eq.${pedidoParaEntrega.id},document_number.eq.${pedidoParaEntrega.numero}`)
        } catch {}
      }

      // Recarregar dados e atualizar visualizador
      await loadData()
      if (visualizandoPedido && visualizandoPedido.id === pedidoParaEntrega.id) {
        setVisualizandoPedido((prev) =>
          prev ? { ...prev, status: 'entregue', dataEntrega: dataEntregaEfetiva } : null
        )
      }

      setIsModalEntregaOpen(false)
      setPedidoParaEntrega(null)
    } catch (err: any) {
      alert(`Erro ao registrar entrega e tarefas do CRM: ${err?.message || err}`)
    } finally {
      setSalvandoEntrega(false)
    }
  }

  const handleCancelar = async (id: string) => {
    const msg = isModoPropostas
      ? 'Deseja cancelar esta proposta?'
      : 'Deseja cancelar este pedido de venda?\n\nEle será estornado (estoque e financeiro em aberto) e voltará para o menu Propostas com todos os orçamentos preservados.'
    if (!confirm(msg)) return
    const res = await cancelarPedidoVenda(id)
    if (res.ok) {
      await loadData()
      setVisualizandoPedido(null)
      if (res.retornouParaProposta) {
        alert('Pedido cancelado! A proposta voltou para o menu Propostas com todos os orçamentos mantidos.')
      }
    } else {
      alert(res.erro)
    }
  }

  const handleReabrir = async (id: string) => {
    const msg = isModoPropostas
      ? 'Deseja reabrir esta proposta para negociação?'
      : 'Deseja reabrir este pedido como Proposta? Ele voltará para o menu Propostas.'
    if (!confirm(msg)) return
    const res = await voltarPedidoVendaStatus(id, 'proposta')
    if (res.ok) {
      await loadData()
      setVisualizandoPedido(null)
    } else {
      alert(res.erro)
    }
  }

  const handleExcluir = async (id: string) => {
    if (
      !confirm(
        'Tem certeza que deseja excluir definitivamente este pedido cancelado do sistema? Esta ação não pode ser desfeita.'
      )
    ) {
      return
    }
    const res = await excluirPedidoVenda(id)
    if (res.ok) {
      await loadData()
      if (visualizandoPedido && visualizandoPedido.id === id) {
        setVisualizandoPedido(null)
      }
      setSelectedPropostaIds((prev) => prev.filter((item) => item !== id))
    } else {
      alert(res.erro)
    }
  }

  // Manipulação de Cliente no Formulário
  const handleSelectCliente = (cliente: BemAvivClient) => {
    setFormClienteId(cliente.id)
    setFormClienteNome(cliente.full_name)
    setClienteBuscaTexto(cliente.full_name)
    setFormClienteDocumento(cliente.cpf || '')
    const cidadeFormatada = [cliente.address_city, cliente.address_state]
      .filter(Boolean)
      .join('/')
    setFormClienteCidade(cidadeFormatada)
    setIsClienteDropdownOpen(false)
  }

  const handleAbrirCadastroRapidoCliente = () => {
    setNovoClienteNome(clienteBuscaTexto.trim())
    setNovoClienteDataNasc('')
    setNovoClienteTelefone('')
    setNovoClienteCpf('')
    setNovoClienteCidade('')
    setErroCliente(null)
    setIsClienteDropdownOpen(false)
    setIsNovoClienteModalOpen(true)
  }

  const handleSalvarNovoClienteRapido = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!novoClienteNome.trim()) {
      setErroCliente('O nome do cliente é obrigatório.')
      return
    }

    setSalvandoCliente(true)
    setErroCliente(null)

    try {
      const payload: any = {
        full_name: novoClienteNome.trim(),
        birth_date: novoClienteDataNasc || null,
        phone_1: novoClienteTelefone.trim() || null,
        cpf: novoClienteCpf.trim() || '',
        address_city: novoClienteCidade.trim() || null,
        company_id: null,
      }

      const res = await createClient(payload)
      if (res.error) {
        setErroCliente(`Erro ao cadastrar cliente: ${res.error}`)
        return
      }

      if (res.data) {
        setClientes((prev) => [res.data!, ...prev])
        handleSelectCliente(res.data)
        setIsNovoClienteModalOpen(false)
      }
    } catch (err: any) {
      setErroCliente(err.message || 'Erro inesperado ao salvar cliente.')
    } finally {
      setSalvandoCliente(false)
    }
  }

  // Manipulação de Itens no Formulário (sempre vinculados à tabela selecionada)
  const applyTableItemToProposalItem = (
    current: PedidoVendaItem,
    tblItem: V2PriceTableItem,
    opcionalSelected: boolean,
    resetDiscount: boolean = false
  ): PedidoVendaItem => {
    const opcNome = tblItem.opcional || null
    const opcSug =
      Number(tblItem.sugestao_vendas_opcional) || Number(tblItem.valor_venda_opcional) || 0
    const opcFab = Number(tblItem.valor_fabrica_opcional) || 0
    const opcMin = Number(tblItem.valor_venda_opcional) || 0
    const useOpc = Boolean(opcionalSelected && opcNome && opcSug > 0)

    const baseFab = Number(tblItem.tabela_fabrica) || 0
    const baseMin = Number(tblItem.tabela_vendas_sul) || 0
    const baseSug = Number(tblItem.sugestao_vendas) || baseMin || 0

    const precoFabrica = baseFab + (useOpc ? opcFab : 0)
    const precoVendaMin = baseMin + (useOpc ? opcMin : 0)
    const precoTabela = baseSug + (useOpc ? opcSug : 0)

    const desc = resetDiscount ? 0 : current.desconto_percentual || 0
    const qtd = current.quantidade > 0 ? current.quantidade : 1
    const precoUnit = precoTabela
    const total = Math.max(0, qtd * precoUnit * (1 - desc / 100))

    const gradeLabel = formatGradeVariacaoLabel(tblItem.grade, tblItem.variacao)
    const baseDisplayName = gradeLabel
      ? `${tblItem.product_name} — ${gradeLabel}`
      : tblItem.product_name
    const displayName = useOpc && opcNome ? `${baseDisplayName} + ${opcNome}` : baseDisplayName

    return {
      ...current,
      produto_id: tblItem.product_id,
      variation_id: tblItem.variation_id || null,
      produto_nome: displayName,
      grade: tblItem.grade || null,
      variacao: tblItem.variacao || null,
      opcional_nome: opcNome,
      opcional_selecionado: useOpc,
      opcional_valor: useOpc ? opcSug : 0,
      opcional_fabrica: useOpc ? opcFab : 0,
      opcional_venda_minimo: useOpc ? opcMin : 0,
      quantidade: qtd,
      preco_tabela: precoTabela,
      preco_unitario: precoUnit,
      preco_fabrica: precoFabrica,
      preco_venda_minimo: precoVendaMin,
      desconto_percentual: desc,
      total: Math.round(total * 100) / 100,
    }
  }

  const handleAddItem = () => {
    setFormItens((prev) => [
      ...prev,
      {
        produto_id: '',
        variation_id: null,
        produto_nome: '',
        quantidade: 0,
        preco_tabela: 0,
        preco_unitario: 0,
        preco_fabrica: 0,
        preco_venda_minimo: 0,
        desconto_percentual: 0,
        total: 0,
      },
    ])
  }

  const handleRemoveItem = (index: number) => {
    if (formItens.length === 1) return
    setFormItens((prev) => prev.filter((_, idx) => idx !== index))
    if (expandedGradeIdx === index) setExpandedGradeIdx(null)
  }

  const handleSelectProductGroup = (index: number, group: GroupedTableProduct) => {
    const firstTblItem = group.items[0]
    if (!firstTblItem) return

    setFormItens((prev) =>
      prev.map((it, idx) =>
        idx === index ? applyTableItemToProposalItem(it, firstTblItem, false, true) : it
      )
    )

    const needsConfigurator =
      group.items.length > 1 ||
      group.hasOpcional ||
      Boolean(firstTblItem.grade) ||
      Boolean(firstTblItem.variacao)
    setExpandedGradeIdx(needsConfigurator ? index : null)
  }

  const handleSelectGradeForItem = (index: number, tblItem: V2PriceTableItem) => {
    setFormItens((prev) =>
      prev.map((it, idx) => {
        if (idx !== index) return it
        return applyTableItemToProposalItem(it, tblItem, Boolean(it.opcional_selecionado), false)
      })
    )
  }

  const handleToggleOpcionalForItem = (
    index: number,
    tblItem: V2PriceTableItem,
    checked: boolean
  ) => {
    setFormItens((prev) =>
      prev.map((it, idx) => {
        if (idx !== index) return it
        return applyTableItemToProposalItem(it, tblItem, checked, false)
      })
    )
  }

  const handleChangeTabelaPreco = (novaTabelaNome: string) => {
    setFormTabelaPrecoNome(novaTabelaNome)
    const novaTbl = tabelasPreco.find((t) => t.name === novaTabelaNome) || null
    setFormItens((prev) =>
      prev.map((it) => {
        if (!it.produto_id) return it
        const matchedTblItem = novaTbl?.items?.find(
          (ti) =>
            (it.variation_id && ti.variation_id === it.variation_id && ti.product_id === it.produto_id) ||
            (ti.product_id === it.produto_id &&
              (ti.grade || '') === (it.grade || '') &&
              (ti.variacao || '') === (it.variacao || '')) ||
            ti.product_id === it.produto_id
        )
        if (matchedTblItem) {
          return applyTableItemToProposalItem(
            it,
            matchedTblItem,
            Boolean(it.opcional_selecionado),
            false
          )
        }
        const { precoFabrica, precoVenda, precoSugestao } = getPrecosDoProduto(
          it.produto_id,
          novaTabelaNome
        )
        const precoUnit = precoSugestao || precoVenda || it.preco_unitario
        const qtd = it.quantidade || 0
        const desc = it.desconto_percentual || 0
        const total = Math.max(0, qtd * precoUnit * (1 - desc / 100))

        return {
          ...it,
          preco_tabela: precoSugestao,
          preco_unitario: precoUnit,
          preco_fabrica: precoFabrica,
          preco_venda_minimo: precoVenda,
          total: Math.round(total * 100) / 100,
        }
      })
    )
  }

  const handleItemChange = (
    index: number,
    field: 'quantidade' | 'preco_unitario' | 'desconto_percentual',
    value: number
  ) => {
    setFormItens((prev) =>
      prev.map((it, idx) => {
        if (idx !== index) return it
        const atual = { ...it, [field]: value }
        const qtd = atual.quantidade || 0
        const preco = atual.preco_unitario || 0
        const desc = atual.desconto_percentual || 0
        const totalItem = Math.max(0, qtd * preco * (1 - desc / 100))
        return {
          ...atual,
          total: Math.round(totalItem * 100) / 100,
        }
      })
    )
  }

  // Totais do Formulário
  const subtotalForm = useMemo(() => {
    return formItens.reduce((acc, it) => acc + (it.quantidade || 0) * (it.preco_unitario || 0), 0)
  }, [formItens])

  const totalSemDesconto = subtotalForm

  const totalAte5x = useMemo(() => {
    const desc = Math.max(0, Math.min(100, formDesconto5xPercentual))
    return Math.round(totalSemDesconto * (1 - desc / 100) * 100) / 100
  }, [totalSemDesconto, formDesconto5xPercentual])

  const totalVista = useMemo(() => {
    const desc = Math.max(0, Math.min(100, formDescontoVistaPercentual))
    return Math.round(totalSemDesconto * (1 - desc / 100) * 100) / 100
  }, [totalSemDesconto, formDescontoVistaPercentual])

  const totalForm = useMemo(() => {
    if (formCondicaoSelecionada === 'ate_5x') return totalAte5x
    if (formCondicaoSelecionada === 'a_vista') return totalVista
    return formItens.reduce((acc, it) => acc + (it.total || 0), 0)
  }, [formCondicaoSelecionada, totalAte5x, totalVista, formItens])

  const formTotalComFrete = totalForm + formFrete
  const descontoTotalForm = Math.max(0, subtotalForm - totalForm)

  // Salvar Formulário:
  // - Inclusão (novo) ou edição de Proposta: salva sempre como 'proposta' com todos os orçamentos
  // - Edição de Pedido já confirmado: preserva o status atual do pedido
  const handleSalvarVenda = async (statusOverride?: StatusVenda) => {
    if (!formClienteNome.trim()) {
      alert('Por favor, informe ou selecione o cliente.')
      return
    }

    const isEditingConfirmedOrder = Boolean(pedidoEdicao && pedidoEdicao.status !== 'proposta')
    const statusFinal: StatusVenda = statusOverride || (isEditingConfirmedOrder ? pedidoEdicao!.status : 'proposta')

    const orcsAtualizados = syncActiveOrcamento().map((orc, idx) => ({
      ...orc,
      nome: orc.nome?.trim() || `Orçamento ${idx + 1}`,
      itens: (orc.itens || []).filter((it) => it.produto_id && it.produto_nome && Number(it.quantidade) > 0),
    }))

    // Validar que nenhum orçamento tem produto selecionado com quantidade <= 0
    const rawOrcs = syncActiveOrcamento()
    for (let i = 0; i < rawOrcs.length; i++) {
      const o = rawOrcs[i]
      const temItemSemQtd = (o.itens || []).some(
        (it) => it.produto_id && (!it.quantidade || Number(it.quantidade) <= 0)
      )
      if (temItemSemQtd) {
        alert(`No "${o.nome || `Orçamento ${i + 1}`}", informe a quantidade de todos os produtos selecionados antes de salvar.`)
        return
      }
      const validos = (o.itens || []).filter((it) => it.produto_id && it.produto_nome && Number(it.quantidade) > 0)
      if (validos.length === 0) {
        alert(`Adicione pelo menos um produto com quantidade preenchida em "${o.nome || `Orçamento ${i + 1}`}".`)
        return
      }
    }

    const orcPrincipal =
      (isEditingConfirmedOrder && pedidoEdicao?.orcamento_aprovado_id
        ? orcsAtualizados.find((o) => o.id === pedidoEdicao.orcamento_aprovado_id)
        : undefined) || orcsAtualizados[0]
    const numeroGerado = formNumeroManual.trim()
      ? (formNumeroManual.trim().startsWith('#') ? formNumeroManual.trim() : `#${formNumeroManual.trim()}`)
      : (pedidoEdicao ? pedidoEdicao.numero : gerarNumeroVenda(pedidos, formDataEmissao || dataHoje))

    const payload: Omit<PedidoVenda, 'id' | 'created_at' | 'updated_at'> & { id?: string } = {
      id: pedidoEdicao ? pedidoEdicao.id : undefined,
      numero: numeroGerado,
      canal: formCanal,
      status: statusFinal,
      cliente_id: formClienteId,
      cliente_nome: formClienteNome.trim(),
      cliente_documento: formClienteDocumento.trim() || undefined,
      cliente_cidade: formClienteCidade.trim() || undefined,
      tabela_preco_nome: orcPrincipal.tabela_preco_nome || formTabelaPrecoNome,
      dataEmissao: formDataEmissao,
      dataAprovacao: isEditingConfirmedOrder ? (pedidoEdicao?.dataAprovacao ?? null) : null,
      dataPrevistaEntrega: formDataEntrega || null,
      dataVencimento: formDataVencimento || null,
      formaPagamento: orcPrincipal.formaPagamento || formFormaPagamento,
      numeroParcelas: Math.max(1, Number(orcPrincipal.numeroParcelas) || 1),
      contaEntradaTag: formContaEntradaTag,
      frete: orcPrincipal.frete ?? formFrete,
      observacao: orcPrincipal.observacao ?? (formObservacao.trim() || null),
      subtotal: orcPrincipal.subtotal,
      descontoTotal: orcPrincipal.descontoTotal,
      total: orcPrincipal.total,
      desconto5xPercentual: orcPrincipal.desconto5xPercentual,
      total5x: orcPrincipal.total5x,
      descontoVistaPercentual: orcPrincipal.descontoVistaPercentual,
      totalVista: orcPrincipal.totalVista,
      condicaoSelecionada: orcPrincipal.condicaoSelecionada,
      orcamentos: orcsAtualizados,
      orcamento_aprovado_id: pedidoEdicao?.orcamento_aprovado_id ?? null,
      origem_cancelamento: pedidoEdicao?.origem_cancelamento ?? null,
      itens: orcPrincipal.itens,
    }

    if (pedidoEdicao) {
      await updatePedidoVenda({
        ...payload,
        id: pedidoEdicao.id,
        created_at: pedidoEdicao.created_at,
        updated_at: new Date().toISOString(),
      })
    } else {
      await savePedidoVenda(payload)
    }

    // Sincronizar com CRM (atualizar last_contact_at e criar registro em bem_aviv_client_followups)
    try {
      const nowIso = new Date().toISOString()
      const v2User = getCurrentV2User()
      const companyIdFinal = activeCompanyId || '10000000-0000-4000-8000-000000000001'
      const userIdFinal = v2User?.id || v2User?.username || 'v2_user'
      const userName = v2User?.full_name || v2User?.username || 'V2 Usuário'

      let targetClientId = formClienteId
      if (!targetClientId && formClienteNome.trim()) {
        const found = clientes.find(
          (c) => c.full_name?.toLowerCase().trim() === formClienteNome.toLowerCase().trim()
        )
        if (found) targetClientId = found.id
      }

      if (targetClientId && supabase) {
        await supabase
          .from('bem_aviv_clients')
          .update({ last_contact_at: nowIso })
          .eq('id', targetClientId)

        const tipoDesc = statusFinal === 'proposta' ? 'Proposta' : 'Pedido de Venda'
        const qtdOrcsTxt = orcsAtualizados.length > 1 ? ` (${orcsAtualizados.length} orçamentos)` : ''
        await supabase.from('bem_aviv_client_followups').insert({
          user_id: userIdFinal,
          company_id: companyIdFinal,
          created_by_name: userName,
          client_id: targetClientId,
          contacted_at: formDataEmissao ? `${formDataEmissao}T12:00:00.000Z` : nowIso,
          channel: statusFinal === 'proposta' ? 'PROPOSTA' : 'VENDA',
          result: `${tipoDesc} ${numeroGerado}${qtdOrcsTxt} - ${formatarMoeda(orcPrincipal.total)} (${statusFinal.toUpperCase()})`,
          notes: (orcPrincipal.observacao || '').trim() || null,
        })
      }
    } catch (crmErr) {
      console.warn('Erro ao sincronizar venda com CRM:', crmErr)
    }

    await loadData()
    setViewMode('lista')
    if (statusFinal === 'proposta' && !isModoPropostas) {
      navigate('/v2/propostas')
    }
  }

  // Status Badge Helper
  const renderStatusBadge = (status: StatusVenda) => {
    switch (status) {
      case 'proposta':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-700 border border-amber-200">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
            Orçamento / Proposta
          </span>
        )
      case 'aprovado':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-700 border border-blue-200">
            <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
            Aprovado
          </span>
        )
      case 'faturado':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-purple-50 px-2.5 py-1 text-xs font-bold text-purple-700 border border-purple-200">
            <span className="h-1.5 w-1.5 rounded-full bg-purple-500" />
            Recebido
          </span>
        )
      case 'entregue':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 border border-emerald-200">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Entregue
          </span>
        )
      case 'cancelado':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-700 border border-rose-200">
            <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
            Cancelado
          </span>
        )
      default:
        return null
    }
  }

  // ──────────────────────────────────────────────────────────────────────────
  // TELA 1: FORMULÁRIO DE PROPOSTA (COM MÚLTIPLOS ORÇAMENTOS) / EDIÇÃO
  // ──────────────────────────────────────────────────────────────────────────
  if (viewMode === 'formulario') {
    const isEditingConfirmedOrder = Boolean(pedidoEdicao && pedidoEdicao.status !== 'proposta')
    const orcsLivePreview = syncActiveOrcamento()

    return (
      <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 py-4 sm:py-8 space-y-6 animate-in fade-in duration-200 font-sans">
        {/* Voltar */}
        <div>
          <button
            type="button"
            onClick={() => setViewMode('lista')}
            className="inline-flex items-center gap-1.5 text-sm font-bold text-sky-700 hover:text-sky-900 transition-colors cursor-pointer"
          >
            ← Voltar para a lista de {isModoPropostas ? 'propostas' : 'pedidos de venda'}
          </button>
        </div>

        {/* Título e Ações Superiores */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
              {pedidoEdicao
                ? isEditingConfirmedOrder
                  ? `Editar Pedido ${formatarNumeroVendaExibicao(pedidoEdicao.numero)}`
                  : `Editar Proposta ${formatarNumeroVendaExibicao(pedidoEdicao.numero)}`
                : 'Nova Proposta Comercial'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              {isEditingConfirmedOrder
                ? 'Atualize os dados do pedido de venda confirmado.'
                : 'Inclua 1 ou mais orçamentos nesta proposta para comparar opções sem poluir a lista. Quando confirmada, ela vai para Pedidos de Venda.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isEditingConfirmedOrder && orcsLivePreview.length >= 2 && (
              <button
                type="button"
                onClick={handleCompararOrcamentosNoForm}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-indigo-700 shadow-xs hover:bg-indigo-100 active:scale-95 transition-all cursor-pointer"
              >
                <Scale size={15} />
                Comparar Orçamentos ({orcsLivePreview.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleSalvarVenda()}
              className="flex-1 sm:flex-none rounded-xl bg-[#0D6BAF] px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-white shadow-xs hover:bg-[#095287] active:scale-95 transition-all text-center cursor-pointer"
            >
              {isEditingConfirmedOrder ? 'Salvar Alterações do Pedido' : 'Salvar Proposta'}
            </button>
          </div>
        </div>

        {/* Barra de Múltiplos Orçamentos dentro da Proposta */}
        {!isEditingConfirmedOrder && (
          <div className="rounded-2xl border border-indigo-200/80 bg-gradient-to-r from-indigo-50/70 via-white to-sky-50/60 p-4 shadow-xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white text-xs font-black">
                  {orcsLivePreview.length}
                </span>
                <div>
                  <h2 className="text-xs sm:text-sm font-extrabold text-slate-900 uppercase tracking-wide">
                    Orçamentos desta Proposta
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Adicione quantas opções desejar para o cliente comparar antes de confirmar o pedido.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleAddOrcamento}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white shadow-xs hover:bg-indigo-700 active:scale-95 transition cursor-pointer"
                >
                  <Plus size={14} /> Novo Orçamento
                </button>
                <button
                  type="button"
                  onClick={handleDuplicarOrcamentoAtual}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-50 active:scale-95 transition cursor-pointer"
                  title="Criar uma nova opção copiando os itens e condições deste orçamento"
                >
                  <Copy size={14} /> Duplicar Opção
                </button>
                {orcsLivePreview.length >= 2 && (
                  <button
                    type="button"
                    onClick={handleCompararOrcamentosNoForm}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100 active:scale-95 transition cursor-pointer"
                  >
                    <Scale size={14} /> Comparar ({orcsLivePreview.length})
                  </button>
                )}
              </div>
            </div>

            {/* Abas dos Orçamentos */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {orcsLivePreview.map((orc, idx) => {
                const isAtivo = idx === activeOrcIdx
                const displayTotal = isAtivo ? formTotalComFrete : orc.total
                const displayNome = isAtivo ? (formOrcamentoNome || `Orçamento ${idx + 1}`) : (orc.nome || `Orçamento ${idx + 1}`)
                return (
                  <div
                    key={orc.id}
                    className={`group inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-all ${
                      isAtivo
                        ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSwitchOrcamento(idx)}
                      className="flex items-center gap-2 cursor-pointer text-left"
                    >
                      <span>{displayNome}</span>
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-black tabular-nums ${
                          isAtivo ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {formatarMoeda(displayTotal)}
                      </span>
                    </button>
                    {orcsLivePreview.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveOrcamento(idx)}
                        title={`Remover ${displayNome}`}
                        className={`ml-1 rounded-md p-0.5 transition cursor-pointer ${
                          isAtivo
                            ? 'text-white/80 hover:bg-white/20 hover:text-white'
                            : 'text-slate-400 hover:bg-rose-50 hover:text-rose-600'
                        }`}
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>

            {/* Nome editável do orçamento ativo */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1 border-t border-indigo-100/80">
              <label className="text-[11px] font-bold uppercase text-indigo-800 shrink-0">
                Nome / Rótulo deste Orçamento:
              </label>
              <input
                type="text"
                value={formOrcamentoNome}
                onChange={(e) => setFormOrcamentoNome(e.target.value)}
                placeholder={`Ex: Orçamento ${activeOrcIdx + 1} (Casal / Queen / Kit Completo)`}
                className="w-full sm:max-w-sm rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
              />
            </div>
          </div>
        )}

        {/* Grid de Edição Principal */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            {/* Card 1: Cliente e Canal Comercial */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <User size={18} className="text-sky-600" />
                  <h3 className="text-xs sm:text-sm font-bold text-slate-900 uppercase">
                    1. Dados da Proposta, Data e Cliente
                  </h3>
                </div>

                <button
                  type="button"
                  onClick={handleAbrirCadastroRapidoCliente}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-700 hover:text-sky-900 bg-sky-50 hover:bg-sky-100 px-3 py-1.5 rounded-lg transition cursor-pointer"
                >
                  <UserPlus size={14} /> + Cadastrar Novo Cliente
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                {/* Data da Proposta / Emissão (Retroativo para pedidos antigos) */}
                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase text-slate-500 flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-sky-800 font-extrabold">
                      <Calendar size={13} className="text-sky-600" />
                      Data da Proposta *
                    </span>
                    <span className="text-[10px] text-sky-700 font-semibold bg-sky-50 px-1.5 py-0.5 rounded">
                      Permite retroativa
                    </span>
                  </label>
                  <input
                    type="date"
                    value={formDataEmissao}
                    onChange={(e) => {
                      const newDate = e.target.value
                      setFormDataEmissao(newDate)
                      if (newDate) {
                        setFormDataVencimento(newDate)
                      }
                    }}
                    className="w-full rounded-xl border-2 border-sky-300 bg-white px-3.5 py-2.5 text-sm font-bold text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100 cursor-pointer shadow-2xs"
                  />
                </div>

                {/* Número do Pedido / Legado (Opcional) */}
                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase text-slate-500 flex items-center justify-between">
                    <span>Nº da Proposta / Pedido</span>
                    <span className="text-[10px] text-slate-400 font-normal">
                      (Vazio = auto)
                    </span>
                  </label>
                  <input
                    type="text"
                    value={formNumeroManual}
                    onChange={(e) => setFormNumeroManual(e.target.value)}
                    placeholder={pedidoEdicao ? pedidoEdicao.numero : `Ex: ${gerarNumeroVenda(pedidos, formDataEmissao || dataHoje)}`}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-sky-500 focus:bg-white focus:ring-2 focus:ring-sky-100"
                  />
                </div>

                {/* Canal de Venda */}
                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase text-slate-500">Canal de Venda</label>
                  <select
                    value={formCanal}
                    onChange={(e) => setFormCanal(e.target.value as CanalVenda)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100 cursor-pointer"
                  >
                    <option value="distribuicao">Distribuição</option>
                    <option value="representacao">Representação</option>
                  </select>
                </div>

                {/* Autocomplete de Cliente */}
                <div className="sm:col-span-2 space-y-1 relative" ref={clienteDropdownRef}>
                  <label className="text-xs font-bold uppercase text-slate-500 flex items-center justify-between">
                    <span>Nome do Cliente *</span>
                    {formClienteId && (
                      <span className="text-[10px] text-emerald-600 font-bold bg-emerald-50 px-1.5 py-0.5 rounded">
                        ✓ Cliente Cadastrado
                      </span>
                    )}
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={clienteBuscaTexto}
                      onChange={(e) => {
                        setClienteBuscaTexto(e.target.value)
                        setFormClienteNome(e.target.value)
                        setFormClienteId(undefined)
                        setIsClienteDropdownOpen(true)
                      }}
                      onFocus={() => setIsClienteDropdownOpen(true)}
                      placeholder="Digite o nome do cliente para pesquisar..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/50 pl-3.5 pr-8 py-2.5 text-sm font-medium text-slate-800 outline-none focus:border-sky-500 focus:bg-white focus:ring-2 focus:ring-sky-100"
                    />
                    <Search
                      size={16}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                    />
                  </div>

                  {isClienteDropdownOpen && (
                    <div className="absolute top-full left-0 right-0 mt-1 z-30 max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl py-1 divide-y divide-slate-100">
                      {clientesFiltrados.length > 0 ? (
                        clientesFiltrados.map((cli) => (
                          <button
                            key={cli.id}
                            type="button"
                            onClick={() => handleSelectCliente(cli)}
                            className="w-full text-left px-3.5 py-2.5 hover:bg-sky-50/80 transition flex items-center justify-between cursor-pointer"
                          >
                            <div>
                              <p className="text-xs font-bold text-slate-900">{cli.full_name}</p>
                              <div className="flex items-center gap-2 mt-0.5 text-[10px] text-slate-500">
                                {cli.cpf && <span>CPF: {cli.cpf}</span>}
                                {cli.address_city && (
                                  <span>
                                    • {cli.address_city}
                                    {cli.address_state ? `/${cli.address_state}` : ''}
                                  </span>
                                )}
                              </div>
                            </div>
                            <span className="text-[10px] font-bold text-sky-600 bg-sky-50 px-2 py-1 rounded-md">
                              Selecionar
                            </span>
                          </button>
                        ))
                      ) : (
                        <div className="px-4 py-3 text-center">
                          <p className="text-xs text-slate-500 font-medium">Nenhum cliente encontrado com este nome.</p>
                          <button
                            type="button"
                            onClick={handleAbrirCadastroRapidoCliente}
                            className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold text-sky-700 bg-sky-50 hover:bg-sky-100 px-3 py-1.5 rounded-lg transition cursor-pointer"
                          >
                            <UserPlus size={14} /> Cadastrar "{clienteBuscaTexto}" agora
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* CPF / CNPJ */}
                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase text-slate-500">CPF / CNPJ</label>
                  <input
                    type="text"
                    value={formClienteDocumento}
                    onChange={(e) => setFormClienteDocumento(e.target.value)}
                    placeholder="000.000.000-00"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-800 outline-none focus:border-sky-500 focus:bg-white focus:ring-2 focus:ring-sky-100"
                  />
                </div>

                {/* Cidade / UF */}
                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase text-slate-500">Cidade / UF</label>
                  <input
                    type="text"
                    value={formClienteCidade}
                    onChange={(e) => setFormClienteCidade(e.target.value)}
                    placeholder="Ex: Chapecó/SC"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-800 outline-none focus:border-sky-500 focus:bg-white focus:ring-2 focus:ring-sky-100"
                  />
                </div>

                {/* Tabela de Preço com identificação da tabela padrão */}
                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase text-slate-500 flex items-center justify-between gap-1">
                    <span className="truncate">
                      {!isEditingConfirmedOrder && formOrcamentoNome
                        ? `Tabela (${formOrcamentoNome})`
                        : 'Tabela de Preço'}
                    </span>
                    {tabelaPrecoAtiva?.is_default && (
                      <span className="text-[10px] text-purple-600 font-bold bg-purple-50 px-1.5 py-0.5 rounded shrink-0">
                        ★ Padrão
                      </span>
                    )}
                  </label>
                  <select
                    value={formTabelaPrecoNome}
                    onChange={(e) => handleChangeTabelaPreco(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100 cursor-pointer"
                  >
                    {tabelasPreco.map((t) => (
                      <option key={t.id} value={t.name}>
                        {t.is_default ? '⭐ ' : ''}{t.name}{t.is_default ? ' (Padrão)' : ''}
                      </option>
                    ))}
                    {tabelasPreco.length === 0 && (
                      <option value="Tabela Padrão">Tabela Padrão</option>
                    )}
                  </select>
                </div>
              </div>
            </div>

            {/* Card 2: Produtos e Itens com Busca Autocomplete (Imagens 04 & 05) */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <ShoppingBag size={18} className="text-indigo-600" />
                  <h3 className="text-xs sm:text-sm font-bold text-slate-900 uppercase">
                    2. Produtos e Itens da Proposta
                  </h3>
                </div>
              </div>

              <div className="space-y-4">
                {formItens.map((item, idx) => {
                  const precoRef = item.preco_unitario || item.preco_tabela || 0
                  const precoVendaMin = item.preco_venda_minimo || 0
                  const maxDescontoValor = Math.max(0, precoRef - precoVendaMin)
                  const maxDescontoPerc = precoRef > 0 ? (maxDescontoValor / precoRef) * 100 : 0
                  const precoEfetivoUnitario = precoRef * (1 - (item.desconto_percentual || 0) / 100)
                  const isAbaixoTabelaVenda = precoVendaMin > 0 && precoEfetivoUnitario < precoVendaMin - 0.01

                  return (
                    <div
                      key={idx}
                      className={`p-4 rounded-2xl border transition-all space-y-3 ${
                        isAbaixoTabelaVenda
                          ? 'border-amber-300 bg-amber-50/30 ring-1 ring-amber-200'
                          : 'border-slate-200/90 bg-slate-50/40'
                      }`}
                    >
                      {/* Estrutura Responsiva dos Campos do Item */}
                      <div className="space-y-3">
                        {/* LINHA 1 (Todas as telas): Produto vinculado à Tabela de Preço selecionada */}
                        <div className="w-full space-y-2.5">
                          <ProdutoSearchInput
                            item={item}
                            index={idx}
                            tabelaPrecoAtiva={tabelaPrecoAtiva}
                            onSelectProductGroup={handleSelectProductGroup}
                          />

                          {/* Seletor interativo de Grade + Opcional (semelhante à Imagem 2) */}
                          {item.produto_id &&
                            (() => {
                              const matchedGroup = groupedTableProducts.find(
                                (g) =>
                                  g.productId === item.produto_id ||
                                  g.items.some((gi) => gi.product_id === item.produto_id)
                              )
                              if (!matchedGroup) return null

                              const selectedTblItem =
                                matchedGroup.items.find(
                                  (gi) =>
                                    (item.variation_id && gi.variation_id === item.variation_id) ||
                                    ((gi.grade || '') === (item.grade || '') &&
                                      (gi.variacao || '') === (item.variacao || ''))
                                ) || matchedGroup.items[0]

                              const hasGradeOrOpcional =
                                matchedGroup.items.length > 1 ||
                                matchedGroup.hasOpcional ||
                                Boolean(selectedTblItem?.grade) ||
                                Boolean(selectedTblItem?.variacao)

                              if (!hasGradeOrOpcional || !selectedTblItem) return null

                              const isGradeOpen = expandedGradeIdx === idx
                              const selectedLabel = formatGradeVariacaoLabel(
                                selectedTblItem.grade,
                                selectedTblItem.variacao
                              )

                              return (
                                <div className="space-y-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-indigo-50/60 border border-indigo-200/80 px-3 py-2 text-xs">
                                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                      <span className="font-bold text-indigo-900">Grade:</span>
                                      <span className="px-2 py-0.5 rounded-md bg-white border border-indigo-200 font-bold text-slate-800">
                                        {selectedLabel || 'Padrão'}
                                      </span>
                                      {item.opcional_selecionado && item.opcional_nome && (
                                        <span className="px-2 py-0.5 rounded-md bg-emerald-100 border border-emerald-300 font-bold text-emerald-900">
                                          + {item.opcional_nome} (+{formatarMoeda(item.opcional_valor || 0)})
                                        </span>
                                      )}
                                      {!item.opcional_selecionado &&
                                        selectedTblItem.opcional &&
                                        (Number(selectedTblItem.sugestao_vendas_opcional) ||
                                          Number(selectedTblItem.valor_venda_opcional) ||
                                          0) > 0 && (
                                          <span className="text-[11px] font-medium text-slate-500">
                                            (Opcional disponível)
                                          </span>
                                        )}
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setExpandedGradeIdx(isGradeOpen ? null : idx)}
                                      className="!w-auto px-2.5 py-1 rounded-lg bg-white border border-indigo-200 text-indigo-700 hover:bg-indigo-100 font-bold text-[11px] transition cursor-pointer"
                                    >
                                      {isGradeOpen ? 'Fechar Grade' : 'Selecionar Grade / Opcional'}
                                    </button>
                                  </div>

                                  {isGradeOpen && (
                                    <GradeOpcionalConfigurator
                                      group={matchedGroup}
                                      selectedItem={selectedTblItem}
                                      opcionalSelected={Boolean(item.opcional_selecionado)}
                                      onSelectGradeItem={(tblIt) =>
                                        handleSelectGradeForItem(idx, tblIt)
                                      }
                                      onToggleOpcional={(checked) =>
                                        handleToggleOpcionalForItem(idx, selectedTblItem, checked)
                                      }
                                      formatMoney={formatarMoeda}
                                    />
                                  )}
                                </div>
                              )
                            })()}
                        </div>

                        {/* TABLET / DESKTOP (sm+): Linha 2 com Qtd, Preço Unit., Total e Excluir */}
                        {/* SMARTPHONE (<sm): Linha 2 = Qtd + Preço Unit. | Linha 3 = Total + Botão Excluir */}
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                          {/* Bloco Qtd + Preço Unitário (Smartphone Linha 2 / Tablet sm:col-span-6) */}
                          <div className="grid grid-cols-12 gap-2 sm:contents">
                            {/* Qtd */}
                            <div className="col-span-4 sm:col-span-2 space-y-1">
                              <label className="text-[11px] font-bold uppercase text-slate-500">Qtd</label>
                              <input
                                type="number"
                                min="1"
                                value={item.quantidade > 0 ? item.quantidade : ''}
                                placeholder="0"
                                onChange={(e) =>
                                  handleItemChange(
                                    idx,
                                    'quantidade',
                                    e.target.value === '' ? 0 : Math.max(0, parseInt(e.target.value, 10) || 0)
                                  )
                                }
                                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 text-center outline-none focus:border-indigo-500 shadow-2xs"
                              />
                            </div>

                            {/* Preço Unitário formatado em R$ 0.000,00 */}
                            <div className="col-span-8 sm:col-span-4 space-y-1">
                              <label className="text-[11px] font-bold uppercase text-slate-500" title="Preço de sugestão da tabela ativa">
                                Preço Unit. (R$)
                              </label>
                              <input
                                type="text"
                                inputMode="numeric"
                                value={item.preco_unitario > 0 ? formatarMoeda(item.preco_unitario) : ''}
                                placeholder="R$ 0,00"
                                onChange={(e) => {
                                  const digits = e.target.value.replace(/\D/g, '')
                                  const val = digits ? Number(digits) / 100 : 0
                                  handleItemChange(idx, 'preco_unitario', val)
                                }}
                                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 text-right outline-none focus:border-indigo-500 shadow-2xs"
                              />
                            </div>
                          </div>

                          {/* Bloco Total + Excluir (Smartphone Linha 3 / Tablet sm:col-span-6) */}
                          <div className="flex items-end gap-2 sm:contents">
                            {/* Total do Item */}
                            <div className="flex-1 sm:col-span-5 space-y-1">
                              <label className="text-[11px] font-bold uppercase text-slate-500">Total (R$)</label>
                              <div className="w-full rounded-xl bg-white px-3 py-2 text-xs font-black text-slate-900 text-right tabular-nums border border-slate-200 shadow-2xs">
                                {formatarMoeda(item.total)}
                              </div>
                            </div>

                            {/* Botão Remover */}
                            <div className="shrink-0 sm:col-span-1 flex justify-center pb-0.5">
                              <button
                                type="button"
                                onClick={() => handleRemoveItem(idx)}
                                disabled={formItens.length === 1}
                                title="Remover produto da proposta"
                                className="p-2 sm:p-2 rounded-xl border border-slate-200 sm:border-transparent text-slate-400 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-30 transition-colors cursor-pointer"
                              >
                                <Trash2 size={17} />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Faixa Informativa de Fábrica, Tabela de Venda e Margem Máxima de Desconto */}
                      {item.produto_id && (
                        <div className="rounded-xl bg-white p-3 border border-slate-200/70 text-xs space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                            <div className="flex items-center gap-3">
                              <span className="text-slate-500 font-medium">
                                Tabela Fábrica: <strong className="text-slate-800 font-bold">{formatarMoeda(item.preco_fabrica || 0)}</strong>
                              </span>
                              <span className="text-slate-300">|</span>
                              <span className="text-slate-500 font-medium">
                                Tabela Venda (Piso): <strong className="text-indigo-900 font-bold">{formatarMoeda(item.preco_venda_minimo || 0)}</strong>
                              </span>
                            </div>

                            <div className="text-slate-500 font-medium">
                              Sugestão de Vendas:{' '}
                              <strong className="text-slate-900 font-bold">{formatarMoeda(item.preco_tabela)}</strong>
                            </div>
                          </div>

                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-0.5">
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-600">
                              <Info size={14} className="text-sky-600 shrink-0" />
                              <span>
                                Desconto máx. permitido:{' '}
                                <strong className="text-emerald-700 font-black">
                                  {maxDescontoPerc.toFixed(1)}% ({formatarMoeda(maxDescontoValor)})
                                </strong>{' '}
                                para manter valor mínimo de {formatarMoeda(precoVendaMin)}.
                              </span>
                            </div>

                            <div className="flex items-center gap-2">
                              <label className="text-[11px] font-bold text-slate-500 uppercase">
                                Desconto Aplicado:
                              </label>
                              <div className="flex items-center gap-1">
                                <input
                                  type="number"
                                  min="0"
                                  max="100"
                                  step="0.5"
                                  value={item.desconto_percentual || 0}
                                  onChange={(e) =>
                                    handleItemChange(idx, 'desconto_percentual', Number(e.target.value))
                                  }
                                  className="w-16 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-bold text-center text-slate-800 outline-none focus:border-indigo-500"
                                />
                                <span className="text-xs font-bold text-slate-500">%</span>
                              </div>
                            </div>
                          </div>

                          {isAbaixoTabelaVenda && (
                            <div className="flex items-center gap-2 rounded-lg bg-amber-100/70 border border-amber-300 px-3 py-1.5 text-[11px] font-bold text-amber-900">
                              <AlertTriangle size={14} className="text-amber-700 shrink-0" />
                              <span>
                                Atenção: O preço praticado ({formatarMoeda(precoEfetivoUnitario)}) ficou menor que o valor da tabela de venda ({formatarMoeda(precoVendaMin)})!
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>

              {/* Botão + Adicionar Produto logo abaixo do item (assim como é no compras) */}
              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleAddItem}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#0D5BA3] bg-white px-4 py-2.5 text-xs font-bold text-[#0D5BA3] hover:bg-sky-50 transition-colors cursor-pointer shadow-2xs"
                >
                  <Plus size={15} /> Adicionar Produto
                </button>
              </div>
            </div>
          </div>

          {/* Coluna 3: Condições de Pagamento e TOTALIZAÇÃO EM 3 VALORES */}
          <div className="space-y-6">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-6 shadow-sm space-y-5">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <CreditCard size={18} className="text-emerald-600" />
                <h3 className="text-xs sm:text-sm font-bold text-slate-900 uppercase">
                  3. Condições de Pagamento
                </h3>
              </div>

              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase text-slate-500 flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-emerald-800 font-extrabold">
                      <Calendar size={13} className="text-emerald-600" />
                      Data da Proposta / Emissão
                    </span>
                    <span className="text-[10px] text-emerald-700 font-semibold bg-emerald-50 px-1.5 py-0.5 rounded">
                      Retroativo
                    </span>
                  </label>
                  <input
                    type="date"
                    value={formDataEmissao}
                    onChange={(e) => {
                      const newDate = e.target.value
                      setFormDataEmissao(newDate)
                      if (newDate) {
                        setFormDataVencimento(newDate)
                      }
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-emerald-500 cursor-pointer"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase text-slate-500">Forma de Pagamento</label>
                  <select
                    value={formFormaPagamento}
                    onChange={(e) => {
                      setFormFormaPagamento(e.target.value)
                      setFormNumeroParcelas(extrairParcelasDaForma(e.target.value))
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-emerald-500 cursor-pointer"
                  >
                    {FORMAS_PAGAMENTO.map((fp) => (
                      <option key={fp} value={fp}>
                        {fp}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase text-slate-500">Frete (R$)</label>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    value={formFrete}
                    onChange={(e) => setFormFrete(Number(e.target.value) || 0)}
                    placeholder="0,00"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase text-slate-500">Data de Vencimento</label>
                  <input
                    type="date"
                    value={formDataVencimento}
                    onChange={(e) => setFormDataVencimento(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-emerald-500 cursor-pointer"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase text-slate-500">Previsão de Entrega</label>
                  <input
                    type="date"
                    value={formDataEntrega}
                    onChange={(e) => setFormDataEntrega(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-emerald-500 focus:bg-white cursor-pointer"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase text-slate-500">Observações / Notas</label>
                  <textarea
                    rows={3}
                    value={formObservacao}
                    onChange={(e) => setFormObservacao(e.target.value)}
                    placeholder="Instruções para entrega, observações comerciais..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 p-3 text-xs text-slate-800 outline-none focus:border-emerald-500 focus:bg-white"
                  />
                </div>
              </div>

              {/* SIMULAÇÃO COMERCIAL DOS 3 TOTAIS */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
                  Simulação Comercial dos 3 Totais
                </span>

                {/* 1. Total Sem Desconto */}
                <div
                  onClick={() => setFormCondicaoSelecionada('sem_desconto')}
                  className={`p-3.5 rounded-xl border transition-all cursor-pointer ${
                    formCondicaoSelecionada === 'sem_desconto'
                      ? 'border-sky-500 bg-sky-50/60 ring-2 ring-sky-200'
                      : 'border-slate-200 bg-slate-50/50 hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700">1. Valor Total sem Desconto</span>
                    <span className="text-xs font-black text-slate-900 tabular-nums">
                      {formatarMoeda(totalSemDesconto)}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-400 mt-1">Preço de tabela de vendas integral</p>
                  {/* Campo de parcelas */}
                  <div
                    className="flex items-center gap-2 mt-2 pt-2 border-t border-slate-200/60"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="text-[11px] text-slate-500 font-semibold">Parcelas:</span>
                    <input
                      type="number"
                      min={1}
                      max={12}
                      value={formParcelasSemDesconto}
                      onChange={(e) =>
                        setFormParcelasSemDesconto(Math.max(1, Math.min(12, Number(e.target.value))))
                      }
                      className="w-14 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-center font-bold outline-none focus:border-sky-500"
                    />
                    <span className="text-[11px] text-sky-700 font-bold tabular-nums ml-auto">
                      {formParcelasSemDesconto}x de {formatarMoeda(totalSemDesconto / (formParcelasSemDesconto || 1))}
                    </span>
                  </div>
                </div>

                {/* 2. Total Até 5x (Padrão 5%, editável) */}
                <div
                  onClick={() => setFormCondicaoSelecionada('ate_5x')}
                  className={`p-3.5 rounded-xl border transition-all cursor-pointer ${
                    formCondicaoSelecionada === 'ate_5x'
                      ? 'border-indigo-500 bg-indigo-50/60 ring-2 ring-indigo-200'
                      : 'border-slate-200 bg-slate-50/50 hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">2. Pagamento até 5x</span>
                    <span className="text-sm font-black text-indigo-900 tabular-nums">
                      {formatarMoeda(totalAte5x)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between mt-2 pt-2 border-t border-slate-200/60" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-slate-500 font-semibold">Desconto:</span>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="1"
                        value={formDesconto5xPercentual}
                        onChange={(e) => setFormDesconto5xPercentual(Number(e.target.value))}
                        className="w-14 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-xs font-bold text-center text-slate-800 outline-none focus:border-indigo-500"
                      />
                      <span className="text-xs font-bold text-slate-500">%</span>
                    </div>

                    <span className="text-[11px] font-bold text-indigo-700">
                      5x de {formatarMoeda(totalAte5x / 5)}
                    </span>
                  </div>
                </div>

                {/* 3. Total À Vista (Padrão 10%, editável) */}
                <div
                  onClick={() => setFormCondicaoSelecionada('a_vista')}
                  className={`p-3.5 rounded-xl border transition-all cursor-pointer ${
                    formCondicaoSelecionada === 'a_vista'
                      ? 'border-emerald-500 bg-emerald-50/60 ring-2 ring-emerald-200'
                      : 'border-slate-200 bg-slate-50/50 hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">3. Pagamento à Vista</span>
                    <span className="text-sm font-black text-emerald-900 tabular-nums">
                      {formatarMoeda(totalVista)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between mt-2 pt-2 border-t border-slate-200/60" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-slate-500 font-semibold">Desconto:</span>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="1"
                        value={formDescontoVistaPercentual}
                        onChange={(e) => setFormDescontoVistaPercentual(Number(e.target.value))}
                        className="w-14 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-xs font-bold text-center text-slate-800 outline-none focus:border-emerald-500"
                      />
                      <span className="text-xs font-bold text-slate-500">%</span>
                    </div>

                    <span className="text-[11px] font-bold text-emerald-700">
                      Economia: {formatarMoeda(totalSemDesconto - totalVista)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Total Oficial Selecionado */}
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <div className="flex justify-between items-center text-xs font-medium text-slate-600">
                  <span>Subtotal (Itens):</span>
                  <span className="font-bold text-slate-800 tabular-nums">{formatarMoeda(subtotalForm)}</span>
                </div>
                <div className="flex justify-between items-center text-xs font-medium text-slate-600">
                  <span>Frete:</span>
                  <span className="font-bold text-slate-800 tabular-nums">{formatarMoeda(formFrete)}</span>
                </div>
                {descontoTotalForm > 0 && (
                  <div className="flex justify-between items-center text-xs font-medium text-emerald-600">
                    <span>Desconto Aplicado:</span>
                    <span className="font-bold tabular-nums">-{formatarMoeda(descontoTotalForm)}</span>
                  </div>
                )}
                {formNumeroParcelas > 1 && (
                  <div className="flex justify-between items-center text-xs font-semibold text-indigo-700 bg-indigo-50/80 px-2.5 py-1.5 rounded-lg border border-indigo-100">
                    <span>Condição:</span>
                    <span className="tabular-nums font-bold">{formNumeroParcelas}x de {formatarMoeda(formTotalComFrete / formNumeroParcelas)}</span>
                  </div>
                )}
                <div className="flex justify-between items-center text-sm font-bold text-slate-900 pt-1 border-t border-slate-100">
                  <span className="uppercase tracking-wider">
                    {isEditingConfirmedOrder ? 'TOTAL DO PEDIDO:' : 'TOTAL DO ORÇAMENTO:'}
                  </span>
                  <span className="text-2xl font-black text-slate-950 tabular-nums">
                    {formatarMoeda(formTotalComFrete)}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 font-medium text-right">
                  {formCondicaoSelecionada === 'sem_desconto' && 'Condição: Preço de Tabela Integral'}
                  {formCondicaoSelecionada === 'ate_5x' && `Condição: Até 5x com ${formDesconto5xPercentual}% off`}
                  {formCondicaoSelecionada === 'a_vista' && `Condição: À vista com ${formDescontoVistaPercentual}% off`}
                </p>
              </div>

              <div className="pt-2 space-y-2">
                {!isEditingConfirmedOrder && orcsLivePreview.length >= 2 && (
                  <button
                    type="button"
                    onClick={handleCompararOrcamentosNoForm}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-indigo-700 shadow-xs hover:bg-indigo-100 active:scale-95 transition-all text-center cursor-pointer"
                  >
                    <Scale size={15} />
                    Comparar Orçamentos ({orcsLivePreview.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleSalvarVenda()}
                  className="w-full rounded-xl bg-[#0D6BAF] px-4 py-3 text-xs font-bold uppercase tracking-wider text-white shadow-xs hover:bg-[#095287] active:scale-95 transition-all text-center cursor-pointer"
                >
                  {isEditingConfirmedOrder ? 'Salvar Alterações do Pedido' : 'Salvar Proposta'}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Modal Simples de Cadastro Rápido de Cliente */}
        {isNovoClienteModalOpen && (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
          >
            <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <UserPlus size={18} className="text-sky-600" />
                  <h3 className="text-base font-bold text-slate-900">Cadastro Rápido de Cliente</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsNovoClienteModalOpen(false)}
                  className="p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSalvarNovoClienteRapido} className="space-y-4">
                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase text-slate-600">Nome Completo *</label>
                  <input
                    type="text"
                    required
                    value={novoClienteNome}
                    onChange={(e) => setNovoClienteNome(e.target.value)}
                    placeholder="Ex: Maria Aparecida Santos"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium text-slate-900 outline-none focus:border-sky-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase text-slate-600 flex items-center gap-1.5">
                    <Calendar size={14} className="text-sky-600" />
                    Data de Nascimento
                  </label>
                  <input
                    type="date"
                    value={novoClienteDataNasc}
                    onChange={(e) => setNovoClienteDataNasc(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium text-slate-900 outline-none focus:border-sky-500 cursor-pointer"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-bold uppercase text-slate-600">Telefone / WhatsApp</label>
                    <input
                      type="text"
                      value={novoClienteTelefone}
                      onChange={(e) => setNovoClienteTelefone(e.target.value)}
                      placeholder="(00) 00000-0000"
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold uppercase text-slate-600">CPF</label>
                    <input
                      type="text"
                      value={novoClienteCpf}
                      onChange={(e) => setNovoClienteCpf(e.target.value)}
                      placeholder="000.000.000-00"
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase text-slate-600">Cidade / UF</label>
                  <input
                    type="text"
                    value={novoClienteCidade}
                    onChange={(e) => setNovoClienteCidade(e.target.value)}
                    placeholder="Ex: Chapecó/SC"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500"
                  />
                </div>

                {erroCliente && (
                  <p className="text-xs font-bold text-rose-600 bg-rose-50 p-2.5 rounded-xl border border-rose-200">
                    {erroCliente}
                  </p>
                )}

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsNovoClienteModalOpen(false)}
                    className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={salvandoCliente}
                    className="rounded-xl bg-sky-600 px-5 py-2 text-xs font-bold uppercase tracking-wider text-white shadow-sm hover:bg-sky-700 disabled:opacity-50 cursor-pointer"
                  >
                    {salvandoCliente ? 'Cadastrando...' : 'Cadastrar e Selecionar'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal de Comparação de Orçamentos (Preview dentro do formulário) */}
        <V2OrcamentosComparisonModal
          isOpen={isCompareModalOpen}
          onClose={() => {
            setIsCompareModalOpen(false)
            setCompareOrcamentosPreview(undefined)
          }}
          orcamentosPreview={compareOrcamentosPreview}
          clientePreviewNome={formClienteNome}
          clientePreviewCidade={formClienteCidade}
          dataPreviewEmissao={formDataEmissao}
          numeroPreview={formNumeroManual || pedidoEdicao?.numero}
        />
      </div>
    )
  }

  // ──────────────────────────────────────────────────────────────────────────
  // TELA 2: LISTAGEM SEPARADA (PROPOSTAS vs PEDIDOS DE VENDA)
  // ──────────────────────────────────────────────────────────────────────────
  const abasAtivas = isModoPropostas ? ABAS_PROPOSTAS : ABAS_PEDIDOS

  return (
    <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 py-4 sm:py-8 space-y-6 font-sans relative">
      {/* ── CABEÇALHO PRINCIPAL DA PÁGINA ── */}
      <div>
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-sky-50 text-sky-600 border border-sky-100 shadow-xs">
            {isModoPropostas ? <FileText size={22} /> : <ShoppingBag size={22} />}
          </span>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-slate-900">
            {isModoPropostas ? 'PROPOSTAS COMERCIAIS' : 'PEDIDOS DE VENDA'}
          </h1>
        </div>
        <p className="mt-1 text-xs sm:text-sm text-slate-500 leading-relaxed">
          {isModoPropostas
            ? 'Crie propostas com um ou mais orçamentos, compare opções lado a lado e confirme para gerar o Pedido de Venda.'
            : 'Gerencie os pedidos confirmados a partir das propostas, faturamento, entregas e cancelamentos.'}
        </p>
      </div>

      {/* ── CARDS DE KPIS RESPONSIVOS ── */}
      {isModoPropostas ? (
        <div className="grid gap-2 sm:gap-4 grid-cols-2 lg:grid-cols-4">
          <div className="relative overflow-hidden rounded-xl sm:rounded-2xl border border-slate-100 bg-white p-3 sm:p-5 shadow-xs">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-slate-400 truncate">
                Em Negociação
              </span>
              <div className="inline-flex h-6 w-6 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-md sm:rounded-lg bg-amber-50 text-amber-600">
                <FileSpreadsheet className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </div>
            </div>
            <div className="mt-1.5 sm:mt-3">
              <h3 className="text-sm sm:text-2xl font-black tabular-nums text-slate-900 leading-tight truncate">
                {formatarMoeda(kpis.orcadoValor)}
              </h3>
              <p className="mt-0.5 sm:mt-1 text-[10px] sm:text-xs text-slate-500 font-medium truncate">
                {kpis.orcadoCount} {kpis.orcadoCount === 1 ? 'proposta' : 'propostas'}
              </p>
            </div>
            <div className="absolute bottom-0 left-0 right-0 h-1 bg-amber-400" />
          </div>

          <div className="relative overflow-hidden rounded-xl sm:rounded-2xl border border-slate-100 bg-white p-3 sm:p-5 shadow-xs">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-slate-400 truncate">
                Orçamentos Cotados
              </span>
              <div className="inline-flex h-6 w-6 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-md sm:rounded-lg bg-indigo-50 text-indigo-600">
                <Scale className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </div>
            </div>
            <div className="mt-1.5 sm:mt-3">
              <h3 className="text-sm sm:text-2xl font-black tabular-nums text-slate-900 leading-tight truncate">
                {kpis.totalOrcamentosCount}
              </h3>
              <p className="mt-0.5 sm:mt-1 text-[10px] sm:text-xs text-slate-500 font-medium truncate">
                Opções nas propostas abertas
              </p>
            </div>
            <div className="absolute bottom-0 left-0 right-0 h-1 bg-indigo-500" />
          </div>

          <div className="relative overflow-hidden rounded-xl sm:rounded-2xl border border-slate-100 bg-white p-3 sm:p-5 shadow-xs">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-slate-400 truncate">
                Confirmadas (Pedidos)
              </span>
              <div className="inline-flex h-6 w-6 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-md sm:rounded-lg bg-emerald-50 text-emerald-600">
                <CheckCircle className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </div>
            </div>
            <div className="mt-1.5 sm:mt-3">
              <h3 className="text-sm sm:text-2xl font-black tabular-nums text-slate-900 leading-tight truncate">
                {formatarMoeda(kpis.confirmadasValor)}
              </h3>
              <p className="mt-0.5 sm:mt-1 text-[10px] sm:text-xs text-slate-500 font-medium truncate">
                {kpis.confirmadasCount} {kpis.confirmadasCount === 1 ? 'convertida' : 'convertidas'} no período
              </p>
            </div>
            <div className="absolute bottom-0 left-0 right-0 h-1 bg-emerald-500" />
          </div>

          <div className="relative overflow-hidden rounded-xl sm:rounded-2xl border border-slate-100 bg-white p-3 sm:p-5 shadow-xs">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-slate-400 truncate">
                Canceladas
              </span>
              <div className="inline-flex h-6 w-6 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-md sm:rounded-lg bg-rose-50 text-rose-600">
                <XCircle className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </div>
            </div>
            <div className="mt-1.5 sm:mt-3">
              <h3 className="text-sm sm:text-2xl font-black tabular-nums text-slate-900 leading-tight truncate">
                {kpis.canceladasPropostaCount}
              </h3>
              <p className="mt-0.5 sm:mt-1 text-[10px] sm:text-xs text-slate-500 font-medium truncate">
                No período
              </p>
            </div>
            <div className="absolute bottom-0 left-0 right-0 h-1 bg-rose-400" />
          </div>
        </div>
      ) : (
        <div className="grid gap-2 sm:gap-4 grid-cols-2 lg:grid-cols-4">
          <div className="relative overflow-hidden rounded-xl sm:rounded-2xl border border-slate-100 bg-white p-3 sm:p-5 shadow-xs">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-slate-400 truncate">
                Aprovados
              </span>
              <div className="inline-flex h-6 w-6 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-md sm:rounded-lg bg-blue-50 text-blue-600">
                <CheckCircle className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </div>
            </div>
            <div className="mt-1.5 sm:mt-3">
              <h3 className="text-sm sm:text-2xl font-black tabular-nums text-slate-900 leading-tight truncate">
                {formatarMoeda(kpis.aprovadoValor)}
              </h3>
              <p className="mt-0.5 sm:mt-1 text-[10px] sm:text-xs text-slate-500 font-medium truncate">
                {kpis.aprovadoCount} {kpis.aprovadoCount === 1 ? 'pedido' : 'pedidos'}
              </p>
            </div>
            <div className="absolute bottom-0 left-0 right-0 h-1 bg-blue-500" />
          </div>

          <div className="relative overflow-hidden rounded-xl sm:rounded-2xl border border-slate-100 bg-white p-3 sm:p-5 shadow-xs">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-slate-400 truncate">
                Recebidos
              </span>
              <div className="inline-flex h-6 w-6 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-md sm:rounded-lg bg-purple-50 text-purple-600">
                <DollarSign className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </div>
            </div>
            <div className="mt-1.5 sm:mt-3">
              <h3 className="text-sm sm:text-2xl font-black tabular-nums text-slate-900 leading-tight truncate">
                {formatarMoeda(kpis.faturadoValor)}
              </h3>
              <p className="mt-0.5 sm:mt-1 text-[10px] sm:text-xs text-slate-500 font-medium truncate">
                {kpis.faturadoCount} {kpis.faturadoCount === 1 ? 'pedido recebido' : 'pedidos recebidos'}
              </p>
            </div>
            <div className="absolute bottom-0 left-0 right-0 h-1 bg-purple-500" />
          </div>

          <div className="relative overflow-hidden rounded-xl sm:rounded-2xl border border-slate-100 bg-white p-3 sm:p-5 shadow-xs">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-slate-400 truncate">
                Entregues
              </span>
              <div className="inline-flex h-6 w-6 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-md sm:rounded-lg bg-emerald-50 text-emerald-600">
                <Truck className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </div>
            </div>
            <div className="mt-1.5 sm:mt-3">
              <h3 className="text-sm sm:text-2xl font-black tabular-nums text-slate-900 leading-tight truncate">
                {formatarMoeda(kpis.entregueValor)}
              </h3>
              <p className="mt-0.5 sm:mt-1 text-[10px] sm:text-xs text-slate-500 font-medium truncate">
                {kpis.entregueCount} {kpis.entregueCount === 1 ? 'entregue' : 'entregues'} no período
              </p>
            </div>
            <div className="absolute bottom-0 left-0 right-0 h-1 bg-emerald-500" />
          </div>

          <div className="relative overflow-hidden rounded-xl sm:rounded-2xl border border-slate-100 bg-white p-3 sm:p-5 shadow-xs">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-slate-400 truncate">
                Total em Pedidos
              </span>
              <div className="inline-flex h-6 w-6 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-md sm:rounded-lg bg-sky-50 text-sky-600">
                <ShoppingBag className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </div>
            </div>
            <div className="mt-1.5 sm:mt-3">
              <h3 className="text-sm sm:text-2xl font-black tabular-nums text-slate-900 leading-tight truncate">
                {formatarMoeda(kpis.totalPedidosValor)}
              </h3>
              <p className="mt-0.5 sm:mt-1 text-[10px] sm:text-xs text-slate-500 font-medium truncate">
                {kpis.totalPedidosCount} {kpis.totalPedidosCount === 1 ? 'pedido ativo' : 'pedidos ativos'}
              </p>
            </div>
            <div className="absolute bottom-0 left-0 right-0 h-1 bg-sky-500" />
          </div>
        </div>
      )}

      {/* ── CARD COM ABAS, SELEÇÃO DE ANO/MÊS E BUSCA ── */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 shadow-xs space-y-4">
        {/* Abas */}
        <div className="flex gap-4 border-b border-slate-100 pb-3 overflow-x-auto">
          {abasAtivas.map((aba) => {
            const isSelected = filtroStatus === aba.value
            const count = contagemAbas[aba.value] ?? 0

            return (
              <button
                key={aba.value}
                type="button"
                onClick={() => setFiltroStatus(aba.value)}
                className={`inline-flex items-center gap-2 pb-2 text-xs font-bold uppercase tracking-wider transition-all border-b-2 whitespace-nowrap cursor-pointer ${
                  isSelected
                    ? 'border-sky-600 text-sky-700'
                    : 'border-transparent text-slate-400 hover:text-slate-700'
                }`}
              >
                <span>{aba.label}</span>
                {count > 0 && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                      isSelected ? 'bg-sky-100 text-sky-800' : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            )
          })}
        </div>

        {/* Filtros */}
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filtroAno}
              onChange={(e) => setFiltroAno(Number(e.target.value))}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-sky-500 shadow-2xs cursor-pointer"
            >
              {[2024, 2025, 2026, 2027].map((ano) => (
                <option key={ano} value={ano}>
                  {ano}
                </option>
              ))}
            </select>

            <div className="inline-flex items-center gap-1 overflow-x-auto max-w-full pb-1 sm:pb-0">
              {MESES_LISTA.map((m) => {
                const isSelected = filtroMesNum === m.num
                return (
                  <button
                    key={m.num}
                    type="button"
                    onClick={() => setFiltroMesNum(m.num)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-all shrink-0 cursor-pointer ${
                      isSelected
                        ? 'bg-sky-700 text-white shadow-xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {m.short}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="flex items-center gap-2 w-full lg:max-w-sm">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
              <input
                type="text"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar por cliente, documento ou nº..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 pl-10 pr-4 py-2 text-xs font-medium text-slate-800 outline-none focus:border-sky-500 focus:bg-white focus:ring-2 focus:ring-sky-100 transition-all"
              />
            </div>

            <button
              type="button"
              onClick={handleSincronizarNuvem}
              disabled={isSyncing || loading}
              title="Sincronizar pedidos com a nuvem (Supabase)"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl border border-sky-200 bg-sky-50 text-xs font-bold text-sky-700 hover:bg-sky-100 active:scale-95 transition shrink-0 cursor-pointer shadow-2xs disabled:opacity-50"
            >
              <RotateCcw size={14} className={isSyncing || loading ? 'animate-spin text-sky-600' : 'text-slate-500'} />
              <span>Sincronizar</span>
            </button>
          </div>
        </div>
      </div>

      {/* ── BARRA FLUTUANTE DE COMPARAÇÃO (ATÉ 5 PROPOSTAS DO MESMO CLIENTE) ── */}
      {isModoPropostas && selectedPropostaIds.length > 0 && (
        <div className="rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50 via-white to-indigo-50 p-3.5 shadow-sm flex flex-wrap items-center justify-between gap-3 animate-in fade-in duration-200">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-white font-bold text-xs shadow-xs">
              {selectedPropostaIds.length}
            </span>
            <div>
              <p className="text-xs font-bold text-slate-900">
                {selectedPropostaIds.length === 1
                  ? '1 proposta selecionada (selecione mais para comparar até 5 do mesmo cliente)'
                  : `${selectedPropostaIds.length} propostas selecionadas para comparar`}
              </p>
              <p className="text-[10px] text-indigo-700 font-medium">
                Cliente:{' '}
                <strong>
                  {pedidos.find((p) => p.id === selectedPropostaIds[0])?.cliente_nome}
                </strong>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={selectedPropostaIds.length < 2}
              onClick={() => handleOpenComparar()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold uppercase tracking-wider text-white shadow-md shadow-indigo-600/20 hover:bg-indigo-700 disabled:opacity-50 active:scale-95 transition-all cursor-pointer"
            >
              <Scale size={15} />
              Comparar Agora
            </button>
            <button
              type="button"
              onClick={() => setSelectedPropostaIds([])}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              Limpar
            </button>
          </div>
        </div>
      )}

      {/* ── TABELA DE PROPOSTAS / PEDIDOS DE VENDA ── */}
      <div className="rounded-2xl border border-slate-200/80 bg-white shadow-xs overflow-hidden">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-sky-600" />
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
              {isModoPropostas ? 'Carregando propostas...' : 'Carregando pedidos...'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-slate-700 min-w-[780px]">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/60">
                  {isModoPropostas && (
                    <th className="w-12 px-3 py-3.5 text-center text-xs font-bold tracking-wider text-slate-400 uppercase">
                      <button
                        type="button"
                        disabled={selectedPropostaIds.length < 2}
                        onClick={() => handleOpenComparar()}
                        title={
                          selectedPropostaIds.length >= 2
                            ? `Clique para comparar as ${selectedPropostaIds.length} propostas selecionadas`
                            : 'Marque até 5 propostas do mesmo cliente para comparar'
                        }
                        className={`inline-flex items-center justify-center p-1.5 rounded-lg transition-all ${
                          selectedPropostaIds.length >= 2
                            ? 'bg-indigo-600 text-white shadow-xs hover:bg-indigo-700 cursor-pointer animate-pulse'
                            : 'text-slate-400 hover:text-slate-600'
                        }`}
                      >
                        <Scale size={15} />
                      </button>
                    </th>
                  )}
                  <th className="px-4 py-3.5 text-left font-bold tracking-wider text-slate-400 uppercase">
                    {isModoPropostas ? 'Nº Proposta' : 'Nº Pedido'}
                  </th>
                  <th className="px-4 py-3.5 text-left font-bold tracking-wider text-slate-400 uppercase">Data</th>
                  <th className="px-4 py-3.5 text-left font-bold tracking-wider text-slate-400 uppercase">Canal</th>
                  <th className="px-4 py-3.5 text-left font-bold tracking-wider text-slate-400 uppercase">Cliente</th>
                  <th className="px-4 py-3.5 text-left font-bold tracking-wider text-slate-400 uppercase">
                    {isModoPropostas ? 'Orçamentos / Status' : 'Status'}
                  </th>
                  <th className="px-4 py-3.5 text-left font-bold tracking-wider text-slate-400 uppercase">Pagamento</th>
                  <th className="px-4 py-3.5 text-right font-bold tracking-wider text-slate-400 uppercase">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pedidosFiltrados.map((p) => {
                  const isCheckedCompare = selectedPropostaIds.includes(p.id)
                  const orcs = getOrcamentosDaProposta(p)
                  const minOrc = orcs.length > 0 ? Math.min(...orcs.map((o) => o.total || 0)) : p.total
                  const maxOrc = orcs.length > 0 ? Math.max(...orcs.map((o) => o.total || 0)) : p.total

                  return (
                    <tr
                      key={p.id}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      {isModoPropostas && (
                        <td className="px-3 py-4 text-center">
                          <input
                            type="checkbox"
                            checked={isCheckedCompare}
                            onChange={(e) => handleToggleSelectProposta(p.id, e as any)}
                            title="Selecionar para comparar propostas do mesmo cliente (até 5)"
                            aria-label={`Selecionar proposta ${formatarNumeroVendaExibicao(p.numero)} para comparar`}
                            className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                          />
                        </td>
                      )}

                      {/* Nº Clicável para abrir o Drawer de Detalhes */}
                      <td className="px-4 py-4 tabular-nums">
                        <button
                          type="button"
                          onClick={() => {
                            setDrawerOrcIdx(0)
                            setVisualizandoPedido(p)
                          }}
                          className="inline-flex items-center gap-1.5 text-sky-700 hover:text-sky-950 font-black hover:underline group cursor-pointer text-left text-xs"
                          title="Clique para abrir detalhes, opções e ações"
                        >
                          <Eye size={13} className="text-sky-500 group-hover:scale-110 transition-transform shrink-0" />
                          <span>{formatarNumeroVendaExibicao(p.numero)}</span>
                        </button>
                      </td>

                      {/* Data */}
                      <td className="px-4 py-4 font-medium text-slate-500">
                        <div>{formatarData(getDataReferenciaPedido(p))}</div>
                        {p.dataAprovacao && p.dataEmissao && (p.status === 'aprovado' || p.status === 'faturado' || p.status === 'entregue') && (
                          <div className="text-[10px] text-slate-400 font-normal mt-0.5">
                            Prop: {formatarData(p.dataEmissao)}
                            {(() => {
                              const dias = calcDiasEntrePropostaEAprovacao(p.dataEmissao, p.dataAprovacao)
                              return dias !== null ? ` · ${dias}d` : ''
                            })()}
                          </div>
                        )}
                      </td>

                      {/* Canal */}
                      <td className="px-4 py-4">
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 uppercase">
                          {p.canal === 'distribuicao' ? 'Distribuição' : 'Representação'}
                        </span>
                      </td>

                      {/* Cliente */}
                      <td className="px-4 py-4">
                        <div className="flex flex-col">
                          <span className="font-bold text-slate-900 truncate max-w-[240px]">{p.cliente_nome}</span>
                          {p.cliente_cidade && (
                            <span className="text-[10px] text-slate-400 truncate">{p.cliente_cidade}</span>
                          )}
                        </div>
                      </td>

                      {/* Status & Badge de Múltiplos Orçamentos */}
                      <td className="px-4 py-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {renderStatusBadge(p.status)}
                          {isModoPropostas && orcs.length > 1 && (
                            <button
                              type="button"
                              onClick={(e) => handleOpenCompararProposta(p, e)}
                              className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700 border border-indigo-200 hover:bg-indigo-100 transition cursor-pointer"
                              title="Comparar os orçamentos desta proposta"
                            >
                              <Scale size={12} />
                              Comparar ({orcs.length})
                            </button>
                          )}
                        </div>
                      </td>

                      {/* Pagamento */}
                      <td className="px-4 py-4 font-medium text-slate-600">
                        {isModoPropostas && orcs.length > 1 ? (
                          <span className="text-[11px] font-semibold text-indigo-700">
                            {orcs.length} opções cotadas
                          </span>
                        ) : (
                          <div className="flex flex-col">
                            <span>{p.formaPagamento}</span>
                            {!p.formaPagamento?.match(/\dx/i) && (
                              <span className="text-[10px] text-slate-400">
                                {p.numeroParcelas > 1 ? `${p.numeroParcelas} parcelas` : 'À vista'}
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Total */}
                      <td className="px-4 py-4 text-right font-black text-slate-900 tabular-nums">
                        {isModoPropostas && orcs.length > 1 ? (
                          <div className="flex flex-col items-end">
                            <span>
                              {minOrc === maxOrc
                                ? formatarMoeda(minOrc)
                                : `${formatarMoeda(minOrc)} ~ ${formatarMoeda(maxOrc)}`}
                            </span>
                            <span className="text-[10px] font-semibold text-slate-400">
                              {orcs.length} orçamentos
                            </span>
                          </div>
                        ) : (
                          formatarMoeda(p.total)
                        )}
                      </td>
                    </tr>
                  )
                })}

                {!loading && pedidosFiltrados.length === 0 && (
                  <tr>
                    <td colSpan={isModoPropostas ? 8 : 7} className="py-16 text-center text-slate-400">
                      <div className="flex flex-col items-center justify-center gap-2">
                        <ClipboardList size={32} className="text-slate-300" />
                        <span className="text-xs font-bold uppercase tracking-wider">
                          {isModoPropostas
                            ? 'Nenhuma proposta encontrada neste filtro.'
                            : 'Nenhum pedido de venda encontrado neste filtro.'}
                        </span>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── BOTÃO FLUTUANTE "+ NOVA PROPOSTA" (SEMPRE INCLUI NOVA PROPOSTA EM AMBOS OS MENUS) ── */}
      <button
        type="button"
        onClick={handleNovoPedido}
        title="Incluir Nova Proposta"
        aria-label="Incluir Nova Proposta"
        className="fixed bottom-20 sm:bottom-6 right-4 sm:right-6 z-40 flex items-center gap-2 rounded-full bg-[#0D6BAF] text-white shadow-2xl hover:bg-[#095287] hover:scale-105 active:scale-95 transition-all cursor-pointer ring-4 ring-white/80 px-4 py-3 sm:px-5 sm:py-3.5"
      >
        <Plus size={22} strokeWidth={2.8} />
        <span className="text-xs sm:text-sm font-bold tracking-wide">Nova Proposta</span>
      </button>

      {/* ── MODAL DE COMPARAÇÃO DE ORÇAMENTOS V2 ── */}
      <V2OrcamentosComparisonModal
        isOpen={isCompareModalOpen}
        onClose={() => {
          setIsCompareModalOpen(false)
          setComparePropostaAlvo(null)
          setCompareOrcamentosPreview(undefined)
        }}
        propostaAlvo={comparePropostaAlvo}
        onConfirmarOrcamento={handleConfirmarOrcamentoDaProposta}
        propostas={pedidosDoModo}
        selectedIds={selectedPropostaIds}
        initialAId={compareAId}
        initialBId={compareBId}
        onAprovarProposta={handleAprovar}
      />

      {/* ── DRAWER LATERAL DIREITO DE DETALHES E AÇÕES ── */}
      {visualizandoPedido && (() => {
        const drawerOrcs = getOrcamentosDaProposta(visualizandoPedido)
        const isPropostaDrawer =
          visualizandoPedido.status === 'proposta' ||
          (visualizandoPedido.status === 'cancelado' && visualizandoPedido.origem_cancelamento === 'proposta')
        const hasMultiOrcs = isPropostaDrawer && drawerOrcs.length > 1
        const safeDrawerOrcIdx = Math.min(drawerOrcIdx, Math.max(0, drawerOrcs.length - 1))
        const orcAtivo = hasMultiOrcs ? drawerOrcs[safeDrawerOrcIdx] : null

        const itensExibidos = orcAtivo ? orcAtivo.itens : visualizandoPedido.itens
        const subtotalExibido = orcAtivo ? orcAtivo.subtotal : visualizandoPedido.subtotal
        const freteExibido = orcAtivo ? (orcAtivo.frete || 0) : (visualizandoPedido.frete || 0)
        const totalExibido = orcAtivo ? orcAtivo.total : visualizandoPedido.total
        const formaPagExibida = orcAtivo ? orcAtivo.formaPagamento : visualizandoPedido.formaPagamento
        const numParcelasExibido = orcAtivo ? orcAtivo.numeroParcelas : visualizandoPedido.numeroParcelas
        const desc5xExibido = orcAtivo ? (orcAtivo.desconto5xPercentual ?? 5) : (visualizandoPedido.desconto5xPercentual ?? 5)
        const total5xExibido = orcAtivo ? orcAtivo.total5x : visualizandoPedido.total5x
        const descVistaExibido = orcAtivo ? (orcAtivo.descontoVistaPercentual ?? 10) : (visualizandoPedido.descontoVistaPercentual ?? 10)
        const totalVistaExibido = orcAtivo ? orcAtivo.totalVista : visualizandoPedido.totalVista
        const obsExibida = orcAtivo ? orcAtivo.observacao : visualizandoPedido.observacao
        const orcConfirmadoNome =
          visualizandoPedido.orcamento_aprovado_id && drawerOrcs.length > 1
            ? drawerOrcs.find((o) => o.id === visualizandoPedido.orcamento_aprovado_id)?.nome
            : null

        return (
          <>
            {/* Backdrop escuro com clique para fechar */}
            <div
              onClick={() => setVisualizandoPedido(null)}
              className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs z-50 transition-opacity duration-300"
            />

            {/* Drawer Lateral Deslizante */}
            <div
              className="fixed top-0 right-0 bottom-0 w-full max-w-xl bg-white shadow-2xl z-50 flex flex-col transform transition-transform duration-300 ease-out font-sans animate-in slide-in-from-right duration-300"
              role="dialog"
              aria-modal="true"
            >
              {/* Header do Drawer */}
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-[#0D6BAF] text-white">
                <div className="flex items-center gap-2.5">
                  <div className="h-9 w-9 rounded-xl bg-white/15 flex items-center justify-center">
                    <ClipboardList size={20} className="text-white" />
                  </div>
                  <div>
                    <h2 className="text-base font-black tracking-tight leading-tight">
                      {isPropostaDrawer ? 'Proposta' : 'Pedido'} {formatarNumeroVendaExibicao(visualizandoPedido.numero)}
                    </h2>
                    <p className="text-[11px] text-white/70 mt-0.5">
                      Canal: {visualizandoPedido.canal === 'distribuicao' ? 'Distribuição' : 'Representação'} · Emissão:{' '}
                      {formatarData(visualizandoPedido.dataEmissao)}
                      {visualizandoPedido.dataAprovacao && (
                        <>
                          {' '}· Aprovado: {formatarData(visualizandoPedido.dataAprovacao)}
                          {(() => {
                            const dias = calcDiasEntrePropostaEAprovacao(
                              visualizandoPedido.dataEmissao,
                              visualizandoPedido.dataAprovacao
                            )
                            return dias !== null ? ` (${dias}d)` : ''
                          })()}
                        </>
                      )}
                      {orcConfirmadoNome ? ` · ${orcConfirmadoNome}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {renderStatusBadge(visualizandoPedido.status)}
                  <button
                    type="button"
                    onClick={() => setVisualizandoPedido(null)}
                    className="p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition cursor-pointer"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>

              {/* Conteúdo com Scroll Independente */}
              <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs text-slate-700">
                {/* Seletor de Orçamentos quando a Proposta tem mais de 1 orçamento */}
                {hasMultiOrcs && (
                  <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 block">
                          Orçamentos desta Proposta ({drawerOrcs.length})
                        </span>
                        <p className="text-[11px] text-slate-600 mt-0.5">
                          Selecione uma opção para visualizar os detalhes ou compare lado a lado.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleOpenCompararProposta(visualizandoPedido)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-[11px] font-bold text-white shadow-xs hover:bg-indigo-700 transition cursor-pointer shrink-0"
                      >
                        <Scale size={14} /> Comparar
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {drawerOrcs.map((orc, idx) => {
                        const isAtivo = idx === safeDrawerOrcIdx
                        return (
                          <button
                            key={orc.id}
                            type="button"
                            onClick={() => setDrawerOrcIdx(idx)}
                            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer border ${
                              isAtivo
                                ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                : 'bg-white text-slate-700 border-indigo-200 hover:bg-indigo-100/50'
                            }`}
                          >
                            <span>{orc.nome || `Orçamento ${idx + 1}`}</span>
                            <span
                              className={`text-[10px] font-black tabular-nums px-1.5 py-0.5 rounded ${
                                isAtivo ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {formatarMoeda(orc.total)}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}

                {/* Card Cliente */}
                <div className="rounded-2xl bg-slate-50 p-4 border border-slate-200/80 space-y-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    Cliente & Entrega
                  </span>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">{visualizandoPedido.cliente_nome}</h3>
                      {visualizandoPedido.cliente_cidade && (
                        <p className="text-slate-500 text-[11px] mt-0.5">{visualizandoPedido.cliente_cidade}</p>
                      )}
                      {visualizandoPedido.cliente_documento && (
                        <p className="text-slate-400 text-[10px] mt-0.5">Doc: {visualizandoPedido.cliente_documento}</p>
                      )}
                    </div>

                    <div className="sm:text-right">
                      <span className="text-slate-400 text-[10px] uppercase font-bold block">
                        {visualizandoPedido.status === 'entregue' ? 'Data da Entrega' : 'Previsão Entrega'}
                      </span>
                      <span className="font-bold text-slate-800 text-xs">
                        {visualizandoPedido.status === 'entregue' && visualizandoPedido.dataEntrega
                          ? formatarData(visualizandoPedido.dataEntrega)
                          : visualizandoPedido.dataPrevistaEntrega
                            ? formatarData(visualizandoPedido.dataPrevistaEntrega)
                            : 'Não definida'}
                      </span>
                      {visualizandoPedido.dataVencimento && (
                        <div className="mt-1">
                          <span className="text-slate-400 text-[10px] uppercase font-bold block">
                            Vencimento
                          </span>
                          <span className="font-bold text-slate-800 text-xs">
                            {formatarData(visualizandoPedido.dataVencimento)}
                          </span>
                        </div>
                      )}
                      {formaPagExibida && (
                        <div className="mt-1">
                          <span className="text-slate-400 text-[10px] uppercase font-bold block">
                            Forma de Pagamento
                          </span>
                          <span className="font-bold text-slate-800 text-xs">
                            {formaPagExibida}
                            {!formaPagExibida?.match(/\dx/i) && (
                              Number(numParcelasExibido) > 1
                                ? ` (${numParcelasExibido}x de ${formatarMoeda(totalExibido / numParcelasExibido)})`
                                : ' (À vista)'
                            )}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Tabela de Produtos */}
                <div className="space-y-2">
                  <span className="text-xs font-bold uppercase text-slate-500 block">
                    {orcAtivo ? `Produtos · ${orcAtivo.nome}` : isPropostaDrawer ? 'Produtos da Proposta' : 'Produtos do Pedido'}
                  </span>
                  <div className="rounded-2xl border border-slate-200/80 overflow-hidden">
                    <table className="w-full text-left">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-400 font-bold uppercase text-[10px]">
                        <tr>
                          <th className="px-3.5 py-2.5">Item</th>
                          <th className="px-3 py-2.5 text-center">Qtd</th>
                          <th className="px-3 py-2.5 text-right">Preço Unit.</th>
                          <th className="px-3.5 py-2.5 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {itensExibidos.map((it, idx) => (
                          <tr key={idx} className="hover:bg-slate-50/50">
                            <td className="px-3.5 py-2.5 font-semibold text-slate-800">{it.produto_nome}</td>
                            <td className="px-3 py-2.5 text-center tabular-nums font-bold">{it.quantidade}</td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">
                              {formatarMoeda(it.preco_unitario)}
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-black tabular-nums text-slate-900">
                              {formatarMoeda(it.total)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="bg-slate-50 border-t border-slate-200 font-bold text-slate-900">
                        {freteExibido > 0 && (
                          <>
                            <tr>
                              <td colSpan={3} className="px-3.5 py-1.5 text-right uppercase text-[11px] text-slate-500">
                                Subtotal Itens:
                              </td>
                              <td className="px-3.5 py-1.5 text-right tabular-nums font-semibold text-slate-800">
                                {formatarMoeda(subtotalExibido)}
                              </td>
                            </tr>
                            <tr>
                              <td colSpan={3} className="px-3.5 py-1.5 text-right uppercase text-[11px] text-slate-500">
                                Frete:
                              </td>
                              <td className="px-3.5 py-1.5 text-right tabular-nums font-semibold text-slate-800">
                                {formatarMoeda(freteExibido)}
                              </td>
                            </tr>
                          </>
                        )}
                        <tr>
                          <td colSpan={3} className="px-3.5 py-2.5 text-right uppercase text-xs">
                            {orcAtivo ? `Total (${orcAtivo.nome}):` : 'Total:'}
                          </td>
                          <td className="px-3.5 py-2.5 text-right tabular-nums text-sm font-black text-slate-950">
                            {formatarMoeda(totalExibido)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>

                {/* Box com os 3 Totais Comerciais */}
                <div className="space-y-2">
                  <span className="text-xs font-bold uppercase text-slate-500 block">
                    Simulação Comercial das 3 Modalidades
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-4 rounded-2xl bg-slate-50/80 border border-slate-200/80 text-[11px]">
                    <div>
                      <span className="text-slate-400 uppercase font-bold block">1. Total sem Desconto</span>
                      <strong className="text-slate-900 text-sm font-black block mt-0.5">
                        {formatarMoeda(subtotalExibido)}
                      </strong>
                      <span className="text-[10px] text-slate-400">Preço de tabela integral</span>
                    </div>
                    <div>
                      <span className="text-slate-400 uppercase font-bold block">
                        2. Até 5x ({desc5xExibido}% off)
                      </span>
                      <strong className="text-indigo-900 text-sm font-black block mt-0.5">
                        {formatarMoeda(total5xExibido ?? subtotalExibido * (1 - desc5xExibido / 100))}
                      </strong>
                      <span className="text-[10px] text-indigo-700 font-semibold">
                        5x de{' '}
                        {formatarMoeda(
                          (total5xExibido ?? subtotalExibido * (1 - desc5xExibido / 100)) / 5
                        )}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 uppercase font-bold block">
                        3. À Vista ({descVistaExibido}% off)
                      </span>
                      <strong className="text-emerald-900 text-sm font-black block mt-0.5">
                        {formatarMoeda(totalVistaExibido ?? subtotalExibido * (1 - descVistaExibido / 100))}
                      </strong>
                      <span className="text-[10px] text-emerald-700 font-semibold">
                        Economia:{' '}
                        {formatarMoeda(
                          subtotalExibido - (totalVistaExibido ?? subtotalExibido * (1 - descVistaExibido / 100))
                        )}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Observações */}
                {obsExibida && (
                  <div className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4">
                    <span className="text-slate-400 font-bold uppercase block mb-1 text-[10px]">Observações / Notas</span>
                    <p className="text-slate-700 whitespace-pre-line text-xs">{obsExibida}</p>
                  </div>
                )}
              </div>

              {/* ── RODAPÉ FIXO DO DRAWER COM TODAS AS AÇÕES ── */}
              <div className="p-4 sm:p-5 border-t border-slate-200 bg-slate-50/80 space-y-2.5 shrink-0">
                {/* Linha 1 de Ações: Comunicação & Impressão */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const text = `📋 *${isPropostaDrawer ? 'PROPOSTA' : 'PEDIDO DE VENDA'} ${formatarNumeroVendaExibicao(visualizandoPedido.numero)}*${orcAtivo ? ` (${orcAtivo.nome})` : ''}
Cliente: ${visualizandoPedido.cliente_nome}
Total: ${formatarMoeda(totalExibido)}
Condição: ${formaPagExibida} (${numParcelasExibido}x)
Opções de Pagamento:
1. Sem desconto: ${formatarMoeda(subtotalExibido)}
2. Em até 5x: ${formatarMoeda(total5xExibido ?? subtotalExibido * (1 - desc5xExibido / 100))}
3. À vista com desconto: ${formatarMoeda(totalVistaExibido ?? subtotalExibido * (1 - descVistaExibido / 100))}`
                      const url =
                        buildWhatsappUrlWithText('', text) ||
                        `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`
                      window.open(url, '_blank')
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700 transition cursor-pointer"
                  >
                    <MessageCircle size={15} /> WhatsApp
                  </button>

                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-50 transition cursor-pointer"
                  >
                    <Printer size={15} /> Imprimir
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDuplicarPedido(visualizandoPedido)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-700 shadow-2xs hover:bg-indigo-100 transition cursor-pointer"
                    title="Duplicar como uma nova proposta"
                  >
                    <Copy size={15} /> Duplicar
                  </button>
                </div>

                {/* Linha 2 de Ações: Status & Edição */}
                <div className="flex flex-wrap items-center gap-2">
                  {/* Editar */}
                  {(visualizandoPedido.status === 'proposta' || visualizandoPedido.status === 'aprovado' || visualizandoPedido.status === 'cancelado') && (
                    <button
                      type="button"
                      onClick={() => handleEditarPedido(visualizandoPedido)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer shadow-2xs"
                    >
                      <Edit3 size={15} className="text-indigo-600" />
                      Editar
                    </button>
                  )}

                  {/* Confirmar Proposta -> vai para Pedidos de Venda */}
                  {visualizandoPedido.status === 'proposta' && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleConfirmarOrcamentoDaProposta(
                          visualizandoPedido.id,
                          orcAtivo ? orcAtivo.id : drawerOrcs[0]?.id || visualizandoPedido.id
                        )
                      }
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-white hover:bg-emerald-700 transition cursor-pointer shadow-xs"
                    >
                      <CheckCircle size={15} />
                      {hasMultiOrcs && orcAtivo ? `Confirmar ${orcAtivo.nome}` : 'Confirmar Pedido'}
                    </button>
                  )}

                  {/* Recebido */}
                  {visualizandoPedido.status === 'aprovado' && (
                    <button
                      type="button"
                      onClick={() => void handleFaturar(visualizandoPedido.id)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-purple-600 px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-white hover:bg-purple-700 transition cursor-pointer shadow-xs"
                    >
                      <DollarSign size={15} />
                      Recebido
                    </button>
                  )}

                  {/* Confirmar Entrega */}
                  {visualizandoPedido.status === 'faturado' && (
                    <button
                      type="button"
                      onClick={() => handleAbrirModalEntrega(visualizandoPedido)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-white hover:bg-blue-700 transition cursor-pointer shadow-xs"
                    >
                      <Truck size={15} />
                      Entregar
                    </button>
                  )}

                  {/* Cancelar */}
                  {visualizandoPedido.status !== 'cancelado' && visualizandoPedido.status !== 'entregue' && (
                    <button
                      type="button"
                      onClick={() => void handleCancelar(visualizandoPedido.id)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 transition cursor-pointer"
                    >
                      <XCircle size={15} />
                      Cancelar
                    </button>
                  )}

                  {/* Reabrir se Cancelado */}
                  {visualizandoPedido.status === 'cancelado' && (
                    <button
                      type="button"
                      onClick={() => void handleReabrir(visualizandoPedido.id)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-700 hover:bg-amber-100 transition cursor-pointer"
                    >
                      <RotateCcw size={15} />
                      Reabrir
                    </button>
                  )}

                  {/* Excluir Definitivamente se Cancelado */}
                  {visualizandoPedido.status === 'cancelado' && (
                    <button
                      type="button"
                      onClick={() => void handleExcluir(visualizandoPedido.id)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 text-xs font-bold text-white hover:bg-rose-700 transition cursor-pointer shadow-xs"
                      title="Excluir definitivamente do sistema"
                    >
                      <Trash2 size={15} />
                      Excluir
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setVisualizandoPedido(null)}
                    className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>
              </div>
            </div>
          </>
        )
      })()}

      {/* MODAL CONFIRMAÇÃO DE ENTREGA & CRIAÇÃO DE TAREFAS NO CRM (D+3 e D+10) */}
      {isModalEntregaOpen && pedidoParaEntrega && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl border border-slate-100 flex flex-col gap-5">
            {/* Cabeçalho */}
            <div className="flex items-start justify-between border-b border-slate-100 pb-4">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                  <Truck size={22} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-800">
                    Confirmar Entrega do Pedido
                  </h3>
                  <p className="text-xs text-slate-500">
                    Venda <span className="font-semibold text-slate-700">{formatarNumeroVendaExibicao(pedidoParaEntrega.numero)}</span> • {pedidoParaEntrega.cliente_nome}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !salvandoEntrega && setIsModalEntregaOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition"
              >
                <X size={18} />
              </button>
            </div>

            {/* Formulário: Data de Entrega */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Dia da Entrega <span className="text-rose-500">*</span>
              </label>
              <input
                type="date"
                value={dataEntregaEfetiva}
                onChange={(e) => setDataEntregaEfetiva(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-semibold text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none transition shadow-xs"
              />
              <p className="text-[11px] text-slate-400">
                A data informada será a base para o cálculo dos contatos pós-venda.
              </p>
            </div>

            {/* Box explicativo das tarefas do CRM */}
            <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-blue-800">
                <Clock size={15} className="text-blue-600" />
                Tarefas automáticas geradas no CRM:
              </div>

              {/* D+3 */}
              <div className="rounded-lg bg-white p-3 border border-blue-100/70 shadow-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    1º Contato: D+3 ({somarDias(dataEntregaEfetiva || hoje(), 3).split('-').reverse().join('/')})
                  </span>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                    Pós-venda Inicial
                  </span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Questionar quais os benefícios que o cliente já sentiu no uso do produto ou dos produtos.
                </p>
              </div>

              {/* D+10 */}
              <div className="rounded-lg bg-white p-3 border border-blue-100/70 shadow-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    2º Contato: D+10 ({somarDias(dataEntregaEfetiva || hoje(), 10).split('-').reverse().join('/')})
                  </span>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    Acompanhamento
                  </span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Avaliar adaptação e aprofundar os benefícios percebidos após 10 dias de uso.
                </p>
              </div>

              {/* Produtos envolvidos */}
              {pedidoParaEntrega.itens && pedidoParaEntrega.itens.length > 0 && (
                <div className="pt-1 text-[11px] text-slate-500">
                  <span className="font-semibold text-slate-600">Produtos do pedido: </span>
                  {pedidoParaEntrega.itens.map((it) => it.produto_nome).join(', ')}
                </div>
              )}
            </div>

            {/* Rodapé / Ações */}
            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsModalEntregaOpen(false)}
                disabled={salvandoEntrega}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50 transition cursor-pointer"
              >
                Cancelar
              </button>

              <button
                type="button"
                onClick={() => void handleConfirmarEntrega()}
                disabled={salvandoEntrega || !dataEntregaEfetiva}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-blue-700 transition cursor-pointer shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <PackageCheck size={16} />
                {salvandoEntrega ? 'Registrando Entrega...' : 'Confirmar Entrega e Agendar CRM'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Confirmação de Proposta / Data de Aprovação */}
      {confirmModalData && (() => {
        const { proposta, orcamento, cancelIds } = confirmModalData
        const numFormatado = formatarNumeroVendaExibicao(proposta.numero)
        const valorExibicao = orcamento ? orcamento.total : proposta.total
        const diasCiclo = calcDiasEntrePropostaEAprovacao(proposta.dataEmissao, confirmDataAprovacao)
        const mesesNomes = [
          'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
          'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
        ]
        const mesIdx = Number(confirmDataAprovacao?.slice(5, 7)) - 1
        const anoComp = confirmDataAprovacao?.slice(0, 4)
        const competenciaLabel =
          mesIdx >= 0 && mesIdx < 12 && anoComp
            ? `${mesesNomes[mesIdx]}/${anoComp}`
            : '—'
        const outrosNumeros = (cancelIds || []).map((cId) => {
          const item = pedidos.find((x) => x.id === cId)
          return item ? formatarNumeroVendaExibicao(item.numero) : cId
        })

        return (
          <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
            <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
              {/* Header */}
              <div className="flex items-center justify-between bg-emerald-700 px-5 py-4 text-white">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15">
                    <CheckCircle size={20} />
                  </div>
                  <div>
                    <h3 className="text-sm font-black uppercase tracking-wide">
                      Confirmar Proposta como Pedido
                    </h3>
                    <p className="text-[11px] text-emerald-100">
                      Proposta {numFormatado} · {proposta.cliente_nome}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => !confirmandoPedido && setConfirmModalData(null)}
                  className="rounded-lg p-1 text-white/80 hover:bg-white/15 hover:text-white transition cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="p-5 space-y-4">
                {/* Resumo da Proposta */}
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">
                      Data da Proposta (Emissão)
                    </span>
                    <span className="font-bold text-slate-700 mt-0.5 block">
                      {formatarData(proposta.dataEmissao)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">
                      {orcamento ? `Opção: ${orcamento.nome}` : 'Valor Confirmado'}
                    </span>
                    <span className="font-black text-emerald-700 mt-0.5 block">
                      {formatarMoeda(valorExibicao)}
                    </span>
                  </div>
                </div>

                {/* Input Editável Data de Aprovação */}
                <div>
                  <label className="text-[11px] font-bold uppercase text-slate-500 flex items-center gap-1.5 mb-1.5">
                    <Calendar size={14} className="text-emerald-600" />
                    Data de Aprovação / Fechamento do Pedido *
                  </label>
                  <input
                    type="date"
                    value={confirmDataAprovacao}
                    onChange={(e) => setConfirmDataAprovacao(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-bold text-slate-800 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 transition"
                  />
                  <p className="text-[11px] text-slate-500 mt-1.5">
                    Altere se o fechamento ocorreu em outra data. A data original da proposta ({formatarData(proposta.dataEmissao)}) será preservada para histórico.
                  </p>
                </div>

                {/* Competência da Meta e Tempo de Ciclo */}
                <div className="rounded-xl border border-emerald-100 bg-emerald-50/70 p-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-emerald-900">Competência nas Metas e Relatórios:</span>
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-black bg-emerald-600 text-white">
                      {competenciaLabel}
                    </span>
                  </div>
                  {diasCiclo !== null && (
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-emerald-100/80">
                      <span className="font-semibold text-emerald-800">
                        Tempo entre Proposta e Pedido:
                      </span>
                      {diasCiclo >= 0 ? (
                        <span className="font-black text-emerald-700">
                          {diasCiclo} {diasCiclo === 1 ? 'dia' : 'dias'}
                        </span>
                      ) : (
                        <span className="font-bold text-amber-700">
                          {Math.abs(diasCiclo)} dia(s) antes da emissão
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {outrosNumeros.length > 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                    As demais propostas comparadas (<strong>{outrosNumeros.join(', ')}</strong>) serão automaticamente canceladas e arquivadas na guia "Canceladas".
                  </div>
                )}

                {/* Rodapé / Ações */}
                <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setConfirmModalData(null)}
                    disabled={confirmandoPedido}
                    className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50 transition cursor-pointer"
                  >
                    Cancelar
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleExecutarConfirmacaoProposta()}
                    disabled={confirmandoPedido || !confirmDataAprovacao}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 transition cursor-pointer shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <CheckCircle size={16} />
                    {confirmandoPedido ? 'Confirmando...' : 'Confirmar Pedido'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )
      })()}
    </div>
  )
}

