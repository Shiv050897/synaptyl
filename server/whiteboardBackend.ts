import crypto from 'node:crypto'
import fs from 'node:fs'
import type http from 'node:http'
import path from 'node:path'
import type { Express, NextFunction, Request, Response } from 'express'
import { WebSocket, WebSocketServer } from 'ws'

// ============================================================================
// SERVER DATA MODELS (Mirrors all 13 Supabase PostgreSQL tables)
// ============================================================================

export type RoomType = 'private' | 'code' | 'public'
export type AccessPermission = 'view' | 'draw' | 'full'
export type MemberRole = 'owner' | 'editor' | 'viewer'
export type PageBackgroundStyle = 'plain' | 'grid' | 'dots' | 'ruled' | 'coordinate'

export interface UserProfile {
  id: string
  fullName: string
  email: string
  passwordHash: string
  avatarColor: string
  bio: string
  emailVerified: boolean
  verificationCode: string | null
  resetCode: string | null
  resetExpiresAt: string | null
  createdAt: string
  updatedAt: string
}

export interface WhiteboardObject {
  id: string
  pageId: string
  type:
    | 'pen'
    | 'pencil'
    | 'highlighter'
    | 'line'
    | 'arrow'
    | 'rectangle'
    | 'circle'
    | 'triangle'
    | 'text'
    | 'sticky'
    | 'image'
    | 'equation'
    | 'graph'
    | 'coordinate_plane'
    | 'number_line'
    | 'geometry'
  x: number
  y: number
  width?: number
  height?: number
  x2?: number
  y2?: number
  points?: Array<{ x: number; y: number }>
  strokeColor: string
  fillColor: string
  strokeWidth: number
  opacity: number
  text?: string
  fontSize?: number
  fontFamily?: string
  stickyColor?: string
  imageDataUrl?: string
  latex?: string
  graphExpression?: string
  graphMinX?: number
  graphMaxX?: number
  numberLineMin?: number
  numberLineMax?: number
  numberLineStep?: number
  geometryVariant?:
    | 'right_triangle'
    | 'equilateral_triangle'
    | 'parallelogram'
    | 'pentagon'
    | 'hexagon'
    | 'cube'
    | 'cylinder'
    | 'cone'
    | 'angle_arc'
  createdBy: string
  updatedBy: string
  updatedAt: string
  seq: number
}

export interface WhiteboardPage {
  id: string
  roomId: string
  title: string
  order: number
  backgroundColor: string
  backgroundStyle: PageBackgroundStyle
  objects: WhiteboardObject[]
  createdAt: string
  updatedAt: string
}

export interface RoomMember {
  id: string
  roomId: string
  userId: string | null
  guestToken: string | null
  displayName: string
  email?: string
  cursorColor: string
  role: MemberRole
  isGuest: boolean
  isRemoved: boolean
  joinedAt: string
  lastSeenAt: string
}

export interface RoomInvitation {
  id: string
  roomId: string
  invitedBy: string
  inviteCode: string
  invitedEmail: string | null
  grantedPermission: AccessPermission
  useCount: number
  createdAt: string
}

export interface DrawingOperation {
  seq: number
  roomId: string
  pageId: string
  objectId: string | null
  actorId: string
  actorName: string
  opType: 'create' | 'update' | 'delete' | 'clear' | 'restore'
  clientOpId: string
  createdAt: string
}

export interface RoomSession {
  id: string
  roomId: string
  startedBy: string
  startedAt: string
  endedAt: string | null
  peakParticipants: number
  totalOperations: number
}

export interface WhiteboardVersion {
  id: string
  roomId: string
  versionNumber: number
  label: string
  createdByName: string
  createdAt: string
  pagesSnapshot: WhiteboardPage[]
}

export interface UploadedFileRecord {
  id: string
  roomId: string
  pageId: string | null
  uploadedBy: string
  fileName: string
  mimeType: string
  byteSize: number
  createdAt: string
}

export interface NotificationRecord {
  id: string
  userId: string
  roomId: string | null
  kind: 'invite' | 'join' | 'permission' | 'room_update' | 'version' | 'info'
  title: string
  body: string
  isRead: boolean
  createdAt: string
}

export interface ActivityLogRecord {
  id: string
  roomId: string | null
  userId: string | null
  actorName: string
  action: string
  detail: string
  createdAt: string
}

export interface WhiteboardRoom {
  id: string
  ownerId: string
  ownerName: string
  roomCode: string
  name: string
  description: string
  subjectCategory: string
  roomType: RoomType
  defaultPermission: AccessPermission
  editingEnabled: boolean
  guestAccessEnabled: boolean
  isLocked: boolean
  isClosed: boolean
  autoSaveHistory: boolean
  passwordHash: string | null
  expiresAt: string | null
  seq: number
  pages: WhiteboardPage[]
  members: RoomMember[]
  invitations: RoomInvitation[]
  versions: WhiteboardVersion[]
  uploadedFiles: UploadedFileRecord[]
  recentOps: DrawingOperation[]
  sessions: RoomSession[]
  lastActivityAt: string
  lastSavedAt: string
  createdAt: string
  updatedAt: string
}

interface StoreData {
  users: UserProfile[]
  rooms: WhiteboardRoom[]
  notifications: NotificationRecord[]
  activityLogs: ActivityLogRecord[]
}

// ============================================================================
// CRYPTO, TOKENS, ROOM CODES & DISK PERSISTENCE
// ============================================================================

const DATA_DIR = path.resolve(process.cwd(), 'data')
const STORE_PATH = path.join(DATA_DIR, 'whiteboard-store.json')

const SESSION_SECRET =
  (process.env.WB_SESSION_SECRET && process.env.WB_SESSION_SECRET.trim().length >= 16
    ? process.env.WB_SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex'))

const CURSOR_PALETTE = [
  '#4338ca',
  '#0f766e',
  '#b45309',
  '#be123c',
  '#0369a1',
  '#7c3aed',
  '#15803d',
  '#c2410c',
]

function pickColor(seed: string): string {
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0
  return CURSOR_PALETTE[h % CURSOR_PALETTE.length]
}

function hashSecret(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex')
  const derived = crypto.pbkdf2Sync(plain, salt, 100_000, 32, 'sha256').toString('hex')
  return `${salt}:${derived}`
}

function verifySecret(plain: string, stored: string): boolean {
  const [salt, hex] = stored.split(':')
  if (!salt || !hex) return false
  const derived = crypto.pbkdf2Sync(plain, salt, 100_000, 32, 'sha256')
  const expected = Buffer.from(hex, 'hex')
  if (derived.length !== expected.length) return false
  return crypto.timingSafeEqual(derived, expected)
}

function signToken(payload: { uid: string; email: string; exp: number }): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url')
  return `${body}.${sig}`
}

function verifyToken(token: string | undefined | null): { uid: string; email: string } | null {
  if (!token) return null
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [body, sig] = parts
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url')
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      uid: string
      email: string
      exp: number
    }
    if (!parsed.uid || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return null
    return { uid: parsed.uid, email: parsed.email }
  } catch {
    return null
  }
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function generateUniqueRoomCode(subject: string, existing: Set<string>): string {
  const cleanPrefix = subject
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 4)
  const prefix = cleanPrefix.length >= 3 ? cleanPrefix : 'SYNC'

  for (let attempt = 0; attempt < 40; attempt++) {
    const bytes = crypto.randomBytes(6)
    let suffix = ''
    for (let i = 0; i < 6; i++) {
      suffix += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length]
    }
    const candidate = `${prefix}-${suffix}`
    if (!existing.has(candidate)) return candidate
  }
  return `SYNC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`
}

function loadStore(): StoreData {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8')
      const parsed = JSON.parse(raw) as Partial<StoreData>
      return {
        users: Array.isArray(parsed.users) ? parsed.users : [],
        rooms: Array.isArray(parsed.rooms) ? parsed.rooms : [],
        notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
        activityLogs: Array.isArray(parsed.activityLogs) ? parsed.activityLogs : [],
      }
    }
  } catch {
    // start fresh if corrupted
  }
  return { users: [], rooms: [], notifications: [], activityLogs: [] }
}

let store: StoreData = loadStore()
let persistTimer: NodeJS.Timeout | null = null

function flushStoreNow() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true })
    const tmp = `${STORE_PATH}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(store), 'utf8')
    fs.renameSync(tmp, STORE_PATH)
  } catch (err) {
    console.error('[whiteboard] failed to persist store:', err)
  }
}

function schedulePersist(immediate = false) {
  if (immediate) {
    if (persistTimer) {
      clearTimeout(persistTimer)
      persistTimer = null
    }
    flushStoreNow()
    return
  }
  if (persistTimer) return
  persistTimer = setTimeout(() => {
    persistTimer = null
    flushStoreNow()
  }, 450)
}

function sanitizeUser(u: UserProfile) {
  return {
    id: u.id,
    fullName: u.fullName,
    email: u.email,
    avatarColor: u.avatarColor,
    bio: u.bio,
    emailVerified: u.emailVerified,
    createdAt: u.createdAt,
  }
}

function isRoomExpired(room: WhiteboardRoom): boolean {
  if (!room.expiresAt) return false
  const ms = Date.parse(room.expiresAt)
  return Number.isFinite(ms) && Date.now() > ms
}

function roomSummary(room: WhiteboardRoom, liveCount: number) {
  return {
    id: room.id,
    ownerId: room.ownerId,
    ownerName: room.ownerName,
    roomCode: room.roomCode,
    name: room.name,
    description: room.description,
    subjectCategory: room.subjectCategory,
    roomType: room.roomType,
    defaultPermission: room.defaultPermission,
    editingEnabled: room.editingEnabled,
    guestAccessEnabled: room.guestAccessEnabled,
    isLocked: room.isLocked,
    isClosed: room.isClosed,
    isExpired: isRoomExpired(room),
    hasPassword: Boolean(room.passwordHash),
    expiresAt: room.expiresAt,
    pageCount: room.pages.length,
    objectCount: room.pages.reduce((s, p) => s + p.objects.length, 0),
    memberCount: room.members.filter((m) => !m.isRemoved).length,
    liveCount,
    lastActivityAt: room.lastActivityAt,
    lastSavedAt: room.lastSavedAt,
    createdAt: room.createdAt,
  }
}

function pushActivity(roomId: string | null, userId: string | null, actorName: string, action: string, detail: string) {
  store.activityLogs.unshift({
    id: `act-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    roomId,
    userId,
    actorName,
    action,
    detail,
    createdAt: new Date().toISOString(),
  })
  if (store.activityLogs.length > 400) store.activityLogs.length = 400
}

function pushNotification(
  userId: string,
  roomId: string | null,
  kind: NotificationRecord['kind'],
  title: string,
  body: string,
) {
  store.notifications.unshift({
    id: `ntf-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    userId,
    roomId,
    kind,
    title,
    body,
    isRead: false,
    createdAt: new Date().toISOString(),
  })
  if (store.notifications.length > 300) store.notifications.length = 300
}

function clonePages(pages: WhiteboardPage[]): WhiteboardPage[] {
  return JSON.parse(JSON.stringify(pages)) as WhiteboardPage[]
}

function createVersionSnapshot(room: WhiteboardRoom, label: string, actorName: string): WhiteboardVersion {
  const nextNum = (room.versions[0]?.versionNumber ?? 0) + 1
  const ver: WhiteboardVersion = {
    id: `ver-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    roomId: room.id,
    versionNumber: nextNum,
    label,
    createdByName: actorName,
    createdAt: new Date().toISOString(),
    pagesSnapshot: clonePages(room.pages),
  }
  room.versions.unshift(ver)
  if (room.versions.length > 25) room.versions.length = 25
  room.lastSavedAt = ver.createdAt
  return ver
}

function canMemberEdit(room: WhiteboardRoom, member: RoomMember | undefined): boolean {
  if (!member || member.isRemoved) return false
  if (room.isClosed || isRoomExpired(room)) return false
  if (member.role === 'owner' || (member.userId && member.userId === room.ownerId)) return true
  if (room.isLocked || !room.editingEnabled) return false
  return member.role === 'editor'
}

// ============================================================================
// SLIDING-WINDOW RATE LIMITER
// ============================================================================

const rateBuckets = new Map<string, { count: number; resetAt: number }>()

function rateLimit(maxPerMinute: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'local'}:${req.path}`
    const now = Date.now()
    const cur = rateBuckets.get(key)
    if (!cur || now > cur.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + 60_000 })
      next()
      return
    }
    cur.count++
    if (cur.count > maxPerMinute) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' })
      return
    }
    next()
  }
}

function extractBearer(req: Request): string | null {
  const auth = req.headers.authorization
  if (auth && auth.startsWith('Bearer ')) return auth.slice(7).trim()
  return null
}

function getAuthUser(req: Request): UserProfile | null {
  const verified = verifyToken(extractBearer(req))
  if (!verified) return null
  return store.users.find((u) => u.id === verified.uid) ?? null
}

// ============================================================================
// REAL-TIME WEBSOCKET HUB
// ============================================================================

interface LiveClient {
  clientId: string
  ws: WebSocket
  roomId: string | null
  memberId: string | null
  userId: string | null
  displayName: string
  cursorColor: string
  role: MemberRole
}

const roomSockets = new Map<string, Map<string, LiveClient>>()

function getLiveCount(roomId: string): number {
  return roomSockets.get(roomId)?.size ?? 0
}

function getLiveParticipants(roomId: string) {
  const map = roomSockets.get(roomId)
  if (!map) return []
  return Array.from(map.values()).map((c) => ({
    clientId: c.clientId,
    memberId: c.memberId,
    userId: c.userId,
    displayName: c.displayName,
    cursorColor: c.cursorColor,
    role: c.role,
  }))
}

function sendJson(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload))
  }
}

function broadcastRoom(roomId: string, payload: unknown, excludeClientId?: string) {
  const clients = roomSockets.get(roomId)
  if (!clients) return
  const encoded = JSON.stringify(payload)
  for (const [cid, client] of clients.entries()) {
    if (excludeClientId && cid === excludeClientId) continue
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(encoded)
    }
  }
}

function kickMemberSockets(roomId: string, memberId: string, reason: string) {
  const clients = roomSockets.get(roomId)
  if (!clients) return
  for (const [cid, client] of clients.entries()) {
    if (client.memberId === memberId) {
      sendJson(client.ws, { type: 'room:kicked', reason })
      client.ws.close(4003, reason)
      clients.delete(cid)
    }
  }
  broadcastRoom(roomId, {
    type: 'presence:update',
    participants: getLiveParticipants(roomId),
  })
}

// ============================================================================
// REGISTER ROUTES + WEBSOCKET SERVER
// ============================================================================

export function registerWhiteboardBackend(app: Express, server: http.Server) {
  const wss = new WebSocketServer({ noServer: true })

  server.on('upgrade', (req, socket, head) => {
    const pathname = (req.url || '').split('?')[0]
    if (pathname !== '/ws/whiteboard') return
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req)
    })
  })

  wss.on('connection', (ws) => {
    const client: LiveClient = {
      clientId: `cli-${crypto.randomBytes(6).toString('hex')}`,
      ws,
      roomId: null,
      memberId: null,
      userId: null,
      displayName: 'Guest',
      cursorColor: pickColor(crypto.randomBytes(4).toString('hex')),
      role: 'viewer',
    }

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>
      try {
        msg = JSON.parse(String(raw)) as Record<string, unknown>
      } catch {
        return
      }

      const type = String(msg.type || '')
      if (type === 'room:ping') {
        sendJson(ws, { type: 'room:pong', ts: Date.now() })
        return
      }

      // ---- SUBSCRIBE / INITIAL SYNC ----
      if (type === 'room:subscribe') {
        const roomId = String(msg.roomId || '')
        const token = typeof msg.token === 'string' ? msg.token : null
        const guestToken = typeof msg.guestToken === 'string' ? msg.guestToken : null

        const room = store.rooms.find((r) => r.id === roomId)
        if (!room) {
          sendJson(ws, { type: 'room:error', error: 'Whiteboard room not found.' })
          return
        }
        if (room.isClosed) {
          sendJson(ws, { type: 'room:error', error: 'This whiteboard room has been closed by the host.' })
          return
        }
        if (isRoomExpired(room)) {
          sendJson(ws, { type: 'room:error', error: 'This whiteboard room has expired.' })
          return
        }

        const verified = verifyToken(token)
        const user = verified ? store.users.find((u) => u.id === verified.uid) : null
        let member: RoomMember | undefined

        if (user) {
          member = room.members.find((m) => m.userId === user.id && !m.isRemoved)
          if (!member && room.ownerId === user.id) {
            member = {
              id: `mem-${crypto.randomBytes(6).toString('hex')}`,
              roomId: room.id,
              userId: user.id,
              guestToken: null,
              displayName: user.fullName,
              email: user.email,
              cursorColor: user.avatarColor,
              role: 'owner',
              isGuest: false,
              isRemoved: false,
              joinedAt: new Date().toISOString(),
              lastSeenAt: new Date().toISOString(),
            }
            room.members.push(member)
          }
        } else if (guestToken) {
          member = room.members.find((m) => m.guestToken === guestToken && !m.isRemoved)
        }

        if (!member) {
          sendJson(ws, { type: 'room:error', error: 'You do not have permission to connect to this room.' })
          return
        }

        // Remove from previous room if switching
        if (client.roomId && roomSockets.has(client.roomId)) {
          roomSockets.get(client.roomId)!.delete(client.clientId)
          broadcastRoom(client.roomId, {
            type: 'presence:update',
            participants: getLiveParticipants(client.roomId),
          })
        }

        member.lastSeenAt = new Date().toISOString()
        client.roomId = room.id
        client.memberId = member.id
        client.userId = member.userId
        client.displayName = member.displayName
        client.cursorColor = member.cursorColor
        client.role = member.role

        if (!roomSockets.has(room.id)) roomSockets.set(room.id, new Map())
        roomSockets.get(room.id)!.set(client.clientId, client)

        const activeSession = room.sessions[0]
        if (activeSession) {
          activeSession.peakParticipants = Math.max(
            activeSession.peakParticipants,
            getLiveCount(room.id),
          )
        }

        sendJson(ws, {
          type: 'room:init',
          clientId: client.clientId,
          myMemberId: member.id,
          myRole: member.role,
          room: {
            ...roomSummary(room, getLiveCount(room.id)),
            seq: room.seq,
            pages: room.pages,
            members: room.members.filter((m) => !m.isRemoved),
            versions: room.versions.map((v) => ({
              id: v.id,
              versionNumber: v.versionNumber,
              label: v.label,
              createdByName: v.createdByName,
              createdAt: v.createdAt,
            })),
            uploadedFiles: room.uploadedFiles,
          },
          participants: getLiveParticipants(room.id),
        })

        broadcastRoom(
          room.id,
          {
            type: 'presence:update',
            participants: getLiveParticipants(room.id),
            members: room.members.filter((m) => !m.isRemoved),
          },
          client.clientId,
        )
        schedulePersist()
        return
      }

      // All other events require an active subscribed room
      if (!client.roomId || !client.memberId) return
      const room = store.rooms.find((r) => r.id === client.roomId)
      if (!room) return
      const member = room.members.find((m) => m.id === client.memberId)
      if (!member || member.isRemoved) {
        sendJson(ws, { type: 'room:kicked', reason: 'Removed from room.' })
        ws.close(4003)
        return
      }

      // ---- LIVE CURSOR ----
      if (type === 'cursor:move') {
        broadcastRoom(
          room.id,
          {
            type: 'cursor:moved',
            clientId: client.clientId,
            displayName: member.displayName,
            cursorColor: member.cursorColor,
            pageId: String(msg.pageId || ''),
            x: Number(msg.x) || 0,
            y: Number(msg.y) || 0,
          },
          client.clientId,
        )
        return
      }

      // ---- OBJECT CREATE (IDEMPOTENT) ----
      if (type === 'object:create') {
        const clientOpId = String(msg.clientOpId || crypto.randomBytes(6).toString('hex'))
        if (!canMemberEdit(room, member)) {
          sendJson(ws, {
            type: 'op:rejected',
            clientOpId,
            objectId: (msg.object as { id?: string } | undefined)?.id,
            reason: room.isLocked ? 'Whiteboard is locked by host.' : 'You have view-only access.',
          })
          return
        }
        const pageId = String(msg.pageId || '')
        const page = room.pages.find((p) => p.id === pageId)
        const obj = msg.object as WhiteboardObject | undefined
        if (!page || !obj || !obj.id) return

        // Idempotency guard: skip duplicate creates during reconnect/retries
        if (page.objects.some((o) => o.id === obj.id)) {
          sendJson(ws, { type: 'op:ack', clientOpId, seq: room.seq, lastSavedAt: room.lastSavedAt })
          return
        }

        room.seq += 1
        const now = new Date().toISOString()
        const authoritative: WhiteboardObject = {
          ...obj,
          pageId: page.id,
          createdBy: member.displayName,
          updatedBy: member.displayName,
          updatedAt: now,
          seq: room.seq,
        }
        page.objects.push(authoritative)
        page.updatedAt = now
        room.lastActivityAt = now
        room.lastSavedAt = now
        room.updatedAt = now

        room.recentOps.unshift({
          seq: room.seq,
          roomId: room.id,
          pageId: page.id,
          objectId: authoritative.id,
          actorId: member.id,
          actorName: member.displayName,
          opType: 'create',
          clientOpId,
          createdAt: now,
        })
        if (room.recentOps.length > 200) room.recentOps.length = 200

        if (room.sessions[0]) room.sessions[0].totalOperations += 1
        if (room.autoSaveHistory && room.seq % 35 === 0) {
          createVersionSnapshot(room, `Autosave Checkpoint #${room.seq}`, member.displayName)
        }

        sendJson(ws, { type: 'op:ack', clientOpId, seq: room.seq, lastSavedAt: room.lastSavedAt })
        broadcastRoom(
          room.id,
          {
            type: 'object:created',
            pageId: page.id,
            object: authoritative,
            seq: room.seq,
            lastSavedAt: room.lastSavedAt,
          },
          client.clientId,
        )
        schedulePersist()
        return
      }

      // ---- OBJECT UPDATE (LWW) ----
      if (type === 'object:update') {
        const clientOpId = String(msg.clientOpId || crypto.randomBytes(6).toString('hex'))
        if (!canMemberEdit(room, member)) {
          sendJson(ws, { type: 'op:rejected', clientOpId, reason: 'Editing disabled or view-only access.' })
          return
        }
        const pageId = String(msg.pageId || '')
        const objectId = String(msg.objectId || '')
        const patch = msg.patch as Partial<WhiteboardObject> | undefined
        const page = room.pages.find((p) => p.id === pageId)
        if (!page || !patch) return
        const idx = page.objects.findIndex((o) => o.id === objectId)
        if (idx < 0) return

        room.seq += 1
        const now = new Date().toISOString()
        const updated: WhiteboardObject = {
          ...page.objects[idx],
          ...patch,
          id: objectId,
          pageId: page.id,
          updatedBy: member.displayName,
          updatedAt: now,
          seq: room.seq,
        }
        page.objects[idx] = updated
        page.updatedAt = now
        room.lastActivityAt = now
        room.lastSavedAt = now
        room.updatedAt = now

        sendJson(ws, { type: 'op:ack', clientOpId, seq: room.seq, lastSavedAt: room.lastSavedAt })
        broadcastRoom(
          room.id,
          {
            type: 'object:updated',
            pageId: page.id,
            object: updated,
            seq: room.seq,
            lastSavedAt: room.lastSavedAt,
          },
          client.clientId,
        )
        schedulePersist()
        return
      }

      // ---- OBJECT DELETE (IDEMPOTENT) ----
      if (type === 'object:delete') {
        const clientOpId = String(msg.clientOpId || crypto.randomBytes(6).toString('hex'))
        if (!canMemberEdit(room, member)) {
          sendJson(ws, { type: 'op:rejected', clientOpId, reason: 'Editing disabled or view-only access.' })
          return
        }
        const pageId = String(msg.pageId || '')
        const objectId = String(msg.objectId || '')
        const page = room.pages.find((p) => p.id === pageId)
        if (!page) return
        const before = page.objects.length
        page.objects = page.objects.filter((o) => o.id !== objectId)
        if (page.objects.length === before) {
          sendJson(ws, { type: 'op:ack', clientOpId, seq: room.seq, lastSavedAt: room.lastSavedAt })
          return
        }

        room.seq += 1
        const now = new Date().toISOString()
        page.updatedAt = now
        room.lastActivityAt = now
        room.lastSavedAt = now
        room.updatedAt = now

        sendJson(ws, { type: 'op:ack', clientOpId, seq: room.seq, lastSavedAt: room.lastSavedAt })
        broadcastRoom(
          room.id,
          {
            type: 'object:deleted',
            pageId: page.id,
            objectId,
            seq: room.seq,
            lastSavedAt: room.lastSavedAt,
          },
          client.clientId,
        )
        schedulePersist()
        return
      }

      // ---- CANVAS CLEAR (SAFE PRE-CLEAR SNAPSHOT) ----
      if (type === 'canvas:clear') {
        const clientOpId = String(msg.clientOpId || crypto.randomBytes(6).toString('hex'))
        const canClear =
          member.role === 'owner' ||
          (canMemberEdit(room, member) && room.defaultPermission === 'full')
        if (!canClear) {
          sendJson(ws, {
            type: 'op:rejected',
            clientOpId,
            reason: 'Only the host or Full Collaboration members can clear the canvas.',
          })
          return
        }
        const pageId = String(msg.pageId || '')
        const page = room.pages.find((p) => p.id === pageId)
        if (!page) return

        if (page.objects.length > 0) {
          createVersionSnapshot(room, `Before Clear (${page.title})`, member.displayName)
        }
        room.seq += 1
        const now = new Date().toISOString()
        page.objects = []
        page.updatedAt = now
        room.lastActivityAt = now
        room.lastSavedAt = now
        pushActivity(room.id, member.userId, member.displayName, 'canvas_cleared', `Cleared ${page.title}`)

        broadcastRoom(room.id, {
          type: 'canvas:cleared',
          pageId: page.id,
          seq: room.seq,
          lastSavedAt: room.lastSavedAt,
          versions: room.versions.map((v) => ({
            id: v.id,
            versionNumber: v.versionNumber,
            label: v.label,
            createdByName: v.createdByName,
            createdAt: v.createdAt,
          })),
        })
        schedulePersist(true)
        return
      }

      // ---- MULTI-PAGE SYNC OPERATIONS ----
      if (
        type === 'page:create' ||
        type === 'page:rename' ||
        type === 'page:duplicate' ||
        type === 'page:delete' ||
        type === 'page:reorder' ||
        type === 'page:background'
      ) {
        if (!canMemberEdit(room, member)) {
          sendJson(ws, { type: 'op:rejected', reason: 'You do not have permission to edit pages.' })
          return
        }
        const now = new Date().toISOString()
        let activePageId: string | undefined

        if (type === 'page:create') {
          const newPage: WhiteboardPage = {
            id: `page-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
            roomId: room.id,
            title: String(msg.title || `Page ${room.pages.length + 1}`).slice(0, 80),
            order: room.pages.length,
            backgroundColor: '#ffffff',
            backgroundStyle: 'grid',
            objects: [],
            createdAt: now,
            updatedAt: now,
          }
          room.pages.push(newPage)
          activePageId = newPage.id
        } else if (type === 'page:rename') {
          const p = room.pages.find((x) => x.id === String(msg.pageId || ''))
          if (p && String(msg.title || '').trim()) {
            p.title = String(msg.title).trim().slice(0, 80)
            p.updatedAt = now
          }
        } else if (type === 'page:duplicate') {
          const src = room.pages.find((x) => x.id === String(msg.pageId || ''))
          if (src) {
            const copyId = `page-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`
            const dup: WhiteboardPage = {
              ...src,
              id: copyId,
              title: `${src.title} (Copy)`.slice(0, 80),
              order: room.pages.length,
              objects: src.objects.map((o) => ({
                ...o,
                id: `obj-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
                pageId: copyId,
              })),
              createdAt: now,
              updatedAt: now,
            }
            room.pages.push(dup)
            activePageId = copyId
          }
        } else if (type === 'page:delete') {
          if (room.pages.length <= 1) return
          const delId = String(msg.pageId || '')
          room.pages = room.pages
            .filter((x) => x.id !== delId)
            .map((p, idx) => ({ ...p, order: idx }))
          activePageId = room.pages[0]?.id
        } else if (type === 'page:reorder') {
          const pageId = String(msg.pageId || '')
          const dir = String(msg.direction || 'up')
          const idx = room.pages.findIndex((x) => x.id === pageId)
          if (idx >= 0) {
            const swapIdx = dir === 'up' ? idx - 1 : idx + 1
            if (swapIdx >= 0 && swapIdx < room.pages.length) {
              const tmp = room.pages[idx]
              room.pages[idx] = room.pages[swapIdx]
              room.pages[swapIdx] = tmp
              room.pages.forEach((p, i) => {
                p.order = i
              })
            }
          }
        } else if (type === 'page:background') {
          const p = room.pages.find((x) => x.id === String(msg.pageId || ''))
          if (p) {
            if (typeof msg.backgroundColor === 'string') p.backgroundColor = msg.backgroundColor.slice(0, 24)
            if (
              typeof msg.backgroundStyle === 'string' &&
              ['plain', 'grid', 'dots', 'ruled', 'coordinate'].includes(msg.backgroundStyle)
            ) {
              p.backgroundStyle = msg.backgroundStyle as PageBackgroundStyle
            }
            p.updatedAt = now
          }
        }

        room.seq += 1
        room.lastActivityAt = now
        room.lastSavedAt = now
        broadcastRoom(room.id, {
          type: 'pages:synced',
          pages: room.pages,
          activePageId,
          seq: room.seq,
          lastSavedAt: room.lastSavedAt,
        })
        schedulePersist()
      }
    })

    ws.on('close', () => {
      if (client.roomId && roomSockets.has(client.roomId)) {
        roomSockets.get(client.roomId)!.delete(client.clientId)
        broadcastRoom(client.roomId, {
          type: 'presence:update',
          participants: getLiveParticipants(client.roomId),
        })
      }
    })
  })

  // ============================================================================
  // AUTHENTICATION REST API (/api/wb/auth/*)
  // ============================================================================

  app.post('/api/wb/auth/register', rateLimit(20), (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>
    const fullName = String(body.fullName || '').trim()
    const email = String(body.email || '').trim().toLowerCase()
    const password = String(body.password || '')

    if (fullName.length < 2 || fullName.length > 80) {
      res.status(400).json({ error: 'Please enter your full name (2–80 characters).' })
      return
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' })
      return
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' })
      return
    }
    if (store.users.some((u) => u.email === email)) {
      res.status(409).json({ error: 'An account with this email already exists. Please sign in instead.' })
      return
    }

    const now = new Date().toISOString()
    const verifyCode = String(crypto.randomInt(100000, 999999))
    const user: UserProfile = {
      id: `usr-${crypto.randomUUID()}`,
      fullName,
      email,
      passwordHash: hashSecret(password),
      avatarColor: pickColor(email),
      bio: '',
      emailVerified: false,
      verificationCode: verifyCode,
      resetCode: null,
      resetExpiresAt: null,
      createdAt: now,
      updatedAt: now,
    }
    store.users.push(user)
    pushNotification(
      user.id,
      null,
      'info',
      'Welcome to SYNAPTYL Boards!',
      `Verify your email with code ${verifyCode} in Profile & Settings, or create your first whiteboard room now.`,
    )
    pushActivity(null, user.id, user.fullName, 'user_registered', 'Created new whiteboard account')
    schedulePersist(true)

    const token = signToken({ uid: user.id, email: user.email, exp: Date.now() + 30 * 86400_000 })
    res.status(201).json({
      token,
      user: sanitizeUser(user),
      verificationCodeHint: verifyCode,
    })
  })

  app.post('/api/wb/auth/login', rateLimit(30), (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>
    const email = String(body.email || '').trim().toLowerCase()
    const password = String(body.password || '')

    const user = store.users.find((u) => u.email === email)
    if (!user || !verifySecret(password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' })
      return
    }

    const token = signToken({ uid: user.id, email: user.email, exp: Date.now() + 30 * 86400_000 })
    res.json({ token, user: sanitizeUser(user) })
  })

  app.get('/api/wb/auth/me', (req: Request, res: Response) => {
    const user = getAuthUser(req)
    if (!user) {
      res.status(401).json({ error: 'Not authenticated.' })
      return
    }
    res.json({ user: sanitizeUser(user) })
  })

  app.patch('/api/wb/auth/profile', (req: Request, res: Response) => {
    const user = getAuthUser(req)
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' })
      return
    }
    const body = req.body as Record<string, unknown>
    if (typeof body.fullName === 'string' && body.fullName.trim().length >= 2) {
      user.fullName = body.fullName.trim().slice(0, 80)
    }
    if (typeof body.bio === 'string') {
      user.bio = body.bio.trim().slice(0, 240)
    }
    if (typeof body.avatarColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.avatarColor)) {
      user.avatarColor = body.avatarColor
    }
    user.updatedAt = new Date().toISOString()
    schedulePersist(true)
    res.json({ user: sanitizeUser(user) })
  })

  app.post('/api/wb/auth/verify-email', (req: Request, res: Response) => {
    const user = getAuthUser(req)
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' })
      return
    }
    const code = String((req.body as Record<string, unknown>).code || '').trim()
    if (!user.verificationCode || code !== user.verificationCode) {
      res.status(400).json({ error: 'Incorrect verification code.' })
      return
    }
    user.emailVerified = true
    user.verificationCode = null
    user.updatedAt = new Date().toISOString()
    schedulePersist(true)
    res.json({ user: sanitizeUser(user) })
  })

  app.post('/api/wb/auth/forgot-password', rateLimit(15), (req: Request, res: Response) => {
    const email = String((req.body as Record<string, unknown>).email || '').trim().toLowerCase()
    const user = store.users.find((u) => u.email === email)
    if (!user) {
      // Do not reveal account existence strongly, but give helpful message in local preview
      res.json({
        ok: true,
        message: 'If an account exists for that email, a password reset code has been generated.',
      })
      return
    }
    const resetCode = String(crypto.randomInt(100000, 999999))
    user.resetCode = resetCode
    user.resetExpiresAt = new Date(Date.now() + 15 * 60_000).toISOString()
    schedulePersist(true)
    res.json({
      ok: true,
      message: 'Password reset code generated (valid for 15 minutes).',
      resetCodePreview: resetCode,
    })
  })

  app.post('/api/wb/auth/reset-password', rateLimit(15), (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>
    const email = String(body.email || '').trim().toLowerCase()
    const code = String(body.code || '').trim()
    const newPassword = String(body.newPassword || '')

    if (newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters.' })
      return
    }
    const user = store.users.find((u) => u.email === email)
    if (
      !user ||
      !user.resetCode ||
      user.resetCode !== code ||
      !user.resetExpiresAt ||
      Date.now() > Date.parse(user.resetExpiresAt)
    ) {
      res.status(400).json({ error: 'Invalid or expired reset code.' })
      return
    }

    user.passwordHash = hashSecret(newPassword)
    user.resetCode = null
    user.resetExpiresAt = null
    user.updatedAt = new Date().toISOString()
    schedulePersist(true)
    res.json({ ok: true, message: 'Password updated! You can now sign in with your new password.' })
  })

  app.post('/api/wb/auth/logout', (_req: Request, res: Response) => {
    res.json({ ok: true })
  })

  // ============================================================================
  // DASHBOARD & NOTIFICATIONS API
  // ============================================================================

  app.get('/api/wb/dashboard', (req: Request, res: Response) => {
    const user = getAuthUser(req)
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' })
      return
    }

    const myRooms = store.rooms
      .filter((r) => r.ownerId === user.id)
      .sort((a, b) => Date.parse(b.lastActivityAt) - Date.parse(a.lastActivityAt))
      .map((r) => roomSummary(r, getLiveCount(r.id)))

    const sharedRooms = store.rooms
      .filter(
        (r) =>
          r.ownerId !== user.id &&
          r.members.some((m) => m.userId === user.id && !m.isRemoved),
      )
      .sort((a, b) => Date.parse(b.lastActivityAt) - Date.parse(a.lastActivityAt))
      .map((r) => roomSummary(r, getLiveCount(r.id)))

    const recentRooms = [...myRooms, ...sharedRooms]
      .sort((a, b) => Date.parse(b.lastActivityAt) - Date.parse(a.lastActivityAt))
      .slice(0, 8)

    const accessibleRoomIds = new Set([...myRooms, ...sharedRooms].map((r) => r.id))
    const activityLogs = store.activityLogs
      .filter((a) => a.userId === user.id || (a.roomId && accessibleRoomIds.has(a.roomId)))
      .slice(0, 20)

    const notifications = store.notifications
      .filter((n) => n.userId === user.id)
      .slice(0, 25)

    res.json({
      myRooms,
      sharedRooms,
      recentRooms,
      savedWhiteboards: myRooms.filter((r) => r.objectCount > 0 || r.pageCount > 1),
      activityLogs,
      notifications,
    })
  })

  app.post('/api/wb/notifications/read-all', (req: Request, res: Response) => {
    const user = getAuthUser(req)
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' })
      return
    }
    for (const n of store.notifications) {
      if (n.userId === user.id) n.isRead = true
    }
    schedulePersist()
    res.json({ ok: true })
  })

  // ============================================================================
  // ROOMS CRUD, LOOKUP, JOIN & OWNER MANAGEMENT API
  // ============================================================================

  app.post('/api/wb/rooms', rateLimit(30), (req: Request, res: Response) => {
    const user = getAuthUser(req)
    if (!user) {
      res.status(401).json({ error: 'Please sign in to create a whiteboard room.' })
      return
    }
    const body = req.body as Record<string, unknown>
    const name = String(body.name || '').trim()
    if (!name || name.length > 140) {
      res.status(400).json({ error: 'Room name is required (max 140 characters).' })
      return
    }
    const description = String(body.description || '').trim().slice(0, 400)
    const subjectCategory = String(body.subjectCategory || 'Mathematics').trim().slice(0, 60)
    const roomTypeRaw = String(body.roomType || 'code')
    const roomType: RoomType =
      roomTypeRaw === 'private' || roomTypeRaw === 'public' ? roomTypeRaw : 'code'
    const permRaw = String(body.defaultPermission || 'draw')
    const defaultPermission: AccessPermission =
      permRaw === 'view' || permRaw === 'full' ? permRaw : 'draw'
    const editingEnabled = body.editingEnabled !== false
    const guestAccessEnabled = body.guestAccessEnabled !== false
    const autoSaveHistory = body.autoSaveHistory !== false
    const rawPassword = typeof body.password === 'string' ? body.password.trim() : ''
    const rawExpires = typeof body.expiresAt === 'string' && body.expiresAt.trim() ? body.expiresAt.trim() : null

    const existingCodes = new Set(store.rooms.map((r) => r.roomCode))
    const roomCode = generateUniqueRoomCode(subjectCategory, existingCodes)
    const now = new Date().toISOString()
    const roomId = `room-${crypto.randomUUID()}`

    const initialPage: WhiteboardPage = {
      id: `page-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      roomId,
      title: 'Page 1',
      order: 0,
      backgroundColor: '#ffffff',
      backgroundStyle: subjectCategory.toLowerCase().includes('math') ? 'grid' : 'plain',
      objects: [],
      createdAt: now,
      updatedAt: now,
    }

    const ownerMember: RoomMember = {
      id: `mem-${crypto.randomBytes(6).toString('hex')}`,
      roomId,
      userId: user.id,
      guestToken: null,
      displayName: user.fullName,
      email: user.email,
      cursorColor: user.avatarColor,
      role: 'owner',
      isGuest: false,
      isRemoved: false,
      joinedAt: now,
      lastSeenAt: now,
    }

    const room: WhiteboardRoom = {
      id: roomId,
      ownerId: user.id,
      ownerName: user.fullName,
      roomCode,
      name,
      description,
      subjectCategory,
      roomType,
      defaultPermission,
      editingEnabled,
      guestAccessEnabled,
      isLocked: false,
      isClosed: false,
      autoSaveHistory,
      passwordHash: rawPassword ? hashSecret(rawPassword) : null,
      expiresAt: rawExpires,
      seq: 1,
      pages: [initialPage],
      members: [ownerMember],
      invitations: [],
      versions: [],
      uploadedFiles: [],
      recentOps: [],
      sessions: [
        {
          id: `sess-${crypto.randomBytes(6).toString('hex')}`,
          roomId,
          startedBy: user.id,
          startedAt: now,
          endedAt: null,
          peakParticipants: 1,
          totalOperations: 0,
        },
      ],
      lastActivityAt: now,
      lastSavedAt: now,
      createdAt: now,
      updatedAt: now,
    }

    store.rooms.unshift(room)
    pushActivity(room.id, user.id, user.fullName, 'room_created', `Created "${room.name}" (${roomCode})`)
    schedulePersist(true)

    res.status(201).json({
      room: roomSummary(room, 0),
    })
  })

  // Safe pre-join preview (shows room name, host, password requirement — no private data)
  app.get('/api/wb/rooms/lookup/:code', rateLimit(60), (req: Request, res: Response) => {
    const code = String(req.params.code || '').trim().toUpperCase()
    const room = store.rooms.find((r) => r.roomCode === code)
    if (!room) {
      res.status(404).json({ error: `No whiteboard room found for code "${code}".` })
      return
    }
    res.json({
      preview: {
        id: room.id,
        roomCode: room.roomCode,
        name: room.name,
        description: room.description,
        subjectCategory: room.subjectCategory,
        ownerName: room.ownerName,
        roomType: room.roomType,
        defaultPermission: room.defaultPermission,
        guestAccessEnabled: room.guestAccessEnabled,
        hasPassword: Boolean(room.passwordHash),
        isLocked: room.isLocked,
        isClosed: room.isClosed,
        isExpired: isRoomExpired(room),
        liveCount: getLiveCount(room.id),
      },
    })
  })

  // Join a room via code or invitation link (supports registered users & guests if enabled)
  app.post('/api/wb/rooms/join', rateLimit(40), (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>
    const rawInput = String(body.roomCode || '').trim()
    const extracted = rawInput.includes('/join/')
      ? rawInput.split('/join/').pop()?.split(/[?#]/)[0] || rawInput
      : rawInput
    const code = extracted.trim().toUpperCase()
    const password = String(body.password || '').trim()
    const guestName = String(body.guestName || '').trim()

    const room = store.rooms.find((r) => r.roomCode === code)
    if (!room) {
      res.status(404).json({ error: `Room code "${code}" was not found.` })
      return
    }
    if (room.isClosed) {
      res.status(403).json({ error: 'This whiteboard room has been closed by its host.' })
      return
    }
    if (isRoomExpired(room)) {
      res.status(403).json({ error: 'This whiteboard room has expired.' })
      return
    }

    const user = getAuthUser(req)
    const isOwner = Boolean(user && user.id === room.ownerId)

    // Private room check: only owner or explicitly invited users may join
    if (room.roomType === 'private' && !isOwner) {
      const invited =
        user &&
        (room.members.some((m) => m.userId === user.id && !m.isRemoved) ||
          room.invitations.some((inv) => inv.invitedEmail && inv.invitedEmail.toLowerCase() === user.email))
      if (!invited) {
        res.status(403).json({
          error: 'This room is Private. Ask the host to invite your registered email or change room visibility.',
        })
        return
      }
    }

    // Room password validation
    if (room.passwordHash && !isOwner) {
      if (!password || !verifySecret(password, room.passwordHash)) {
        res.status(403).json({ error: 'Incorrect room password.' })
        return
      }
    }

    const now = new Date().toISOString()

    if (user) {
      const removed = room.members.find((m) => m.userId === user.id && m.isRemoved)
      if (removed && !isOwner) {
        res.status(403).json({ error: 'You were removed from this room by the host.' })
        return
      }

      let member = room.members.find((m) => m.userId === user.id && !m.isRemoved)
      if (!member) {
        const assignedRole: MemberRole = isOwner
          ? 'owner'
          : room.defaultPermission === 'view' || !room.editingEnabled
            ? 'viewer'
            : 'editor'
        member = {
          id: `mem-${crypto.randomBytes(6).toString('hex')}`,
          roomId: room.id,
          userId: user.id,
          guestToken: null,
          displayName: user.fullName,
          email: user.email,
          cursorColor: user.avatarColor,
          role: assignedRole,
          isGuest: false,
          isRemoved: false,
          joinedAt: now,
          lastSeenAt: now,
        }
        room.members.push(member)
        if (!isOwner) {
          pushNotification(
            room.ownerId,
            room.id,
            'join',
            `${user.fullName} joined "${room.name}"`,
            `Joined with ${assignedRole} access using room code ${room.roomCode}.`,
          )
        }
      } else {
        member.lastSeenAt = now
      }

      room.lastActivityAt = now
      pushActivity(room.id, user.id, user.fullName, 'member_joined', `Joined "${room.name}"`)
      schedulePersist(true)

      res.json({
        room: roomSummary(room, getLiveCount(room.id)),
        memberId: member.id,
        role: member.role,
      })
      return
    }

    // Guest access path
    if (!room.guestAccessEnabled) {
      res.status(401).json({ error: 'Guest access is disabled for this room. Please sign in or register to join.' })
      return
    }
    if (guestName.length < 2 || guestName.length > 50) {
      res.status(400).json({ error: 'Please enter a display name (2–50 characters) to join as a guest.' })
      return
    }

    const guestToken = `gst-${crypto.randomBytes(18).toString('hex')}`
    const assignedRole: MemberRole =
      room.defaultPermission === 'view' || !room.editingEnabled ? 'viewer' : 'editor'
    const member: RoomMember = {
      id: `mem-${crypto.randomBytes(6).toString('hex')}`,
      roomId: room.id,
      userId: null,
      guestToken,
      displayName: `${guestName} (Guest)`,
      cursorColor: pickColor(guestToken),
      role: assignedRole,
      isGuest: true,
      isRemoved: false,
      joinedAt: now,
      lastSeenAt: now,
    }
    room.members.push(member)
    room.lastActivityAt = now
    pushNotification(
      room.ownerId,
      room.id,
      'join',
      `${member.displayName} joined "${room.name}"`,
      `Guest joined via room code ${room.roomCode}.`,
    )
    pushActivity(room.id, null, member.displayName, 'guest_joined', `Guest joined "${room.name}"`)
    schedulePersist(true)

    res.json({
      room: roomSummary(room, getLiveCount(room.id)),
      memberId: member.id,
      guestToken,
      role: member.role,
    })
  })

  // Room owner settings update (lock/unlock, close/reopen, editing toggle, guest toggle, name)
  app.patch('/api/wb/rooms/:roomId', (req: Request, res: Response) => {
    const user = getAuthUser(req)
    const room = store.rooms.find((r) => r.id === req.params.roomId)
    if (!room) {
      res.status(404).json({ error: 'Room not found.' })
      return
    }
    if (!user || room.ownerId !== user.id) {
      res.status(403).json({ error: 'Only the room owner can modify room settings.' })
      return
    }
    const body = req.body as Record<string, unknown>
    if (typeof body.isLocked === 'boolean') room.isLocked = body.isLocked
    if (typeof body.isClosed === 'boolean') room.isClosed = body.isClosed
    if (typeof body.editingEnabled === 'boolean') room.editingEnabled = body.editingEnabled
    if (typeof body.guestAccessEnabled === 'boolean') room.guestAccessEnabled = body.guestAccessEnabled
    if (typeof body.name === 'string' && body.name.trim()) room.name = body.name.trim().slice(0, 140)
    if (
      typeof body.defaultPermission === 'string' &&
      ['view', 'draw', 'full'].includes(body.defaultPermission)
    ) {
      room.defaultPermission = body.defaultPermission as AccessPermission
    }
    room.updatedAt = new Date().toISOString()

    broadcastRoom(room.id, {
      type: 'room:settings_updated',
      settings: {
        name: room.name,
        isLocked: room.isLocked,
        isClosed: room.isClosed,
        editingEnabled: room.editingEnabled,
        guestAccessEnabled: room.guestAccessEnabled,
        defaultPermission: room.defaultPermission,
      },
    })
    pushActivity(
      room.id,
      user.id,
      user.fullName,
      'room_settings_updated',
      room.isClosed
        ? 'Closed whiteboard room'
        : room.isLocked
          ? 'Locked whiteboard editing'
          : 'Updated room settings',
    )
    schedulePersist(true)
    res.json({ room: roomSummary(room, getLiveCount(room.id)) })
  })

  // Protected room deletion (owner only)
  app.delete('/api/wb/rooms/:roomId', (req: Request, res: Response) => {
    const user = getAuthUser(req)
    const idx = store.rooms.findIndex((r) => r.id === req.params.roomId)
    if (idx < 0) {
      res.status(404).json({ error: 'Room not found.' })
      return
    }
    const room = store.rooms[idx]
    if (!user || room.ownerId !== user.id) {
      res.status(403).json({ error: 'Only the room owner can delete this whiteboard room.' })
      return
    }

    broadcastRoom(room.id, { type: 'room:kicked', reason: 'This room was deleted by the host.' })
    const clients = roomSockets.get(room.id)
    if (clients) {
      for (const c of clients.values()) c.ws.close(4004, 'Room deleted')
      roomSockets.delete(room.id)
    }

    store.rooms.splice(idx, 1)
    pushActivity(null, user.id, user.fullName, 'room_deleted', `Deleted room "${room.name}" (${room.roomCode})`)
    schedulePersist(true)
    res.json({ ok: true })
  })

  // Owner invites user by email (especially useful for Private rooms)
  app.post('/api/wb/rooms/:roomId/invite', (req: Request, res: Response) => {
    const user = getAuthUser(req)
    const room = store.rooms.find((r) => r.id === req.params.roomId)
    if (!room) {
      res.status(404).json({ error: 'Room not found.' })
      return
    }
    if (!user || room.ownerId !== user.id) {
      res.status(403).json({ error: 'Only the room owner can invite participants.' })
      return
    }
    const email = String((req.body as Record<string, unknown>).email || '').trim().toLowerCase()
    const permRaw = String((req.body as Record<string, unknown>).permission || 'draw')
    const grantedPermission: AccessPermission =
      permRaw === 'view' || permRaw === 'full' ? permRaw : 'draw'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Enter a valid email address to invite.' })
      return
    }

    const invite: RoomInvitation = {
      id: `inv-${crypto.randomBytes(6).toString('hex')}`,
      roomId: room.id,
      invitedBy: user.id,
      inviteCode: room.roomCode,
      invitedEmail: email,
      grantedPermission,
      useCount: 0,
      createdAt: new Date().toISOString(),
    }
    room.invitations.unshift(invite)

    const targetUser = store.users.find((u) => u.email === email)
    if (targetUser) {
      pushNotification(
        targetUser.id,
        room.id,
        'invite',
        `${user.fullName} invited you to "${room.name}"`,
        `Use room code ${room.roomCode} or click Join to collaborate.`,
      )
    }
    pushActivity(room.id, user.id, user.fullName, 'member_invited', `Invited ${email} (${grantedPermission})`)
    schedulePersist(true)
    res.status(201).json({ invitation: invite })
  })

  // Owner changes participant role or removes participant
  app.patch('/api/wb/rooms/:roomId/members/:memberId', (req: Request, res: Response) => {
    const user = getAuthUser(req)
    const room = store.rooms.find((r) => r.id === req.params.roomId)
    if (!room) {
      res.status(404).json({ error: 'Room not found.' })
      return
    }
    if (!user || room.ownerId !== user.id) {
      res.status(403).json({ error: 'Only the room owner can manage participants.' })
      return
    }
    const target = room.members.find((m) => m.id === req.params.memberId)
    if (!target || target.role === 'owner') {
      res.status(404).json({ error: 'Participant not found.' })
      return
    }

    const body = req.body as Record<string, unknown>
    if (body.remove === true) {
      target.isRemoved = true
      kickMemberSockets(room.id, target.id, 'You were removed by the room host.')
      pushActivity(room.id, user.id, user.fullName, 'member_removed', `Removed ${target.displayName}`)
      schedulePersist(true)
      res.json({ ok: true, members: room.members.filter((m) => !m.isRemoved) })
      return
    }

    if (body.role === 'editor' || body.role === 'viewer') {
      target.role = body.role
      const sockets = roomSockets.get(room.id)
      if (sockets) {
        for (const c of sockets.values()) {
          if (c.memberId === target.id) {
            c.role = body.role
            sendJson(c.ws, { type: 'member:role_updated', role: body.role })
          }
        }
      }
      broadcastRoom(room.id, {
        type: 'presence:update',
        participants: getLiveParticipants(room.id),
        members: room.members.filter((m) => !m.isRemoved),
      })
      if (target.userId) {
        pushNotification(
          target.userId,
          room.id,
          'permission',
          `Permissions updated in "${room.name}"`,
          `Host changed your role to ${body.role === 'editor' ? 'Editor (View & Draw)' : 'View Only'}.`,
        )
      }
      pushActivity(
        room.id,
        user.id,
        user.fullName,
        'permission_changed',
        `Set ${target.displayName} to ${body.role}`,
      )
      schedulePersist(true)
      res.json({ ok: true, members: room.members.filter((m) => !m.isRemoved) })
      return
    }

    res.status(400).json({ error: 'Specify role ("editor" | "viewer") or remove: true.' })
  })

  // Manual version snapshot save
  app.post('/api/wb/rooms/:roomId/versions', (req: Request, res: Response) => {
    const user = getAuthUser(req)
    const room = store.rooms.find((r) => r.id === req.params.roomId)
    if (!room) {
      res.status(404).json({ error: 'Room not found.' })
      return
    }
    const member = user ? room.members.find((m) => m.userId === user.id && !m.isRemoved) : undefined
    if (!canMemberEdit(room, member)) {
      res.status(403).json({ error: 'Editing permissions required to save a version snapshot.' })
      return
    }
    const label = String((req.body as Record<string, unknown>).label || 'Manual Snapshot').trim().slice(0, 80)
    const ver = createVersionSnapshot(room, label || 'Manual Snapshot', member!.displayName)
    pushActivity(room.id, user!.id, user!.fullName, 'version_saved', `Saved snapshot v${ver.versionNumber}: ${ver.label}`)
    broadcastRoom(room.id, {
      type: 'versions:updated',
      lastSavedAt: room.lastSavedAt,
      versions: room.versions.map((v) => ({
        id: v.id,
        versionNumber: v.versionNumber,
        label: v.label,
        createdByName: v.createdByName,
        createdAt: v.createdAt,
      })),
    })
    schedulePersist(true)
    res.status(201).json({
      version: {
        id: ver.id,
        versionNumber: ver.versionNumber,
        label: ver.label,
        createdByName: ver.createdByName,
        createdAt: ver.createdAt,
      },
    })
  })

  // Restore previous version snapshot
  app.post('/api/wb/rooms/:roomId/versions/:versionId/restore', (req: Request, res: Response) => {
    const user = getAuthUser(req)
    const room = store.rooms.find((r) => r.id === req.params.roomId)
    if (!room) {
      res.status(404).json({ error: 'Room not found.' })
      return
    }
    if (!user || room.ownerId !== user.id) {
      res.status(403).json({ error: 'Only the room owner can restore a previous version.' })
      return
    }
    const ver = room.versions.find((v) => v.id === req.params.versionId)
    if (!ver) {
      res.status(404).json({ error: 'Version snapshot not found.' })
      return
    }

    createVersionSnapshot(room, `Before Restore to v${ver.versionNumber}`, user.fullName)
    room.pages = clonePages(ver.pagesSnapshot)
    room.seq += 1
    room.lastActivityAt = new Date().toISOString()
    room.lastSavedAt = room.lastActivityAt

    broadcastRoom(room.id, {
      type: 'pages:synced',
      pages: room.pages,
      activePageId: room.pages[0]?.id,
      seq: room.seq,
      lastSavedAt: room.lastSavedAt,
    })
    pushActivity(room.id, user.id, user.fullName, 'version_restored', `Restored snapshot v${ver.versionNumber}`)
    schedulePersist(true)
    res.json({ ok: true, pages: room.pages })
  })

  // Validate & record uploaded file metadata (JPG, PNG, PDF up to 10 MB)
  app.post('/api/wb/rooms/:roomId/files', (req: Request, res: Response) => {
    const user = getAuthUser(req)
    const room = store.rooms.find((r) => r.id === req.params.roomId)
    if (!room) {
      res.status(404).json({ error: 'Room not found.' })
      return
    }
    const body = req.body as Record<string, unknown>
    const guestToken = typeof body.guestToken === 'string' ? body.guestToken : null
    const member = user
      ? room.members.find((m) => m.userId === user.id && !m.isRemoved)
      : guestToken
        ? room.members.find((m) => m.guestToken === guestToken && !m.isRemoved)
        : undefined
    if (!canMemberEdit(room, member)) {
      res.status(403).json({ error: 'Editing permissions required to upload files.' })
      return
    }
    const fileName = String(body.fileName || 'upload').slice(0, 140)
    const mimeType = String(body.mimeType || '')
    const byteSize = Number(body.byteSize) || 0
    const allowed = ['image/jpeg', 'image/png', 'application/pdf']
    if (!allowed.includes(mimeType)) {
      res.status(400).json({ error: 'Only JPG, PNG, and PDF files are supported.' })
      return
    }
    if (byteSize <= 0 || byteSize > 10 * 1024 * 1024) {
      res.status(400).json({ error: 'File size must be under 10 MB.' })
      return
    }

    const rec: UploadedFileRecord = {
      id: `file-${crypto.randomBytes(6).toString('hex')}`,
      roomId: room.id,
      pageId: typeof body.pageId === 'string' ? body.pageId : null,
      uploadedBy: member!.displayName,
      fileName,
      mimeType,
      byteSize,
      createdAt: new Date().toISOString(),
    }
    room.uploadedFiles.unshift(rec)
    pushActivity(room.id, member!.userId, member!.displayName, 'file_uploaded', `Uploaded ${fileName}`)
    schedulePersist()
    res.status(201).json({ file: rec })
  })
}
