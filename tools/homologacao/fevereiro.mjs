import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { homologar } from './conferencia.mjs'

function read(source) {
  if(source!==0 && !/\.json$/i.test(source))throw Error()
  return JSON.parse(readFileSync(source,'utf8').replace(/^\uFEFF/,''))
}

let input
let describe=false
try {
  const {values:{base,rotations,assuntos}}=parseArgs({options:{
    base:{type:'string'},rotations:{type:'string'},assuntos:{type:'boolean'},
  }})
  describe=!!assuntos
  input=!base&&!rotations?read(0):{base:read(base),rotations:read(rotations)}
} catch {
  // A mensagem de erro do parser pode conter parte do documento privado.
}
const result=homologar(input,undefined,describe)
process.stdout.write(JSON.stringify(result)+'\n')
const counts=Object.values(result)
if(counts.some(r=>r.erros===null))process.exitCode=2
else if(counts.some(r=>r.erros||r.vagas||r.divergenciasAgenda))process.exitCode=1
