import { rehearsalOwner, type PortaRule } from './autoPorta'
import { serviceLabel, RJM } from './services'
import { usesMonthlyPair, serviceOrder } from './draft'
import type { Roster, ServiceRow } from '../types/draft'
import { isDate } from './calendar'
import { label, shortDays } from './logic'

const titles = { organistas: 'Escala das Organistas', som: 'Escala do Som', porta: 'Escala das Irmãs da Porta', porteiros: 'Escala dos Porteiros' }
const navy = '#033D60', ink = '#201E1E', muted = '#49656C', mint = '#98CDBD'
const width = 1080, left = 165, right = width - 36
const font = (size: number, bold = false) =>
  (bold ? '700 ' : '400 ') + size + 'px "Novarese Std Book", Verdana, Arial, sans-serif'

function heading(row: ServiceRow) {
  const label = serviceLabel(row.service)
  const services = label.split(' + ')
  const times = row.time.split(/\s*\/\s*/).filter(Boolean)
  if (services.length === times.length && services.length > 1)
    return services.map((s, i) => serviceLabel(s) + ' · ' + times[i]).join('  /  ')
  return [label || 'Serviço a definir', times.join(' / ')].filter(Boolean).join(' · ')
}

function lines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const result: string[] = []
  let line = ''
  for (const word of text.trim().split(/\s+/)) {
    const next = line ? line + ' ' + word : word
    if (ctx.measureText(next).width <= maxWidth) {
      line = next
      continue
    }
    if (line) result.push(line)
    line = ''
    for (const char of word) {
      if (ctx.measureText(line + char).width > maxWidth) {
        result.push(line)
        line = ''
      }
      line += char
    }
  }
  if (line) result.push(line)
  return result
}

// Draw only the assignments. Never serialize the roster, member list or restrictions.
export async function draftPng(roster: Roster, portaRules: PortaRule[] = []): Promise<Blob> {
  if (!roster.rows.length) throw new Error('Inclua pelo menos um serviço antes de gerar a imagem.')
  if (!isDate(roster.month + '-01') || roster.rows.some(r => !isDate(r.date) || !r.date.startsWith(roster.month + '-')))
    throw new Error('Confira as datas dos serviços e o mês da escala.')
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Este navegador não conseguiu preparar a imagem.')
  const rows = [...roster.rows].sort(serviceOrder)
  const month = label(roster.month + '-01')
  const reserve = roster.team === 'porta' ? '' : roster.reserve.trim()
  const assignments = rows.map(row => {
    const grouped = new Map<string, string[]>()
    for (const slot of row.slots) {
      const post = row.service === RJM && slot.post === RJM ? 'Responsável' : slot.post.trim() || 'Posto'
      const names = grouped.get(post) ?? []
      names.push(slot.name.trim() || 'A definir')
      grouped.set(post, names)
    }
    if (roster.team === 'porta' && roster.generated && row.service === 'Ensaio local + culto') {
      grouped.set('Ensaio', [rehearsalOwner(row,portaRules,roster.blocks) || 'A confirmar'])
    }
    if (usesMonthlyPair(roster.team, row)) grouped.set('Dupla do mês', [reserve || 'A definir'])
    if (!grouped.size) grouped.set('Posto', ['A definir'])
    const title = heading(row)
    const available = right - left
    ctx.font = font(36, true)
    // Keep the long meeting name and its time together if they fit at 32–36 px.
    const size = Math.max(32, Math.min(36, Math.floor(36 * available / ctx.measureText(title).width)))
    ctx.font = font(size, true)
    const service = lines(ctx, title, available)
    const positions = Array.from(grouped, ([post, names]) => {
      ctx.font = font(30)
      const labels = lines(ctx, post, 283)
      ctx.font = font(36, true)
      const people = lines(ctx, names.join(' · '), right - 468)
      return { labels, people, height: Math.max(labels.length, people.length) * 44 }
    })
    const height = 44 + service.length * 46 + positions.reduce((size, p) => size + p.height, 0)
    return { date: row.date, service, size, positions, height }
  })
  ctx.font = font(38, true)
  const reserveNames = lines(ctx, reserve, width - 80)
  const header = 236
  const height = header + assignments.reduce((h, r) => h + r.height, 0) +
    (reserve ? 100 + reserveNames.length * 48 : 0) + 16
  // Stay within mobile canvas limits even for a month with many posts and long names.
  const scale = Math.min(1, 8192 / height)
  canvas.width = Math.ceil(width * scale)
  canvas.height = Math.ceil(height * scale)
  ctx.scale(scale, scale)
  const rect = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }
  const write = (text: string, x: number, y: number, size: number, color: string, bold = false) => {
    ctx.fillStyle = color
    ctx.font = font(size, bold)
    ctx.fillText(text, x, y)
  }
  rect(0, 0, width, height, '#FFFFFF')
  rect(0, 0, width, header, navy)
  write('CCB Jardim Presidente', 40, 57, 35, '#FFFFFF')
  ctx.textAlign = 'right'
  write('PRÉVIA DO APLICATIVO', right, 57, 28, mint, true)
  ctx.textAlign = 'left'
  write(titles[roster.team], 40, 139, 62, '#FFFFFF', true)
  write(month[0].toUpperCase() + month.slice(1), 40, 201, 39, mint)
  rect(0, header - 7, width, 7, mint)

  let y = header
  for (const [i, row] of assignments.entries()) {
    if (i % 2) rect(0, y, width, row.height, 'rgba(205,212,220,.2)')
    rect(0, y, left - 24, row.height, 'rgba(3,61,96,.06)')
    ctx.textAlign = 'center'
    write(row.date.slice(-2), 70, y + 65, 53, navy, true)
    write(shortDays[new Date(row.date + 'T00:00:00Z').getUTCDay()], 70, y + 107, 33, muted)
    ctx.textAlign = 'left'
    let baseline = y + 51
    for (const service of row.service) {
      write(service, left, baseline, row.size, navy, true)
      baseline += 46
    }
    for (const pos of row.positions) {
      pos.labels.forEach((s, n) => write(s, left, baseline + n * 44, 30, muted))
      pos.people.forEach((s, n) => write(s, 468, baseline + n * 44, 36, ink, true))
      baseline += pos.height
    }
    y += row.height
    rect(0, y - 2, width, 2, '#CDD4DC')
  }
  if (reserve) {
    rect(0, y, width, height - y, 'rgba(152,205,189,.32)')
    write(roster.team === 'som' ? 'Responsável pelos extras' : 'Dupla da R.J.M. e cultos extras', 40, y + 52, 32, navy)
    reserveNames.forEach((s, i) => write(s, 40, y + 105 + i * 48, 38, ink, true))
  }
  rect(0, height - 16, width, 16, navy)
  try {
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Não foi possível gerar a imagem.')), 'image/png')
    })
  } finally {
    canvas.width = canvas.height = 0
  }
}
