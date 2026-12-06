import { useCallback, useEffect, useMemo, useState } from 'react'
import { ACHIEVEMENT_DEFINITIONS, INITIAL_MISSIONS, WORLDS } from './universeData'
import type {
  AchievementDefinition,
  ChallengeAttempt,
  DailyQuest,
  GameQuestion,
  LevelCompletionResult,
  LevelUnlockRules,
  MasteryRecord,
  Mission,
  MissionLevel,
  StudentAchievement,
  StudentLevelProgress,
  StudentStreak,
  WeeklyChallenge,
  WorldDefinition,
  XpTransaction,
} from './types'

interface PersistedUniverseState {
  selectedGrade: number
  missions: Mission[]
  levelProgress: Record<string, StudentLevelProgress>
  attempts: ChallengeAttempt[]
  xpTransactions: XpTransaction[]
  achievements: StudentAchievement[]
  streak: StudentStreak
  mastery: Record<string, MasteryRecord>
  claimedQuestIds: string[]
}

const DEFAULT_STREAK: StudentStreak = {
  currentStreak: 0,
  longestStreak: 0,
  lastActiveDate: null,
  dailyQuestionsToday: 0,
  weeklyXp: 0,
  weeklyLevelsCompleted: 0,
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

function yesterdayIso(): string {
  const d = new Date()
  d.setDate(d.getDate() - 1)
  return d.toISOString().slice(0, 10)
}

function storageKey(userId: string) {
  return `synaptyl_universe_v1:${userId}`
}

function buildInitialState(): PersistedUniverseState {
  return {
    selectedGrade: 7,
    missions: INITIAL_MISSIONS,
    levelProgress: {},
    attempts: [],
    xpTransactions: [],
    achievements: [],
    streak: DEFAULT_STREAK,
    mastery: {},
    claimedQuestIds: [],
  }
}

const ALLOWED_WORLD_IDS = new Set(WORLDS.map((w) => w.id))

function loadState(userId: string): PersistedUniverseState {
  try {
    const raw = window.localStorage.getItem(storageKey(userId))
    if (!raw) return buildInitialState()
    const parsed = JSON.parse(raw) as Partial<PersistedUniverseState>
    const storedMissions = Array.isArray(parsed.missions)
      ? parsed.missions.filter((m) => ALLOWED_WORLD_IDS.has(m.worldId))
      : []
    const customMissions = storedMissions.filter((m) => !INITIAL_MISSIONS.some((init) => init.id === m.id))
    const mergedMissions = [
      ...INITIAL_MISSIONS.map((init) => {
        const saved = storedMissions.find((m) => m.id === init.id)
        if (!saved) return init
        // Preserve any teacher rule edits on matching levels while ensuring newly added levels exist
        return {
          ...init,
          levels: init.levels.map((lvl) => {
            const savedLvl = saved.levels.find((s) => s.id === lvl.id)
            return savedLvl ? { ...lvl, rules: savedLvl.rules } : lvl
          }),
        }
      }),
      ...customMissions,
    ]

    const filteredMastery: Record<string, MasteryRecord> = {}
    for (const [k, v] of Object.entries(parsed.mastery ?? {})) {
      if (ALLOWED_WORLD_IDS.has(v.worldId)) filteredMastery[k] = v
    }

    return {
      selectedGrade: typeof parsed.selectedGrade === 'number' ? parsed.selectedGrade : 7,
      missions: mergedMissions.length > 0 ? mergedMissions : INITIAL_MISSIONS,
      levelProgress: parsed.levelProgress ?? {},
      attempts: Array.isArray(parsed.attempts) ? parsed.attempts : [],
      xpTransactions: Array.isArray(parsed.xpTransactions) ? parsed.xpTransactions : [],
      achievements: Array.isArray(parsed.achievements) ? parsed.achievements : [],
      streak: parsed.streak ?? DEFAULT_STREAK,
      mastery: filteredMastery,
      claimedQuestIds: Array.isArray(parsed.claimedQuestIds) ? parsed.claimedQuestIds : [],
    }
  } catch {
    return buildInitialState()
  }
}

export function gradeQuestionAnswer(
  question: GameQuestion,
  answer: { optionIndex?: number; value?: string },
): boolean | null {
  if (question.questionType === 'mcq') {
    if (typeof answer.optionIndex !== 'number') return false
    return answer.optionIndex === question.correctOptionIndex
  }
  if (question.questionType === 'numerical') {
    const submitted = (answer.value ?? '').trim()
    if (!submitted) return false
    const expected = question.acceptedAnswers ?? []
    return expected.some((exp) => {
      const a = Number(exp.replace(/%/g, '').trim())
      const b = Number(submitted.replace(/%/g, '').trim())
      if (Number.isFinite(a) && Number.isFinite(b)) return Math.abs(a - b) <= 0.001
      return exp.trim().toLowerCase() === submitted.toLowerCase()
    })
  }
  // Written questions require review and are counted as attempted when non-empty
  return (answer.value ?? '').trim().length > 0 ? null : false
}

export function useGameUniverse(userKey: string) {
  const [state, setState] = useState<PersistedUniverseState>(() => loadState(userKey))

  useEffect(() => {
    setState(loadState(userKey))
  }, [userKey])

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey(userKey), JSON.stringify(state))
    } catch {
      // ignore quota errors
    }
  }, [userKey, state])

  const totalXp = useMemo(
    () => state.xpTransactions.reduce((sum, tx) => sum + tx.xpDelta, 0),
    [state.xpTransactions],
  )

  const achievementPoints = useMemo(
    () => state.xpTransactions.reduce((sum, tx) => sum + tx.achievementPointsDelta, 0),
    [state.xpTransactions],
  )

  const explorerLevel = useMemo(() => Math.floor(totalXp / 150) + 1, [totalXp])
  const xpIntoLevel = totalXp % 150
  const xpForNextLevel = 150

  const isWorldUnlocked = useCallback(
    (world: WorldDefinition) => totalXp >= world.requiredXp,
    [totalXp],
  )

  const getLevelStatus = useCallback(
    (mission: Mission, level: MissionLevel): StudentLevelProgress => {
      const existing = state.levelProgress[level.id]
      if (existing) return existing

      const prevLevel = mission.levels.find((l) => l.levelNumber === level.levelNumber - 1)
      const prevDone = prevLevel ? state.levelProgress[prevLevel.id]?.status === 'completed' : true
      const unlocked = !level.rules.requirePreviousLevel || !prevLevel || prevDone

      return {
        levelId: level.id,
        status: unlocked ? 'unlocked' : 'locked',
        attemptsCount: 0,
        bestScorePct: 0,
        bestAccuracyPct: 0,
      }
    },
    [state.levelProgress],
  )

  const canRetryLevel = useCallback(
    (mission: Mission, level: MissionLevel): { allowed: boolean; reason?: string } => {
      const prog = getLevelStatus(mission, level)
      if (prog.status === 'locked') {
        return { allowed: false, reason: 'Complete the previous level with a passing score to unlock this level.' }
      }
      if (level.rules.maxRetries !== null && prog.attemptsCount >= level.rules.maxRetries && prog.status !== 'completed') {
        return { allowed: false, reason: `Maximum ${level.rules.maxRetries} attempts reached. Ask your teacher to reset retries.` }
      }
      return { allowed: true }
    },
    [getLevelStatus],
  )

  const setSelectedGrade = useCallback((grade: number) => {
    setState((prev) => ({ ...prev, selectedGrade: Math.max(1, Math.min(12, grade)) }))
  }, [])

  /** Verified server-parity evaluation: never awards XP or unlocks levels for opening a worksheet. */
  const submitLevelCompletion = useCallback(
    (params: {
      mission: Mission
      level: MissionLevel
      answers: Record<string, { optionIndex?: number; value?: string }>
      timeSpentSeconds: number
    }): LevelCompletionResult => {
      const { mission, level, answers, timeSpentSeconds } = params
      const ws = level.worksheet
      const totalQuestions = ws.questions.length
      let attempted = 0
      let correct = 0
      const missedQuestionIds: string[] = []

      for (const q of ws.questions) {
        const ans = answers[q.id]
        if (!ans) continue
        const hasVal = typeof ans.optionIndex === 'number' || (ans.value ?? '').trim().length > 0
        if (!hasVal) continue
        attempted++
        const verdict = gradeQuestionAnswer(q, ans)
        if (verdict === true || verdict === null) {
          correct++
        } else {
          missedQuestionIds.push(q.id)
        }
      }

      const accuracyPct = attempted > 0 ? Math.round((correct / attempted) * 100) : 0
      const scorePct = totalQuestions > 0 ? Math.round((correct / totalQuestions) * 100) : 0

      const reasonsFailed: string[] = []
      if (attempted < level.rules.minQuestionsAttempted) {
        reasonsFailed.push(
          `Attempt at least ${level.rules.minQuestionsAttempted} questions (attempted ${attempted}).`,
        )
      }
      if (accuracyPct < level.rules.requiredAccuracy) {
        reasonsFailed.push(`Reach at least ${level.rules.requiredAccuracy}% accuracy (scored ${accuracyPct}%).`)
      }
      if (scorePct < level.rules.passingPercentage) {
        reasonsFailed.push(`Reach at least ${level.rules.passingPercentage}% passing score (scored ${scorePct}%).`)
      }

      const passed = reasonsFailed.length === 0
      const nowIso = new Date().toISOString()
      const today = todayIso()

      const prevProgress = state.levelProgress[level.id]
      const prevBestAccuracy = prevProgress?.bestAccuracyPct ?? 0
      const attemptNumber = (prevProgress?.attemptsCount ?? 0) + 1

      const prevXpTotal = totalXp
      const nextTransactions = [...state.xpTransactions]
      const hasTx = (key: string) => nextTransactions.some((t) => t.idempotencyKey === key)

      let xpEarned = 0
      if (passed) {
        const idempKey = `level_first_pass:${level.id}`
        if (!hasTx(idempKey)) {
          xpEarned += level.rules.xpReward
          nextTransactions.unshift({
            id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            sourceType: level.isBossLevel
              ? 'boss_victory'
              : mission.missionType === 'revision'
                ? 'revision_mission'
                : 'level_completion',
            sourceId: level.id,
            idempotencyKey: idempKey,
            xpDelta: level.rules.xpReward,
            achievementPointsDelta: level.isBossLevel ? 40 : 15,
            label: `${mission.title} · ${level.title}`,
            createdAt: nowIso,
          })
        }
      }

      const attempt: ChallengeAttempt = {
        id: `att-${Date.now()}`,
        missionId: mission.id,
        levelId: level.id,
        worksheetId: ws.id,
        attemptNumber,
        passed,
        questionsAttempted: attempted,
        questionsCorrect: correct,
        accuracyPct,
        scorePct,
        timeSpentSeconds: Math.max(1, timeSpentSeconds),
        xpAwarded: xpEarned,
        completedAt: nowIso,
        missedQuestionIds,
      }

      // Compute next level progress & unlock ONLY if passed
      const nextLevelProgress: Record<string, StudentLevelProgress> = {
        ...state.levelProgress,
        [level.id]: {
          levelId: level.id,
          status: prevProgress?.status === 'completed' || passed ? 'completed' : 'in_progress',
          attemptsCount: attemptNumber,
          bestScorePct: Math.max(prevProgress?.bestScorePct ?? 0, scorePct),
          bestAccuracyPct: Math.max(prevBestAccuracy, accuracyPct),
          lastAttemptAt: nowIso,
          completedAt: prevProgress?.completedAt ?? (passed ? nowIso : undefined),
        },
      }

      let nextLevelUnlocked = false
      if (passed) {
        const nextLevel = mission.levels.find((l) => l.levelNumber === level.levelNumber + 1)
        if (nextLevel && (!nextLevelProgress[nextLevel.id] || nextLevelProgress[nextLevel.id].status === 'locked')) {
          nextLevelProgress[nextLevel.id] = {
            levelId: nextLevel.id,
            status: 'unlocked',
            attemptsCount: 0,
            bestScorePct: 0,
            bestAccuracyPct: 0,
          }
          nextLevelUnlocked = true
        }
      }

      // Update adaptive topic mastery
      const prevMastery = state.mastery[mission.topicId]
      const totalTopicAttempts = (prevMastery?.totalAttempts ?? 0) + attempted
      const totalTopicCorrect = (prevMastery?.correctAttempts ?? 0) + correct
      const topicAcc = totalTopicAttempts > 0 ? Math.round((totalTopicCorrect / totalTopicAttempts) * 100) : 0
      const masteryScore = prevMastery
        ? Math.round(prevMastery.masteryScore * 0.45 + accuracyPct * 0.55)
        : accuracyPct
      const improvementDelta = prevMastery ? Math.round(accuracyPct - prevMastery.accuracyPct) : 0
      const repeatedMistakes = (prevMastery?.repeatedMistakes ?? 0) + missedQuestionIds.length
      const nextMasteryRecord: MasteryRecord = {
        topicId: mission.topicId,
        topicName: mission.topicName,
        worldId: mission.worldId,
        subjectName: mission.subjectName,
        masteryScore,
        accuracyPct: topicAcc,
        totalAttempts: totalTopicAttempts,
        correctAttempts: totalTopicCorrect,
        repeatedMistakes,
        avgTimeSeconds: attempted > 0 ? Math.round(timeSpentSeconds / attempted) : 0,
        currentDifficulty: accuracyPct >= 85 ? 'hard' : accuracyPct >= 65 ? 'medium' : 'easy',
        improvementDelta,
        needsRevision: masteryScore < 75 || missedQuestionIds.length >= 2,
        lastPractisedAt: nowIso,
        missedQuestionIds: Array.from(new Set([...(prevMastery?.missedQuestionIds ?? []), ...missedQuestionIds])).slice(-12),
      }

      // Update streak strictly on verified attempts
      const prevStreak = state.streak
      let nextStreak = prevStreak
      if (attempted > 0) {
        const continued = prevStreak.lastActiveDate === yesterdayIso()
        const sameDay = prevStreak.lastActiveDate === today
        const currentStreak = sameDay ? Math.max(1, prevStreak.currentStreak) : continued ? prevStreak.currentStreak + 1 : 1
        nextStreak = {
          currentStreak,
          longestStreak: Math.max(prevStreak.longestStreak, currentStreak),
          lastActiveDate: today,
          dailyQuestionsToday: sameDay ? prevStreak.dailyQuestionsToday + attempted : attempted,
          weeklyXp: prevStreak.weeklyXp + xpEarned,
          weeklyLevelsCompleted: prevStreak.weeklyLevelsCompleted + (passed ? 1 : 0),
        }
      }

      // Evaluate verified achievements (awarded once unless repeatable)
      const nextAchievements = [...state.achievements]
      const awardedAchievements: AchievementDefinition[] = []
      const hasAch = (code: string) => nextAchievements.some((a) => a.code === code)

      const allMissionLevelsDone = mission.levels.every((l) => nextLevelProgress[l.id]?.status === 'completed')

      if (passed) {
        for (const def of ACHIEVEMENT_DEFINITIONS) {
          if (!def.isRepeatable && hasAch(def.code)) continue
          let earned = false
          if (def.category === 'first_mission') earned = true
          else if (def.category === 'accuracy' && accuracyPct >= (def.minAccuracy ?? 85)) earned = true
          else if (def.category === 'perfect_score' && scorePct === 100 && attempted >= level.rules.minQuestionsAttempted) earned = true
          else if (def.category === 'consistency' && nextStreak.currentStreak >= (def.minStreak ?? 3)) earned = true
          else if (def.category === 'revision' && mission.missionType === 'revision') earned = true
          else if (def.category === 'mastery' && allMissionLevelsDone && masteryScore >= 85) earned = true
          else if (def.category === 'improvement' && prevBestAccuracy > 0 && accuracyPct - prevBestAccuracy >= 15) earned = true
          else if (def.category === 'boss_battle' && level.isBossLevel) earned = true

          if (earned) {
            nextAchievements.unshift({
              achievementId: def.id,
              code: def.code,
              awardedAt: nowIso,
              context: `${mission.title} (${accuracyPct}%)`,
            })
            const achKey = `achievement:${def.code}`
            if (!hasTx(achKey)) {
              xpEarned += def.xpReward
              nextTransactions.unshift({
                id: `tx-ach-${Date.now()}-${def.code}`,
                sourceType: 'achievement',
                sourceId: def.id,
                idempotencyKey: achKey,
                xpDelta: def.xpReward,
                achievementPointsDelta: def.pointsReward,
                label: `Badge unlocked: ${def.title}`,
                createdAt: nowIso,
              })
            }
            awardedAchievements.push(def)
          }
        }
      }

      // Check if total XP crossed any world unlock threshold
      const newXpTotal = prevXpTotal + xpEarned
      const newWorldUnlocked = WORLDS.find((w) => prevXpTotal < w.requiredXp && newXpTotal >= w.requiredXp)

      setState((prev) => ({
        ...prev,
        levelProgress: nextLevelProgress,
        attempts: [attempt, ...prev.attempts].slice(0, 80),
        xpTransactions: nextTransactions.slice(0, 120),
        achievements: nextAchievements,
        streak: nextStreak,
        mastery: {
          ...prev.mastery,
          [mission.topicId]: nextMasteryRecord,
        },
      }))

      return {
        attempt: { ...attempt, xpAwarded: xpEarned },
        passed,
        reasonsFailed,
        xpEarned,
        nextLevelUnlocked,
        awardedAchievements,
        newWorldUnlocked,
      }
    },
    [state, totalXp],
  )

  /** Adaptive Revision Missions recommended from mastery records & missed questions. */
  const adaptiveRevisionMissions = useMemo<Mission[]>(() => {
    const records = Object.values(state.mastery).filter((m) => m.needsRevision)
    return records.map((rec, idx) => {
      const sourceMissions = state.missions.filter((m) => m.topicId === rec.topicId)
      const allTopicQuestions = sourceMissions.flatMap((m) => m.levels.flatMap((l) => l.worksheet.questions))
      const prioritized = [
        ...allTopicQuestions.filter((q) => rec.missedQuestionIds.includes(q.id)),
        ...allTopicQuestions.filter((q) => !rec.missedQuestionIds.includes(q.id)),
      ].slice(0, 3)

      const revMissionId = `rev-${rec.topicId}`
      const revLevelId = `rev-lvl-${rec.topicId}`
      return {
        id: revMissionId,
        worldId: rec.worldId,
        gradeNumber: state.selectedGrade,
        subjectName: rec.subjectName,
        chapterName: 'Adaptive Revision',
        topicId: rec.topicId,
        topicName: rec.topicName,
        title: `Revision: ${rec.topicName}`,
        description: `Targeted practice built from ${rec.repeatedMistakes} past mistake(s). Current mastery: ${rec.masteryScore}%.`,
        missionType: 'revision',
        difficultyTier: rec.currentDifficulty === 'hard' ? 'advanced' : rec.currentDifficulty === 'medium' ? 'intermediate' : 'beginner',
        mapX: 78,
        mapY: 32 + idx * 18,
        sortOrder: 90 + idx,
        xpBonus: 90,
        badgeCode: 'revision_hero',
        levels: [
          {
            id: revLevelId,
            missionId: revMissionId,
            levelNumber: 1,
            title: 'Mastery Recovery Trial',
            difficultyTier: 'intermediate',
            isBossLevel: false,
            rules: {
              passingPercentage: 75,
              minQuestionsAttempted: Math.max(1, prioritized.length),
              requiredAccuracy: 75,
              requirePreviousLevel: false,
              maxRetries: null,
              xpReward: 95,
              achievementCode: 'revision_hero',
            },
            worksheet: {
              id: `rev-ws-${rec.topicId}`,
              missionId: revMissionId,
              levelId: revLevelId,
              title: `${rec.topicName} Recovery Sheet`,
              instructions: 'Focus on previously missed concepts. Reach 75% accuracy to restore mastery.',
              mode: 'practice',
              hintsEnabled: true,
              questions: prioritized.length > 0 ? prioritized : INITIAL_MISSIONS[0].levels[0].worksheet.questions,
            },
          },
        ],
      }
    })
  }, [state.mastery, state.missions, state.selectedGrade])

  const dailyQuests = useMemo<DailyQuest[]>(() => {
    const today = todayIso()
    const todayAttempts = state.attempts.filter((a) => a.completedAt.startsWith(today))
    const todayPassed = todayAttempts.filter((a) => a.passed).length
    const todayHighAcc = todayAttempts.some((a) => a.accuracyPct >= 80) ? 1 : 0
    return [
      {
        id: `dq-questions-${today}`,
        title: 'Answer 3 Verified Questions',
        description: 'Submit 3 graded answers inside any K–12 mission worksheet today.',
        target: 3,
        progress: Math.min(3, state.streak.dailyQuestionsToday),
        xpReward: 40,
        claimed: state.claimedQuestIds.includes(`dq-questions-${today}`),
      },
      {
        id: `dq-pass-${today}`,
        title: 'Clear 1 Mission Level',
        description: 'Meet all passing criteria on any world level today.',
        target: 1,
        progress: Math.min(1, todayPassed),
        xpReward: 60,
        claimed: state.claimedQuestIds.includes(`dq-pass-${today}`),
      },
      {
        id: `dq-acc-${today}`,
        title: 'Precision Scholar (80%+)',
        description: 'Finish any level with at least 80% verified accuracy.',
        target: 1,
        progress: todayHighAcc,
        xpReward: 50,
        claimed: state.claimedQuestIds.includes(`dq-acc-${today}`),
      },
    ]
  }, [state.attempts, state.streak.dailyQuestionsToday, state.claimedQuestIds])

  const weeklyChallenges = useMemo<WeeklyChallenge[]>(() => {
    const passedBosses = state.attempts.filter((a) => {
      if (!a.passed) return false
      const m = state.missions.find((x) => x.id === a.missionId)
      return m?.levels.find((l) => l.id === a.levelId)?.isBossLevel
    }).length

    return [
      {
        id: 'wk-levels-3',
        title: 'Atlas Explorer',
        description: 'Complete 3 verified mission levels this week across any worlds.',
        target: 3,
        progress: Math.min(3, state.streak.weeklyLevelsCompleted),
        xpReward: 150,
        badgeTitle: 'Weekly Pathfinder',
        claimed: state.claimedQuestIds.includes('wk-levels-3'),
      },
      {
        id: 'wk-boss-1',
        title: 'Unit Boss Conqueror',
        description: 'Defeat 1 Unit Boss Battle under challenge rules.',
        target: 1,
        progress: Math.min(1, passedBosses),
        xpReward: 200,
        badgeTitle: 'Citadel Champion',
        claimed: state.claimedQuestIds.includes('wk-boss-1'),
      },
    ]
  }, [state.attempts, state.missions, state.streak.weeklyLevelsCompleted, state.claimedQuestIds])

  const claimQuestReward = useCallback(
    (questId: string, xpReward: number, label: string, sourceType: 'daily_quest' | 'weekly_challenge') => {
      setState((prev) => {
        if (prev.claimedQuestIds.includes(questId)) return prev
        const idemp = `${sourceType}:${questId}`
        if (prev.xpTransactions.some((t) => t.idempotencyKey === idemp)) return prev
        return {
          ...prev,
          claimedQuestIds: [...prev.claimedQuestIds, questId],
          xpTransactions: [
            {
              id: `tx-q-${Date.now()}`,
              sourceType,
              sourceId: questId,
              idempotencyKey: idemp,
              xpDelta: xpReward,
              achievementPointsDelta: 20,
              label,
              createdAt: new Date().toISOString(),
            },
            ...prev.xpTransactions,
          ],
        }
      })
    },
    [],
  )

  /** Teacher Mission Creator actions */
  const saveMission = useCallback((mission: Mission) => {
    setState((prev) => {
      const exists = prev.missions.some((m) => m.id === mission.id)
      return {
        ...prev,
        missions: exists
          ? prev.missions.map((m) => (m.id === mission.id ? mission : m))
          : [...prev.missions, mission],
      }
    })
  }, [])

  const updateLevelRules = useCallback((missionId: string, levelId: string, rules: LevelUnlockRules) => {
    setState((prev) => ({
      ...prev,
      missions: prev.missions.map((m) =>
        m.id !== missionId
          ? m
          : {
              ...m,
              levels: m.levels.map((l) => (l.id === levelId ? { ...l, rules } : l)),
            },
      ),
    }))
  }, [])

  const awardPracticeXp = useCallback((xp: number, reason: string) => {
    if (xp <= 0) return
    const today = todayIso()
    const yesterday = yesterdayIso()
    setState((prev) => {
      const prevStreak = prev.streak
      let nextStreak = prevStreak.currentStreak
      if (prevStreak.lastActiveDate !== today) {
        nextStreak = prevStreak.lastActiveDate === yesterday ? prevStreak.currentStreak + 1 : 1
      }
      return {
        ...prev,
        streak: {
          ...prevStreak,
          currentStreak: nextStreak,
          longestStreak: Math.max(prevStreak.longestStreak, nextStreak),
          lastActiveDate: today,
          dailyQuestionsToday:
            prevStreak.lastActiveDate === today ? prevStreak.dailyQuestionsToday + 1 : 1,
          weeklyXp: prevStreak.weeklyXp + xp,
        },
        xpTransactions: [
          {
            id: `xp-prac-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            sourceType: 'daily_quest' as const,
            sourceId: `practice-${today}`,
            idempotencyKey: `prac-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            xpDelta: xp,
            achievementPointsDelta: 0,
            label: reason,
            createdAt: new Date().toISOString(),
          },
          ...prev.xpTransactions,
        ].slice(0, 120),
      }
    })
  }, [])

  return {
    worlds: WORLDS,
    missions: state.missions,
    adaptiveRevisionMissions,
    achievementDefinitions: ACHIEVEMENT_DEFINITIONS,
    earnedAchievements: state.achievements,
    xpTransactions: state.xpTransactions,
    attempts: state.attempts,
    streak: state.streak,
    masteryRecords: Object.values(state.mastery),
    dailyQuests,
    weeklyChallenges,
    selectedGrade: state.selectedGrade,
    totalXp,
    achievementPoints,
    explorerLevel,
    xpIntoLevel,
    xpForNextLevel,
    isWorldUnlocked,
    getLevelStatus,
    canRetryLevel,
    setSelectedGrade,
    submitLevelCompletion,
    claimQuestReward,
    saveMission,
    updateLevelRules,
    awardPracticeXp,
  }
}
