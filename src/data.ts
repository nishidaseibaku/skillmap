import { useEffect, useState } from 'react'
import {
  addDoc,
  collection,
  deleteField,
  doc,
  onSnapshot,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore'
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage'
import { db, storage } from './firebase'
import { activeMembers, currentAssignments, insertAfter, orderMembers, skillImportAssessments, type Dataset, type RosterEntry, type SkillImportPlan } from './calc'
import type { MergePlan } from './mergePerson'
import type { Assessment, Certificate, Frequency, Goal, Level, PartnerRank } from './types'

const NAMES = [
  'persons',
  'departments',
  'orgs',
  'assignments',
  'skills',
  'requirements',
  'assessments',
  'personLicenses',
  'trainings',
  'trainingCourses',
  'skillTabs',
  'licenseTypes',
  'goals',
] as const

const empty = (): Dataset => ({
  persons: [],
  departments: [],
  orgs: [],
  assignments: [],
  skills: [],
  requirements: [],
  assessments: [],
  personLicenses: [],
  trainings: [],
  trainingCourses: [],
  skillTabs: [],
  licenseTypes: [],
  goals: [],
})

export type LoadState =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; data: Dataset }

/**
 * 全コレクションをリアルタイム購読する。
 * MVP はパイロット1チーム規模を想定し全件購読とする(§8.3 のページング設計は規模拡大時に導入)。
 * 保存すると購読経由で画面が自動更新される。
 */
export function useDataset(retryKey: number): LoadState {
  const [state, setState] = useState<LoadState>({ phase: 'loading' })

  useEffect(() => {
    setState({ phase: 'loading' })
    const acc = empty() as unknown as Record<string, unknown[]>
    const seen = new Set<string>()
    let failed = false
    const unsubs = NAMES.map((name) =>
      onSnapshot(
        collection(db, name),
        (snap) => {
          acc[name] = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
          seen.add(name)
          if (!failed && seen.size === NAMES.length) {
            setState({ phase: 'ready', data: { ...(acc as unknown as Dataset) } })
          }
        },
        (err) => {
          failed = true
          setState({ phase: 'error', message: err.message })
        },
      ),
    )
    return () => unsubs.forEach((u) => u())
  }, [retryKey])

  return state
}

export interface NewAssessment {
  personId: string
  skillId: string
  /** null は評価の取り消し(未評価に戻す) */
  level: Level | null
  assessedOn: string
  assessor: string
  basis: string
}

/**
 * チーム画面の更新日を今にする。チーム画面に出る内容を編集したときに、そのチームにだけ呼ぶ。
 * 更新日の記録に失敗しても編集そのものは成功しているので、エラーは表に出さない
 */
export async function touchOrgs(orgIds: (string | null | undefined)[]): Promise<void> {
  const ids = [...new Set(orgIds.filter((x): x is string => !!x))]
  if (ids.length === 0) return
  const now = Date.now()
  try {
    const batch = writeBatch(db)
    for (const id of ids) batch.update(doc(db, 'orgs', id), { updatedAt: now })
    await batch.commit()
  } catch (err) {
    console.warn('更新日を記録できませんでした', err)
  }
}

/** 評価は上書きせず必ず新規ドキュメントとして追記する(§4)。レベルが変わったときだけ呼ぶ */
export async function addAssessment(a: NewAssessment): Promise<void> {
  const body: Omit<Assessment, 'id'> = { ...a, createdAt: Date.now() }
  await addDoc(collection(db, 'assessments'), { ...body, serverCreatedAt: serverTimestamp() })
}

/**
 * 異動: 現所属を終了し新しい所属履歴を開始する(物理削除しない)。2書込みを原子的に行う。
 * currentAssignmentId を渡さなければ、今の所属を残したまま加える(兼務)
 */
export async function transferPerson(args: {
  personId: string
  currentAssignmentId: string | undefined
  toOrgId: string
  date: string
}): Promise<void> {
  const batch = writeBatch(db)
  if (args.currentAssignmentId) {
    batch.update(doc(db, 'assignments', args.currentAssignmentId), { endDate: args.date })
  }
  batch.set(doc(collection(db, 'assignments')), {
    personId: args.personId,
    orgId: args.toOrgId,
    startDate: args.date,
    endDate: null,
    createdAt: Date.now(),
  })
  await batch.commit()
}

/** 所属を終える(兼務をやめるとき)。履歴は残る */
export async function endAssignment(id: string, date: string): Promise<void> {
  await updateDoc(doc(db, 'assignments', id), { endDate: date })
}

export interface SkillInput {
  name: string
  workContent: string
  criteria: string
  important: boolean
  /** CCP・O-PRP に関連する業務 */
  foodSafety: boolean
}

// スキルの管理は各チームのスキル一覧画面で行う。
// スキル本体(skills)とチームの要求(requirements: 適正人数)をあわせて扱う。
// 削除は物理削除せず、チームの要求を無効(isActive: false)にして「外す」(§4)。評価履歴は残る。
const MASTERY_LEVEL = 3 // 習得判定はすべてのスキルでレベル3以上

/** 新しいスキルを作り、このチームの要求スキルとして登録する */
export async function createSkillForTeam(args: {
  skill: SkillInput
  orgId: string
  requiredCount: number
  order: number
  tabId: string | null
  /** 指定すると、afterId の行のすぐ下に入れる(orderedIds はチームの今の並び。まとめて付け直す) */
  placeAfter?: { afterId: string; orderedIds: string[] }
}): Promise<void> {
  const batch = writeBatch(db)
  const skillRef = doc(collection(db, 'skills'))
  const reqRef = doc(collection(db, 'requirements'))
  let order = args.order
  if (args.placeAfter) {
    const next = insertAfter(args.placeAfter.orderedIds, args.placeAfter.afterId, reqRef.id)
    next.forEach((id, i) => {
      if (id === reqRef.id) order = i + 1
      else batch.update(doc(db, 'requirements', id), { order: i + 1 })
    })
  }
  batch.set(skillRef, { ...args.skill, isActive: true })
  batch.set(reqRef, {
    orgId: args.orgId,
    skillId: skillRef.id,
    requiredCount: args.requiredCount,
    masteryLevel: MASTERY_LEVEL,
    isActive: true,
    order,
    tabId: args.tabId,
  })
  await batch.commit()
}

/** スキルの内容と、このチームの適正人数・タブを更新する。変更の履歴は残さない(履歴を残すのは評価のレベルだけ) */
export async function updateSkillAndRequirement(args: {
  skillId: string
  skill: SkillInput
  requirementId: string
  requiredCount: number
  tabId: string | null
}): Promise<void> {
  const batch = writeBatch(db)
  batch.update(doc(db, 'skills', args.skillId), { ...args.skill })
  batch.update(doc(db, 'requirements', args.requirementId), {
    requiredCount: args.requiredCount,
    tabId: args.tabId,
  })
  await batch.commit()
}

/** コアスキルの指定だけを切り替える */
export async function setSkillCore(skillId: string, important: boolean): Promise<void> {
  await updateDoc(doc(db, 'skills', skillId), { important })
}

/** CCP・O-PRP の区分けだけを切り替える */
export async function setSkillFoodSafety(skillId: string, foodSafety: boolean): Promise<void> {
  await updateDoc(doc(db, 'skills', skillId), { foodSafety })
}

// ---- チーム画面のタブ(スキルの分類) ----
// 削除は物理削除せず無効化し、そのタブに入っていたスキルは「未分類」(all タブにだけ表示)に戻す。

export async function addSkillTab(orgId: string, name: string, order: number): Promise<void> {
  await addDoc(collection(db, 'skillTabs'), { orgId, name, order, isActive: true, createdAt: Date.now() })
}

export async function renameSkillTab(id: string, name: string): Promise<void> {
  await updateDoc(doc(db, 'skillTabs', id), { name })
}

/** タブの並び順を保存する(渡した順に 1,2,3…) */
export async function reorderSkillTabs(orderedTabIds: string[]): Promise<void> {
  const batch = writeBatch(db)
  orderedTabIds.forEach((id, i) => batch.update(doc(db, 'skillTabs', id), { order: i + 1 }))
  await batch.commit()
}

/** タブを削除し、入っていたスキル(requirementIds)を未分類に戻す。まとめて原子的に行う */
export async function removeSkillTab(id: string, requirementIds: string[]): Promise<void> {
  const batch = writeBatch(db)
  batch.update(doc(db, 'skillTabs', id), { isActive: false })
  for (const r of requirementIds) batch.update(doc(db, 'requirements', r), { tabId: null })
  await batch.commit()
}

/** このチームの要求スキルから外す */
export async function removeSkillFromTeam(requirementId: string): Promise<void> {
  await updateDoc(doc(db, 'requirements', requirementId), { isActive: false })
}

/** スキルの並び順を保存する(渡した順に 1,2,3…)。1回の書込みで原子的に更新する */
export async function reorderRequirements(orderedRequirementIds: string[]): Promise<void> {
  const batch = writeBatch(db)
  orderedRequirementIds.forEach((id, i) => batch.update(doc(db, 'requirements', id), { order: i + 1 }))
  await batch.commit()
}

// ---- 資格・免許 / 研修受講履歴(人に紐づく) ----
// 物理削除はしない。誤登録は「取り消し」(isActive=false)、更新(再取得)は新しい記録を追加する。

export const MAX_CERTIFICATE_BYTES = 10 * 1024 * 1024

/** 証明書ファイルを Cloud Storage に保存し、Firestore に持たせる参照を返す */
export async function uploadCertificate(personId: string, file: File): Promise<Certificate> {
  try {
    ref(storage, 'check')
  } catch {
    throw new Error('証明書の保存先(Cloud Storage)が有効になっていません。証明書なしで登録するか、管理者に有効化を依頼してください')
  }
  const path = `certificates/${personId}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}`
  await uploadBytes(ref(storage, path), file, { contentType: file.type || undefined })
  return { path, name: file.name }
}

export async function openCertificate(cert: Certificate): Promise<void> {
  window.open(await getDownloadURL(ref(storage, cert.path)), '_blank', 'noopener')
}

export async function addLicense(args: {
  personId: string
  name: string
  acquiredOn: string
  expiresOn: string | null
  file: File | null
}): Promise<void> {
  const certificate = args.file ? await uploadCertificate(args.personId, args.file) : null
  await addDoc(collection(db, 'personLicenses'), {
    personId: args.personId,
    name: args.name,
    acquiredOn: args.acquiredOn,
    expiresOn: args.expiresOn,
    certificate,
    isActive: true,
    createdAt: Date.now(),
  })
}

/**
 * 登録済みの資格・免許を直す(誤記の修正など)。証明書を選んだ場合は追加する。
 * 更新(再取得)は直さずに新しい記録として登録する運用(古い記録は取り消す)
 */
export async function updateLicense(args: {
  id: string
  personId: string
  name: string
  acquiredOn: string
  expiresOn: string | null
  file: File | null
}): Promise<void> {
  const certificate = args.file ? await uploadCertificate(args.personId, args.file) : undefined
  await updateDoc(doc(db, 'personLicenses', args.id), {
    name: args.name,
    acquiredOn: args.acquiredOn,
    expiresOn: args.expiresOn,
    ...(certificate ? { certificate } : {}),
  })
}

/** 研修受講を登録する。修了状況は保存せず、期間(開始日・終了日)から表示時に判定する */
export async function addTraining(args: {
  personId: string
  courseId: string
  name: string
  attendedOn: string
  endDate: string | null
  file: File | null
}): Promise<void> {
  const certificate = args.file ? await uploadCertificate(args.personId, args.file) : null
  await addDoc(collection(db, 'trainings'), {
    personId: args.personId,
    courseId: args.courseId,
    name: args.name,
    attendedOn: args.attendedOn,
    endDate: args.endDate,
    certificate,
    isActive: true,
    createdAt: Date.now(),
  })
}

/**
 * 登録済みの研修受講の期間を直す(期間の延長・日程変更など)。証明書を選んだ場合は追加する。
 * 旧形式の記録も、期間を保存した時点で手入力の修了状況を外し、期間からの自動判定に切り替える
 */
export async function updateTraining(args: {
  id: string
  personId: string
  attendedOn: string
  endDate: string | null
  file: File | null
}): Promise<void> {
  const certificate = args.file ? await uploadCertificate(args.personId, args.file) : undefined
  await updateDoc(doc(db, 'trainings', args.id), {
    attendedOn: args.attendedOn,
    endDate: args.endDate,
    completion: deleteField(),
    ...(certificate ? { certificate } : {}),
  })
}

// ---- 研修マスタ(研修名の選択肢) ----
// 削除は物理削除せず無効化する。同じ名前を追加し直したときは、無効化したものを戻す。

export async function addTrainingCourse(name: string, existingInactiveId?: string): Promise<void> {
  if (existingInactiveId) {
    await updateDoc(doc(db, 'trainingCourses', existingInactiveId), { isActive: true })
  } else {
    // 新しい研修は一番右(最後)に並べる
    await addDoc(collection(db, 'trainingCourses'), { name, isActive: true, createdAt: Date.now(), order: Date.now() })
  }
}

/** 研修の並び順を保存する(渡した順に 1, 2, 3…) */
export async function reorderTrainingCourses(orderedIds: string[]): Promise<void> {
  const batch = writeBatch(db)
  orderedIds.forEach((id, i) => batch.update(doc(db, 'trainingCourses', id), { order: i + 1 }))
  await batch.commit()
}

/** 研修の推奨受講時期(入社◯年目〜◯年目)。未入力は null */
export async function setCourseRecommendation(id: string, from: number | null, to: number | null): Promise<void> {
  await updateDoc(doc(db, 'trainingCourses', id), { recommendedFrom: from, recommendedTo: to })
}

/** パートナー区分(研修画面で選ぶ)。未設定は null */
export async function setPartnerRank(personId: string, rank: PartnerRank | null): Promise<void> {
  await updateDoc(doc(db, 'persons', personId), { partnerRank: rank })
}

/** アシスタント対象作業の印を付け外しする。表示用の印なので版は増やさない */
export async function setSkillAssistant(skillId: string, assistant: boolean): Promise<void> {
  await updateDoc(doc(db, 'skills', skillId), { assistant })
}

/** 作業の頻度。表示用の項目なので版は増やさない。未設定は null */
export async function setSkillFrequency(skillId: string, frequency: Frequency | null): Promise<void> {
  await updateDoc(doc(db, 'skills', skillId), { frequency })
}

/** 勤続年数(手入力)。未入力は null */
export async function setYearsOfService(personId: string, years: number | null): Promise<void> {
  await updateDoc(doc(db, 'persons', personId), { yearsOfService: years })
}

export async function removeTrainingCourse(id: string): Promise<void> {
  await updateDoc(doc(db, 'trainingCourses', id), { isActive: false })
}

// ---- 資格マスタ(資格名の選択肢) ----
// 研修マスタと同じく、削除は無効化。同じ名前を追加し直したときは、無効化したものを戻す。

export async function addLicenseType(name: string, existingInactiveId?: string): Promise<void> {
  if (existingInactiveId) {
    await updateDoc(doc(db, 'licenseTypes', existingInactiveId), { isActive: true, order: Date.now() })
  } else {
    await addDoc(collection(db, 'licenseTypes'), { name, isActive: true, createdAt: Date.now(), order: Date.now() })
  }
}

/** 資格の並び順を保存する(渡した順に 1, 2, 3…) */
export async function reorderLicenseTypes(orderedIds: string[]): Promise<void> {
  const batch = writeBatch(db)
  orderedIds.forEach((id, i) => batch.update(doc(db, 'licenseTypes', id), { order: i + 1 }))
  await batch.commit()
}

export async function removeLicenseType(id: string): Promise<void> {
  await updateDoc(doc(db, 'licenseTypes', id), { isActive: false })
}

// ---- 人財育成の目標(KGI・KPI) ----
// 削除は無効化(isActive=false)。

export type GoalInput = Pick<Goal, 'kind' | 'orgId' | 'title' | 'metric' | 'target' | 'current' | 'unit' | 'dueDate'>

export async function addGoal(input: GoalInput): Promise<void> {
  const now = Date.now()
  await addDoc(collection(db, 'goals'), { ...input, isActive: true, createdAt: now, updatedAt: now })
}

export async function updateGoal(id: string, input: GoalInput): Promise<void> {
  await updateDoc(doc(db, 'goals', id), { ...input, updatedAt: Date.now() })
}

export async function removeGoal(id: string): Promise<void> {
  await updateDoc(doc(db, 'goals', id), { isActive: false, updatedAt: Date.now() })
}

export async function cancelRecord(kind: 'personLicenses' | 'trainings', id: string): Promise<void> {
  await updateDoc(doc(db, kind, id), { isActive: false })
}

// ---- 人財・チームの追加 ----

/** 新しい人財を登録し、同時にチームへ配属する(所属履歴を開始)。2書込みを原子的に行う */
export async function addPersonToTeam(args: {
  empNo: string
  name: string
  employmentType: string
  orgId: string
  startDate: string
}): Promise<void> {
  const batch = writeBatch(db)
  const personRef = doc(collection(db, 'persons'))
  batch.set(personRef, {
    empNo: args.empNo,
    name: args.name,
    employmentType: args.employmentType,
    isActive: true,
  })
  batch.set(doc(collection(db, 'assignments')), {
    personId: personRef.id,
    orgId: args.orgId,
    startDate: args.startDate,
    endDate: null,
    createdAt: Date.now(),
  })
  await batch.commit()
}

/**
 * 名簿をまとめて登録する。新しい人は人財と所属履歴を作り、別のチームにいる人は今の所属を終えて移すか、兼務として加える。
 * すでにそのチームにいる人は何もしない。書込みが多いときは 400 件ずつに分けて保存する。
 */
export async function registerRoster(
  data: Dataset,
  entries: RosterEntry[],
  date: string,
): Promise<{ added: number; moved: number; joined: number; same: number }> {
  const result = { added: 0, moved: 0, joined: 0, same: 0 }
  let batch = writeBatch(db)
  let ops = 0
  const flushIfFull = async () => {
    if (ops >= 400) {
      await batch.commit()
      batch = writeBatch(db)
      ops = 0
    }
  }
  const touched: string[] = []
  // 名簿の中で2チームに書いた新しい人は、1人だけ作る
  const newIds = new Map<string, string>()
  for (const e of entries) {
    if (e.action === 'same') {
      result.same++
      continue
    }
    let personId = e.person?.id ?? newIds.get(e.key)
    if (!personId) {
      const ref = doc(collection(db, 'persons'))
      batch.set(ref, { empNo: e.empNo, name: e.name, employmentType: '', isActive: true })
      personId = ref.id
      newIds.set(e.key, ref.id)
      ops++
      result.added++
    } else if (e.action === 'move') {
      for (const cur of currentAssignments(data.assignments, personId)) {
        if (!e.fromOrgs.some((o) => o.id === cur.orgId)) continue
        batch.update(doc(db, 'assignments', cur.id), { endDate: date })
        ops++
        touched.push(cur.orgId)
      }
      result.moved++
    } else {
      result.joined++
    }
    batch.set(doc(collection(db, 'assignments')), { personId, orgId: e.org.id, startDate: date, endDate: null, createdAt: Date.now() })
    ops++
    touched.push(e.org.id)
    await flushIfFull()
  }
  if (ops > 0) await batch.commit()
  await touchOrgs(touched)
  return result
}

/**
 * Excel のスキルマップを取り込む。
 * - 新しい人は人財を作り、このチームに配属する。別のチームの人は、今の所属を残したままこのチームにも加える(兼務)
 * - 新しいスキルは版1を作り、このチームの要求スキルとして末尾に追加する(コア・CCP/O-PRP は付けない)
 * - すでにあるスキルは頻度と適正人数を更新する(内容は同じなので版は増やさない)
 * - 評価は今のレベルと違うマスだけ追記する(評価者は空欄、根拠は「Excel から取込」)
 * 書込みが多いときは 400 件ずつに分けて保存する。
 */
export async function registerSkillImport(
  data: Dataset,
  orgId: string,
  plan: SkillImportPlan,
  assessedOn: string,
  /** 取り込んだスキルを入れるタブ(null はタブに入れない＝all にだけ出る) */
  tabId: string | null = null,
): Promise<{ newPeople: number; joined: number; newSkills: number; updatedSkills: number; assessments: number }> {
  const result = { newPeople: 0, joined: 0, newSkills: 0, updatedSkills: 0, assessments: 0 }
  let batch = writeBatch(db)
  let ops = 0
  const step = async (n = 1) => {
    ops += n
    if (ops >= 400) {
      await batch.commit()
      batch = writeBatch(db)
      ops = 0
    }
  }
  const personIds = plan.people.map((p) => p.person?.id)
  for (const [i, p] of plan.people.entries()) {
    if (p.person) {
      if (p.status === 'team') continue
      batch.set(doc(collection(db, 'assignments')), { personId: p.person.id, orgId, startDate: assessedOn, endDate: null, createdAt: Date.now() })
      result.joined++
      await step()
      continue
    }
    const ref = doc(collection(db, 'persons'))
    batch.set(ref, { empNo: '', name: p.name, employmentType: '', isActive: true })
    batch.set(doc(collection(db, 'assignments')), { personId: ref.id, orgId, startDate: assessedOn, endDate: null, createdAt: Date.now() })
    personIds[i] = ref.id
    result.newPeople++
    await step(2)
  }
  let order = Math.max(0, ...data.requirements.filter((r) => r.orgId === orgId && r.isActive).map((r) => r.order ?? 0))
  const skillIds: string[] = []
  for (const row of plan.rows) {
    if (row.existing) {
      const { skill, requirement } = row.existing
      skillIds.push(skill.id)
      if ((skill.frequency ?? null) !== row.frequency) {
        batch.update(doc(db, 'skills', skill.id), { frequency: row.frequency })
        await step()
      }
      // タブ未分類のスキルだけ選んだタブへ入れる(すでに別のタブに入れたスキルは動かさない)
      const moveTab = tabId && !requirement.tabId
      if (requirement.requiredCount !== row.requiredCount || moveTab) {
        batch.update(doc(db, 'requirements', requirement.id), {
          requiredCount: row.requiredCount,
          ...(moveTab ? { tabId } : {}),
        })
        await step()
      }
      result.updatedSkills++
      continue
    }
    const content = { name: row.name, workContent: row.workContent, criteria: row.criteria, important: false, foodSafety: false }
    const ref = doc(collection(db, 'skills'))
    batch.set(ref, { ...content, frequency: row.frequency, isActive: true })
    batch.set(doc(collection(db, 'requirements')), {
      orgId,
      skillId: ref.id,
      requiredCount: row.requiredCount,
      masteryLevel: MASTERY_LEVEL,
      isActive: true,
      order: ++order,
      tabId,
    })
    skillIds.push(ref.id)
    result.newSkills++
    await step(2)
  }
  for (const a of skillImportAssessments(data, plan)) {
    const personId = personIds[a.personIndex]
    if (!personId) continue
    batch.set(doc(collection(db, 'assessments')), {
      personId,
      skillId: skillIds[a.rowIndex],
      level: a.level,
      assessedOn,
      assessor: '',
      basis: 'Excel から取込',
      createdAt: Date.now(),
      serverCreatedAt: serverTimestamp(),
    })
    result.assessments++
    await step()
  }
  // チーム画面の氏名の並びを Excel の順にする(Excel に無いメンバーは今の並びのまま後ろへ)
  const org = data.orgs.find((o) => o.id === orgId)
  const excelIds = personIds.filter((id): id is string => !!id)
  if (excelIds.length) {
    const rest = orderMembers(activeMembers(data.persons, data.assignments, orgId), org?.memberOrder)
      .map((p) => p.id)
      .filter((id) => !excelIds.includes(id))
    batch.update(doc(db, 'orgs', orgId), { memberOrder: [...excelIds, ...rest] })
    ops++
  }
  if (ops > 0) await batch.commit()
  await touchOrgs([orgId])
  return result
}

/** チームを追加する(部門の末尾に置く)。戻り値は新しいチームのID(追加後にそのチームの画面を開くため) */
export async function addOrg(name: string, departmentId: string | null, order: number): Promise<string> {
  const ref = await addDoc(collection(db, 'orgs'), { name, isActive: true, departmentId, order })
  return ref.id
}

// ---- 部門・チームの編集(名前の変更・部門の移動・並べ替え・削除) ----
// 削除は物理削除せず isActive=false にする。チームの所属履歴・評価・スキルは残る。

export async function renameDepartment(id: string, name: string): Promise<void> {
  await updateDoc(doc(db, 'departments', id), { name })
}

export async function renameOrg(id: string, name: string): Promise<void> {
  await updateDoc(doc(db, 'orgs', id), { name })
}

/** チームを別の部門へ移す(移した先の末尾に置く)。null は部門なし */
export async function moveOrg(id: string, departmentId: string | null, order: number): Promise<void> {
  await updateDoc(doc(db, 'orgs', id), { departmentId, order })
}

/** 部門の並び順を保存する(渡した順に 1, 2, 3…) */
export async function reorderDepartments(orderedIds: string[]): Promise<void> {
  const batch = writeBatch(db)
  orderedIds.forEach((id, i) => batch.update(doc(db, 'departments', id), { order: i + 1 }))
  await batch.commit()
}

/** 部門内のチームの並び順を保存する(渡した順に 1, 2, 3…) */
export async function reorderOrgs(orderedIds: string[]): Promise<void> {
  const batch = writeBatch(db)
  orderedIds.forEach((id, i) => batch.update(doc(db, 'orgs', id), { order: i + 1 }))
  await batch.commit()
}

/** チームを部門に置く。部門を移すときも同じ部門内の並べ替えにも使う。orderedIds はその部門のチームの新しい並び(このチームを含む) */
export async function placeOrg(orgId: string, departmentId: string | null, orderedIds: string[]): Promise<void> {
  const batch = writeBatch(db)
  batch.update(doc(db, 'orgs', orgId), { departmentId })
  orderedIds.forEach((id, i) => batch.update(doc(db, 'orgs', id), { order: i + 1 }))
  await batch.commit()
}

export async function addDepartment(name: string, order: number): Promise<void> {
  await addDoc(collection(db, 'departments'), { name, order, isActive: true })
}

export async function removeDepartment(id: string): Promise<void> {
  await updateDoc(doc(db, 'departments', id), { isActive: false })
}

export async function removeOrg(id: string): Promise<void> {
  await updateDoc(doc(db, 'orgs', id), { isActive: false })
}

/** 氏名・社員番号・雇用区分を更新する */
export async function updatePerson(
  id: string,
  input: { empNo: string; name: string; employmentType: string },
): Promise<void> {
  await updateDoc(doc(db, 'persons', id), input)
}

/**
 * 2人に分かれて登録された同じ人を1人にまとめる(内容は planMerge で決める)。
 * 評価を先に書き写し、付け替えと other の無効化は最後に1回でまとめて行う。
 * 途中で失敗しても other は残り、もう一度行えば写し終えた評価は飛ばすので二重にならない。
 */
export async function mergePersons(plan: MergePlan, date: string): Promise<void> {
  for (let i = 0; i < plan.copies.length; i += 400) {
    const batch = writeBatch(db)
    for (const a of plan.copies.slice(i, i + 400)) {
      batch.set(doc(collection(db, 'assessments')), { ...a, serverCreatedAt: serverTimestamp() })
    }
    await batch.commit()
  }
  const batch = writeBatch(db)
  const personId = plan.keep.id
  for (const id of plan.licenseIds) batch.update(doc(db, 'personLicenses', id), { personId })
  for (const id of plan.trainingIds) batch.update(doc(db, 'trainings', id), { personId })
  for (const id of plan.assignmentIds) batch.update(doc(db, 'assignments', id), { personId })
  for (const s of plan.startDates) batch.update(doc(db, 'assignments', s.assignmentId), { startDate: s.startDate })
  for (const id of plan.endAssignmentIds) batch.update(doc(db, 'assignments', id), { endDate: date })
  for (const o of plan.memberOrders) batch.update(doc(db, 'orgs', o.orgId), { memberOrder: o.memberOrder })
  if (Object.keys(plan.personPatch).length > 0) batch.update(doc(db, 'persons', personId), plan.personPatch)
  batch.update(doc(db, 'persons', plan.other.id), { isActive: false, mergedInto: personId })
  await batch.commit()
  await touchOrgs(plan.orgIds)
}

/** 人を削除する(物理削除せず isActive=false)。現所属(兼務先も)はその日付で終える。まとめて原子的に行う */
export async function removePerson(id: string, currentAssignmentIds: string[], date: string): Promise<void> {
  const batch = writeBatch(db)
  batch.update(doc(db, 'persons', id), { isActive: false })
  for (const a of currentAssignmentIds) batch.update(doc(db, 'assignments', a), { endDate: date })
  await batch.commit()
}
