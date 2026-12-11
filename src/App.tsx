import { lazy, Suspense } from 'react'
import { useUser } from './hooks/useClerkCompat'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AllowedEmailGuard } from './components/AllowedEmailGuard'
import { AppLayout } from './components/AppLayout'
import { RequireAuth } from './components/RequireAuth'
import { RequireFullHubAccess } from './components/RequireFullHubAccess'
import { RequireProjectsAccess } from './components/RequireProjectsAccess'
import { RequireTasksHomologAccess } from './components/RequireTasksHomologAccess'
import { clerkEmailCandidates } from './lib/clerkEmails'
import {
  getStoredHubChoice,
  isBemAvivOnlyUser,
  isMultiSystemUser,
} from './lib/userAccess'

const SignInPage = lazy(() => import('./pages/SignInPage').then((m) => ({ default: m.SignInPage })))
const SignUpPage = lazy(() => import('./pages/SignUpPage').then((m) => ({ default: m.SignUpPage })))
const Dashboard = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.Dashboard })))
const BankAccounts = lazy(() => import('./pages/BankAccounts').then((m) => ({ default: m.BankAccounts })))
const Categories = lazy(() => import('./pages/Categories').then((m) => ({ default: m.Categories })))
const FamilyMembers = lazy(() => import('./pages/FamilyMembersPage').then((m) => ({ default: m.FamilyMembersPage })))
const CashflowPage = lazy(() => import('./pages/CashflowPage').then((m) => ({ default: m.CashflowPage })))
const CreditCardsPage = lazy(() => import('./pages/CreditCardsPage').then((m) => ({ default: m.CreditCardsPage })))
const CardInvoicesPage = lazy(() => import('./pages/CardInvoicesPage').then((m) => ({ default: m.CardInvoicesPage })))
const InvoiceDetailPage = lazy(() => import('./pages/InvoiceDetailPage').then((m) => ({ default: m.InvoiceDetailPage })))
const BemAvivClientesPage = lazy(() => import('./pages/BemAvivClientesPage').then((m) => ({ default: m.BemAvivClientesPage })))
const BemAvivFollowupPage = lazy(() => import('./pages/BemAvivFollowupPage').then((m) => ({ default: m.BemAvivFollowupPage })))
const BemAvivFollowupSchedulePage = lazy(() =>
  import('./pages/BemAvivFollowupSchedulePage').then((m) => ({ default: m.BemAvivFollowupSchedulePage })),
)
const BemAvivFollowupProdutividadePage = lazy(() =>
  import('./pages/BemAvivFollowupProdutividadePage').then((m) => ({ default: m.BemAvivFollowupProdutividadePage })),
)
const BemAvivProdutosPage = lazy(() => import('./pages/BemAvivProdutosPage').then((m) => ({ default: m.BemAvivProdutosPage })))
const BemAvivProdutosCatalogoPage = lazy(() =>
  import('./pages/BemAvivProdutosCatalogoPage').then((m) => ({ default: m.BemAvivProdutosCatalogoPage })),
)
const BemAvivPedidosPage = lazy(() => import('./pages/BemAvivPedidosPage').then((m) => ({ default: m.BemAvivPedidosPage })))
const BemAvivNovoPedidoPage = lazy(() => import('./pages/BemAvivNovoPedidoPage').then((m) => ({ default: m.BemAvivNovoPedidoPage })))
const BemAvivCategoriasPage = lazy(() => import('./pages/BemAvivCategoriasPage').then((m) => ({ default: m.BemAvivCategoriasPage })))
const BemAvivTabelaPrecoCatalogoPage = lazy(() =>
  import('./pages/BemAvivTabelaPrecoCatalogoPage').then((m) => ({ default: m.BemAvivTabelaPrecoCatalogoPage })),
)
const BemAvivCatalogosPrecoPage = lazy(() => import('./pages/BemAvivCatalogosPrecoPage').then((m) => ({ default: m.BemAvivCatalogosPrecoPage })))
const BemAvivCatalogoPrecoDetailPage = lazy(() => import('./pages/BemAvivCatalogoPrecoDetailPage').then((m) => ({ default: m.BemAvivCatalogoPrecoDetailPage })))
const BemAvivCatalogoMatrizBlocoPage = lazy(() => import('./pages/BemAvivCatalogoMatrizBlocoPage').then((m) => ({ default: m.BemAvivCatalogoMatrizBlocoPage })))
const BemAvivEmpresaPage = lazy(() => import('./pages/BemAvivEmpresaPage').then((m) => ({ default: m.BemAvivEmpresaPage })))
const BemAvivHomePage = lazy(() => import('./pages/BemAvivHomePage').then((m) => ({ default: m.BemAvivHomePage })))
const BemAvivPedidoPrintPage = lazy(() => import('./pages/BemAvivPedidoPrintPage').then((m) => ({ default: m.BemAvivPedidoPrintPage })))
const BemAvivRelatoriosPage = lazy(() => import('./pages/BemAvivRelatoriosPage').then((m) => ({ default: m.BemAvivRelatoriosPage })))

const AgendaPage = lazy(() => import('./pages/AgendaPage').then((m) => ({ default: m.AgendaPage })))
const TasksPage = lazy(() => import('./pages/TasksPage').then((m) => ({ default: m.TasksPage })))
const SystemChooserPage = lazy(() =>
  import('./pages/SystemChooserPage').then((m) => ({ default: m.SystemChooserPage })),
)
const CalculadoraOrcamentoPage = lazy(() =>
  import('./pages/CalculadoraOrcamentoPage').then((m) => ({ default: m.CalculadoraOrcamentoPage })),
)
const ProjectsHubPage = lazy(() => import('./pages/ProjectsHubPage').then((m) => ({ default: m.ProjectsHubPage })))
const ProjectNotesPage = lazy(() => import('./pages/ProjectNotesPage').then((m) => ({ default: m.ProjectNotesPage })))
const ProjectKanbanPage = lazy(() => import('./pages/ProjectKanbanPage').then((m) => ({ default: m.ProjectKanbanPage })))
const ProjectBacklogPage = lazy(() => import('./pages/ProjectBacklogPage').then((m) => ({ default: m.ProjectBacklogPage })))
const ProjectSprintsPage = lazy(() => import('./pages/ProjectSprintsPage').then((m) => ({ default: m.ProjectSprintsPage })))
const ProjectActivitiesPage = lazy(() => import('./pages/ProjectActivitiesPage').then((m) => ({ default: m.ProjectActivitiesPage })))
const ProjectClientsPage = lazy(() => import('./pages/ProjectClientsPage').then((m) => ({ default: m.ProjectClientsPage })))
const ProjectAssigneesPage = lazy(() => import('./pages/ProjectAssigneesPage').then((m) => ({ default: m.ProjectAssigneesPage })))

// V2 Imports
// V2 Orçamento Mobile
const V2OrcamentoGuard = lazy(() => import('./v2/orcamento/guards/V2OrcamentoGuard').then((m) => ({ default: m.V2OrcamentoGuard })))
const V2OrcamentoLayout = lazy(() => import('./v2/orcamento/layouts/V2OrcamentoLayout').then((m) => ({ default: m.V2OrcamentoLayout })))
const V2OrcamentoTabelaPrecoPage = lazy(() => import('./v2/orcamento/pages/V2OrcamentoTabelaPrecoPage').then((m) => ({ default: m.V2OrcamentoTabelaPrecoPage })))
const V2OrcamentoListaPage = lazy(() => import('./v2/orcamento/pages/V2OrcamentoListaPage').then((m) => ({ default: m.V2OrcamentoListaPage })))
const V2OrcamentoFormPage = lazy(() => import('./v2/orcamento/pages/V2OrcamentoFormPage').then((m) => ({ default: m.V2OrcamentoFormPage })))
const V2OrcamentoClientesCrmPage = lazy(() => import('./v2/orcamento/pages/V2OrcamentoClientesCrmPage').then((m) => ({ default: m.V2OrcamentoClientesCrmPage })))
const V2SignInPage = lazy(() => import('./v2/pages/V2SignInPage').then((m) => ({ default: m.V2SignInPage })))
const V2AppLayout = lazy(() => import('./v2/components/V2AppLayout').then((m) => ({ default: m.V2AppLayout })))
const V2AdminUsersPage = lazy(() => import('./v2/pages/V2AdminUsersPage').then((m) => ({ default: m.V2AdminUsersPage })))
const V2AdmPage = lazy(() => import('./v2/pages/V2AdmPage').then((m) => ({ default: m.V2AdmPage })))
const V2AdminGuard = lazy(() => import('./v2/guards/V2AdminGuard').then((m) => ({ default: m.V2AdminGuard })))
const V2WelcomePage = lazy(() => import('./v2/pages/V2WelcomePage').then((m) => ({ default: m.V2WelcomePage })))
const V2ClientesPage = lazy(() => import('./v2/pages/V2ClientesPage').then((m) => ({ default: m.V2ClientesPage })))
const V2SettingsPage = lazy(() => import('./v2/pages/V2SettingsPage').then((m) => ({ default: m.V2SettingsPage })))
const V2ProdutosPage = lazy(() => import('./v2/pages/V2ProdutosPage').then((m) => ({ default: m.V2ProdutosPage })))
const V2TabelaPrecoPage = lazy(() => import('./v2/pages/V2TabelaPrecoPage').then((m) => ({ default: m.V2TabelaPrecoPage })))
const V2PedidoCompraPage = lazy(() => import('./v2/pages/V2PedidoCompraPage').then((m) => ({ default: m.V2PedidoCompraPage })))
const V2PedidoVendasPage = lazy(() => import('./v2/pages/V2PedidoVendasPage').then((m) => ({ default: m.V2PedidoVendasPage })))
const V2EstoquePage = lazy(() => import('./v2/pages/V2EstoquePage').then((m) => ({ default: m.V2EstoquePage })))
const V2ContasPagarPage = lazy(() => import('./v2/pages/V2ContasPagarPage').then(m => ({ default: m.V2ContasPagarPage })))
const V2PainelVendasPage = lazy(() => import('./v2/pages/V2PainelVendasPage').then(m => ({ default: m.V2PainelVendasPage })))
const V2CrmPage = lazy(() => import('./v2/pages/V2CrmPage').then(m => ({ default: m.V2CrmPage })))
const V2TagsPage = lazy(() => import('./v2/pages/V2TagsPage').then(m => ({ default: m.V2TagsPage })))
const V2RelatoriosPage = lazy(() => import('./v2/pages/V2RelatoriosPage').then(m => ({ default: m.V2RelatoriosPage })))

function HomeRedirect() {
  const { user } = useUser()
  const emails = clerkEmailCandidates(user)

  if (isBemAvivOnlyUser(emails)) {
    return <Navigate to="/bem-aviv" replace />
  }
  if (isMultiSystemUser(emails)) {
    const choice = getStoredHubChoice()
    if (choice === 'lsh') return <Navigate to="/lsh/resumo" replace />
    if (choice === 'bem-aviv') return <Navigate to="/bem-aviv" replace />
    if (choice === 'projetos') return <Navigate to="/projetos" replace />
    return <Navigate to="/escolher-sistema" replace />
  }
  return <Navigate to="/lsh/resumo" replace />
}

export default function App() {
  return (
    <Suspense fallback={<p className="text-sm text-slate-500 p-4">Carregando módulo...</p>}>
      <Routes>
        {/* Redirecionamento da raiz / direto para /v2/login */}
        <Route path="/" element={<Navigate to="/v2/login" replace />} />
        {/* Rotas V2 */}
        {/* Módulo Orçamento Mobile */}
        <Route path="/v2/orcamento/login" element={<V2SignInPage variant="orcamento" />} />
        <Route element={<V2OrcamentoGuard />}>
          <Route element={<V2OrcamentoLayout />}>
            <Route path="/v2/orcamento" element={<Navigate to="/v2/orcamento/tabela-preco" replace />} />
            <Route path="/v2/orcamento/tabela-preco" element={<V2OrcamentoTabelaPrecoPage />} />
            <Route path="/v2/orcamento/propostas" element={<V2OrcamentoListaPage />} />
            <Route path="/v2/orcamento/propostas/nova" element={<V2OrcamentoFormPage />} />
            <Route path="/v2/orcamento/propostas/:id" element={<V2OrcamentoFormPage />} />
            <Route path="/v2/orcamento/clientes" element={<V2OrcamentoClientesCrmPage />} />
            <Route path="/v2/orcamento/*" element={<Navigate to="/v2/orcamento/tabela-preco" replace />} />
          </Route>
        </Route>
        <Route path="/v2/login" element={<V2SignInPage />} />
        <Route path="/v2/admin/usuarios" element={<V2AdminUsersPage />} />
        <Route
          path="/adm"
          element={
            <V2AdminGuard>
              <V2AdmPage />
            </V2AdminGuard>
          }
        />
        <Route element={<V2AppLayout />}>
          <Route path="/v2" element={<Navigate to="/v2/inicio" replace />} />
          <Route path="/v2/inicio" element={<V2WelcomePage />} />
          <Route path="/v2/painel-vendas" element={<V2PainelVendasPage />} />
          <Route path="/v2/clientes" element={<V2ClientesPage />} />
          <Route path="/v2/produtos" element={<V2ProdutosPage />} />
          <Route path="/v2/tabela-preco" element={<V2TabelaPrecoPage />} />
          <Route path="/v2/pedido-compra" element={<V2PedidoCompraPage />} />
          <Route path="/v2/propostas" element={<V2PedidoVendasPage modo="propostas" />} />
          <Route path="/v2/pedidos-venda" element={<V2PedidoVendasPage modo="pedidos" />} />
          <Route path="/v2/propostas-vendas" element={<Navigate to="/v2/propostas" replace />} />
          <Route path="/v2/pedido-vendas" element={<Navigate to="/v2/pedidos-venda" replace />} />
          <Route path="/v2/pedido-vendas-distribuidor" element={<Navigate to="/v2/pedidos-venda" replace />} />
          <Route path="/v2/estoque" element={<V2EstoquePage />} />
          <Route path="/v2/configuracoes" element={<V2SettingsPage />} />
          <Route path="/v2/contas-pagar" element={<V2ContasPagarPage />} />
          <Route path="/v2/tags" element={<V2TagsPage />} />
          <Route path="/v2/crm" element={<V2CrmPage />} />
          <Route path="/v2/crm/visao-geral" element={<V2CrmPage />} />
          <Route path="/v2/crm/follow-up" element={<V2CrmPage />} />
          <Route path="/v2/crm/produtividade" element={<V2CrmPage />} />
          <Route path="/v2/crm/atividades" element={<V2CrmPage />} />
          <Route path="/v2/relatorios" element={<V2RelatoriosPage />} />
        </Route>

        <Route path="/sign-in/*" element={<SignInPage />} />
        <Route path="/sign-up/*" element={<SignUpPage />} />
        <Route path="/bem-aviv/pedidos/imprimir/:orderId" element={<BemAvivPedidoPrintPage />} />
        <Route element={<RequireAuth />}>
          <Route element={<AllowedEmailGuard />}>
            
            <Route element={<AppLayout />}>
              <Route path="/" element={<HomeRedirect />} />
              <Route path="/inicio" element={<HomeRedirect />} />
              <Route path="/escolher-sistema" element={<SystemChooserPage />} />
              <Route path="/calculadora-orcamento" element={<CalculadoraOrcamentoPage />} />
              <Route path="/bem-aviv" element={<BemAvivHomePage />} />
              <Route path="/bem-aviv/clientes" element={<BemAvivClientesPage />} />
              <Route path="/bem-aviv/agenda" element={<Navigate to="/bem-aviv/follow-up" replace />} />
              <Route path="/bem-aviv/follow-up/agendar/:clientId" element={<BemAvivFollowupSchedulePage />} />
              <Route path="/bem-aviv/follow-up" element={<BemAvivFollowupPage />} />
              <Route path="/bem-aviv/follow-up/produtividade" element={<BemAvivFollowupProdutividadePage />} />
              <Route path="/bem-aviv/produtos-catalogo" element={<BemAvivProdutosCatalogoPage />} />
              <Route path="/bem-aviv/produtos" element={<BemAvivProdutosPage />} />
              <Route path="/bem-aviv/produtos/plataforma-de-descanso" element={<BemAvivProdutosPage />} />
              <Route path="/bem-aviv/produtos/cabeceiras" element={<BemAvivProdutosPage />} />
              <Route path="/bem-aviv/produtos/bases-camas" element={<BemAvivProdutosPage />} />
              <Route path="/bem-aviv/produtos/acessorios" element={<BemAvivProdutosPage />} />
              <Route path="/bem-aviv/pedidos/novo" element={<BemAvivNovoPedidoPage />} />
              <Route path="/bem-aviv/pedidos/editar/:orderId" element={<BemAvivNovoPedidoPage />} />
              <Route path="/bem-aviv/pedidos" element={<BemAvivPedidosPage />} />
              <Route path="/bem-aviv/categorias" element={<BemAvivCategoriasPage />} />
              <Route path="/bem-aviv/tabela-preco" element={<Navigate to="/bem-aviv/tabela-preco-catalogo" replace />} />
              <Route path="/bem-aviv/tabela-preco-catalogo" element={<BemAvivTabelaPrecoCatalogoPage />} />
              <Route path="/bem-aviv/catalogos-preco" element={<BemAvivCatalogosPrecoPage />} />
              <Route path="/bem-aviv/catalogos-preco/:catalogId" element={<BemAvivCatalogoPrecoDetailPage />} />
              <Route path="/bem-aviv/catalogos-preco/:catalogId/bloco/:blockId" element={<BemAvivCatalogoMatrizBlocoPage />} />
              <Route path="/bem-aviv/empresas" element={<BemAvivEmpresaPage />} />
              <Route path="/bem-aviv/relatorios" element={<BemAvivRelatoriosPage />} />

              <Route element={<RequireFullHubAccess />}>
                <Route path="/lsh/inicio" element={<Navigate to="/lsh/resumo" replace />} />
                <Route element={<RequireProjectsAccess />}>
                  <Route path="/projetos" element={<ProjectsHubPage />} />
                  <Route path="/projetos/kanban" element={<ProjectKanbanPage />} />
                  <Route path="/projetos/backlog" element={<ProjectBacklogPage />} />
                  <Route path="/projetos/clientes" element={<ProjectClientsPage />} />
                  <Route path="/projetos/responsaveis" element={<ProjectAssigneesPage />} />
                  <Route path="/projetos/sprints" element={<ProjectSprintsPage />} />
                  <Route path="/projetos/atividades" element={<ProjectActivitiesPage />} />
                  <Route path="/projetos/anotacoes" element={<ProjectNotesPage />} />
                </Route>
                <Route path="/lsh/resumo" element={<Dashboard />} />
                <Route path="/lsh/contas-bancarias" element={<BankAccounts />} />
                <Route path="/lsh/categorias" element={<Categories />} />
                <Route path="/lsh/familiares" element={<FamilyMembers />} />
                <Route path="/lsh/fluxo" element={<CashflowPage />} />
                <Route path="/lsh/cartoes" element={<CreditCardsPage />} />
                <Route path="/lsh/cartoes/:cardId" element={<CardInvoicesPage />} />
                <Route path="/lsh/cartoes/:cardId/faturas/:invoiceId" element={<InvoiceDetailPage />} />
                <Route element={<RequireTasksHomologAccess />}>
                  <Route path="/lsh/agenda" element={<AgendaPage />} />
                  <Route path="/lsh/tarefas" element={<TasksPage />} />
                </Route>

                <Route path="/contas-bancarias" element={<Navigate to="/lsh/contas-bancarias" replace />} />
                <Route path="/categorias" element={<Navigate to="/lsh/categorias" replace />} />
                <Route path="/fluxo" element={<Navigate to="/lsh/fluxo" replace />} />
                <Route path="/cartoes" element={<Navigate to="/lsh/cartoes" replace />} />
                <Route element={<RequireTasksHomologAccess />}>
                  <Route path="/agenda" element={<Navigate to="/lsh/agenda" replace />} />
                  <Route path="/tarefas" element={<Navigate to="/lsh/tarefas" replace />} />
                </Route>
                <Route path="/cartoes/:cardId" element={<CardInvoicesPage />} />
                <Route path="/cartoes/:cardId/faturas/:invoiceId" element={<InvoiceDetailPage />} />
              </Route>
            </Route>
          </Route>
        </Route>
      </Routes>
    </Suspense>
  )
}

