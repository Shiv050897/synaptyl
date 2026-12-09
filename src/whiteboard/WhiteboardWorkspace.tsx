import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import katex from 'katex'
import 'katex/dist/katex.min.css'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpRight,
  Check,
  Circle,
  Compass,
  Copy,
  Download,
  Eraser,
  FileImage,
  FileText,
  Grid3X3,
  Highlighter,
  History,
  Layers,
  Link2,
  Lock,
  Maximize2,
  Minus,
  MousePointer2,
  Pen,
  Pencil,
  Plus,
  Redo2,
  Ruler,
  Save,
  Share2,
  Sigma,
  SlidersHorizontal,
  Square,
  StickyNote,
  Trash2,
  Triangle,
  Type,
  Undo2,
  Unlock,
  Upload,
  UserMinus,
  UserPlus,
  Users,
  Wifi,
  WifiOff,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { wbApi } from './api'
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  getObjectBounds,
  hitTestObject,
  renderPageToCanvas,
  renderPageToPngDataUrl,
} from './canvasRenderer'
import MathInstrumentsOverlay from './MathInstrumentsOverlay'
import { MATH_QUICK_SYMBOLS, compileMathFunction } from './mathParser'
import {
  exportSessionJson,
  exportWhiteboardPagesToPdf,
  renderPdfToPageImages,
  triggerDownload,
} from './pdfTools'
import type {
  GeometryVariant,
  PageBackgroundStyle,
  WbUser,
  WhiteboardObject,
  WhiteboardTool,
} from './types'
import { useWhiteboardSocket } from './useWhiteboardSocket'

interface WhiteboardWorkspaceProps {
  roomId: string
  guestToken?: string | null
  currentUser: WbUser | null
  onExit: (notice?: string) => void
}

type HistoryEntry =
  | { kind: 'create'; pageId: string; object: WhiteboardObject }
  | { kind: 'delete'; pageId: string; object: WhiteboardObject }
  | { kind: 'update'; pageId: string; before: WhiteboardObject; after: WhiteboardObject }

const STROKE_COLORS = [
  '#0f172a',
  '#4338ca',
  '#2563eb',
  '#059669',
  '#d97706',
  '#dc2626',
  '#9333ea',
  '#0891b2',
]

const FILL_COLORS = [
  'transparent',
  '#eef2ff',
  '#dbeafe',
  '#d1fae5',
  '#fef3c7',
  '#fee2e2',
  '#f3e8ff',
]

const STICKY_COLORS = ['#fef08a', '#bbf7d0', '#bfdbfe', '#fbcfe8', '#fed7aa']

const BG_COLORS = [
  { label: 'White', value: '#ffffff' },
  { label: 'Warm Paper', value: '#fffdf5' },
  { label: 'Slate Light', value: '#f8fafc' },
  { label: 'Chalkboard', value: '#1e293b' },
]

const GEOMETRY_OPTIONS: Array<{ variant: GeometryVariant; label: string }> = [
  { variant: 'right_triangle', label: 'Right Triangle' },
  { variant: 'equilateral_triangle', label: 'Equilateral Triangle' },
  { variant: 'parallelogram', label: 'Parallelogram' },
  { variant: 'pentagon', label: 'Pentagon' },
  { variant: 'hexagon', label: 'Hexagon' },
  { variant: 'cube', label: '3D Cube' },
  { variant: 'cylinder', label: '3D Cylinder' },
  { variant: 'cone', label: '3D Cone' },
  { variant: 'angle_arc', label: 'Angle Arc (θ)' },
]

function makeObjectId() {
  return `obj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function formatTime(iso?: string) {
  if (!iso) return 'Just now'
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  } catch {
    return 'Just now'
  }
}

function KatexPreview({ latex }: { latex: string }) {
  const ref = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    try {
      katex.render(latex || '\\text{Enter equation}', el, {
        throwOnError: false,
        displayMode: true,
      })
    } catch {
      el.textContent = latex
    }
  }, [latex])
  return <div ref={ref} className="wb-katex-preview" />
}

export default function WhiteboardWorkspace({
  roomId,
  guestToken,
  currentUser,
  onExit,
}: WhiteboardWorkspaceProps) {
  const [kickedReason, setKickedReason] = useState<string | null>(null)
  const {
    connectionState,
    saveState,
    room,
    activePageId,
    setActivePageId,
    myRole,
    participants,
    cursors,
    errorMsg,
    clearError,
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
  } = useWhiteboardSocket({
    roomId,
    guestToken,
    onKicked: (reason) => setKickedReason(reason),
  })

  // Tool & style state
  const [tool, setTool] = useState<WhiteboardTool>('pen')
  const [strokeColor, setStrokeColor] = useState('#0f172a')
  const [fillColor, setFillColor] = useState('transparent')
  const [strokeWidth, setStrokeWidth] = useState(3)
  const [opacity, setOpacity] = useState(1)
  const [fontSize, setFontSize] = useState(20)
  const [fontFamily, setFontFamily] = useState('DM Sans, sans-serif')
  const [stickyColor, setStickyColor] = useState('#fef08a')
  const [zoom, setZoom] = useState(1)

  // Interactive overlays & drawers
  const [showRuler, setShowRuler] = useState(false)
  const [showProtractor, setShowProtractor] = useState(false)
  const [showMathDrawer, setShowMathDrawer] = useState(false)
  const [showStyleBar, setShowStyleBar] = useState(true)
  const [rightPanel, setRightPanel] = useState<'none' | 'pages' | 'owner'>('none')
  const [showExportMenu, setShowExportMenu] = useState(false)
  const [showShareModal, setShowShareModal] = useState(false)

  // Modals (zero native window.alert / prompt / confirm)
  const [textModal, setTextModal] = useState<{ kind: 'text' | 'sticky'; x: number; y: number; value: string } | null>(null)
  const [graphModal, setGraphModal] = useState<{ expr: string; range: number; error: string | null } | null>(null)
  const [numberLineModal, setNumberLineModal] = useState<{ min: number; max: number; step: number } | null>(null)
  const [equationModal, setEquationModal] = useState<{ latex: string; displayText: string } | null>(null)
  const [fractionModal, setFractionModal] = useState<{ num: string; den: string } | null>(null)
  const [showClearConfirm, setShowClearConfirm] = useState(false)
  const [showDeleteRoomConfirm, setShowDeleteRoomConfirm] = useState(false)

  // Selection, undo/redo, toast, uploads
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null)
  const [previewObject, setPreviewObject] = useState<WhiteboardObject | null>(null)
  const [compassRadius, setCompassRadius] = useState<number | null>(null)
  const [undoStack, setUndoStack] = useState<HistoryEntry[]>([])
  const [redoStack, setRedoStack] = useState<HistoryEntry[]>([])
  const [toast, setToast] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState<'code' | 'link' | null>(null)
  const [uploadBusy, setUploadBusy] = useState(false)

  // Owner panel forms
  const [inviteEmail, setInviteEmail] = useState('')
  const [invitePerm, setInvitePerm] = useState<'view' | 'draw' | 'full'>('draw')
  const [versionLabel, setVersionLabel] = useState('')
  const [ownerBusy, setOwnerBusy] = useState(false)
  const [renamingPageId, setRenamingPageId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const stageWrapRef = useRef<HTMLDivElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [renderTick, setRenderTick] = useState(0)

  const drawingRef = useRef<{
    mode: 'draw' | 'drag' | 'erase' | null
    startX: number
    startY: number
    draftObj: WhiteboardObject | null
    dragTarget: WhiteboardObject | null
    dragOriginal: WhiteboardObject | null
    erasedIds: Set<string>
  }>({
    mode: null,
    startX: 0,
    startY: 0,
    draftObj: null,
    dragTarget: null,
    dragOriginal: null,
    erasedIds: new Set(),
  })

  const notify = useCallback((msg: string) => {
    setToast(msg)
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur))
    }, 3000)
  }, [])

  const activePage = useMemo(() => {
    if (!room) return null
    return room.pages.find((p) => p.id === activePageId) || room.pages[0] || null
  }, [room, activePageId])

  const isOwner = myRole === 'owner'
  const canEdit = Boolean(
    room &&
      !room.isClosed &&
      (isOwner || (myRole === 'editor' && room.editingEnabled && !room.isLocked)),
  )

  const inviteUrl = room ? `${window.location.origin}/join/${room.roomCode}` : ''

  // Render canvas whenever page, selection, preview, or image load changes
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !activePage) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    if (canvas.width !== BOARD_WIDTH * dpr || canvas.height !== BOARD_HEIGHT * dpr) {
      canvas.width = BOARD_WIDTH * dpr
      canvas.height = BOARD_HEIGHT * dpr
    }
    ctx.save()
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    renderPageToCanvas(ctx, activePage, {
      selectedObjectId,
      previewObject,
      onImageReady: () => setRenderTick((t) => t + 1),
    })
    ctx.restore()
  }, [activePage, selectedObjectId, previewObject, renderTick])

  const pushHistory = useCallback((entry: HistoryEntry) => {
    setUndoStack((prev) => [...prev.slice(-49), entry])
    setRedoStack([])
  }, [])

  const handleUndo = useCallback(() => {
    if (!canEdit) return
    setUndoStack((prev) => {
      if (prev.length === 0) return prev
      const last = prev[prev.length - 1]
      if (last.kind === 'create') {
        deleteObject(last.pageId, last.object.id)
      } else if (last.kind === 'delete') {
        createObject(last.pageId, last.object)
      } else if (last.kind === 'update') {
        updateObject(last.pageId, last.before.id, last.before)
      }
      setRedoStack((r) => [...r.slice(-49), last])
      return prev.slice(0, -1)
    })
  }, [canEdit, createObject, deleteObject, updateObject])

  const handleRedo = useCallback(() => {
    if (!canEdit) return
    setRedoStack((prev) => {
      if (prev.length === 0) return prev
      const last = prev[prev.length - 1]
      if (last.kind === 'create') {
        createObject(last.pageId, last.object)
      } else if (last.kind === 'delete') {
        deleteObject(last.pageId, last.object.id)
      } else if (last.kind === 'update') {
        updateObject(last.pageId, last.after.id, last.after)
      }
      setUndoStack((u) => [...u.slice(-49), last])
      return prev.slice(0, -1)
    })
  }, [canEdit, createObject, deleteObject, updateObject])

  const fitToScreen = useCallback(() => {
    const wrap = stageWrapRef.current
    if (!wrap) {
      setZoom(1)
      return
    }
    const availW = Math.max(320, wrap.clientWidth - 48)
    const availH = Math.max(240, wrap.clientHeight - 48)
    const ratio = Math.min(availW / BOARD_WIDTH, availH / BOARD_HEIGHT, 1.15)
    setZoom(Math.max(0.35, Math.round(ratio * 100) / 100))
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(fitToScreen, 120)
    return () => window.clearTimeout(timer)
  }, [fitToScreen, rightPanel])

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) handleRedo()
        else handleUndo()
        return
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        handleRedo()
        return
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedObjectId && activePage && canEdit) {
        const obj = activePage.objects.find((o) => o.id === selectedObjectId)
        if (obj) {
          e.preventDefault()
          deleteObject(activePage.id, obj.id)
          pushHistory({ kind: 'delete', pageId: activePage.id, object: obj })
          setSelectedObjectId(null)
        }
        return
      }

      const key = e.key.toLowerCase()
      if (key === 'v') setTool('select')
      else if (key === 'p') setTool('pen')
      else if (key === 'n') setTool('pencil')
      else if (key === 'h') setTool('highlighter')
      else if (key === 'e') setTool('eraser')
      else if (key === 'l') setTool('line')
      else if (key === 'a') setTool('arrow')
      else if (key === 'r') setTool('rectangle')
      else if (key === 'o') setTool('circle')
      else if (key === 't') setTool('text')
      else if (key === 's') setTool('sticky')
      else if (key === 'm') setTool('math_ink')
      else if (key === '+' || key === '=') setZoom((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))
      else if (key === '-') setZoom((z) => Math.max(0.35, +(z - 0.15).toFixed(2)))
      else if (key === '0') fitToScreen()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activePage, canEdit, deleteObject, fitToScreen, handleRedo, handleUndo, pushHistory, selectedObjectId])

  const getBoardCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return { x: 0, y: 0 }
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((e.clientX - rect.left) / rect.width) * BOARD_WIDTH,
      y: ((e.clientY - rect.top) / rect.height) * BOARD_HEIGHT,
    }
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activePage) return
    const { x, y } = getBoardCoords(e)
    sendCursor(activePage.id, x, y)

    if (!canEdit) {
      notify(room?.isLocked ? 'Whiteboard is locked by the room owner.' : 'You have View-Only access.')
      return
    }

    e.currentTarget.setPointerCapture(e.pointerId)

    if (tool === 'text' || tool === 'sticky') {
      setTextModal({ kind: tool, x, y, value: '' })
      return
    }

    if (tool === 'select') {
      const hit = hitTestObject(activePage, x, y)
      setSelectedObjectId(hit?.id || null)
      if (hit) {
        drawingRef.current = {
          mode: 'drag',
          startX: x,
          startY: y,
          draftObj: null,
          dragTarget: hit,
          dragOriginal: structuredClone(hit),
          erasedIds: new Set(),
        }
      }
      return
    }

    if (tool === 'eraser') {
      drawingRef.current = {
        mode: 'erase',
        startX: x,
        startY: y,
        draftObj: null,
        dragTarget: null,
        dragOriginal: null,
        erasedIds: new Set(),
      }
      const hit = hitTestObject(activePage, x, y)
      if (hit) {
        drawingRef.current.erasedIds.add(hit.id)
        deleteObject(activePage.id, hit.id)
        pushHistory({ kind: 'delete', pageId: activePage.id, object: hit })
      }
      return
    }

    setSelectedObjectId(null)
    const id = makeObjectId()
    const isMathInk = tool === 'math_ink'
    const effColor = isMathInk ? '#312e81' : strokeColor
    const effWidth = isMathInk ? 2.4 : strokeWidth
    const effOpacity = tool === 'highlighter' ? Math.min(0.35, opacity) : opacity

    let draft: WhiteboardObject
    if (tool === 'pen' || tool === 'pencil' || tool === 'highlighter' || isMathInk) {
      draft = {
        id,
        pageId: activePage.id,
        type: isMathInk ? 'pen' : tool,
        x,
        y,
        points: [{ x, y }],
        strokeColor: effColor,
        fillColor: 'transparent',
        strokeWidth: effWidth,
        opacity: effOpacity,
      }
    } else if (tool === 'line' || tool === 'arrow') {
      draft = {
        id,
        pageId: activePage.id,
        type: tool,
        x,
        y,
        x2: x,
        y2: y,
        strokeColor: effColor,
        fillColor: 'transparent',
        strokeWidth: effWidth,
        opacity: effOpacity,
      }
    } else if (tool === 'compass') {
      draft = {
        id,
        pageId: activePage.id,
        type: 'circle',
        x,
        y,
        width: 2,
        height: 2,
        strokeColor: '#4338ca',
        fillColor: 'transparent',
        strokeWidth: 2,
        opacity: 1,
      }
      setCompassRadius(0)
    } else {
      draft = {
        id,
        pageId: activePage.id,
        type: tool as 'rectangle' | 'circle' | 'triangle',
        x,
        y,
        width: 1,
        height: 1,
        strokeColor: effColor,
        fillColor,
        strokeWidth: effWidth,
        opacity: effOpacity,
      }
    }

    drawingRef.current = {
      mode: 'draw',
      startX: x,
      startY: y,
      draftObj: draft,
      dragTarget: null,
      dragOriginal: null,
      erasedIds: new Set(),
    }
    setPreviewObject(draft)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activePage) return
    const { x, y } = getBoardCoords(e)
    sendCursor(activePage.id, x, y)

    const st = drawingRef.current
    if (!st.mode) return

    if (st.mode === 'erase') {
      const hit = hitTestObject(activePage, x, y)
      if (hit && !st.erasedIds.has(hit.id)) {
        st.erasedIds.add(hit.id)
        deleteObject(activePage.id, hit.id)
        pushHistory({ kind: 'delete', pageId: activePage.id, object: hit })
      }
      return
    }

    if (st.mode === 'drag' && st.dragTarget && st.dragOriginal) {
      const dx = x - st.startX
      const dy = y - st.startY
      const orig = st.dragOriginal
      const moved: WhiteboardObject = {
        ...orig,
        x: orig.x + dx,
        y: orig.y + dy,
        ...(orig.x2 !== undefined ? { x2: orig.x2 + dx } : {}),
        ...(orig.y2 !== undefined ? { y2: orig.y2 + dy } : {}),
        ...(orig.points ? { points: orig.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) } : {}),
      }
      st.dragTarget = moved
      setPreviewObject(moved)
      return
    }

    if (st.mode === 'draw' && st.draftObj) {
      const d = st.draftObj
      let next: WhiteboardObject
      if (d.points) {
        const last = d.points[d.points.length - 1]
        if (Math.hypot(x - last.x, y - last.y) < 1.8) return
        next = { ...d, points: [...d.points, { x, y }] }
      } else if (d.type === 'line' || d.type === 'arrow') {
        next = { ...d, x2: x, y2: y }
      } else if (tool === 'compass') {
        const radius = Math.hypot(x - st.startX, y - st.startY)
        setCompassRadius(Math.round(radius))
        next = {
          ...d,
          x: st.startX - radius,
          y: st.startY - radius,
          width: radius * 2,
          height: radius * 2,
        }
      } else {
        next = { ...d, width: x - st.startX, height: y - st.startY }
      }
      st.draftObj = next
      setPreviewObject(next)
    }
  }

  const handlePointerUp = () => {
    if (!activePage) return
    const st = drawingRef.current
    if (!st.mode) return

    if (st.mode === 'draw' && st.draftObj) {
      const finalized = st.draftObj
      const bounds = getObjectBounds(finalized)
      if (finalized.points || bounds.w >= 4 || bounds.h >= 4) {
        createObject(activePage.id, finalized)
        pushHistory({ kind: 'create', pageId: activePage.id, object: finalized })
      }
    } else if (st.mode === 'drag' && st.dragTarget && st.dragOriginal) {
      const after = st.dragTarget
      const before = st.dragOriginal
      if (after.x !== before.x || after.y !== before.y) {
        updateObject(activePage.id, after.id, {
          x: after.x,
          y: after.y,
          x2: after.x2,
          y2: after.y2,
          points: after.points,
        })
        pushHistory({ kind: 'update', pageId: activePage.id, before, after })
      }
    }

    drawingRef.current = {
      mode: null,
      startX: 0,
      startY: 0,
      draftObj: null,
      dragTarget: null,
      dragOriginal: null,
      erasedIds: new Set(),
    }
    setPreviewObject(null)
    setCompassRadius(null)
  }

  // Stamp helper for Math tools & symbols
  const stampObject = useCallback(
    (partial: Omit<WhiteboardObject, 'id' | 'pageId'>) => {
      if (!activePage || !canEdit) {
        notify('Editing is disabled for your role or the board is locked.')
        return
      }
      const obj: WhiteboardObject = {
        ...partial,
        id: makeObjectId(),
        pageId: activePage.id,
      }
      createObject(activePage.id, obj)
      pushHistory({ kind: 'create', pageId: activePage.id, object: obj })
      setSelectedObjectId(obj.id)
    },
    [activePage, canEdit, createObject, notify, pushHistory],
  )

  const handleConfirmTextModal = () => {
    if (!textModal || !activePage) return
    const val = textModal.value.trim()
    if (!val) {
      setTextModal(null)
      return
    }
    if (textModal.kind === 'text') {
      stampObject({
        type: 'text',
        x: textModal.x,
        y: textModal.y,
        width: 340,
        height: Math.max(44, fontSize * 2),
        text: val,
        fontSize,
        fontFamily,
        strokeColor,
        fillColor: 'transparent',
        strokeWidth: 1,
        opacity,
      })
    } else {
      stampObject({
        type: 'sticky',
        x: textModal.x,
        y: textModal.y,
        width: 220,
        height: 170,
        text: val,
        fontSize: Math.min(18, fontSize),
        fontFamily,
        stickyColor,
        strokeColor: '#0f172a',
        fillColor: stickyColor,
        strokeWidth: 1,
        opacity: 1,
      })
    }
    setTextModal(null)
  }

  // File upload (JPG, PNG, PDF <= 10 MB)
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !activePage || !room) return
    if (!canEdit) {
      notify('You do not have permission to upload files to this board.')
      return
    }
    const allowed = ['image/png', 'image/jpeg', 'application/pdf']
    if (!allowed.includes(file.type)) {
      notify('Only PNG, JPG, and PDF files are supported.')
      return
    }
    if (file.size > 10 * 1024 * 1024) {
      notify('File exceeds the 10 MB upload limit.')
      return
    }

    setUploadBusy(true)
    try {
      await wbApi.recordUploadedFile(room.id, {
        pageId: activePage.id,
        fileName: file.name,
        mimeType: file.type,
        byteSize: file.size,
        guestToken,
      })

      if (file.type === 'application/pdf') {
        const pageImages = await renderPdfToPageImages(file, 6)
        if (pageImages.length === 0) {
          notify('Could not extract pages from this PDF.')
          return
        }
        pageImages.forEach((imgUrl, idx) => {
          stampObject({
            type: 'image',
            x: 80 + idx * 36,
            y: 50 + idx * 28,
            width: 560,
            height: 400,
            imageDataUrl: imgUrl,
            strokeColor: '#cbd5e1',
            fillColor: 'transparent',
            strokeWidth: 1,
            opacity: 1,
          })
        })
        notify(`Imported ${pageImages.length} PDF page${pageImages.length > 1 ? 's' : ''} onto the whiteboard.`)
      } else {
        const reader = new FileReader()
        reader.onload = () => {
          const dataUrl = String(reader.result || '')
          const probe = new Image()
          probe.onload = () => {
            const maxW = 540
            const maxH = 400
            const scale = Math.min(1, maxW / probe.width, maxH / probe.height)
            stampObject({
              type: 'image',
              x: 160,
              y: 110,
              width: Math.round(probe.width * scale),
              height: Math.round(probe.height * scale),
              imageDataUrl: dataUrl,
              strokeColor: '#cbd5e1',
              fillColor: 'transparent',
              strokeWidth: 1,
              opacity: 1,
            })
            notify(`Added "${file.name}" to the board.`)
          }
          probe.src = dataUrl
        }
        reader.readAsDataURL(file)
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Upload failed.')
    } finally {
      setUploadBusy(false)
    }
  }

  const copyText = async (value: string, key: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedKey(key)
      notify(key === 'code' ? `Copied room code ${value}` : 'Copied invitation link!')
      window.setTimeout(() => setCopiedKey(null), 2000)
    } catch {
      notify('Select and copy manually from the Share panel.')
      setShowShareModal(true)
    }
  }

  const handleNativeShare = async () => {
    if (!room) return
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Join Whiteboard: ${room.name}`,
          text: `Join my live whiteboard "${room.name}" using code ${room.roomCode}`,
          url: inviteUrl,
        })
        return
      } catch {
        // Fallback to Share Modal
      }
    }
    setShowShareModal(true)
  }

  const handleDownloadPng = () => {
    if (!activePage || !room) return
    const dataUrl = renderPageToPngDataUrl(activePage)
    const safe = room.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'whiteboard'
    triggerDownload(dataUrl, `${safe}-${activePage.title.toLowerCase().replace(/\s+/g, '-')}.png`)
    setShowExportMenu(false)
    notify('Downloaded current page as PNG.')
  }

  const handleDownloadPdf = () => {
    if (!room) return
    const rendered = room.pages.map((p) => ({
      title: p.title,
      dataUrl: renderPageToPngDataUrl(p),
    }))
    exportWhiteboardPagesToPdf(room.name, rendered)
    setShowExportMenu(false)
    notify(`Exported ${room.pages.length}-page PDF.`)
  }

  const handleDownloadJson = () => {
    if (!room) return
    exportSessionJson(room.name, room.roomCode, room.pages)
    setShowExportMenu(false)
    notify('Downloaded session JSON backup.')
  }

  // Owner controls actions
  const handleToggleRoomFlag = async (patch: {
    isLocked?: boolean
    isClosed?: boolean
    editingEnabled?: boolean
    guestAccessEnabled?: boolean
  }) => {
    if (!room || !isOwner) return
    setOwnerBusy(true)
    try {
      await wbApi.updateRoom(room.id, patch)
      notify('Room settings updated for all participants.')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update settings.')
    } finally {
      setOwnerBusy(false)
    }
  }

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!room || !inviteEmail.trim()) return
    setOwnerBusy(true)
    try {
      await wbApi.inviteMember(room.id, inviteEmail.trim(), invitePerm)
      notify(`Invitation recorded for ${inviteEmail.trim()}.`)
      setInviteEmail('')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not send invite.')
    } finally {
      setOwnerBusy(false)
    }
  }

  const handleRoleChange = async (memberId: string, role: 'editor' | 'viewer') => {
    if (!room) return
    setOwnerBusy(true)
    try {
      await wbApi.updateMember(room.id, memberId, { role })
      notify(`Updated participant role to ${role}.`)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update role.')
    } finally {
      setOwnerBusy(false)
    }
  }

  const handleRemoveMember = async (memberId: string, name: string) => {
    if (!room) return
    setOwnerBusy(true)
    try {
      await wbApi.updateMember(room.id, memberId, { remove: true })
      notify(`Removed ${name} from the room.`)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to remove participant.')
    } finally {
      setOwnerBusy(false)
    }
  }

  const handleSaveSnapshot = async () => {
    if (!room) return
    setOwnerBusy(true)
    try {
      const label = versionLabel.trim() || `Snapshot ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
      await wbApi.saveVersion(room.id, label)
      setVersionLabel('')
      notify(`Saved version "${label}".`)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save snapshot.')
    } finally {
      setOwnerBusy(false)
    }
  }

  const handleRestoreVersion = async (versionId: string, label: string) => {
    if (!room) return
    setOwnerBusy(true)
    try {
      await wbApi.restoreVersion(room.id, versionId)
      notify(`Restored "${label}" across all connected users.`)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to restore version.')
    } finally {
      setOwnerBusy(false)
    }
  }

  const handleDeleteRoom = async () => {
    if (!room) return
    setOwnerBusy(true)
    try {
      await wbApi.deleteRoom(room.id)
      setShowDeleteRoomConfirm(false)
      onExit(`Deleted room "${room.name}".`)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not delete room.')
      setOwnerBusy(false)
    }
  }

  const visibleCursors = useMemo(
    () => Object.values(cursors).filter((c) => c.pageId === activePage?.id),
    [cursors, activePage?.id],
  )

  if (kickedReason) {
    return (
      <div className="wb-fullscreen-state">
        <div className="wb-state-card">
          <h2>Session Ended</h2>
          <p>{kickedReason}</p>
          <button type="button" className="wb-btn wb-btn-primary" onClick={() => onExit()}>
            Return to Dashboard
          </button>
        </div>
      </div>
    )
  }

  if (!room || !activePage) {
    return (
      <div className="wb-fullscreen-state">
        <div className="wb-state-card">
          <h2>{errorMsg ? 'Unable to Open Whiteboard' : 'Connecting to Live Whiteboard…'}</h2>
          <p>{errorMsg || 'Synchronizing pages, drawings, and active participants.'}</p>
          <button type="button" className="wb-btn wb-btn-secondary" onClick={() => onExit()}>
            Back to Dashboard
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="wb-studio">
      {/* Top Room Header Bar */}
      <header className="wb-room-header">
        <div className="wb-room-header-left">
          <button
            type="button"
            className="wb-icon-btn"
            title="Back to Dashboard"
            onClick={() => onExit()}
          >
            <ArrowLeft size={18} />
          </button>
          <div className="wb-room-title-group">
            <div className="wb-room-title-row">
              <h1>{room.name}</h1>
              <span className="wb-tag">{room.subjectCategory}</span>
              {room.isLocked && (
                <span className="wb-tag wb-tag-warn">
                  <Lock size={11} /> Locked
                </span>
              )}
              {room.isClosed && <span className="wb-tag wb-tag-danger">Closed</span>}
            </div>
            <div className="wb-room-meta-row">
              <span className={`wb-conn-badge wb-conn-${connectionState}`}>
                {connectionState === 'connected' ? <Wifi size={12} /> : <WifiOff size={12} />}
                {connectionState === 'connected'
                  ? 'Connected'
                  : connectionState === 'reconnecting'
                    ? 'Reconnecting…'
                    : 'Connecting…'}
              </span>
              <span className="wb-save-status">
                {saveState === 'saving'
                  ? 'Saving…'
                  : saveState === 'offline_queued'
                    ? 'Offline — changes queued'
                    : `Saved · ${formatTime(room.lastSavedAt)}`}
              </span>
              <span className="wb-role-tag">Role: {myRole}</span>
            </div>
          </div>
        </div>

        <div className="wb-room-header-center">
          <div className="wb-code-banner">
            <span className="wb-code-label">ROOM CODE</span>
            <strong className="wb-code-value">{room.roomCode}</strong>
            <button
              type="button"
              className="wb-chip-btn"
              onClick={() => copyText(room.roomCode, 'code')}
              title="Copy Room Code"
            >
              {copiedKey === 'code' ? <Check size={14} /> : <Copy size={14} />}
              <span>Copy Code</span>
            </button>
            <button
              type="button"
              className="wb-chip-btn"
              onClick={() => copyText(inviteUrl, 'link')}
              title="Copy Shareable Join Link"
            >
              {copiedKey === 'link' ? <Check size={14} /> : <Link2 size={14} />}
              <span>Copy Link</span>
            </button>
            <button
              type="button"
              className="wb-chip-btn wb-chip-accent"
              onClick={handleNativeShare}
              title="Share Whiteboard"
            >
              <Share2 size={14} />
              <span>Share</span>
            </button>
          </div>
        </div>

        <div className="wb-room-header-right">
          <div className="wb-presence-strip" title={`${participants.length} live participant(s)`}>
            {participants.slice(0, 4).map((p) => (
              <span
                key={p.clientId}
                className="wb-avatar-dot"
                style={{ backgroundColor: p.cursorColor }}
                title={`${p.displayName} (${p.role})`}
              >
                {p.displayName.slice(0, 1).toUpperCase()}
              </span>
            ))}
            <span className="wb-live-count">{participants.length} live</span>
          </div>

          <button
            type="button"
            className={`wb-header-btn ${rightPanel === 'pages' ? 'is-active' : ''}`}
            onClick={() => setRightPanel((p) => (p === 'pages' ? 'none' : 'pages'))}
          >
            <Layers size={15} />
            <span>Pages ({room.pages.length})</span>
          </button>

          <button
            type="button"
            className={`wb-header-btn ${rightPanel === 'owner' ? 'is-active' : ''}`}
            onClick={() => setRightPanel((p) => (p === 'owner' ? 'none' : 'owner'))}
          >
            <Users size={15} />
            <span>{isOwner ? 'Manage' : 'Participants'}</span>
          </button>

          <div className="wb-dropdown-wrap">
            <button
              type="button"
              className="wb-header-btn wb-header-btn-primary"
              onClick={() => setShowExportMenu((v) => !v)}
            >
              <Download size={15} />
              <span>Export</span>
            </button>
            {showExportMenu && (
              <div className="wb-dropdown-menu">
                <button type="button" onClick={handleDownloadPng}>
                  <FileImage size={15} /> Download Page (PNG)
                </button>
                <button type="button" onClick={handleDownloadPdf}>
                  <FileText size={15} /> Export All Pages (PDF)
                </button>
                <button type="button" onClick={handleDownloadJson}>
                  <Save size={15} /> Export Session Backup (JSON)
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Secondary Customization & Math Strip */}
      <div className="wb-subbar">
        <div className="wb-subbar-left">
          <button
            type="button"
            className={`wb-pill-toggle ${showStyleBar ? 'is-active' : ''}`}
            onClick={() => setShowStyleBar((v) => !v)}
          >
            <SlidersHorizontal size={14} /> Styles
          </button>
          <button
            type="button"
            className={`wb-pill-toggle ${showMathDrawer ? 'is-active' : ''}`}
            onClick={() => setShowMathDrawer((v) => !v)}
          >
            <Sigma size={14} /> Math Tools (10)
          </button>

          {showStyleBar && (
            <div className="wb-style-controls">
              <div className="wb-control-group" title="Pen / Border Color">
                <span className="wb-ctrl-label">Stroke</span>
                <div className="wb-swatch-row">
                  {STROKE_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={`wb-swatch ${strokeColor === c ? 'is-selected' : ''}`}
                      style={{ backgroundColor: c }}
                      onClick={() => setStrokeColor(c)}
                      aria-label={`Stroke color ${c}`}
                    />
                  ))}
                  <input
                    type="color"
                    value={strokeColor}
                    onChange={(e) => setStrokeColor(e.target.value)}
                    className="wb-color-input"
                    title="Custom Stroke Color"
                  />
                </div>
              </div>

              <div className="wb-control-group" title="Shape Fill Color">
                <span className="wb-ctrl-label">Fill</span>
                <div className="wb-swatch-row">
                  {FILL_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={`wb-swatch ${fillColor === c ? 'is-selected' : ''} ${c === 'transparent' ? 'wb-swatch-none' : ''}`}
                      style={c !== 'transparent' ? { backgroundColor: c } : undefined}
                      onClick={() => setFillColor(c)}
                      aria-label={`Fill color ${c}`}
                    />
                  ))}
                </div>
              </div>

              <label className="wb-control-group">
                <span className="wb-ctrl-label">Width {strokeWidth}px</span>
                <input
                  type="range"
                  min={1}
                  max={18}
                  value={strokeWidth}
                  onChange={(e) => setStrokeWidth(Number(e.target.value))}
                />
              </label>

              <label className="wb-control-group">
                <span className="wb-ctrl-label">Opacity {Math.round(opacity * 100)}%</span>
                <input
                  type="range"
                  min={0.15}
                  max={1}
                  step={0.05}
                  value={opacity}
                  onChange={(e) => setOpacity(Number(e.target.value))}
                />
              </label>

              <label className="wb-control-group">
                <span className="wb-ctrl-label">Font</span>
                <select
                  value={fontFamily}
                  onChange={(e) => setFontFamily(e.target.value)}
                  className="wb-mini-select"
                >
                  <option value="DM Sans, sans-serif">Sans</option>
                  <option value="Georgia, serif">Serif</option>
                  <option value="IBM Plex Mono, monospace">Mono</option>
                  <option value="cursive">Handwriting</option>
                </select>
                <select
                  value={fontSize}
                  onChange={(e) => setFontSize(Number(e.target.value))}
                  className="wb-mini-select"
                >
                  {[14, 16, 20, 24, 30, 38].map((sz) => (
                    <option key={sz} value={sz}>
                      {sz}px
                    </option>
                  ))}
                </select>
              </label>

              <div className="wb-control-group">
                <span className="wb-ctrl-label">Board</span>
                <select
                  value={activePage.backgroundStyle}
                  disabled={!canEdit}
                  onChange={(e) =>
                    updatePageBackground(
                      activePage.id,
                      activePage.backgroundColor,
                      e.target.value as PageBackgroundStyle,
                    )
                  }
                  className="wb-mini-select"
                >
                  <option value="plain">Plain</option>
                  <option value="grid">Grid</option>
                  <option value="dots">Dots</option>
                  <option value="ruled">Ruled Lines</option>
                  <option value="coordinate">Coordinate Grid</option>
                </select>
                <div className="wb-swatch-row">
                  {BG_COLORS.map((bg) => (
                    <button
                      key={bg.value}
                      type="button"
                      disabled={!canEdit}
                      className={`wb-swatch ${activePage.backgroundColor === bg.value ? 'is-selected' : ''}`}
                      style={{ backgroundColor: bg.value }}
                      title={`Board background: ${bg.label}`}
                      onClick={() =>
                        updatePageBackground(activePage.id, bg.value, activePage.backgroundStyle)
                      }
                    />
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="wb-subbar-right">
          <button
            type="button"
            className="wb-icon-btn"
            title="Undo (Ctrl+Z)"
            disabled={!canEdit || undoStack.length === 0}
            onClick={handleUndo}
          >
            <Undo2 size={16} />
          </button>
          <button
            type="button"
            className="wb-icon-btn"
            title="Redo (Ctrl+Y)"
            disabled={!canEdit || redoStack.length === 0}
            onClick={handleRedo}
          >
            <Redo2 size={16} />
          </button>
          <span className="wb-sep" />
          <button
            type="button"
            className="wb-icon-btn"
            title="Zoom Out (-)"
            onClick={() => setZoom((z) => Math.max(0.35, +(z - 0.15).toFixed(2)))}
          >
            <ZoomOut size={16} />
          </button>
          <span className="wb-zoom-readout">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            className="wb-icon-btn"
            title="Zoom In (+)"
            onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))}
          >
            <ZoomIn size={16} />
          </button>
          <button type="button" className="wb-icon-btn" title="Fit to Screen (0)" onClick={fitToScreen}>
            <Maximize2 size={15} />
          </button>
          <span className="wb-sep" />
          <button
            type="button"
            className="wb-icon-btn wb-icon-danger"
            title="Clear Current Page"
            disabled={!canEdit}
            onClick={() => setShowClearConfirm(true)}
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>

      {/* Expandable Mathematics Teaching Tools Bar (All 10 Tools) */}
      {showMathDrawer && (
        <div className="wb-math-bar" aria-label="Mathematics Teaching Tools">
          <button
            type="button"
            className={`wb-math-btn ${showRuler ? 'is-active' : ''}`}
            onClick={() => setShowRuler((v) => !v)}
          >
            <Ruler size={14} /> Straight Ruler
          </button>
          <button
            type="button"
            className={`wb-math-btn ${showProtractor ? 'is-active' : ''}`}
            onClick={() => setShowProtractor((v) => !v)}
          >
            <Compass size={14} /> Protractor
          </button>
          <button
            type="button"
            className={`wb-math-btn ${tool === 'compass' ? 'is-active' : ''}`}
            disabled={!canEdit}
            onClick={() => {
              setTool('compass')
              notify('Compass active: click center and drag radius.')
            }}
          >
            <Circle size={14} /> Compass
          </button>
          <button
            type="button"
            className="wb-math-btn"
            disabled={!canEdit}
            onClick={() =>
              stampObject({
                type: 'coordinate_plane',
                x: 160,
                y: 120,
                width: 400,
                height: 340,
                strokeColor: '#0f172a',
                fillColor: '#ffffff',
                strokeWidth: 2,
                opacity: 1,
              })
            }
          >
            <Grid3X3 size={14} /> Coordinate Plane
          </button>
          <button
            type="button"
            className="wb-math-btn"
            disabled={!canEdit}
            onClick={() => setGraphModal({ expr: 'x^2 - 2', range: 6, error: null })}
          >
            Graph Plotter
          </button>
          <button
            type="button"
            className="wb-math-btn"
            disabled={!canEdit}
            onClick={() => setNumberLineModal({ min: -5, max: 5, step: 1 })}
          >
            Number Line
          </button>
          <button
            type="button"
            className="wb-math-btn"
            disabled={!canEdit}
            onClick={() =>
              setEquationModal({
                latex: 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}',
                displayText: 'x = (-b ± √(b² - 4ac)) / 2a',
              })
            }
          >
            <Sigma size={14} /> Equation Editor
          </button>
          <button
            type="button"
            className="wb-math-btn"
            disabled={!canEdit}
            onClick={() => setFractionModal({ num: '3', den: '4' })}
          >
            Fractions & Symbols
          </button>
          <select
            className="wb-math-select"
            disabled={!canEdit}
            defaultValue=""
            onChange={(e) => {
              const variant = e.target.value as GeometryVariant
              if (!variant) return
              stampObject({
                type: 'geometry',
                geometryVariant: variant,
                x: 240,
                y: 180,
                width: 190,
                height: 150,
                strokeColor,
                fillColor,
                strokeWidth: 2.5,
                opacity: 1,
              })
              e.target.value = ''
            }}
          >
            <option value="">Geometry Shapes…</option>
            {GEOMETRY_OPTIONS.map((g) => (
              <option key={g.variant} value={g.variant}>
                {g.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={`wb-math-btn ${tool === 'math_ink' ? 'is-active' : ''}`}
            disabled={!canEdit}
            onClick={() => setTool('math_ink')}
          >
            Freehand Math Ink
          </button>
        </div>
      )}

      {/* Main Studio Body */}
      <div className="wb-studio-body">
        {/* Left Vertical Main Tool Dock */}
        <aside className="wb-tool-dock" aria-label="Whiteboard Drawing Tools">
          {(
            [
              { id: 'select', label: 'Select (V)', icon: MousePointer2 },
              { id: 'pen', label: 'Pen (P)', icon: Pen },
              { id: 'pencil', label: 'Pencil (N)', icon: Pencil },
              { id: 'highlighter', label: 'Highlighter (H)', icon: Highlighter },
              { id: 'eraser', label: 'Eraser (E)', icon: Eraser },
              { id: 'line', label: 'Line (L)', icon: Minus },
              { id: 'arrow', label: 'Arrow (A)', icon: ArrowUpRight },
              { id: 'rectangle', label: 'Rectangle (R)', icon: Square },
              { id: 'circle', label: 'Circle (O)', icon: Circle },
              { id: 'triangle', label: 'Triangle', icon: Triangle },
              { id: 'text', label: 'Text (T)', icon: Type },
              { id: 'sticky', label: 'Sticky Note (S)', icon: StickyNote },
            ] as const
          ).map((item) => {
            const Icon = item.icon
            return (
              <button
                key={item.id}
                type="button"
                className={`wb-tool-btn ${tool === item.id ? 'is-active' : ''}`}
                title={item.label}
                aria-label={item.label}
                onClick={() => setTool(item.id)}
              >
                <Icon size={18} />
              </button>
            )
          })}

          <span className="wb-dock-divider" />

          <button
            type="button"
            className="wb-tool-btn"
            title="Upload Image or PDF (JPG, PNG, PDF ≤ 10 MB)"
            aria-label="Upload Image or PDF"
            disabled={!canEdit || uploadBusy}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={18} />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,application/pdf"
            className="wb-sr-only"
            onChange={handleFileUpload}
          />
        </aside>

        {/* Interactive Canvas Stage */}
        <main className="wb-stage-wrap" ref={stageWrapRef}>
          {!canEdit && (
            <div className="wb-readonly-banner">
              <Lock size={14} />
              {room.isClosed
                ? 'This room is closed by the host.'
                : room.isLocked
                  ? 'Whiteboard is locked by the host. View-only mode active.'
                  : 'You are in View-Only mode. Ask the room owner for Editor permissions.'}
            </div>
          )}

          {errorMsg && (
            <div className="wb-inline-error">
              <span>{errorMsg}</span>
              <button type="button" onClick={clearError}>
                <X size={14} />
              </button>
            </div>
          )}

          {toast && <div className="wb-toast">{toast}</div>}

          <div
            className="wb-board-frame"
            style={{
              width: BOARD_WIDTH * zoom,
              height: BOARD_HEIGHT * zoom,
            }}
          >
            <canvas
              ref={canvasRef}
              className={`wb-canvas wb-cursor-${tool}`}
              style={{ width: '100%', height: '100%' }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
            />

            {/* Live Remote Participant Cursors */}
            <div className="wb-cursors-layer" aria-hidden="true">
              {visibleCursors.map((c) => (
                <div
                  key={c.clientId}
                  className="wb-remote-cursor"
                  style={{
                    left: `${(c.x / BOARD_WIDTH) * 100}%`,
                    top: `${(c.y / BOARD_HEIGHT) * 100}%`,
                  }}
                >
                  <span className="wb-cursor-pointer" style={{ backgroundColor: c.cursorColor }} />
                  <span className="wb-cursor-tag" style={{ backgroundColor: c.cursorColor }}>
                    {c.displayName}
                  </span>
                </div>
              ))}
            </div>

            {/* Draggable / Rotatable Math Instruments */}
            <MathInstrumentsOverlay
              showRuler={showRuler}
              showProtractor={showProtractor}
              onCloseRuler={() => setShowRuler(false)}
              onCloseProtractor={() => setShowProtractor(false)}
            />

            {compassRadius !== null && (
              <div className="wb-compass-readout">Radius: {compassRadius} px</div>
            )}
          </div>

          {/* Bottom Page Switcher Bar */}
          <div className="wb-bottom-page-bar">
            <div className="wb-page-tabs">
              {room.pages.map((pg, idx) => (
                <button
                  key={pg.id}
                  type="button"
                  className={`wb-page-tab ${pg.id === activePage.id ? 'is-active' : ''}`}
                  onClick={() => {
                    setActivePageId(pg.id)
                    setSelectedObjectId(null)
                  }}
                >
                  <span className="wb-page-num">{idx + 1}</span>
                  <span>{pg.title}</span>
                </button>
              ))}
            </div>
            {canEdit && (
              <button
                type="button"
                className="wb-add-page-btn"
                onClick={() => addPage(`Page ${room.pages.length + 1}`)}
              >
                <Plus size={14} /> Add Page
              </button>
            )}
          </div>
        </main>

        {/* Right Side Collapsible Panels (Pages or Owner/Participants) */}
        {rightPanel !== 'none' && (
          <aside className="wb-right-panel">
            <div className="wb-panel-header">
              <h3>{rightPanel === 'pages' ? 'Whiteboard Pages' : 'Participants & Room Controls'}</h3>
              <button type="button" className="wb-icon-btn" onClick={() => setRightPanel('none')}>
                <X size={16} />
              </button>
            </div>

            {rightPanel === 'pages' ? (
              <div className="wb-panel-body">
                {canEdit && (
                  <button
                    type="button"
                    className="wb-btn wb-btn-primary wb-btn-full"
                    onClick={() => addPage(`Page ${room.pages.length + 1}`)}
                  >
                    <Plus size={15} /> Add New Page
                  </button>
                )}

                <div className="wb-pages-list">
                  {room.pages.map((pg, idx) => (
                    <div
                      key={pg.id}
                      className={`wb-page-card ${pg.id === activePage.id ? 'is-active' : ''}`}
                    >
                      <div className="wb-page-card-top" onClick={() => setActivePageId(pg.id)}>
                        <span className="wb-page-idx">#{idx + 1}</span>
                        {renamingPageId === pg.id ? (
                          <form
                            className="wb-inline-rename"
                            onSubmit={(e) => {
                              e.preventDefault()
                              if (renameDraft.trim()) renamePage(pg.id, renameDraft.trim())
                              setRenamingPageId(null)
                            }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              autoFocus
                            />
                            <button type="submit">Save</button>
                          </form>
                        ) : (
                          <strong>{pg.title}</strong>
                        )}
                        <span className="wb-page-count">{pg.objects.length} items</span>
                      </div>

                      {canEdit && (
                        <div className="wb-page-actions">
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingPageId(pg.id)
                              setRenameDraft(pg.title)
                            }}
                          >
                            Rename
                          </button>
                          <button type="button" onClick={() => duplicatePage(pg.id)}>
                            Duplicate
                          </button>
                          <button
                            type="button"
                            disabled={idx === 0}
                            title="Move Up"
                            onClick={() => reorderPage(pg.id, 'up')}
                          >
                            <ArrowUp size={13} />
                          </button>
                          <button
                            type="button"
                            disabled={idx === room.pages.length - 1}
                            title="Move Down"
                            onClick={() => reorderPage(pg.id, 'down')}
                          >
                            <ArrowDown size={13} />
                          </button>
                          {room.pages.length > 1 && (
                            <button
                              type="button"
                              className="wb-text-danger"
                              onClick={() => deletePage(pg.id)}
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="wb-panel-body">
                {/* Live Online Participants */}
                <section className="wb-panel-section">
                  <h4>Live Now ({participants.length})</h4>
                  <ul className="wb-member-list">
                    {participants.map((p) => (
                      <li key={p.clientId} className="wb-member-row">
                        <span className="wb-avatar-dot" style={{ backgroundColor: p.cursorColor }}>
                          {p.displayName.slice(0, 1).toUpperCase()}
                        </span>
                        <div className="wb-member-info">
                          <strong>{p.displayName}</strong>
                          <span>{p.role}</span>
                        </div>
                        <span className="wb-online-dot" title="Online" />
                      </li>
                    ))}
                  </ul>
                </section>

                {/* Registered / Joined Room Members */}
                <section className="wb-panel-section">
                  <h4>All Room Members ({room.members.length})</h4>
                  <ul className="wb-member-list">
                    {room.members.map((m) => (
                      <li key={m.id} className="wb-member-row">
                        <span className="wb-avatar-dot" style={{ backgroundColor: m.cursorColor }}>
                          {m.displayName.slice(0, 1).toUpperCase()}
                        </span>
                        <div className="wb-member-info">
                          <strong>
                            {m.displayName} {m.isGuest ? '(Guest)' : ''}
                          </strong>
                          <span>{m.email || m.role}</span>
                        </div>
                        {isOwner && m.role !== 'owner' ? (
                          <div className="wb-member-controls">
                            <select
                              value={m.role}
                              disabled={ownerBusy}
                              onChange={(e) =>
                                handleRoleChange(m.id, e.target.value as 'editor' | 'viewer')
                              }
                            >
                              <option value="editor">Editor</option>
                              <option value="viewer">Viewer</option>
                            </select>
                            <button
                              type="button"
                              className="wb-icon-btn wb-icon-danger"
                              title="Remove participant"
                              disabled={ownerBusy}
                              onClick={() => handleRemoveMember(m.id, m.displayName)}
                            >
                              <UserMinus size={14} />
                            </button>
                          </div>
                        ) : (
                          <span className="wb-tag">{m.role}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>

                {/* Owner Controls */}
                {isOwner && (
                  <>
                    <section className="wb-panel-section">
                      <h4>Invite Participant by Email</h4>
                      <form className="wb-invite-form" onSubmit={handleInviteSubmit}>
                        <input
                          type="email"
                          required
                          placeholder="colleague@school.edu"
                          value={inviteEmail}
                          onChange={(e) => setInviteEmail(e.target.value)}
                        />
                        <div className="wb-invite-row">
                          <select
                            value={invitePerm}
                            onChange={(e) => setInvitePerm(e.target.value as 'view' | 'draw' | 'full')}
                          >
                            <option value="draw">View & Draw</option>
                            <option value="view">View Only</option>
                            <option value="full">Full Collaboration</option>
                          </select>
                          <button type="submit" className="wb-btn wb-btn-primary" disabled={ownerBusy}>
                            <UserPlus size={14} /> Invite
                          </button>
                        </div>
                      </form>
                    </section>

                    <section className="wb-panel-section">
                      <h4>Owner Controls</h4>
                      <div className="wb-owner-switches">
                        <button
                          type="button"
                          className="wb-btn wb-btn-secondary wb-btn-full"
                          disabled={ownerBusy}
                          onClick={() => handleToggleRoomFlag({ isLocked: !room.isLocked })}
                        >
                          {room.isLocked ? <Unlock size={15} /> : <Lock size={15} />}
                          {room.isLocked ? 'Unlock Whiteboard' : 'Lock Whiteboard'}
                        </button>
                        <button
                          type="button"
                          className="wb-btn wb-btn-secondary wb-btn-full"
                          disabled={ownerBusy}
                          onClick={() => handleToggleRoomFlag({ editingEnabled: !room.editingEnabled })}
                        >
                          {room.editingEnabled ? 'Disable Participant Editing' : 'Enable Participant Editing'}
                        </button>
                        <button
                          type="button"
                          className="wb-btn wb-btn-secondary wb-btn-full"
                          disabled={ownerBusy}
                          onClick={() =>
                            handleToggleRoomFlag({ guestAccessEnabled: !room.guestAccessEnabled })
                          }
                        >
                          {room.guestAccessEnabled ? 'Disable Guest Access' : 'Allow Guest Access'}
                        </button>
                        <button
                          type="button"
                          className="wb-btn wb-btn-secondary wb-btn-full"
                          disabled={ownerBusy}
                          onClick={() => handleToggleRoomFlag({ isClosed: !room.isClosed })}
                        >
                          {room.isClosed ? 'Reopen Room' : 'Close Room'}
                        </button>
                      </div>
                    </section>

                    <section className="wb-panel-section">
                      <h4>
                        <History size={14} /> Version History ({room.versions.length})
                      </h4>
                      <div className="wb-snapshot-row">
                        <input
                          type="text"
                          placeholder="Snapshot label (optional)"
                          value={versionLabel}
                          onChange={(e) => setVersionLabel(e.target.value)}
                        />
                        <button
                          type="button"
                          className="wb-btn wb-btn-primary"
                          disabled={ownerBusy}
                          onClick={handleSaveSnapshot}
                        >
                          <Save size={14} /> Save
                        </button>
                      </div>
                      {room.versions.length === 0 ? (
                        <p className="wb-muted-small">No saved snapshots yet.</p>
                      ) : (
                        <ul className="wb-version-list">
                          {room.versions.map((v) => (
                            <li key={v.id} className="wb-version-row">
                              <div>
                                <strong>
                                  v{v.versionNumber} · {v.label}
                                </strong>
                                <span>
                                  {v.createdByName} · {formatTime(v.createdAt)}
                                </span>
                              </div>
                              <button
                                type="button"
                                className="wb-btn wb-btn-secondary wb-btn-xs"
                                disabled={ownerBusy}
                                onClick={() => handleRestoreVersion(v.id, v.label)}
                              >
                                Restore
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>

                    <section className="wb-panel-section wb-danger-zone">
                      <button
                        type="button"
                        className="wb-btn wb-btn-danger wb-btn-full"
                        disabled={ownerBusy}
                        onClick={() => setShowDeleteRoomConfirm(true)}
                      >
                        <Trash2 size={15} /> Delete Room Permanently
                      </button>
                    </section>
                  </>
                )}

                {!currentUser && (
                  <p className="wb-muted-small">
                    Joined as a guest. Sign in to create and host your own whiteboard rooms.
                  </p>
                )}
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Text / Sticky Note Modal */}
      {textModal && (
        <div className="wb-modal-backdrop" onClick={() => setTextModal(null)}>
          <div className="wb-modal" onClick={(e) => e.stopPropagation()}>
            <h3>{textModal.kind === 'text' ? 'Add Text to Whiteboard' : 'Add Sticky Note'}</h3>
            <textarea
              rows={4}
              autoFocus
              placeholder={
                textModal.kind === 'text' ? 'Type text or mathematical note…' : 'Write sticky note…'
              }
              value={textModal.value}
              onChange={(e) => setTextModal({ ...textModal, value: e.target.value })}
            />
            {textModal.kind === 'sticky' && (
              <div className="wb-swatch-row wb-modal-swatches">
                {STICKY_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`wb-swatch ${stickyColor === c ? 'is-selected' : ''}`}
                    style={{ backgroundColor: c }}
                    onClick={() => setStickyColor(c)}
                  />
                ))}
              </div>
            )}
            <div className="wb-modal-actions">
              <button type="button" className="wb-btn wb-btn-secondary" onClick={() => setTextModal(null)}>
                Cancel
              </button>
              <button type="button" className="wb-btn wb-btn-primary" onClick={handleConfirmTextModal}>
                Place on Board
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Graph Plotter Modal */}
      {graphModal && (
        <div className="wb-modal-backdrop" onClick={() => setGraphModal(null)}>
          <div className="wb-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Graph Plotter</h3>
            <p className="wb-muted-small">
              Enter any expression in x (supports +, -, *, /, ^, sin, cos, tan, sqrt, abs, log, ln, pi).
            </p>
            <label className="wb-field">
              <span>Function y = f(x)</span>
              <input
                type="text"
                value={graphModal.expr}
                onChange={(e) => setGraphModal({ ...graphModal, expr: e.target.value, error: null })}
                placeholder="x^2 - 2"
              />
            </label>
            <div className="wb-preset-row">
              {['x^2 - 2', '2x + 1', 'sin(x) * 3', 'cos(x) * 2', '0.2*x^3 - x', 'sqrt(abs(x))'].map(
                (p) => (
                  <button
                    key={p}
                    type="button"
                    className="wb-chip-btn"
                    onClick={() => setGraphModal({ ...graphModal, expr: p, error: null })}
                  >
                    y = {p}
                  </button>
                ),
              )}
            </div>
            <label className="wb-field">
              <span>Axis Range (±{graphModal.range})</span>
              <input
                type="range"
                min={4}
                max={12}
                value={graphModal.range}
                onChange={(e) => setGraphModal({ ...graphModal, range: Number(e.target.value) })}
              />
            </label>
            {graphModal.error && <p className="wb-field-error">{graphModal.error}</p>}
            <div className="wb-modal-actions">
              <button type="button" className="wb-btn wb-btn-secondary" onClick={() => setGraphModal(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="wb-btn wb-btn-primary"
                onClick={() => {
                  try {
                    const fn = compileMathFunction(graphModal.expr)
                    fn(1)
                    stampObject({
                      type: 'graph',
                      x: 180,
                      y: 120,
                      width: 420,
                      height: 330,
                      graphExpression: graphModal.expr.trim(),
                      graphMinX: -graphModal.range,
                      graphMaxX: graphModal.range,
                      strokeColor: '#4338ca',
                      fillColor: '#ffffff',
                      strokeWidth: 2.5,
                      opacity: 1,
                    })
                    setGraphModal(null)
                  } catch (err) {
                    setGraphModal({
                      ...graphModal,
                      error: err instanceof Error ? err.message : 'Invalid math expression',
                    })
                  }
                }}
              >
                Plot on Whiteboard
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Number Line Modal */}
      {numberLineModal && (
        <div className="wb-modal-backdrop" onClick={() => setNumberLineModal(null)}>
          <div className="wb-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Insert Number Line</h3>
            <div className="wb-form-grid-3">
              <label className="wb-field">
                <span>Minimum</span>
                <input
                  type="number"
                  value={numberLineModal.min}
                  onChange={(e) =>
                    setNumberLineModal({ ...numberLineModal, min: Number(e.target.value) })
                  }
                />
              </label>
              <label className="wb-field">
                <span>Maximum</span>
                <input
                  type="number"
                  value={numberLineModal.max}
                  onChange={(e) =>
                    setNumberLineModal({ ...numberLineModal, max: Number(e.target.value) })
                  }
                />
              </label>
              <label className="wb-field">
                <span>Step</span>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  value={numberLineModal.step}
                  onChange={(e) =>
                    setNumberLineModal({ ...numberLineModal, step: Math.max(0.5, Number(e.target.value)) })
                  }
                />
              </label>
            </div>
            <div className="wb-modal-actions">
              <button
                type="button"
                className="wb-btn wb-btn-secondary"
                onClick={() => setNumberLineModal(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="wb-btn wb-btn-primary"
                onClick={() => {
                  const min = Math.min(numberLineModal.min, numberLineModal.max - 1)
                  const max = Math.max(numberLineModal.max, min + 1)
                  stampObject({
                    type: 'number_line',
                    x: 180,
                    y: 260,
                    width: 520,
                    height: 78,
                    numberLineMin: min,
                    numberLineMax: max,
                    numberLineStep: numberLineModal.step,
                    strokeColor,
                    fillColor: '#ffffff',
                    strokeWidth: 2,
                    opacity: 1,
                  })
                  setNumberLineModal(null)
                }}
              >
                Insert Number Line
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mathematical Equation Editor Modal */}
      {equationModal && (
        <div className="wb-modal-backdrop" onClick={() => setEquationModal(null)}>
          <div className="wb-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Mathematical Equation Editor</h3>
            <KatexPreview latex={equationModal.latex} />
            <label className="wb-field">
              <span>LaTeX Formula</span>
              <input
                type="text"
                value={equationModal.latex}
                onChange={(e) =>
                  setEquationModal({
                    latex: e.target.value,
                    displayText: e.target.value
                      .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '($1)/($2)')
                      .replace(/\\sqrt\{([^}]+)\}/g, '√($1)')
                      .replace(/\\pm/g, '±')
                      .replace(/\\pi/g, 'π')
                      .replace(/\\theta/g, 'θ')
                      .replace(/\\times/g, '×')
                      .replace(/\\div/g, '÷')
                      .replace(/\\le/g, '≤')
                      .replace(/\\ge/g, '≥')
                      .replace(/\\neq/g, '≠')
                      .replace(/\\infty/g, '∞'),
                  })
                }
              />
            </label>
            <div className="wb-preset-row">
              {[
                { label: 'Quadratic', tex: 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}' },
                { label: 'Pythagoras', tex: 'a^2 + b^2 = c^2' },
                { label: 'Circle Area', tex: 'A = \\pi r^2' },
                { label: 'Slope', tex: 'm = \\frac{y_2 - y_1}{x_2 - x_1}' },
                { label: 'Integral', tex: '\\int_a^b f(x)\\,dx' },
              ].map((t) => (
                <button
                  key={t.label}
                  type="button"
                  className="wb-chip-btn"
                  onClick={() =>
                    setEquationModal({
                      latex: t.tex,
                      displayText: t.tex
                        .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '($1)/($2)')
                        .replace(/\\sqrt\{([^}]+)\}/g, '√($1)')
                        .replace(/\\pm/g, '±')
                        .replace(/\\pi/g, 'π')
                        .replace(/\\int_a\^b/g, '∫[a→b] ')
                        .replace(/\\,/g, ' '),
                    })
                  }
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div className="wb-modal-actions">
              <button
                type="button"
                className="wb-btn wb-btn-secondary"
                onClick={() => setEquationModal(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="wb-btn wb-btn-primary"
                onClick={() => {
                  stampObject({
                    type: 'equation',
                    x: 200,
                    y: 180,
                    width: Math.max(300, Math.min(540, equationModal.displayText.length * 14 + 48)),
                    height: 78,
                    latex: equationModal.latex,
                    text: equationModal.displayText || equationModal.latex,
                    fontSize: 20,
                    strokeColor,
                    fillColor: '#f8fafc',
                    strokeWidth: 1.5,
                    opacity: 1,
                  })
                  setEquationModal(null)
                }}
              >
                Add Equation to Board
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fraction & Math Symbols Palette Modal */}
      {fractionModal && (
        <div className="wb-modal-backdrop" onClick={() => setFractionModal(null)}>
          <div className="wb-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Fractions & Math Symbols</h3>
            <div className="wb-fraction-builder">
              <input
                type="text"
                value={fractionModal.num}
                onChange={(e) => setFractionModal({ ...fractionModal, num: e.target.value })}
                aria-label="Numerator"
              />
              <span>/</span>
              <input
                type="text"
                value={fractionModal.den}
                onChange={(e) => setFractionModal({ ...fractionModal, den: e.target.value })}
                aria-label="Denominator"
              />
              <button
                type="button"
                className="wb-btn wb-btn-primary"
                onClick={() => {
                  const text = `${fractionModal.num.trim() || '1'} / ${fractionModal.den.trim() || '2'}`
                  stampObject({
                    type: 'equation',
                    x: 260,
                    y: 220,
                    width: 170,
                    height: 72,
                    text,
                    latex: `\\frac{${fractionModal.num}}{${fractionModal.den}}`,
                    fontSize: 22,
                    strokeColor,
                    fillColor: '#f8fafc',
                    strokeWidth: 1.5,
                    opacity: 1,
                  })
                  setFractionModal(null)
                }}
              >
                Insert Fraction
              </button>
            </div>
            <p className="wb-muted-small">Click any symbol to place it onto the board:</p>
            <div className="wb-symbols-grid">
              {MATH_QUICK_SYMBOLS.map((sym) => (
                <button
                  key={sym}
                  type="button"
                  className="wb-symbol-btn"
                  onClick={() => {
                    stampObject({
                      type: 'text',
                      x: 280 + Math.round(Math.random() * 80),
                      y: 200 + Math.round(Math.random() * 60),
                      width: 60,
                      height: 44,
                      text: sym,
                      fontSize: 32,
                      fontFamily: 'Georgia, serif',
                      strokeColor,
                      fillColor: 'transparent',
                      strokeWidth: 1,
                      opacity: 1,
                    })
                    setFractionModal(null)
                  }}
                >
                  {sym}
                </button>
              ))}
            </div>
            <div className="wb-modal-actions">
              <button
                type="button"
                className="wb-btn wb-btn-secondary"
                onClick={() => setFractionModal(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Share Modal */}
      {showShareModal && (
        <div className="wb-modal-backdrop" onClick={() => setShowShareModal(false)}>
          <div className="wb-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Share Whiteboard Room</h3>
            <p className="wb-muted-small">
              Invite students, colleagues, or guests to collaborate live in <strong>{room.name}</strong>.
            </p>
            <div className="wb-share-box">
              <span className="wb-ctrl-label">Room Code</span>
              <div className="wb-share-row">
                <code className="wb-share-code">{room.roomCode}</code>
                <button
                  type="button"
                  className="wb-btn wb-btn-secondary"
                  onClick={() => copyText(room.roomCode, 'code')}
                >
                  <Copy size={14} /> Copy Code
                </button>
              </div>
            </div>
            <div className="wb-share-box">
              <span className="wb-ctrl-label">Direct Invitation Link</span>
              <div className="wb-share-row">
                <input type="text" readOnly value={inviteUrl} />
                <button
                  type="button"
                  className="wb-btn wb-btn-primary"
                  onClick={() => copyText(inviteUrl, 'link')}
                >
                  <Link2 size={14} /> Copy Link
                </button>
              </div>
            </div>
            <div className="wb-modal-actions">
              <button
                type="button"
                className="wb-btn wb-btn-secondary"
                onClick={() => setShowShareModal(false)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clear Canvas Confirmation Modal */}
      {showClearConfirm && (
        <div className="wb-modal-backdrop" onClick={() => setShowClearConfirm(false)}>
          <div className="wb-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Clear Current Page?</h3>
            <p className="wb-muted-small">
              This will clear all drawings on <strong>{activePage.title}</strong> for all live
              participants. A recovery snapshot will be saved automatically before clearing.
            </p>
            <div className="wb-modal-actions">
              <button
                type="button"
                className="wb-btn wb-btn-secondary"
                onClick={() => setShowClearConfirm(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="wb-btn wb-btn-danger"
                onClick={() => {
                  clearCanvas(activePage.id)
                  setSelectedObjectId(null)
                  setShowClearConfirm(false)
                  notify('Page cleared (recovery snapshot saved).')
                }}
              >
                Yes, Clear Page
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Room Confirmation Modal */}
      {showDeleteRoomConfirm && (
        <div className="wb-modal-backdrop" onClick={() => setShowDeleteRoomConfirm(false)}>
          <div className="wb-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Delete "{room.name}"?</h3>
            <p className="wb-muted-small">
              This permanently removes the room, all pages, drawings, and version history, and disconnects
              all active participants.
            </p>
            <div className="wb-modal-actions">
              <button
                type="button"
                className="wb-btn wb-btn-secondary"
                onClick={() => setShowDeleteRoomConfirm(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="wb-btn wb-btn-danger"
                disabled={ownerBusy}
                onClick={handleDeleteRoom}
              >
                Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
