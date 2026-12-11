import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useEffect } from 'react'
import { AccountSettings, Settings, Verification } from './Account.jsx'
import { Auth, CheckEmail, ConfirmEmail, Landing, Welcome } from './Auth.jsx'
import { AdminLayout, AdminOverview, AdminSettings, AdminUser, AdminUsers } from './Admin.jsx'
import { Analytics, Dashboard } from './Dashboard.jsx'
import { DestinationDetail, DestinationForm, Destinations } from './Destinations.jsx'
import { ApiRunNow, RuleDetail, RuleForm, Rules, RunSplit } from './Rules.jsx'
import { CustomerLayout, DemoProvider, Empty, SessionProvider, useCustomerSession, useDemo } from './shared.jsx'
import { TransactionDetail, Transactions } from './Transactions.jsx'
import { SetupChecklist } from './SalarySetup.jsx'
import '@fontsource-variable/inter/wght.css'
import './styles.css'

function RequireCustomer() {
  const { loading, signedIn } = useCustomerSession()
  const { pathname, search, hash } = useLocation()
  if (loading) return <main className="page"><p role="status">Checking your session…</p></main>
  if (!signedIn) return <Navigate to="/signin" state={{ next: pathname + search + hash }} replace/>
  return <CustomerLayout/>
}

function App() {
  const { state } = useDemo()
  const { pathname } = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  return <Routes>
    <Route path="/" element={<Landing/>}/>
    <Route path="/signin" element={<Auth key="signin"/>}/>
    <Route path="/landing" element={<Landing/>}/>
    <Route path="/signup" element={<Auth key="signup" stage="signup"/>}/>
    <Route path="/check-email" element={<CheckEmail/>}/>
    <Route path="/auth/confirm" element={<ConfirmEmail/>}/>
    <Route path="/verify-email" element={<Auth key="verify" stage="verify"/>}/>
    <Route path="/forgot-password" element={<Auth key="forgot" stage="forgot"/>}/>
    <Route path="/reset-password" element={<Auth key="reset" stage="reset"/>}/>
    <Route path="/admin/signin" element={<Auth key="admin" stage="admin"/>}/>
    <Route element={<RequireCustomer/>}>
      <Route path="/dashboard" element={<Dashboard/>}/>
      <Route path="/setup" element={<Dashboard setup/>}/>
      <Route path="/setup/checklist" element={<SetupChecklist/>}/>
      <Route path="/welcome" element={<Welcome/>}/>
      <Route path="/analytics" element={<Analytics/>}/>
      <Route path="/destinations" element={<Destinations/>}/>
      <Route path="/destinations/wallets/new" element={<DestinationForm key="wallet" type="wallet"/>}/>
      <Route path="/destinations/beneficiaries/new" element={<DestinationForm key="beneficiary" type="beneficiary"/>}/>
      <Route path="/destinations/:id" element={<DestinationDetail/>}/>
      <Route path="/destinations/:id/edit" element={<DestinationForm key={pathname} edit/>}/>
      <Route path="/rules" element={<Rules/>}/>
      <Route path="/rules/new" element={<RuleForm key="new"/>}/>
      <Route path="/rules/:id" element={<RuleDetail/>}/>
      <Route path="/rules/:id/edit" element={<RuleForm key={pathname} edit/>}/>
      <Route path="/rules/run" element={<RunSplit/>}/>
      <Route path="/rules/execute" element={<ApiRunNow/>}/>
      <Route path="/transactions" element={<Transactions/>}/>
      <Route path="/transactions/:id" element={<TransactionDetail/>}/>
      <Route path="/transactions/:id/receipt" element={<TransactionDetail receipt/>}/>
      <Route path="/verification" element={<Verification/>}/>
      <Route path="/settings" element={<Settings/>}/>
      <Route path="/settings/:section" element={<AccountSettings key={pathname}/>}/>
    </Route>
    <Route path="/admin" element={state.adminSignedIn ? <AdminLayout/> : <Navigate to="/admin/signin" replace/>}>
      <Route index element={<AdminOverview/>}/>
      <Route path="users" element={<AdminUsers/>}/>
      <Route path="users/:id" element={<AdminUser key={pathname}/>}/>
      <Route path="settings" element={<AdminSettings/>}/>
    </Route>
    <Route path="*" element={<main className="page"><Empty title="Page unavailable"><Link to="/">Go to homepage</Link></Empty></main>}/>
  </Routes>
}
createRoot(document.getElementById('root')).render(<BrowserRouter><DemoProvider><SessionProvider><App/></SessionProvider></DemoProvider></BrowserRouter>)
