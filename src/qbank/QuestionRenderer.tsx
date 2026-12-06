import { useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  Lightbulb,
  Volume2,
  XCircle,
} from 'lucide-react'
import { soundFx } from '../game/sound'
import { MathText } from './mathRender'
import {
  BLOOM_LABELS,
  DIFFICULTY_LABELS,
  QUESTION_FORMAT_META,
  type EvaluationOutcome,
  type GraphPoint,
  type QuestionAnswerSubmission,
  type RichQuestion,
} from './types'

interface QuestionRendererProps {
  question: RichQuestion
  onSubmitted?: (params: {
    submission: QuestionAnswerSubmission
    outcome: EvaluationOutcome
    timeTakenSeconds: number
    hintUsed: boolean
    explanationViewed: boolean
  }) => void
  onEvaluate: (submission: QuestionAnswerSubmission, timeTakenSeconds: number, hintUsed: boolean, explanationViewed: boolean) => EvaluationOutcome
  readOnlyPreview?: boolean
}

function SvgStimulus({ kind, alt }: { kind: NonNullable<RichQuestion['svgDiagramType']>; alt?: string }) {
  if (kind === 'counting_apples') {
    const positions = [
      [50, 44], [105, 44], [160, 44], [215, 44],
      [78, 102], [133, 102], [188, 102],
    ]
    return (
      <figure className="qb-diagram-box">
        <svg viewBox="0 0 265 142" role="img" aria-label={alt || 'Counting apples diagram'} className="qb-svg">
          <rect x="0" y="0" width="265" height="142" rx="12" fill="#f8fafc" />
          {positions.map(([cx, cy], idx) => (
            <g key={idx}>
              <circle cx={cx} cy={cy} r="19" fill="#dc2626" />
              <ellipse cx={cx - 6} cy={cy - 6} rx="4" ry="7" fill="#fca5a5" opacity="0.55" />
              <path d={`M ${cx} ${cy - 19} Q ${cx + 5} ${cy - 28} ${cx + 12} ${cy - 24}`} stroke="#15803d" strokeWidth="3.5" fill="none" strokeLinecap="round" />
            </g>
          ))}
        </svg>
      </figure>
    )
  }

  if (kind === 'fraction_circle') {
    const slices = Array.from({ length: 8 }, (_, i) => {
      const a0 = (i * Math.PI) / 4 - Math.PI / 2
      const a1 = ((i + 1) * Math.PI) / 4 - Math.PI / 2
      const x1 = 80 + 62 * Math.cos(a0)
      const y1 = 80 + 62 * Math.sin(a0)
      const x2 = 80 + 62 * Math.cos(a1)
      const y2 = 80 + 62 * Math.sin(a1)
      return {
        d: `M 80 80 L ${x1.toFixed(1)} ${y1.toFixed(1)} A 62 62 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z`,
        shaded: i < 3,
      }
    })
    return (
      <figure className="qb-diagram-box">
        <svg viewBox="0 0 160 160" role="img" aria-label={alt || 'Fraction circle diagram'} className="qb-svg qb-svg-sm">
          {slices.map((s, idx) => (
            <path key={idx} d={s.d} fill={s.shaded ? '#4338ca' : '#e2e8f0'} stroke="#ffffff" strokeWidth="2" />
          ))}
        </svg>
      </figure>
    )
  }

  if (kind === 'right_triangle') {
    return (
      <figure className="qb-diagram-box">
        <svg viewBox="0 0 300 170" role="img" aria-label={alt || 'Right-angled solar tower triangle'} className="qb-svg">
          <rect width="300" height="170" rx="12" fill="#f8fafc" />
          <polygon points="60,140 230,140 230,30" fill="#eef2ff" stroke="#4338ca" strokeWidth="2.5" />
          <rect x="216" y="126" width="14" height="14" fill="none" stroke="#4338ca" strokeWidth="2" />
          <text x="140" y="158" fontSize="13" fontWeight="700" fill="#0f172a">Base = 28 m</text>
          <text x="238" y="92" fontSize="13" fontWeight="700" fill="#4338ca">h = ?</text>
          <text x="86" y="132" fontSize="12" fontWeight="700" fill="#0f172a">45°</text>
        </svg>
      </figure>
    )
  }

  return (
    <figure className="qb-diagram-box">
      <svg viewBox="0 0 280 140" role="img" aria-label={alt || 'Academic diagram'} className="qb-svg">
        <rect width="280" height="140" rx="12" fill="#f8fafc" />
        <line x1="25" y1="115" x2="255" y2="115" stroke="#475569" strokeWidth="2" />
        <line x1="140" y1="15" x2="140" y2="128" stroke="#475569" strokeWidth="2" />
        <path d="M 60 25 Q 140 165 220 25" fill="none" stroke="#4338ca" strokeWidth="3" />
      </svg>
    </figure>
  )
}

function SvgGraph({
  title,
  xLabel,
  yLabel,
  points,
  kind = 'line',
}: {
  title?: string
  xLabel?: string
  yLabel?: string
  points: GraphPoint[]
  kind?: 'bar' | 'line' | 'coordinate'
}) {
  const maxY = Math.max(10, ...points.map((p) => p.y))
  const padL = 46
  const padB = 34
  const padT = 22
  const w = 360
  const h = 190
  const innerW = w - padL - 20
  const innerH = h - padT - padB

  const coords = points.map((p, idx) => {
    const x = padL + (points.length <= 1 ? innerW / 2 : (idx / (points.length - 1)) * innerW)
    const y = padT + innerH - (p.y / maxY) * innerH
    return { ...p, cx: x, cy: y }
  })

  return (
    <figure className="qb-diagram-box">
      {title && <figcaption className="qb-graph-title">{title}</figcaption>}
      <svg viewBox={`0 0 ${w} ${h}`} className="qb-svg" role="img" aria-label={title || 'Data graph'}>
        <rect width={w} height={h} rx="10" fill="#f8fafc" />
        <line x1={padL} y1={padT} x2={padL} y2={h - padB} stroke="#64748b" strokeWidth="1.5" />
        <line x1={padL} y1={h - padB} x2={w - 16} y2={h - padB} stroke="#64748b" strokeWidth="1.5" />
        {kind === 'bar' ? (
          coords.map((c, idx) => {
            const bw = Math.max(18, innerW / Math.max(1, coords.length) - 14)
            return (
              <g key={idx}>
                <rect x={c.cx - bw / 2} y={c.cy} width={bw} height={h - padB - c.cy} rx="4" fill="#4338ca" />
                <text x={c.cx} y={c.cy - 6} textAnchor="middle" fontSize="11" fontWeight="700" fill="#0f172a">
                  {c.y}
                </text>
                <text x={c.cx} y={h - padB + 15} textAnchor="middle" fontSize="11" fill="#475569">
                  {c.label}
                </text>
              </g>
            )
          })
        ) : (
          <>
            <polyline
              fill="none"
              stroke="#4338ca"
              strokeWidth="2.8"
              points={coords.map((c) => `${c.cx.toFixed(1)},${c.cy.toFixed(1)}`).join(' ')}
            />
            {coords.map((c, idx) => (
              <g key={idx}>
                <circle cx={c.cx} cy={c.cy} r="4.5" fill="#4338ca" stroke="#ffffff" strokeWidth="1.5" />
                <text x={c.cx} y={c.cy - 8} textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#0f172a">
                  {c.y}
                </text>
                <text x={c.cx} y={h - padB + 15} textAnchor="middle" fontSize="10.5" fill="#475569">
                  {c.label}
                </text>
              </g>
            ))}
          </>
        )}
        {xLabel && (
          <text x={w / 2 + 12} y={h - 4} textAnchor="middle" fontSize="11" fontWeight="600" fill="#334155">
            {xLabel}
          </text>
        )}
        {yLabel && (
          <text x={14} y={h / 2} textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#334155" transform={`rotate(-90 14 ${h / 2})`}>
            {yLabel}
          </text>
        )}
      </svg>
    </figure>
  )
}

export default function QuestionRenderer({
  question,
  onSubmitted,
  onEvaluate,
  readOnlyPreview = false,
}: QuestionRendererProps) {
  const isYoungLearner = question.grade <= 2
  const formatMeta = QUESTION_FORMAT_META[question.questionFormat]

  const [optionIndex, setOptionIndex] = useState<number | undefined>(undefined)
  const [optionIndices, setOptionIndices] = useState<number[]>([])
  const [booleanVal, setBooleanVal] = useState<boolean | undefined>(undefined)
  const [textVal, setTextVal] = useState('')
  const [blankValues, setBlankValues] = useState<string[]>(() => Array(question.blanksCount || 1).fill(''))
  const [matchMap, setMatchMap] = useState<Record<string, string>>({})
  const [orderedList, setOrderedList] = useState<string[]>([])
  const [dragAssignments, setDragAssignments] = useState<Record<string, string>>({})
  const [activeDragItem, setActiveDragItem] = useState<string | null>(null)

  const [showHint, setShowHint] = useState(false)
  const [hintUsed, setHintUsed] = useState(false)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [outcome, setOutcome] = useState<EvaluationOutcome | null>(null)
  const [speaking, setSpeaking] = useState(false)

  const shuffledRightMatch = useMemo(() => {
    const items = (question.matchPairs ?? []).map((p) => p.right)
    return [...items].reverse()
  }, [question.id, question.matchPairs])

  useEffect(() => {
    setOptionIndex(undefined)
    setOptionIndices([])
    setBooleanVal(undefined)
    setTextVal('')
    setBlankValues(Array(question.blanksCount || 1).fill(''))
    setMatchMap({})
    const initialOrder = question.orderItems ? [...question.orderItems].reverse() : []
    setOrderedList(initialOrder)
    setDragAssignments({})
    setActiveDragItem(null)
    setShowHint(false)
    setHintUsed(false)
    setElapsedSec(0)
    setOutcome(null)
  }, [question.id, question.blanksCount, question.orderItems])

  useEffect(() => {
    if (readOnlyPreview || outcome) return
    const t = window.setInterval(() => setElapsedSec((s) => s + 1), 1000)
    return () => window.clearInterval(t)
  }, [readOnlyPreview, outcome])

  const speakAudio = (rate = 0.95) => {
    if (!question.audioTranscript || typeof window === 'undefined' || !('speechSynthesis' in window)) return
    window.speechSynthesis.cancel()
    const utter = new SpeechSynthesisUtterance(question.audioTranscript)
    utter.lang = question.audioLang || 'en-US'
    utter.rate = rate
    utter.onstart = () => setSpeaking(true)
    utter.onend = () => setSpeaking(false)
    utter.onerror = () => setSpeaking(false)
    window.speechSynthesis.speak(utter)
  }

  const moveOrder = (idx: number, delta: -1 | 1) => {
    const target = idx + delta
    if (target < 0 || target >= orderedList.length) return
    const copy = [...orderedList]
    ;[copy[idx], copy[target]] = [copy[target], copy[idx]]
    setOrderedList(copy)
    soundFx.select()
  }

  const toggleMultiOpt = (idx: number) => {
    setOptionIndices((prev) => (prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx]))
    soundFx.select()
  }

  const handleSubmit = () => {
    if (readOnlyPreview || outcome) return
    const submission: QuestionAnswerSubmission = {
      optionIndex,
      optionIndices,
      booleanVal,
      textVal,
      blankValues,
      matchMap,
      orderedList,
      dragAssignments,
    }
    const res = onEvaluate(submission, elapsedSec, hintUsed, true)
    setOutcome(res)
    if (res.isCorrect === true) soundFx.correct()
    else if (res.isCorrect === false) soundFx.incorrect()
    else soundFx.select()

    onSubmitted?.({
      submission,
      outcome: res,
      timeTakenSeconds: elapsedSec,
      hintUsed,
      explanationViewed: true,
    })
  }

  const canSubmit = (() => {
    if (readOnlyPreview || outcome) return false
    switch (question.questionFormat) {
      case 'true_false':
        return typeof booleanVal === 'boolean'
      case 'multi_mcq':
        return optionIndices.length > 0
      case 'numerical':
      case 'interactive_math':
      case 'short_answer':
      case 'long_answer':
        return textVal.trim().length > 0
      case 'fill_blanks':
        return blankValues.every((b) => b.trim().length > 0)
      case 'match_following':
        return (question.matchPairs ?? []).every((p) => Boolean(matchMap[p.left]))
      case 'arrange_order':
        return orderedList.length > 0
      case 'drag_drop':
        return (question.dragItems ?? []).every((i) => Boolean(dragAssignments[i.id]))
      default:
        return typeof optionIndex === 'number'
    }
  })()

  return (
    <article className={`qb-renderer ${isYoungLearner ? 'is-young' : ''}`}>
      <div className="qb-r-meta">
        <span>Class {question.grade}</span>
        <span aria-hidden="true">·</span>
        <span>{question.subject}</span>
        <span aria-hidden="true">·</span>
        <span>{question.topic}</span>
        <span aria-hidden="true">·</span>
        <span>{formatMeta.shortLabel}</span>
        <span aria-hidden="true">·</span>
        <span>{DIFFICULTY_LABELS[question.difficultyLevel]}</span>
        <span aria-hidden="true">·</span>
        <span>{BLOOM_LABELS[question.bloomLevel]}</span>
        <span aria-hidden="true">·</span>
        <span className="gm-tabular">
          {question.marks} {question.marks === 1 ? 'mark' : 'marks'}
        </span>
        {!readOnlyPreview && (
          <span className="qb-r-timer gm-tabular">
            <Clock size={13} aria-hidden="true" /> {elapsedSec}s
          </span>
        )}
      </div>

      {/* Optional Passage or Case Study Stimulus */}
      {question.passageText && (
        <div className="qb-passage-box">
          {question.passageTitle && <h4>{question.passageTitle}</h4>}
          <p>
            <MathText text={question.passageText} />
          </p>
        </div>
      )}

      {/* Optional Assertion & Reason */}
      {question.questionFormat === 'assertion_reason' && (
        <div className="qb-structured-box">
          <div>
            <strong>Assertion (A):</strong> <MathText text={question.assertionText || ''} />
          </div>
          <div>
            <strong>Reason (R):</strong> <MathText text={question.reasonText || ''} />
          </div>
        </div>
      )}

      {/* Optional Statement I & II */}
      {question.questionFormat === 'statement_based' && (
        <div className="qb-structured-box">
          <div>
            <strong>Statement I:</strong> <MathText text={question.statementOne || ''} />
          </div>
          <div>
            <strong>Statement II:</strong> <MathText text={question.statementTwo || ''} />
          </div>
        </div>
      )}

      {/* Main Question Statement with LaTeX Support */}
      <h3 className="qb-r-prompt">
        <MathText text={question.statement} />
      </h3>

      {/* Optional Uploaded Image, SVG Diagram, Data Table, Graph, or Audio Player */}
      {question.imageDataUrl && (
        <figure className="qb-diagram-box">
          <img
            src={question.imageDataUrl}
            alt={question.imageAlt || 'Question visual stimulus'}
            referrerPolicy="no-referrer"
            className="qb-uploaded-img"
          />
        </figure>
      )}
      {question.svgDiagramType && <SvgStimulus kind={question.svgDiagramType} alt={question.imageAlt} />}

      {question.tableHeaders && question.tableRows && (
        <div className="gm-table-scroll qb-stimulus-table">
          <table className="gm-table">
            <thead>
              <tr>
                {question.tableHeaders.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {question.tableRows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className="gm-tabular">
                      <MathText text={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {question.graphPoints && question.graphPoints.length > 0 && (
        <SvgGraph
          title={question.graphTitle}
          xLabel={question.graphXLabel}
          yLabel={question.graphYLabel}
          points={question.graphPoints}
          kind={question.graphKind}
        />
      )}

      {question.questionFormat === 'audio_language' && (
        <div className="qb-audio-box">
          <button type="button" className="gm-btn gm-btn-world gm-btn-sm" onClick={() => speakAudio(0.95)}>
            <Volume2 size={15} aria-hidden="true" />
            {speaking ? 'Playing audio…' : 'Play Spoken Audio'}
          </button>
          <button type="button" className="gm-btn gm-btn-outline gm-btn-sm" onClick={() => speakAudio(0.72)}>
            Play Slowly (0.7×)
          </button>
        </div>
      )}

      {/* FORMAT-SPECIFIC ANSWER INPUTS */}
      {question.questionFormat === 'true_false' ? (
        <div className="qb-tf-row">
          {[true, false].map((val) => {
            const selected = booleanVal === val
            const cls = !outcome
              ? selected
                ? 'is-selected'
                : ''
              : val === question.trueFalseAnswer
                ? 'is-right'
                : selected
                  ? 'is-wrong'
                  : 'is-dim'
            return (
              <button
                key={String(val)}
                type="button"
                disabled={Boolean(outcome) || readOnlyPreview}
                className={`gm-q-opt ${cls}`}
                onClick={() => {
                  setBooleanVal(val)
                  soundFx.select()
                }}
              >
                <span className="gm-q-opt-key">{val ? 'T' : 'F'}</span>
                <span className="gm-q-opt-label">{val ? 'True' : 'False'}</span>
              </button>
            )
          })}
        </div>
      ) : question.questionFormat === 'multi_mcq' && question.options ? (
        <div className="gm-q-options">
          <p className="qb-helper">Select all options that apply:</p>
          {question.options.map((opt, idx) => {
            const picked = optionIndices.includes(idx)
            const isExpected = (question.correctOptionIndices ?? []).includes(idx)
            const cls = !outcome
              ? picked
                ? 'is-selected'
                : ''
              : isExpected
                ? 'is-right'
                : picked
                  ? 'is-wrong'
                  : 'is-dim'
            return (
              <button
                key={idx}
                type="button"
                disabled={Boolean(outcome) || readOnlyPreview}
                className={`gm-q-opt ${cls}`}
                onClick={() => toggleMultiOpt(idx)}
              >
                <span className="gm-q-opt-key">{picked ? '✓' : String.fromCharCode(65 + idx)}</span>
                <span className="gm-q-opt-label">
                  <MathText text={opt} />
                </span>
              </button>
            )
          })}
        </div>
      ) : question.questionFormat === 'numerical' || question.questionFormat === 'interactive_math' ? (
        <div className="gm-num-input-wrap">
          <label>
            Enter numerical / fraction value {question.expectedUnit ? `(unit: ${question.expectedUnit})` : '(fractions like 3/2 or decimals like 1.5 accepted)'}
          </label>
          <input
            type="text"
            disabled={Boolean(outcome) || readOnlyPreview}
            value={textVal}
            onChange={(e) => setTextVal(e.target.value)}
            placeholder={question.expectedUnit ? `e.g. 28 ${question.expectedUnit}` : 'e.g. 3/2 or 1.5'}
          />
        </div>
      ) : question.questionFormat === 'fill_blanks' ? (
        <div className="qb-blanks-wrap">
          {blankValues.map((val, idx) => (
            <label key={idx}>
              Blank {idx + 1}
              <input
                type="text"
                disabled={Boolean(outcome) || readOnlyPreview}
                value={val}
                onChange={(e) => setBlankValues((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))}
                placeholder="Type missing value or word"
              />
            </label>
          ))}
        </div>
      ) : question.questionFormat === 'short_answer' || question.questionFormat === 'long_answer' ? (
        <div className="gm-num-input-wrap">
          <label>
            {question.questionFormat === 'short_answer' ? 'Short written answer (reviewed by teacher)' : 'Detailed structured answer (reviewed by teacher)'}
          </label>
          <textarea
            rows={question.questionFormat === 'long_answer' ? 6 : 3}
            disabled={Boolean(outcome) || readOnlyPreview}
            value={textVal}
            onChange={(e) => setTextVal(e.target.value)}
            placeholder="Write a clear, complete explanation…"
          />
        </div>
      ) : question.questionFormat === 'match_following' && question.matchPairs ? (
        <div className="qb-match-grid">
          {question.matchPairs.map((pair) => (
            <div key={pair.left} className="qb-match-row">
              <strong>
                <MathText text={pair.left} />
              </strong>
              <select
                disabled={Boolean(outcome) || readOnlyPreview}
                value={matchMap[pair.left] ?? ''}
                onChange={(e) => setMatchMap((prev) => ({ ...prev, [pair.left]: e.target.value }))}
                aria-label={`Match for ${pair.left}`}
              >
                <option value="">Choose match…</option>
                {shuffledRightMatch.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      ) : question.questionFormat === 'arrange_order' ? (
        <div className="qb-order-list">
          <p className="qb-helper">Move items up or down into the exact correct sequence:</p>
          {orderedList.map((item, idx) => (
            <div key={item} className="qb-order-row">
              <span className="gm-q-opt-key gm-tabular">{idx + 1}</span>
              <span className="gm-q-opt-label">
                <MathText text={item} />
              </span>
              {!outcome && !readOnlyPreview && (
                <div className="qb-order-btns">
                  <button
                    type="button"
                    className="gm-icon-subtle"
                    disabled={idx === 0}
                    onClick={() => moveOrder(idx, -1)}
                    aria-label="Move item up"
                  >
                    <ArrowUp size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="gm-icon-subtle"
                    disabled={idx === orderedList.length - 1}
                    onClick={() => moveOrder(idx, 1)}
                    aria-label="Move item down"
                  >
                    <ArrowDown size={15} aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      ) : question.questionFormat === 'drag_drop' && question.dragBuckets && question.dragItems ? (
        <div className="qb-dd-wrap">
          <p className="qb-helper">Drag each card into a bucket, or click a card then click its target bucket:</p>
          <div className="qb-dd-pool">
            {question.dragItems
              .filter((item) => !dragAssignments[item.id])
              .map((item) => (
                <button
                  key={item.id}
                  type="button"
                  draggable={!outcome && !readOnlyPreview}
                  onDragStart={() => setActiveDragItem(item.id)}
                  onClick={() => setActiveDragItem(item.id === activeDragItem ? null : item.id)}
                  className={`qb-dd-chip ${activeDragItem === item.id ? 'is-selected' : ''}`}
                  disabled={Boolean(outcome) || readOnlyPreview}
                >
                  {item.label}
                </button>
              ))}
          </div>
          <div className="qb-dd-buckets">
            {question.dragBuckets.map((bucket) => (
              <div
                key={bucket}
                className={`qb-dd-bucket ${activeDragItem ? 'is-ready' : ''}`}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (activeDragItem && !outcome && !readOnlyPreview) {
                    setDragAssignments((prev) => ({ ...prev, [activeDragItem]: bucket }))
                    setActiveDragItem(null)
                    soundFx.select()
                  }
                }}
                onClick={() => {
                  if (activeDragItem && !outcome && !readOnlyPreview) {
                    setDragAssignments((prev) => ({ ...prev, [activeDragItem]: bucket }))
                    setActiveDragItem(null)
                    soundFx.select()
                  }
                }}
              >
                <strong>{bucket}</strong>
                <div className="qb-dd-assigned">
                  {question.dragItems
                    ?.filter((item) => dragAssignments[item.id] === bucket)
                    .map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="qb-dd-chip is-placed"
                        disabled={Boolean(outcome) || readOnlyPreview}
                        onClick={(e) => {
                          e.stopPropagation()
                          setDragAssignments((prev) => {
                            const next = { ...prev }
                            delete next[item.id]
                            return next
                          })
                        }}
                      >
                        {item.label} ×
                      </button>
                    ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : question.options ? (
        <div className="gm-q-options">
          {question.options.map((opt, idx) => {
            const selected = optionIndex === idx
            const isCorrectOpt = idx === question.correctOptionIndex
            const cls = !outcome
              ? selected
                ? 'is-selected'
                : ''
              : isCorrectOpt
                ? 'is-right'
                : selected
                  ? 'is-wrong'
                  : 'is-dim'
            return (
              <button
                key={idx}
                type="button"
                disabled={Boolean(outcome) || readOnlyPreview}
                className={`gm-q-opt ${cls}`}
                onClick={() => {
                  setOptionIndex(idx)
                  soundFx.select()
                }}
              >
                <span className="gm-q-opt-key">{String.fromCharCode(65 + idx)}</span>
                <span className="gm-q-opt-label">
                  <MathText text={opt} />
                </span>
              </button>
            )
          })}
        </div>
      ) : null}

      {/* Optional Hint */}
      {question.hint && !outcome && !readOnlyPreview && (
        <div className="gm-hint-zone">
          {showHint ? (
            <div className="gm-hint-box">
              <Lightbulb size={16} aria-hidden="true" />
              <span>
                <MathText text={question.hint} />
              </span>
            </div>
          ) : (
            <button
              type="button"
              className="gm-text-action"
              onClick={() => {
                setShowHint(true)
                setHintUsed(true)
                soundFx.hint()
              }}
            >
              <Lightbulb size={15} aria-hidden="true" />
              Show hint
            </button>
          )}
        </div>
      )}

      {/* Evaluation & Step-by-Step Solution */}
      {outcome && (
        <div
          className={`gm-feedback-box ${
            outcome.isCorrect === false ? 'is-wrong' : 'is-right'
          }`}
        >
          <div className="gm-feedback-head">
            {outcome.isCorrect === false ? (
              <XCircle size={18} aria-hidden="true" />
            ) : (
              <CheckCircle2 size={18} aria-hidden="true" />
            )}
            <strong>
              {outcome.feedback}{' '}
              {outcome.reviewStatus === 'auto_graded' &&
                `(${outcome.marksAwarded}/${outcome.maxMarks} marks)`}
            </strong>
          </div>
          <p>
            <MathText text={question.explanation} />
          </p>
          {question.rubricPoints && question.rubricPoints.length > 0 && (
            <ul className="qb-rubric-list">
              {question.rubricPoints.map((pt) => (
                <li key={pt}>{pt}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {!readOnlyPreview && !outcome && (
        <div className="gm-q-actions">
          <button
            type="button"
            className="gm-btn gm-btn-world"
            disabled={!canSubmit}
            onClick={handleSubmit}
          >
            Submit answer
          </button>
        </div>
      )}
    </article>
  )
}
