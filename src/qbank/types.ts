export type QuestionFormat =
  | 'single_mcq'
  | 'multi_mcq'
  | 'true_false'
  | 'fill_blanks'
  | 'numerical'
  | 'short_answer'
  | 'long_answer'
  | 'match_following'
  | 'arrange_order'
  | 'identify_image'
  | 'diagram_based'
  | 'table_based'
  | 'graph_interpretation'
  | 'passage_based'
  | 'case_study'
  | 'assertion_reason'
  | 'statement_based'
  | 'drag_drop'
  | 'interactive_math'
  | 'audio_language'

export type BloomLevel = 'remember' | 'understand' | 'apply' | 'analyze' | 'evaluate' | 'create'
export type DifficultyLevel = 1 | 2 | 3 | 4 | 5
export type QuestionStatus = 'draft' | 'under_review' | 'approved' | 'published' | 'archived'

export const QUESTION_FORMAT_META: Record<
  QuestionFormat,
  { label: string; shortLabel: string; gradingMode: 'auto' | 'teacher_review' }
> = {
  single_mcq: { label: 'Single-Answer MCQ', shortLabel: 'Single MCQ', gradingMode: 'auto' },
  multi_mcq: { label: 'Multiple-Select MCQ', shortLabel: 'Multi-Select', gradingMode: 'auto' },
  true_false: { label: 'True or False', shortLabel: 'True / False', gradingMode: 'auto' },
  fill_blanks: { label: 'Fill in the Blanks', shortLabel: 'Fill Blanks', gradingMode: 'auto' },
  numerical: { label: 'Numerical Answer', shortLabel: 'Numerical', gradingMode: 'auto' },
  short_answer: { label: 'Short Answer (Teacher Review)', shortLabel: 'Short Answer', gradingMode: 'teacher_review' },
  long_answer: { label: 'Long Answer (Teacher Review)', shortLabel: 'Long Answer', gradingMode: 'teacher_review' },
  match_following: { label: 'Match the Following', shortLabel: 'Match Pairs', gradingMode: 'auto' },
  arrange_order: { label: 'Arrange in Correct Order', shortLabel: 'Arrange Order', gradingMode: 'auto' },
  identify_image: { label: 'Identify the Image', shortLabel: 'Identify Image', gradingMode: 'auto' },
  diagram_based: { label: 'Diagram-Based Question', shortLabel: 'Diagram', gradingMode: 'auto' },
  table_based: { label: 'Table-Based Question', shortLabel: 'Table Data', gradingMode: 'auto' },
  graph_interpretation: { label: 'Graph Interpretation', shortLabel: 'Graph', gradingMode: 'auto' },
  passage_based: { label: 'Passage-Based Comprehension', shortLabel: 'Passage', gradingMode: 'auto' },
  case_study: { label: 'Case-Study Assessment', shortLabel: 'Case Study', gradingMode: 'auto' },
  assertion_reason: { label: 'Assertion and Reason', shortLabel: 'Assertion-Reason', gradingMode: 'auto' },
  statement_based: { label: 'Statement-Based Question', shortLabel: 'Statements', gradingMode: 'auto' },
  drag_drop: { label: 'Drag and Drop Categorization', shortLabel: 'Drag & Drop', gradingMode: 'auto' },
  interactive_math: { label: 'Interactive Mathematical Problem', shortLabel: 'Interactive Math', gradingMode: 'auto' },
  audio_language: { label: 'Audio-Based Language Question', shortLabel: 'Audio Language', gradingMode: 'auto' },
}

export const DIFFICULTY_LABELS: Record<DifficultyLevel, string> = {
  1: 'L1 · Very Easy',
  2: 'L2 · Easy',
  3: 'L3 · Moderate',
  4: 'L4 · Difficult',
  5: 'L5 · Advanced',
}

export const BLOOM_LABELS: Record<BloomLevel, string> = {
  remember: 'Knowledge & Recall',
  understand: 'Understanding',
  apply: 'Application',
  analyze: 'Analysis',
  evaluate: 'Problem-Solving',
  create: 'Higher-Order Thinking',
}

export interface CurriculumProfile {
  id: string
  code: string
  name: string
  syllabusVersion: string
  academicYear: string
  description: string
}

export interface CustomTaxonomyNode {
  id: string
  grade: number
  curriculumId: string
  subject: string
  chapter: string
  topic: string
  subtopic: string
  learningObjective: string
}

export interface QuestionVersionEntry {
  version: number
  status: QuestionStatus
  updatedAt: string
  author: string
  summary: string
}

export interface GraphPoint {
  label: string
  x: number
  y: number
}

export interface RichQuestion {
  id: string
  statement: string
  grade: number
  curriculumId: string
  syllabusVersion: string
  subject: string
  chapter: string
  topic: string
  subtopic: string
  learningObjective: string
  bloomLevel: BloomLevel
  difficultyLevel: DifficultyLevel
  questionFormat: QuestionFormat
  marks: number
  estimatedSeconds: number
  explanation: string
  hint?: string
  sourceAuthor: string
  status: QuestionStatus
  createdAt: string
  updatedAt: string
  tags: string[]
  versionHistory: QuestionVersionEntry[]
  aiGenerated?: boolean
  approvedBy?: string
  approvedAt?: string
  isCompetitiveCategory?: boolean
  verificationFlag?: string

  // Format-specific payloads & answers
  options?: string[]
  correctOptionIndex?: number
  correctOptionIndices?: number[]
  trueFalseAnswer?: boolean
  acceptedAnswers?: string[]
  expectedUnit?: string
  decimalTolerance?: number
  blanksCount?: number
  modelAnswer?: string
  rubricPoints?: string[]
  matchPairs?: Array<{ left: string; right: string }>
  orderItems?: string[] // Stored in correct sequence; shuffled for learner UI
  imageDataUrl?: string
  imageAlt?: string
  svgDiagramType?: 'fraction_circle' | 'right_triangle' | 'electric_circuit' | 'plant_cell' | 'coordinate_parabola' | 'counting_apples'
  tableHeaders?: string[]
  tableRows?: string[][]
  graphTitle?: string
  graphXLabel?: string
  graphYLabel?: string
  graphKind?: 'bar' | 'line' | 'coordinate'
  graphPoints?: GraphPoint[]
  passageTitle?: string
  passageText?: string
  assertionText?: string
  reasonText?: string
  statementOne?: string
  statementTwo?: string
  dragBuckets?: string[]
  dragItems?: Array<{ id: string; label: string; correctBucket: string }>
  audioTranscript?: string
  audioLang?: string
}

export interface QuestionAnswerSubmission {
  optionIndex?: number
  optionIndices?: number[]
  booleanVal?: boolean
  textVal?: string
  blankValues?: string[]
  matchMap?: Record<string, string>
  orderedList?: string[]
  dragAssignments?: Record<string, string>
}

export interface EvaluationOutcome {
  isCorrect: boolean | null // null = pending teacher review for subjective responses
  reviewStatus: 'auto_graded' | 'pending_teacher_review' | 'teacher_graded'
  marksAwarded: number
  maxMarks: number
  feedback: string
}

export interface DetailedAttemptRecord {
  id: string
  studentId: string
  studentName: string
  questionId: string
  grade: number
  subject: string
  topic: string
  difficultyLevel: DifficultyLevel
  questionFormat: QuestionFormat
  attemptNumber: number
  submittedSummary: string
  isCorrect: boolean | null
  reviewStatus: 'auto_graded' | 'pending_teacher_review' | 'teacher_graded'
  marksAwarded: number
  maxMarks: number
  timeTakenSeconds: number
  hintUsed: boolean
  explanationViewed: boolean
  teacherFeedback?: string
  createdAt: string
}

export interface DailyPracticePolicy {
  dailyQuestionTarget: number
  allowedSubjects: string[]
  allowedTopics: string[]
  minDifficulty: DifficultyLevel
  maxDifficulty: DifficultyLevel
  frequency: 'daily' | 'weekdays' | 'three_per_week' | 'weekly'
  revisionRatioPct: number
  curriculumId: string
}

export interface AssignedWorksheetItem {
  id: string
  title: string
  grade: number
  curriculumId: string
  subject: string
  chapter: string
  topic: string
  questionIds: string[]
  totalMarks: number
  timeLimitMinutes: number | null
  passingPercentage: number
  maxRetries: number | null
  assignedTo: string
  availableFrom: string
  dueAt: string
  xpReward: number
  badgeCode?: string
  completed?: boolean
  bestScorePct?: number
}
