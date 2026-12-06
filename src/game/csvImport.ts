import type { GameQuestion, QuestionDifficulty, QuestionType } from './types'

const MAX_FILE_BYTES = 2 * 1024 * 1024 // 2 MB cap
const MAX_ROWS = 500

export interface BulkImportResult {
  questions: GameQuestion[]
  errors: string[]
}

function cleanText(raw: string | undefined): string {
  return (raw ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim()
}

/** RFC-4180 compliant CSV / TSV parser supporting quoted fields and escaped quotes. */
export function parseDelimitedText(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? ''
  const delimiter = firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ','
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"'
        i++
      } else if (ch === '"') {
        inQuotes = false
      } else {
        field += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === delimiter) {
      row.push(field)
      field = ''
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      if (row.some((cell) => cell.trim() !== '')) rows.push(row)
      row = []
      field = ''
    } else {
      field += ch
    }
  }
  row.push(field)
  if (row.some((cell) => cell.trim() !== '')) rows.push(row)
  return rows
}

/** Minimal zero-dependency XLSX reader using ZIP local headers + native DecompressionStream. */
async function extractZipEntries(buffer: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  const view = new DataView(buffer)
  const bytes = new Uint8Array(buffer)
  const decoder = new TextDecoder()
  const files = new Map<string, Uint8Array>()

  // Locate End of Central Directory (EOCD) signature 0x06054b50
  let eocdOffset = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i
      break
    }
  }
  if (eocdOffset < 0) throw new Error('Invalid .xlsx archive structure.')

  const cdEntries = view.getUint16(eocdOffset + 10, true)
  let cdOffset = view.getUint32(eocdOffset + 16, true)

  for (let entry = 0; entry < cdEntries; entry++) {
    if (view.getUint32(cdOffset, true) !== 0x02014b50) break
    const method = view.getUint16(cdOffset + 10, true)
    const compSize = view.getUint32(cdOffset + 20, true)
    const nameLen = view.getUint16(cdOffset + 28, true)
    const extraLen = view.getUint16(cdOffset + 30, true)
    const commentLen = view.getUint16(cdOffset + 32, true)
    const localOffset = view.getUint32(cdOffset + 42, true)
    const name = decoder.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen))
    cdOffset += 46 + nameLen + extraLen + commentLen

    if (name !== 'xl/sharedStrings.xml' && !/^xl\/worksheets\/sheet1\.xml$/i.test(name)) continue
    if (view.getUint32(localOffset, true) !== 0x04034b50) continue

    const localNameLen = view.getUint16(localOffset + 26, true)
    const localExtraLen = view.getUint16(localOffset + 28, true)
    const dataStart = localOffset + 30 + localNameLen + localExtraLen
    const slice = bytes.subarray(dataStart, dataStart + compSize)

    if (method === 0) {
      files.set(name, slice)
    } else if (method === 8 && typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('deflate-raw')
      const stream = new Blob([slice]).stream().pipeThrough(ds)
      const ab = await new Response(stream).arrayBuffer()
      files.set(name, new Uint8Array(ab))
    }
  }
  return files
}

function colRefToIndex(ref: string): number {
  const letters = ref.replace(/[0-9]/g, '').toUpperCase()
  let idx = 0
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64)
  }
  return Math.max(0, idx - 1)
}

async function parseXlsxRows(buffer: ArrayBuffer): Promise<string[][]> {
  const entries = await extractZipEntries(buffer)
  const decoder = new TextDecoder()
  const parser = new DOMParser()

  const sharedStrings: string[] = []
  const ssBytes = entries.get('xl/sharedStrings.xml')
  if (ssBytes) {
    const ssDoc = parser.parseFromString(decoder.decode(ssBytes), 'text/xml')
    const siNodes = Array.from(ssDoc.getElementsByTagName('si'))
    for (const si of siNodes) {
      const tNodes = Array.from(si.getElementsByTagName('t'))
      sharedStrings.push(tNodes.map((n) => n.textContent ?? '').join(''))
    }
  }

  const sheetBytes = entries.get('xl/worksheets/sheet1.xml')
  if (!sheetBytes) throw new Error('Could not find worksheet data inside this Excel (.xlsx) file.')

  const sheetDoc = parser.parseFromString(decoder.decode(sheetBytes), 'text/xml')
  const rowNodes = Array.from(sheetDoc.getElementsByTagName('row'))
  const rows: string[][] = []

  for (const rNode of rowNodes.slice(0, MAX_ROWS + 1)) {
    const cells: string[] = []
    const cNodes = Array.from(rNode.getElementsByTagName('c'))
    for (const c of cNodes) {
      const ref = c.getAttribute('r') ?? ''
      const colIdx = ref ? colRefToIndex(ref) : cells.length
      const type = c.getAttribute('t')
      let value = ''
      if (type === 's') {
        const vNode = c.getElementsByTagName('v')[0]
        const idx = Number(vNode?.textContent ?? -1)
        value = sharedStrings[idx] ?? ''
      } else if (type === 'inlineStr') {
        const tNode = c.getElementsByTagName('t')[0]
        value = tNode?.textContent ?? ''
      } else {
        const vNode = c.getElementsByTagName('v')[0]
        value = vNode?.textContent ?? ''
      }
      while (cells.length < colIdx) cells.push('')
      cells[colIdx] = value
    }
    if (cells.some((x) => x.trim() !== '')) rows.push(cells)
  }
  return rows
}

function rowsToQuestions(rows: string[][]): BulkImportResult {
  if (rows.length < 2) {
    return { questions: [], errors: ['File must include a header row and at least one question row.'] }
  }

  const headers = rows[0].map((h) => cleanText(h).toLowerCase().replace(/[^a-z0-9]+/g, '_'))
  const col = (...names: string[]) => headers.findIndex((h) => names.includes(h))

  const iPrompt = col('prompt', 'question', 'question_text')
  const iType = col('type', 'question_type')
  const iDiff = col('difficulty', 'level')
  const iOptA = col('option_a', 'a', 'opt_a')
  const iOptB = col('option_b', 'b', 'opt_b')
  const iOptC = col('option_c', 'c', 'opt_c')
  const iOptD = col('option_d', 'd', 'opt_d')
  const iCorrect = col('correct', 'answer', 'correct_answer', 'correct_option')
  const iHint = col('hint', 'clue')
  const iExplanation = col('explanation', 'solution')
  const iXp = col('xp', 'xp_value', 'marks')

  if (iPrompt < 0) {
    return {
      questions: [],
      errors: ['Missing required column "prompt" (or "question"). Download the template for exact headers.'],
    }
  }

  const questions: GameQuestion[] = []
  const errors: string[] = []
  const limit = Math.min(rows.length, MAX_ROWS + 1)

  for (let r = 1; r < limit; r++) {
    const cells = rows[r]
    const prompt = cleanText(cells[iPrompt])
    if (!prompt) {
      errors.push(`Row ${r + 1}: Question prompt is empty.`)
      continue
    }

    const rawType = cleanText(cells[iType]).toLowerCase()
    const questionType: QuestionType =
      rawType === 'numerical' || rawType === 'number'
        ? 'numerical'
        : rawType === 'written'
          ? 'written'
          : 'mcq'

    const rawDiff = cleanText(cells[iDiff]).toLowerCase()
    const difficulty: QuestionDifficulty =
      rawDiff === 'easy' || rawDiff === 'beginner'
        ? 'easy'
        : rawDiff === 'hard' || rawDiff === 'advanced'
          ? 'hard'
          : 'medium'

    const correctRaw = cleanText(cells[iCorrect])
    const hint = cleanText(cells[iHint]) || undefined
    const explanation = cleanText(cells[iExplanation]) || 'Review the chapter concept and try again.'
    const xpNum = Number(cleanText(cells[iXp]))
    const xpValue = Number.isFinite(xpNum) && xpNum > 0 ? Math.min(500, Math.round(xpNum)) : 25

    if (questionType === 'mcq') {
      const opts = [iOptA, iOptB, iOptC, iOptD]
        .filter((idx) => idx >= 0)
        .map((idx) => cleanText(cells[idx]))
        .filter(Boolean)

      if (opts.length < 2) {
        errors.push(`Row ${r + 1}: MCQ questions require at least option_a and option_b.`)
        continue
      }

      let correctIdx = 0
      const upper = correctRaw.toUpperCase()
      if (['A', 'B', 'C', 'D'].includes(upper)) {
        correctIdx = upper.charCodeAt(0) - 65
      } else if (/^[1-4]$/.test(upper)) {
        correctIdx = Number(upper) - 1
      } else {
        const match = opts.findIndex((o) => o.toLowerCase() === correctRaw.toLowerCase())
        correctIdx = match >= 0 ? match : 0
      }

      if (correctIdx < 0 || correctIdx >= opts.length) correctIdx = 0

      questions.push({
        id: `imp-${Date.now()}-${r}-${Math.random().toString(36).slice(2, 6)}`,
        prompt,
        questionType: 'mcq',
        difficulty,
        options: opts,
        correctOptionIndex: correctIdx,
        hint,
        explanation,
        xpValue,
      })
    } else if (questionType === 'numerical') {
      const accepted = correctRaw
        .split('|')
        .map((x) => x.trim())
        .filter(Boolean)
      if (accepted.length === 0) {
        errors.push(`Row ${r + 1}: Numerical question requires a value in the "correct" column.`)
        continue
      }
      questions.push({
        id: `imp-${Date.now()}-${r}-${Math.random().toString(36).slice(2, 6)}`,
        prompt,
        questionType: 'numerical',
        difficulty,
        acceptedAnswers: accepted,
        hint,
        explanation,
        xpValue,
      })
    } else {
      questions.push({
        id: `imp-${Date.now()}-${r}-${Math.random().toString(36).slice(2, 6)}`,
        prompt,
        questionType: 'written',
        difficulty,
        hint,
        explanation,
        xpValue,
      })
    }
  }

  return { questions, errors }
}

export async function extractSpreadsheetRows(file: File): Promise<{ rows: string[][]; error?: string }> {
  if (file.size > MAX_FILE_BYTES) {
    return { rows: [], error: 'File exceeds the 2 MB upload limit.' }
  }
  const lower = file.name.toLowerCase()
  try {
    if (lower.endsWith('.xlsx')) {
      const buffer = await file.arrayBuffer()
      return { rows: await parseXlsxRows(buffer) }
    }
    if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) {
      const text = await file.text()
      return { rows: parseDelimitedText(text) }
    }
    return {
      rows: [],
      error: 'Unsupported file type. Please upload a .csv, .tsv, or .xlsx Excel spreadsheet.',
    }
  } catch (err) {
    return {
      rows: [],
      error: err instanceof Error ? err.message : 'Unable to parse spreadsheet file.',
    }
  }
}

export async function importQuestionsFromFile(file: File): Promise<BulkImportResult> {
  const { rows, error } = await extractSpreadsheetRows(file)
  if (error) return { questions: [], errors: [error] }
  return rowsToQuestions(rows)
}

export const CSV_TEMPLATE_CONTENT = [
  'prompt,type,difficulty,option_a,option_b,option_c,option_d,correct,hint,explanation,xp',
  '"What is the value of 7 × 8?",mcq,easy,48,54,56,64,C,"Count seven groups of eight.","7 × 8 = 56.",25',
  '"Solve for x: 2x + 6 = 18",numerical,medium,,,,,6,"Subtract 6 from both sides first.","2x = 12, so x = 6.",30',
  '"Which word is a synonym for concise?",mcq,easy,Lengthy,Brief,Confusing,Noisy,B,"Think of expressing an idea clearly in few words.","Concise means brief and clear without extra words.",25',
].join('\n')
