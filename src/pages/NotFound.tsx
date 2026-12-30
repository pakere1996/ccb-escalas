import {Link} from 'react-router-dom'
export default function NotFound() {
  return <div className="panel"><h2>Página indisponível</h2>
    <Link className="action" to="/">Voltar ao início</Link>
  </div>
}
