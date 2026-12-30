// Mount only behind Sites' owner-private Dispatch. Dispatch authenticates both
// the owner and the initial import service before invoking this Worker.
const teams = ['som', 'porta', 'porteiros']
const shifts = ['all', 'morning', 'afternoon', 'night']
const json = 'application/json'
const png = 'image/png'
const noCache = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
const MiB = 1024 * 1024

function reply(status, error, extra = {}) {
  return Response.json(error ? { error } : { ok: true }, { status, headers: { ...noCache, ...extra } })
}

function fields(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key))
}
function text(value, length = 160, optional = false) {
  return typeof value === 'string' && value.length <= length && !value.includes('\0')
    && (optional || value.trim().length > 0)
}
function list(value, limit, check) {
  return Array.isArray(value) && value.length <= limit && value.every(check)
}
const label = (s, max) => text(s, max) && s === s.trim() && !/[\p{C}\p{Zl}\p{Zp}]/u.test(s)

// The private Worker is deployed on its own. Keep these aliases in sync with
// serviceKey in src/lib/services.ts. Store only the original display values.
const serviceTypes = ['Culto', 'R.J.M.', 'Ensaio local', 'Reunião de encarregados', 'Mocidade', 'Culto extra']
const folded = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const serviceToken = s => folded(s).replace(/[^\p{L}\p{N}]/gu, '')
const reservedServices = new Set([
  ...serviceTypes, 'Outro', 'Culto oficial', 'Ensaio', 'Encarregados', 'Reunião encarregados',
  'Reunião dos encarregados', 'Reunião de mocidade', 'Reunião mocidade',
  'Reunião de Jovens e Menores', 'RJM Reunião de Jovens e Menores', 'Reunião de Jovens e Menores RJM',
].map(serviceToken))

function serviceSettings(data, team) {
  if (!fields(data, ['team', 'custom', 'members', ...(data?.inactive!==undefined?['inactive']:[])]) || data.team !== team
    || !list(data.custom, 48, s => label(s, 80) && !s.includes('+'))) return false
  if (data.inactive!==undefined && (!list(data.inactive,48,s=>data.custom.includes(s)) ||
    new Set(data.inactive).size!==data.inactive.length)) return false
  const tokens = data.custom.map(serviceToken)
  if (new Set(tokens).size !== tokens.length || tokens.some(t => !t || reservedServices.has(t)
    || /^ensaio(local)?e?culto(oficial)?$/.test(t))) return false
  const allowed = new Set([...serviceTypes, ...data.custom])
  // Missing member means no override. An explicit empty list must round-trip.
  return list(data.members, 512, m => fields(m, ['name', 'services']) && label(m.name, 160)
    && list(m.services, allowed.size, s => allowed.has(s))
    && new Set(m.services).size === m.services.length)
    && new Set(data.members.map(m => folded(m.name).replace(/\s+/g, ' '))).size === data.members.length
}

function day(value, month) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !value.startsWith(month + '-')) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}
function teamSetup(data, team) {
  const id = s => typeof s === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(s)
  const unique = values => new Set(values).size === values.length
  const uniqueNames = items => unique(items.map(item => folded(item.name).replace(/\s+/g, ' ')))
  const integer = (n, min, max) => Number.isInteger(n) && n >= min && n <= max
  const date = s => typeof s === 'string' && !s.startsWith('0000-') && day(s, s.slice(0, 7))
  const period = ({start, end}) => (start === '' || date(start)) && (end === '' || date(end))
    && (!start || !end || start <= end)
  const named = item => id(item.id) && label(item.name, 64) && typeof item.active === 'boolean'
  const post = item => fields(item, ['id', 'name', 'active']) && named(item)
  const role = item => fields(item, ['id', 'name', 'active', 'posts']) && named(item) && list(item.posts, 32, post)

  if (!fields(data, ['team', 'roles', 'profiles', 'schedule', ...(data?.gate!==undefined?['gate']:[])]) || data.team !== team
      || !list(data.roles, 32, role) || !unique(data.roles.map(r => r.id)) || !uniqueNames(data.roles)) return false
  // A post identifier must resolve unambiguously across all roles of this team.
  const posts = data.roles.flatMap(r => r.posts)
  const postIds = new Set(posts.map(p => p.id))
  if (postIds.size !== posts.length || !uniqueNames(posts)) return false

  if (data.gate!==undefined) {
    const g=data.gate
    const name=s=>label(s,160)
    if (team!=='porteiros'||!fields(g,['month','cycles','pairs','lastPair','pairForMeeting'])
      || !date(g.month+'-01') || typeof g.pairForMeeting!=='boolean' || !fields(g.cycles,['0','1','4'])
      || !list(g.pairs,128,p=>list(p,2,name)&&p.length===2&&unique(p)) || !integer(g.lastPair,1,g.pairs.length)) return false
    for (const d of [0,1,4]) {
      const c=g.cycles[d]
      if(!fields(c,d===1?['order','last']:['order','last','fixed']) || !list(c.order,128,name) ||
         c.order.length<4 || c.order.includes(g.cycles[0].fixed) || !unique(c.order) || !integer(c.last,1,c.order.length) ||
         (d!==1 && (!name(c.fixed) || c.order.includes(c.fixed))))return false
    }
  }
  const profile = p => fields(p, ['name', 'active', 'posts', 'week', 'solo', 'limit', 'start', 'end', 'skipFirst', 'skipLast',
    ...['id','mainRole','joined'].filter(k=>p?.[k]!==undefined)])
    && (p.id===undefined || id(p.id))
    && (p.mainRole===undefined || p.mainRole==='' || data.roles.some(r=>r.id===p.mainRole))
    && (p.joined===undefined || p.joined==='' || (date(p.joined) && (!p.end || p.joined<=p.end)))
    && label(p.name, 160) && ['active', 'solo', 'skipFirst', 'skipLast'].every(k => typeof p[k] === 'boolean')
    && list(p.posts, postIds.size, value => postIds.has(value)) && unique(p.posts)
    && list(p.week, 7, shifts => list(shifts, 3, n => integer(n, 0, 2)) && unique(shifts)) && p.week.length === 7
    && integer(p.limit, 0, 62) && period(p)
  if (!list(data.profiles, 512, profile) || !uniqueNames(data.profiles) || !unique(data.profiles.flatMap(p=>p.id?[p.id]:[]))) return false

  // null inherits the team calendar. [] deliberately turns off all fixed dates.
  if (data.schedule === null) return true
  const demand = item => fields(item, ['postId', 'count']) && postIds.has(item.postId) && integer(item.count, 1, 12)
  const rule = r => fields(r, ['id', 'service', 'weekday', 'ordinal', 'time', 'active', 'start', 'end', 'interval', 'excluded', 'posts'])
    && id(r.id) && label(r.service, 80) && integer(r.weekday, 0, 6) && integer(r.ordinal, -1, 5)
    && typeof r.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.time)
    && typeof r.active === 'boolean' && period(r) && integer(r.interval, 1, 12)
    && (r.interval === 1 || (r.ordinal === 0 && r.start !== ''))
    && list(r.excluded, 100, date) && unique(r.excluded)
    && list(r.posts, 32, demand) && unique(r.posts.map(p => p.postId))
    && r.posts.reduce((total, p) => total + p.count, 0) <= 32
  return list(data.schedule, 100, rule) && unique(data.schedule.map(r => r.id))
}

function time(value) {
  return value === '' || (text(value, 64) && value.split('/').every(part => /^([01]\d|2[0-3]):[0-5]\d$/.test(part.trim())))
}
function roster(data, team, month) {
  const keys = ['team', 'month', 'people', 'reserve', 'rows', 'blocks']
  if (typeof data?.generated === 'boolean') keys.push('generated')
  if (team === 'som' && list(data?.soundDays, 128, p =>
    fields(p,['name','weekdays']) && text(p.name) && Array.isArray(data.people) && data.people.includes(p.name)
    && list(p.weekdays,3,d => [0,1,4].includes(d)) && p.weekdays.length > 0 && new Set(p.weekdays).size === p.weekdays.length)
    && new Set(data.soundDays.map(p=>p.name)).size === data.soundDays.length) keys.push('soundDays')
  if (team === 'organistas' && list(data?.organServices, 4, v =>
    ['Culto', 'R.J.M.', 'Ensaio local', 'Reunião de encarregados'].includes(v))) keys.push('organServices')
  return fields(data, keys)
    && data.team === team && data.month === month && text(data.reserve, 512, true)
    && list(data.people, 512, name => text(name))
    && list(data.rows, 512, row => fields(row, ['id', 'date', 'service', 'time', 'slots'])
      && text(row.id) && day(row.date, month) && text(row.service) && time(row.time)
      && list(row.slots, 64, slot => fields(slot, ['post', 'name']) && text(slot.post) && text(slot.name, 160, true)))
    && list(data.blocks, 4096, block => fields(block, ['id', 'name', 'start', 'end', 'shift', 'service'])
      && text(block.id) && text(block.name) && day(block.start, month) && day(block.end, month)
      && block.start <= block.end && shifts.includes(block.shift) && text(block.service, 160, true))
}

function weekdays(items) {
  return list(items, 7, n => Number.isInteger(n) && n >= 0 && n <= 6)
}
function rotations(data) {
  const name = s => text(s, 160)
  const flags = (obj, keys) => keys.every(k => typeof obj[k] === 'boolean')
  const index = (n, size) => Number.isInteger(n) && n > 0 && n <= size
  const p = data?.porteiros
  return fields(data, teams)
    && list(data.som, 128, m => fields(m, ['name','weekdays','rjm','skipEdges','rehearsal','meeting','extra'])
      && name(m.name) && weekdays(m.weekdays) && flags(m, ['rjm','skipEdges'])
      && [m.rehearsal,m.meeting,m.extra].every(n => Number.isInteger(n) && n >= 0 && n <= 120))
    && list(data.porta, 128, m => fields(m, ['name','weekdays','principal','lateral','solo','rjm','rehearsal','limit'])
      && name(m.name) && weekdays(m.weekdays) && flags(m, ['principal','lateral','solo','rjm','rehearsal'])
      && index(m.limit, 4))
    && fields(p, ['month','cycles','pairs','lastPair','pairForMeeting']) && p.month === '2027-01'
    && typeof p.pairForMeeting === 'boolean' && fields(p.cycles, ['0','1','4'])
    && Object.values(p.cycles).every(c =>
      (fields(c, ['order','last']) || (fields(c, ['order','last','fixed']) && name(c.fixed)))
      && list(c.order, 128, name) && index(c.last, c.order.length))
    && list(p.pairs, 128, pair => list(pair, 2, name) && pair.length === 2) && index(p.lastPair, p.pairs.length)
}

function validJson(bytes, team, month, kind) {
  try {
    const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    if (team === 'rotations') return rotations(data)
    if (kind === 'setup') return teamSetup(data, team)
    if (kind === 'services') return serviceSettings(data, team)
    if (team) return roster(data, team, month)
    return fields(data, teams) && teams.every(key => roster(data[key], key, '2027-01'))
  } catch {
    return false
  }
}

function pngHeader(bytes) {
  if (bytes.length < 33 || ![137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte)) return false
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const width = header.getUint32(16), height = header.getUint32(20)
  return header.getUint32(8) === 13 && header.getUint32(12) === 0x49484452
    && width > 0 && height > 0 && width <= 8192 && height <= 8192
}

// Enforce the cap even for a streaming upload without Content-Length.
async function boundedBody(request, limit) {
  const length = request.headers.get('Content-Length')
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > limit)) return null
  const chunks = []
  let size = 0
  if (request.body) {
    const reader = request.body.getReader()
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > limit) {
          await reader.cancel()
          return null
        }
        chunks.push(value)
      }
    } finally {
      reader.releaseLock()
    }
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

function etag(object) {
  return object.httpEtag || '"' + object.etag + '"'
}

// Transport compression can weaken the HTTP ETag. Keep the opaque R2 revision
// separately so an editor can always request an exact conditional write.
function revisionHeaders(object) {
  const value = etag(object)
  return { ETag: value, 'X-CCB-Version': value }
}

async function get(bucket, key, type) {
  const file = await bucket.get(key)
  if (!file) return reply(404, 'Arquivo não encontrado.')
  return new Response(file.body, {
    headers: { ...noCache, 'Content-Type': type, ...revisionHeaders(file) },
  })
}

async function put(request, bucket, key, type, onlyIf, team, month, kind) {
  const mime = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()
  if (mime !== type) return reply(415, 'Tipo de arquivo incorreto.')
  const bytes = await boundedBody(request, type === png ? 5 * MiB : team ? MiB : 3 * MiB)
  if (!bytes) return reply(413, 'Arquivo acima do tamanho permitido.')
  if (!(type === png ? pngHeader(bytes) : validJson(bytes, team, month, kind))) {
    if (kind === 'setup') return reply(400, 'Confira os cargos, postos, disponibilidades e dias fixos da equipe.')
    if (kind === 'services') return reply(400, 'Confira a equipe, os tipos de serviço e os integrantes.')
    return reply(400, 'Confira o formato do arquivo, a equipe e as datas.')
  }
  return store(bucket, key, bytes, type, onlyIf)
}

async function store(bucket, key, bytes, type, onlyIf) {
  // R2 evaluates the condition and stores the body in one operation.
  const result = await bucket.put(key, bytes, { onlyIf, httpMetadata: { contentType: type } })
  if (!result) return reply(412, 'A versão mudou. Atualize os dados antes de tentar novamente.')
  return reply(200, null, revisionHeaders(result))
}

// Only the authenticated maintenance service can correct a member's usual days.
// Never accept a whole replacement roster or infer permission for R.J.M.
async function patchSoundDays(request, bucket) {
  const headers = request.headers
  if (headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== json) return reply(415, 'Use JSON.')
  const match = headers.get('If-Match')
  if (match === null) return reply(428, 'Informe a versão do cadastro.')
  if (!/^"[a-zA-Z0-9._:-]{1,128}"$/.test(match) || headers.has('If-None-Match')) return reply(400, 'Versão inválida.')
  const bytes = await boundedBody(request, 2048)
  if (!bytes) return reply(413, 'Dados acima do limite.')
  let patch
  try {
    patch = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch { return reply(400, 'JSON inválido.') }
  if (!fields(patch, ['name','weekdays']) || !text(patch.name) || !weekdays(patch.weekdays)
      || !patch.weekdays.length || new Set(patch.weekdays).size !== patch.weekdays.length) {
    return reply(400, 'Confira o nome e os dias de atendimento.')
  }
  const key = 'rotations-v1.json'
  const current = await bucket.get(key)
  if (!current) return reply(404, 'Cadastro não encontrado.')
  if (etag(current) !== match) return reply(412, 'O cadastro mudou. Recarregue os dados.')
  const config = await new Response(current.body).json()
  if (!rotations(config)) return reply(409, 'Revise o cadastro de origem.')
  const found = config.som.filter(p => p.name === patch.name)
  if (found.length !== 1) return reply(409, 'Confira a identificação da integrante do Som.')
  found[0].weekdays = patch.weekdays
  return store(bucket, key, new TextEncoder().encode(JSON.stringify(config)), json, { etagMatches: current.etag })
}

const denied = () => reply(403, 'Acesso negado.')
const method = allow => reply(405, 'Método não permitido.', { Allow: allow })

async function route(request, bucket) {
  const url = new URL(request.url)
  const headers = request.headers
  const path = url.pathname
  const userHeader = 'oai-authenticated-user-id'
  if (headers.get('Sec-Fetch-Site')?.toLowerCase() === 'cross-site') return denied()

  if (path === '/api/base') {
    return request.method === 'GET' ? get(bucket, 'base.json', json) : method('GET')
  }
  const image = /^\/api\/image\/(som|porta|porteiros)$/.exec(path)
  if (image) {
    return request.method === 'GET' ? get(bucket, image[1] + '.png', png) : method('GET')
  }
  if (path === '/api/rotations') {
    return request.method === 'GET' ? get(bucket, 'rotations-v1.json', json) : method('GET')
  }
  if (path === '/api/rotations/som/weekdays') {
    if (request.method !== 'PATCH') return method('PATCH')
    if (headers.has(userHeader) || headers.has('Origin') || headers.get('X-CCB-Import') !== 'weekdays') return denied()
    return patchSoundDays(request, bucket)
  }
  const initial = /^\/api\/import\/(base|som|porta|porteiros|rotations)$/.exec(path)
  if (initial) {
    if (request.method !== 'POST') return method('POST')
    // The authenticated service has no browser Origin or owner identity header.
    if (headers.has(userHeader) || headers.has('Origin') || headers.get('X-CCB-Import') !== 'initial') return denied()
    if (initial[1] === 'rotations') {
      return put(request, bucket, 'rotations-v1.json', json, { etagDoesNotMatch: '*' }, 'rotations')
    }
    const base = initial[1] === 'base'
    return put(request, bucket, base ? 'base.json' : initial[1] + '.png', base ? json : png,
      { etagDoesNotMatch: '*' })
  }
  const draft = /^\/api\/draft\/(som|porta|porteiros|organistas)\/((?!0000)\d{4}-(?:0[1-9]|1[0-2]))$/.exec(path)
  const settings = /^\/api\/(services|setup)\/(som|porta|porteiros|organistas)$/.exec(path)
  if (!draft && !settings) return reply(404, 'Endereço não encontrado.')
  const kind = settings?.[1]
  const team = draft ? draft[1] : settings[2]
  const month = draft?.[2]
  const key = draft ? 'drafts/' + team + '/' + month + '.json' : kind + '/' + team + '.json'
  if (request.method === 'GET') return get(bucket, key, json)
  if (request.method !== 'PUT') return method('GET, PUT')
  if (headers.get('Origin') !== url.origin || headers.get('X-CCB-Editor') !== '1'
    || !headers.get(userHeader)?.trim()) return denied()

  const match = headers.get('If-Match')
  const none = headers.get('If-None-Match')
  if (match === null && none === null) return reply(428, draft ? 'Informe a versão do rascunho.' : 'Informe a versão do cadastro.')
  const version = match?.match(/^"([a-zA-Z0-9._:-]{1,128})"$/)
  if ((match !== null && !version) || (none !== null && (none !== '*' || match !== null))) {
    return reply(400, draft ? 'Versão de rascunho inválida.' : 'Versão de cadastro inválida.')
  }
  return put(request, bucket, key, json, version ? { etagMatches: version[1] } : { etagDoesNotMatch: '*' }, team, month, kind)
}

export async function handleApi(request, env) {
  try {
    return await route(request, env.BUCKET)
  } catch {
    return reply(503, 'Armazenamento indisponível. Tente novamente.')
  }
}
