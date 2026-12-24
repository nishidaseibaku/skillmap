import { currentAssessment, currentAssignments, type Dataset } from './calc'
import type { Assessment, Level, Person, Skill } from './types'

// 同じ人が2人に分かれて登録されているとき、1人にまとめる内容を決める(保存は data.ts の mergePersons)。
// keep = 残す人、other = まとめて一覧から消す人

/** まとめると、どちらかの今の評価と変わるスキル */
export interface MergeLevelChange {
  skill: Skill
  keep?: Level
  other?: Level
  result?: Level
}

export interface MergePlan {
  keep: Person
  other: Person
  /** keep に書き写す評価(評価は上書きできないので、同じ内容の記録を新しく作る) */
  copies: Omit<Assessment, 'id'>[]
  /** 今の評価が other から入る(keep では未評価だった)スキルの数 */
  addedLevels: number
  /** 両方に違う評価があるスキル。評価日の新しい方になる */
  levelChanges: MergeLevelChange[]
  /** keep に付け替える資格・研修・所属の記録 */
  licenseIds: string[]
  trainingIds: string[]
  assignmentIds: string[]
  /** 両方に同じ記録があるため、付け替えない件数(資格・研修) */
  duplicateRecords: number
  /** 両方が今所属しているチーム。keep の所属を残し、早い方の開始日にする */
  startDates: { assignmentId: string; startDate: string }[]
  /** 終える other の所属(keep と同じチームのもの) */
  endAssignmentIds: string[]
  /** keep で未入力の項目に、other の値を入れる */
  personPatch: Partial<Pick<Person, 'empNo' | 'employmentType' | 'yearsOfService' | 'partnerRank'>>
  /** 両方に違う値がある項目。keep の値を残す */
  conflicts: { label: string; keep: string; other: string }[]
  /** メンバーの並びで other を keep に置き換えるチーム */
  memberOrders: { orgId: string; memberOrder: string[] }[]
  /** 更新日を記録するチーム */
  orgIds: string[]
}

const FIELDS = [
  ['empNo', '社員番号'],
  ['employmentType', '雇用区分'],
  ['yearsOfService', '勤続年数'],
  ['partnerRank', 'パートナー区分'],
] as const

export function planMerge(data: Dataset, keepId: string, otherId: string): MergePlan | undefined {
  const keep = data.persons.find((p) => p.id === keepId && p.isActive)
  const other = data.persons.find((p) => p.id === otherId && p.isActive)
  if (!keep || !other || keep.id === other.id) return undefined

  // ---- 評価 ----
  const mine = data.assessments.filter((a) => a.personId === keep.id)
  const theirs = data.assessments.filter((a) => a.personId === other.id)
  const key = (a: Omit<Assessment, 'id'>) => [a.skillId, a.level, a.assessedOn, a.assessor, a.basis].join('\u0000')
  const have = new Set(mine.map(key))
  const copies: MergePlan['copies'] = []
  for (const a of theirs) {
    // 今は取り消されている(未評価の)スキルは写さない。keep の評価まで取り消してしまうため
    if (!currentAssessment(theirs, other.id, a.skillId) || have.has(key(a))) continue
    have.add(key(a))
    const { skillId, level, assessedOn, assessor, basis, createdAt } = a
    copies.push({ personId: keep.id, skillId, level, assessedOn, assessor, basis, createdAt })
  }
  const after: Assessment[] = [...mine, ...copies.map((c, i) => ({ ...c, id: `copy-${i}` }))]
  let addedLevels = 0
  const levelChanges: MergeLevelChange[] = []
  for (const skill of data.skills) {
    const k = currentAssessment(mine, keep.id, skill.id)?.level
    const o = currentAssessment(theirs, other.id, skill.id)?.level
    const result = currentAssessment(after, keep.id, skill.id)?.level
    if (o === undefined) continue
    if (k === undefined && result === o) addedLevels++
    else if (k !== o || result !== o) levelChanges.push({ skill, keep: k, other: o, result })
  }

  // ---- 資格・研修 ----
  let duplicateRecords = 0
  const move = <T extends { id: string; personId: string; isActive: boolean; certificate: unknown }>(
    records: T[],
    same: (r: T) => string,
  ) => {
    const own = new Set(records.filter((r) => r.personId === keep.id && r.isActive).map(same))
    const ids: string[] = []
    for (const r of records) {
      if (r.personId !== other.id) continue
      // 同じ記録が keep にもあれば付け替えない。証明書が付いているものは必ず残す
      if (r.isActive && !r.certificate && own.has(same(r))) duplicateRecords++
      else ids.push(r.id)
    }
    return ids
  }
  const licenseIds = move(data.personLicenses, (l) => [l.name, l.acquiredOn, l.expiresOn ?? ''].join('\u0000'))
  const trainingIds = move(data.trainings, (t) => [t.name, t.attendedOn, t.endDate ?? ''].join('\u0000'))

  // ---- 所属 ----
  const keepOpen = new Map(currentAssignments(data.assignments, keep.id).map((a) => [a.orgId, a]))
  const assignmentIds: string[] = []
  const startDates: MergePlan['startDates'] = []
  const endAssignmentIds: string[] = []
  for (const a of data.assignments) {
    if (a.personId !== other.id) continue
    const own = a.endDate === null ? keepOpen.get(a.orgId) : undefined
    if (!own) {
      assignmentIds.push(a.id)
      continue
    }
    endAssignmentIds.push(a.id)
    if (a.startDate < own.startDate) startDates.push({ assignmentId: own.id, startDate: a.startDate })
  }

  // ---- 人の情報 ----
  const personPatch: MergePlan['personPatch'] = {}
  const conflicts: MergePlan['conflicts'] = []
  for (const [field, label] of FIELDS) {
    const k = keep[field]
    const o = other[field]
    if (o == null || o === '') continue
    if (k == null || k === '') Object.assign(personPatch, { [field]: o })
    else if (k !== o) conflicts.push({ label, keep: String(k), other: String(o) })
  }

  const memberOrders = data.orgs
    .filter((o) => o.memberOrder?.includes(other.id))
    .map((o) => ({
      orgId: o.id,
      memberOrder: [...new Set(o.memberOrder!.map((id) => (id === other.id ? keep.id : id)))],
    }))
  const orgIds = [
    ...new Set([...currentAssignments(data.assignments, other.id), ...keepOpen.values()].map((a) => a.orgId)),
  ]
  return {
    keep, other, copies, addedLevels, levelChanges, licenseIds, trainingIds, assignmentIds, duplicateRecords,
    startDates, endAssignmentIds, personPatch, conflicts, memberOrders, orgIds,
  }
}
