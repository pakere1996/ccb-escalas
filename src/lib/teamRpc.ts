import {demo,supabase} from './supabase'
import type {Person,Team} from '../types/model'
import type {ConfigWire} from './collective'

export async function requestConfig(me:Person,team:Team,action:'save'|'read'|'catalog'|'rename',input:unknown={}){
  if(!me.active||!me.user_id||(!me.admin&&action!=='catalog'))throw Error('Acesso restrito.')
  try {
    if((import.meta.env.DEV||import.meta.env.MODE==='teste-celular')&&demo){
      return await (await import('./demo')).configDemo(me.user_id,me.org_id,team,action,input)
    }
    const args={p_org:me.org_id}
    const response=await (action==='catalog'?supabase!.rpc('ccb_service_catalog',args)
      :action==='rename'?supabase!.rpc('ccb_common',{...args,p_action:action,p_input:input})
      :supabase!.rpc('ccb_team_config',{...args,p_team:team,p_action:action,p_input:input}))
    if(response.error)throw response.error
    return response.data
  }catch(e){
    const message=String((e as {message?:string})?.message??'')
    if(/revi|concorr|mudou|alterad|desatual/i.test(message))throw Error('A equipe mudou em outra tela. Recarregue antes de salvar.')
    if(/us[oa]|depend|vinculad/i.test(message))throw Error('Este item está em uso. Confira as referências, os serviços e os impedimentos.')
    throw Error('Não foi possível acessar as configurações. Confira o acesso e a versão do banco.')
  }
}
export async function loadWire(me:Person,team:Team){
  return await requestConfig(me,team,'read') as ConfigWire
}
