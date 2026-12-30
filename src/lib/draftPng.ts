import type { PortaRule } from './autoPorta.ts'
import type { Roster } from '../types/draft.ts'
import { label } from './logic.ts'
import { printTable, type Table } from './printTable.ts'

const titles = { organistas: 'Escala das Organistas', som: 'Escala do Som', porta: 'Escala das Irmãs da Porta', porteiros: 'Escala dos Porteiros' }
const navy = '#033D60', ink = '#201E1E', muted = '#49656C', mint = '#98CDBD'
const header = 148, headingHeight = 72
const font = (size:number, bold:boolean) =>
  (bold ? '700 ' : '400 ') + size + 'px "Novarese Std Book", Verdana, Arial, sans-serif'

type Cell = { lines:string[]; size:number; step:number; bold:boolean }
function fit(ctx:CanvasRenderingContext2D, value:string, span:number, size:number, bold:boolean, min=30):Cell {
  const parts = value.split('\n')
  const limit = span - 28
  ctx.font = font(size,bold)
  const longest = Math.max(...parts.map(line => ctx.measureText(line).width))
  const wordWidth = Math.max(1,...parts.flatMap(part=>part.split(/\s+/).map(word=>ctx.measureText(word).width)))
  const floor = Math.max(25,Math.min(min,Math.floor(size*limit/wordWidth)))
  const px = Math.min(size,Math.max(floor,Math.floor(size * limit / Math.max(1,longest))))
  ctx.font = font(px,bold)
  const lines:string[] = []
  for (const part of parts) {
    let line = ''
    for (const word of part.split(/\s+/)) {
      const next = line ? line + ' ' + word : word
      if (ctx.measureText(next).width <= limit) { line = next; continue }
      if (line) lines.push(line.replace(/ ·$/, ''))
      line = ''
      if (word==='·') continue
      for (const char of word) {
        if (line && ctx.measureText(line + char).width > limit) {
          lines.push(line)
          line = ''
        }
        line += char
      }
    }
    if (line) lines.push(line)
  }
  return { lines, size:px, step:Math.ceil(px * 1.22), bold }
}

export function tableLayout(ctx:CanvasRenderingContext2D, table:Table) {
  const width = table.widths.reduce((a,b)=>a+b,0)
  const rows = table.rows.map(row => {
    const cells = row.cells.map((s,i) => fit(ctx,s,table.widths[i],i===0?36:i===1?35:40,i!==1))
    const height = Math.max(78, ...cells.map(c=>c.step*c.lines.length+20))
    return { cells, height, date:row.date }
  })
  const notes = table.notes.map(s => fit(ctx,s,width-32,36,true))
  const height = header + headingHeight + rows.reduce((h,r)=>h+r.height,0) +
    notes.reduce((h,n)=>h+n.lines.length*n.step+28,0) + 10
  return { width, height, rows, notes }
}

export async function draftPng(roster:Roster, portaRules:PortaRule[] = [], pending:string[] = [], congregation='Jardim Presidente'):Promise<Blob> {
  const table = printTable(roster,portaRules,pending)
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('Não foi possível criar a imagem neste navegador.')
  const { width, height, rows, notes } = tableLayout(ctx,table)
  const scale = Math.min(1,8192/height)
  canvas.width = Math.ceil(scale*width)
  canvas.height = Math.ceil(scale*height)
  ctx.scale(scale,scale)
  ctx.textBaseline = 'middle'
  const rect = (x:number,y:number,w:number,h:number,color:string) => {
    ctx.fillStyle = color
    ctx.fillRect(x,y,w,h)
  }
  const draw = (cell:Cell,x:number,y:number,w:number,h:number,color:string,align:'left'|'center'|'right'='center') => {
    ctx.font = font(cell.size,cell.bold)
    ctx.fillStyle = color
    ctx.textAlign = align
    const anchor = x + (align==='center'?w/2:align==='left'?14:w-14)
    const top = y + (h-(cell.lines.length-1)*cell.step)/2
    cell.lines.forEach((line,i)=>ctx.fillText(line,anchor,top+i*cell.step,w-28))
  }
  rect(0,0,width,height,'#FFFFFF')
  rect(0,0,width,header,navy)
  const month = label(roster.month+'-01')
  const title = congregation.trim().replace(/^CCB\s+/i,'')
  draw(fit(ctx,'CCB '+title,770,35,false),18,8,770,58,'#FFFFFF','left')
  draw(fit(ctx,'PRÉVIA',300,30,true),width-318,8,300,58,mint,'right')
  draw(fit(ctx,titles[roster.team],770,56,true),18,58,770,82,'#FFFFFF','left')
  draw(fit(ctx,month[0].toUpperCase()+month.slice(1),460,41,true),width-478,58,460,82,mint,'right')

  rect(0,header,width,headingHeight,'#D5EBE5')
  let x = 0
  for (const [i,span] of table.widths.entries()) {
    draw(fit(ctx,table.headings[i],span,35,true,26),x,header,span,headingHeight,navy)
    x += span
  }

  let y = header + headingHeight
  for (const [i,row] of rows.entries()) {
    const sunday = new Date(row.date+'T00:00Z').getUTCDay() === 0
    if (i%2) rect(0,y,width,row.height,'#F1F5F7')
    if (sunday) rect(0,y,table.widths[0],row.height,'#D5EBE5')
    x = 0
    for (const [n,cell] of row.cells.entries()) {
      const span = table.widths[n]
      if (n) rect(x,y,2,row.height,'#CDD4DC')
      const empty = cell.lines[0] === '—'
      draw(cell,x,y,span,row.height,empty?'#85979C':n===0?navy:n===1?muted:ink)
      x += span
    }
    y += row.height
    rect(0,y-2,width,2,'#CDD4DC')
  }
  for (const cell of notes) {
    const h = cell.lines.length * cell.step + 28
    rect(0,y,width,h,'#D5EBE5')
    draw(cell,16,y,width-32,h,navy,'left')
    y += h
  }
  rect(0,y,width,10,navy)
  try {
    return await new Promise<Blob>((resolve,reject)=>{
      canvas.toBlob(blob=>blob?resolve(blob):reject(Error('Não foi possível gerar a imagem.')),'image/png')
    })
  } finally { canvas.width = canvas.height = 0 }
}
