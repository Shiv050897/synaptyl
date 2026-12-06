import { useEffect, useRef } from 'react'
import katex from 'katex'
import 'katex/dist/katex.min.css'

/**
 * Safe KaTeX node mounted imperatively via katex.render(..., { trust: false }).
 * Never uses dangerouslySetInnerHTML; plain text segments render as native React text nodes.
 */
function KatexNode({ expr, displayMode }: { expr: string; displayMode: boolean }) {
  const ref = useRef<HTMLSpanElement | null>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    try {
      katex.render(expr, el, {
        displayMode,
        throwOnError: false,
        strict: 'ignore',
        trust: false,
      })
    } catch {
      el.textContent = expr
    }
  }, [expr, displayMode])

  return <span ref={ref} className={displayMode ? 'qb-math-block' : 'qb-math-inline'} />
}

interface TextSegment {
  kind: 'text' | 'inline_math' | 'display_math'
  value: string
}

function tokenizeMathText(input: string): TextSegment[] {
  const segments: TextSegment[] = []
  const pattern = /(\$\$[\s\S]+?\$\$|\$(?:\\.|[^$\\])+\$)/g
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = pattern.exec(input)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ kind: 'text', value: input.slice(lastIndex, match.index) })
    }
    const raw = match[0]
    if (raw.startsWith('$$') && raw.endsWith('$$')) {
      segments.push({ kind: 'display_math', value: raw.slice(2, -2).trim() })
    } else {
      segments.push({ kind: 'inline_math', value: raw.slice(1, -1).trim() })
    }
    lastIndex = match.index + raw.length
  }

  if (lastIndex < input.length) {
    segments.push({ kind: 'text', value: input.slice(lastIndex) })
  }
  return segments
}

export function MathText({ text, className = '' }: { text: string; className?: string }) {
  const segments = tokenizeMathText(text || '')
  return (
    <span className={className}>
      {segments.map((seg, idx) => {
        if (seg.kind === 'text') return <span key={idx}>{seg.value}</span>
        return <KatexNode key={idx} expr={seg.value} displayMode={seg.kind === 'display_math'} />
      })}
    </span>
  )
}
