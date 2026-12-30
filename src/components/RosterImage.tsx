import { pendingSound, type SoundRule } from '@/lib/autoSom'
import type { PortaRule } from '@/lib/autoPorta'
import { useEffect, useState } from 'react'
import { Download, Share2 } from 'lucide-react'
import { Modal } from './Shared'
import { panelNames as teamNames } from '@/types/draft'
import { label } from '@/lib/logic'
import { draftPng } from '@/lib/draftPng'
import type { Roster } from '@/types/draft'

type Props = {
  roster: Roster
  close: () => void
  soundRules?: SoundRule[]
  portaRules?: PortaRule[]
  checkPair?: boolean
  congregation?: string
  original?: (team:Roster['team']) => Promise<Blob>
}

export default function RosterImage({roster,original,close,portaRules,soundRules,checkPair,congregation}:Props) {
  const [image,setImage]=useState<{file:File;url:string}>()
  const [message,setMessage]=useState('')
  const [failed,fail]=useState(false)
  const [zoom,setZoom]=useState(false)
  useEffect(()=>{
    let active=true,url=''
    async function prepare(){
      let blob:Blob
      if(original){
        blob=await original(roster.team)
      }else {
        // Keep availability prompts on the administrator's screen in the collective app.
        const pending=!congregation && roster.month>'2027-01'?pendingSound(roster,soundRules??[]):[]
        blob=await draftPng(roster,portaRules,pending,congregation)
      }
      if(!active)return
      const file=new File([blob],'Escala-'+roster.team+'-'+roster.month+(original?'':'-previa')+'.png',{type:'image/png'})
      url=URL.createObjectURL(file)
      setImage({file,url})
    }
    prepare().catch(()=>{if(active)fail(true)})
    return ()=>{active=false;if(url)URL.revokeObjectURL(url)}
  },[roster,original,portaRules,soundRules,congregation])
  const title=teamNames[roster.team]+' · '+label(roster.month+'-01')
  async function share(){
    if(!image)return
    setMessage('')
    try {await navigator.share({files:[image.file],title})}
    catch(err){if(!(err instanceof DOMException && err.name==='AbortError'))setMessage('Baixe o PNG e anexe a imagem no WhatsApp.')}
  }
  return <Modal title={original?'Original do Excel':'Prévia da escala'} onClose={close}>
    {congregation && <button className="text-button" onClick={close}>Voltar à conferência</button>}
    {original&&<strong>{title}</strong>}
    {original && roster.team==='porteiros'&&<p className="notice">Esta imagem inclui a correção de pátio do Excel, posterior à divulgação no grupo.</p>}
    {!original && checkPair && <p className="notice" role="alert">Confira os avisos da dupla mensal na escala antes de compartilhar. Esses avisos são privados e ficam fora do PNG.</p>}

    {failed ? <p role="alert">Não foi possível gerar a imagem. Confira a conexão e os serviços.</p> :
      !image ? <p role="status">Preparando imagem…</p> : <>
        <div className={'min-w-0 overflow-auto rounded-lg border '+(congregation?'max-h-[44dvh]':'max-h-[62dvh]')} tabIndex={zoom?0:undefined}>
          <img className={zoom?'w-[800px] max-w-none':'w-full'} src={image.url} alt={'Escala de '+title}/>
        </div>
        <button className="text-button" aria-pressed={zoom} onClick={()=>setZoom(!zoom)}>
          {zoom?'Mostrar imagem inteira':'Ampliar para conferir'}
        </button>
        {!original&&!congregation&&<p className="muted">Confira os nomes e os horários antes de compartilhar a prévia.</p>}
        <a className="action" href={image.url} download={image.file.name}><Download aria-hidden size={19}/>Baixar PNG</a>
        {navigator.canShare?.({files:[image.file]}) ? <button className="secondary" onClick={share}><Share2 aria-hidden/>Compartilhar imagem</button>
          : <p className="muted">Depois de baixar, anexe a imagem no grupo do WhatsApp.</p>}

        {message && <p role="status">{message}</p>}
      </>}
  </Modal>
}
