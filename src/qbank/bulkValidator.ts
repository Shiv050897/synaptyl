import { extractSpreadsheetRows } from '../game/csvImport'
import { validateQuestionBeforePublish } from './evaluator'
import type {
  BloomLevel,
  DifficultyLevel,
  QuestionFormat,
  QuestionStatus,
  RichQuestion,
} from './types'

export interface EditableBulkRow {
  rowNumber: number
  statement: string
  grade: number
  curriculumId: string
  subject: string
  chapter: string
  topic: string
  subtopic: string
  learningObjective: string
  difficultyLevel: DifficultyLevel
  bloomLevel: BloomLevel
  questionFormat: QuestionFormat
  marks: number
  estimatedSeconds: number
  optionA: string
  optionB: string
  optionC: string
  optionD: string
  correctAnswer: string
  expectedUnit: string
  hint: string
  explanation: string
  tags: string
  // Computed validation flags
  isDuplicate: boolean
  isMissingAnswer: boolean
  hasFormatError: boolean
  errors: string[]
  isValid: boolean
}

export interface BulkValidationSummary {
  totalDetected: number
  validCount: number
  invalidCount: number
  duplicateCount: number
  missingAnswerCount: number
  formatErrorCount: number
  rows: EditableBulkRow[]
  fatalError?: string
}

const VALID_FORMATS = new Set<QuestionFormat>([
  'single_mcq',
  'multi_mcq',
  'true_false',
  'fill_blanks',
  'numerical',
  'short_answer',
  'long_answer',
  'match_following',
  'arrange_order',
  'identify_image',
  'diagram_based',
  'table_based',
  'graph_interpretation',
  'passage_based',
  'case_study',
  'assertion_reason',
  'statement_based',
  'drag_drop',
  'interactive_math',
  'audio_language',
])

const VALID_BLOOM = new Set<BloomLevel>([
  'remember',
  'understand',
  'apply',
  'analyze',
  'evaluate',
  'create',
])

function cleanCell(val: string | undefined): string {
  return (val ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim()
}

function normalizePromptKey(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim()
}

function mapFormat(raw: string): { format: QuestionFormat; known: boolean } {
  const s = raw.toLowerCase().replace(/[\s-]+/g, '_')
  if (!s || s === 'mcq' || s === 'single_mcq') return { format: 'single_mcq', known: true }
  if (s === 'multi' || s === 'multiple_select' || s === 'multi_mcq') return { format: 'multi_mcq', known: true }
  if (s === 'tf' || s === 'true_or_false' || s === 'true_false') return { format: 'true_false', known: true }
  if (s === 'fill' || s === 'fill_in_the_blanks' || s === 'fill_blanks') return { format: 'fill_blanks', known: true }
  if (s === 'number' || s === 'numeric' || s === 'numerical') return { format: 'numerical', known: true }
  if (s === 'short' || s === 'written' || s === 'short_answer') return { format: 'short_answer', known: true }
  if (s === 'long' || s === 'essay' || s === 'long_answer') return { format: 'long_answer', known: true }
  if (VALID_FORMATS.has(s as QuestionFormat)) return { format: s as QuestionFormat, known: true }
  return { format: 'single_mcq', known: false }
}

function mapDifficulty(raw: string): DifficultyLevel {
  const s = raw.toLowerCase().trim()
  if (s === '1' || s === 'very easy' || s === 'l1') return 1
  if (s === '2' || s === 'easy' || s === 'beginner' || s === 'l2') return 2
  if (s === '3' || s === 'medium' || s === 'moderate' || s === 'intermediate' || s === 'l3') return 3
  if (s === '4' || s === 'hard' || s === 'difficult' || s === 'l4') return 4
  if (s === '5' || s === 'advanced' || s === 'olympiad' || s === 'l5') return 5
  const n = Number(s)
  if (Number.isInteger(n) && n >= 1 && n <= 5) return n as DifficultyLevel
  return 2
}

export function rowToRichQuestion(
  row: EditableBulkRow,
  authorName: string,
  targetStatus: QuestionStatus,
): RichQuestion {
  const now = new Date().toISOString()
  const opts = [row.optionA, row.optionB, row.optionC, row.optionD].map((x) => x.trim()).filter(Boolean)

  const base: RichQuestion = {
    id: `qb-bulk-${Date.now()}-${row.rowNumber}-${Math.random().toString(36).slice(2, 6)}`,
    statement: row.statement.trim(),
    grade: Math.max(1, Math.min(12, Math.round(row.grade || 6))),
    curriculumId: row.curriculumId || 'curr-cbse',
    syllabusVersion: '2026-27',
    subject: row.subject.trim() || 'Mathematics',
    chapter: row.chapter.trim() || 'General Chapter',
    topic: row.topic.trim() || 'Core Concepts',
    subtopic: row.subtopic.trim() || 'Practice Drill',
    learningObjective: row.learningObjective.trim() || 'Apply chapter concepts accurately.',
    bloomLevel: VALID_BLOOM.has(row.bloomLevel) ? row.bloomLevel : 'apply',
    difficultyLevel: row.difficultyLevel,
    questionFormat: row.questionFormat,
    marks: Math.max(1, Math.min(20, Number(row.marks) || 1)),
    estimatedSeconds: Math.max(15, Math.min(1800, Number(row.estimatedSeconds) || 45)),
    explanation: row.explanation.trim() || 'Review the textbook concept and worked steps.',
    hint: row.hint.trim() || undefined,
    sourceAuthor: authorName || 'Bulk Import',
    status: targetStatus,
    createdAt: now,
    updatedAt: now,
    tags: row.tags
      .split(/[;|,]/)
      .map((t) => t.trim())
      .filter(Boolean),
    versionHistory: [],
  }

  const rawAns = row.correctAnswer.trim()

  if (row.questionFormat === 'single_mcq' || row.questionFormat === 'assertion_reason' || row.questionFormat === 'statement_based' || row.questionFormat === 'passage_based' || row.questionFormat === 'case_study' || row.questionFormat === 'table_based' || row.questionFormat === 'graph_interpretation' || row.questionFormat === 'diagram_based' || row.questionFormat === 'identify_image' || row.questionFormat === 'audio_language') {
    base.options = opts
    const upper = rawAns.toUpperCase()
    let idx = -1
    if (['A', 'B', 'C', 'D'].includes(upper)) idx = upper.charCodeAt(0) - 65
    else if (/^[1-4]$/.test(upper)) idx = Number(upper) - 1
    else idx = opts.findIndex((o) => o.toLowerCase() === rawAns.toLowerCase())
    base.correctOptionIndex = idx >= 0 && idx < opts.length ? idx : -1
  } else if (row.questionFormat === 'multi_mcq') {
    base.options = opts
    const tokens = rawAns.split(/[|,;]/).map((t) => t.trim().toUpperCase()).filter(Boolean)
    const indices = tokens
      .map((tok) => {
        if (['A', 'B', 'C', 'D'].includes(tok)) return tok.charCodeAt(0) - 65
        if (/^[1-4]$/.test(tok)) return Number(tok) - 1
        return opts.findIndex((o) => o.toUpperCase() === tok)
      })
      .filter((i) => i >= 0 && i < opts.length)
    base.correctOptionIndices = Array.from(new Set(indices)).sort((a, b) => a - b)
  } else if (row.questionFormat === 'true_false') {
    base.trueFalseAnswer = /^true$|^t$|^yes$|^1$/i.test(rawAns)
  } else if (row.questionFormat === 'numerical' || row.questionFormat === 'interactive_math' || row.questionFormat === 'fill_blanks') {
    base.acceptedAnswers = rawAns.split('|').map((x) => x.trim()).filter(Boolean)
    if (row.expectedUnit.trim()) base.expectedUnit = row.expectedUnit.trim()
  } else if (row.questionFormat === 'short_answer' || row.questionFormat === 'long_answer') {
    base.modelAnswer = rawAns
    base.rubricPoints = row.explanation
      .split(/[.;]/)
      .map((s) => s.trim())
      .filter((s) => s.length > 4)
      .slice(0, 4)
  } else if (row.questionFormat === 'arrange_order') {
    base.orderItems = rawAns.split('|').map((x) => x.trim()).filter(Boolean)
  } else if (row.questionFormat === 'match_following') {
    base.matchPairs = rawAns
      .split('|')
      .map((pair) => {
        const [left, right] = pair.split('=').map((x) => x.trim())
        return { left: left || '', right: right || '' }
      })
      .filter((p) => p.left && p.right)
  }

  return base
}

export function revalidateBulkRows(
  rows: EditableBulkRow[],
  existingBank: RichQuestion[],
): BulkValidationSummary {
  const existingKeys = new Set(existingBank.map((q) => normalizePromptKey(q.statement)))
  const seenInFile = new Set<string>()

  const validated = rows.map((row) => {
    const errors: string[] = []
    let isDuplicate = false
    let isMissingAnswer = false
    let hasFormatError = false

    const key = normalizePromptKey(row.statement)
    if (!key || key.length < 5) {
      errors.push('Question statement is empty or too short.')
      hasFormatError = true
    } else if (existingKeys.has(key) || seenInFile.has(key)) {
      isDuplicate = true
      errors.push('Duplicate question already exists in bank or file.')
    } else {
      seenInFile.add(key)
    }

    if (!Number.isInteger(row.grade) || row.grade < 1 || row.grade > 12) {
      errors.push('Grade must be between 1 and 12.')
      hasFormatError = true
    }

    if (!row.subject.trim()) {
      errors.push('Subject is required.')
      hasFormatError = true
    }

    if (!row.correctAnswer.trim()) {
      isMissingAnswer = true
      errors.push('Correct answer / model answer is missing.')
    }

    // Run independent pre-publish math & format validator on the materialized candidate
    const candidate = rowToRichQuestion(row, 'Validator', 'draft')
    const preErrors = validateQuestionBeforePublish(candidate)
    for (const e of preErrors) {
      if (!errors.includes(e)) {
        errors.push(e)
        if (/answer|option|boolean/i.test(e)) isMissingAnswer = true
        else hasFormatError = true
      }
    }

    return {
      ...row,
      isDuplicate,
      isMissingAnswer,
      hasFormatError,
      errors,
      isValid: errors.length === 0,
    }
  })

  return {
    totalDetected: validated.length,
    validCount: validated.filter((r) => r.isValid).length,
    invalidCount: validated.filter((r) => !r.isValid).length,
    duplicateCount: validated.filter((r) => r.isDuplicate).length,
    missingAnswerCount: validated.filter((r) => r.isMissingAnswer).length,
    formatErrorCount: validated.filter((r) => r.hasFormatError).length,
    rows: validated,
  }
}

export async function parseAndValidateBulkFile(
  file: File,
  existingBank: RichQuestion[],
  defaultGrade = 8,
  defaultCurriculum = 'curr-cbse',
): Promise<BulkValidationSummary> {
  const { rows, error } = await extractSpreadsheetRows(file)
  if (error) {
    return {
      totalDetected: 0,
      validCount: 0,
      invalidCount: 0,
      duplicateCount: 0,
      missingAnswerCount: 0,
      formatErrorCount: 0,
      rows: [],
      fatalError: error,
    }
  }
  if (rows.length < 2) {
    return {
      totalDetected: 0,
      validCount: 0,
      invalidCount: 0,
      duplicateCount: 0,
      missingAnswerCount: 0,
      formatErrorCount: 0,
      rows: [],
      fatalError: 'Spreadsheet must contain a header row and at least one question row.',
    }
  }

  const headers = rows[0].map((h) => cleanCell(h).toLowerCase().replace(/[^a-z0-9]+/g, '_'))
  const col = (...names: string[]) => headers.findIndex((h) => names.includes(h))

  const iStatement = col('statement', 'question', 'prompt', 'question_text')
  if (iStatement < 0) {
    return {
      totalDetected: 0,
      validCount: 0,
      invalidCount: 0,
      duplicateCount: 0,
      missingAnswerCount: 0,
      formatErrorCount: 0,
      rows: [],
      fatalError: 'Missing required "statement" (or "question" / "prompt") column. Download the SYNAPTYL CSV template.',
    }
  }

  const iGrade = col('grade', 'class')
  const iCurr = col('curriculum', 'board', 'curriculum_id')
  const iSubject = col('subject')
  const iChapter = col('chapter')
  const iTopic = col('topic')
  const iSubtopic = col('subtopic')
  const iObj = col('learning_objective', 'objective')
  const iDiff = col('difficulty', 'difficulty_level', 'level')
  const iBloom = col('bloom', 'bloom_level', 'cognitive_skill')
  const iFormat = col('format', 'question_format', 'type', 'question_type')
  const iMarks = col('marks', 'points')
  const iTime = col('estimated_seconds', 'time_sec', 'time')
  const iA = col('option_a', 'a')
  const iB = col('option_b', 'b')
  const iC = col('option_c', 'c')
  const iD = col('option_d', 'd')
  const iAns = col('correct_answer', 'correct', 'answer', 'model_answer')
  const iUnit = col('unit', 'expected_unit')
  const iHint = col('hint', 'clue')
  const iExp = col('explanation', 'solution')
  const iTags = col('tags')

  const editableRows: EditableBulkRow[] = []
  for (let r = 1; r < rows.length; r++) {
    const cells = rows[r]
    const gradeVal = Number(cleanCell(cells[iGrade]))
    const currRaw = cleanCell(cells[iCurr]).toLowerCase()
    const curriculumId = currRaw.includes('icse')
      ? 'curr-icse'
      : currRaw.includes('ncert')
        ? 'curr-ncert'
        : currRaw.includes('state')
          ? 'curr-state'
          : currRaw.startsWith('curr-')
            ? currRaw
            : defaultCurriculum

    const { format, known } = mapFormat(cleanCell(cells[iFormat]))
    const bloomRaw = cleanCell(cells[iBloom]).toLowerCase() as BloomLevel

    editableRows.push({
      rowNumber: r + 1,
      statement: cleanCell(cells[iStatement]),
      grade: Number.isFinite(gradeVal) && gradeVal >= 1 && gradeVal <= 12 ? Math.round(gradeVal) : defaultGrade,
      curriculumId,
      subject: cleanCell(cells[iSubject]) || 'Mathematics',
      chapter: cleanCell(cells[iChapter]) || 'General Chapter',
      topic: cleanCell(cells[iTopic]) || 'Core Concepts',
      subtopic: cleanCell(cells[iSubtopic]) || 'Practice',
      learningObjective: cleanCell(cells[iObj]) || 'Apply concept to solve problems accurately.',
      difficultyLevel: mapDifficulty(cleanCell(cells[iDiff])),
      bloomLevel: VALID_BLOOM.has(bloomRaw) ? bloomRaw : 'apply',
      questionFormat: format,
      marks: Math.max(1, Number(cleanCell(cells[iMarks])) || 1),
      estimatedSeconds: Math.max(15, Number(cleanCell(cells[iTime])) || 45),
      optionA: cleanCell(cells[iA]),
      optionB: cleanCell(cells[iB]),
      optionC: cleanCell(cells[iC]),
      optionD: cleanCell(cells[iD]),
      correctAnswer: cleanCell(cells[iAns]),
      expectedUnit: cleanCell(cells[iUnit]),
      hint: cleanCell(cells[iHint]),
      explanation: cleanCell(cells[iExp]) || 'Review the textbook concept and worked solution.',
      tags: cleanCell(cells[iTags]),
      isDuplicate: false,
      isMissingAnswer: false,
      hasFormatError: !known,
      errors: known ? [] : [`Unknown format "${cleanCell(cells[iFormat])}" — defaulted to single_mcq.`],
      isValid: known,
    })
  }

  return revalidateBulkRows(editableRows, existingBank)
}

export const QBANK_CSV_TEMPLATE = [
  'grade,curriculum,subject,chapter,topic,subtopic,learning_objective,difficulty,bloom,format,marks,estimated_seconds,statement,option_a,option_b,option_c,option_d,correct_answer,unit,hint,explanation,tags',
  '6,CBSE,Mathematics,Fractions,Equivalent Fractions,Simplest Form,Reduce fractions to lowest terms,2,apply,numerical,2,45,"Simplify the fraction $\\frac{18}{24}$ to its simplest form (fraction or decimal).",,,,,3/4,,"Divide numerator and denominator by their HCF 6.","HCF(18,24) = 6, so 18/24 = 3/4 = 0.75.","fractions;cbse"',
  '8,CBSE,Science,Force and Pressure,Pressure,Force per Unit Area,Calculate pressure from force and area,3,apply,single_mcq,1,45,"A force of $120\\text{ N}$ acts on an area of $4\\text{ m}^2$. What is the pressure?","$30\\text{ Pa}$","$480\\text{ Pa}$","$124\\text{ Pa}$","$0.03\\text{ Pa}$",A,,"Use Pressure = Force / Area.","$P = 120 / 4 = 30\\text{ Pa}$.","physics;pressure"',
  '10,NCERT,English,Grammar,Active and Passive Voice,Tense Conversion,Convert active voice statements to passive voice,2,understand,true_false,1,30,"True or False: The passive form of \'She writes a letter\' is \'A letter is written by her\'.",,,,,true,,"Check the auxiliary verb \'is\' + past participle \'written\'.","Present simple active becomes is/are + past participle in passive voice.","grammar;voice"',
  '11,CBSE,Physics,Kinematics,Equations of Motion,Uniform Acceleration,Explain derivation of velocity-time relation,3,understand,short_answer,3,120,"Derive $v = u + at$ for uniformly accelerated motion in a straight line.",,,,,"Acceleration a = (v - u) / t; multiplying both sides by t gives at = v - u, therefore v = u + at.",,"Start with the definition of constant acceleration.","Constant acceleration is rate of change of velocity: a = (v - u)/t => v = u + at.","kinematics;subjective"',
].join('\n')
