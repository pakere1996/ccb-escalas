// Static client and API are deployed together as a single ES module.
// The private input files are never read by the compiler.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync } from 'node:fs'
import { extname } from 'node:path'

const config = JSON.parse(readFileSync('.openai/hosting.json','utf8'))
if(config.static || config.r2 !== 'BUCKET' || !config.project_id)throw Error('Confira o ambiente privado.')
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png'}
const assets={}
for(const file of ['index.html',...readdirSync('dist-private/assets').map(name=>'assets/'+name)]) {
  const mime=types[extname(file)]
  if (!mime || file.includes('demo-') || file.includes('pglite')) throw Error('Arquivo inesperado no painel.')
  const bytes=readFileSync('dist-private/'+file)
  assets[file==='index.html'?'/':'/'+file]=[mime,bytes.toString('base64')]
}
const api=readFileSync('tools/private/worker.mjs','utf8')
const source=api+'\nconst clientAssets='+JSON.stringify(assets)+';\n'+`
export default {
  async fetch(request,env) {
    const path=new URL(request.url).pathname
    if(path.startsWith('/api/')) return handleApi(request,env)
    const asset=Object.hasOwn(clientAssets,path)?clientAssets[path]:null
    if(!asset || !['GET','HEAD'].includes(request.method))return new Response('Não encontrado',{status:404})
    const headers={'Content-Type':asset[0],'X-Content-Type-Options':'nosniff',
      'Cache-Control':path==='/'?'private, no-store':'private, max-age=86400, immutable',
      'X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer'}
    return new Response(request.method==='HEAD'?null:Uint8Array.from(atob(asset[1]),c=>c.charCodeAt(0)),{headers})
  }
}
`
mkdirSync('dist/server',{recursive:true})
mkdirSync('dist/.openai',{recursive:true})
copyFileSync('.openai/hosting.json','dist/.openai/hosting.json')
writeFileSync('dist/server/index.js',source)
console.log('Painel compilado com',Object.keys(assets).length,'arquivos de interface.')
