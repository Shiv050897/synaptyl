import { useCallback, useEffect, useMemo, useState } from 'react'
import { getSubjectsForGrade, INITIAL_CURRICULA, INITIAL_QUESTION_BANK } from './curriculumData'
import { evaluateRichAnswer, validateQuestionBeforePublish } from './evaluator'
import type {
  AssignedWorksheetItem,
  CurriculumProfile,
  CustomTaxonomyNode,
  DailyPracticePolicy,
  DetailedAttemptRecord,
  DifficultyLevel,
  EvaluationOutcome,
  QuestionAnswerSubmission,
  QuestionStatus,
  RichQuestion,
} from './types'

interface PersistedQBankState {
  curricula: CurriculumProfile[]
  customTaxonomy: CustomTaxonomyNode[]
  questions: RichQuestion[]
  attempts: DetailedAttemptRecord[]
  dailyPolicy: DailyPracticePolicy
  assignedWorksheets: AssignedWorksheetItem[]
}

const DEFAULT_POLICY: DailyPracticePolicy = {
  dailyQuestionTarget: 6,
  allowedSubjects: [], // empty = all grade subjects allowed
  allowedTopics: [],
  minDifficulty: 1,
  maxDifficulty: 5,
  frequency: 'daily',
  revisionRatioPct: 35,
  curriculumId: 'curr-cbse',
}

function defaultAssignments(): AssignedWorksheetItem[] {
  const today = new Date().toISOString().slice(0, 10)
  const nextWeek = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10)
  return [
    {
      id: 'assign-ws-1',
      title: 'Weekly Algebra & Data Competency Sheet',
      grade: 8,
      curriculumId: 'curr-cbse',
      subject: 'Mathematics',
      chapter: 'Linear Equations & Data Handling',
      topic: 'Equations, Primes & Statistics',
      questionIds: ['qb-g8-interactive-math', 'qb-g8-multimcq', 'qb-g8-table'],
      totalMarks: 6,
      timeLimitMinutes: 15,
      passingPercentage: 70,
      maxRetries: 3,
      assignedTo: 'Class 8 — All Students',
      availableFrom: today,
      dueAt: nextWeek,
      xpReward: 120,
      badgeCode: 'sharp_mind_85',
    },
    {
      id: 'assign-ws-2',
      title: 'Board Prep: Assertion-Reason & Case Study Drill',
      grade: 10,
      curriculumId: 'curr-cbse',
      subject: 'Mathematics',
      chapter: 'Quadratic Equations & Trigonometry',
      topic: 'Board Competency Mixed Set',
      questionIds: ['qb-g10-assertion', 'qb-g10-casestudy'],
      totalMarks: 5,
      timeLimitMinutes: 12,
      passingPercentage: 75,
      maxRetries: 3,
      assignedTo: 'Class 10 — Board Batch',
      availableFrom: today,
      dueAt: nextWeek,
      xpReward: 150,
      badgeCode: 'topic_master',
    },
  ]
}

function keyFor(userKey: string) {
  return `synaptyl_qbank_v2:${userKey}`
}

function loadQBank(userKey: string): PersistedQBankState {
  try {
    const raw = window.localStorage.getItem(keyFor(userKey))
    if (!raw) {
      return {
        curricula: INITIAL_CURRICULA,
        customTaxonomy: [],
        questions: INITIAL_QUESTION_BANK,
        attempts: [],
        dailyPolicy: DEFAULT_POLICY,
        assignedWorksheets: defaultAssignments(),
      }
    }
    const parsed = JSON.parse(raw) as Partial<PersistedQBankState>
    const storedQs = Array.isArray(parsed.questions) ? parsed.questions : []
    const customQs = storedQs.filter((q) => !INITIAL_QUESTION_BANK.some((init) => init.id === q.id))
    const mergedQs = [
      ...INITIAL_QUESTION_BANK.map((init) => storedQs.find((s) => s.id === init.id) ?? init),
      ...customQs,
    ]
    return {
      curricula: Array.isArray(parsed.curricula) && parsed.curricula.length > 0 ? parsed.curricula : INITIAL_CURRICULA,
      customTaxonomy: Array.isArray(parsed.customTaxonomy) ? parsed.customTaxonomy : [],
      questions: mergedQs,
      attempts: Array.isArray(parsed.attempts) ? parsed.attempts : [],
      dailyPolicy: { ...DEFAULT_POLICY, ...(parsed.dailyPolicy ?? {}) },
      assignedWorksheets:
        Array.isArray(parsed.assignedWorksheets) && parsed.assignedWorksheets.length > 0
          ? parsed.assignedWorksheets
          : defaultAssignments(),
    }
  } catch {
    return {
      curricula: INITIAL_CURRICULA,
      customTaxonomy: [],
      questions: INITIAL_QUESTION_BANK,
      attempts: [],
      dailyPolicy: DEFAULT_POLICY,
      assignedWorksheets: defaultAssignments(),
    }
  }
}

export function useQuestionBank(userKey: string, studentName: string) {
  const [state, setState] = useState<PersistedQBankState>(() => loadQBank(userKey))

  useEffect(() => {
    setState(loadQBank(userKey))
  }, [userKey])

  useEffect(() => {
    try {
      window.localStorage.setItem(keyFor(userKey), JSON.stringify(state))
    } catch {
      // ignore storage quota
    }
  }, [userKey, state])

  const publishedQuestions = useMemo(
    () => state.questions.filter((q) => q.status === 'published'),
    [state.questions],
  )

  const getGradeSubjects = useCallback(
    (grade: number) => {
      const base = getSubjectsForGrade(grade)
      const custom = state.customTaxonomy.filter((n) => n.grade === grade).map((n) => n.subject)
      return Array.from(new Set([...base, ...custom]))
    },
    [state.customTaxonomy],
  )

  const addCurriculum = useCallback((profile: Omit<CurriculumProfile, 'id'>) => {
    const item: CurriculumProfile = {
      ...profile,
      id: `curr-${Date.now()}`,
    }
    setState((prev) => ({ ...prev, curricula: [...prev.curricula, item] }))
    return item
  }, [])

  const addTaxonomyNode = useCallback((node: Omit<CustomTaxonomyNode, 'id'>) => {
    const item: CustomTaxonomyNode = { ...node, id: `tax-${Date.now()}` }
    setState((prev) => ({ ...prev, customTaxonomy: [...prev.customTaxonomy, item] }))
    return item
  }, [])

  const upsertQuestion = useCallback(
    (
      draft: RichQuestion,
      summary = 'Question saved',
      actorName = studentName || 'Teacher',
    ): { ok: boolean; errors: string[]; saved?: RichQuestion } => {
      if (draft.status === 'published') {
        if (draft.aiGenerated && !draft.approvedBy) {
          return {
            ok: false,
            errors: ['AI-generated questions must be explicitly approved by a teacher before publishing.'],
          }
        }
        const validationErrors = validateQuestionBeforePublish(draft)
        if (validationErrors.length > 0) {
          return { ok: false, errors: validationErrors }
        }
      }

      const now = new Date().toISOString()
      let savedResult: RichQuestion | undefined

      setState((prev) => {
        const existing = prev.questions.find((q) => q.id === draft.id)
        const nextVersion = existing ? existing.versionHistory.length + 1 : 1
        const nextQ: RichQuestion = {
          ...draft,
          createdAt: existing?.createdAt ?? draft.createdAt ?? now,
          updatedAt: now,
          versionHistory: [
            ...(existing?.versionHistory ?? []),
            {
              version: nextVersion,
              status: draft.status,
              updatedAt: now,
              author: actorName,
              summary,
            },
          ],
        }
        savedResult = nextQ
        return {
          ...prev,
          questions: existing
            ? prev.questions.map((q) => (q.id === nextQ.id ? nextQ : q))
            : [nextQ, ...prev.questions],
        }
      })

      return { ok: true, errors: [], saved: savedResult }
    },
    [studentName],
  )

  const transitionQuestionStatus = useCallback(
    (questionId: string, nextStatus: QuestionStatus, actorName = studentName || 'Teacher'): { ok: boolean; errors: string[] } => {
      const target = state.questions.find((q) => q.id === questionId)
      if (!target) return { ok: false, errors: ['Question not found.'] }

      const updated: RichQuestion = {
        ...target,
        status: nextStatus,
        approvedBy:
          nextStatus === 'approved' || nextStatus === 'published'
            ? target.approvedBy || actorName
            : target.approvedBy,
        approvedAt:
          nextStatus === 'approved' || nextStatus === 'published'
            ? target.approvedAt || new Date().toISOString()
            : target.approvedAt,
      }
      const res = upsertQuestion(updated, `Status changed to ${nextStatus.replace('_', ' ')}`, actorName)
      return { ok: res.ok, errors: res.errors }
    },
    [state.questions, studentName, upsertQuestion],
  )

  const recordAttempt = useCallback(
    (params: {
      question: RichQuestion
      submission: QuestionAnswerSubmission
      timeTakenSeconds: number
      hintUsed: boolean
      explanationViewed: boolean
    }): { outcome: EvaluationOutcome; attempt: DetailedAttemptRecord } => {
      const { question, submission, timeTakenSeconds, hintUsed, explanationViewed } = params
      const outcome = evaluateRichAnswer(question, submission)
      const prevCount = state.attempts.filter((a) => a.questionId === question.id).length

      const summary =
        typeof submission.optionIndex === 'number'
          ? question.options?.[submission.optionIndex] ?? `Option ${submission.optionIndex + 1}`
          : Array.isArray(submission.optionIndices)
            ? submission.optionIndices.map((i) => question.options?.[i] ?? `#${i + 1}`).join(', ')
            : typeof submission.booleanVal === 'boolean'
              ? submission.booleanVal
                ? 'True'
                : 'False'
              : submission.textVal?.trim()
                ? submission.textVal.trim().slice(0, 400)
                : submission.blankValues?.length
                  ? submission.blankValues.join(' | ')
                  : submission.matchMap
                    ? Object.entries(submission.matchMap)
                        .map(([k, v]) => `${k} → ${v}`)
                        .join('; ')
                    : submission.orderedList?.length
                      ? submission.orderedList.join(' → ')
                      : submission.dragAssignments
                        ? Object.entries(submission.dragAssignments)
                            .map(([k, v]) => `${k}:${v}`)
                            .join(', ')
                        : '(empty)'

      const attempt: DetailedAttemptRecord = {
        id: `qatt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        studentId: userKey,
        studentName: studentName || 'Learner',
        questionId: question.id,
        grade: question.grade,
        subject: question.subject,
        topic: question.topic,
        difficultyLevel: question.difficultyLevel,
        questionFormat: question.questionFormat,
        attemptNumber: prevCount + 1,
        submittedSummary: summary,
        isCorrect: outcome.isCorrect,
        reviewStatus: outcome.reviewStatus,
        marksAwarded: outcome.marksAwarded,
        maxMarks: outcome.maxMarks,
        timeTakenSeconds: Math.max(1, timeTakenSeconds),
        hintUsed,
        explanationViewed,
        createdAt: new Date().toISOString(),
      }

      setState((prev) => ({
        ...prev,
        attempts: [attempt, ...prev.attempts].slice(0, 300),
      }))

      return { outcome, attempt }
    },
    [state.attempts, userKey, studentName],
  )

  const gradeSubjectiveAttempt = useCallback(
    (attemptId: string, marksAwarded: number, teacherFeedback: string) => {
      setState((prev) => ({
        ...prev,
        attempts: prev.attempts.map((a) => {
          if (a.id !== attemptId) return a
          const clamped = Math.max(0, Math.min(a.maxMarks, marksAwarded))
          return {
            ...a,
            marksAwarded: clamped,
            isCorrect: clamped >= a.maxMarks * 0.6,
            reviewStatus: 'teacher_graded',
            teacherFeedback: teacherFeedback.trim() || 'Reviewed by teacher.',
          }
        }),
      }))
    },
    [],
  )

  const updateDailyPolicy = useCallback((patch: Partial<DailyPracticePolicy>) => {
    setState((prev) => ({
      ...prev,
      dailyPolicy: { ...prev.dailyPolicy, ...patch },
    }))
  }, [])

  const saveAssignedWorksheet = useCallback((ws: AssignedWorksheetItem) => {
    setState((prev) => {
      const exists = prev.assignedWorksheets.some((x) => x.id === ws.id)
      return {
        ...prev,
        assignedWorksheets: exists
          ? prev.assignedWorksheets.map((x) => (x.id === ws.id ? ws : x))
          : [ws, ...prev.assignedWorksheets],
      }
    })
  }, [])

  const markAssignmentScore = useCallback((assignmentId: string, scorePct: number, passed: boolean) => {
    setState((prev) => ({
      ...prev,
      assignedWorksheets: prev.assignedWorksheets.map((ws) =>
        ws.id !== assignmentId
          ? ws
          : {
              ...ws,
              completed: ws.completed || passed,
              bestScorePct: Math.max(ws.bestScorePct ?? 0, scorePct),
            },
      ),
    }))
  }, [])

  /**
   * Builds a personalized Daily Practice Set strictly from TEACHER-APPROVED PUBLISHED questions
   * respecting teacher daily policy (target count, allowed subjects, topics, difficulty bounds, revision ratio).
   */
  const buildDailyPracticeSet = useCallback(
    (grade: number, includeAllGradesIfSparse = true): RichQuestion[] => {
      const pol = state.dailyPolicy
      const filterApproved = (list: RichQuestion[]) =>
        list.filter((q) => {
          if (q.status !== 'published') return false
          if (q.difficultyLevel < pol.minDifficulty || q.difficultyLevel > pol.maxDifficulty) return false
          if (pol.allowedSubjects.length > 0 && !pol.allowedSubjects.includes(q.subject)) return false
          if (pol.allowedTopics.length > 0 && !pol.allowedTopics.includes(q.topic)) return false
          return true
        })

      let pool = filterApproved(state.questions.filter((q) => q.grade === grade))
      if (pool.length < Math.min(3, pol.dailyQuestionTarget) && includeAllGradesIfSparse) {
        // Expand to adjacent grades within the same school band so students always have balanced approved practice
        pool = filterApproved(state.questions).sort(
          (a, b) => Math.abs(a.grade - grade) - Math.abs(b.grade - grade),
        )
      }

      // Identify questions with prior mistakes for adaptive revision ratio
      const missedIds = new Set(
        state.attempts.filter((a) => a.isCorrect === false).map((a) => a.questionId),
      )
      const revisionPool = pool.filter((q) => missedIds.has(q.id))
      const freshPool = pool.filter((q) => !missedIds.has(q.id))

      const revQuota = Math.round((pol.dailyQuestionTarget * pol.revisionRatioPct) / 100)
      const pickedRev = revisionPool.slice(0, revQuota)
      const pickedFresh = freshPool.slice(0, Math.max(0, pol.dailyQuestionTarget - pickedRev.length))

      return [...pickedRev, ...pickedFresh].slice(0, pol.dailyQuestionTarget)
    },
    [state.questions, state.attempts, state.dailyPolicy],
  )

  /**
   * Auto-assembles a worksheet from published Question Bank items using teacher filters
   * (grade, curriculum, subject, topic, difficulty range, count).
   */
  const autoAssembleQuestions = useCallback(
    (filters: {
      grade?: number | null
      curriculumId?: string
      subject?: string
      topic?: string
      minDiff: DifficultyLevel
      maxDiff: DifficultyLevel
      count: number
    }): RichQuestion[] => {
      const matches = publishedQuestions.filter((q) => {
        if (filters.grade && q.grade !== filters.grade) return false
        if (filters.curriculumId && filters.curriculumId !== 'all' && q.curriculumId !== filters.curriculumId) return false
        if (filters.subject && filters.subject !== 'all' && q.subject !== filters.subject) return false
        if (filters.topic && filters.topic.trim() && !q.topic.toLowerCase().includes(filters.topic.trim().toLowerCase())) return false
        if (q.difficultyLevel < filters.minDiff || q.difficultyLevel > filters.maxDiff) return false
        return true
      })
      return matches.slice(0, filters.count)
    },
    [publishedQuestions],
  )

  return {
    curricula: state.curricula,
    customTaxonomy: state.customTaxonomy,
    questions: state.questions,
    publishedQuestions,
    attempts: state.attempts,
    pendingReviews: state.attempts.filter((a) => a.reviewStatus === 'pending_teacher_review'),
    dailyPolicy: state.dailyPolicy,
    assignedWorksheets: state.assignedWorksheets,
    getGradeSubjects,
    addCurriculum,
    addTaxonomyNode,
    upsertQuestion,
    transitionQuestionStatus,
    recordAttempt,
    gradeSubjectiveAttempt,
    updateDailyPolicy,
    saveAssignedWorksheet,
    markAssignmentScore,
    buildDailyPracticeSet,
    autoAssembleQuestions,
  }
}
