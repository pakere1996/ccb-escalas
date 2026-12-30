import {readFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {createHash} from 'node:crypto'

// Manual review for an operator with the Supabase dashboard. Never receive keys,
// forward SQL, expose local directories or handle private roster files.
const pages=[
  'diagnostico.sql',
  'migrations/20261229000100_ccb_etapa1.sql',
  'migrations/20261230000100_ccb_trocas.sql',
  'migrations/20261230000200_ccb_integracao.sql',
  'aceite_homologacao.sql',
]
const source=pages.map(path=>{
  const sql=readFileSync(new URL('../../supabase/'+path,import.meta.url),'utf8').trim().replaceAll('\r\n','\n')
  const hash=createHash('sha256').update(sql).digest('hex')
  return {path,sql,hash}
})
const files=new Map(source.map(({path,sql,hash},i)=>['/'+i+'.txt',{sql,path,hash}]))
const port=5293
createServer((req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; base-uri 'none'")
  res.setHeader('Referrer-Policy','no-referrer')
  if(req.method!=='GET'||req.headers.host!=='127.0.0.1:'+port){res.writeHead(403);return res.end()}
  const file=files.get(req.url)
  if(file){res.setHeader('Content-Type','text/plain; charset=utf-8');return res.end(file.sql)}
  if(req.url!=='/'){res.writeHead(404);return res.end()}
  res.setHeader('Content-Type','text/html; charset=utf-8')
  res.end('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>CCB Escalas · Homologação</title><h1>Instalação em banco novo e vazio</h1>'+
    '<p>Confira o projeto. Execute o diagnóstico antes da instalação e após cada migração. Pare se o banco tiver dados ou o resultado divergir. O último roteiro usa dados fictícios e reverte o ensaio.</p>'+
    '<ol start="0">'+[...files].map(([url,file])=>'<li><a href="'+url+'">'+file.path+'</a> · '+file.sql.length+' caracteres · SHA-256 <code>'+file.hash+'</code></li>').join('')+'</ol></html>')
}).listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port+'/'))
