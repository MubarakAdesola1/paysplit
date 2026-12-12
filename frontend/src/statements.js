const statementTimeZone = 'Africa/Lagos'
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: statementTimeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
const amountFormat = new Intl.NumberFormat('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function statementDay(value) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const parts = Object.fromEntries(dayFormat.formatToParts(new Date(value)).map(({ type, value }) => [type, value]))
  return [parts.year, parts.month, parts.day].join('-')
}

export function statementRows(rows, testLedger, from = '', to = '') {
  return rows.filter(row => !testLedger || row.posted).map(row => ({
    reference: row.reference ?? row.id,
    name: row.name,
    date: statementDay(row.date),
    status: row.simulated ? 'Simulated · ' + row.status : row.status,
    amount: Number(row.amount).toFixed(2)
  })).filter(row => (!from || row.date >= from) && (!to || row.date <= to))
}

export function statementCsv(rows) {
  const escape = value => {
    const text = String(value)
    const safe = /^[=+@\-\s]/.test(text) ? "'" + text : text
    return '"' + safe.replaceAll('"', '""') + '"'
  }
  return ['Reference,Destination,Date,Status,Amount (NGN)', ...rows.map(row =>
    [row.reference, row.name, row.date, row.status, row.amount].map(escape).join(',')
  )].join('\r\n')
}

export function downloadStatement(blob, format, testLedger) {
  const href = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = href
  anchor.download = 'paysplit-' + (testLedger ? 'test' : 'demo') + '-transactions.' + format
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(href), 1000)
}

export async function statementPdf(rows, { testLedger, from, to }) {
  const [{ jsPDF }, fontResponse] = await Promise.all([import('jspdf'), fetch(statementFontUrl)])
  if (!fontResponse.ok) throw new Error('The statement font could not be loaded.')
  const font = new Uint8Array(await fontResponse.arrayBuffer())
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' })
  pdf.addFileToVFS('StatementSans.ttf', btoa(Array.from(font, byte => String.fromCharCode(byte)).join('')))
  pdf.addFont('StatementSans.ttf', 'StatementSans', 'normal')
  const columns = [
    { label: 'Reference', x: 14, width: 46 },
    { label: 'Destination', x: 62, width: 43 },
    { label: 'Date', x: 107, width: 24 },
    { label: 'Status', x: 133, width: 32 },
    { label: 'Amount (NGN)', x: 196, width: 30, align: 'right' }
  ]
  let y
  function header() {
    pdf.setTextColor('#15223c')
    pdf.setFont('helvetica', 'bold').setFontSize(19)
    pdf.text('PaySplit transaction statement', 14, 19)
    pdf.setFont('helvetica', 'normal').setFontSize(10)
    const range = !from && !to ? 'All dates' : [from || 'Earliest', to || 'Latest'].join(' to ')
    pdf.text((testLedger ? 'Test ledger' : 'Demo data') + '  |  ' + range + '  |  Africa/Lagos', 14, 27)
    pdf.setFillColor('#eef3fa')
    pdf.rect(12, 33, 186, 9, 'F')
    pdf.setFont('helvetica', 'bold').setFontSize(9)
    for (const column of columns) pdf.text(column.label, column.x, 39, { align: column.align })
    pdf.setFont('StatementSans', 'normal')
    y = 47
  }
  header()
  for (const row of rows) {
    const values = [row.reference, row.name, row.date, row.status, amountFormat.format(Number(row.amount))]
    const cells = columns.map((column, index) => pdf.splitTextToSize(values[index].normalize('NFC'), column.width))
    const height = Math.max(...cells.map(cell => cell.length)) * 4 + 3
    if (y + height > 281) {
      pdf.addPage()
      header()
    }
    cells.forEach((cell, index) => pdf.text(cell, columns[index].x, y, { align: columns[index].align, lineHeightFactor: 1.25 }))
    y += height
    pdf.setDrawColor('#e2e8f0')
    pdf.line(12, y - 3, 198, y - 3)
  }
  const pages = pdf.getNumberOfPages()
  for (let page = 1; page <= pages; page += 1) {
    pdf.setPage(page)
    pdf.setFont('helvetica', 'normal').setFontSize(9)
    pdf.text('Page ' + page + ' of ' + pages, 196, 289, { align: 'right' })
  }
  return pdf.output('blob')
}
import statementFontUrl from './assets/statement-dejavu-sans.ttf?url'
