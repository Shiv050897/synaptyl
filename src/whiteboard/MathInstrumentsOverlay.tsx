import { useRef, useState } from 'react'
import { RotateCw, X } from 'lucide-react'

interface MathInstrumentsOverlayProps {
  showRuler: boolean
  showProtractor: boolean
  onCloseRuler: () => void
  onCloseProtractor: () => void
}

export default function MathInstrumentsOverlay({
  showRuler,
  showProtractor,
  onCloseRuler,
  onCloseProtractor,
}: MathInstrumentsOverlayProps) {
  const [rulerPos, setRulerPos] = useState({ x: 120, y: 120, angle: 0 })
  const [protPos, setProtPos] = useState({ x: 340, y: 240, angle: 0 })
  const dragRef = useRef<{
    target: 'ruler' | 'protractor'
    startX: number
    startY: number
    origX: number
    origY: number
  } | null>(null)

  const beginDrag = (
    target: 'ruler' | 'protractor',
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    e.stopPropagation()
    ;(e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId)
    const cur = target === 'ruler' ? rulerPos : protPos
    dragRef.current = {
      target,
      startX: e.clientX,
      startY: e.clientY,
      origX: cur.x,
      origY: cur.y,
    }
  }

  const moveDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return
    e.stopPropagation()
    const dx = e.clientX - dragRef.current.startX
    const dy = e.clientY - dragRef.current.startY
    if (dragRef.current.target === 'ruler') {
      setRulerPos((p) => ({ ...p, x: dragRef.current!.origX + dx, y: dragRef.current!.origY + dy }))
    } else {
      setProtPos((p) => ({ ...p, x: dragRef.current!.origX + dx, y: dragRef.current!.origY + dy }))
    }
  }

  const endDrag = () => {
    dragRef.current = null
  }

  if (!showRuler && !showProtractor) return null

  return (
    <div className="wb-instruments-layer" aria-label="Interactive mathematics instruments">
      {showRuler && (
        <div
          className="wb-instrument-box wb-ruler-box"
          style={{
            left: rulerPos.x,
            top: rulerPos.y,
            transform: `rotate(${rulerPos.angle}deg)`,
          }}
          onPointerDown={(e) => beginDrag('ruler', e)}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
        >
          <div className="wb-inst-controls">
            <span>Ruler ({rulerPos.angle}°)</span>
            <button
              type="button"
              title="Rotate 15°"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setRulerPos((p) => ({ ...p, angle: (p.angle + 15) % 360 }))}
            >
              <RotateCw size={13} />
            </button>
            <button
              type="button"
              title="Hide Ruler"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onCloseRuler}
            >
              <X size={13} />
            </button>
          </div>
          <svg viewBox="0 0 420 56" width="420" height="56" className="wb-ruler-svg">
            <rect x="0" y="0" width="420" height="56" rx="4" fill="rgba(254, 249, 195, 0.88)" stroke="#ca8a04" strokeWidth="1.5" />
            {Array.from({ length: 41 }, (_, i) => {
              const x = 10 + i * 10
              const major = i % 5 === 0
              return (
                <g key={i}>
                  <line
                    x1={x}
                    y1={0}
                    x2={x}
                    y2={major ? 20 : 11}
                    stroke="#713f12"
                    strokeWidth={major ? 1.5 : 1}
                  />
                  {major && (
                    <text x={x} y={34} fontSize="10" textAnchor="middle" fill="#713f12" fontWeight="700">
                      {i / 2}
                    </text>
                  )}
                </g>
              )
            })}
            <text x="210" y="50" fontSize="9.5" textAnchor="middle" fill="#854d0e" fontWeight="600">
              CENTIMETRES · DRAG TO ALIGN
            </text>
          </svg>
        </div>
      )}

      {showProtractor && (
        <div
          className="wb-instrument-box wb-protractor-box"
          style={{
            left: protPos.x,
            top: protPos.y,
            transform: `rotate(${protPos.angle}deg)`,
          }}
          onPointerDown={(e) => beginDrag('protractor', e)}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
        >
          <div className="wb-inst-controls">
            <span>Protractor ({protPos.angle}°)</span>
            <button
              type="button"
              title="Rotate 15°"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setProtPos((p) => ({ ...p, angle: (p.angle + 15) % 360 }))}
            >
              <RotateCw size={13} />
            </button>
            <button
              type="button"
              title="Hide Protractor"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onCloseProtractor}
            >
              <X size={13} />
            </button>
          </div>
          <svg viewBox="0 0 280 154" width="280" height="154" className="wb-protractor-svg">
            <path
              d="M 10 144 A 130 130 0 0 1 270 144 Z"
              fill="rgba(224, 231, 255, 0.62)"
              stroke="#4338ca"
              strokeWidth="2"
            />
            <circle cx="140" cy="144" r="4" fill="#4338ca" />
            {Array.from({ length: 19 }, (_, i) => {
              const deg = i * 10
              const rad = (deg * Math.PI) / 180
              const x1 = 140 + 130 * Math.cos(Math.PI - rad)
              const y1 = 144 - 130 * Math.sin(Math.PI - rad)
              const inner = deg % 30 === 0 ? 108 : 118
              const x2 = 140 + inner * Math.cos(Math.PI - rad)
              const y2 = 144 - inner * Math.sin(Math.PI - rad)
              const tx = 140 + 94 * Math.cos(Math.PI - rad)
              const ty = 144 - 94 * Math.sin(Math.PI - rad)
              return (
                <g key={deg}>
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#312e81" strokeWidth={deg % 30 === 0 ? 1.5 : 1} />
                  {deg % 30 === 0 && (
                    <text x={tx} y={ty + 3} fontSize="9.5" textAnchor="middle" fill="#312e81" fontWeight="700">
                      {deg}°
                    </text>
                  )}
                </g>
              )
            })}
          </svg>
        </div>
      )}
    </div>
  )
}
