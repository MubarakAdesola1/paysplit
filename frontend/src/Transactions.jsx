import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowDownToLine, ArrowUpRight, Search, X } from 'lucide-react'
import { dateLabel, money } from './demo.js'
import { Dialog, Empty, Next, PageTitle, Status, useDemo } from './shared.jsx'
import { ApiCollectionStatus } from './Destinations.jsx'
import { useApiCollection } from './useApiWallets.js'
import { demoModeEnabled, listTransactionHistory, walletApiMode } from './walletApi.js'
import { downloadStatement, statementCsv, statementPdf, statementRows } from './statements.js'
import backIcon from './assets/otp-back.svg'

export function exportLedger(rows, testLedger = false) {
  downloadStatement(new Blob([statementCsv(statementRows(rows, testLedger))], { type: 'text/csv;charset=utf-8' }), 'csv', testLedger)
}

function StatementDialog({ rows = [], testLedger, onClose }) {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [format, setFormat] = useState('csv')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const invalid = from && to && from > to
  const selected = invalid ? [] : statementRows(rows, testLedger, from, to)

  async function download(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const file = format === 'pdf' ? await statementPdf(selected, { testLedger, from, to }) :
        new Blob([statementCsv(selected)], { type: 'text/csv;charset=utf-8' })
      downloadStatement(file, format, testLedger)
    } catch {
      setError('The statement could not be created. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return <Dialog title="Export Statement" onClose={onClose}>
    <form onSubmit={download} className="form-grid">
      <div className="form-grid two">
        <label>From date<input type="date" value={from} onChange={event => setFrom(event.target.value)}/></label>
        <label>To date<input type="date" value={to} onChange={event => setTo(event.target.value)}/></label>
      </div>
      <label>Format<select value={format} onChange={event => setFormat(event.target.value)}><option value="csv">CSV</option><option value="pdf">PDF</option></select></label>
      {invalid ? <p role="alert">The end date must be on or after the start date.</p> :
        <p className="muted" role="status">{selected.length ? selected.length + (selected.length === 1 ? ' transaction' : ' transactions') + ' · Africa/Lagos' : 'No transactions in this date range.'}</p>}
      {error && <p role="alert">{error}</p>}
      <div className="actions form-actions"><button className="primary" disabled={busy || !selected.length}><ArrowDownToLine size={16}/> {busy ? 'Preparing statement…' : 'Download statement'}</button></div>
    </form>
  </Dialog>
}

export function StatementExport({ rows, testLedger = false, children, ...props }) {
  const [open, setOpen] = useState(false)
  return <>
    <button {...props} onClick={() => setOpen(true)}>{children}</button>
    {open && <StatementDialog rows={rows} testLedger={testLedger} onClose={() => setOpen(false)}/>}
  </>
}

export function Ledger({ title, rows, compact = false, focusSearch = false, showReference = !compact, mobileExport, testLedger = false }) {
  const { state } = useDemo()
  const [query, setQuery] = useState('')
  const [type, setType] = useState('all')
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(1)
  const matches = rows.map(row => ({
    ...row,
    destination: testLedger ? { type: row.destinationType, name: row.name, category: { beneficiary: 'Beneficiary', wallet: 'Wallet', salary: 'Salary' }[row.destinationType] } :
      state.destinations.find(item => item.id === row.destinationId)
  })).filter(row =>
    (type === 'all' || row.destination?.type === type) && (status === 'all' || row.status === status) &&
    [row.reference, row.id, row.name, row.destination?.name, row.destination?.category].some(value => value?.toLowerCase().includes(query.trim().toLowerCase()))
  )
  const limit = compact ? 3 : 10
  const pages = Math.max(1, Math.ceil(matches.length / limit))
  const current = Math.min(page, pages)
  const visible = matches.slice((current - 1) * limit, current * limit)
  return <section className="panel ledger">
    <div className="between panel-heading"><h2>{title}</h2><div className="actions toolbar">
      <label className="search"><Search size={17}/><span className="sr-only">Search {title}</span><input autoFocus={focusSearch} type="search" placeholder="Search" value={query} onChange={event => { setQuery(event.target.value); setPage(1) }}/></label>
      <div className="segments" aria-label="Destination filter">{[['all', compact ? 'All Transactions' : 'All'], ['wallet', 'Wallets'], ['beneficiary', 'Beneficiaries']].map(([value, label]) => <button key={value} aria-pressed={type === value} onClick={() => { setType(value); setPage(1) }}>{label}</button>)}</div>
      {!compact && <select aria-label="Status" value={status} onChange={event => { setStatus(event.target.value); setPage(1) }}><option value="all">All statuses</option>{(testLedger ? ['Posted', 'Awaiting payout integration', 'Payout queued', 'Payout pending', 'Payout succeeded', 'Payout failed', 'Payout reversed', 'Skipped'] : ['Successful', 'Pending', 'Failed', 'Skipped']).map(value => <option key={value}>{value}</option>)}</select>}
      {mobileExport && <button className="primary mobile-ledger-export" onClick={mobileExport}><ArrowDownToLine size={16}/> Export Statement</button>}
    </div></div>
    {visible.length ? <><div className="table-wrap" tabIndex={0} role="region" aria-label={title}><table><thead><tr>{showReference && <th>Reference</th>}<th>Destination / Rule</th><th>Category</th><th>Date</th><th>Status</th><th>Amount</th><th><span className="sr-only">Details</span></th></tr></thead>
      <tbody>{visible.map(row => <tr key={row.id}>{showReference && <td>{row.reference ?? row.id}</td>}<td><span className="transaction-name"><ArrowUpRight size={17}/>{row.destination?.name ?? row.name}</span></td><td><span className="tag">{row.destination?.category ?? 'Salary'}</span></td><td>{dateLabel(row.date)}</td><td><Status>{row.status}</Status></td><td className="blue">{money(row.amount)}</td><td><Link className="icon-button bare" aria-label={'View transaction ' + row.id} to={'/transactions/' + row.id}><Next/></Link></td></tr>)}</tbody>
    </table></div><ul className="ledger-list" aria-label={title}>{visible.map(row => <li key={row.id}><Link aria-label={'View transaction ' + row.id} to={'/transactions/' + row.id}><ArrowUpRight size={19}/><span><strong>{row.destination?.name ?? row.name}</strong><small>{dateLabel(row.date)} · {row.destination?.category ?? 'Salary'}</small></span><span><strong>{money(row.amount)}</strong><Status>{row.status}</Status></span></Link></li>)}</ul></> : <Empty title={rows.length ? 'No matching transactions' : 'No transactions yet'}>{rows.length ? 'Try a different search or filter.' : testLedger ? 'Test deposits and split outcomes will appear here.' : 'Demo salary splits will appear here.'}</Empty>}
    <div className="between panel-footer"><span>{visible.length ? 'Showing ' + ((current - 1) * limit + 1) + '–' + ((current - 1) * limit + visible.length) + ' of ' + matches.length + ' entries' : '0 entries'}</span>
      {compact ? <Link to="/transactions">View Full Ledger <Next/></Link> : pages > 1 && <div className="actions"><button disabled={current === 1} onClick={() => setPage(current - 1)}>Previous</button><span>{current} / {pages}</span><button disabled={current === pages} onClick={() => setPage(current + 1)}>Next</button></div>}
    </div>
  </section>
}
export function Transactions({ remote: inherited } = {}) {
  const { state } = useDemo()
  const [params] = useSearchParams()
  const own = useApiCollection(walletApiMode && !inherited, listTransactionHistory)
  const remote = inherited ?? own
  const rows = walletApiMode ? remote.items : state.ledger
  const [exportOpen, setExportOpen] = useState(false)
  const openExport = () => setExportOpen(true)
  return <div className="page transactions-page"><PageTitle title={<><span className="transaction-desktop-title">Transactions</span><span className="transaction-mobile-title">History</span></>}>{rows && <button className="primary desktop-ledger-export" onClick={openExport}><ArrowDownToLine size={16}/> Export Statement</button>}</PageTitle>
    <p className="crumb"><Link to="/dashboard">Dashboard</Link> / Transactions</p>
    {(demoModeEnabled || rows?.some(row => row.simulated)) && <p className="muted">Ledger includes simulated activity</p>}
    {rows ? <Ledger title="Transactions & Splits History" rows={rows} focusSearch={params.has('search')} mobileExport={openExport} testLedger={walletApiMode}/> :
      <ApiCollectionStatus result={remote} label="transaction history"/>}
    {exportOpen && rows && <StatementDialog rows={rows} testLedger={walletApiMode} onClose={() => setExportOpen(false)}/>}
  </div>
}
export function TransactionDetail({ receipt = false }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const { state } = useDemo()
  const remote = useApiCollection(walletApiMode, listTransactionHistory)
  const rows = walletApiMode ? remote.items : state.ledger
  const row = rows?.find(item => item.id === id)
  const destination = walletApiMode ? null : state.destinations.find(item => item.id === row?.destinationId)
  const type = row?.destinationType ?? destination?.type
  const canReceipt = !walletApiMode || row?.posted
  return <><Transactions remote={walletApiMode ? remote : undefined}/>
    <Dialog title={receipt ? 'Transaction Receipt' : 'Transaction Details'} className={'sheet-dialog transaction-sheet' + (receipt ? ' receipt-dialog' : '')} onClose={() => navigate(receipt ? '/transactions/' + id : '/transactions')} closeIcon={<><X className="transaction-desktop-title" size={20}/><img className="transaction-mobile-title" src={backIcon} alt=""/></>}>
      {!rows ? <ApiCollectionStatus result={remote} label="transaction"/> : row && (!receipt || canReceipt) ? <section className="receipt">
        <div className="receipt-summary">
          <span className="receipt-amount-label">{row.status === 'Successful' ? 'Total Disbursed Amount' : row.posted ? 'Posted Amount' : 'Transaction Amount'}</span>
          <span className="tag receipt-mobile-category">{destination?.category ?? (type === 'wallet' ? 'Wallet' : type === 'beneficiary' ? 'Beneficiary' : 'Salary')}</span>
          <strong className="amount">{money(row.amount)}</strong><Status>{row.status === 'Successful' ? 'Success' : row.status}</Status>
        </div>
        <dl className="receipt-details">{[
          ['Recipient / Destination', destination?.name ?? row.name],
          ['Destination Type', type === 'wallet' ? 'Wallet' : type === 'beneficiary' ? 'Beneficiary' : 'Salary'],
          ['Timestamp', row.date.includes('T') ? new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Lagos' }).format(new Date(row.date)) : dateLabel(row.date)],
          [canReceipt ? 'Settlement Reference' : 'Outcome Reference', row.reference ?? row.id]
        ].map(([label, value]) => <div key={label} className="between"><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        <p className="muted receipt-note">{!walletApiMode || row.simulated ? 'Simulated PaySplit transaction' : canReceipt ? 'PaySplit test ledger posting' : 'PaySplit test split outcome'}{row.note ? ' · ' + row.note : ''}</p>
        {canReceipt && <div className="actions form-actions receipt-actions">{receipt ? <><button onClick={() => window.print()}>Print receipt</button><button className="primary" onClick={() => exportLedger([row], walletApiMode)}><ArrowDownToLine size={16}/> Export</button></> : <Link className="button primary" to={'/transactions/' + id + '/receipt'}>View Receipt <Next/></Link>}</div>}
      </section> : <Empty title="Transaction unavailable">{walletApiMode ? 'Receipts are available for your posted transactions.' : 'This reference does not exist in your demo history.'}</Empty>}
    </Dialog>
  </>
}
