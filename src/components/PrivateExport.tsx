import type { PortaRule } from '@/lib/autoPorta'
import { useEffect, useState } from 'react'
import { Download, Share2 } from 'lucide-react'
import { Modal } from './Shared'
import { panelNames as teamNames } from '@/types/draft'
import { label } from '@/lib/logic'
import { draftPng } from '@/lib/draftPng'
import type { Roster } from '@/types/draft'

export default function PrivateExport({roster,original,close,portaRules}:{portaRules?:PortaRule[];roster:Roster;original:boolean;close:()=>void}) {
  const [image,setImage]=useState<{file:File;url:string}>()
  const [message,setMessage]=useState('')
  const [failed,fail]=useState(false)
  useEffect(()=>{
    let active=true,url=''
    async function prepare(){
      let blob:Blob
      if(original){
        const response=await fetch('/api/image/'+roster.team,{cache:'no-store'})
        if(!response.ok || !response.headers.get('content-type')?.startsWith('image/png')) throw Error()
        blob=await response.blob()
      }else blob=await draftPng(roster,portaRules)
      if(!active)return
      const file=new File([blob],'Escala-'+roster.team+'-'+roster.month+(original?'':'-previa')+'.png',{type:'image/png'})
      url=URL.createObjectURL(file)
      setImage({file,url})
    }
    prepare().catch(()=>{if(active)fail(true)})
    return ()=>{active=false;if(url)URL.revokeObjectURL(url)}
  },[roster,original,portaRules])
  const title=teamNames[roster.team]+' · '+label(roster.month+'-01')
  async function share(){
    if(!image)return
    setMessage('')
    try {await navigator.share({files:[image.file],title})}
    catch(err){if(!(err instanceof DOMException && err.name==='AbortError'))setMessage('Baixe o PNG e anexe a imagem no WhatsApp.')}
  }
  return <Modal title={original?'Original do Excel':'Prévia da escala'} onClose={close}>
    <strong>{title}</strong>
    {original && roster.team==='porteiros'&&<p className="notice">Esta imagem inclui a correção de pátio do Excel, posterior à divulgação no grupo.</p>}
    {!original&&<p className="notice">Rascunho do aplicativo. Confira os nomes, os horários e a cobertura antes de compartilhar.</p>}
    {failed ? <p role="alert">Não foi possível gerar a imagem. Confira a conexão e os serviços.</p> :
      !image ? <p role="status">Preparando imagem…</p> : <>
        <img className="w-full max-h-[46dvh] object-contain" src={image.url} alt={'Escala de '+title}/>
        <a className="action" href={image.url} download={image.file.name}><Download aria-hidden size={19}/>Baixar PNG</a>
        {navigator.canShare?.({files:[image.file]}) ? <button className="secondary" onClick={share}><Share2 aria-hidden/>Compartilhar imagem</button>
          : <p className="muted">Depois de baixar, anexe a imagem no grupo do WhatsApp.</p>}
        <p className="muted">Só a imagem será compartilhada. Escolha o grupo e confirme o envio no WhatsApp.</p>
        {message && <p role="status">{message}</p>}
      </>}
  </Modal>
}
