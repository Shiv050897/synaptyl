import { useCallback, useEffect, useRef, useState } from 'react'
import { getSavedToken } from './api'
import type {
  ActiveRoomState,
  LiveParticipant,
  MemberRole,
  PageBackgroundStyle,
  RemoteCursor,
  RoomMember,
  RoomVersionMeta,
  WhiteboardObject,
  WhiteboardPage,
} from './types'

export type ConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected'
export type SaveIndicatorState = 'saved' | 'saving' | 'offline_queued'

interface PendingOp {
  clientOpId: string
  payload: Record<string, unknown>
}

export function useWhiteboardSocket(params: {
  roomId: string
  guestToken?: string | null
  onKicked?: (reason: string) => void
}) {
  const { roomId, guestToken, onKicked } = params
  const [connectionState, setConnectionState] = useState<ConnectionState>('connecting')
  const [saveState, setSaveState] = useState<SaveIndicatorState>('saved')
  const [room, setRoom] = useState<ActiveRoomState | null>(null)
  const [activePageId, setActivePageId] = useState<string>('')
  const [myRole, setMyRole] = useState<MemberRole>('viewer')
  const [myMemberId, setMyMemberId] = useState<string>('')
  const [participants, setParticipants] = useState<LiveParticipant[]>([])
  const [cursors, setCursors] = useState<Record<string, RemoteCursor>>({})
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const wsRef = useRef<WebSocket | null>(null)
  const reconnectTimerRef = useRef<number | null>(null)
  const reconnectAttemptsRef = useRef(0)
  const pendingQueueRef = useRef<PendingOp[]>([])
  const lastCursorSentRef = useRef(0)
  const unmountedRef = useRef(false)
  const onKickedRef = useRef(onKicked)
  onKickedRef.current = onKicked

  const sendOrQueue = useCallback((payload: Record<string, unknown>, queueIfOffline = true) => {
    const clientOpId =
      typeof payload.clientOpId === 'string'
        ? payload.clientOpId
        : `op-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    const full = { ...payload, clientOpId }

    const ws = wsRef.current
    if (ws && ws.readyState === WebSocket.OPEN) {
      if (queueIfOffline) setSaveState('saving')
      ws.send(JSON.stringify(full))
    } else if (queueIfOffline) {
      pendingQueueRef.current.push({ clientOpId, payload: full })
      setSaveState('offline_queued')
    }
    return clientOpId
  }, [])

  useEffect(() => {
    unmountedRef.current = false

    const connect = () => {
      if (unmountedRef.current) return
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
      const wsUrl = `${protocol}//${window.location.host}/ws/whiteboard`
      setConnectionState(reconnectAttemptsRef.current === 0 ? 'connecting' : 'reconnecting')

      const ws = new WebSocket(wsUrl)
      wsRef.current = ws

      ws.onopen = () => {
        if (unmountedRef.current) {
          ws.close()
          return
        }
        reconnectAttemptsRef.current = 0
        setConnectionState('connected')
        setErrorMsg(null)
        ws.send(
          JSON.stringify({
            type: 'room:subscribe',
            roomId,
            token: getSavedToken(),
            guestToken: guestToken ?? null,
          }),
        )
      }

      ws.onmessage = (evt) => {
        let msg: Record<string, unknown>
        try {
          msg = JSON.parse(String(evt.data)) as Record<string, unknown>
        } catch {
          return
        }

        const type = String(msg.type || '')

        if (type === 'room:error') {
          setErrorMsg(String(msg.error || 'Connection error.'))
          return
        }

        if (type === 'room:kicked') {
          onKickedRef.current?.(String(msg.reason || 'Disconnected from room.'))
          return
        }

        if (type === 'room:init') {
          const initRoom = msg.room as ActiveRoomState
          setRoom(initRoom)
          setMyRole((msg.myRole as MemberRole) || 'viewer')
          setMyMemberId(String(msg.myMemberId || ''))
          setParticipants((msg.participants as LiveParticipant[]) || [])
          setActivePageId((prev) =>
            prev && initRoom.pages.some((p) => p.id === prev)
              ? prev
              : initRoom.pages[0]?.id || '',
          )

          // Flush any edits buffered during temporary offline disconnect
          if (pendingQueueRef.current.length > 0 && ws.readyState === WebSocket.OPEN) {
            const toFlush = [...pendingQueueRef.current]
            pendingQueueRef.current = []
            for (const item of toFlush) {
              ws.send(JSON.stringify(item.payload))
            }
          }
          setSaveState('saved')
          return
        }

        if (type === 'presence:update') {
          setParticipants((msg.participants as LiveParticipant[]) || [])
          if (Array.isArray(msg.members)) {
            setRoom((prev) => (prev ? { ...prev, members: msg.members as RoomMember[] } : prev))
          }
          return
        }

        if (type === 'cursor:moved') {
          const cid = String(msg.clientId || '')
          if (!cid) return
          setCursors((prev) => ({
            ...prev,
            [cid]: {
              clientId: cid,
              displayName: String(msg.displayName || 'Participant'),
              cursorColor: String(msg.cursorColor || '#4338ca'),
              pageId: String(msg.pageId || ''),
              x: Number(msg.x) || 0,
              y: Number(msg.y) || 0,
              updatedAt: Date.now(),
            },
          }))
          return
        }

        if (type === 'op:ack') {
          setSaveState(pendingQueueRef.current.length > 0 ? 'offline_queued' : 'saved')
          if (typeof msg.lastSavedAt === 'string') {
            setRoom((prev) => (prev ? { ...prev, lastSavedAt: msg.lastSavedAt as string } : prev))
          }
          return
        }

        if (type === 'op:rejected') {
          setErrorMsg(String(msg.reason || 'Action not permitted.'))
          // Roll back rejected optimistic create if objectId is returned
          const rejId = typeof msg.objectId === 'string' ? msg.objectId : null
          if (rejId) {
            setRoom((prev) => {
              if (!prev) return prev
              return {
                ...prev,
                pages: prev.pages.map((p) => ({
                  ...p,
                  objects: p.objects.filter((o) => o.id !== rejId),
                })),
              }
            })
          }
          setSaveState('saved')
          return
        }

        if (type === 'object:created') {
          const pageId = String(msg.pageId || '')
          const obj = msg.object as WhiteboardObject
          setRoom((prev) => {
            if (!prev) return prev
            return {
              ...prev,
              lastSavedAt: String(msg.lastSavedAt || prev.lastSavedAt),
              pages: prev.pages.map((p) => {
                if (p.id !== pageId) return p
                // Idempotent check
                if (p.objects.some((o) => o.id === obj.id)) return p
                return { ...p, objects: [...p.objects, obj] }
              }),
            }
          })
          return
        }

        if (type === 'object:updated') {
          const pageId = String(msg.pageId || '')
          const obj = msg.object as WhiteboardObject
          setRoom((prev) => {
            if (!prev) return prev
            return {
              ...prev,
              lastSavedAt: String(msg.lastSavedAt || prev.lastSavedAt),
              pages: prev.pages.map((p) =>
                p.id !== pageId
                  ? p
                  : { ...p, objects: p.objects.map((o) => (o.id === obj.id ? obj : o)) },
              ),
            }
          })
          return
        }

        if (type === 'object:deleted') {
          const pageId = String(msg.pageId || '')
          const objectId = String(msg.objectId || '')
          setRoom((prev) => {
            if (!prev) return prev
            return {
              ...prev,
              lastSavedAt: String(msg.lastSavedAt || prev.lastSavedAt),
              pages: prev.pages.map((p) =>
                p.id !== pageId
                  ? p
                  : { ...p, objects: p.objects.filter((o) => o.id !== objectId) },
              ),
            }
          })
          return
        }

        if (type === 'canvas:cleared') {
          const pageId = String(msg.pageId || '')
          setRoom((prev) => {
            if (!prev) return prev
            return {
              ...prev,
              lastSavedAt: String(msg.lastSavedAt || prev.lastSavedAt),
              versions: Array.isArray(msg.versions)
                ? (msg.versions as RoomVersionMeta[])
                : prev.versions,
              pages: prev.pages.map((p) => (p.id === pageId ? { ...p, objects: [] } : p)),
            }
          })
          return
        }

        if (type === 'pages:synced') {
          const pages = msg.pages as WhiteboardPage[]
          const nextActive = typeof msg.activePageId === 'string' ? msg.activePageId : null
          setRoom((prev) =>
            prev
              ? {
                  ...prev,
                  pages,
                  lastSavedAt: String(msg.lastSavedAt || prev.lastSavedAt),
                }
              : prev,
          )
          if (nextActive) {
            setActivePageId(nextActive)
          } else {
            setActivePageId((cur) => (pages.some((p) => p.id === cur) ? cur : pages[0]?.id || ''))
          }
          setSaveState('saved')
          return
        }

        if (type === 'room:settings_updated') {
          const settings = msg.settings as Partial<ActiveRoomState>
          setRoom((prev) => (prev ? { ...prev, ...settings } : prev))
          return
        }

        if (type === 'member:role_updated') {
          setMyRole(msg.role as MemberRole)
          return
        }

        if (type === 'versions:updated') {
          setRoom((prev) =>
            prev
              ? {
                  ...prev,
                  lastSavedAt: String(msg.lastSavedAt || prev.lastSavedAt),
                  versions: (msg.versions as RoomVersionMeta[]) || prev.versions,
                }
              : prev,
          )
        }
      }

      ws.onclose = () => {
        if (unmountedRef.current) return
        setConnectionState('reconnecting')
        const delay = Math.min(8000, 900 * Math.pow(1.6, reconnectAttemptsRef.current))
        reconnectAttemptsRef.current += 1
        reconnectTimerRef.current = window.setTimeout(connect, delay)
      }
    }

    connect()

    // Clean up stale cursors every 4 seconds
    const cursorGc = window.setInterval(() => {
      const cutoff = Date.now() - 8000
      setCursors((prev) => {
        const next: Record<string, RemoteCursor> = {}
        let changed = false
        for (const [k, v] of Object.entries(prev)) {
          if (v.updatedAt >= cutoff) next[k] = v
          else changed = true
        }
        return changed ? next : prev
      })
    }, 4000)

    return () => {
      unmountedRef.current = true
      window.clearInterval(cursorGc)
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current)
      if (wsRef.current) wsRef.current.close()
    }
  }, [roomId, guestToken])

  // Optimistic collaborative mutations
  const createObject = useCallback(
    (pageId: string, object: WhiteboardObject) => {
      setRoom((prev) => {
        if (!prev) return prev
        return {
          ...prev,
          pages: prev.pages.map((p) => {
            if (p.id !== pageId || p.objects.some((o) => o.id === object.id)) return p
            return { ...p, objects: [...p.objects, object] }
          }),
        }
      })
      sendOrQueue({ type: 'object:create', pageId, object })
    },
    [sendOrQueue],
  )

  const updateObject = useCallback(
    (pageId: string, objectId: string, patch: Partial<WhiteboardObject>) => {
      setRoom((prev) => {
        if (!prev) return prev
        return {
          ...prev,
          pages: prev.pages.map((p) =>
            p.id !== pageId
              ? p
              : {
                  ...p,
                  objects: p.objects.map((o) => (o.id === objectId ? { ...o, ...patch } : o)),
                },
          ),
        }
      })
      sendOrQueue({ type: 'object:update', pageId, objectId, patch })
    },
    [sendOrQueue],
  )

  const deleteObject = useCallback(
    (pageId: string, objectId: string) => {
      setRoom((prev) => {
        if (!prev) return prev
        return {
          ...prev,
          pages: prev.pages.map((p) =>
            p.id !== pageId ? p : { ...p, objects: p.objects.filter((o) => o.id !== objectId) },
          ),
        }
      })
      sendOrQueue({ type: 'object:delete', pageId, objectId })
    },
    [sendOrQueue],
  )

  const clearCanvas = useCallback(
    (pageId: string) => {
      setRoom((prev) => {
        if (!prev) return prev
        return {
          ...prev,
          pages: prev.pages.map((p) => (p.id === pageId ? { ...p, objects: [] } : p)),
        }
      })
      sendOrQueue({ type: 'canvas:clear', pageId })
    },
    [sendOrQueue],
  )

  const sendCursor = useCallback((pageId: string, x: number, y: number) => {
    const now = Date.now()
    if (now - lastCursorSentRef.current < 42) return
    lastCursorSentRef.current = now
    const ws = wsRef.current
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'cursor:move', pageId, x, y }))
    }
  }, [])

  const addPage = useCallback((title?: string) => {
    sendOrQueue({ type: 'page:create', title })
  }, [sendOrQueue])

  const renamePage = useCallback((pageId: string, title: string) => {
    sendOrQueue({ type: 'page:rename', pageId, title })
  }, [sendOrQueue])

  const duplicatePage = useCallback((pageId: string) => {
    sendOrQueue({ type: 'page:duplicate', pageId })
  }, [sendOrQueue])

  const deletePage = useCallback((pageId: string) => {
    sendOrQueue({ type: 'page:delete', pageId })
  }, [sendOrQueue])

  const reorderPage = useCallback((pageId: string, direction: 'up' | 'down') => {
    sendOrQueue({ type: 'page:reorder', pageId, direction })
  }, [sendOrQueue])

  const updatePageBackground = useCallback(
    (pageId: string, backgroundColor: string, backgroundStyle: PageBackgroundStyle) => {
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              pages: prev.pages.map((p) =>
                p.id === pageId ? { ...p, backgroundColor, backgroundStyle } : p,
              ),
            }
          : prev,
      )
      sendOrQueue({ type: 'page:background', pageId, backgroundColor, backgroundStyle })
    },
    [sendOrQueue],
  )

  return {
    connectionState,
    saveState,
    room,
    activePageId,
    setActivePageId,
    myRole,
    myMemberId,
    participants,
    cursors,
    errorMsg,
    clearError: () => setErrorMsg(null),
    createObject,
    updateObject,
    deleteObject,
    clearCanvas,
    sendCursor,
    addPage,
    renamePage,
    duplicatePage,
    deletePage,
    reorderPage,
    updatePageBackground,
  }
}
