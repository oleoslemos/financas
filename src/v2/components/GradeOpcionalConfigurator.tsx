import { Check, Layers, Minus, Plus, Sparkles } from 'lucide-react'
import { GroupedTableProduct, V2PriceTableItem } from '../services/v2TabelaPrecoService'
import { formatGradeVariacaoLabel, normalizeFornecedor } from '../services/v2ProdutosService'

interface GradeOpcionalConfiguratorProps {
  group: GroupedTableProduct
  selectedItem: V2PriceTableItem
  opcionalSelected: boolean
  quantity?: number
  showQuantityControls?: boolean
  confirmLabel?: string
  onSelectGradeItem: (tblItem: V2PriceTableItem) => void
  onToggleOpcional: (checked: boolean) => void
  onChangeQuantity?: (qty: number) => void
  onConfirm?: () => void
  formatMoney: (val: number) => string
}

export function GradeOpcionalConfigurator({
  group,
  selectedItem,
  opcionalSelected,
  quantity = 1,
  showQuantityControls = false,
  confirmLabel = 'ADICIONAR AO ORÇAMENTO',
  onSelectGradeItem,
  onToggleOpcional,
  onChangeQuantity,
  onConfirm,
  formatMoney,
}: GradeOpcionalConfiguratorProps) {
  const forn = normalizeFornecedor(
    group.fornecedor,
    selectedItem.bu,
    group.productLine,
    group.productName
  )

  const showDimensions =
    group.items.length > 1 || Boolean(selectedItem.grade) || Boolean(selectedItem.variacao)

  const opcNome = selectedItem.opcional || ''
  const opcVendaSug =
    Number(selectedItem.sugestao_vendas_opcional) || Number(selectedItem.valor_venda_opcional) || 0
  const hasOpcional = Boolean(opcNome && opcVendaSug > 0)

  const baseSugestao =
    Number(selectedItem.sugestao_vendas) || Number(selectedItem.tabela_vendas_sul) || 0
  const unitWithOpcional = baseSugestao + (hasOpcional && opcionalSelected ? opcVendaSug : 0)
  const totalPreview = unitWithOpcional * Math.max(1, quantity)

  const isSameItem = (a: V2PriceTableItem, b: V2PriceTableItem) => {
    if (a.variation_id && b.variation_id) return a.variation_id === b.variation_id
    return (
      a.product_id === b.product_id &&
      (a.grade || '') === (b.grade || '') &&
      (a.variacao || '') === (b.variacao || '') &&
      (a.sku || '') === (b.sku || '')
    )
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3.5">
      {/* Cabeçalho estilo card de Grade */}
      <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h4 className="text-base font-black text-slate-900 leading-tight">
              {group.productName}
            </h4>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-black border ${
                forn === 'MADRESSENZA'
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-blue-50 text-blue-700 border-blue-200'
              }`}
            >
              {forn}
            </span>
          </div>
          <p className="text-xs font-medium text-slate-400 mt-0.5">{group.productLine}</p>
        </div>
        <div className="text-right shrink-0">
          <span className="text-[10px] font-bold uppercase text-slate-400 block">
            Sugestão Tabela
          </span>
          <span className="text-sm font-black text-slate-900 tabular-nums">
            {formatMoney(unitWithOpcional)}
          </span>
        </div>
      </div>

      {/* Dimensões / Grade */}
      {showDimensions && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-700 flex items-center gap-1.5">
              <Layers size={13} className="text-indigo-600" />
              Dimensões / Grade
            </span>
            <span className="text-[11px] font-medium text-slate-400">
              {group.items.length} {group.items.length === 1 ? 'opção' : 'opções'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {group.items.map((opt, i) => {
              const selected = isSameItem(opt, selectedItem)
              const optPrice = Number(opt.sugestao_vendas) || Number(opt.tabela_vendas_sul) || 0
              const label =
                formatGradeVariacaoLabel(opt.grade, opt.variacao) || opt.sku || `Opção ${i + 1}`

              return (
                <button
                  key={`${opt.product_id}-${opt.variation_id || opt.sku || i}`}
                  type="button"
                  onClick={() => onSelectGradeItem(opt)}
                  className={`!w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition cursor-pointer ${
                    selected
                      ? '!border-blue-900 !bg-blue-50/70 ring-1 ring-blue-900/20'
                      : '!border-slate-200 !bg-white hover:!border-slate-300 hover:!bg-slate-50/60'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`h-4 w-4 rounded flex items-center justify-center shrink-0 border transition ${
                        selected
                          ? 'bg-[#173363] border-[#173363] text-white'
                          : 'bg-white border-slate-300 text-transparent'
                      }`}
                    >
                      <Check size={11} strokeWidth={3} />
                    </span>
                    <span
                      className={`text-xs truncate ${
                        selected ? 'font-bold text-slate-900' : 'font-medium text-slate-700'
                      }`}
                    >
                      {label}
                    </span>
                  </span>
                  <span className="text-[11px] font-bold text-slate-600 tabular-nums shrink-0">
                    {formatMoney(optPrice)}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Opcional / Adicionais */}
      {hasOpcional && (
        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-700 flex items-center gap-1.5">
              <Sparkles size={13} className="text-emerald-600" />
              Opcional / Adicionais
            </span>
            <span className="text-[11px] font-medium text-slate-400">Opcional</span>
          </div>

          <button
            type="button"
            onClick={() => onToggleOpcional(!opcionalSelected)}
            className={`!w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-left transition cursor-pointer ${
              opcionalSelected
                ? '!border-[#173363] !bg-emerald-50/60 ring-1 ring-emerald-500/20'
                : '!border-slate-200 !bg-white hover:!bg-slate-50'
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <span
                className={`h-4 w-4 rounded flex items-center justify-center shrink-0 border transition ${
                  opcionalSelected
                    ? 'bg-[#173363] border-[#173363] text-white'
                    : 'bg-white border-slate-300 text-transparent'
                }`}
              >
                <Check size={11} strokeWidth={3} />
              </span>
              <span
                className={`text-xs ${
                  opcionalSelected ? 'font-bold text-slate-900' : 'font-medium text-slate-700'
                }`}
              >
                {opcNome}
              </span>
            </span>
            <span className="text-xs font-black text-emerald-700 tabular-nums shrink-0">
              + {formatMoney(opcVendaSug)}
            </span>
          </button>
        </div>
      )}

      {/* Quantidade + Total + Confirmar (opcional para fluxos tipo modal/mobile) */}
      {(showQuantityControls || onConfirm) && (
        <div className="pt-2.5 border-t border-slate-100 space-y-3">
          {showQuantityControls && onChangeQuantity && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-bold text-slate-600">Selecione a quantidade:</span>
              <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50">
                <button
                  type="button"
                  onClick={() => onChangeQuantity(Math.max(1, quantity - 1))}
                  className="!w-auto p-2 text-slate-600 hover:text-slate-900"
                >
                  <Minus size={14} />
                </button>
                <span className="px-3 text-sm font-black text-slate-900 tabular-nums">
                  {quantity}
                </span>
                <button
                  type="button"
                  onClick={() => onChangeQuantity(quantity + 1)}
                  className="!w-auto p-2 text-slate-600 hover:text-slate-900"
                >
                  <Plus size={14} />
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-slate-700">Total:</span>
            <span className="text-lg font-black text-slate-900 tabular-nums">
              {formatMoney(totalPreview)}
            </span>
          </div>

          {onConfirm && (
            <button
              type="button"
              onClick={onConfirm}
              className="!w-full py-3 rounded-xl text-xs font-black uppercase tracking-wider text-white transition shadow-sm cursor-pointer"
              style={{ background: '#173363' }}
            >
              {confirmLabel}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
