import express from 'express'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { GoogleGenAI, Type } from '@google/genai'
import type { Request, Response } from 'express'
import { registerWhiteboardBackend } from './server/whiteboardBackend'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const PORT = Number(process.env.PORT || 3000)
const IS_PROD = process.env.NODE_ENV === 'production'
const AI_MODEL = 'gemini-4-hydrogen'

function createAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey || !apiKey.trim()) {
    throw new Error('GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to enable AI generation and document extraction.')
  }
  return new GoogleGenAI({
    apiKey: apiKey.trim(),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  })
}

const QUESTION_ITEM_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    prompt: { type: Type.STRING, description: 'Clear, age-appropriate question statement. Use $...$ for inline LaTeX math.' },
    questionFormat: { type: Type.STRING, description: 'Exact question format identifier requested.' },
    bloomLevel: { type: Type.STRING, description: 'remember | understand | apply | analyze | evaluate | create' },
    difficultyLevel: { type: Type.INTEGER, description: '1 (Very Easy) to 5 (Advanced)' },
    marks: { type: Type.NUMBER },
    estimatedSeconds: { type: Type.INTEGER },
    options: { type: Type.ARRAY, items: { type: Type.STRING } },
    correctOptionIndex: { type: Type.INTEGER },
    correctOptionIndices: { type: Type.ARRAY, items: { type: Type.INTEGER } },
    acceptedAnswers: { type: Type.ARRAY, items: { type: Type.STRING } },
    expectedUnit: { type: Type.STRING },
    modelAnswer: { type: Type.STRING },
    rubricPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
    assertionText: { type: Type.STRING },
    reasonText: { type: Type.STRING },
    statementOne: { type: Type.STRING },
    statementTwo: { type: Type.STRING },
    passageText: { type: Type.STRING },
    matchLeft: { type: Type.ARRAY, items: { type: Type.STRING } },
    matchRight: { type: Type.ARRAY, items: { type: Type.STRING } },
    orderItems: { type: Type.ARRAY, items: { type: Type.STRING } },
    hint: { type: Type.STRING },
    explanation: { type: Type.STRING },
    tags: { type: Type.ARRAY, items: { type: Type.STRING } },
    verificationFlag: { type: Type.STRING, description: 'Empty if complete, or explicit warning if a diagram was unreadable or an answer key was missing.' },
  },
  required: ['prompt', 'questionFormat', 'bloomLevel', 'difficultyLevel', 'marks', 'explanation'],
}

const app = express()
app.use(express.json({ limit: '15mb' }))
const httpServer = http.createServer(app)
registerWhiteboardBackend(app, httpServer)

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    aiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()),
  })
})

/**
 * POST /api/ai/generate-questions
 * Generates a teacher-reviewable DRAFT question set calibrated by grade, curriculum,
 * subject, chapter, topic, subtopic, Bloom's taxonomy, difficulty (1–5), and format.
 */
app.post('/api/ai/generate-questions', async (req: Request, res: Response) => {
  try {
    const body = req.body as Record<string, unknown>
    const grade = Math.max(1, Math.min(12, Number(body.grade) || 7))
    const curriculum = String(body.curriculum || 'CBSE').slice(0, 60)
    const subject = String(body.subject || 'Mathematics').slice(0, 80)
    const chapter = String(body.chapter || '').slice(0, 120)
    const topic = String(body.topic || '').slice(0, 120)
    const subtopic = String(body.subtopic || '').slice(0, 120)
    const difficultyLevel = Math.max(1, Math.min(5, Number(body.difficultyLevel) || 2))
    const questionFormat = String(body.questionFormat || 'single_mcq').slice(0, 40)
    const count = Math.max(1, Math.min(10, Number(body.count) || 3))
    const learningObjective = String(body.learningObjective || '').slice(0, 240)
    const language = String(body.language || 'English').slice(0, 40)
    const includeExplanations = body.includeExplanations !== false
    const teacherFeedback = String(body.teacherFeedback || '').slice(0, 240)

    if (!topic.trim()) {
      res.status(400).json({ error: 'Topic is required to generate curriculum-aligned questions.' })
      return
    }

    const ai = createAiClient()
    const ageGuidance =
      grade <= 2
        ? 'Use very short sentences, small numbers, simple everyday contexts, and warm encouraging wording.'
        : grade <= 5
          ? 'Use clear conceptual wording, practical word problems, and step-by-step arithmetic or reading clues.'
          : grade <= 8
            ? 'Focus on conceptual clarity, multi-step calculations, application, and logical reasoning.'
            : grade <= 10
              ? 'Match Grade 9–10 board-exam precision, competency-based application, and rigorous reasoning.'
              : 'Use Grade 11–12 senior-secondary rigor, derivations, analytical problems, and accurate LaTeX notation.'

    const systemInstruction = [
      'You are an expert K–12 academic curriculum author for SYNAPTYL.',
      'Generate strictly accurate, unambiguous, age-appropriate school questions.',
      'For mathematics and science equations, wrap inline math in $...$ (valid LaTeX).',
      'Independently verify every calculation before outputting the answer and explanation.',
      'Never create ambiguous distractors or multiple unintended correct answers for single-choice questions.',
      'Return valid JSON matching the exact responseSchema.',
    ].join(' ')

    const promptText = [
      `Generate ${count} DRAFT K–12 question(s) in ${language}.`,
      `Grade: Class ${grade}`,
      `Curriculum: ${curriculum}`,
      `Subject: ${subject}`,
      chapter ? `Chapter: ${chapter}` : '',
      `Topic: ${topic}`,
      subtopic ? `Subtopic: ${subtopic}` : '',
      learningObjective ? `Learning Objective: ${learningObjective}` : '',
      `Difficulty Level: ${difficultyLevel} out of 5`,
      `Question Format: ${questionFormat}`,
      `Age Design Guidance: ${ageGuidance}`,
      includeExplanations
        ? 'Include clear step-by-step explanations and a helpful student hint.'
        : 'Keep explanation concise (1 sentence).',
      teacherFeedback ? `Teacher regeneration note: ${teacherFeedback}` : '',
      'Populate format-specific fields accurately (e.g., 4 options + correctOptionIndex for single_mcq/assertion_reason/statement_based; acceptedAnswers + expectedUnit for numerical/fill_blanks; matchLeft & matchRight parallel arrays for match_following; orderItems in correct final order for arrange_order; modelAnswer + rubricPoints for short_answer/long_answer; passageText for passage_based/case_study).',
    ]
      .filter(Boolean)
      .join('\n')

    const response = await ai.models.generateContent({
      model: AI_MODEL,
      contents: promptText,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            questions: {
              type: Type.ARRAY,
              items: QUESTION_ITEM_SCHEMA,
            },
          },
          required: ['questions'],
        },
      },
    })

    const parsed = JSON.parse((response.text ?? '{"questions":[]}').trim()) as {
      questions?: Array<Record<string, unknown>>
    }

    res.json({
      questions: Array.isArray(parsed.questions) ? parsed.questions : [],
      model: AI_MODEL,
      workflowStatus: 'draft',
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to generate AI draft questions.'
    res.status(500).json({ error: message })
  }
})

/**
 * POST /api/ai/extract-document
 * Extracts structured questions from uploaded worksheets, PDF documents, images, or text files.
 * Explicitly flags unreadable diagrams or missing answer keys rather than guessing.
 */
app.post('/api/ai/extract-document', async (req: Request, res: Response) => {
  try {
    const body = req.body as Record<string, unknown>
    const fileName = String(body.fileName || 'worksheet').slice(0, 140)
    const mimeType = String(body.mimeType || 'text/plain').slice(0, 80)
    const base64Data = typeof body.base64Data === 'string' ? body.base64Data : ''
    const rawText = typeof body.rawText === 'string' ? body.rawText : ''
    const grade = Math.max(1, Math.min(12, Number(body.grade) || 7))
    const subject = String(body.subject || 'Mathematics').slice(0, 80)

    const allowedMimes = [
      'application/pdf',
      'text/plain',
      'text/markdown',
      'image/png',
      'image/jpeg',
      'image/webp',
    ]
    if (!allowedMimes.includes(mimeType)) {
      res.status(400).json({ error: 'Unsupported document type. Upload PDF, TXT, Markdown, PNG, JPG, or WEBP.' })
      return
    }
    if (!base64Data && !rawText.trim()) {
      res.status(400).json({ error: 'Document content is empty.' })
      return
    }
    if (base64Data.length > 10 * 1024 * 1024) {
      res.status(400).json({ error: 'Document exceeds the 8 MB upload limit.' })
      return
    }

    const ai = createAiClient()
    const instruction = [
      `Extract all questions from the attached K–12 worksheet "${fileName}" (Class ${grade}, ${subject}).`,
      'Preserve original question numbering, answer options, mathematical expressions (convert to clean LaTeX $...$), answer keys, and explanations if present.',
      'CRITICAL INTEGRITY RULE: Never guess or fabricate an unreadable diagram or a missing answer key.',
      'If a diagram cannot be read cleanly, or an answer key is missing from the source document, state that explicitly inside verificationFlag so the teacher reviews and completes it before saving.',
    ].join('\n')

    const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = []
    if (base64Data && (mimeType === 'application/pdf' || mimeType.startsWith('image/'))) {
      parts.push({ inlineData: { mimeType, data: base64Data } })
      parts.push({ text: instruction })
    } else {
      parts.push({ text: `${instruction}\n\n--- SOURCE DOCUMENT TEXT ---\n${rawText.slice(0, 40000)}` })
    }

    const response = await ai.models.generateContent({
      model: AI_MODEL,
      contents: { parts },
      config: {
        systemInstruction:
          'You are a meticulous academic document parser. Extract questions accurately as JSON drafts for teacher verification. Flag any missing answer key or unreadable visual in verificationFlag.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            warnings: { type: Type.ARRAY, items: { type: Type.STRING } },
            questions: { type: Type.ARRAY, items: QUESTION_ITEM_SCHEMA },
          },
          required: ['questions'],
        },
      },
    })

    const parsed = JSON.parse((response.text ?? '{"questions":[]}').trim()) as {
      summary?: string
      warnings?: string[]
      questions?: Array<Record<string, unknown>>
    }

    res.json({
      summary: parsed.summary || `Extracted from ${fileName}`,
      warnings: Array.isArray(parsed.warnings) ? parsed.warnings : [],
      questions: Array.isArray(parsed.questions) ? parsed.questions : [],
      workflowStatus: 'draft',
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to extract questions from this document.'
    res.status(500).json({ error: message })
  }
})

async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite')
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    })
    app.use(vite.middlewares)
  } else {
    const distDir = path.resolve(__dirname, 'dist')
    app.use(express.static(distDir))
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'))
    })
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`SYNAPTYL server + WebSocket hub listening on http://0.0.0.0:${PORT}`)
  })
}

void startServer()
