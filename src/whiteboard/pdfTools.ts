import { jsPDF } from 'jspdf'
import type { WhiteboardPage } from './types'

/**
 * Renders uploaded PDF file pages into crisp PNG data URLs using pdfjs-dist.
 * Caps at 8 pages per import so collaborative payloads remain snappy.
 */
export async function renderPdfToPageImages(file: File, maxPages = 8): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist')
  // Configure worker via ESM URL bundled by Vite
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url,
    ).toString()
  }

  const buffer = await file.arrayBuffer()
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer) })
  const pdf = await loadingTask.promise
  const total = Math.min(pdf.numPages, maxPages)
  const images: string[] = []

  for (let p = 1; p <= total; p++) {
    const page = await pdf.getPage(p)
    const viewport = page.getViewport({ scale: 1.35 })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    const ctx = canvas.getContext('2d')
    if (!ctx) continue
    await page.render({ canvasContext: ctx, viewport, canvas }).promise
    images.push(canvas.toDataURL('image/png', 0.9))
  }

  return images
}

/** Downloads a data URL directly in the browser. */
export function triggerDownload(dataUrl: string, fileName: string) {
  const a = document.createElement('a')
  a.href = dataUrl
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
}

/** Exports one or more rendered page PNG data URLs into a multi-page landscape PDF. */
export function exportWhiteboardPagesToPdf(
  roomName: string,
  renderedPages: Array<{ title: string; dataUrl: string }>,
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'px', format: [1280, 760] })
  renderedPages.forEach((pg, idx) => {
    if (idx > 0) doc.addPage([1280, 760], 'landscape')
    doc.addImage(pg.dataUrl, 'PNG', 0, 0, 1280, 760)
    doc.setFontSize(10)
    doc.setTextColor(100)
    doc.text(`${roomName} — ${pg.title}`, 16, 748)
  })
  const safeName = roomName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48) || 'whiteboard'
  doc.save(`${safeName}.pdf`)
}

/** Exports complete session content as a structured JSON backup file. */
export function exportSessionJson(roomName: string, roomCode: string, pages: WhiteboardPage[]) {
  const payload = {
    exportedAt: new Date().toISOString(),
    roomName,
    roomCode,
    pages,
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const safeName = roomName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48) || 'whiteboard'
  triggerDownload(url, `${safeName}-session.json`)
  URL.revokeObjectURL(url)
}
