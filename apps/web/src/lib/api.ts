/** Thin fetch client: bearer access token in memory, refresh token in an httpOnly cookie. */

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details: unknown

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

export interface PageMeta {
  page: number
  pageSize: number
  total: number
  totalPages: number
}

export interface Page<T> {
  data: T[]
  meta: PageMeta
}

const BASE = '/api/v1'

let accessToken: string | null = null
let refreshing: Promise<boolean> | null = null
let onSessionExpired: (() => void) | null = null

export const session = {
  setAccessToken(token: string | null) {
    accessToken = token
  },
  getAccessToken() {
    return accessToken
  },
  onExpired(cb: () => void) {
    onSessionExpired = cb
  },
}

/** Single-flight refresh so parallel 401s trigger one rotation only. */
export function refreshSession(): Promise<boolean> {
  refreshing ??= fetch(`${BASE}/auth/refresh`, { method: 'POST', headers: { 'x-sx-csrf': '1' } })
    .then(async (res) => {
      if (!res.ok) return false
      const body = await res.json()
      accessToken = body.data.accessToken
      return true
    })
    .catch(() => false)
    .finally(() => {
      refreshing = null
    })
  return refreshing
}

interface RequestOptions {
  method?: string
  body?: unknown
  form?: FormData
}

async function raw(path: string, opts: RequestOptions, retry = true): Promise<unknown> {
  const headers: Record<string, string> = {}
  if (opts.body !== undefined && !opts.form) headers['content-type'] = 'application/json'
  if (accessToken) headers.authorization = `Bearer ${accessToken}`

  let res: Response
  try {
    res = await fetch(`${BASE}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
    })
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server. Check your connection.')
  }

  if (res.status === 401 && retry && accessToken) {
    if (await refreshSession()) return raw(path, opts, false)
    accessToken = null
    onSessionExpired?.()
  }

  const body = res.status === 204 ? null : await res.json().catch(() => null)
  if (!res.ok) {
    const err = body?.error
    throw new ApiError(res.status, err?.code ?? 'ERROR', err?.message ?? `Request failed (${res.status})`, err?.details)
  }
  return body
}

export const api = {
  async get<T>(path: string): Promise<T> {
    return ((await raw(path, {})) as { data: T }).data
  },
  async page<T>(path: string): Promise<Page<T>> {
    return (await raw(path, {})) as Page<T>
  },
  async post<T>(path: string, body?: unknown): Promise<T> {
    return ((await raw(path, { method: 'POST', body: body ?? {} })) as { data: T }).data
  },
  async patch<T>(path: string, body: unknown): Promise<T> {
    return ((await raw(path, { method: 'PATCH', body })) as { data: T }).data
  },
  async del<T>(path: string): Promise<T> {
    return ((await raw(path, { method: 'DELETE' })) as { data: T }).data
  },
  async upload<T>(path: string, file: File): Promise<T> {
    const form = new FormData()
    form.append('file', file)
    return ((await raw(path, { method: 'POST', form })) as { data: T }).data
  },
  /** Fetches a file with the session token and saves it through the browser. */
  async download(path: string, fallbackName: string): Promise<void> {
    const get = () => fetch(`${BASE}${path}`, { headers: accessToken ? { authorization: `Bearer ${accessToken}` } : {} })
    let res: Response
    try {
      res = await get()
      if (res.status === 401 && accessToken && (await refreshSession())) res = await get()
    } catch {
      throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server. Check your connection.')
    }
    if (!res.ok) {
      const err = (await res.json().catch(() => null))?.error
      throw new ApiError(res.status, err?.code ?? 'ERROR', err?.message ?? `Download failed (${res.status})`, err?.details)
    }
    const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? fallbackName
    const url = URL.createObjectURL(await res.blob())
    const a = document.createElement('a')
    a.href = url
    a.download = name
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  },
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : 'Something went wrong'
}
