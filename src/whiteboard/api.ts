import type {
  AccessPermission,
  DashboardPayload,
  MemberRole,
  RoomPreview,
  RoomSummary,
  RoomType,
  WbUser,
} from './types'

const TOKEN_KEY = 'synaptyl_wb_token_v1'

export function getSavedToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function setSavedToken(token: string | null) {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token)
    else window.localStorage.removeItem(TOKEN_KEY)
  } catch {
    // ignore storage quota
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getSavedToken()
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  }
  if (token) headers.Authorization = `Bearer ${token}`

  const resp = await fetch(path, { ...init, headers })
  const data = (await resp.json().catch(() => ({}))) as T & { error?: string }
  if (!resp.ok) {
    throw new Error(data.error || `Request failed (${resp.status})`)
  }
  return data
}

export const wbApi = {
  register(payload: { fullName: string; email: string; password: string }) {
    return request<{ token: string; user: WbUser; verificationCodeHint?: string }>(
      '/api/wb/auth/register',
      { method: 'POST', body: JSON.stringify(payload) },
    )
  },

  login(payload: { email: string; password: string }) {
    return request<{ token: string; user: WbUser }>('/api/wb/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  me() {
    return request<{ user: WbUser }>('/api/wb/auth/me')
  },

  updateProfile(payload: { fullName?: string; bio?: string; avatarColor?: string }) {
    return request<{ user: WbUser }>('/api/wb/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    })
  },

  verifyEmail(code: string) {
    return request<{ user: WbUser }>('/api/wb/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ code }),
    })
  },

  forgotPassword(email: string) {
    return request<{ ok: boolean; message: string; resetCodePreview?: string }>(
      '/api/wb/auth/forgot-password',
      { method: 'POST', body: JSON.stringify({ email }) },
    )
  },

  resetPassword(payload: { email: string; code: string; newPassword: string }) {
    return request<{ ok: boolean; message: string }>('/api/wb/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  logout() {
    return request<{ ok: boolean }>('/api/wb/auth/logout', { method: 'POST' })
  },

  getDashboard() {
    return request<DashboardPayload>('/api/wb/dashboard')
  },

  markAllNotificationsRead() {
    return request<{ ok: boolean }>('/api/wb/notifications/read-all', { method: 'POST' })
  },

  createRoom(payload: {
    name: string
    description: string
    subjectCategory: string
    roomType: RoomType
    defaultPermission: AccessPermission
    editingEnabled: boolean
    guestAccessEnabled: boolean
    autoSaveHistory: boolean
    password?: string
    expiresAt?: string
  }) {
    return request<{ room: RoomSummary }>('/api/wb/rooms', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  lookupRoom(code: string) {
    const clean = code.includes('/join/')
      ? code.split('/join/').pop()?.split(/[?#]/)[0] || code
      : code
    return request<{ preview: RoomPreview }>(
      `/api/wb/rooms/lookup/${encodeURIComponent(clean.trim().toUpperCase())}`,
    )
  },

  joinRoom(payload: { roomCode: string; password?: string; guestName?: string }) {
    return request<{
      room: RoomSummary
      memberId: string
      role: MemberRole
      guestToken?: string
    }>('/api/wb/rooms/join', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  updateRoom(
    roomId: string,
    patch: {
      isLocked?: boolean
      isClosed?: boolean
      editingEnabled?: boolean
      guestAccessEnabled?: boolean
      name?: string
      defaultPermission?: AccessPermission
    },
  ) {
    return request<{ room: RoomSummary }>(`/api/wb/rooms/${encodeURIComponent(roomId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    })
  },

  deleteRoom(roomId: string) {
    return request<{ ok: boolean }>(`/api/wb/rooms/${encodeURIComponent(roomId)}`, {
      method: 'DELETE',
    })
  },

  inviteMember(roomId: string, email: string, permission: AccessPermission) {
    return request<{ invitation: { id: string; invitedEmail: string } }>(
      `/api/wb/rooms/${encodeURIComponent(roomId)}/invite`,
      { method: 'POST', body: JSON.stringify({ email, permission }) },
    )
  },

  updateMember(roomId: string, memberId: string, payload: { role?: 'editor' | 'viewer'; remove?: boolean }) {
    return request<{ ok: boolean }>(
      `/api/wb/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(memberId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    )
  },

  saveVersion(roomId: string, label: string) {
    return request<{ version: { id: string; versionNumber: number; label: string } }>(
      `/api/wb/rooms/${encodeURIComponent(roomId)}/versions`,
      { method: 'POST', body: JSON.stringify({ label }) },
    )
  },

  restoreVersion(roomId: string, versionId: string) {
    return request<{ ok: boolean }>(
      `/api/wb/rooms/${encodeURIComponent(roomId)}/versions/${encodeURIComponent(versionId)}/restore`,
      { method: 'POST' },
    )
  },

  recordUploadedFile(
    roomId: string,
    payload: {
      pageId: string
      fileName: string
      mimeType: string
      byteSize: number
      guestToken?: string | null
    },
  ) {
    return request<{ file: { id: string } }>(
      `/api/wb/rooms/${encodeURIComponent(roomId)}/files`,
      { method: 'POST', body: JSON.stringify(payload) },
    )
  },
}
