import { fixedRule } from './fixedSchedule.ts'
import { serviceKey } from './services.ts'
import type { FixedRule } from './teamSetup.ts'

// O documento da equipe já armazena quantidades por posto nas regras.
// O prefixo reservado distingue o modelo de uma recorrência desativada.
// Dia e horário são obrigatórios no formato, mas nunca geram uma ocorrência.
const prefix='modelo-servico-'
export const isTemplate=(rule:FixedRule)=>rule.active===false&&rule.id.startsWith(prefix)

export function templateFor(rules:FixedRule[],service:string):FixedRule|undefined {
  const key=serviceKey(service)
  return rules.find(rule=>isTemplate(rule)&&serviceKey(rule.service)===key)
}

const copyPosts=(posts:FixedRule['posts'])=>posts.map(({postId,count})=>({postId,count}))

export function templatePosts(rules:FixedRule[],service:string):FixedRule['posts'] {
  return copyPosts(templateFor(rules,service)?.posts??[])
}

export function saveTemplate(rules:FixedRule[],service:string,posts:FixedRule['posts']):FixedRule[] {
  if(!service.trim()||service!==service.trim()||service.length>80||/[+\p{C}]/u.test(service))
    throw Error('Confira o tipo de serviço.')
  const current=templateFor(rules,service)
  if(!posts.length)return rules.filter(rule=>rule!==current)
  if(!current&&rules.length>=100)
    throw Error('Limite de 100 configurações de serviços por equipe. Revise as datas e os modelos.')
  if(new Set(posts.map(p=>p.postId)).size!==posts.length||posts.some(p=>!/^[a-zA-Z0-9_-]{1,80}$/.test(p.postId)))
    throw Error('Confira os postos. Cada posto deve aparecer uma única vez.')
  if(posts.some(p=>!Number.isInteger(p.count)||p.count<1||p.count>12)||posts.reduce((n,p)=>n+p.count,0)>32)
    throw Error('Escolha até 12 pessoas por posto e até 32 no total.')
  if(current)return rules.map(rule=>rule===current?{...rule,posts:copyPosts(posts)}:rule)
  const ids=new Set(rules.map(rule=>rule.id))
  let index=1
  while(ids.has(prefix+index))index++
  return [...rules,{...fixedRule(prefix+index,service,0,'00:00'),active:false,posts:copyPosts(posts)}]
}
