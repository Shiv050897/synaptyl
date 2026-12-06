import type { EvaluationOutcome, QuestionAnswerSubmission, RichQuestion } from './types'

/**
 * Parses numeric values including negative numbers, decimals, percentages,
 * simple fractions (e.g. -3/4), and mixed numbers (e.g. 1 1/2), plus optional trailing units.
 */
export function parseMathNumberAndUnit(raw: string): { value: number | null; unit: string } {
  const cleaned = raw.trim().replace(/,/g, '')
  if (!cleaned) return { value: null, unit: '' }

  // Mixed number: e.g. "-2 1/4 cm"
  const mixedMatch = cleaned.match(/^([+-]?\d+)\s+(\d+)\s*\/\s*(\d+)\s*([a-zA-Z°²³/%^0-9\s]*)$/)
  if (mixedMatch) {
    const whole = Number(mixedMatch[1])
    const num = Number(mixedMatch[2])
    const den = Number(mixedMatch[3])
    if (den !== 0) {
      const sign = whole < 0 ? -1 : 1
      return {
        value: whole + sign * (num / den),
        unit: mixedMatch[4].trim().toLowerCase(),
      }
    }
  }

  // Simple fraction: e.g. "3/4" or "-5/2 m"
  const fracMatch = cleaned.match(/^([+-]?\d+(?:\.\d+)?)\s*\/\s*([+-]?\d+(?:\.\d+)?)\s*([a-zA-Z°²³/%^0-9\s]*)$/)
  if (fracMatch) {
    const num = Number(fracMatch[1])
    const den = Number(fracMatch[2])
    if (Number.isFinite(num) && Number.isFinite(den) && den !== 0) {
      return { value: num / den, unit: fracMatch[3].trim().toLowerCase() }
    }
  }

  // Standard decimal / integer / percentage with optional unit: e.g. "-12.5 m/s", "80%", "₹600"
  const strippedCurrency = cleaned.replace(/^[₹$€£]\s*/, '')
  const numMatch = strippedCurrency.match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(.*)$/i)
  if (numMatch) {
    const val = Number(numMatch[1])
    if (Number.isFinite(val)) {
      return { value: val, unit: numMatch[2].trim().toLowerCase() }
    }
  }

  return { value: null, unit: '' }
}

function normalizeUnit(u: string): string {
  return u
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/squarecm|sqcm|cm\^2/g, 'cm²')
    .replace(/squarem|sqm|m\^2/g, 'm²')
    .replace(/degrees|deg/g, '°')
    .replace(/percent|pct/g, '%')
    .replace(/rupees|rs\.?/g, '₹')
}

export function checkNumericalEquivalence(
  submitted: string,
  acceptedList: string[],
  expectedUnit?: string,
  tolerance = 0.001,
): { matched: boolean; unitMismatch?: boolean } {
  const sub = parseMathNumberAndUnit(submitted)
  const normExpectedUnit = expectedUnit ? normalizeUnit(expectedUnit) : ''
  const normSubUnit = normalizeUnit(sub.unit)

  for (const acc of acceptedList) {
    const exp = parseMathNumberAndUnit(acc)
    if (sub.value !== null && exp.value !== null) {
      if (Math.abs(sub.value - exp.value) <= tolerance) {
        if (normExpectedUnit && normSubUnit && normSubUnit !== normExpectedUnit) {
          return { matched: false, unitMismatch: true }
        }
        return { matched: true }
      }
    } else if (submitted.trim().toLowerCase() === acc.trim().toLowerCase()) {
      return { matched: true }
    }
  }
  return { matched: false }
}

/**
 * Independent pre-publish mathematical & structural validator.
 * Prevents publishing numerical or objective questions with missing answers,
 * invalid math expressions, or duplicate MCQ choices.
 */
export function validateQuestionBeforePublish(q: RichQuestion): string[] {
  const errors: string[] = []
  if (!q.statement.trim() || q.statement.trim().length < 5) {
    errors.push('Question statement is too short or missing.')
  }
  if (!q.chapter.trim() || !q.topic.trim()) {
    errors.push('Chapter and Topic are required.')
  }
  if (!q.explanation.trim()) {
    errors.push('Step-by-step explanation is required before publishing.')
  }
  if (q.verificationFlag && q.verificationFlag.trim()) {
    errors.push(`Unresolved verification flag: ${q.verificationFlag}`)
  }

  const mcqFormats = new Set([
    'single_mcq',
    'identify_image',
    'diagram_based',
    'table_based',
    'graph_interpretation',
    'passage_based',
    'case_study',
    'assertion_reason',
    'statement_based',
    'audio_language',
  ])

  if (mcqFormats.has(q.questionFormat) && q.options && q.options.length > 0) {
    const cleaned = q.options.map((o) => o.trim().toLowerCase()).filter(Boolean)
    if (cleaned.length < 2) errors.push('Provide at least 2 distinct answer options.')
    if (new Set(cleaned).size !== cleaned.length) {
      errors.push('Duplicate answer options detected. Each option must be distinct.')
    }
    if (
      typeof q.correctOptionIndex !== 'number' ||
      q.correctOptionIndex < 0 ||
      q.correctOptionIndex >= q.options.length
    ) {
      errors.push('Select a valid correct option index.')
    }
  }

  if (q.questionFormat === 'multi_mcq') {
    if (!q.options || q.options.length < 3) errors.push('Multiple-select questions need at least 3 options.')
    if (!q.correctOptionIndices || q.correctOptionIndices.length < 1) {
      errors.push('Select at least one correct option for Multiple-Select MCQ.')
    }
  }

  if (q.questionFormat === 'numerical' || q.questionFormat === 'interactive_math') {
    const accepted = q.acceptedAnswers ?? []
    if (accepted.length === 0) {
      errors.push('Numerical/Interactive Math questions require at least one independently validated answer.')
    } else {
      const validNumeric = accepted.some((a) => parseMathNumberAndUnit(a).value !== null)
      if (!validNumeric && q.questionFormat === 'numerical') {
        errors.push('Numerical answer key must contain a valid number or fraction (e.g. 24, -3/4, 0.75).')
      }
    }
  }

  if (q.questionFormat === 'fill_blanks') {
    if (!q.acceptedAnswers || q.acceptedAnswers.length === 0) {
      errors.push('Fill-in-the-blanks questions require expected blank answer(s).')
    }
  }

  if (q.questionFormat === 'match_following' && (!q.matchPairs || q.matchPairs.length < 2)) {
    errors.push('Match-the-following requires at least 2 pairs.')
  }

  if (q.questionFormat === 'arrange_order' && (!q.orderItems || q.orderItems.length < 3)) {
    errors.push('Arrange-in-order requires at least 3 ordered items.')
  }

  if (q.questionFormat === 'drag_drop' && (!q.dragBuckets || q.dragBuckets.length < 2 || !q.dragItems || q.dragItems.length < 2)) {
    errors.push('Drag-and-drop requires at least 2 target buckets and 2 draggable items.')
  }

  return errors
}

/**
 * Evaluates a learner's answer according to the exact question format.
 * Subjective short/long answers are NEVER auto-marked correct via naive exact matching;
 * they enter the Teacher Review Queue with rubric guidance.
 */
export function evaluateRichAnswer(
  q: RichQuestion,
  sub: QuestionAnswerSubmission,
): EvaluationOutcome {
  // Subjective formats strictly go to teacher review
  if (q.questionFormat === 'short_answer' || q.questionFormat === 'long_answer') {
    const text = (sub.textVal ?? '').trim()
    if (!text) {
      return {
        isCorrect: false,
        reviewStatus: 'auto_graded',
        marksAwarded: 0,
        maxMarks: q.marks,
        feedback: 'Please write your response before submitting.',
      }
    }
    return {
      isCorrect: null,
      reviewStatus: 'pending_teacher_review',
      marksAwarded: 0,
      maxMarks: q.marks,
      feedback:
        'Submitted to your teacher review queue. Subjective answers are evaluated against the marking rubric rather than naive exact text matching.',
    }
  }

  if (q.questionFormat === 'true_false') {
    const ok = sub.booleanVal === q.trueFalseAnswer
    return {
      isCorrect: ok,
      reviewStatus: 'auto_graded',
      marksAwarded: ok ? q.marks : 0,
      maxMarks: q.marks,
      feedback: ok ? 'Correct!' : `The correct statement verdict is ${q.trueFalseAnswer ? 'True' : 'False'}.`,
    }
  }

  if (q.questionFormat === 'multi_mcq') {
    const expected = [...(q.correctOptionIndices ?? [])].sort((a, b) => a - b)
    const picked = [...(sub.optionIndices ?? [])].sort((a, b) => a - b)
    const ok = expected.length === picked.length && expected.every((v, i) => v === picked[i])
    return {
      isCorrect: ok,
      reviewStatus: 'auto_graded',
      marksAwarded: ok ? q.marks : 0,
      maxMarks: q.marks,
      feedback: ok ? 'All correct options selected!' : 'Review all choices carefully—multiple options are correct.',
    }
  }

  if (q.questionFormat === 'numerical' || q.questionFormat === 'interactive_math') {
    const res = checkNumericalEquivalence(
      sub.textVal ?? '',
      q.acceptedAnswers ?? [],
      q.expectedUnit,
      q.decimalTolerance ?? 0.001,
    )
    if (res.unitMismatch) {
      return {
        isCorrect: false,
        reviewStatus: 'auto_graded',
        marksAwarded: 0,
        maxMarks: q.marks,
        feedback: `Your numeric value is right, but check the required unit (${q.expectedUnit}).`,
      }
    }
    return {
      isCorrect: res.matched,
      reviewStatus: 'auto_graded',
      marksAwarded: res.matched ? q.marks : 0,
      maxMarks: q.marks,
      feedback: res.matched
        ? 'Verified correct (fraction/decimal equivalence checked)!'
        : `Expected answer: ${(q.acceptedAnswers ?? [])[0] ?? ''}${q.expectedUnit ? ' ' + q.expectedUnit : ''}.`,
    }
  }

  if (q.questionFormat === 'fill_blanks') {
    const expected = q.acceptedAnswers ?? []
    const given = sub.blankValues ?? [sub.textVal ?? '']
    const ok =
      expected.length > 0 &&
      expected.every((exp, idx) => {
        const g = (given[idx] ?? '').trim().toLowerCase()
        return exp
          .split('|')
          .map((x) => x.trim().toLowerCase())
          .includes(g)
      })
    return {
      isCorrect: ok,
      reviewStatus: 'auto_graded',
      marksAwarded: ok ? q.marks : 0,
      maxMarks: q.marks,
      feedback: ok ? 'All blanks completed accurately!' : 'Check the exact term or value for each blank.',
    }
  }

  if (q.questionFormat === 'match_following') {
    const pairs = q.matchPairs ?? []
    const map = sub.matchMap ?? {}
    const ok = pairs.length > 0 && pairs.every((p) => map[p.left] === p.right)
    return {
      isCorrect: ok,
      reviewStatus: 'auto_graded',
      marksAwarded: ok ? q.marks : 0,
      maxMarks: q.marks,
      feedback: ok ? 'Every pair matched accurately!' : 'One or more pairs do not match—review the explanation below.',
    }
  }

  if (q.questionFormat === 'arrange_order') {
    const target = q.orderItems ?? []
    const given = sub.orderedList ?? []
    const ok = target.length > 0 && target.length === given.length && target.every((item, i) => given[i] === item)
    return {
      isCorrect: ok,
      reviewStatus: 'auto_graded',
      marksAwarded: ok ? q.marks : 0,
      maxMarks: q.marks,
      feedback: ok ? 'Exact sequence verified!' : 'Check the chronological or logical step sequence.',
    }
  }

  if (q.questionFormat === 'drag_drop') {
    const items = q.dragItems ?? []
    const assignments = sub.dragAssignments ?? {}
    const ok = items.length > 0 && items.every((item) => assignments[item.id] === item.correctBucket)
    return {
      isCorrect: ok,
      reviewStatus: 'auto_graded',
      marksAwarded: ok ? q.marks : 0,
      maxMarks: q.marks,
      feedback: ok ? 'All items sorted into the right categories!' : 'Some items belong in a different bucket.',
    }
  }

  // All remaining objective MCQ-option formats (single_mcq, identify_image, diagram_based, table_based,
  // graph_interpretation, passage_based, case_study, assertion_reason, statement_based, audio_language)
  const ok = typeof sub.optionIndex === 'number' && sub.optionIndex === q.correctOptionIndex
  return {
    isCorrect: ok,
    reviewStatus: 'auto_graded',
    marksAwarded: ok ? q.marks : 0,
    maxMarks: q.marks,
    feedback: ok ? 'Verified correct!' : 'Not quite—read the step-by-step explanation below.',
  }
}
