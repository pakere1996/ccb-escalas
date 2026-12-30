import { randomUUID } from 'node:crypto'
import { encodeConfig, teamLinks } from '../../src/lib/collective.ts'
import { serviceSuggestions, applySuggestions } from '../../src/lib/dyadSuggestions.ts'
import { effectiveServices } from '../../src/lib/serviceAccess.ts'
import { defaultSetup, profileFor } from '../../src/lib/teamSetup.ts'
import { originalTeams, teams } from '../../src/types/model.ts'
import { reconcile } from './reconcile.mjs'

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i
const spelling = value => value.trim().normalize('NFC')
const fold = value => spelling(value).normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('pt-BR').replace(/\s+/gu,' ')

function validate(base,rotations) {
  // Não ler as designações, indisponibilidades ou reservas de janeiro. Apenas
  // o cadastro e as regras permanentes entram na conciliação desta projeção.
  const entries = originalTeams.map(team=>{
    const source=base?.[team]
    return [team,{team:source?.team,month:source?.month,people:source?.people,rows:[]}]
  })
  const {equipes}=reconcile({base:Object.fromEntries(entries),rotations})
  for(const [team,{people}] of entries){
    const issues=equipes[team].pendencias
    if(!people.length||people.some(n=>[...spelling(n)].length>120||/[\p{C}\p{Zl}\p{Zp}]/u.test(n))){
      throw Error('Confira os nomes do cadastro de '+team+'.')
    }
    if(issues.homonimos_base||issues.homonimos_regras||issues.ordens_repetidas||
      issues.duplas_com_nome_repetido||issues.dias_repetidos){
      throw Error('Cadastro ou regra duplicada ou ambígua em '+team+'.')
    }
    if(issues.sem_regra_exata||issues.sem_cadastro_exato||issues.indices_invalidos||
      issues.reforcos_incompativeis||issues.ordens_fora_do_padrao){
      throw Error('Confira a correspondência entre cadastro e regras de '+team+'.')
    }
  }
}

function gateRules(original,names) {
  // Apenas os Porteiros admitem a variante ortográfica com correspondência
  // única no cadastro local. A conferência anterior já rejeitou homônimos.
  const index=new Map(names.map(name=>[fold(name),name]))
  const resolve=name=>{
    const found=index.get(fold(name))
    if(!found)throw Error('Confira a grafia nos ciclos e nas duplas de Porteiros.')
    return found
  }
  const gate=structuredClone(original)
  for(const key of [0,1,4]){
    const cycle=gate.cycles[key]
    cycle.order=cycle.order.map(resolve)
    if(cycle.fixed)cycle.fixed=resolve(cycle.fixed)
  }
  // Uma dupla pode voltar a aparecer mais tarde na sequência mensal.
  gate.pairs=gate.pairs.map(pair=>pair.map(resolve))
  return gate
}

function catalog(team) {
  const access={team,custom:[],members:[]}
  const types=serviceSuggestions(access).filter(item=>!item.similar&&!item.exists&&!item.archived)
  return types.length?applySuggestions(access,types.map(item=>item.name)):access
}

// Operação exclusivamente em memória. Cada execução cria uma proposta nova
// para uma única congregação. Não vincular contas nem unificar nomes por equipe.
export function projetar({base,rotations},org) {
  if(typeof org!=='string'||!uuid.test(org))throw Error('Informe o identificador da congregação.')
  validate(base,rotations)
  const people=[],memberships=[],configs={}
  for(const team of teams){
    const names=team==='organistas'?[]:base[team].people.map(spelling)
    for(const name of names){
      const person={id:randomUUID(),org_id:org,name,active:true,admin:false}
      people.push(person)
      memberships.push({id:randomUUID(),org_id:org,person_id:person.id,team,manager:false,starts_on:'2027-01-01'})
    }
    const setup=defaultSetup(team)
    if(team==='porteiros')setup.gate=gateRules(rotations.porteiros,names)
    const profiles=list=>list.map(p=>({...p,name:spelling(p.name)}))
    const rules={
      som:team==='som'?profiles(rotations.som):[],
      porta:team==='porta'?profiles(rotations.porta):[],
      porteiros:setup.gate,
    }
    setup.profiles=names.map(name=>profileFor(setup,name,rules))
    const access=effectiveServices(catalog(team),names,rules)
    const links=teamLinks({people,memberships},org,team)
    configs[team]=encodeConfig({setup,access,revision:null},links)
  }
  return {people,memberships,configs}
}
