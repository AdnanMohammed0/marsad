export async function api<T = unknown>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(url, { method, ...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) })
  const data = await res.json().catch(() => ({ error: `The app answered with ${res.status}` }))
  if (!res.ok) throw new Error(data.error)
  return data
}
