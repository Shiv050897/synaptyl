import { useRef, useState } from 'react'
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Plus,
  Save,
  Shield,
  Trash2,
  Upload,
} from 'lucide-react'
import type { useQuestionBank } from '../qbank/store'
import {
  DIFFICULTY_LABELS,
  QUESTION_FORMAT_META,
  type DifficultyLevel,
  type RichQuestion,
} from '../qbank/types'
import { supabase } from '../lib/supabase'
import { CSV_TEMPLATE_CONTENT, importQuestionsFromFile } from './csvImport'
import { soundFx } from './sound'
import type {
  AchievementDefinition,
  DifficultyTier,
  GameQuestion,
  Mission,
  MissionLevel,
  MissionType,
  QuestionDifficulty,
  QuestionType,
  WorldDefinition,
} from './types'

interface MissionCreatorProps {
  worlds: WorldDefinition[]
  achievements: AchievementDefinition[]
  existingMissions: Mission[]
  canSyncBackend: boolean
  qbank?: ReturnType<typeof useQuestionBank>
  onSaveMission: (mission: Mission) => void
  onOpenAtlas: () => void
}

function richQuestionToGameQuestion(rq: RichQuestion): GameQuestion {
  const diff: QuestionDifficulty =
    rq.difficultyLevel <= 2 ? 'easy' : rq.difficultyLevel === 3 ? 'medium' : 'hard'
  if (rq.options && rq.options.length >= 2 && typeof rq.correctOptionIndex === 'number') {
    return {
      id: rq.id,
      prompt: rq.statement,
      questionType: 'mcq',
      difficulty: diff,
      options: rq.options,
      correctOptionIndex: rq.correctOptionIndex,
      hint: rq.hint,
      explanation: rq.explanation,
      xpValue: rq.marks * 20,
    }
  }
  if (rq.trueFalseAnswer !== undefined) {
    return {
      id: rq.id,
      prompt: rq.statement,
      questionType: 'mcq',
      difficulty: diff,
      options: ['True', 'False'],
      correctOptionIndex: rq.trueFalseAnswer ? 0 : 1,
      hint: rq.hint,
      explanation: rq.explanation,
      xpValue: rq.marks * 20,
    }
  }
  if (rq.acceptedAnswers && rq.acceptedAnswers.length > 0) {
    return {
      id: rq.id,
      prompt: rq.statement,
      questionType: 'numerical',
      difficulty: diff,
      acceptedAnswers: rq.acceptedAnswers,
      hint: rq.hint,
      explanation: rq.explanation,
      xpValue: rq.marks * 20,
    }
  }
  return {
    id: rq.id,
    prompt: rq.statement,
    questionType: 'written',
    difficulty: diff,
    hint: rq.hint,
    explanation: rq.explanation,
    xpValue: rq.marks * 20,
  }
}

interface DraftLevel {
  id: string
  title: string
  difficultyTier: DifficultyTier
  isBossLevel: boolean
  passingPercentage: number
  minQuestionsAttempted: number
  requiredAccuracy: number
  requirePreviousLevel: boolean
  maxRetries: string
  xpReward: number
  worksheetTitle: string
  worksheetInstructions: string
  worksheetMode: 'practice' | 'challenge' | 'boss'
  hintsEnabled: boolean
  questions: GameQuestion[]
}

function makeEmptyLevel(levelNum: number): DraftLevel {
  return {
    id: `draft-lvl-${Date.now()}-${levelNum}`,
    title: levelNum === 1 ? 'Foundations Trial' : `Stage ${levelNum} Challenge`,
    difficultyTier: levelNum === 1 ? 'beginner' : levelNum === 2 ? 'intermediate' : 'advanced',
    isBossLevel: false,
    passingPercentage: 70,
    minQuestionsAttempted: 2,
    requiredAccuracy: 70,
    requirePreviousLevel: levelNum > 1,
    maxRetries: '',
    xpReward: 75 + (levelNum - 1) * 35,
    worksheetTitle: `Worksheet ${levelNum}`,
    worksheetInstructions: 'Solve each question carefully and verify your explanation.',
    worksheetMode: 'practice',
    hintsEnabled: true,
    questions: [],
  }
}

export default function MissionCreator({
  worlds,
  achievements,
  existingMissions,
  canSyncBackend,
  qbank,
  onSaveMission,
  onOpenAtlas,
}: MissionCreatorProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [autoCurrId, setAutoCurrId] = useState(qbank?.curricula[0]?.id ?? 'curr-cbse')
  const [autoSubject, setAutoSubject] = useState('all')
  const [autoMinDiff, setAutoMinDiff] = useState<DifficultyLevel>(1)
  const [autoMaxDiff, setAutoMaxDiff] = useState<DifficultyLevel>(5)
  const [autoCount, setAutoCount] = useState(4)
  const [timeLimitMinutes, setTimeLimitMinutes] = useState(15)
  const [selectedBankIds, setSelectedBankIds] = useState<string[]>([])

  const [worldId, setWorldId] = useState(worlds[0]?.id ?? 'world-numerica')
  const [gradeNumber, setGradeNumber] = useState(7)
  const [chapterName, setChapterName] = useState('Chapter 1')
  const [topicName, setTopicName] = useState('Fractions & Decimals')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [missionType, setMissionType] = useState<MissionType>('standard')
  const [xpBonus, setXpBonus] = useState(100)
  const [badgeCode, setBadgeCode] = useState(achievements[0]?.code ?? 'first_mission')
  const [mapX, setMapX] = useState(50)
  const [mapY, setMapY] = useState(52)

  // Assignment scheduling
  const [studentScope, setStudentScope] = useState<'all_class' | 'group' | 'individual'>('all_class')
  const [groupName, setGroupName] = useState('Class 7 — Section A')
  const [availableFrom, setAvailableFrom] = useState(() => new Date().toISOString().slice(0, 10))
  const [dueAt, setDueAt] = useState(() => {
    const d = new Date()
    d.setDate(d.getDate() + 7)
    return d.toISOString().slice(0, 10)
  })

  // Levels & active level editor
  const [levels, setLevels] = useState<DraftLevel[]>(() => [makeEmptyLevel(1)])
  const [activeLevelIdx, setActiveLevelIdx] = useState(0)

  // Manual question form state
  const [qPrompt, setQPrompt] = useState('')
  const [qType, setQType] = useState<QuestionType>('mcq')
  const [qDifficulty, setQDifficulty] = useState<QuestionDifficulty>('medium')
  const [qOptions, setQOptions] = useState<string[]>(['', '', '', ''])
  const [qCorrectIdx, setQCorrectIdx] = useState(0)
  const [qAccepted, setQAccepted] = useState('')
  const [qHint, setQHint] = useState('')
  const [qExplanation, setQExplanation] = useState('')
  const [qXp, setQXp] = useState(25)

  const [importErrors, setImportErrors] = useState<string[]>([])
  const [importNotice, setImportNotice] = useState('')
  const [saveMessage, setSaveMessage] = useState('')
  const [saveError, setSaveError] = useState('')
  const [saving, setSaving] = useState(false)

  const selectedWorld = worlds.find((w) => w.id === worldId) ?? worlds[0]
  const currentLevel = levels[activeLevelIdx] ?? levels[0]

  const updateCurrentLevel = (patch: Partial<DraftLevel>) => {
    setLevels((prev) => prev.map((l, idx) => (idx === activeLevelIdx ? { ...l, ...patch } : l)))
  }

  const addLevel = (asBoss = false) => {
    const nextNum = levels.length + 1
    const lvl = makeEmptyLevel(nextNum)
    if (asBoss) {
      lvl.title = 'Unit Boss Battle'
      lvl.difficultyTier = 'boss'
      lvl.isBossLevel = true
      lvl.passingPercentage = 80
      lvl.requiredAccuracy = 80
      lvl.maxRetries = '3'
      lvl.xpReward = 180
      lvl.worksheetTitle = 'Boss Challenge Sheet'
      lvl.worksheetMode = 'boss'
      lvl.hintsEnabled = false
    }
    setLevels((prev) => [...prev, lvl])
    setActiveLevelIdx(levels.length)
    soundFx.select()
  }

  const removeLevel = (idx: number) => {
    if (levels.length <= 1) return
    setLevels((prev) => prev.filter((_, i) => i !== idx))
    setActiveLevelIdx((cur) => Math.max(0, Math.min(cur, levels.length - 2)))
  }

  const addManualQuestion = () => {
    setImportErrors([])
    if (!qPrompt.trim()) {
      setImportErrors(['Enter the question prompt before adding it to this worksheet.'])
      return
    }
    let nextQuestion: GameQuestion
    if (qType === 'mcq') {
      const cleaned = qOptions.map((o) => o.trim()).filter(Boolean)
      if (cleaned.length < 2) {
        setImportErrors(['Multiple-choice questions need at least 2 options.'])
        return
      }
      const safeIdx = Math.max(0, Math.min(qCorrectIdx, cleaned.length - 1))
      nextQuestion = {
        id: `q-man-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        prompt: qPrompt.trim(),
        questionType: 'mcq',
        difficulty: qDifficulty,
        options: cleaned,
        correctOptionIndex: safeIdx,
        hint: qHint.trim() || undefined,
        explanation: qExplanation.trim() || 'Review the topic concept to confirm your answer.',
        xpValue: Math.max(5, Number(qXp) || 25),
      }
    } else if (qType === 'numerical') {
      const accepted = qAccepted
        .split('|')
        .map((x) => x.trim())
        .filter(Boolean)
      if (accepted.length === 0) {
        setImportErrors(['Enter at least one accepted numerical answer (separate alternates with |).'])
        return
      }
      nextQuestion = {
        id: `q-man-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        prompt: qPrompt.trim(),
        questionType: 'numerical',
        difficulty: qDifficulty,
        acceptedAnswers: accepted,
        hint: qHint.trim() || undefined,
        explanation: qExplanation.trim() || 'Check your calculation steps carefully.',
        xpValue: Math.max(5, Number(qXp) || 25),
      }
    } else {
      nextQuestion = {
        id: `q-man-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        prompt: qPrompt.trim(),
        questionType: 'written',
        difficulty: qDifficulty,
        hint: qHint.trim() || undefined,
        explanation: qExplanation.trim() || 'Compare your written explanation with the model notes.',
        xpValue: Math.max(5, Number(qXp) || 25),
      }
    }

    updateCurrentLevel({
      questions: [...currentLevel.questions, nextQuestion],
      minQuestionsAttempted: Math.min(
        Math.max(1, currentLevel.minQuestionsAttempted),
        currentLevel.questions.length + 1,
      ),
    })
    setQPrompt('')
    setQOptions(['', '', '', ''])
    setQCorrectIdx(0)
    setQAccepted('')
    setQHint('')
    setQExplanation('')
    setImportNotice('Question added to the current level worksheet.')
    soundFx.select()
  }

  const removeQuestion = (qId: string) => {
    updateCurrentLevel({
      questions: currentLevel.questions.filter((q) => q.id !== qId),
    })
  }

  const handleBulkUpload = async (file: File | undefined) => {
    if (!file) return
    setImportErrors([])
    setImportNotice('')
    const res = await importQuestionsFromFile(file)
    if (res.errors.length > 0) setImportErrors(res.errors)
    if (res.questions.length > 0) {
      updateCurrentLevel({
        questions: [...currentLevel.questions, ...res.questions],
        minQuestionsAttempted: Math.max(1, Math.min(res.questions.length, currentLevel.minQuestionsAttempted)),
      })
      setImportNotice(`Imported ${res.questions.length} question(s) from ${file.name}.`)
      soundFx.unlock()
    }
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const downloadTemplate = () => {
    const blob = new Blob([CSV_TEMPLATE_CONTENT], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'synaptyl-mission-questions-template.csv'
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  const publishMission = async () => {
    setSaveError('')
    setSaveMessage('')

    if (!title.trim()) {
      setSaveError('Enter a mission name before publishing.')
      return
    }
    if (!chapterName.trim() || !topicName.trim()) {
      setSaveError('Enter both chapter and topic names so the hierarchy is complete.')
      return
    }
    const emptyLvl = levels.find((l) => l.questions.length === 0)
    if (emptyLvl) {
      setSaveError(`Level "${emptyLvl.title}" needs at least 1 question (enter manually or import CSV/Excel).`)
      return
    }

    const missionId = `mission-custom-${Date.now()}`
    const builtLevels: MissionLevel[] = levels.map((dl, idx) => {
      const levelId = `${missionId}-l${idx + 1}`
      return {
        id: levelId,
        missionId,
        levelNumber: idx + 1,
        title: dl.title.trim() || `Level ${idx + 1}`,
        difficultyTier: dl.isBossLevel ? 'boss' : dl.difficultyTier,
        isBossLevel: dl.isBossLevel,
        rules: {
          passingPercentage: Math.max(0, Math.min(100, dl.passingPercentage)),
          minQuestionsAttempted: Math.max(1, Math.min(dl.questions.length, dl.minQuestionsAttempted)),
          requiredAccuracy: Math.max(0, Math.min(100, dl.requiredAccuracy)),
          requirePreviousLevel: idx > 0 && dl.requirePreviousLevel,
          maxRetries: dl.maxRetries ? Math.max(1, Number(dl.maxRetries)) : null,
          xpReward: Math.max(0, dl.xpReward),
          achievementCode: dl.isBossLevel ? 'boss_slayer' : badgeCode,
        },
        worksheet: {
          id: `${levelId}-ws`,
          missionId,
          levelId,
          title: dl.worksheetTitle.trim() || `${dl.title} Worksheet`,
          instructions: dl.worksheetInstructions.trim() || 'Answer all questions to unlock the next stage.',
          mode: dl.isBossLevel ? 'boss' : dl.worksheetMode,
          hintsEnabled: dl.hintsEnabled,
          questions: dl.questions,
        },
      }
    })

    const newMission: Mission = {
      id: missionId,
      worldId: selectedWorld.id,
      gradeNumber,
      subjectName: selectedWorld.subjectName,
      chapterName: chapterName.trim(),
      topicId: `topic-${topicName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      topicName: topicName.trim(),
      title: title.trim(),
      description:
        description.trim() || `Teacher-designed K–12 mission for Class ${gradeNumber} ${selectedWorld.subjectName}.`,
      missionType,
      difficultyTier: builtLevels.some((l) => l.isBossLevel) ? 'boss' : builtLevels[0].difficultyTier,
      mapX: Math.max(14, Math.min(86, mapX)),
      mapY: Math.max(22, Math.min(82, mapY)),
      sortOrder: existingMissions.filter((m) => m.worldId === selectedWorld.id).length + 1,
      xpBonus: Math.max(0, xpBonus),
      badgeCode,
      levels: builtLevels,
      assignment: {
        id: `assign-${Date.now()}`,
        gradeNumber,
        groupName: groupName.trim() || `Class ${gradeNumber}`,
        studentScope,
        availableFrom,
        dueAt,
      },
    }

    setSaving(true)
    try {
      // Save immediately to the live universe so teachers can play-test right away
      onSaveMission(newMission)

      // Also publish to Assigned Worksheets if linked to published Question Bank items
      if (qbank) {
        const linkedBankIds = Array.from(
          new Set(
            builtLevels.flatMap((l) =>
              l.worksheet.questions
                .map((q) => q.id)
                .filter((id) => qbank.publishedQuestions.some((pq) => pq.id === id)),
            ),
          ),
        )
        if (linkedBankIds.length > 0) {
          const totalMarks = linkedBankIds.reduce((sum, id) => {
            const found = qbank.publishedQuestions.find((pq) => pq.id === id)
            return sum + (found?.marks ?? 1)
          }, 0)
          qbank.saveAssignedWorksheet({
            id: `assign-ws-${Date.now()}`,
            title: newMission.title,
            grade: gradeNumber,
            curriculumId: autoCurrId,
            subject: selectedWorld.subjectName,
            chapter: newMission.chapterName,
            topic: newMission.topicName,
            questionIds: linkedBankIds,
            totalMarks,
            timeLimitMinutes: timeLimitMinutes > 0 ? timeLimitMinutes : null,
            passingPercentage: builtLevels[0]?.rules.passingPercentage ?? 70,
            maxRetries: builtLevels[0]?.rules.maxRetries ?? null,
            assignedTo: groupName.trim() || `Class ${gradeNumber}`,
            availableFrom,
            dueAt,
            xpReward: newMission.xpBonus,
            badgeCode,
          })
        }
      }

      // Also sync to Supabase RPC when signed in as a teacher/admin
      let syncedNote = ''
      if (canSyncBackend && supabase) {
        const { error } = await supabase.rpc('teacher_save_mission_bundle', {
          p_world_slug: selectedWorld.slug,
          p_grade_number: gradeNumber,
          p_subject_name: selectedWorld.subjectName,
          p_chapter_name: newMission.chapterName,
          p_topic_name: newMission.topicName,
          p_title: newMission.title,
          p_description: newMission.description,
          p_mission_type: newMission.missionType,
          p_xp_bonus: newMission.xpBonus,
          p_levels: builtLevels.map((l) => ({
            level_number: l.levelNumber,
            title: l.title,
            difficulty_tier: l.difficultyTier,
            is_boss_level: l.isBossLevel,
            passing_percentage: l.rules.passingPercentage,
            min_questions_attempted: l.rules.minQuestionsAttempted,
            required_accuracy: l.rules.requiredAccuracy,
            require_previous_level: l.rules.requirePreviousLevel,
            max_retries: l.rules.maxRetries,
            xp_reward: l.rules.xpReward,
            worksheet_title: l.worksheet.title,
            worksheet_instructions: l.worksheet.instructions,
            worksheet_mode: l.worksheet.mode,
            hints_enabled: l.worksheet.hintsEnabled,
          })),
        })
        syncedNote = error
          ? ' Saved locally (sign in with a Teacher or Super Admin Supabase role to persist to the cloud database).'
          : ' Synced to Supabase database.'
      }

      soundFx.victory()
      setSaveMessage(`Mission "${newMission.title}" published to ${selectedWorld.name}!${syncedNote}`)
      setTitle('')
      setDescription('')
      setLevels([makeEmptyLevel(1)])
      setActiveLevelIdx(0)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="gm-stack">
      <section className="gm-card" aria-label="Visual Mission Creator">
        <div className="gm-block-head">
          <div>
            <p className="gm-kicker">No-Code Teacher Studio</p>
            <h2>Visual Mission Creator</h2>
          </div>
          <p className="gm-block-note">
            Build Grade → Subject → World → Chapter → Topic → Mission → Level → Worksheet → Questions with manual entry
            or Excel/CSV import.
          </p>
        </div>

        {/* Step 1: Hierarchy & World Details */}
        <div className="gm-creator-section">
          <h3>1. Curriculum Hierarchy & World Placement</h3>
          <div className="gm-form-grid">
            <label>
              World & Subject
              <select value={worldId} onChange={(e) => setWorldId(e.target.value)}>
                {worlds.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.subjectName})
                  </option>
                ))}
              </select>
            </label>

            <label>
              Grade (Class 1–12)
              <select value={gradeNumber} onChange={(e) => setGradeNumber(Number(e.target.value))}>
                {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    Class {n}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Chapter
              <input
                type="text"
                value={chapterName}
                onChange={(e) => setChapterName(e.target.value)}
                placeholder="e.g. Chapter 4: Linear Equations"
              />
            </label>

            <label>
              Topic
              <input
                type="text"
                value={topicName}
                onChange={(e) => setTopicName(e.target.value)}
                placeholder="e.g. Solving Two-Step Equations"
              />
            </label>

            <label className="gm-span-2">
              Mission Name
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Bridge of Balanced Equations"
              />
            </label>

            <label>
              Mission Type
              <select value={missionType} onChange={(e) => setMissionType(e.target.value as MissionType)}>
                <option value="standard">Standard Expedition</option>
                <option value="boss_battle">Topic Boss Battle</option>
                <option value="revision">Teacher Revision Mission</option>
              </select>
            </label>

            <label>
              Completion Badge
              <select value={badgeCode} onChange={(e) => setBadgeCode(e.target.value)}>
                {achievements.map((a) => (
                  <option key={a.code} value={a.code}>
                    {a.title} (+{a.xpReward} XP)
                  </option>
                ))}
              </select>
            </label>

            <label className="gm-span-2">
              Mission Briefing
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Explain what learners will explore and master in this mission…"
              />
            </label>

            <label>
              Mission Completion Bonus XP
              <input
                type="number"
                min={0}
                step={10}
                value={xpBonus}
                onChange={(e) => setXpBonus(Number(e.target.value) || 0)}
              />
            </label>

            <label>
              Map Pin Position (X% / Y%)
              <div className="gm-inline-pair">
                <input
                  type="number"
                  min={15}
                  max={85}
                  value={mapX}
                  onChange={(e) => setMapX(Number(e.target.value) || 50)}
                  aria-label="Map horizontal position percentage"
                />
                <input
                  type="number"
                  min={22}
                  max={82}
                  value={mapY}
                  onChange={(e) => setMapY(Number(e.target.value) || 50)}
                  aria-label="Map vertical position percentage"
                />
              </div>
            </label>
          </div>
        </div>

        {/* Step 2: Levels, Unlock Rules & Linked Worksheet */}
        <div className="gm-creator-section">
          <div className="gm-creator-subhead">
            <h3>2. Levels, Unlock Rules & Linked Worksheet</h3>
            <div className="gm-creator-btns">
              <button type="button" className="gm-btn gm-btn-outline gm-btn-sm" onClick={() => addLevel(false)}>
                <Plus size={14} aria-hidden="true" /> Add Level
              </button>
              <button type="button" className="gm-btn gm-btn-outline gm-btn-sm" onClick={() => addLevel(true)}>
                <Shield size={14} aria-hidden="true" /> Add Boss Level
              </button>
            </div>
          </div>

          <div className="gm-level-tabs" role="tablist" aria-label="Mission levels">
            {levels.map((lvl, idx) => (
              <div key={lvl.id} className="gm-level-tab-wrap">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeLevelIdx === idx}
                  className={`gm-filter-btn ${activeLevelIdx === idx ? 'is-active' : ''}`}
                  onClick={() => setActiveLevelIdx(idx)}
                >
                  {lvl.isBossLevel ? `Boss L${idx + 1}` : `Level ${idx + 1}`}: {lvl.title} ({lvl.questions.length} Q)
                </button>
                {levels.length > 1 && (
                  <button
                    type="button"
                    className="gm-icon-subtle"
                    onClick={() => removeLevel(idx)}
                    aria-label={`Remove level ${idx + 1}`}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {currentLevel && (
            <div className="gm-level-editor-panel">
              <div className="gm-form-grid">
                <label>
                  Level Title
                  <input
                    type="text"
                    value={currentLevel.title}
                    onChange={(e) => updateCurrentLevel({ title: e.target.value })}
                  />
                </label>

                <label>
                  Difficulty Tier
                  <select
                    value={currentLevel.difficultyTier}
                    onChange={(e) =>
                      updateCurrentLevel({
                        difficultyTier: e.target.value as DifficultyTier,
                        isBossLevel: e.target.value === 'boss',
                      })
                    }
                  >
                    <option value="beginner">Beginner</option>
                    <option value="intermediate">Intermediate</option>
                    <option value="advanced">Advanced</option>
                    <option value="boss">Boss Battle</option>
                  </select>
                </label>

                <label>
                  Passing Score (%)
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={currentLevel.passingPercentage}
                    onChange={(e) => updateCurrentLevel({ passingPercentage: Number(e.target.value) || 0 })}
                  />
                </label>

                <label>
                  Required Accuracy (%)
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={currentLevel.requiredAccuracy}
                    onChange={(e) => updateCurrentLevel({ requiredAccuracy: Number(e.target.value) || 0 })}
                  />
                </label>

                <label>
                  Min Questions Attempted
                  <input
                    type="number"
                    min={1}
                    value={currentLevel.minQuestionsAttempted}
                    onChange={(e) => updateCurrentLevel({ minQuestionsAttempted: Math.max(1, Number(e.target.value) || 1) })}
                  />
                </label>

                <label>
                  Max Retries (blank = unlimited)
                  <input
                    type="number"
                    min={1}
                    placeholder="Unlimited"
                    value={currentLevel.maxRetries}
                    onChange={(e) => updateCurrentLevel({ maxRetries: e.target.value })}
                  />
                </label>

                <label>
                  Level XP Reward
                  <input
                    type="number"
                    min={0}
                    step={5}
                    value={currentLevel.xpReward}
                    onChange={(e) => updateCurrentLevel({ xpReward: Math.max(0, Number(e.target.value) || 0) })}
                  />
                </label>

                <label>
                  Worksheet Mode
                  <select
                    value={currentLevel.worksheetMode}
                    onChange={(e) =>
                      updateCurrentLevel({
                        worksheetMode: e.target.value as 'practice' | 'challenge' | 'boss',
                      })
                    }
                  >
                    <option value="practice">Practice (Instant feedback)</option>
                    <option value="challenge">Challenge (Check on submit)</option>
                    <option value="boss">Boss Battle</option>
                  </select>
                </label>

                <label>
                  Linked Worksheet Title
                  <input
                    type="text"
                    value={currentLevel.worksheetTitle}
                    onChange={(e) => updateCurrentLevel({ worksheetTitle: e.target.value })}
                  />
                </label>

                <label>
                  Worksheet Instructions
                  <input
                    type="text"
                    value={currentLevel.worksheetInstructions}
                    onChange={(e) => updateCurrentLevel({ worksheetInstructions: e.target.value })}
                  />
                </label>

                <label className="gm-rule-checkbox">
                  <input
                    type="checkbox"
                    checked={currentLevel.requirePreviousLevel}
                    onChange={(e) => updateCurrentLevel({ requirePreviousLevel: e.target.checked })}
                  />
                  <span>Require previous level pass to unlock</span>
                </label>

                <label className="gm-rule-checkbox">
                  <input
                    type="checkbox"
                    checked={currentLevel.hintsEnabled}
                    onChange={(e) => updateCurrentLevel({ hintsEnabled: e.target.checked })}
                  />
                  <span>Enable optional hints</span>
                </label>
              </div>

              {/* Question Bank Auto-Assembler & Published Picker */}
              {qbank && (
                <div className="qb-panel" style={{ marginBottom: 16 }}>
                  <div className="qb-panel-head">
                    <div>
                      <h4>Assemble from Published Question Bank ({qbank.publishedQuestions.length} Approved)</h4>
                      <p className="gm-muted">
                        Filter approved questions by curriculum, subject, difficulty (L1–L5), and count — or pick individual questions to attach to this worksheet and student Daily Practice.
                      </p>
                    </div>
                  </div>
                  <div className="qb-form-grid">
                    <label>
                      Curriculum
                      <select value={autoCurrId} onChange={(e) => setAutoCurrId(e.target.value)}>
                        <option value="all">All Curricula</option>
                        {qbank.curricula.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.syllabusVersion})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Subject Filter
                      <select value={autoSubject} onChange={(e) => setAutoSubject(e.target.value)}>
                        <option value="all">All Subjects</option>
                        {Array.from(new Set(qbank.publishedQuestions.map((q) => q.subject)))
                          .sort()
                          .map((sub) => (
                            <option key={sub} value={sub}>
                              {sub}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label>
                      Min Difficulty
                      <select
                        value={autoMinDiff}
                        onChange={(e) => setAutoMinDiff(Number(e.target.value) as DifficultyLevel)}
                      >
                        {([1, 2, 3, 4, 5] as DifficultyLevel[]).map((d) => (
                          <option key={d} value={d}>
                            {DIFFICULTY_LABELS[d]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Max Difficulty
                      <select
                        value={autoMaxDiff}
                        onChange={(e) => setAutoMaxDiff(Number(e.target.value) as DifficultyLevel)}
                      >
                        {([1, 2, 3, 4, 5] as DifficultyLevel[]).map((d) => (
                          <option key={d} value={d}>
                            {DIFFICULTY_LABELS[d]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Question Count
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={autoCount}
                        onChange={(e) => setAutoCount(Math.max(1, Math.min(20, Number(e.target.value) || 4)))}
                      />
                    </label>
                    <label>
                      Time Limit (min, 0 = untimed)
                      <input
                        type="number"
                        min={0}
                        max={180}
                        value={timeLimitMinutes}
                        onChange={(e) => setTimeLimitMinutes(Math.max(0, Number(e.target.value) || 0))}
                      />
                    </label>
                  </div>

                  <div className="qb-studio-cta-row" style={{ marginTop: 10 }}>
                    <button
                      type="button"
                      className="gm-btn gm-btn-world gm-btn-sm"
                      onClick={() => {
                        const assembled = qbank.autoAssembleQuestions({
                          curriculumId: autoCurrId,
                          subject: autoSubject,
                          minDiff: autoMinDiff,
                          maxDiff: autoMaxDiff,
                          count: autoCount,
                        })
                        if (assembled.length === 0) {
                          setImportErrors(['No published Question Bank entries matched these filters. Try widening difficulty or subject.'])
                          return
                        }
                        const converted = assembled.map(richQuestionToGameQuestion)
                        const existingIds = new Set(currentLevel.questions.map((q) => q.id))
                        const deduped = converted.filter((q) => !existingIds.has(q.id))
                        updateCurrentLevel({
                          questions: [...currentLevel.questions, ...deduped],
                          minQuestionsAttempted: Math.max(1, Math.min(deduped.length, currentLevel.minQuestionsAttempted)),
                        })
                        setImportErrors([])
                        setImportNotice(
                          `Auto-assembled ${deduped.length} published question(s) from the Question Bank into ${currentLevel.worksheetTitle}.`,
                        )
                        soundFx.unlock()
                      }}
                    >
                      Auto-Assemble Worksheet from Bank
                    </button>
                    {selectedBankIds.length > 0 && (
                      <button
                        type="button"
                        className="gm-btn gm-btn-outline gm-btn-sm"
                        onClick={() => {
                          const picked = selectedBankIds
                            .map((id) => qbank.publishedQuestions.find((pq) => pq.id === id))
                            .filter((q): q is RichQuestion => Boolean(q))
                            .map(richQuestionToGameQuestion)
                          const existingIds = new Set(currentLevel.questions.map((q) => q.id))
                          const deduped = picked.filter((q) => !existingIds.has(q.id))
                          updateCurrentLevel({
                            questions: [...currentLevel.questions, ...deduped],
                          })
                          setSelectedBankIds([])
                          setImportNotice(`Added ${deduped.length} selected Question Bank item(s).`)
                          soundFx.select()
                        }}
                      >
                        Add {selectedBankIds.length} Selected Item(s)
                      </button>
                    )}
                  </div>

                  <div className="qb-picker-scroll">
                    {qbank.publishedQuestions.slice(0, 12).map((pq) => {
                      const checked = selectedBankIds.includes(pq.id)
                      return (
                        <label key={pq.id} className="qb-picker-row">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setSelectedBankIds((prev) =>
                                e.target.checked ? [...prev, pq.id] : prev.filter((id) => id !== pq.id),
                              )
                            }
                          />
                          <span>
                            <strong>
                              G{pq.grade} · {pq.subject} · {QUESTION_FORMAT_META[pq.questionFormat].shortLabel}
                            </strong>{' '}
                            — {pq.statement.slice(0, 95)}
                            {pq.statement.length > 95 ? '…' : ''} ({pq.marks}m)
                          </span>
                        </label>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Bulk Excel / CSV Importer */}
              <div className="gm-import-strip">
                <div className="gm-import-info">
                  <FileSpreadsheet size={20} aria-hidden="true" />
                  <div>
                    <strong>Bulk Excel (.xlsx) or CSV Question Import</strong>
                    <span>Upload spreadsheets up to 2 MB (500 rows) directly into {currentLevel.worksheetTitle}.</span>
                  </div>
                </div>
                <div className="gm-import-actions">
                  <button type="button" className="gm-btn gm-btn-outline gm-btn-sm" onClick={downloadTemplate}>
                    <Download size={14} aria-hidden="true" /> CSV Template
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,.tsv,.xlsx"
                    className="gm-sr-only"
                    onChange={(e) => void handleBulkUpload(e.target.files?.[0])}
                  />
                  <button
                    type="button"
                    className="gm-btn gm-btn-world gm-btn-sm"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload size={14} aria-hidden="true" /> Import CSV / Excel
                  </button>
                </div>
              </div>

              {importNotice && (
                <div className="gm-inline-success" role="status">
                  <CheckCircle2 size={15} aria-hidden="true" />
                  <span>{importNotice}</span>
                </div>
              )}

              {importErrors.length > 0 && (
                <div className="gm-inline-error" role="alert">
                  {importErrors.map((err) => (
                    <div key={err}>{err}</div>
                  ))}
                </div>
              )}

              {/* Manual Question Entry */}
              <div className="gm-manual-q-box">
                <h4>Add Question Manually to {currentLevel.worksheetTitle}</h4>
                <div className="gm-form-grid">
                  <label className="gm-span-2">
                    Question Prompt
                    <textarea
                      rows={2}
                      value={qPrompt}
                      onChange={(e) => setQPrompt(e.target.value)}
                      placeholder="Write a clear K–12 question…"
                    />
                  </label>

                  <label>
                    Question Type
                    <select value={qType} onChange={(e) => setQType(e.target.value as QuestionType)}>
                      <option value="mcq">Multiple Choice (MCQ)</option>
                      <option value="numerical">Numerical</option>
                      <option value="written">Written Response</option>
                    </select>
                  </label>

                  <label>
                    Difficulty & XP
                    <div className="gm-inline-pair">
                      <select
                        value={qDifficulty}
                        onChange={(e) => setQDifficulty(e.target.value as QuestionDifficulty)}
                      >
                        <option value="easy">Easy</option>
                        <option value="medium">Medium</option>
                        <option value="hard">Hard</option>
                      </select>
                      <input
                        type="number"
                        min={5}
                        max={200}
                        value={qXp}
                        onChange={(e) => setQXp(Number(e.target.value) || 25)}
                        aria-label="Question XP credit"
                      />
                    </div>
                  </label>

                  {qType === 'mcq' && (
                    <>
                      {qOptions.map((opt, idx) => (
                        <label key={idx}>
                          Option {String.fromCharCode(65 + idx)}
                          <input
                            type="text"
                            value={opt}
                            onChange={(e) =>
                              setQOptions((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                            }
                            placeholder={`Answer choice ${String.fromCharCode(65 + idx)}`}
                          />
                        </label>
                      ))}
                      <label>
                        Correct Option
                        <select value={qCorrectIdx} onChange={(e) => setQCorrectIdx(Number(e.target.value))}>
                          <option value={0}>Option A</option>
                          <option value={1}>Option B</option>
                          <option value={2}>Option C</option>
                          <option value={3}>Option D</option>
                        </select>
                      </label>
                    </>
                  )}

                  {qType === 'numerical' && (
                    <label className="gm-span-2">
                      Accepted Numerical Answers (separate alternatives with |)
                      <input
                        type="text"
                        value={qAccepted}
                        onChange={(e) => setQAccepted(e.target.value)}
                        placeholder="e.g. 42 | 42.0"
                      />
                    </label>
                  )}

                  <label>
                    Optional Hint
                    <input
                      type="text"
                      value={qHint}
                      onChange={(e) => setQHint(e.target.value)}
                      placeholder="Short clue without giving away the answer"
                    />
                  </label>

                  <label>
                    Step-by-Step Explanation
                    <input
                      type="text"
                      value={qExplanation}
                      onChange={(e) => setQExplanation(e.target.value)}
                      placeholder="Clear solution shown after grading"
                    />
                  </label>
                </div>

                <div className="gm-manual-q-foot">
                  <button type="button" className="gm-btn gm-btn-outline gm-btn-sm" onClick={addManualQuestion}>
                    <Plus size={14} aria-hidden="true" /> Add Question to Worksheet
                  </button>
                </div>
              </div>

              {/* Attached Questions List */}
              <div className="gm-attached-list">
                <div className="gm-attached-head">
                  <strong>
                    Questions in {currentLevel.worksheetTitle} ({currentLevel.questions.length})
                  </strong>
                </div>
                {currentLevel.questions.length === 0 ? (
                  <p className="gm-muted-note">
                    No questions attached yet. Add questions manually above or upload a CSV / Excel file.
                  </p>
                ) : (
                  <ul>
                    {currentLevel.questions.map((q, idx) => (
                      <li key={q.id}>
                        <div>
                          <span className="gm-tabular">Q{idx + 1}</span>
                          <strong>{q.prompt}</strong>
                          <small>
                            {q.questionType.toUpperCase()} · {q.difficulty} · +{q.xpValue} credit
                          </small>
                        </div>
                        <button
                          type="button"
                          className="gm-icon-subtle"
                          onClick={() => removeQuestion(q.id)}
                          aria-label={`Remove question ${idx + 1}`}
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Step 3: Assignment Scheduling */}
        <div className="gm-creator-section">
          <h3>3. Student Group & Assignment Schedule</h3>
          <div className="gm-form-grid">
            <label>
              Audience Scope
              <select
                value={studentScope}
                onChange={(e) => setStudentScope(e.target.value as 'all_class' | 'group' | 'individual')}
              >
                <option value="all_class">Entire Class</option>
                <option value="group">Specific Student Group</option>
                <option value="individual">Selected Individual Learners</option>
              </select>
            </label>

            <label>
              Class / Group / Student Label
              <input
                type="text"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="e.g. Class 7 — Section A"
              />
            </label>

            <label>
              Available From
              <input type="date" value={availableFrom} onChange={(e) => setAvailableFrom(e.target.value)} />
            </label>

            <label>
              Due Date
              <input type="date" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
            </label>
          </div>
        </div>

        {saveError && (
          <div className="gm-inline-error" role="alert">
            {saveError}
          </div>
        )}

        {saveMessage && (
          <div className="gm-inline-success" role="status">
            <CheckCircle2 size={16} aria-hidden="true" />
            <span>{saveMessage}</span>
            <button type="button" className="gm-text-action" onClick={onOpenAtlas}>
              Play-test on World Map →
            </button>
          </div>
        )}

        <div className="gm-creator-publish">
          <button
            type="button"
            className="gm-btn gm-btn-world"
            disabled={saving}
            onClick={() => void publishMission()}
          >
            <Save size={16} aria-hidden="true" />
            {saving ? 'Publishing mission…' : 'Publish Mission to World Map'}
          </button>
        </div>
      </section>
    </div>
  )
}
