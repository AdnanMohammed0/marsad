import crypto from 'node:crypto'
import { compute } from './worker.ts'

/** Keys made or found during one hunt. The model refers to them by name, so line breaks in a PEM cannot get lost on the way. */
export type KeyStore = Map<string, string | crypto.KeyPairKeyObjectResult>
const b64 = (v: string | Buffer) => Buffer.from(v).toString('base64url')

export function decodeJwt(token: string) {
  const parts = token.trim().replace(/^Bearer\s+/i, '').split('.')
  if (parts.length !== 3) throw new Error(`A signed JWT has three parts, this has ${parts.length}`)
  const read = (s: string) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'))
  try {
    return { header: read(parts[0]), claims: read(parts[1]), signature: parts[2], signed: `${parts[0]}.${parts[1]}` }
  } catch {
    throw new Error('The header or payload is not JSON')
  }
}

function ownKey(keys: KeyStore, kind: 'rsa' | 'ec') {
  const name = `own-${kind}`
  if (!keys.has(name)) keys.set(name, kind === 'rsa' ? crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }) : crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }))
  return keys.get(name) as crypto.KeyPairKeyObjectResult
}

export type SignInput = { header: Record<string, unknown>; claims: Record<string, unknown>; secret?: string; secret_encoding?: 'text' | 'base64' | 'base64url' | 'hex'; key_name?: string; embed_own_jwk?: boolean; signature?: string }

export function signJwt(i: SignInput, keys: KeyStore): string {
  const header = { ...i.header }
  const alg = String(header.alg ?? '')
  const kind = /^(RS|PS)(256|384|512)$/.test(alg) ? 'rsa' : alg === 'ES256' ? 'ec' : null
  if (i.embed_own_jwk) {
    if (!kind) throw new Error('embed_own_jwk needs alg RS*, PS* or ES256')
    const kid = String(header.kid ?? 'marsad')
    Object.assign(header, { kid, jwk: { ...ownKey(keys, kind).publicKey.export({ format: 'jwk' }), kid } })
  }
  const data = `${b64(JSON.stringify(header))}.${b64(JSON.stringify(i.claims))}`
  if (i.signature !== undefined) return `${data}.${i.signature}`
  if (/^none$/i.test(alg)) return `${data}.`
  const hash = `sha${alg.slice(2)}`
  if (/^HS(256|384|512)$/.test(alg)) {
    const saved = i.key_name === undefined ? undefined : keys.get(i.key_name)
    if (i.key_name !== undefined && typeof saved !== 'string') throw new Error(`No text key named ${i.key_name}. Known: ${[...keys.keys()].join(', ') || 'none'}`)
    if (saved === undefined && i.secret === undefined) throw new Error('Give secret or key_name for an HS algorithm')
    const enc = i.secret_encoding ?? 'text'
    const secret = typeof saved === 'string' ? Buffer.from(saved) : Buffer.from(i.secret!, enc === 'text' ? 'utf8' : enc)
    return `${data}.${crypto.createHmac(hash, secret).update(data).digest('base64url')}`
  }
  if (!kind) throw new Error('alg must be none, HS256/384/512, RS256/384/512, PS256/384/512 or ES256')
  const key = ownKey(keys, kind).privateKey
  const options = alg.startsWith('PS') ? { key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: Number(alg.slice(2)) / 8 } : kind === 'ec' ? { key, dsaEncoding: 'ieee-p1363' as const } : key
  return `${data}.${crypto.sign(hash, Buffer.from(data), options).toString('base64url')}`
}

/** Values that appear in tutorials, framework defaults and sample projects. Checked on this computer only. */
const COMMON = `secret Secret SECRET password Password changeme changeit change_me your-256-bit-secret your-384-bit-secret your-512-bit-secret your_jwt_secret your-secret-key
your_secret_key yoursecretkey secret1 secret123 secretkey secret-key secret_key supersecret super-secret super_secret supersecretkey super-secret-key mysecret my-secret my_secret mysecretkey
my_secret_key jwt jwtsecret jwt-secret jwt_secret JWT_SECRET jwt_secret_key jwtSecretKey token tokensecret key private privatekey private_key test testing test123 admin admin123 123456
12345678 1234567890 qwerty default dev development production app api auth authsecret node express django flask laravel rails spring hello world example demo sample keyboard cat shhhhh shhhhhh
shared-secret hs256 HS256 none null undefined root toor letmein iloveyou welcome abc123 a b x`.split(/\s+/).concat(['', 'keyboard cat', 'your secret', 'my secret'])

export function findSecret(token: string, extra: string[]): string | null {
  const t = decodeJwt(token)
  if (!/^HS(256|384|512)$/.test(String(t.header.alg))) throw new Error('Only HS256, HS384 and HS512 tokens use a shared secret')
  const wanted = Buffer.from(t.signature, 'base64url')
  return [...extra, ...COMMON].find((s) => crypto.createHmac(`sha${t.header.alg.slice(2)}`, s).update(t.signed).digest().equals(wanted)) ?? null
}

/** Saves the text forms in which servers commonly hold a public key, for algorithm confusion tests. */
export async function publicKey(i: { jwk?: Record<string, unknown>; tokens?: string[] }, keys: KeyStore, signal: AbortSignal) {
  let jwk = i.jwk as crypto.JsonWebKey | undefined
  if (!jwk) {
    if (i.tokens?.length !== 2) throw new Error('Give a jwk, or exactly two different RS tokens signed with the same key')
    i.tokens.forEach(decodeJwt)
    ;({ jwk } = await compute<{ jwk: crypto.JsonWebKey }>('recoverRsa', { tokens: i.tokens.map((t) => t.trim()) }, 900, signal))
  }
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' })
  const base = `key${1 + [...keys.keys()].filter((k) => /^key\d+-spki$/.test(k)).length}`
  const forms: Record<string, string> = { spki: String(key.export({ type: 'spki', format: 'pem' })) }
  if (key.asymmetricKeyType === 'rsa') forms.pkcs1 = String(key.export({ type: 'pkcs1', format: 'pem' }))
  const names: string[] = []
  for (const [form, pem] of Object.entries(forms))
    for (const [name, text] of [[`${base}-${form}`, pem], [`${base}-${form}-trimmed`, pem.trimEnd()]]) { keys.set(name, text); names.push(name) }
  return { jwk: key.export({ format: 'jwk' }), pem: forms.spki, names }
}
