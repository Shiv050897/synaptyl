import { compileMathFunction } from './mathParser'
import type { WhiteboardObject, WhiteboardPage } from './types'

export const BOARD_WIDTH = 1280
export const BOARD_HEIGHT = 760

const imageCache = new Map<string, HTMLImageElement>()

export function getCachedImage(src: string, onLoad?: () => void): HTMLImageElement | null {
  if (!src) return null
  const existing = imageCache.get(src)
  if (existing) {
    if (existing.complete && existing.naturalWidth > 0) return existing
    return null
  }
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.onload = () => {
    onLoad?.()
  }
  img.src = src
  imageCache.set(src, img)
  return null
}

function drawBackground(ctx: CanvasRenderingContext2D, page: WhiteboardPage, w: number, h: number) {
  ctx.save()
  ctx.fillStyle = page.backgroundColor || '#ffffff'
  ctx.fillRect(0, 0, w, h)

  if (page.backgroundStyle === 'grid' || page.backgroundStyle === 'coordinate') {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)'
    ctx.lineWidth = 1
    const step = 32
    ctx.beginPath()
    for (let x = step; x < w; x += step) {
      ctx.moveTo(x, 0)
      ctx.lineTo(x, h)
    }
    for (let y = step; y < h; y += step) {
      ctx.moveTo(0, y)
      ctx.lineTo(w, y)
    }
    ctx.stroke()

    if (page.backgroundStyle === 'coordinate') {
      drawAxes(ctx, 40, 40, w - 80, h - 80, 10)
    }
  } else if (page.backgroundStyle === 'dots') {
    ctx.fillStyle = 'rgba(100, 116, 139, 0.35)'
    const step = 28
    for (let x = step; x < w; x += step) {
      for (let y = step; y < h; y += step) {
        ctx.fillRect(x - 1, y - 1, 2, 2)
      }
    }
  } else if (page.backgroundStyle === 'ruled') {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)'
    ctx.lineWidth = 1
    ctx.beginPath()
    for (let y = 48; y < h; y += 34) {
      ctx.moveTo(0, y)
      ctx.lineTo(w, y)
    }
    ctx.stroke()
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.28)'
    ctx.beginPath()
    ctx.moveTo(92, 0)
    ctx.lineTo(92, h)
    ctx.stroke()
  }
  ctx.restore()
}

function drawAxes(
  ctx: CanvasRenderingContext2D,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  range: number,
) {
  const cx = bx + bw / 2
  const cy = by + bh / 2
  const scaleX = bw / (range * 2)
  const scaleY = bh / (range * 2)

  ctx.save()
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.3)'
  ctx.lineWidth = 1
  for (let i = -range; i <= range; i++) {
    const px = cx + i * scaleX
    const py = cy - i * scaleY
    ctx.beginPath()
    ctx.moveTo(px, by)
    ctx.lineTo(px, by + bh)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(bx, py)
    ctx.lineTo(bx + bw, py)
    ctx.stroke()
  }

  ctx.strokeStyle = '#0f172a'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(bx, cy)
  ctx.lineTo(bx + bw, cy)
  ctx.moveTo(cx, by)
  ctx.lineTo(cx, by + bh)
  ctx.stroke()

  // Arrowheads
  ctx.fillStyle = '#0f172a'
  ctx.beginPath()
  ctx.moveTo(bx + bw, cy)
  ctx.lineTo(bx + bw - 8, cy - 4)
  ctx.lineTo(bx + bw - 8, cy + 4)
  ctx.closePath()
  ctx.fill()

  ctx.beginPath()
  ctx.moveTo(cx, by)
  ctx.lineTo(cx - 4, by + 8)
  ctx.lineTo(cx + 4, by + 8)
  ctx.closePath()
  ctx.fill()

  // Axis numbers
  ctx.font = '600 11px "IBM Plex Mono", monospace'
  ctx.fillStyle = '#475569'
  ctx.textAlign = 'center'
  for (let i = -range; i <= range; i += 2) {
    if (i === 0) continue
    ctx.fillText(String(i), cx + i * scaleX, cy + 14)
    ctx.fillText(String(i), cx - 16, cy - i * scaleY + 4)
  }
  ctx.fillStyle = '#0f172a'
  ctx.font = '700 12px "DM Sans", sans-serif'
  ctx.fillText('x', bx + bw - 8, cy - 10)
  ctx.fillText('y', cx + 12, by + 12)
  ctx.restore()
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
) {
  const paragraphs = text.split('\n')
  let curY = y
  for (const para of paragraphs) {
    const words = para.split(' ')
    let line = ''
    for (const word of words) {
      const test = line ? `${line} ${word}` : word
      if (ctx.measureText(test).width > maxWidth && line) {
        ctx.fillText(line, x, curY)
        line = word
        curY += lineHeight
      } else {
        line = test
      }
    }
    ctx.fillText(line, x, curY)
    curY += lineHeight
  }
}

export function getObjectBounds(obj: WhiteboardObject): {
  x: number
  y: number
  w: number
  h: number
} {
  if (obj.points && obj.points.length > 0) {
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const p of obj.points) {
      if (p.x < minX) minX = p.x
      if (p.y < minY) minY = p.y
      if (p.x > maxX) maxX = p.x
      if (p.y > maxY) maxY = p.y
    }
    const pad = Math.max(8, obj.strokeWidth)
    return {
      x: minX - pad,
      y: minY - pad,
      w: Math.max(16, maxX - minX + pad * 2),
      h: Math.max(16, maxY - minY + pad * 2),
    }
  }
  if (obj.type === 'line' || obj.type === 'arrow') {
    const x2 = obj.x2 ?? obj.x + (obj.width ?? 100)
    const y2 = obj.y2 ?? obj.y + (obj.height ?? 0)
    const minX = Math.min(obj.x, x2) - 8
    const minY = Math.min(obj.y, y2) - 8
    return {
      x: minX,
      y: minY,
      w: Math.max(18, Math.abs(x2 - obj.x) + 16),
      h: Math.max(18, Math.abs(y2 - obj.y) + 16),
    }
  }
  const w = obj.width ?? (obj.type === 'text' ? 220 : 180)
  const h = obj.height ?? (obj.type === 'text' ? 42 : 120)
  return {
    x: w < 0 ? obj.x + w : obj.x,
    y: h < 0 ? obj.y + h : obj.y,
    w: Math.max(24, Math.abs(w)),
    h: Math.max(24, Math.abs(h)),
  }
}

export function hitTestObject(page: WhiteboardPage, x: number, y: number): WhiteboardObject | null {
  for (let i = page.objects.length - 1; i >= 0; i--) {
    const obj = page.objects[i]
    const b = getObjectBounds(obj)
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
      return obj
    }
  }
  return null
}

function drawGeometryVariant(
  ctx: CanvasRenderingContext2D,
  obj: WhiteboardObject,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const variant = obj.geometryVariant || 'right_triangle'
  ctx.beginPath()
  if (variant === 'right_triangle') {
    ctx.moveTo(x, y)
    ctx.lineTo(x, y + h)
    ctx.lineTo(x + w, y + h)
    ctx.closePath()
    if (obj.fillColor && obj.fillColor !== 'transparent') ctx.fill()
    ctx.stroke()
    // Right angle square marker
    const sq = Math.min(18, w * 0.16, h * 0.16)
    ctx.strokeRect(x, y + h - sq, sq, sq)
  } else if (variant === 'equilateral_triangle') {
    ctx.moveTo(x + w / 2, y)
    ctx.lineTo(x + w, y + h)
    ctx.lineTo(x, y + h)
    ctx.closePath()
    if (obj.fillColor && obj.fillColor !== 'transparent') ctx.fill()
    ctx.stroke()
  } else if (variant === 'parallelogram') {
    const skew = w * 0.22
    ctx.moveTo(x + skew, y)
    ctx.lineTo(x + w, y)
    ctx.lineTo(x + w - skew, y + h)
    ctx.lineTo(x, y + h)
    ctx.closePath()
    if (obj.fillColor && obj.fillColor !== 'transparent') ctx.fill()
    ctx.stroke()
  } else if (variant === 'pentagon' || variant === 'hexagon') {
    const sides = variant === 'pentagon' ? 5 : 6
    const cx = x + w / 2
    const cy = y + h / 2
    const rx = w / 2
    const ry = h / 2
    for (let i = 0; i < sides; i++) {
      const ang = (i * 2 * Math.PI) / sides - Math.PI / 2
      const px = cx + rx * Math.cos(ang)
      const py = cy + ry * Math.sin(ang)
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.closePath()
    if (obj.fillColor && obj.fillColor !== 'transparent') ctx.fill()
    ctx.stroke()
  } else if (variant === 'cube') {
    const d = Math.min(w, h) * 0.26
    const fw = w - d
    const fh = h - d
    ctx.strokeRect(x, y + d, fw, fh)
    ctx.strokeRect(x + d, y, fw, fh)
    ctx.beginPath()
    ctx.moveTo(x, y + d)
    ctx.lineTo(x + d, y)
    ctx.moveTo(x + fw, y + d)
    ctx.lineTo(x + fw + d, y)
    ctx.moveTo(x, y + d + fh)
    ctx.lineTo(x + d, y + fh)
    ctx.moveTo(x + fw, y + d + fh)
    ctx.lineTo(x + fw + d, y + fh)
    ctx.stroke()
  } else if (variant === 'cylinder') {
    const rx = w / 2
    const ry = Math.min(22, h * 0.16)
    ctx.ellipse(x + rx, y + ry, rx, ry, 0, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(x, y + ry)
    ctx.lineTo(x, y + h - ry)
    ctx.moveTo(x + w, y + ry)
    ctx.lineTo(x + w, y + h - ry)
    ctx.stroke()
    ctx.beginPath()
    ctx.ellipse(x + rx, y + h - ry, rx, ry, 0, 0, Math.PI)
    ctx.stroke()
    ctx.save()
    ctx.setLineDash([5, 5])
    ctx.beginPath()
    ctx.ellipse(x + rx, y + h - ry, rx, ry, 0, Math.PI, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  } else if (variant === 'cone') {
    const rx = w / 2
    const ry = Math.min(20, h * 0.15)
    ctx.beginPath()
    ctx.moveTo(x + rx, y)
    ctx.lineTo(x, y + h - ry)
    ctx.moveTo(x + rx, y)
    ctx.lineTo(x + w, y + h - ry)
    ctx.stroke()
    ctx.beginPath()
    ctx.ellipse(x + rx, y + h - ry, rx, ry, 0, 0, Math.PI)
    ctx.stroke()
    ctx.save()
    ctx.setLineDash([5, 5])
    ctx.beginPath()
    ctx.ellipse(x + rx, y + h - ry, rx, ry, 0, Math.PI, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  } else if (variant === 'angle_arc') {
    const ox = x + 14
    const oy = y + h - 14
    ctx.beginPath()
    ctx.moveTo(ox + w - 20, oy)
    ctx.lineTo(ox, oy)
    ctx.lineTo(ox + w * 0.72, y + 14)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(ox, oy, Math.min(48, w * 0.34), -0.78, 0)
    ctx.stroke()
    ctx.font = '700 13px "IBM Plex Mono", monospace'
    ctx.fillStyle = obj.strokeColor
    ctx.fillText('θ = 45°', ox + 46, oy - 12)
  }
}

export function drawObject(
  ctx: CanvasRenderingContext2D,
  obj: WhiteboardObject,
  onImageReady?: () => void,
) {
  ctx.save()
  ctx.globalAlpha = Math.max(0.05, Math.min(1, obj.opacity ?? 1))
  ctx.strokeStyle = obj.strokeColor || '#0f172a'
  ctx.fillStyle = obj.fillColor || 'transparent'
  ctx.lineWidth = obj.strokeWidth || 2.5
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  if (obj.type === 'pen' || obj.type === 'pencil' || obj.type === 'highlighter') {
    const pts = obj.points || []
    if (pts.length > 0) {
      if (obj.type === 'highlighter') {
        ctx.globalAlpha = Math.min(0.38, obj.opacity || 0.35)
        ctx.lineWidth = Math.max(14, obj.strokeWidth * 3)
      } else if (obj.type === 'pencil') {
        ctx.globalAlpha = Math.min(0.72, obj.opacity || 0.7)
        ctx.setLineDash([1, 0.4])
      }
      ctx.beginPath()
      ctx.moveTo(pts[0].x, pts[0].y)
      if (pts.length === 1) {
        ctx.lineTo(pts[0].x + 0.5, pts[0].y + 0.5)
      } else {
        for (let i = 1; i < pts.length - 1; i++) {
          const midX = (pts[i].x + pts[i + 1].x) / 2
          const midY = (pts[i].y + pts[i + 1].y) / 2
          ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY)
        }
        const last = pts[pts.length - 1]
        ctx.lineTo(last.x, last.y)
      }
      ctx.stroke()
    }
  } else if (obj.type === 'line' || obj.type === 'arrow') {
    const x2 = obj.x2 ?? obj.x + (obj.width ?? 120)
    const y2 = obj.y2 ?? obj.y + (obj.height ?? 0)
    ctx.beginPath()
    ctx.moveTo(obj.x, obj.y)
    ctx.lineTo(x2, y2)
    ctx.stroke()

    if (obj.type === 'arrow') {
      const ang = Math.atan2(y2 - obj.y, x2 - obj.x)
      const head = Math.max(12, obj.strokeWidth * 3.5)
      ctx.beginPath()
      ctx.moveTo(x2, y2)
      ctx.lineTo(x2 - head * Math.cos(ang - Math.PI / 6), y2 - head * Math.sin(ang - Math.PI / 6))
      ctx.moveTo(x2, y2)
      ctx.lineTo(x2 - head * Math.cos(ang + Math.PI / 6), y2 - head * Math.sin(ang + Math.PI / 6))
      ctx.stroke()
    }
  } else if (obj.type === 'rectangle') {
    const b = getObjectBounds(obj)
    if (obj.fillColor && obj.fillColor !== 'transparent') {
      ctx.fillRect(b.x, b.y, b.w, b.h)
    }
    ctx.strokeRect(b.x, b.y, b.w, b.h)
  } else if (obj.type === 'circle') {
    const b = getObjectBounds(obj)
    ctx.beginPath()
    ctx.ellipse(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, b.h / 2, 0, 0, Math.PI * 2)
    if (obj.fillColor && obj.fillColor !== 'transparent') ctx.fill()
    ctx.stroke()
  } else if (obj.type === 'triangle') {
    const b = getObjectBounds(obj)
    ctx.beginPath()
    ctx.moveTo(b.x + b.w / 2, b.y)
    ctx.lineTo(b.x + b.w, b.y + b.h)
    ctx.lineTo(b.x, b.y + b.h)
    ctx.closePath()
    if (obj.fillColor && obj.fillColor !== 'transparent') ctx.fill()
    ctx.stroke()
  } else if (obj.type === 'geometry') {
    const b = getObjectBounds(obj)
    drawGeometryVariant(ctx, obj, b.x, b.y, b.w, b.h)
  } else if (obj.type === 'text') {
    const fs = obj.fontSize || 20
    const ff = obj.fontFamily || 'DM Sans, sans-serif'
    ctx.font = `600 ${fs}px ${ff}`
    ctx.fillStyle = obj.strokeColor || '#0f172a'
    ctx.textBaseline = 'top'
    drawWrappedText(ctx, obj.text || 'Text', obj.x, obj.y, obj.width || 320, fs * 1.35)
  } else if (obj.type === 'sticky') {
    const w = obj.width || 210
    const h = obj.height || 165
    ctx.shadowColor = 'rgba(15, 23, 42, 0.14)'
    ctx.shadowBlur = 12
    ctx.shadowOffsetY = 4
    ctx.fillStyle = obj.stickyColor || '#fef08a'
    ctx.fillRect(obj.x, obj.y, w, h)
    ctx.shadowColor = 'transparent'
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.12)'
    ctx.lineWidth = 1
    ctx.strokeRect(obj.x, obj.y, w, h)
    // Top tape strip
    ctx.fillStyle = 'rgba(15, 23, 42, 0.08)'
    ctx.fillRect(obj.x, obj.y, w, 22)
    ctx.font = `600 ${obj.fontSize || 15}px ${obj.fontFamily || 'DM Sans, sans-serif'}`
    ctx.fillStyle = '#0f172a'
    ctx.textBaseline = 'top'
    drawWrappedText(ctx, obj.text || 'Sticky note', obj.x + 12, obj.y + 30, w - 24, (obj.fontSize || 15) * 1.35)
  } else if (obj.type === 'image' && obj.imageDataUrl) {
    const w = obj.width || 360
    const h = obj.height || 260
    const img = getCachedImage(obj.imageDataUrl, onImageReady)
    if (img) {
      ctx.drawImage(img, obj.x, obj.y, w, h)
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.15)'
      ctx.lineWidth = 1
      ctx.strokeRect(obj.x, obj.y, w, h)
    } else {
      ctx.fillStyle = '#f1f5f9'
      ctx.fillRect(obj.x, obj.y, w, h)
      ctx.fillStyle = '#64748b'
      ctx.font = '600 13px "DM Sans", sans-serif'
      ctx.fillText('Loading image…', obj.x + 16, obj.y + 28)
    }
  } else if (obj.type === 'equation') {
    const w = obj.width || 280
    const h = obj.height || 74
    ctx.fillStyle = '#f8fafc'
    ctx.strokeStyle = '#c7d2fe'
    ctx.lineWidth = 1.5
    ctx.fillRect(obj.x, obj.y, w, h)
    ctx.strokeRect(obj.x, obj.y, w, h)
    ctx.fillStyle = '#4338ca'
    ctx.font = '700 10px "IBM Plex Mono", monospace'
    ctx.fillText('MATH EQUATION', obj.x + 12, obj.y + 16)
    ctx.fillStyle = obj.strokeColor || '#0f172a'
    ctx.font = `600 ${obj.fontSize || 20}px "IBM Plex Mono", Georgia, serif`
    ctx.fillText(obj.text || obj.latex || 'f(x) = x²', obj.x + 12, obj.y + 46)
  } else if (obj.type === 'coordinate_plane') {
    const w = obj.width || 380
    const h = obj.height || 320
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)'
    ctx.fillRect(obj.x, obj.y, w, h)
    ctx.strokeStyle = '#cbd5e1'
    ctx.lineWidth = 1.5
    ctx.strokeRect(obj.x, obj.y, w, h)
    drawAxes(ctx, obj.x + 16, obj.y + 16, w - 32, h - 32, 6)
  } else if (obj.type === 'graph') {
    const w = obj.width || 400
    const h = obj.height || 320
    const range = Math.max(2, Math.abs(obj.graphMaxX ?? 6))
    ctx.fillStyle = 'rgba(255, 255, 255, 0.96)'
    ctx.fillRect(obj.x, obj.y, w, h)
    ctx.strokeStyle = '#cbd5e1'
    ctx.lineWidth = 1.5
    ctx.strokeRect(obj.x, obj.y, w, h)
    const pad = 22
    const gx = obj.x + pad
    const gy = obj.y + pad + 12
    const gw = w - pad * 2
    const gh = h - pad * 2 - 12
    drawAxes(ctx, gx, gy, gw, gh, range)

    ctx.fillStyle = '#312e81'
    ctx.font = '700 12px "IBM Plex Mono", monospace'
    ctx.fillText(`y = ${obj.graphExpression || 'x^2'}`, obj.x + 12, obj.y + 16)

    try {
      const fn = compileMathFunction(obj.graphExpression || 'x^2')
      const cx = gx + gw / 2
      const cy = gy + gh / 2
      const scaleX = gw / (range * 2)
      const scaleY = gh / (range * 2)
      ctx.save()
      ctx.beginPath()
      ctx.rect(gx, gy, gw, gh)
      ctx.clip()
      ctx.strokeStyle = obj.strokeColor || '#4338ca'
      ctx.lineWidth = 2.6
      ctx.beginPath()
      let started = false
      const steps = 220
      for (let i = 0; i <= steps; i++) {
        const xv = -range + (i / steps) * (range * 2)
        const yv = fn(xv)
        if (!Number.isFinite(yv) || Math.abs(yv) > range * 3) {
          started = false
          continue
        }
        const px = cx + xv * scaleX
        const py = cy - yv * scaleY
        if (!started) {
          ctx.moveTo(px, py)
          started = true
        } else {
          ctx.lineTo(px, py)
        }
      }
      ctx.stroke()
      ctx.restore()
    } catch {
      ctx.fillStyle = '#b91c1c'
      ctx.font = '600 12px "DM Sans", sans-serif'
      ctx.fillText('Invalid expression', obj.x + 16, obj.y + h - 14)
    }
  } else if (obj.type === 'number_line') {
    const w = obj.width || 480
    const h = obj.height || 76
    const min = obj.numberLineMin ?? -5
    const max = obj.numberLineMax ?? 5
    const step = Math.max(0.5, obj.numberLineStep ?? 1)
    const yMid = obj.y + h / 2

    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)'
    ctx.fillRect(obj.x, obj.y, w, h)
    ctx.strokeStyle = '#e2e8f0'
    ctx.lineWidth = 1
    ctx.strokeRect(obj.x, obj.y, w, h)

    ctx.strokeStyle = obj.strokeColor || '#0f172a'
    ctx.lineWidth = 2.2
    ctx.beginPath()
    ctx.moveTo(obj.x + 20, yMid)
    ctx.lineTo(obj.x + w - 20, yMid)
    ctx.stroke()

    // Arrows on both ends
    ctx.beginPath()
    ctx.moveTo(obj.x + 20, yMid)
    ctx.lineTo(obj.x + 28, yMid - 5)
    ctx.moveTo(obj.x + 20, yMid)
    ctx.lineTo(obj.x + 28, yMid + 5)
    ctx.moveTo(obj.x + w - 20, yMid)
    ctx.lineTo(obj.x + w - 28, yMid - 5)
    ctx.moveTo(obj.x + w - 20, yMid)
    ctx.lineTo(obj.x + w - 28, yMid + 5)
    ctx.stroke()

    const span = Math.max(1, max - min)
    const usable = w - 72
    ctx.font = '600 12px "IBM Plex Mono", monospace'
    ctx.fillStyle = '#0f172a'
    ctx.textAlign = 'center'
    for (let v = min; v <= max + 0.001; v += step) {
      const px = obj.x + 36 + ((v - min) / span) * usable
      ctx.beginPath()
      ctx.moveTo(px, yMid - 8)
      ctx.lineTo(px, yMid + 8)
      ctx.stroke()
      ctx.fillText(Number.isInteger(v) ? String(v) : v.toFixed(1), px, yMid + 22)
    }
  }

  ctx.restore()
}

export function renderPageToCanvas(
  ctx: CanvasRenderingContext2D,
  page: WhiteboardPage,
  options: {
    selectedObjectId?: string | null
    previewObject?: WhiteboardObject | null
    onImageReady?: () => void
  } = {},
) {
  drawBackground(ctx, page, BOARD_WIDTH, BOARD_HEIGHT)

  for (const obj of page.objects) {
    drawObject(ctx, obj, options.onImageReady)
  }

  if (options.previewObject) {
    drawObject(ctx, options.previewObject, options.onImageReady)
  }

  if (options.selectedObjectId) {
    const sel = page.objects.find((o) => o.id === options.selectedObjectId)
    if (sel) {
      const b = getObjectBounds(sel)
      ctx.save()
      ctx.strokeStyle = '#4338ca'
      ctx.lineWidth = 1.5
      ctx.setLineDash([6, 4])
      ctx.strokeRect(b.x - 4, b.y - 4, b.w + 8, b.h + 8)
      ctx.fillStyle = '#4338ca'
      const handles = [
        [b.x - 4, b.y - 4],
        [b.x + b.w + 4, b.y - 4],
        [b.x - 4, b.y + b.h + 4],
        [b.x + b.w + 4, b.y + b.h + 4],
      ]
      for (const [hx, hy] of handles) {
        ctx.fillRect(hx - 3.5, hy - 3.5, 7, 7)
      }
      ctx.restore()
    }
  }
}

export function renderPageToPngDataUrl(page: WhiteboardPage): string {
  const canvas = document.createElement('canvas')
  canvas.width = BOARD_WIDTH
  canvas.height = BOARD_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  renderPageToCanvas(ctx, page)
  return canvas.toDataURL('image/png')
}
