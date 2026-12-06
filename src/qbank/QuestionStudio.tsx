import { useMemo, useState, type ChangeEvent } from 'react'
import {
  parseAndValidateBulkFile,
  QBANK_CSV_TEMPLATE,
  revalidateBulkRows,
  rowToRichQuestion,
  type BulkValidationSummary,
  type EditableBulkRow,
} from './bulkValidator'
import { evaluateRichAnswer, validateQuestionBeforePublish } from './evaluator'
import { MathText } from './mathRender'
import QuestionRenderer from './QuestionRenderer'
import type { useQuestionBank } from './store'
import {
  BLOOM_LABELS,
  DIFFICULTY_LABELS,
  QUESTION_FORMAT_META,
  type BloomLevel,
  type DifficultyLevel,
  type QuestionFormat,
  type QuestionStatus,
  type RichQuestion,
} from './types'

type StudioTab = 'manual' | 'bank' | 'bulk' | 'ai' | 'document' | 'curriculum'

interface QuestionStudioProps {
  qbank: ReturnType<typeof useQuestionBank>
  actorName: string
  defaultGrade: number
}

const ALL_FORMATS = Object.keys(QUESTION_FORMAT_META) as QuestionFormat[]
const GRADES = Array.from({ length: 12 }, (_, i) => i + 1)

function createBlankDraft(grade: number, curriculumId: string, subject: string, author: string): RichQuestion {
  const now = new Date().toISOString()
  return {
    id: `qb-man-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    statement: '',
    grade,
    curriculumId,
    syllabusVersion: '2026-27',
    subject,
    chapter: '',
    topic: '',
    subtopic: '',
    learningObjective: '',
    bloomLevel: 'apply',
    difficultyLevel: 2,
    questionFormat: 'single_mcq',
    marks: 1,
    estimatedSeconds: 45,
    explanation: '',
    hint: '',
    sourceAuthor: author || 'Teacher',
    status: 'draft',
    createdAt: now,
    updatedAt: now,
    tags: [],
    versionHistory: [],
    options: ['', '', '', ''],
    correctOptionIndex: 0,
    correctOptionIndices: [0],
    trueFalseAnswer: true,
    acceptedAnswers: [''],
    expectedUnit: '',
    modelAnswer: '',
    rubricPoints: ['', ''],
    matchPairs: [
      { left: '', right: '' },
      { left: '', right: '' },
    ],
    orderItems: ['', '', ''],
    dragBuckets: ['Category A', 'Category B'],
    dragItems: [
      { id: 'di-1', label: '', correctBucket: 'Category A' },
      { id: 'di-2', label: '', correctBucket: 'Category B' },
    ],
    passageTitle: '',
    passageText: '',
    assertionText: '',
    reasonText: '',
    statementOne: '',
    statementTwo: '',
    audioTranscript: '',
    audioLang: 'en-IN',
  }
}

interface AiDraftItem {
  question: RichQuestion
  verified: boolean
  regenFeedback: string
  regenerating: boolean
}

function mapAiPayloadToRichQuestion(
  raw: Record<string, unknown>,
  meta: {
    grade: number
    curriculumId: string
    syllabusVersion: string
    subject: string
    chapter: string
    topic: string
    subtopic: string
    learningObjective: string
    difficultyLevel: DifficultyLevel
    sourceTag: string
    aiGenerated: boolean
  },
  idx: number,
): RichQuestion {
  const now = new Date().toISOString()
  const fmtRaw = String(raw.questionFormat ?? 'single_mcq') as QuestionFormat
  const format: QuestionFormat = ALL_FORMATS.includes(fmtRaw) ? fmtRaw : 'single_mcq'
  const bloomRaw = String(raw.bloomLevel ?? 'apply') as BloomLevel
  const bloom: BloomLevel = bloomRaw in BLOOM_LABELS ? bloomRaw : 'apply'
  const diffRaw = Number(raw.difficultyLevel ?? meta.difficultyLevel)
  const difficulty: DifficultyLevel =
    diffRaw >= 1 && diffRaw <= 5 ? (Math.round(diffRaw) as DifficultyLevel) : meta.difficultyLevel

  const options = Array.isArray(raw.options) ? raw.options.map(String).filter(Boolean) : undefined
  const acceptedAnswers = Array.isArray(raw.acceptedAnswers)
    ? raw.acceptedAnswers.map(String).filter(Boolean)
    : undefined
  const rubricPoints = Array.isArray(raw.rubricPoints)
    ? raw.rubricPoints.map(String).filter(Boolean)
    : undefined

  return {
    id: `qb-${meta.aiGenerated ? 'ai' : 'doc'}-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    statement: String(raw.statement ?? '').trim(),
    grade: meta.grade,
    curriculumId: meta.curriculumId,
    syllabusVersion: meta.syllabusVersion,
    subject: meta.subject,
    chapter: meta.chapter || 'Imported Chapter',
    topic: meta.topic || 'Core Topic',
    subtopic: meta.subtopic || 'Draft Practice',
    learningObjective: String(raw.learningObjective ?? meta.learningObjective ?? '').trim() || 'Apply chapter concepts.',
    bloomLevel: bloom,
    difficultyLevel: difficulty,
    questionFormat: format,
    marks: Math.max(1, Math.min(20, Number(raw.marks) || 1)),
    estimatedSeconds: Math.max(15, Math.min(1800, Number(raw.estimatedSeconds) || 60)),
    explanation: String(raw.explanation ?? '').trim() || 'Teacher to verify worked explanation.',
    hint: raw.hint ? String(raw.hint).trim() : undefined,
    sourceAuthor: meta.sourceTag,
    status: 'draft',
    createdAt: now,
    updatedAt: now,
    tags: Array.isArray(raw.tags) ? raw.tags.map(String).filter(Boolean) : [meta.subject.toLowerCase()],
    versionHistory: [],
    aiGenerated: meta.aiGenerated,
    verificationFlag: raw.verificationFlag ? String(raw.verificationFlag) : undefined,
    options,
    correctOptionIndex:
      typeof raw.correctOptionIndex === 'number' ? raw.correctOptionIndex : undefined,
    correctOptionIndices: Array.isArray(raw.correctOptionIndices)
      ? raw.correctOptionIndices.map(Number).filter((n) => Number.isInteger(n) && n >= 0)
      : undefined,
    trueFalseAnswer:
      typeof raw.trueFalseAnswer === 'boolean' ? raw.trueFalseAnswer : undefined,
    acceptedAnswers,
    expectedUnit: raw.expectedUnit ? String(raw.expectedUnit) : undefined,
    modelAnswer: raw.modelAnswer ? String(raw.modelAnswer) : undefined,
    rubricPoints,
    assertionText: raw.assertionText ? String(raw.assertionText) : undefined,
    reasonText: raw.reasonText ? String(raw.reasonText) : undefined,
    statementOne: raw.statementOne ? String(raw.statementOne) : undefined,
    statementTwo: raw.statementTwo ? String(raw.statementTwo) : undefined,
    passageTitle: raw.passageTitle ? String(raw.passageTitle) : undefined,
    passageText: raw.passageText ? String(raw.passageText) : undefined,
  }
}

export function QuestionStudio({ qbank, actorName, defaultGrade }: QuestionStudioProps) {
  const [tab, setTab] = useState<StudioTab>('bank')
  const [notice, setNotice] = useState<string | null>(null)
  const [errorBanner, setErrorBanner] = useState<string | null>(null)

  const defaultCurrId = qbank.curricula[0]?.id ?? 'curr-cbse'
  const initialSubjects = qbank.getGradeSubjects(defaultGrade)

  // 1. MANUAL AUTHORING STATE
  const [draft, setDraft] = useState<RichQuestion>(() =>
    createBlankDraft(defaultGrade, defaultCurrId, initialSubjects[0] ?? 'Mathematics', actorName),
  )
  const [tagsInput, setTagsInput] = useState('')
  const [showLivePreview, setShowLivePreview] = useState(true)

  const draftSubjects = useMemo(
    () => qbank.getGradeSubjects(draft.grade),
    [qbank, draft.grade],
  )

  const updateDraft = (patch: Partial<RichQuestion>) => {
    setDraft((prev) => ({ ...prev, ...patch }))
    setNotice(null)
    setErrorBanner(null)
  }

  const handleImageUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (!/^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(file.type)) {
      setErrorBanner('Please upload a PNG, JPEG, WebP, GIF, or SVG image.')
      return
    }
    if (file.size > 1.5 * 1024 * 1024) {
      setErrorBanner('Image exceeds the 1.5 MB size limit.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        updateDraft({ imageDataUrl: reader.result, imageAlt: file.name })
      }
    }
    reader.readAsDataURL(file)
  }

  const handleSaveManual = (targetStatus: QuestionStatus) => {
    setNotice(null)
    setErrorBanner(null)
    const curr = qbank.curricula.find((c) => c.id === draft.curriculumId)
    const normalized: RichQuestion = {
      ...draft,
      syllabusVersion: curr?.syllabusVersion ?? draft.syllabusVersion,
      tags: tagsInput
        .split(/[,;]/)
        .map((t) => t.trim())
        .filter(Boolean),
      status: targetStatus,
      approvedBy: targetStatus === 'approved' || targetStatus === 'published' ? actorName : draft.approvedBy,
      approvedAt:
        targetStatus === 'approved' || targetStatus === 'published'
          ? new Date().toISOString()
          : draft.approvedAt,
    }
    const res = qbank.upsertQuestion(
      normalized,
      `Saved manually as ${targetStatus.replace('_', ' ')}`,
      actorName,
    )
    if (!res.ok) {
      setErrorBanner(res.errors.join(' '))
      return
    }
    setNotice(`Question saved as "${targetStatus.replace('_', ' ')}" (ID: ${normalized.id}).`)
    setDraft(createBlankDraft(draft.grade, draft.curriculumId, draft.subject, actorName))
    setTagsInput('')
  }

  // 2. QUESTION BANK & SUBJECTIVE REVIEW STATE
  const [filterGrade, setFilterGrade] = useState<number | 'all'>('all')
  const [filterSubject, setFilterSubject] = useState<string>('all')
  const [filterStatus, setFilterStatus] = useState<QuestionStatus | 'all'>('all')
  const [filterFormat, setFilterFormat] = useState<QuestionFormat | 'all'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [historyQuestionId, setHistoryQuestionId] = useState<string | null>(null)
  const [reviewMarks, setReviewMarks] = useState<Record<string, number>>({})
  const [reviewFeedback, setReviewFeedback] = useState<Record<string, string>>({})

  const allBankSubjects = useMemo(
    () => Array.from(new Set(qbank.questions.map((q) => q.subject))).sort(),
    [qbank.questions],
  )

  const filteredQuestions = useMemo(() => {
    const qLower = searchQuery.trim().toLowerCase()
    return qbank.questions.filter((q) => {
      if (filterGrade !== 'all' && q.grade !== filterGrade) return false
      if (filterSubject !== 'all' && q.subject !== filterSubject) return false
      if (filterStatus !== 'all' && q.status !== filterStatus) return false
      if (filterFormat !== 'all' && q.questionFormat !== filterFormat) return false
      if (qLower) {
        const hay = `${q.statement} ${q.topic} ${q.chapter} ${q.subject} ${q.tags.join(' ')}`.toLowerCase()
        if (!hay.includes(qLower)) return false
      }
      return true
    })
  }, [qbank.questions, filterGrade, filterSubject, filterStatus, filterFormat, searchQuery])

  const inspectedHistoryQuestion = useMemo(
    () => qbank.questions.find((q) => q.id === historyQuestionId) ?? null,
    [qbank.questions, historyQuestionId],
  )

  const handleLoadIntoManualEditor = (q: RichQuestion) => {
    setDraft({ ...q })
    setTagsInput(q.tags.join(', '))
    setTab('manual')
    setNotice(`Loaded question ${q.id} into manual editor. Saving creates a new version entry.`)
  }

  // 3. BULK CSV / EXCEL VALIDATION & PRE-IMPORT FIXING
  const [bulkReport, setBulkReport] = useState<BulkValidationSummary | null>(null)
  const [bulkTargetStatus, setBulkTargetStatus] = useState<QuestionStatus>('under_review')

  const handleBulkFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setNotice(null)
    setErrorBanner(null)
    const summary = await parseAndValidateBulkFile(file, qbank.questions, defaultGrade, defaultCurrId)
    setBulkReport(summary)
    if (summary.fatalError) setErrorBanner(summary.fatalError)
  }

  const updateBulkRowField = (rowNumber: number, patch: Partial<EditableBulkRow>) => {
    if (!bulkReport) return
    const nextRows = bulkReport.rows.map((r) => (r.rowNumber === rowNumber ? { ...r, ...patch } : r))
    setBulkReport(revalidateBulkRows(nextRows, qbank.questions))
  }

  const handleCommitValidBulkRows = () => {
    if (!bulkReport) return
    const validRows = bulkReport.rows.filter((r) => r.isValid)
    if (validRows.length === 0) {
      setErrorBanner('Fix at least one row so it passes validation before importing.')
      return
    }
    let imported = 0
    const failedMessages: string[] = []
    for (const row of validRows) {
      const rq = rowToRichQuestion(row, actorName, bulkTargetStatus)
      if (bulkTargetStatus === 'approved' || bulkTargetStatus === 'published') {
        rq.approvedBy = actorName
        rq.approvedAt = new Date().toISOString()
      }
      const res = qbank.upsertQuestion(rq, 'Imported via Bulk CSV/Excel Studio', actorName)
      if (res.ok) imported++
      else failedMessages.push(`Row ${row.rowNumber}: ${res.errors.join(' ')}`)
    }
    if (failedMessages.length > 0) setErrorBanner(failedMessages.slice(0, 3).join(' | '))
    setNotice(`Imported ${imported} validated question(s) into the Question Bank as "${bulkTargetStatus.replace('_', ' ')}".`)
    // Keep only remaining invalid rows so teacher can fix them or clear
    const remaining = bulkReport.rows.filter((r) => !r.isValid)
    setBulkReport(remaining.length > 0 ? revalidateBulkRows(remaining, qbank.questions) : null)
  }

  const downloadCsvTemplate = () => {
    const blob = new Blob([QBANK_CSV_TEMPLATE], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'synaptyl_question_bank_template.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  // 4. AI QUESTION GENERATOR (SERVER-SIDE GEMINI, DRAFTS ONLY)
  const [aiGrade, setAiGrade] = useState(defaultGrade)
  const [aiCurrId, setAiCurrId] = useState(defaultCurrId)
  const [aiSubject, setAiSubject] = useState(initialSubjects[0] ?? 'Mathematics')
  const [aiChapter, setAiChapter] = useState('')
  const [aiTopic, setAiTopic] = useState('')
  const [aiSubtopic, setAiSubtopic] = useState('')
  const [aiObjective, setAiObjective] = useState('')
  const [aiDiff, setAiDiff] = useState<DifficultyLevel>(3)
  const [aiFormat, setAiFormat] = useState<QuestionFormat>('single_mcq')
  const [aiCount, setAiCount] = useState(3)
  const [aiLanguage, setAiLanguage] = useState('English')
  const [aiIncludeExplanation, setAiIncludeExplanation] = useState(true)
  const [aiLoading, setAiLoading] = useState(false)
  const [aiDrafts, setAiDrafts] = useState<AiDraftItem[]>([])

  const aiSubjects = useMemo(() => qbank.getGradeSubjects(aiGrade), [qbank, aiGrade])

  const handleGenerateAi = async () => {
    setNotice(null)
    setErrorBanner(null)
    if (!aiTopic.trim() && !aiChapter.trim()) {
      setErrorBanner('Enter at least a chapter or topic before generating AI draft questions.')
      return
    }
    setAiLoading(true)
    try {
      const curr = qbank.curricula.find((c) => c.id === aiCurrId)
      const resp = await fetch('/api/ai/generate-questions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grade: aiGrade,
          curriculum: curr?.name ?? 'CBSE',
          subject: aiSubject,
          chapter: aiChapter.trim() || aiTopic.trim(),
          topic: aiTopic.trim() || aiChapter.trim(),
          subtopic: aiSubtopic.trim(),
          difficultyLevel: aiDiff,
          questionFormat: aiFormat,
          count: aiCount,
          learningObjective: aiObjective.trim(),
          language: aiLanguage,
          includeExplanations: aiIncludeExplanation,
        }),
      })
      const payload = (await resp.json()) as { questions?: Record<string, unknown>[]; error?: string }
      if (!resp.ok) {
        setErrorBanner(payload.error || `AI service returned HTTP ${resp.status}.`)
        return
      }
      const list = Array.isArray(payload.questions) ? payload.questions : []
      if (list.length === 0) {
        setErrorBanner('The AI generator returned no draft questions. Try broadening your topic.')
        return
      }
      const mapped: AiDraftItem[] = list.map((raw, idx) => ({
        question: mapAiPayloadToRichQuestion(
          raw,
          {
            grade: aiGrade,
            curriculumId: aiCurrId,
            syllabusVersion: curr?.syllabusVersion ?? '2026-27',
            subject: aiSubject,
            chapter: aiChapter.trim() || aiTopic.trim(),
            topic: aiTopic.trim() || aiChapter.trim(),
            subtopic: aiSubtopic.trim() || 'AI Draft',
            learningObjective: aiObjective.trim(),
            difficultyLevel: aiDiff,
            sourceTag: `AI Assisted (${actorName})`,
            aiGenerated: true,
          },
          idx,
        ),
        verified: false,
        regenFeedback: '',
        regenerating: false,
      }))
      setAiDrafts(mapped)
      setNotice(`Generated ${mapped.length} AI DRAFT question(s). Review, verify answers, and explicitly approve before publishing.`)
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to reach /api/ai/generate-questions.')
    } finally {
      setAiLoading(false)
    }
  }

  const handleRegenerateSingleAi = async (index: number) => {
    const item = aiDrafts[index]
    if (!item) return
    setAiDrafts((prev) => prev.map((d, i) => (i === index ? { ...d, regenerating: true } : d)))
    setErrorBanner(null)
    try {
      const curr = qbank.curricula.find((c) => c.id === item.question.curriculumId)
      const resp = await fetch('/api/ai/generate-questions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grade: item.question.grade,
          curriculum: curr?.name ?? 'CBSE',
          subject: item.question.subject,
          chapter: item.question.chapter,
          topic: item.question.topic,
          subtopic: item.question.subtopic,
          difficultyLevel: item.question.difficultyLevel,
          questionFormat: item.question.questionFormat,
          count: 1,
          learningObjective: item.question.learningObjective,
          language: aiLanguage,
          includeExplanations: aiIncludeExplanation,
          teacherFeedback:
            item.regenFeedback.trim() ||
            'Generate a fresh alternative question on the same concept with clearer phrasing.',
        }),
      })
      const payload = (await resp.json()) as { questions?: Record<string, unknown>[]; error?: string }
      if (!resp.ok || !payload.questions?.[0]) {
        setErrorBanner(payload.error || 'Could not regenerate this question.')
        setAiDrafts((prev) => prev.map((d, i) => (i === index ? { ...d, regenerating: false } : d)))
        return
      }
      const nextQ = mapAiPayloadToRichQuestion(
        payload.questions[0],
        {
          grade: item.question.grade,
          curriculumId: item.question.curriculumId,
          syllabusVersion: item.question.syllabusVersion,
          subject: item.question.subject,
          chapter: item.question.chapter,
          topic: item.question.topic,
          subtopic: item.question.subtopic,
          learningObjective: item.question.learningObjective,
          difficultyLevel: item.question.difficultyLevel,
          sourceTag: `AI Assisted (${actorName})`,
          aiGenerated: true,
        },
        index,
      )
      setAiDrafts((prev) =>
        prev.map((d, i) =>
          i === index ? { question: nextQ, verified: false, regenFeedback: '', regenerating: false } : d,
        ),
      )
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Regeneration request failed.')
      setAiDrafts((prev) => prev.map((d, i) => (i === index ? { ...d, regenerating: false } : d)))
    }
  }

  const handleCommitAiDraft = (index: number, targetStatus: QuestionStatus) => {
    const item = aiDrafts[index]
    if (!item) return
    setErrorBanner(null)
    if ((targetStatus === 'approved' || targetStatus === 'published') && !item.verified) {
      setErrorBanner('Check "Teacher verified answer & explanation" before approving or publishing an AI draft.')
      return
    }
    const q: RichQuestion = {
      ...item.question,
      status: targetStatus,
      approvedBy: item.verified ? actorName : undefined,
      approvedAt: item.verified ? new Date().toISOString() : undefined,
    }
    const res = qbank.upsertQuestion(q, `AI draft saved as ${targetStatus.replace('_', ' ')}`, actorName)
    if (!res.ok) {
      setErrorBanner(res.errors.join(' '))
      return
    }
    setAiDrafts((prev) => prev.filter((_, i) => i !== index))
    setNotice(`AI question saved to Question Bank as "${targetStatus.replace('_', ' ')}".`)
  }

  // 5. DOCUMENT / PDF / IMAGE EXTRACTION STATE
  const [docGrade, setDocGrade] = useState(defaultGrade)
  const [docCurrId, setDocCurrId] = useState(defaultCurrId)
  const [docSubject, setDocSubject] = useState(initialSubjects[0] ?? 'Mathematics')
  const [docLoading, setDocLoading] = useState(false)
  const [docSummary, setDocSummary] = useState<string | null>(null)
  const [docWarnings, setDocWarnings] = useState<string[]>([])
  const [docDrafts, setDocDrafts] = useState<RichQuestion[]>([])

  const docSubjects = useMemo(() => qbank.getGradeSubjects(docGrade), [qbank, docGrade])

  const handleDocFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setNotice(null)
    setErrorBanner(null)
    setDocSummary(null)
    setDocWarnings([])
    setDocDrafts([])

    if (file.size > 8 * 1024 * 1024) {
      setErrorBanner('Document exceeds the 8 MB upload limit.')
      return
    }

    setDocLoading(true)
    try {
      const mimeType = file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'text/plain')
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => {
          const str = typeof reader.result === 'string' ? reader.result : ''
          const comma = str.indexOf(',')
          resolve(comma >= 0 ? str.slice(comma + 1) : str)
        }
        reader.onerror = () => reject(new Error('Could not read uploaded document.'))
        reader.readAsDataURL(file)
      })

      const curr = qbank.curricula.find((c) => c.id === docCurrId)
      const resp = await fetch('/api/ai/extract-document', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: file.name,
          mimeType,
          base64Data,
          grade: docGrade,
          curriculum: curr?.name ?? 'CBSE',
          subject: docSubject,
        }),
      })
      const payload = (await resp.json()) as {
        documentSummary?: string
        warnings?: string[]
        questions?: Record<string, unknown>[]
        error?: string
      }
      if (!resp.ok) {
        setErrorBanner(payload.error || `Document extraction failed (HTTP ${resp.status}).`)
        return
      }
      setDocSummary(payload.documentSummary || `Processed ${file.name}.`)
      setDocWarnings(Array.isArray(payload.warnings) ? payload.warnings : [])
      const extracted = (Array.isArray(payload.questions) ? payload.questions : []).map((raw, idx) =>
        mapAiPayloadToRichQuestion(
          raw,
          {
            grade: docGrade,
            curriculumId: docCurrId,
            syllabusVersion: curr?.syllabusVersion ?? '2026-27',
            subject: docSubject,
            chapter: file.name.replace(/\.[^.]+$/, ''),
            topic: 'Extracted Worksheet',
            subtopic: 'Document Import',
            learningObjective: 'Verify extracted worksheet items before publishing.',
            difficultyLevel: 2,
            sourceTag: `Document Import (${file.name})`,
            aiGenerated: true,
          },
          idx,
        ),
      )
      setDocDrafts(extracted)
      setNotice(`Extracted ${extracted.length} draft question(s) from ${file.name}. Review all verification flags before saving.`)
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to reach /api/ai/extract-document.')
    } finally {
      setDocLoading(false)
    }
  }

  const handleSaveDocDraft = (index: number, targetStatus: QuestionStatus) => {
    const q = docDrafts[index]
    if (!q) return
    setErrorBanner(null)
    if (targetStatus === 'published' && q.verificationFlag) {
      setErrorBanner('Resolve and clear the verification flag before publishing this extracted question.')
      return
    }
    const nextQ: RichQuestion = {
      ...q,
      status: targetStatus,
      approvedBy: targetStatus === 'approved' || targetStatus === 'published' ? actorName : undefined,
      approvedAt:
        targetStatus === 'approved' || targetStatus === 'published'
          ? new Date().toISOString()
          : undefined,
    }
    const res = qbank.upsertQuestion(nextQ, `Extracted document question saved as ${targetStatus}`, actorName)
    if (!res.ok) {
      setErrorBanner(res.errors.join(' '))
      return
    }
    setDocDrafts((prev) => prev.filter((_, i) => i !== index))
    setNotice(`Extracted question saved as "${targetStatus.replace('_', ' ')}".`)
  }

  // 6. CURRICULA & SYLLABUS MANAGER STATE
  const [newCurrCode, setNewCurrCode] = useState('')
  const [newCurrName, setNewCurrName] = useState('')
  const [newCurrVersion, setNewCurrVersion] = useState('2026-27')
  const [newCurrDesc, setNewCurrDesc] = useState('')

  const [taxGrade, setTaxGrade] = useState(defaultGrade)
  const [taxCurrId, setTaxCurrId] = useState(defaultCurrId)
  const [taxSubject, setTaxSubject] = useState('')
  const [taxChapter, setTaxChapter] = useState('')
  const [taxTopic, setTaxTopic] = useState('')
  const [taxSubtopic, setTaxSubtopic] = useState('')
  const [taxObjective, setTaxObjective] = useState('')

  const handleAddCurriculum = () => {
    if (!newCurrCode.trim() || !newCurrName.trim()) {
      setErrorBanner('Curriculum code and name are required.')
      return
    }
    qbank.addCurriculum({
      code: newCurrCode.trim().toUpperCase(),
      name: newCurrName.trim(),
      syllabusVersion: newCurrVersion.trim() || '2026-27',
      academicYear: '2026–2027',
      description: newCurrDesc.trim() || 'Custom institutional syllabus profile.',
    })
    setNewCurrCode('')
    setNewCurrName('')
    setNewCurrDesc('')
    setErrorBanner(null)
    setNotice('Added new curriculum profile without code changes.')
  }

  const handleAddTaxonomy = () => {
    if (!taxSubject.trim() || !taxChapter.trim() || !taxTopic.trim()) {
      setErrorBanner('Subject, Chapter, and Topic are required to register a syllabus node.')
      return
    }
    qbank.addTaxonomyNode({
      grade: taxGrade,
      curriculumId: taxCurrId,
      subject: taxSubject.trim(),
      chapter: taxChapter.trim(),
      topic: taxTopic.trim(),
      subtopic: taxSubtopic.trim() || 'Core Concept',
      learningObjective: taxObjective.trim() || 'Demonstrate mastery of topic objectives.',
    })
    setTaxSubject('')
    setTaxChapter('')
    setTaxTopic('')
    setTaxSubtopic('')
    setTaxObjective('')
    setErrorBanner(null)
    setNotice(`Registered custom syllabus entry for Grade ${taxGrade}.`)
  }

  const manualValidationIssues = useMemo(() => validateQuestionBeforePublish(draft), [draft])

  return (
    <section className="qb-studio">
      <div className="gm-section-head">
        <div>
          <p className="gm-eyebrow">Grade 1–12 Academic Authoring &amp; Governance</p>
          <h2 className="gm-section-title">SYNAPTYL Question Studio</h2>
        </div>
        <div className="qb-studio-metrics">
          <span>
            <strong>{qbank.questions.length}</strong> Total
          </span>
          <span>
            <strong>{qbank.publishedQuestions.length}</strong> Published
          </span>
          <span>
            <strong>{qbank.pendingReviews.length}</strong> Subjective Queue
          </span>
        </div>
      </div>

      <nav className="qb-subtabs" aria-label="Question Studio Workflows">
        <button
          type="button"
          className={`qb-subtab ${tab === 'bank' ? 'is-active' : ''}`}
          onClick={() => setTab('bank')}
        >
          Bank &amp; Review ({qbank.questions.length})
        </button>
        <button
          type="button"
          className={`qb-subtab ${tab === 'manual' ? 'is-active' : ''}`}
          onClick={() => setTab('manual')}
        >
          Manual Authoring
        </button>
        <button
          type="button"
          className={`qb-subtab ${tab === 'bulk' ? 'is-active' : ''}`}
          onClick={() => setTab('bulk')}
        >
          Bulk CSV / Excel
        </button>
        <button
          type="button"
          className={`qb-subtab ${tab === 'ai' ? 'is-active' : ''}`}
          onClick={() => setTab('ai')}
        >
          AI Draft Generator
        </button>
        <button
          type="button"
          className={`qb-subtab ${tab === 'document' ? 'is-active' : ''}`}
          onClick={() => setTab('document')}
        >
          Document / PDF Import
        </button>
        <button
          type="button"
          className={`qb-subtab ${tab === 'curriculum' ? 'is-active' : ''}`}
          onClick={() => setTab('curriculum')}
        >
          Curricula &amp; Syllabus
        </button>
      </nav>

      {notice && <div className="qb-banner qb-banner-ok" role="status">{notice}</div>}
      {errorBanner && <div className="qb-banner qb-banner-err" role="alert">{errorBanner}</div>}

      {/* ===================== TAB 1: BANK, VERSION HISTORY & SUBJECTIVE REVIEW ===================== */}
      {tab === 'bank' && (
        <div className="qb-stack">
          {/* Subjective Teacher Review Queue */}
          {qbank.pendingReviews.length > 0 && (
            <div className="qb-panel qb-review-queue">
              <div className="qb-panel-head">
                <div>
                  <h3>Subjective Teacher Review Queue ({qbank.pendingReviews.length})</h3>
                  <p className="gm-muted">
                    Short-answer and long-answer submissions are never auto-graded by exact string match. Grade them against the rubric below.
                  </p>
                </div>
              </div>
              <div className="qb-review-list">
                {qbank.pendingReviews.map((att) => {
                  const q = qbank.questions.find((x) => x.id === att.questionId)
                  const marksVal = reviewMarks[att.id] ?? Math.ceil(att.maxMarks * 0.7)
                  const fbVal = reviewFeedback[att.id] ?? ''
                  return (
                    <article key={att.id} className="qb-review-card">
                      <div className="qb-review-meta">
                        <strong>{att.studentName}</strong> · Grade {att.grade} · {att.subject} · {att.topic} · Attempt #{att.attemptNumber}
                      </div>
                      <div className="qb-review-prompt">
                        <MathText text={q?.statement ?? att.questionId} />
                      </div>
                      <div className="qb-review-answer">
                        <span className="qb-label-sm">Student Response:</span>
                        <p>{att.submittedSummary}</p>
                      </div>
                      {q?.modelAnswer && (
                        <div className="qb-review-model">
                          <span className="qb-label-sm">Model Answer &amp; Rubric:</span>
                          <p><MathText text={q.modelAnswer} /></p>
                          {q.rubricPoints && q.rubricPoints.length > 0 && (
                            <ul>
                              {q.rubricPoints.map((pt, i) => (
                                <li key={i}>{pt}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                      <div className="qb-review-actions">
                        <label>
                          Marks (0–{att.maxMarks})
                          <input
                            type="number"
                            min={0}
                            max={att.maxMarks}
                            step={0.5}
                            value={marksVal}
                            onChange={(e) =>
                              setReviewMarks((prev) => ({ ...prev, [att.id]: Number(e.target.value) }))
                            }
                          />
                        </label>
                        <label className="qb-grow">
                          Teacher Feedback
                          <input
                            type="text"
                            value={fbVal}
                            onChange={(e) =>
                              setReviewFeedback((prev) => ({ ...prev, [att.id]: e.target.value }))
                            }
                            placeholder="Clear reasoning! Remember to state units in the final line."
                          />
                        </label>
                        <button
                          type="button"
                          className="gm-btn gm-btn-primary"
                          onClick={() => {
                            qbank.gradeSubjectiveAttempt(att.id, marksVal, fbVal)
                            setNotice(`Graded ${att.studentName}'s response (${marksVal}/${att.maxMarks}).`)
                          }}
                        >
                          Submit Grade
                        </button>
                      </div>
                    </article>
                  )
                })}
              </div>
            </div>
          )}

          {/* Filters */}
          <div className="qb-panel">
            <div className="qb-filter-bar">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search statement, topic, chapter, or tag..."
                aria-label="Search Question Bank"
              />
              <select
                value={filterGrade}
                onChange={(e) => setFilterGrade(e.target.value === 'all' ? 'all' : Number(e.target.value))}
                aria-label="Filter by grade"
              >
                <option value="all">All Grades (1–12)</option>
                {GRADES.map((g) => (
                  <option key={g} value={g}>
                    Grade {g}
                  </option>
                ))}
              </select>
              <select
                value={filterSubject}
                onChange={(e) => setFilterSubject(e.target.value)}
                aria-label="Filter by subject"
              >
                <option value="all">All Subjects</option>
                {allBankSubjects.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <select
                value={filterFormat}
                onChange={(e) => setFilterFormat(e.target.value as QuestionFormat | 'all')}
                aria-label="Filter by format"
              >
                <option value="all">All 20 Formats</option>
                {ALL_FORMATS.map((f) => (
                  <option key={f} value={f}>
                    {QUESTION_FORMAT_META[f].shortLabel}
                  </option>
                ))}
              </select>
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value as QuestionStatus | 'all')}
                aria-label="Filter by status"
              >
                <option value="all">All Statuses</option>
                <option value="draft">Draft</option>
                <option value="under_review">Under Review</option>
                <option value="approved">Approved</option>
                <option value="published">Published</option>
                <option value="archived">Archived</option>
              </select>
            </div>

            <p className="gm-muted qb-count-line">
              Showing <strong>{filteredQuestions.length}</strong> of {qbank.questions.length} questions. Only <strong>Published</strong> items appear in student daily practice and assignments.
            </p>

            <div className="qb-bank-list">
              {filteredQuestions.map((q) => {
                const curr = qbank.curricula.find((c) => c.id === q.curriculumId)
                return (
                  <article key={q.id} className="qb-bank-row">
                    <div className="qb-bank-row-top">
                      <div className="qb-bank-meta">
                        <span className={`qb-status-tag is-${q.status}`}>
                          {q.status.replace('_', ' ')}
                        </span>
                        <span>Grade {q.grade}</span>
                        <span>{curr?.code ?? q.curriculumId} ({q.syllabusVersion})</span>
                        <span>{q.subject}</span>
                        <span>{QUESTION_FORMAT_META[q.questionFormat].shortLabel}</span>
                        <span>{DIFFICULTY_LABELS[q.difficultyLevel]}</span>
                        <span>{q.marks}m</span>
                        {q.aiGenerated && <span className="qb-ai-tag">AI Assisted</span>}
                      </div>
                      <div className="qb-bank-actions">
                        <button
                          type="button"
                          className="gm-btn gm-btn-ghost qb-btn-sm"
                          onClick={() => handleLoadIntoManualEditor(q)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="gm-btn gm-btn-ghost qb-btn-sm"
                          onClick={() => setHistoryQuestionId(q.id)}
                        >
                          History ({q.versionHistory.length || 1})
                        </button>
                        {q.status === 'draft' && (
                          <button
                            type="button"
                            className="gm-btn gm-btn-ghost qb-btn-sm"
                            onClick={() => {
                              const r = qbank.transitionQuestionStatus(q.id, 'under_review', actorName)
                              if (!r.ok) setErrorBanner(r.errors.join(' '))
                              else setNotice('Moved question to Under Review.')
                            }}
                          >
                            Submit Review
                          </button>
                        )}
                        {(q.status === 'draft' || q.status === 'under_review') && (
                          <button
                            type="button"
                            className="gm-btn gm-btn-ghost qb-btn-sm"
                            onClick={() => {
                              const r = qbank.transitionQuestionStatus(q.id, 'approved', actorName)
                              if (!r.ok) setErrorBanner(r.errors.join(' '))
                              else setNotice('Question approved.')
                            }}
                          >
                            Approve
                          </button>
                        )}
                        {q.status !== 'published' && (
                          <button
                            type="button"
                            className="gm-btn gm-btn-primary qb-btn-sm"
                            onClick={() => {
                              const r = qbank.transitionQuestionStatus(q.id, 'published', actorName)
                              if (!r.ok) setErrorBanner(r.errors.join(' '))
                              else setNotice('Question approved & published to student practice.')
                            }}
                          >
                            Publish
                          </button>
                        )}
                        {q.status !== 'archived' && (
                          <button
                            type="button"
                            className="gm-btn gm-btn-ghost qb-btn-sm"
                            onClick={() => {
                              qbank.transitionQuestionStatus(q.id, 'archived', actorName)
                              setNotice('Question archived.')
                            }}
                          >
                            Archive
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="qb-bank-statement">
                      <MathText text={q.statement} />
                    </div>
                    <div className="qb-bank-sub">
                      <span>{q.chapter} › {q.topic}{q.subtopic ? ` › ${q.subtopic}` : ''}</span>
                      <span>Objective: {q.learningObjective}</span>
                    </div>
                  </article>
                )
              })}
              {filteredQuestions.length === 0 && (
                <p className="gm-muted">No questions match your current filters.</p>
              )}
            </div>
          </div>

          {inspectedHistoryQuestion && (
            <div className="qb-panel qb-history-panel">
              <div className="qb-panel-head">
                <h3>Version History — {inspectedHistoryQuestion.id}</h3>
                <button
                  type="button"
                  className="gm-btn gm-btn-ghost qb-btn-sm"
                  onClick={() => setHistoryQuestionId(null)}
                >
                  Close
                </button>
              </div>
              <ol className="qb-history-list">
                {inspectedHistoryQuestion.versionHistory.map((v) => (
                  <li key={v.version}>
                    <strong>v{v.version}</strong> · <span>{v.status.replace('_', ' ')}</span> · {v.author} ·{' '}
                    <time>{new Date(v.updatedAt).toLocaleString()}</time> — {v.summary}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}

      {/* ===================== TAB 2: MANUAL AUTHORING (ALL 20 FORMATS + LATEX) ===================== */}
      {tab === 'manual' && (
        <div className="qb-manual-grid">
          <div className="qb-panel">
            <div className="qb-panel-head">
              <h3>Create / Edit Structured Question</h3>
              <button
                type="button"
                className="gm-btn gm-btn-ghost qb-btn-sm"
                onClick={() => setShowLivePreview((p) => !p)}
              >
                {showLivePreview ? 'Hide Preview' : 'Show Live Preview'}
              </button>
            </div>

            <div className="qb-form-grid">
              <label>
                Grade (1–12)
                <select
                  value={draft.grade}
                  onChange={(e) => {
                    const nextG = Number(e.target.value)
                    const nextSubs = qbank.getGradeSubjects(nextG)
                    updateDraft({ grade: nextG, subject: nextSubs[0] ?? 'Mathematics' })
                  }}
                >
                  {GRADES.map((g) => (
                    <option key={g} value={g}>
                      Grade {g}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Curriculum Profile
                <select
                  value={draft.curriculumId}
                  onChange={(e) => updateDraft({ curriculumId: e.target.value })}
                >
                  {qbank.curricula.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.syllabusVersion})
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Subject
                <select
                  value={draft.subject}
                  onChange={(e) => updateDraft({ subject: e.target.value })}
                >
                  {draftSubjects.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Question Format (20 Supported)
                <select
                  value={draft.questionFormat}
                  onChange={(e) => updateDraft({ questionFormat: e.target.value as QuestionFormat })}
                >
                  {ALL_FORMATS.map((f) => (
                    <option key={f} value={f}>
                      {QUESTION_FORMAT_META[f].label}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Chapter
                <input
                  type="text"
                  value={draft.chapter}
                  onChange={(e) => updateDraft({ chapter: e.target.value })}
                  placeholder="e.g. Quadratic Equations"
                />
              </label>

              <label>
                Topic
                <input
                  type="text"
                  value={draft.topic}
                  onChange={(e) => updateDraft({ topic: e.target.value })}
                  placeholder="e.g. Discriminant & Roots"
                />
              </label>

              <label>
                Subtopic
                <input
                  type="text"
                  value={draft.subtopic}
                  onChange={(e) => updateDraft({ subtopic: e.target.value })}
                  placeholder="e.g. Nature of Real Roots"
                />
              </label>

              <label>
                Difficulty (L1–L5)
                <select
                  value={draft.difficultyLevel}
                  onChange={(e) => updateDraft({ difficultyLevel: Number(e.target.value) as DifficultyLevel })}
                >
                  {([1, 2, 3, 4, 5] as DifficultyLevel[]).map((d) => (
                    <option key={d} value={d}>
                      {DIFFICULTY_LABELS[d]}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Cognitive Skill (Bloom&apos;s)
                <select
                  value={draft.bloomLevel}
                  onChange={(e) => updateDraft({ bloomLevel: e.target.value as BloomLevel })}
                >
                  {(Object.keys(BLOOM_LABELS) as BloomLevel[]).map((b) => (
                    <option key={b} value={b}>
                      {BLOOM_LABELS[b]}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Marks
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={draft.marks}
                  onChange={(e) => updateDraft({ marks: Number(e.target.value) || 1 })}
                />
              </label>

              <label>
                Est. Solving Time (sec)
                <input
                  type="number"
                  min={15}
                  max={1800}
                  value={draft.estimatedSeconds}
                  onChange={(e) => updateDraft({ estimatedSeconds: Number(e.target.value) || 45 })}
                />
              </label>

              <label>
                Tags (comma separated)
                <input
                  type="text"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="board-exam, algebra, cbse"
                />
              </label>
            </div>

            <label className="qb-full-field">
              Learning Objective
              <input
                type="text"
                value={draft.learningObjective}
                onChange={(e) => updateDraft({ learningObjective: e.target.value })}
                placeholder="State what skill the student demonstrates by solving this question"
              />
            </label>

            {draft.grade >= 11 && (
              <label className="qb-checkbox-line">
                <input
                  type="checkbox"
                  checked={Boolean(draft.isCompetitiveCategory)}
                  onChange={(e) => updateDraft({ isCompetitiveCategory: e.target.checked })}
                />
                <span>Tag as Competitive Foundation (JEE / NEET / CUET / Olympiad optional category)</span>
              </label>
            )}

            <label className="qb-full-field">
              Question Statement (supports LaTeX math: <code>$x^2 + 3x - 4 = 0$</code> or <code>$$\frac&#123;a&#125;&#123;b&#125;$$</code>)
              <textarea
                rows={3}
                value={draft.statement}
                onChange={(e) => updateDraft({ statement: e.target.value })}
                placeholder="Enter the question prompt. Wrap math expressions in $...$ for exact KaTeX rendering."
              />
            </label>

            {/* Format-specific editors */}
            {(draft.questionFormat === 'passage_based' || draft.questionFormat === 'case_study') && (
              <div className="qb-format-box">
                <label className="qb-full-field">
                  Passage / Case-Study Title
                  <input
                    type="text"
                    value={draft.passageTitle ?? ''}
                    onChange={(e) => updateDraft({ passageTitle: e.target.value })}
                  />
                </label>
                <label className="qb-full-field">
                  Passage / Case-Study Context
                  <textarea
                    rows={3}
                    value={draft.passageText ?? ''}
                    onChange={(e) => updateDraft({ passageText: e.target.value })}
                  />
                </label>
              </div>
            )}

            {draft.questionFormat === 'assertion_reason' && (
              <div className="qb-format-box">
                <label className="qb-full-field">
                  Assertion (A)
                  <input
                    type="text"
                    value={draft.assertionText ?? ''}
                    onChange={(e) => updateDraft({ assertionText: e.target.value })}
                  />
                </label>
                <label className="qb-full-field">
                  Reason (R)
                  <input
                    type="text"
                    value={draft.reasonText ?? ''}
                    onChange={(e) => updateDraft({ reasonText: e.target.value })}
                  />
                </label>
              </div>
            )}

            {draft.questionFormat === 'statement_based' && (
              <div className="qb-format-box">
                <label className="qb-full-field">
                  Statement I
                  <input
                    type="text"
                    value={draft.statementOne ?? ''}
                    onChange={(e) => updateDraft({ statementOne: e.target.value })}
                  />
                </label>
                <label className="qb-full-field">
                  Statement II
                  <input
                    type="text"
                    value={draft.statementTwo ?? ''}
                    onChange={(e) => updateDraft({ statementTwo: e.target.value })}
                  />
                </label>
              </div>
            )}

            {draft.questionFormat === 'audio_language' && (
              <div className="qb-format-box">
                <label className="qb-full-field">
                  Spoken Audio Script (read aloud via browser speech engine)
                  <textarea
                    rows={2}
                    value={draft.audioTranscript ?? ''}
                    onChange={(e) => updateDraft({ audioTranscript: e.target.value })}
                    placeholder="Enter the sentence or dialogue students will listen to."
                  />
                </label>
              </div>
            )}

            {(draft.questionFormat === 'identify_image' || draft.questionFormat === 'diagram_based') && (
              <div className="qb-format-box">
                <label className="qb-full-field">
                  Upload Diagram / Image (PNG, JPEG, WebP, SVG — max 1.5 MB)
                  <input type="file" accept="image/*" onChange={handleImageUpload} />
                </label>
                <label className="qb-full-field">
                  Or use built-in academic SVG diagram
                  <select
                    value={draft.svgDiagramType ?? ''}
                    onChange={(e) =>
                      updateDraft({
                        svgDiagramType: (e.target.value || undefined) as RichQuestion['svgDiagramType'],
                      })
                    }
                  >
                    <option value="">None / Uploaded Image</option>
                    <option value="counting_apples">Primary Visual Counting</option>
                    <option value="fraction_circle">Fraction Circle (3/8)</option>
                    <option value="right_triangle">Right Triangle (Pythagoras)</option>
                    <option value="electric_circuit">Series Electric Circuit</option>
                    <option value="plant_cell">Plant Cell Diagram</option>
                    <option value="coordinate_parabola">Coordinate Parabola</option>
                  </select>
                </label>
              </div>
            )}

            {(draft.questionFormat === 'single_mcq' ||
              draft.questionFormat === 'multi_mcq' ||
              draft.questionFormat === 'identify_image' ||
              draft.questionFormat === 'diagram_based' ||
              draft.questionFormat === 'table_based' ||
              draft.questionFormat === 'graph_interpretation' ||
              draft.questionFormat === 'passage_based' ||
              draft.questionFormat === 'case_study' ||
              draft.questionFormat === 'assertion_reason' ||
              draft.questionFormat === 'statement_based' ||
              draft.questionFormat === 'audio_language') && (
              <div className="qb-format-box">
                <span className="qb-label-sm">Answer Options (LaTeX supported)</span>
                <div className="qb-options-editor">
                  {(draft.options ?? ['', '', '', '']).map((opt, idx) => (
                    <div key={idx} className="qb-opt-edit-row">
                      {draft.questionFormat === 'multi_mcq' ? (
                        <input
                          type="checkbox"
                          checked={(draft.correctOptionIndices ?? []).includes(idx)}
                          onChange={(e) => {
                            const curr = new Set(draft.correctOptionIndices ?? [])
                            if (e.target.checked) curr.add(idx)
                            else curr.delete(idx)
                            updateDraft({ correctOptionIndices: Array.from(curr).sort((a, b) => a - b) })
                          }}
                          aria-label={`Mark option ${String.fromCharCode(65 + idx)} correct`}
                        />
                      ) : (
                        <input
                          type="radio"
                          name="manual-correct-opt"
                          checked={draft.correctOptionIndex === idx}
                          onChange={() => updateDraft({ correctOptionIndex: idx })}
                          aria-label={`Mark option ${String.fromCharCode(65 + idx)} correct`}
                        />
                      )}
                      <span className="qb-opt-letter">{String.fromCharCode(65 + idx)}</span>
                      <input
                        type="text"
                        value={opt}
                        onChange={(e) => {
                          const next = [...(draft.options ?? ['', '', '', ''])]
                          next[idx] = e.target.value
                          updateDraft({ options: next })
                        }}
                        placeholder={`Option ${String.fromCharCode(65 + idx)}`}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {draft.questionFormat === 'true_false' && (
              <div className="qb-format-box">
                <label>
                  Correct Answer
                  <select
                    value={draft.trueFalseAnswer ? 'true' : 'false'}
                    onChange={(e) => updateDraft({ trueFalseAnswer: e.target.value === 'true' })}
                  >
                    <option value="true">True</option>
                    <option value="false">False</option>
                  </select>
                </label>
              </div>
            )}

            {(draft.questionFormat === 'numerical' ||
              draft.questionFormat === 'interactive_math' ||
              draft.questionFormat === 'fill_blanks') && (
              <div className="qb-format-box">
                <label className="qb-full-field">
                  Accepted Answer(s) (separate equivalent values with <code>|</code> — fractions like <code>3/4</code> automatically match <code>0.75</code>)
                  <input
                    type="text"
                    value={(draft.acceptedAnswers ?? ['']).join(' | ')}
                    onChange={(e) =>
                      updateDraft({
                        acceptedAnswers: e.target.value
                          .split('|')
                          .map((x) => x.trim())
                          .filter(Boolean),
                      })
                    }
                    placeholder="e.g. 3/4 | 0.75"
                  />
                </label>
                {(draft.questionFormat === 'numerical' || draft.questionFormat === 'interactive_math') && (
                  <label className="qb-full-field">
                    Expected Unit (optional, e.g. m/s, cm², Pa)
                    <input
                      type="text"
                      value={draft.expectedUnit ?? ''}
                      onChange={(e) => updateDraft({ expectedUnit: e.target.value })}
                    />
                  </label>
                )}
              </div>
            )}

            {(draft.questionFormat === 'short_answer' || draft.questionFormat === 'long_answer') && (
              <div className="qb-format-box">
                <p className="gm-muted">
                  Subjective responses route automatically to the Teacher Review Queue.
                </p>
                <label className="qb-full-field">
                  Model Answer
                  <textarea
                    rows={3}
                    value={draft.modelAnswer ?? ''}
                    onChange={(e) => updateDraft({ modelAnswer: e.target.value })}
                  />
                </label>
                <label className="qb-full-field">
                  Rubric Marking Points (one per line)
                  <textarea
                    rows={3}
                    value={(draft.rubricPoints ?? []).join('\n')}
                    onChange={(e) =>
                      updateDraft({
                        rubricPoints: e.target.value
                          .split('\n')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                  />
                </label>
              </div>
            )}

            {draft.questionFormat === 'match_following' && (
              <div className="qb-format-box">
                <span className="qb-label-sm">Matching Pairs (Column A → Column B)</span>
                {(draft.matchPairs ?? []).map((p, idx) => (
                  <div key={idx} className="qb-pair-edit-row">
                    <input
                      type="text"
                      value={p.left}
                      placeholder={`Left item ${idx + 1}`}
                      onChange={(e) => {
                        const next = [...(draft.matchPairs ?? [])]
                        next[idx] = { ...p, left: e.target.value }
                        updateDraft({ matchPairs: next })
                      }}
                    />
                    <span>→</span>
                    <input
                      type="text"
                      value={p.right}
                      placeholder={`Right match ${idx + 1}`}
                      onChange={(e) => {
                        const next = [...(draft.matchPairs ?? [])]
                        next[idx] = { ...p, right: e.target.value }
                        updateDraft({ matchPairs: next })
                      }}
                    />
                  </div>
                ))}
                <button
                  type="button"
                  className="gm-btn gm-btn-ghost qb-btn-sm"
                  onClick={() =>
                    updateDraft({ matchPairs: [...(draft.matchPairs ?? []), { left: '', right: '' }] })
                  }
                >
                  + Add Pair
                </button>
              </div>
            )}

            {draft.questionFormat === 'arrange_order' && (
              <div className="qb-format-box">
                <label className="qb-full-field">
                  Items in CORRECT sequence (one per line — shuffled automatically for learners)
                  <textarea
                    rows={4}
                    value={(draft.orderItems ?? []).join('\n')}
                    onChange={(e) =>
                      updateDraft({
                        orderItems: e.target.value.split('\n').map((s) => s.trim()),
                      })
                    }
                  />
                </label>
              </div>
            )}

            <div className="qb-form-grid">
              <label>
                Hint (optional)
                <input
                  type="text"
                  value={draft.hint ?? ''}
                  onChange={(e) => updateDraft({ hint: e.target.value })}
                  placeholder="Step-by-step nudge without giving away the answer"
                />
              </label>
              <label>
                Detailed Explanation
                <input
                  type="text"
                  value={draft.explanation}
                  onChange={(e) => updateDraft({ explanation: e.target.value })}
                  placeholder="Clear solution shown after submission"
                />
              </label>
            </div>

            {manualValidationIssues.length > 0 && (
              <div className="qb-validator-box">
                <strong>Pre-Publish Validator Checklist:</strong>
                <ul>
                  {manualValidationIssues.map((iss, i) => (
                    <li key={i}>{iss}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="qb-studio-cta-row">
              <button
                type="button"
                className="gm-btn gm-btn-ghost"
                onClick={() => handleSaveManual('draft')}
              >
                Save Draft
              </button>
              <button
                type="button"
                className="gm-btn gm-btn-ghost"
                onClick={() => handleSaveManual('under_review')}
              >
                Submit for Review
              </button>
              <button
                type="button"
                className="gm-btn gm-btn-primary"
                onClick={() => handleSaveManual('published')}
              >
                Approve &amp; Publish
              </button>
            </div>
          </div>

          {showLivePreview && (
            <div className="qb-preview-pane">
              <p className="gm-eyebrow">Live Student View Preview (Grade {draft.grade})</p>
              <QuestionRenderer
                question={{
                  ...draft,
                  statement: draft.statement || 'Type a question statement to preview LaTeX and format layout...',
                }}
                readOnlyPreview={true}
                onEvaluate={(sub) => evaluateRichAnswer(draft, sub)}
              />
            </div>
          )}
        </div>
      )}

      {/* ===================== TAB 3: BULK CSV / EXCEL VALIDATOR ===================== */}
      {tab === 'bulk' && (
        <div className="qb-panel qb-stack">
          <div className="qb-panel-head">
            <div>
              <h3>Bulk CSV / Excel Question Uploader</h3>
              <p className="gm-muted">
                Every row is validated for duplicates, missing answers, and format errors before entering the Question Bank. Fix errors inline below.
              </p>
            </div>
            <button type="button" className="gm-btn gm-btn-ghost" onClick={downloadCsvTemplate}>
              Download CSV Template
            </button>
          </div>

          <div className="qb-upload-strip">
            <input
              type="file"
              accept=".csv,.tsv,.xlsx"
              onChange={handleBulkFileChange}
              aria-label="Upload CSV or Excel question sheet"
            />
            <label>
              Import Valid Rows As
              <select
                value={bulkTargetStatus}
                onChange={(e) => setBulkTargetStatus(e.target.value as QuestionStatus)}
              >
                <option value="draft">Draft</option>
                <option value="under_review">Under Review</option>
                <option value="approved">Approved</option>
                <option value="published">Published (Validated Only)</option>
              </select>
            </label>
          </div>

          {bulkReport && (
            <>
              <div className="qb-report-grid">
                <div className="qb-metric-tile">
                  <span>Detected</span>
                  <strong>{bulkReport.totalDetected}</strong>
                </div>
                <div className="qb-metric-tile is-good">
                  <span>Valid</span>
                  <strong>{bulkReport.validCount}</strong>
                </div>
                <div className="qb-metric-tile is-bad">
                  <span>Invalid</span>
                  <strong>{bulkReport.invalidCount}</strong>
                </div>
                <div className="qb-metric-tile">
                  <span>Duplicates</span>
                  <strong>{bulkReport.duplicateCount}</strong>
                </div>
                <div className="qb-metric-tile">
                  <span>Missing Answer</span>
                  <strong>{bulkReport.missingAnswerCount}</strong>
                </div>
                <div className="qb-metric-tile">
                  <span>Format Errors</span>
                  <strong>{bulkReport.formatErrorCount}</strong>
                </div>
              </div>

              <div className="qb-table-scroll">
                <table className="qb-bulk-table">
                  <thead>
                    <tr>
                      <th>Row</th>
                      <th>Status</th>
                      <th>Grade</th>
                      <th>Subject</th>
                      <th>Format</th>
                      <th>Question Statement</th>
                      <th>Correct Answer</th>
                      <th>Validation Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bulkReport.rows.map((row) => (
                      <tr key={row.rowNumber} className={row.isValid ? 'is-row-ok' : 'is-row-err'}>
                        <td>#{row.rowNumber}</td>
                        <td>{row.isValid ? 'Valid' : 'Needs Fix'}</td>
                        <td>
                          <input
                            type="number"
                            min={1}
                            max={12}
                            value={row.grade}
                            onChange={(e) =>
                              updateBulkRowField(row.rowNumber, { grade: Number(e.target.value) || 6 })
                            }
                            className="qb-cell-sm"
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            value={row.subject}
                            onChange={(e) => updateBulkRowField(row.rowNumber, { subject: e.target.value })}
                          />
                        </td>
                        <td>
                          <select
                            value={row.questionFormat}
                            onChange={(e) =>
                              updateBulkRowField(row.rowNumber, {
                                questionFormat: e.target.value as QuestionFormat,
                              })
                            }
                          >
                            {ALL_FORMATS.map((f) => (
                              <option key={f} value={f}>
                                {QUESTION_FORMAT_META[f].shortLabel}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input
                            type="text"
                            value={row.statement}
                            onChange={(e) => updateBulkRowField(row.rowNumber, { statement: e.target.value })}
                            className="qb-cell-wide"
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            value={row.correctAnswer}
                            onChange={(e) =>
                              updateBulkRowField(row.rowNumber, { correctAnswer: e.target.value })
                            }
                          />
                        </td>
                        <td className="qb-err-cell">
                          {row.errors.length === 0 ? 'Ready to import' : row.errors.join(' ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="qb-studio-cta-row">
                <button
                  type="button"
                  className="gm-btn gm-btn-primary"
                  disabled={bulkReport.validCount === 0}
                  onClick={handleCommitValidBulkRows}
                >
                  Import {bulkReport.validCount} Valid Question(s) into Bank
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* ===================== TAB 4: AI QUESTION GENERATOR (DRAFTS ONLY) ===================== */}
      {tab === 'ai' && (
        <div className="qb-stack">
          <div className="qb-panel">
            <h3>AI-Assisted Draft Question Generator</h3>
            <p className="gm-muted">
              Generated questions always start as <strong>Drafts</strong>. Teachers must verify accuracy, edit if needed, and explicitly approve before students can see them.
            </p>

            <div className="qb-form-grid">
              <label>
                Grade (1–12)
                <select
                  value={aiGrade}
                  onChange={(e) => {
                    const g = Number(e.target.value)
                    setAiGrade(g)
                    setAiSubject(qbank.getGradeSubjects(g)[0] ?? 'Mathematics')
                  }}
                >
                  {GRADES.map((g) => (
                    <option key={g} value={g}>
                      Grade {g}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Curriculum
                <select value={aiCurrId} onChange={(e) => setAiCurrId(e.target.value)}>
                  {qbank.curricula.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.syllabusVersion})
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Subject
                <select value={aiSubject} onChange={(e) => setAiSubject(e.target.value)}>
                  {aiSubjects.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Question Format
                <select
                  value={aiFormat}
                  onChange={(e) => setAiFormat(e.target.value as QuestionFormat)}
                >
                  {ALL_FORMATS.map((f) => (
                    <option key={f} value={f}>
                      {QUESTION_FORMAT_META[f].label}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Chapter
                <input
                  type="text"
                  value={aiChapter}
                  onChange={(e) => setAiChapter(e.target.value)}
                  placeholder="e.g. Fractions & Decimals"
                />
              </label>

              <label>
                Topic
                <input
                  type="text"
                  value={aiTopic}
                  onChange={(e) => setAiTopic(e.target.value)}
                  placeholder="e.g. Equivalent Fractions"
                />
              </label>

              <label>
                Subtopic (optional)
                <input
                  type="text"
                  value={aiSubtopic}
                  onChange={(e) => setAiSubtopic(e.target.value)}
                />
              </label>

              <label>
                Difficulty (L1–L5)
                <select
                  value={aiDiff}
                  onChange={(e) => setAiDiff(Number(e.target.value) as DifficultyLevel)}
                >
                  {([1, 2, 3, 4, 5] as DifficultyLevel[]).map((d) => (
                    <option key={d} value={d}>
                      {DIFFICULTY_LABELS[d]}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Count (1–10)
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={aiCount}
                  onChange={(e) => setAiCount(Math.max(1, Math.min(10, Number(e.target.value) || 3)))}
                />
              </label>

              <label>
                Language
                <input
                  type="text"
                  value={aiLanguage}
                  onChange={(e) => setAiLanguage(e.target.value)}
                />
              </label>
            </div>

            <label className="qb-full-field">
              Learning Objective (optional)
              <input
                type="text"
                value={aiObjective}
                onChange={(e) => setAiObjective(e.target.value)}
                placeholder="e.g. Solve real-world ratio and proportion problems"
              />
            </label>

            <label className="qb-checkbox-line">
              <input
                type="checkbox"
                checked={aiIncludeExplanation}
                onChange={(e) => setAiIncludeExplanation(e.target.checked)}
              />
              <span>Generate worked step-by-step explanations and hints</span>
            </label>

            <div className="qb-studio-cta-row">
              <button
                type="button"
                className="gm-btn gm-btn-primary"
                disabled={aiLoading}
                onClick={handleGenerateAi}
              >
                {aiLoading ? 'Generating Drafts via Server AI...' : 'Generate Draft Questions'}
              </button>
            </div>
          </div>

          {aiDrafts.length > 0 && (
            <div className="qb-stack">
              {aiDrafts.map((item, idx) => (
                <article key={item.question.id} className="qb-panel qb-draft-card">
                  <div className="qb-bank-row-top">
                    <div className="qb-bank-meta">
                      <span className="qb-status-tag is-draft">AI Draft #{idx + 1}</span>
                      <span>Grade {item.question.grade}</span>
                      <span>{item.question.subject}</span>
                      <span>{QUESTION_FORMAT_META[item.question.questionFormat].shortLabel}</span>
                      <span>{DIFFICULTY_LABELS[item.question.difficultyLevel]}</span>
                    </div>
                  </div>

                  <label className="qb-full-field">
                    Statement (editable before approval)
                    <textarea
                      rows={2}
                      value={item.question.statement}
                      onChange={(e) =>
                        setAiDrafts((prev) =>
                          prev.map((d, i) =>
                            i === idx
                              ? { ...d, question: { ...d.question, statement: e.target.value } }
                              : d,
                          ),
                        )
                      }
                    />
                  </label>

                  <div className="qb-draft-preview-inline">
                    <span className="qb-label-sm">Rendered Math Preview:</span>
                    <MathText text={item.question.statement} />
                  </div>

                  {item.question.options && item.question.options.length > 0 && (
                    <div className="qb-draft-options">
                      {item.question.options.map((o, oi) => (
                        <div key={oi} className={item.question.correctOptionIndex === oi ? 'is-correct-opt' : ''}>
                          <strong>{String.fromCharCode(65 + oi)}.</strong> <MathText text={o} />
                          {item.question.correctOptionIndex === oi && ' (Answer Key)'}
                        </div>
                      ))}
                    </div>
                  )}

                  {item.question.acceptedAnswers && item.question.acceptedAnswers.length > 0 && (
                    <p className="qb-draft-ans">
                      <strong>Accepted Answer(s):</strong> {item.question.acceptedAnswers.join(' | ')}
                      {item.question.expectedUnit ? ` (${item.question.expectedUnit})` : ''}
                    </p>
                  )}

                  {item.question.modelAnswer && (
                    <p className="qb-draft-ans">
                      <strong>Model Answer:</strong> <MathText text={item.question.modelAnswer} />
                    </p>
                  )}

                  <label className="qb-full-field">
                    Explanation (editable)
                    <textarea
                      rows={2}
                      value={item.question.explanation}
                      onChange={(e) =>
                        setAiDrafts((prev) =>
                          prev.map((d, i) =>
                            i === idx
                              ? { ...d, question: { ...d.question, explanation: e.target.value } }
                              : d,
                          ),
                        )
                      }
                    />
                  </label>

                  <div className="qb-regen-row">
                    <input
                      type="text"
                      value={item.regenFeedback}
                      onChange={(e) =>
                        setAiDrafts((prev) =>
                          prev.map((d, i) => (i === idx ? { ...d, regenFeedback: e.target.value } : d)),
                        )
                      }
                      placeholder="Optional note for regenerating this question (e.g. make numbers simpler)..."
                    />
                    <button
                      type="button"
                      className="gm-btn gm-btn-ghost qb-btn-sm"
                      disabled={item.regenerating}
                      onClick={() => handleRegenerateSingleAi(idx)}
                    >
                      {item.regenerating ? 'Regenerating...' : 'Regenerate Question'}
                    </button>
                  </div>

                  <label className="qb-checkbox-line">
                    <input
                      type="checkbox"
                      checked={item.verified}
                      onChange={(e) =>
                        setAiDrafts((prev) =>
                          prev.map((d, i) => (i === idx ? { ...d, verified: e.target.checked } : d)),
                        )
                      }
                    />
                    <span>Teacher verified answer accuracy, grade alignment, and explanation</span>
                  </label>

                  <div className="qb-studio-cta-row">
                    <button
                      type="button"
                      className="gm-btn gm-btn-ghost qb-btn-sm"
                      onClick={() => handleCommitAiDraft(idx, 'draft')}
                    >
                      Save as Draft
                    </button>
                    <button
                      type="button"
                      className="gm-btn gm-btn-ghost qb-btn-sm"
                      disabled={!item.verified}
                      onClick={() => handleCommitAiDraft(idx, 'approved')}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className="gm-btn gm-btn-primary qb-btn-sm"
                      disabled={!item.verified}
                      onClick={() => handleCommitAiDraft(idx, 'published')}
                    >
                      Approve &amp; Publish
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ===================== TAB 5: DOCUMENT / PDF / WORKSHEET EXTRACTION ===================== */}
      {tab === 'document' && (
        <div className="qb-stack">
          <div className="qb-panel">
            <h3>Document &amp; Worksheet Extraction (PDF, Text, Scanned Image)</h3>
            <p className="gm-muted">
              Upload a worksheet or question paper (up to 8 MB). Missing answers or unreadable diagrams are flagged explicitly — never guessed — so you can verify before saving.
            </p>
            <div className="qb-form-grid">
              <label>
                Target Grade
                <select
                  value={docGrade}
                  onChange={(e) => {
                    const g = Number(e.target.value)
                    setDocGrade(g)
                    setDocSubject(qbank.getGradeSubjects(g)[0] ?? 'Mathematics')
                  }}
                >
                  {GRADES.map((g) => (
                    <option key={g} value={g}>
                      Grade {g}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Curriculum
                <select value={docCurrId} onChange={(e) => setDocCurrId(e.target.value)}>
                  {qbank.curricula.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.syllabusVersion})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Subject
                <select value={docSubject} onChange={(e) => setDocSubject(e.target.value)}>
                  {docSubjects.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="qb-upload-strip">
              <input
                type="file"
                accept=".pdf,.txt,.md,image/png,image/jpeg,image/webp"
                disabled={docLoading}
                onChange={handleDocFileUpload}
              />
              {docLoading && <span className="gm-muted">Extracting structured questions via server AI...</span>}
            </div>
            {docSummary && <p className="qb-doc-summary">{docSummary}</p>}
            {docWarnings.length > 0 && (
              <div className="qb-validator-box">
                <strong>Extraction Warnings:</strong>
                <ul>
                  {docWarnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {docDrafts.map((q, idx) => (
            <article key={q.id} className="qb-panel qb-draft-card">
              <div className="qb-bank-meta">
                <span className="qb-status-tag is-draft">Extracted #{idx + 1}</span>
                <span>{QUESTION_FORMAT_META[q.questionFormat].shortLabel}</span>
                {q.verificationFlag && <span className="qb-flag-tag">Flag: {q.verificationFlag}</span>}
              </div>
              <label className="qb-full-field">
                Extracted Statement
                <textarea
                  rows={2}
                  value={q.statement}
                  onChange={(e) =>
                    setDocDrafts((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, statement: e.target.value } : item)),
                    )
                  }
                />
              </label>
              <label className="qb-full-field">
                Answer Key / Model Answer
                <input
                  type="text"
                  value={
                    q.options
                      ? String.fromCharCode(65 + (q.correctOptionIndex ?? 0))
                      : q.acceptedAnswers?.join(' | ') ?? q.modelAnswer ?? ''
                  }
                  onChange={(e) => {
                    const val = e.target.value
                    setDocDrafts((prev) =>
                      prev.map((item, i) => {
                        if (i !== idx) return item
                        if (item.options) {
                          const letter = val.trim().toUpperCase()
                          const ci = ['A', 'B', 'C', 'D'].indexOf(letter)
                          return { ...item, correctOptionIndex: ci >= 0 ? ci : item.correctOptionIndex }
                        }
                        if (item.questionFormat === 'short_answer' || item.questionFormat === 'long_answer') {
                          return { ...item, modelAnswer: val }
                        }
                        return { ...item, acceptedAnswers: val.split('|').map((x) => x.trim()).filter(Boolean) }
                      }),
                    )
                  }}
                />
              </label>
              {q.verificationFlag && (
                <button
                  type="button"
                  className="gm-btn gm-btn-ghost qb-btn-sm"
                  onClick={() =>
                    setDocDrafts((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, verificationFlag: undefined } : item)),
                    )
                  }
                >
                  Mark Flag Resolved
                </button>
              )}
              <div className="qb-studio-cta-row">
                <button
                  type="button"
                  className="gm-btn gm-btn-ghost qb-btn-sm"
                  onClick={() => handleSaveDocDraft(idx, 'draft')}
                >
                  Save as Draft
                </button>
                <button
                  type="button"
                  className="gm-btn gm-btn-primary qb-btn-sm"
                  onClick={() => handleSaveDocDraft(idx, 'published')}
                >
                  Approve &amp; Publish
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* ===================== TAB 6: CURRICULA & SYLLABUS MANAGER ===================== */}
      {tab === 'curriculum' && (
        <div className="qb-manual-grid">
          <div className="qb-panel">
            <h3>Curriculum Profiles (No-Code Configuration)</h3>
            <p className="gm-muted">
              Store curriculum board, grade, subject, and syllabus version independently so CBSE, NCERT, ICSE, State Boards, and custom programmes coexist cleanly.
            </p>
            <div className="qb-curr-list">
              {qbank.curricula.map((c) => (
                <div key={c.id} className="qb-curr-item">
                  <strong>
                    {c.name} ({c.code})
                  </strong>
                  <span>Version {c.syllabusVersion} · {c.academicYear}</span>
                  <p className="gm-muted">{c.description}</p>
                </div>
              ))}
            </div>
            <hr className="qb-divider" />
            <h4>Add Curriculum Profile</h4>
            <div className="qb-form-grid">
              <label>
                Code
                <input
                  type="text"
                  value={newCurrCode}
                  onChange={(e) => setNewCurrCode(e.target.value)}
                  placeholder="e.g. IB-PYP"
                />
              </label>
              <label>
                Board / Curriculum Name
                <input
                  type="text"
                  value={newCurrName}
                  onChange={(e) => setNewCurrName(e.target.value)}
                  placeholder="e.g. Maharashtra State Board"
                />
              </label>
              <label>
                Syllabus Version
                <input
                  type="text"
                  value={newCurrVersion}
                  onChange={(e) => setNewCurrVersion(e.target.value)}
                />
              </label>
              <label>
                Description
                <input
                  type="text"
                  value={newCurrDesc}
                  onChange={(e) => setNewCurrDesc(e.target.value)}
                  placeholder="Regional K–12 syllabus alignment"
                />
              </label>
            </div>
            <button type="button" className="gm-btn gm-btn-primary" onClick={handleAddCurriculum}>
              Add Curriculum Profile
            </button>
          </div>

          <div className="qb-panel">
            <h3>Add Subject, Chapter, Topic &amp; Learning Objective</h3>
            <p className="gm-muted">
              Extend any Grade 1–12 subject list or syllabus tree without touching application code.
            </p>
            <div className="qb-form-grid">
              <label>
                Grade (1–12)
                <select value={taxGrade} onChange={(e) => setTaxGrade(Number(e.target.value))}>
                  {GRADES.map((g) => (
                    <option key={g} value={g}>
                      Grade {g}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Curriculum
                <select value={taxCurrId} onChange={(e) => setTaxCurrId(e.target.value)}>
                  {qbank.curricula.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Subject Name
                <input
                  type="text"
                  value={taxSubject}
                  onChange={(e) => setTaxSubject(e.target.value)}
                  placeholder="e.g. Psychology / Robotics / Sanskrit"
                />
              </label>
              <label>
                Chapter
                <input
                  type="text"
                  value={taxChapter}
                  onChange={(e) => setTaxChapter(e.target.value)}
                  placeholder="e.g. Chapter 1: Foundations"
                />
              </label>
              <label>
                Topic
                <input
                  type="text"
                  value={taxTopic}
                  onChange={(e) => setTaxTopic(e.target.value)}
                />
              </label>
              <label>
                Subtopic
                <input
                  type="text"
                  value={taxSubtopic}
                  onChange={(e) => setTaxSubtopic(e.target.value)}
                />
              </label>
            </div>
            <label className="qb-full-field">
              Learning Objective
              <input
                type="text"
                value={taxObjective}
                onChange={(e) => setTaxObjective(e.target.value)}
              />
            </label>
            <button type="button" className="gm-btn gm-btn-primary" onClick={handleAddTaxonomy}>
              Add to Syllabus
            </button>

            {qbank.customTaxonomy.length > 0 && (
              <div className="qb-curr-list" style={{ marginTop: 16 }}>
                <h4>Custom Registered Entries ({qbank.customTaxonomy.length})</h4>
                {qbank.customTaxonomy.map((t) => (
                  <div key={t.id} className="qb-curr-item">
                    <strong>
                      Grade {t.grade} · {t.subject}
                    </strong>
                    <span>
                      {t.chapter} › {t.topic} › {t.subtopic}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
