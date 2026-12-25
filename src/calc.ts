import type {
  Assessment,
  Assignment,
  Department,
  Level,
  LicenseType,
  Goal,
  Frequency,
  Org,
  Person,
  PersonLicense,
  Requirement,
  Skill,
  SkillTab,
  Training,
  TrainingCourse,
  TrainingStatus,
} from './types'
import { FREQUENCIES } from './types'

export interface Dataset {
  persons: Person[]
  departments: Department[]
  orgs: Org[]
  assignments: Assignment[]
  skills: Skill[]
  requirements: Requirement[]
  assessments: Assessment[]
  personLicenses: PersonLicense[]
  trainings: Training[]
  trainingCourses: TrainingCourse[]
  skillTabs: SkillTab[]
  licenseTypes: LicenseType[]
  goals: Goal[]
}

/** 同一人物×スキルの最新の評価 */
/** レベルが付いている評価(取り消しの記録ではないもの) */
export type RatedAssessment = Assessment & { level: Level }

/** 現在の評価。最新の記録が取り消しなら未評価(undefined) */
export function currentAssessment(
  assessments: Assessment[],
  personId: string,
  skillId: string,
): RatedAssessment | undefined {
  let best: Assessment | undefined
  for (const a of assessments) {
    if (a.personId !== personId || a.skillId !== skillId) continue
    if (
      !best ||
      a.assessedOn > best.assessedOn ||
      (a.assessedOn === best.assessedOn && a.createdAt > best.createdAt)
    ) {
      best = a
    }
  }
  return best && best.level !== null ? (best as RatedAssessment) : undefined
}

/** 現在の所属(兼務していれば複数)。所属した日の早い順で、先頭を主な所属として扱う */
export function currentAssignments(assignments: Assignment[], personId: string): Assignment[] {
  return assignments
    .filter((a) => a.personId === personId && a.endDate === null)
    .sort(
      (a, b) =>
        a.startDate.localeCompare(b.startDate) || (a.createdAt ?? 0) - (b.createdAt ?? 0) || a.id.localeCompare(b.id),
    )
}

/** 主な所属 */
export function currentAssignment(assignments: Assignment[], personId: string): Assignment | undefined {
  return currentAssignments(assignments, personId)[0]
}

/** 現在所属しているチーム(兼務していれば複数)。先頭が主な所属 */
export function currentOrgs(data: Pick<Dataset, 'assignments' | 'orgs'>, personId: string): Org[] {
  return currentAssignments(data.assignments, personId)
    .map((a) => data.orgs.find((o) => o.id === a.orgId))
    .filter((o): o is Org => !!o)
}

/** 所属の表示。兼務は「・」でつなぐ */
export function orgLabels(data: Dataset, orgs: Org[]): string {
  return orgs.length ? orgs.map((o) => orgLabel(data, o)).join('・') : orgLabel(data, undefined)
}

/** 同じチームに、同じ氏名で登録されている人(本人を含まない)。別のチームにいる同じ氏名の人は含まない */
export function teamTwins(data: Dataset, person: Person): Person[] {
  const mine = new Set(currentAssignments(data.assignments, person.id).map((a) => a.orgId))
  return sameNamePersons(data, person.name).filter(
    (p) => p.id !== person.id && currentAssignments(data.assignments, p.id).some((a) => mine.has(a.orgId)),
  )
}

/** 氏名が同じ在籍者(空白の有無は無視する) */
export function sameNamePersons(data: Dataset, name: string): Person[] {
  const n = squash(name)
  return n ? data.persons.filter((p) => p.isActive && squash(p.name) === n) : []
}

/** 現在そのチームに所属している在籍者(所属履歴が開いているもの) */
/** 社員番号が同じか。前後の空白と、数字の先頭の0の違い(0001 と 00001)は無視する */
export function sameEmpNo(a: string, b: string): boolean {
  const norm = (s: string) => s.trim().replace(/^0+(?=\d)/, '')
  return norm(a) === norm(b)
}

/** メンバーをチームの並び(memberOrder)の順に並べる。並びに無い人は後ろに元の順(社員番号順)で */
export function orderMembers(members: Person[], order: string[] | undefined): Person[] {
  if (!order?.length) return members
  const rank = new Map(order.map((id, i) => [id, i]))
  return members
    .map((p, i) => ({ p, i }))
    .sort((a, b) => (rank.get(a.p.id) ?? Infinity) - (rank.get(b.p.id) ?? Infinity) || a.i - b.i)
    .map((x) => x.p)
}

export function activeMembers(
  persons: Person[],
  assignments: Assignment[],
  orgId: string,
): Person[] {
  const ids = new Set(
    assignments.filter((a) => a.orgId === orgId && a.endDate === null).map((a) => a.personId),
  )
  return persons.filter((p) => p.isActive && ids.has(p.id)).sort((a, b) => a.empNo.localeCompare(b.empNo))
}

export type SkillStatus = 'none' | 'single' | 'short' | 'ok'

export interface TeamSkillRow {
  requirement: Requirement
  skill: Skill
  masteredCount: number
  /** Max(適正人数 − 習得人数, 0) */
  shortage: number
  status: SkillStatus
}

/**
 * チームのスキル行を作る。
 * - none  : 適正人数1以上で習得者0名(重大)
 * - single: 重要スキルで習得者1名以下(属人化)。none に該当するものは none を優先
 * - short : 適正人数に不足
 */
export function teamSkillRows(data: Dataset, orgId: string): TeamSkillRow[] {
  const members = activeMembers(data.persons, data.assignments, orgId)
  const skillById = new Map(data.skills.map((s) => [s.id, s]))
  const rows: TeamSkillRow[] = []
  for (const req of data.requirements) {
    if (req.orgId !== orgId || !req.isActive) continue
    const skill = skillById.get(req.skillId)
    if (!skill || !skill.isActive) continue
    const masteredCount = members.filter((m) => {
      const cur = currentAssessment(data.assessments, m.id, skill.id)
      return cur !== undefined && cur.level >= req.masteryLevel
    }).length
    const shortage = Math.max(req.requiredCount - masteredCount, 0)
    let status: SkillStatus = 'ok'
    if (req.requiredCount >= 1 && masteredCount === 0) status = 'none'
    else if (skill.important && masteredCount <= 1) status = 'single'
    else if (shortage > 0) status = 'short'
    rows.push({ requirement: req, skill, masteredCount, shortage, status })
  }
  return rows.sort(
    (a, b) =>
      (a.requirement.order ?? Infinity) - (b.requirement.order ?? Infinity) ||
      a.skill.name.localeCompare(b.skill.name, 'ja'),
  )
}

export interface PersonSkillRow {
  skill: Skill
  /** 現所属の要求。現所属外のスキルは undefined */
  requirement?: Requirement
  level?: Level
  achieved: boolean
  /** このスキルを使っているチーム(「どこのチームのスキルか」の表示用)。現所属の要求スキルなら、そのうち現所属のチームだけ */
  teams: Org[]
}

/**
 * スキルを使っているチーム。いま要求スキルにしているチームを優先し、どこも使っていなければ
 * 過去に要求スキルにしていた(外した)チームを返す。チームは表示名の順
 */
export function skillTeams(data: Dataset, skillId: string): Org[] {
  const orgById = new Map(data.orgs.filter((o) => o.isActive).map((o) => [o.id, o]))
  const pick = (active: boolean) => [
    ...new Set(
      data.requirements
        .filter((r) => r.skillId === skillId && r.isActive === active)
        .map((r) => orgById.get(r.orgId))
        .filter((o): o is Org => o !== undefined),
    ),
  ]
  const teams = pick(true)
  return (teams.length ? teams : pick(false)).sort((a, b) => orgLabel(data, a).localeCompare(orgLabel(data, b), 'ja'))
}

export interface PersonView {
  currentOrg?: Org
  /** 現所属のチーム(兼務していれば複数)。先頭が currentOrg */
  currentOrgs: Org[]
  /** 現所属チーム(兼務先を含む)の要求スキル */
  required: PersonSkillRow[]
  /** 要求スキルを現所属のチームごとに分けたもの。並びはチーム画面(all)と同じ。両方のチームで使うスキルは両方に出す */
  requiredByOrg: { org: Org; rows: PersonSkillRow[] }[]
  /** 現所属の要求にはないが、評価を持つスキル(過去所属・他チームで取得した能力) */
  retained: PersonSkillRow[]
  /** 現所属の要求スキルのうち基準を満たす割合(0〜1)。要求が無ければ undefined */
  achievementRate?: number
}

/** 評価できる人の最低レベル(指導可) */
export const ASSESSOR_LEVEL = 4

/**
 * そのスキルを評価できる人: 評価される人と同じチーム(現所属。兼務先を含む)の在籍者で、
 * そのスキルの現在の評価がレベル4(指導可)の人。本人は除く。氏名順。
 * 評価される人に現所属が無いときは空(自由記入にする)
 */
export function skillAssessors(data: Dataset, skillId: string, personId: string): Person[] {
  const mates = new Set(
    currentAssignments(data.assignments, personId).flatMap((a) =>
      activeMembers(data.persons, data.assignments, a.orgId).map((p) => p.id),
    ),
  )
  return data.persons
    .filter((p) => mates.has(p.id) && p.id !== personId)
    .filter((p) => (currentAssessment(data.assessments, p.id, skillId)?.level ?? 0) >= ASSESSOR_LEVEL)
    .sort((a, b) => a.name.localeCompare(b.name, 'ja'))
}

export interface SkillHolder {
  person: Person
  level: Level
  /** 現所属(兼務していれば複数。無ければ空) */
  orgs: Org[]
}

/**
 * そのスキルの評価(1〜4)がある人。全チームが対象。
 * 別のチームで登録した「スキル名・作業内容が同じスキル」も同じスキルとして数える(チームごとに別登録されているため)。
 * 在籍者だけ。同じ人に複数あれば高いほう。レベルの高い順 → 氏名順
 */
export function skillHolders(data: Dataset, skill: Skill): SkillHolder[] {
  const key = (s: Skill) => `${skillNameKey(s.name)}\u0000${(s.workContent ?? '').trim()}`
  const sameIds = data.skills.filter((s) => s.id === skill.id || (s.isActive && key(s) === key(skill))).map((s) => s.id)
  const out: SkillHolder[] = []
  for (const person of data.persons) {
    if (!person.isActive) continue
    let level: Level | undefined
    for (const id of sameIds) {
      const l = currentAssessment(data.assessments, person.id, id)?.level
      if (l !== undefined && (level === undefined || l > level)) level = l
    }
    if (level === undefined) continue
    out.push({ person, level, orgs: currentOrgs(data, person.id) })
  }
  return out.sort((a, b) => b.level - a.level || a.person.name.localeCompare(b.person.name, 'ja'))
}

export function personView(data: Dataset, personId: string): PersonView {
  const orgs = currentOrgs(data, personId)
  const orgIds = new Set(orgs.map((o) => o.id))
  const reqs = data.requirements.filter((r) => orgIds.has(r.orgId) && r.isActive)
  const reqBySkill = new Map(reqs.map((r) => [r.skillId, r]))
  const mk = (skill: Skill, requirement = reqBySkill.get(skill.id)): PersonSkillRow => {
    const level = currentAssessment(data.assessments, personId, skill.id)?.level
    return {
      skill,
      requirement,
      level,
      achieved: requirement !== undefined && level !== undefined && level >= requirement.masteryLevel,
      teams: requirement
        ? orgs.filter((o) => reqs.some((r) => r.skillId === skill.id && r.orgId === o.id))
        : skillTeams(data, skill.id),
    }
  }
  // 同じスキル名(作業内容ごとに分けたスキル)は作業内容の順に並べる
  const byName = (a: PersonSkillRow, b: PersonSkillRow) =>
    a.skill.name.localeCompare(b.skill.name, 'ja') ||
    (a.skill.workContent ?? '').localeCompare(b.skill.workContent ?? '', 'ja')

  const activeSkills = data.skills.filter((s) => s.isActive)
  const required = activeSkills.filter((s) => reqBySkill.has(s.id)).map((s) => mk(s)).sort(byName)
  const retained = activeSkills
    .filter((s) => !reqBySkill.has(s.id))
    .map((s) => mk(s))
    .filter((r) => r.level !== undefined)
    .sort(byName)
  const achievementRate = required.length
    ? required.filter((r) => r.achieved).length / required.length
    : undefined
  const requiredByOrg = orgs
    .map((org) => ({
      org,
      rows: groupRowsByTab(clusterByName(teamSkillRows(data, org.id)), teamTabs(data, org.id)).flatMap((g) =>
        g.rows.map((r) => mk(r.skill, r.requirement)),
      ),
    }))
    .filter((g) => g.rows.length > 0)
  return { currentOrg: orgs[0], currentOrgs: orgs, required, requiredByOrg, retained, achievementRate }
}

export function summarize(rows: TeamSkillRow[]) {
  return {
    none: rows.filter((r) => r.status === 'none').length,
    single: rows.filter((r) => r.status === 'single').length,
    short: rows.filter((r) => r.shortage > 0).length,
    total: rows.length,
  }
}

/** ids から from を取り出し、to の前(after=false)または後(after=true)へ移した並びを返す */
export function moveId(ids: string[], from: string, to: string, after: boolean): string[] {
  if (from === to) return ids
  const rest = ids.filter((x) => x !== from)
  const idx = rest.indexOf(to)
  if (idx < 0) return ids
  rest.splice(after ? idx + 1 : idx, 0, from)
  return rest
}

/** スキル名をまとめる単位(前後の空白は無視) */
export const skillNameKey = (name: string) => name.trim()

/** 作業内容のまとまりのキー(スキル名+作業内容)。作業内容が空の行は1行ずつ(id)で別扱い */
export function workGroupKey(skill: { name: string; workContent?: string }, id: string): string {
  const w = (skill.workContent ?? '').trim()
  return w ? `${skillNameKey(skill.name)}\u0000${w}` : `\u0001${id}`
}

/**
 * 複数の行(作業内容のまとまり)をまとめて動かす。target のまとまりの前(後)に入れる。
 * target が block に含まれるとき・見つからないときは元のまま
 */
export function moveBlock(order: string[], block: string[], target: string[], after: boolean): string[] {
  const moving = new Set(block)
  if (block.length === 0 || target.some((id) => moving.has(id))) return order
  const rest = order.filter((id) => !moving.has(id))
  const idx = rest.indexOf(after ? target[target.length - 1] : target[0])
  if (idx < 0) return order
  rest.splice(after ? idx + 1 : idx, 0, ...block.filter((id) => order.includes(id)))
  return rest
}

/** newId を afterId のすぐ後ろに入れた並び(afterId が無ければ末尾) */
export function insertAfter(order: string[], afterId: string, newId: string): string[] {
  const rest = order.filter((id) => id !== newId)
  const idx = rest.indexOf(afterId)
  rest.splice(idx < 0 ? rest.length : idx + 1, 0, newId)
  return rest
}

/**
 * 同じスキル名の行を、最初に出てくる位置に寄せて並べる(離れていてもまとめる)。
 * 名前ごとの中、名前どうしの順は元の並び順のまま
 */
export function clusterByName<T extends { skill: { name: string; workContent?: string } }>(rows: T[]): T[] {
  // 同じスキル名の中では、さらに同じ作業内容を寄せる(作業内容が空の行は寄せない)
  return clusterBy(clusterBy(rows, (r) => skillNameKey(r.skill.name)), (r, i) => workKey(r, i))
}

/** 作業内容をまとめる単位。スキル名+作業内容。作業内容が空の行は1行ずつ別扱い */
function workKey(r: { skill: { name: string; workContent?: string } }, i: number): string {
  const w = (r.skill.workContent ?? '').trim()
  return w ? `${skillNameKey(r.skill.name)}\u0000${w}` : `\u0001${i}`
}

/** 同じキーの行を最初に出てくる位置に寄せる(それ以外の順は変えない) */
function clusterBy<T>(rows: T[], key: (r: T, i: number) => string): T[] {
  const byKey = new Map<string, T[]>()
  rows.forEach((r, i) => {
    const k = key(r, i)
    const list = byKey.get(k)
    if (list) list.push(r)
    else byKey.set(k, [r])
  })
  return [...byKey.values()].flat()
}

/**
 * スキル行の並び替え。同じ名前の中なら1行だけ動かす。別の名前へ動かすときは、
 * 同じ名前の行をまとめて動かし、移動先の名前のまとまりの前(後)に入れる
 */
export function moveSkillRow(
  order: string[],
  nameOf: (id: string) => string,
  from: string,
  to: string,
  after: boolean,
): string[] {
  if (from === to) return order
  const key = (id: string) => skillNameKey(nameOf(id))
  if (key(from) === key(to)) return moveId(order, from, to, after)
  const block = order.filter((id) => key(id) === key(from))
  const rest = order.filter((id) => key(id) !== key(from))
  const targets = rest.filter((id) => key(id) === key(to))
  if (targets.length === 0) return order
  const idx = rest.indexOf(after ? targets[targets.length - 1] : targets[0])
  rest.splice(after ? idx + 1 : idx, 0, ...block)
  return rest
}

export type ExpiryState = 'none' | 'ok' | 'soon' | 'expired'

/** 有効期限の状態。期限切れ、または `soonDays` 日以内に切れるものを警告対象にする */
export function expiryState(expiresOn: string | null, todayIso: string, soonDays = 60): ExpiryState {
  if (!expiresOn) return 'none'
  if (expiresOn < todayIso) return 'expired'
  const diff = (Date.parse(expiresOn) - Date.parse(todayIso)) / 86_400_000
  return diff <= soonDays ? 'soon' : 'ok'
}

export interface TeamStat {
  key: string
  label: string
  /** 表示する値。算出できない場合は undefined(カードには「—」と出す) */
  rate?: number
  /** 値の内訳(例: 「充足 1 / コア 2」) */
  detail: string
}

/**
 * チーム上部のカードに出す集計値。新しい集計を足すときはここに追加する(画面側は配列を並べるだけ)。
 * コアスキル充足率: コアスキルのうち、習得者が適正人数に達しているものの割合。
 */
export function teamStats(rows: TeamSkillRow[]): TeamStat[] {
  const core = rows.filter((r) => r.skill.important)
  const fulfilled = core.filter((r) => r.masteredCount >= r.requirement.requiredCount)
  return [
    {
      key: 'core-fulfillment',
      label: 'コアスキル充足率',
      rate: core.length ? fulfilled.length / core.length : undefined,
      detail: core.length ? `充足 ${fulfilled.length} / コア ${core.length}` : 'コアスキルなし',
    },
  ]
}

export interface MemberCoreRate {
  person: Person
  /** 習得したコアスキルの数 */
  mastered: number
  /** チームのコアスキルの数 */
  total: number
  /** コアスキルが無いときは undefined */
  rate?: number
}

/** メンバーごとのコアスキル習得率。チームのコアスキルのうち、習得レベル以上の評価がある割合 */
export function memberCoreRates(data: Dataset, rows: TeamSkillRow[], members: Person[]): MemberCoreRate[] {
  const core = rows.filter((r) => r.skill.important)
  return members.map((person) => {
    const mastered = core.filter((r) => {
      const cur = currentAssessment(data.assessments, person.id, r.skill.id)
      return cur !== undefined && cur.level >= r.requirement.masteryLevel
    }).length
    return { person, mastered, total: core.length, rate: core.length ? mastered / core.length : undefined }
  })
}

// ---- チーム画面のタブ(スキルの分類) ----

/** すべてのスキルを表示する固定タブのキー(増減・名称変更の対象外) */
export const ALL_TAB = 'all'

/** チームの有効なタブ。並び順 → 作成順 */
export function teamTabs(data: Dataset, orgId: string): SkillTab[] {
  return data.skillTabs
    .filter((t) => t.orgId === orgId && t.isActive)
    .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt)
}

/**
 * タブに表示するスキルの行。ALL_TAB は全件。
 * それ以外はそのタブに入れたスキルだけ(未分類や、削除済みタブに入っていたものは all にだけ出る)。
 */
export function rowsInTab(rows: TeamSkillRow[], tabKey: string): TeamSkillRow[] {
  return tabKey === ALL_TAB ? rows : rows.filter((r) => r.requirement.tabId === tabKey)
}

/** チーム画面の表の切り替え */
export type StaffKind = '正社員' | 'パート・派遣'

/** 「正社員」「パート・派遣」のどちらに出す人か。雇用区分がパートか派遣の人だけがパート・派遣で、それ以外(未入力を含む)は正社員 */
export function staffKindOf(person: Pick<Person, 'employmentType'>): StaffKind {
  return ['パート', '派遣'].includes(person.employmentType.trim()) ? 'パート・派遣' : '正社員'
}

/** 切り替えに合わせて出すスキル。正社員は全部、パート・派遣はアシスタント対象(○)だけ */
export function rowsForStaff(rows: TeamSkillRow[], kind: StaffKind): TeamSkillRow[] {
  return kind === 'パート・派遣' ? rows.filter((r) => r.skill.assistant) : rows
}

/**
 * スキル名の列をまとめて表示するための行数。連続する行のスキル名が同じなら1つのセルにまとめる。
 * 戻り値は各行のセルの rowSpan。まとめられて描かない行は 0
 */
export function skillNameSpans(rows: Pick<TeamSkillRow, 'skill'>[]): number[] {
  return spansBy(rows, (r) => skillNameKey(r.skill.name))
}

/** 作業内容の列をまとめる rowSpan。同じスキル名で、作業内容が同じ行が続くときにまとめる(空欄はまとめない) */
export function workContentSpans(rows: Pick<TeamSkillRow, 'skill'>[]): number[] {
  return spansBy(rows, workKey)
}

function spansBy<T>(rows: T[], key: (r: T, i: number) => string): number[] {
  const spans = rows.map(() => 0)
  let start = 0
  for (let i = 1; i <= rows.length; i++) {
    if (i === rows.length || key(rows[i], i) !== key(rows[start], start)) {
      spans[start] = i - start
      start = i
    }
  }
  return spans
}

export interface TabGroup {
  /** 未分類(タブに入っていない・削除済みタブに入っていた)のまとまりは undefined */
  tab?: SkillTab
  rows: TeamSkillRow[]
}

/** all タブ用: タブの並び順にまとめ、未分類は最後。各まとまりの中は元の並び順。行が無いまとまりは出さない */
export function groupRowsByTab(rows: TeamSkillRow[], tabs: SkillTab[]): TabGroup[] {
  const groups: TabGroup[] = tabs.map((tab) => ({ tab, rows: rows.filter((r) => r.requirement.tabId === tab.id) }))
  const known = new Set(tabs.map((t) => t.id))
  groups.push({ rows: rows.filter((r) => !r.requirement.tabId || !known.has(r.requirement.tabId)) })
  return groups.filter((g) => g.rows.length > 0)
}

// ---- 研修・資格の一覧(全員分) ----

/** 一覧の絞り込み。'all' は全員、'none' は未所属、それ以外はチームID(現所属) */
export type OrgFilter = 'all' | 'none' | string

export interface RecordRow<T> {
  record: T
  person: Person
  /** 現所属。未所属は undefined */
  org?: Org
}

/**
 * 一覧でその人を出す所属。絞り込みに合わなければ null、未所属は undefined。
 * 兼務の人は、チームで絞り込めばそのチームに、全体では主な所属に1回だけ出す(二重に数えない)
 */
function listedOrgId(data: Dataset, personId: string, filter: OrgFilter): string | undefined | null {
  const ids = currentAssignments(data.assignments, personId).map((a) => a.orgId)
  if (filter === 'all') return ids[0]
  if (filter === 'none') return ids.length ? null : undefined
  return ids.includes(filter) ? filter : null
}

/** 在籍者の有効な記録に、本人と現所属を付けて絞り込む */
function recordRows<T extends { personId: string; isActive: boolean }>(
  data: Dataset,
  records: T[],
  filter: OrgFilter,
): RecordRow<T>[] {
  const personById = new Map(data.persons.filter((p) => p.isActive).map((p) => [p.id, p]))
  const orgById = new Map(data.orgs.map((o) => [o.id, o]))
  const rows: RecordRow<T>[] = []
  for (const record of records) {
    if (!record.isActive) continue
    const person = personById.get(record.personId)
    if (!person) continue
    const orgId = listedOrgId(data, person.id, filter)
    if (orgId === null) continue
    rows.push({ record, person, org: orgId ? orgById.get(orgId) : undefined })
  }
  return rows
}

const EXPIRY_ORDER: Record<ExpiryState, number> = { expired: 0, soon: 1, ok: 2, none: 3 }

/** 資格・免許の一覧。期限切れ → まもなく期限 → 期限の近い順 → 期限なし の順に並べる */
export function licenseRows(data: Dataset, filter: OrgFilter, todayIso: string): RecordRow<PersonLicense>[] {
  return recordRows(data, data.personLicenses, filter).sort((a, b) => {
    const ea = EXPIRY_ORDER[expiryState(a.record.expiresOn, todayIso)]
    const eb = EXPIRY_ORDER[expiryState(b.record.expiresOn, todayIso)]
    return (
      ea - eb ||
      (a.record.expiresOn ?? '').localeCompare(b.record.expiresOn ?? '') ||
      a.person.name.localeCompare(b.person.name, 'ja')
    )
  })
}

export interface TrainingMatrixRow {
  person: Person
  /** 研修名 → その研修の最新の受講記録。受けていない研修は入らない */
  cells: Map<string, Training>
}

export interface TrainingMatrixGroup {
  /** 現所属。未所属のまとまりは undefined */
  org?: Org
  rows: TrainingMatrixRow[]
}

export interface TrainingColumn {
  name: string
  /** 有効な研修マスタ。削除済みの研修(記録だけ残っている列)は undefined で、新規登録はできない */
  course?: TrainingCourse
}

export interface TrainingMatrix {
  /** 列(名称順)。有効な研修マスタはすべて、削除済みの研修は絞り込み後の誰かに記録があるものだけ */
  columns: TrainingColumn[]
  groups: TrainingMatrixGroup[]
}

/**
 * 研修の受講状況を期間から判定する。
 * 開始日より前は「受講予定」、開始日〜終了日(終了日が無ければ開始日当日)は「受講中」、その後は「修了」。
 * 旧形式(endDate を持たず手入力の completion がある)記録は、手入力の値を使う(未修了は「未受講」とみなす)。
 */
export function trainingStatus(
  t: Pick<Training, 'attendedOn' | 'endDate' | 'completion'>,
  todayIso: string,
): TrainingStatus {
  if (t.endDate === undefined && t.completion) {
    return t.completion === '未修了' ? '未受講' : t.completion
  }
  if (todayIso < t.attendedOn) return '受講予定'
  if (todayIso <= (t.endDate ?? t.attendedOn)) return '受講中'
  return '修了'
}

/** 研修の人数・受講率と一人前比率の集計に数える人か。雇用区分がパート・派遣の人は数えない */
export function countsInTraining(person: Pick<Person, 'employmentType'>): boolean {
  return staffKindOf(person) !== 'パート・派遣'
}

/**
 * 社員×研修のマトリクス。在籍者は研修を1件も受けていなくても行に出す(未受講が分かるように)。
 * 所属ごと(名称順、未所属は最後)にまとめ、所属内は社員番号順。
 * 同じ研修を複数回受けている場合は、開始日が最新の記録をそのセルに使う。
 * 記録と列は研修名で対応させる(記録は登録時点の研修名を持つ)。
 * 兼務の人は最初に所属したチームにだけ出す(あとから兼務したチームで絞り込んでも出さない)。
 * includePart が false なら、雇用区分がパート・派遣の人を行に出さない
 */
export function trainingMatrix(data: Dataset, filter: OrgFilter, includePart = true): TrainingMatrix {
  const rowByPerson = new Map<string, TrainingMatrixRow>()
  const groups = personGroups(data, filter, true)
    .map((g) => ({
      org: g.org,
      rows: g.persons
        .filter((person) => includePart || countsInTraining(person))
        .map((person) => {
          const row: TrainingMatrixRow = { person, cells: new Map() }
          rowByPerson.set(person.id, row)
          return row
        }),
    }))
    .filter((g) => g.rows.length > 0)

  const names = new Set<string>()
  for (const t of data.trainings) {
    if (!t.isActive) continue
    const row = rowByPerson.get(t.personId)
    if (!row) continue
    names.add(t.name)
    const cur = row.cells.get(t.name)
    if (!cur || t.attendedOn > cur.attendedOn || (t.attendedOn === cur.attendedOn && t.createdAt > cur.createdAt)) {
      row.cells.set(t.name, t)
    }
  }

  const courseByName = new Map(data.trainingCourses.filter((c) => c.isActive).map((c) => [c.name, c]))
  for (const name of courseByName.keys()) names.add(name)
  // 研修マスタの並び順(研修を管理で変更)。並び順が無いもの・削除済みの研修は後ろに名称順
  const columns = [...names]
    .map((name) => ({ name, course: courseByName.get(name) }))
    .sort(
      (a, b) =>
        (a.course?.order ?? Infinity) - (b.course?.order ?? Infinity) || a.name.localeCompare(b.name, 'ja'),
    )
  return { columns, groups }
}

/** 研修マスタを並び順で(研修を管理・研修画面の列と同じ順) */
export function sortedCourses(courses: TrainingCourse[]): TrainingCourse[] {
  return courses
    .filter((c) => c.isActive)
    .sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || a.name.localeCompare(b.name, 'ja'))
}

/**
 * 推奨受講時期に入っているか。研修の推奨「入社◯年目〜◯年目」に、その人の勤続年数(◯年目)が入れば true。
 * 勤続年数や推奨時期が未入力なら false。片方だけ入力されていれば、その1年だけ
 */
export function inRecommendedPeriod(course: TrainingCourse | undefined, yearsOfService: number | null | undefined): boolean {
  return recommendationPhase(course, yearsOfService) === 'in'
}

/**
 * 推奨受講時期から見た今の位置。'in' = 推奨時期の中、'past' = 推奨時期を過ぎた、'before' = まだ前。
 * 勤続年数や推奨時期が未入力なら undefined
 */
export function recommendationPhase(
  course: TrainingCourse | undefined,
  yearsOfService: number | null | undefined,
): 'before' | 'in' | 'past' | undefined {
  if (!course || yearsOfService === null || yearsOfService === undefined) return undefined
  const a = course.recommendedFrom ?? course.recommendedTo
  const b = course.recommendedTo ?? course.recommendedFrom
  if (a === null || a === undefined || b === null || b === undefined) return undefined
  const n = Math.floor(yearsOfService)
  if (n < Math.min(a, b)) return 'before'
  return n > Math.max(a, b) ? 'past' : 'in'
}

/**
 * 研修マスの色分け。
 * - 'due'    : 推奨時期の中で、まだ修了していない(薄い黄)
 * - 'overdue': 推奨時期を過ぎても受講していない(記録なし)(薄い赤)
 */
export function trainingCellAlert(
  course: TrainingCourse | undefined,
  yearsOfService: number | null | undefined,
  status: TrainingStatus,
): 'due' | 'overdue' | undefined {
  const phase = recommendationPhase(course, yearsOfService)
  if (phase === 'in' && status !== '修了') return 'due'
  if (phase === 'past' && status === '未受講') return 'overdue'
  return undefined
}

export interface TrainingSummaryColumn {
  name: string
  /** 月ごとの受講予定者数(months と同じ順)。その月に開始する受講記録がある人の数 */
  monthly: number[]
  /** 今期受講対象者: 勤続年数が推奨受講時期に入っている人 */
  target: number
  /** 今期受講済: 対象者のうち修了している人 */
  done: number
  /** 進捗率(対象者がいなければ undefined) */
  rate?: number
}

export interface TrainingSummary {
  /** 'YYYY-MM'。今月と来月 */
  months: string[]
  columns: TrainingSummaryColumn[]
  total: TrainingSummaryColumn
}

/** 'YYYY-MM' の n か月後 */
function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(y, m - 1 + n, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/**
 * 推奨受講時期を設定した研修(SA・SC・SGA など)の進捗表。研修画面の表示対象(所属の絞り込み)の人で数える(パート・派遣の人は表示していても数えない)。
 * 研修の列の並び順と同じ順。推奨受講時期が無い研修は出さない
 */
export function trainingSummary(data: Dataset, matrix: TrainingMatrix, todayIso: string): TrainingSummary {
  const thisMonth = todayIso.slice(0, 7)
  const months = [thisMonth, addMonths(thisMonth, 1)]
  const rows = matrix.groups.flatMap((g) => g.rows).filter((r) => countsInTraining(r.person))
  const personIds = new Set(rows.map((r) => r.person.id))
  const columns: TrainingSummaryColumn[] = matrix.columns
    .filter((c) => c.course && (c.course.recommendedFrom != null || c.course.recommendedTo != null))
    .map((col) => {
      const monthly = months.map(
        (ym) =>
          new Set(
            data.trainings
              .filter((t) => t.isActive && t.name === col.name && personIds.has(t.personId) && t.attendedOn.slice(0, 7) === ym)
              .map((t) => t.personId),
          ).size,
      )
      const targets = rows.filter((r) => recommendationPhase(col.course, r.person.yearsOfService) === 'in')
      const done = targets.filter((r) => {
        const t = r.cells.get(col.name)
        return t !== undefined && trainingStatus(t, todayIso) === '修了'
      }).length
      return { name: col.name, monthly, target: targets.length, done, rate: targets.length ? done / targets.length : undefined }
    })
  const sum = (f: (c: TrainingSummaryColumn) => number) => columns.reduce((n, c) => n + f(c), 0)
  const target = sum((c) => c.target)
  const done = sum((c) => c.done)
  const total = {
    name: '合計',
    monthly: months.map((_, i) => sum((c) => c.monthly[i])),
    target,
    done,
    rate: target ? done / target : undefined,
  }
  return { months, columns, total }
}

/** 所属の並び順。名称順で、未所属(undefined)は最後 */
/** チームの並び順: 部門の順(部門未設定は最後) → 部門内の順 → 名称。未所属(undefined)は最後 */
function compareOrg(data: Dataset, a: Org | undefined, b: Org | undefined): number {
  if (!a || !b) return a ? -1 : b ? 1 : 0
  const deptOrder = (o: Org) =>
    data.departments.find((d) => d.id === o.departmentId && d.isActive)?.order ?? Infinity
  return (
    deptOrder(a) - deptOrder(b) ||
    (a.order ?? Infinity) - (b.order ?? Infinity) ||
    a.name.localeCompare(b.name, 'ja') ||
    a.id.localeCompare(b.id)
  )
}

/** 有効なチームを表示順に並べたもの */
export function sortedOrgs(data: Dataset): Org[] {
  return data.orgs.filter((o) => o.isActive).sort((a, b) => compareOrg(data, a, b))
}

/** チームの部門(部門未設定・削除済みの部門なら undefined) */
export function departmentOf(data: Dataset, org: Org | undefined): Department | undefined {
  if (!org?.departmentId) return undefined
  return data.departments.find((d) => d.id === org.departmentId && d.isActive)
}

/** 部門名つきのチーム名(例: 醸造部門 / 製造チーム)。同じ名前のチームが部門ごとにあるため、一覧ではこれを使う */
export function orgLabel(data: Dataset, org: Org | undefined): string {
  if (!org) return '未所属'
  const dept = departmentOf(data, org)
  return dept ? `${dept.name} / ${org.name}` : org.name
}

export interface DepartmentGroup {
  /** 部門未設定のチームのまとまりは undefined */
  department?: Department
  orgs: Org[]
}

/** 左メニュー用: 部門ごとにチームをまとめる(部門の順、部門未設定のチームは最後) */
export function orgsByDepartment(data: Dataset): DepartmentGroup[] {
  const depts = data.departments.filter((d) => d.isActive).sort((a, b) => a.order - b.order)
  const orgs = sortedOrgs(data)
  const groups: DepartmentGroup[] = depts.map((d) => ({
    department: d,
    orgs: orgs.filter((o) => o.departmentId === d.id),
  }))
  const known = new Set(depts.map((d) => d.id))
  const rest = orgs.filter((o) => !o.departmentId || !known.has(o.departmentId))
  if (rest.length) groups.push({ orgs: rest })
  return groups
}

/** 有効期限までの日数(今日が期限日なら0、過ぎていれば負) */
export function daysUntil(dateIso: string, todayIso: string): number {
  return Math.round((Date.parse(dateIso) - Date.parse(todayIso)) / 86_400_000)
}

/** 資格の並び順: 期限切れ → まもなく期限 → 期限の近い順 → 期限なし、同じなら名称順 */
function compareLicense(a: PersonLicense, b: PersonLicense, todayIso: string): number {
  return (
    EXPIRY_ORDER[expiryState(a.expiresOn, todayIso)] - EXPIRY_ORDER[expiryState(b.expiresOn, todayIso)] ||
    (a.expiresOn ?? '').localeCompare(b.expiresOn ?? '') ||
    a.name.localeCompare(b.name, 'ja')
  )
}

export interface PersonLicensesRow {
  person: Person
  /** 有効な資格・免許(期限が気になるものから順) */
  licenses: PersonLicense[]
}

export interface PersonLicensesGroup {
  /** 現所属。未所属のまとまりは undefined */
  org?: Org
  rows: PersonLicensesRow[]
}

/**
 * 社員ごとの保有資格(資格画面の「社員ごと」表示)。
 * 在籍者は資格が無くても行に出す。所属ごと(名称順、未所属は最後)・所属内は社員番号順。
 */
export function licensesByPerson(data: Dataset, filter: OrgFilter, todayIso: string): PersonLicensesGroup[] {
  const groups = personGroups(data, filter)
  const rowByPerson = new Map<string, PersonLicensesRow>()
  const result = groups.map((g) => ({
    org: g.org,
    rows: g.persons.map((person) => {
      const row: PersonLicensesRow = { person, licenses: [] }
      rowByPerson.set(person.id, row)
      return row
    }),
  }))
  for (const l of data.personLicenses) {
    if (l.isActive) rowByPerson.get(l.personId)?.licenses.push(l)
  }
  for (const row of rowByPerson.values()) row.licenses.sort((a, b) => compareLicense(a, b, todayIso))
  return result
}

export interface LicenseHolders {
  name: string
  /** 保有者(期限が気になる人から順、同じなら社員番号順) */
  holders: RecordRow<PersonLicense>[]
}

/** 資格ごとの保有者(資格画面の「資格ごと」表示)。資格は名称順 */
/** 資格マスタ(有効なもの)を並び順で */
export function sortedLicenseTypes(types: LicenseType[]): LicenseType[] {
  return types
    .filter((t) => t.isActive)
    .sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || a.name.localeCompare(b.name, 'ja'))
}

/** 登録済みの資格・免許のうち、資格マスタに無い名称(名称順) */
export function unlistedLicenseNames(data: Dataset): string[] {
  const listed = new Set(data.licenseTypes.filter((t) => t.isActive).map((t) => t.name))
  return [...new Set(data.personLicenses.filter((l) => l.isActive && !listed.has(l.name)).map((l) => l.name))].sort((a, b) =>
    a.localeCompare(b, 'ja'),
  )
}

/** 資格名の入力候補。資格マスタの順のあとに、マスタに無い登録済みの名称 */
export function licenseNameOptions(data: Dataset): string[] {
  return [...sortedLicenseTypes(data.licenseTypes).map((t) => t.name), ...unlistedLicenseNames(data)]
}

export function licensesByName(data: Dataset, filter: OrgFilter, todayIso: string): LicenseHolders[] {
  const byName = new Map<string, RecordRow<PersonLicense>[]>()
  for (const row of recordRows(data, data.personLicenses, filter)) {
    const list = byName.get(row.record.name) ?? []
    list.push(row)
    byName.set(row.record.name, list)
  }
  // 資格マスタの並び順。マスタに無い名称はその後に名称順
  const rank = new Map(sortedLicenseTypes(data.licenseTypes).map((t, i) => [t.name, i]))
  return [...byName]
    .sort(([a], [b]) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity) || a.localeCompare(b, 'ja'))
    .map(([name, holders]) => ({
      name,
      holders: holders.sort(
        (a, b) =>
          compareLicense(a.record, b.record, todayIso) ||
          a.person.empNo.localeCompare(b.person.empNo, 'ja', { numeric: true }),
      ),
    }))
}

/**
 * 在籍者を現所属でまとめる。所属は名称順(未所属は最後)、所属内は社員番号順。
 * primaryOnly なら、チームで絞り込んだときも兼務の人は主な所属(最初に所属したチーム)にだけ出す
 */
function personGroups(data: Dataset, filter: OrgFilter, primaryOnly = false): { org?: Org; persons: Person[] }[] {
  const orgById = new Map(data.orgs.map((o) => [o.id, o]))
  const byOrg = new Map<string | undefined, Person[]>()
  for (const person of data.persons) {
    if (!person.isActive) continue
    const orgId = listedOrgId(data, person.id, filter)
    if (orgId === null) continue
    if (primaryOnly && orgId !== currentAssignment(data.assignments, person.id)?.orgId) continue
    const list = byOrg.get(orgId) ?? []
    list.push(person)
    byOrg.set(orgId, list)
  }
  return [...byOrg]
    .map(([orgId, persons]) => ({
      org: orgId ? orgById.get(orgId) : undefined,
      persons: persons.sort(
        (a, b) => a.empNo.localeCompare(b.empNo, 'ja', { numeric: true }) || a.id.localeCompare(b.id),
      ),
    }))
    .sort((a, b) => compareOrg(data, a.org, b.org))
}

// ---- ダッシュボード ----

/** 割合の分子・分母。分母が 0 のときは rate なし */
export interface Ratio {
  num: number
  den: number
  rate?: number
}

const ratio = (num: number, den: number): Ratio => ({ num, den, rate: den ? num / den : undefined })

export interface TeamDashboardRow {
  org: Org
  /** 在籍メンバー数 */
  members: number
  /** 一人前比率: パートナー区分が「一人前パートナー」の人 / 在籍メンバー(どちらもパートを除く) */
  ichininmae: Ratio
  /** チームのコア習得率: 適正人数を満たしているコアスキル / コアスキル(チーム画面の「コアスキル充足率」と同じ) */
  core: Ratio
  /** 適正人数を満たしている項目 / 項目数 */
  items: Ratio
  /** 推奨研修(SA・SC・SGA など推奨受講時期のある研修)ごとの受講率: 対象者のうち修了 / 対象者。
   *  必ず受ける研修なので、推奨時期に入っている人に加えて推奨時期を過ぎた人も対象者に数える */
  trainings: { name: string; ratio: Ratio }[]
}

/** 一人前比率。パート・派遣の人は分子にも分母にも入れない */
const ichininmaeRatio = (persons: Person[]) => {
  const counted = persons.filter(countsInTraining)
  return ratio(counted.filter((p) => p.partnerRank === '一人前パートナー').length, counted.length)
}

/** 推奨研修ごとの受講率。matrix のうち include の人だけを数える(パート・派遣の人は数えない) */
function trainingRatios(
  matrix: ReturnType<typeof trainingMatrix>,
  include: (personId: string) => boolean,
  todayIso: string,
): { name: string; ratio: Ratio }[] {
  const people = matrix.groups.flatMap((g) => g.rows).filter((r) => include(r.person.id) && countsInTraining(r.person))
  return matrix.columns
    .filter((c) => c.course && (c.course.recommendedFrom != null || c.course.recommendedTo != null))
    .map((c) => {
      const targets = people.filter((r) => {
        const phase = recommendationPhase(c.course, r.person.yearsOfService)
        return phase === 'in' || phase === 'past'
      })
      const done = targets.filter((r) => {
        const t = r.cells.get(c.name)
        return t !== undefined && trainingStatus(t, todayIso) === '修了'
      }).length
      return { name: c.name, ratio: ratio(done, targets.length) }
    })
}

/** チーム1つ分のダッシュボードの数字 */
export function teamDashboardRow(data: Dataset, org: Org, todayIso: string): TeamDashboardRow {
  const members = activeMembers(data.persons, data.assignments, org.id)
  const rows = teamSkillRows(data, org.id)
  const core = rows.filter((r) => r.skill.important)
  const fulfilled = (r: TeamSkillRow) => r.masteredCount >= r.requirement.requiredCount
  return {
    org,
    members: members.length,
    ichininmae: ichininmaeRatio(members),
    core: ratio(core.filter(fulfilled).length, core.length),
    items: ratio(rows.filter(fulfilled).length, rows.length),
    trainings: trainingRatios(trainingMatrix(data, org.id), () => true, todayIso),
  }
}

export interface Dashboard {
  /** 推奨研修の名前(列の順) */
  trainingNames: string[]
  groups: { department?: Department; rows: TeamDashboardRow[] }[]
  /** 全チームの合計。人数・一人前比率・研修は、兼務の人を1人として数える */
  total: Omit<TeamDashboardRow, 'org'>
}

/** 全チームのダッシュボード。部門 → チームの順(左メニューと同じ) */
export function dashboard(data: Dataset, todayIso: string): Dashboard {
  const groups = orgsByDepartment(data)
    .map((g) => ({ department: g.department, rows: g.orgs.map((o) => teamDashboardRow(data, o, todayIso)) }))
    .filter((g) => g.rows.length > 0)
  const rows = groups.flatMap((g) => g.rows)
  const trainingNames = sortedCourses(data.trainingCourses)
    .filter((c) => c.recommendedFrom != null || c.recommendedTo != null)
    .map((c) => c.name)
  const sum = (f: (r: TeamDashboardRow) => Ratio) =>
    ratio(
      rows.reduce((n, r) => n + f(r).num, 0),
      rows.reduce((n, r) => n + f(r).den, 0),
    )
  const zero = ratio(0, 0)
  const memberIds = new Set(rows.flatMap((r) => activeMembers(data.persons, data.assignments, r.org.id).map((p) => p.id)))
  const members = data.persons.filter((p) => memberIds.has(p.id))
  const trainings = trainingRatios(trainingMatrix(data, 'all'), (id) => memberIds.has(id), todayIso)
  return {
    trainingNames,
    groups,
    total: {
      members: members.length,
      ichininmae: ichininmaeRatio(members),
      core: sum((r) => r.core),
      items: sum((r) => r.items),
      trainings: trainingNames.map((name) => ({
        name,
        ratio: trainings.find((t) => t.name === name)?.ratio ?? zero,
      })),
    },
  }
}

// ---- 人財育成の目標(KGI・KPI) ----

/** 目標の測り方の選択肢。自動の指標はダッシュボードの数字(%)を現在値にする */
export function goalMetricOptions(dash: Dashboard): { value: string; label: string }[] {
  return [
    { value: 'manual', label: '手入力（現在値を自分で入れる）' },
    { value: 'ichininmae', label: '一人前比率（自動）' },
    { value: 'core', label: 'コア習得率（自動）' },
    { value: 'items', label: '適正人数を満たす項目（自動）' },
    ...dash.trainingNames.map((n) => ({ value: `training:${n}`, label: `${n} 受講率（自動）` })),
  ]
}

export function goalMetricLabel(metric: string): string {
  if (metric === 'ichininmae') return '一人前比率'
  if (metric === 'core') return 'コア習得率'
  if (metric === 'items') return '適正人数を満たす項目'
  if (metric.startsWith('training:')) return `${metric.slice('training:'.length)} 受講率`
  return '手入力'
}

export interface GoalProgress {
  /** 現在値。分からないときは undefined */
  current?: number
  unit: string
  /** 進捗率(現在値 / 目標値)。100% を超えることもある */
  rate?: number
}

/** 目標の現在値と進捗率。全体の目標は全チームの合計、チームの KPI はそのチームの数字で測る */
export function goalProgress(goal: Goal, dash: Dashboard): GoalProgress {
  let current: number | undefined
  let unit = goal.unit
  if (goal.metric === 'manual') {
    current = goal.current ?? undefined
  } else {
    unit = '%'
    const row = goal.orgId === null ? dash.total : dash.groups.flatMap((g) => g.rows).find((r) => r.org.id === goal.orgId)
    let r: Ratio | undefined
    if (row) {
      if (goal.metric === 'ichininmae') r = row.ichininmae
      else if (goal.metric === 'core') r = row.core
      else if (goal.metric === 'items') r = row.items
      else if (goal.metric.startsWith('training:')) {
        const name = goal.metric.slice('training:'.length)
        r = row.trainings.find((t) => t.name === name)?.ratio
      }
    }
    current = r?.rate === undefined ? undefined : Math.round(r.rate * 1000) / 10
  }
  const rate = current !== undefined && goal.target > 0 ? current / goal.target : undefined
  return { current, unit, rate }
}

/** 有効な目標を KGI → KPI、登録順に並べる */
export function activeGoals(goals: Goal[], orgId: string | null): Goal[] {
  return goals
    .filter((g) => g.isActive && g.orgId === orgId)
    .sort((a, b) => (a.kind === b.kind ? a.createdAt - b.createdAt : a.kind === 'KGI' ? -1 : 1))
}

// ---- 名簿のまとめて登録 ----

export interface RosterEntry {
  /** 入力の行番号(1始まり) */
  line: number
  org: Org
  name: string
  /** 社員番号(任意) */
  empNo: string
  /** 同じ人として扱う在籍者。いなければ新しく登録する */
  person?: Person
  /** 同じ人かどうかのキー(社員番号、無ければ氏名)。名簿の中で2チームに書いた人は同じキーになる */
  key: string
  /** new: 新しく登録 / move: 今のチームから移す / add: 兼務として加える / same: すでにそのチームにいる(何もしない) */
  action: 'new' | 'move' | 'add' | 'same'
  /** move のとき、所属を終える今のチーム */
  fromOrgs: Org[]
}

/** すでに別のチームにいる人の扱い。move: 書いたチームへ移す / add: 今のチームも残して兼務にする */
export type RosterMode = 'move' | 'add'

export interface RosterPlan {
  entries: RosterEntry[]
  errors: string[]
}

const normName = (s: string) => s.trim().replace(/[\s　]+/g, ' ')
const normTeam = (s: string) => s.replace(/[\s　]+/g, '').replace(/[／\\]/g, '/')

/** チーム名からチームを探す。「部門名/チーム名」でも書ける。同名のチームが複数の部門にあれば部門名が必要 */
function findTeam(data: Dataset, raw: string): { org?: Org; error?: string } {
  const t = normTeam(raw)
  const orgs = sortedOrgs(data)
  const byLabel = orgs.filter((o) => {
    const dept = departmentOf(data, o)
    return dept && normTeam(`${dept.name}/${o.name}`) === t
  })
  if (byLabel.length === 1) return { org: byLabel[0] }
  const byName = orgs.filter((o) => normTeam(o.name) === t)
  if (byName.length === 1) return { org: byName[0] }
  if (byName.length > 1) {
    const eg = orgLabel(data, byName[0]).replace(' / ', '/')
    return { error: `「${raw}」は複数の部門にあります。「${eg}」のように部門名も書いてください` }
  }
  return { error: `チーム「${raw}」が見つかりません（先に左メニューの各部門の「＋ チームを追加」でチームを登録してください）` }
}

/**
 * 名簿の入力を読む。1行に「チーム名」「氏名」(と任意で「社員番号」)をタブかカンマで区切って書く(Excel から貼り付けるとタブ区切りになる)。
 * 区切りのない書き方もでき、字下げなしの行がチーム名、字下げした行がそのチームの氏名。
 * 同じ人(社員番号、無ければ氏名が同じ在籍者)がいれば新しく作らず、mode に合わせてそのチームへ移すか兼務にする。
 * 同じ人を2つ以上のチームに書くと、そのすべてに所属する(兼務)。
 */
export function parseRoster(data: Dataset, text: string, mode: RosterMode = 'move'): RosterPlan {
  const entries: RosterEntry[] = []
  const errors: string[] = []
  let currentTeam: { raw: string; org?: Org } | undefined
  const seen = new Map<string, number>()
  const active = data.persons.filter((p) => p.isActive)

  text.split(/\r?\n/).forEach((rawLine, i) => {
    const lineNo = i + 1
    if (!rawLine.trim()) return
    let teamRaw: string
    let name: string
    let empNo = ''
    if (/[\t,，、]/.test(rawLine)) {
      const cells = rawLine.split(/[\t,，、]/).map((c) => c.trim())
      ;[teamRaw, name, empNo = ''] = cells
      name = normName(name ?? '')
      // 見出しの行(「チーム名」「氏名」)は飛ばす
      if (name === '氏名' || teamRaw === 'チーム' || teamRaw === 'チーム名') return
      if (!teamRaw || !name) {
        errors.push(`${lineNo}行目: チーム名と氏名の両方を書いてください`)
        return
      }
    } else if (/^[\s　]/.test(rawLine)) {
      if (!currentTeam) {
        errors.push(`${lineNo}行目「${rawLine.trim()}」: チーム名の行（字下げなし）より前に氏名があります`)
        return
      }
      teamRaw = currentTeam.raw
      name = normName(rawLine)
    } else {
      const raw = rawLine.trim()
      const found = findTeam(data, raw)
      if (found.error) errors.push(`${lineNo}行目: ${found.error}`)
      currentTeam = { raw, org: found.org }
      return
    }

    const found = currentTeam?.raw === teamRaw ? { org: currentTeam.org } : findTeam(data, teamRaw)
    if ('error' in found && found.error) {
      errors.push(`${lineNo}行目: ${found.error}`)
      return
    }
    if (!found.org) return // チーム行のエラーはすでに出している
    const person = empNo
      ? active.find((p) => sameEmpNo(p.empNo, empNo))
      : active.find((p) => normName(p.name) === name)
    const key = person?.id ?? (empNo ? `no:${empNo.replace(/^0+(?=\d)/, '')}` : `name:${name}`)
    const seenKey = `${found.org.id}|${key}`
    const dup = seen.get(seenKey)
    if (dup !== undefined) {
      errors.push(`${lineNo}行目「${name}」: ${dup}行目と同じ人です`)
      return
    }
    seen.set(seenKey, lineNo)
    entries.push({ line: lineNo, org: found.org, name, empNo, person, key, action: 'same', fromOrgs: [] })
  })

  // 同じ人の行をまとめて見て、扱いを決める
  const byKey = new Map<string, RosterEntry[]>()
  for (const e of entries) byKey.set(e.key, [...(byKey.get(e.key) ?? []), e])
  for (const list of byKey.values()) {
    const person = list[0].person
    const cur = person ? currentOrgs(data, person.id) : []
    const joining = list.filter((e) => !cur.some((o) => o.id === e.org.id))
    // 今のチームが名簿にも書いてあれば、そのまま残して兼務にする
    const leaving = mode === 'move' && joining.length === list.length ? cur : []
    joining.forEach((e, i) => {
      e.action = i > 0 ? 'add' : !person ? 'new' : cur.length === 0 || leaving.length ? 'move' : 'add'
      if (i === 0) e.fromOrgs = leaving
    })
  }
  return { entries, errors }
}

// ---- Excel のスキルマップの貼り付け取込 ----

/** Excel からコピーした表(タブ区切り)を読む。改行を含むセルは "…" で囲まれ、" は "" になっている */
export function parseTsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  let i = 0
  const s = text.replace(/\r\n?/g, '\n')
  while (i < s.length) {
    const ch = s[i]
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') {
        cell += '"'
        i += 2
        continue
      }
      if (ch === '"') {
        quoted = false
        i++
        continue
      }
      cell += ch
      i++
      continue
    }
    if (ch === '"' && cell === '') {
      quoted = true
      i++
      continue
    }
    if (ch === '\t') {
      row.push(cell)
      cell = ''
    } else if (ch === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else {
      cell += ch
    }
    i++
  }
  if (cell !== '' || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

export interface SkillImportPerson {
  name: string
  /** 評価を付ける在籍者。このチームにいなければ兼務として加える。undefined なら新しく登録してこのチームに配属する */
  person?: Person
  /** 'team': このチームの在籍者 / 'other': 同じ名前の人が別のチームにいる / 'new': 同じ名前の人がいない */
  status: 'team' | 'other' | 'new'
  /** status が 'other' のとき、同じ名前の在籍者(兼務か、同姓同名の別の人かを画面で選ぶ) */
  candidates: Person[]
}

/** 別のチームに同じ名前の人がいるときの選び方(氏名 → その人の ID。'new' は同姓同名の別の人として新しく登録) */
export type SkillImportChoices = Record<string, string>

export interface SkillImportRow {
  /** 入力の行番号(1始まり) */
  line: number
  name: string
  workContent: string
  criteria: string
  frequency: Frequency | null
  requiredCount: number
  /** 人(people の添字)ごとのレベル。「0」「－」や空欄は入れない */
  levels: Map<number, Level>
  /** 同じスキル(作業工程・内容・基準が同じ)がチームにあれば、その要求とスキル */
  existing?: { requirement: Requirement; skill: Skill }
  /** この行の取り込めない理由(空ならこの行は問題なし) */
  problems: string[]
  /** 取り込めない原因のマス(表の列番号) */
  badCols: Set<number>
  /** 取り込めるが確かめてほしいマス(表の列番号。読めない頻度・氏名の無い列の値) */
  warnCols: Set<number>
}

export interface SkillImportPlan {
  people: SkillImportPerson[]
  rows: SkillImportRow[]
  errors: string[]
  /** 取り込めるが知らせておくこと */
  warnings: string[]
}

const squash = (s: string) => s.replace(/[\s　]+/g, '')
const oneLine = (s: string) =>
  s
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean)
    .join('\n')

const LEVEL_CHARS: Record<string, Level> = { '1': 1, '2': 2, '3': 3, '4': 4, '１': 1, '２': 2, '３': 3, '４': 4 }
/** 評価なし(OJT をしていない)のマス。Excel では「0」や「－」などで書かれている */
const BLANK_MARKS = new Set(['', '-', '－', 'ー', '―', '‐', '—', '–', '−', '0', '０'])
/** 評価なしの表示。チーム画面の未評価と同じ記号 */
const NOT_RATED = 'ー'

/**
 * Excel のスキルマップ(見出し「作業工程」「作業(スキル)内容」「作業(スキル)基準」「頻度」「適正人数」… と氏名の列)を読む。
 * 結合セルは貼り付けると2行目以降が空欄になるので、作業工程は上の値を引き継ぐ(作業内容も、同じ作業工程の中では引き継ぐ)。
 * 「適性人数クリア」「現在習得人数」は計算した値なので読まない。マスの「0」「－」と空欄は未評価として何も登録しない。
 */
export function parseSkillImport(data: Dataset, orgId: string, text: string): SkillImportPlan {
  return parseSkillGrid(data, orgId, parseTsv(text))
}

/** 貼り付けた表の、どの列・どの行が何かを見出しから決める。見出しの行が無ければ undefined */
export interface SkillGridLayout {
  headIndex: number
  /** 最初のスキルの行 */
  firstRow: number
  cName: number
  cContent: number
  cCriteria: number
  cFreq: number
  cCount: number
  /** 計算した値の列(適性人数クリア・現在習得人数)。取り込まない */
  computed: number[]
  firstPersonCol: number
  /** 氏名の列(列 → 氏名) */
  names: Map<number, string>
}

export function skillGridLayout(table: string[][]): SkillGridLayout | undefined {
  const headIndex = table.findIndex((r) => r.some((c) => squash(c) === '作業工程'))
  if (headIndex < 0) return undefined
  const head = table[headIndex].map(squash)
  const col = (pred: (h: string) => boolean) => head.findIndex(pred)
  const cName = col((h) => h === '作業工程')
  const cContent = col((h) => h.includes('内容'))
  const cCriteria = col((h) => h.includes('基準'))
  const cFreq = col((h) => h === '頻度')
  const cCount = col((h) => h === '適正人数')
  const computed = [col((h) => h.includes('クリア')), col((h) => h.includes('習得人数'))].filter((c) => c >= 0)
  const firstPersonCol = Math.max(cName, cContent, cCriteria, cFreq, cCount, ...computed) + 1

  // 見出しの下の、作業工程・基準が空の行は氏名の行(「氏名」の結合セルの下に名前が並ぶ)
  const names = new Map<number, string>()
  let firstRow = headIndex + 1
  const isText = (r: string[], c: number) => c >= 0 && (r[c] ?? '').trim() !== ''
  while (
    firstRow < table.length &&
    !isText(table[firstRow], cName) &&
    !isText(table[firstRow], cCriteria) &&
    !isText(table[firstRow], cContent)
  ) {
    table[firstRow].forEach((c, j) => {
      const n = c.trim().replace(/[\s　]+/g, ' ')
      if (j >= firstPersonCol && n && n !== '氏名') names.set(j, n)
    })
    firstRow++
  }
  // 見出し行に直接名前を書いている形にも対応する
  table[headIndex].forEach((c, j) => {
    const n = c.trim().replace(/[\s　]+/g, ' ')
    if (j >= firstPersonCol && n && n !== '氏名' && !names.has(j)) names.set(j, n)
  })
  return { headIndex, firstRow, cName, cContent, cCriteria, cFreq, cCount, computed, firstPersonCol, names }
}

/** 貼り付けた表を編集用に整える: 右と下の空の列・行を落とし、どの行も同じ列数にそろえる */
export function trimGrid(table: string[][]): string[][] {
  const filled = (r: string[]) => r.reduce((n, c, i) => (c.trim() ? i + 1 : n), 0)
  const width = Math.max(0, ...table.map(filled))
  let height = table.length
  while (height > 0 && filled(table[height - 1]) === 0) height--
  return table.slice(0, height).map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''))
}

/** 評価のマスの書き方をそろえる: 「0」「－」「-」・空欄など(OJT をしていない)は「ー」、全角の数字は半角にする */
export function unifyLevelMarks(table: string[][]): string[][] {
  const layout = skillGridLayout(table)
  if (!layout) return table
  const { cName, cContent, cCriteria, firstRow, names } = layout
  return table.map((r, i) => {
    if (i < firstRow || ![cName, cContent, cCriteria].some((c) => c >= 0 && (r[c] ?? '').trim())) return r
    return r.map((c, j) => {
      if (!names.has(j)) return c
      const v = c.trim()
      return BLANK_MARKS.has(v) ? NOT_RATED : LEVEL_CHARS[v] ? String(LEVEL_CHARS[v]) : c
    })
  })
}

/** parseSkillImport の本体。画面で直した後の表をそのまま読めるように、表(行×列)を受け取る */
export function parseSkillGrid(
  data: Dataset,
  orgId: string,
  table: string[][],
  choices: SkillImportChoices = {},
): SkillImportPlan {
  const errors: string[] = []
  const warnings: string[] = []
  const layout = skillGridLayout(table)
  if (!layout) {
    return {
      people: [],
      rows: [],
      errors: table.some((r) => r.some((c) => c.trim()))
        ? ['見出しの行（作業工程・作業(スキル)内容・作業(スキル)基準…）も含めてコピーしてください']
        : [],
      warnings,
    }
  }
  const { cName, cContent, cCriteria, cFreq, cCount, firstPersonCol, names } = layout
  if (cCriteria < 0) errors.push('「作業(スキル)基準」の列が見つかりません')
  let i = layout.firstRow
  const personCols = [...names.keys()].sort((a, b) => a - b)
  if (personCols.length === 0) warnings.push('氏名の列が見つかりませんでした。スキルだけを取り込みます（氏名の行も含めてコピーすると評価も取り込めます）')

  const members = new Set(activeMembers(data.persons, data.assignments, orgId).map((p) => p.id))
  const activePersons = data.persons.filter((p) => p.isActive)
  const people: SkillImportPerson[] = []
  const seenNames = new Set<string>()
  const personIndexByCol = new Map<number, number>()
  for (const c of personCols) {
    const name = names.get(c)!
    if (seenNames.has(name)) {
      errors.push(`氏名「${name}」が2回あります`)
      continue
    }
    seenNames.add(name)
    const same = activePersons.filter((p) => p.name.replace(/[\s　]+/g, ' ') === name)
    const member = same.find((p) => members.has(p.id))
    personIndexByCol.set(c, people.length)
    if (member || same.length === 0) {
      people.push({ name, person: member, status: member ? 'team' : 'new', candidates: [] })
    } else {
      const person = choices[name] === 'new' ? undefined : (same.find((p) => p.id === choices[name]) ?? same[0])
      people.push({ name, person, status: 'other', candidates: same })
    }
  }

  const existingRows = teamSkillRows(data, orgId)
  const key = (n: string, w: string, c: string) => [n, w, c].map(squash).join('|')
  const existingByKey = new Map(existingRows.map((r) => [key(r.skill.name, r.skill.workContent ?? '', r.skill.criteria), r]))
  const rows: SkillImportRow[] = []
  const seenKeys = new Map<string, number>()
  let lastName = ''
  let lastContent = ''
  for (; i < table.length; i++) {
    const r = table[i]
    const line = i + 1
    const cell = (c: number) => (c >= 0 ? oneLine(r[c] ?? '') : '')
    const rawName = cell(cName)
    const rawContent = cell(cContent)
    const criteria = cell(cCriteria)
    const hasLevel = personCols.some((c) => !BLANK_MARKS.has((r[c] ?? '').trim()))
    if (!rawName && !rawContent && !criteria && !hasLevel) continue
    if (rawName) {
      if (rawName !== lastName) lastContent = ''
      lastName = rawName
    }
    if (rawContent) lastContent = rawContent
    const name = lastName
    const workContent = lastContent
    const problems: string[] = []
    const badCols = new Set<number>()
    const warnCols = new Set<number>()
    // エラーの場所: 貼り付けた範囲の何行目か + その行の作業工程と基準の書き出し
    const short = (s: string) => (s.length > 18 ? s.slice(0, 18).replace(/\n/g, ' ') + '…' : s.replace(/\n/g, ' '))
    const where = `${line}行目（${name || '作業工程なし'}${criteria ? '／' + short(criteria) : ''}）`
    const problem = (msg: string) => {
      problems.push(msg)
      errors.push(`${where}: ${msg}`)
    }
    if (!name) badCols.add(cName)
    if (!name) problem('作業工程が空です。結合セルの途中から貼り付けたときは、作業工程の入っている行から選び直してください')
    const freqRaw = squash(cell(cFreq))
    const frequency = (FREQUENCIES as readonly string[]).includes(freqRaw) ? (freqRaw as Frequency) : null
    if (freqRaw && !frequency) warnCols.add(cFreq)
    if (freqRaw && !frequency) warnings.push(`${line}行目: 頻度「${freqRaw}」は${FREQUENCIES.join('・')}ではないので空欄にします`)
    const countRaw = squash(cell(cCount)).replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0))
    let requiredCount = 0
    if (countRaw) {
      const n = Number(countRaw)
      if (Number.isInteger(n) && n >= 0) requiredCount = n
      else {
        badCols.add(cCount)
        problem(`適正人数「${countRaw}」は0以上の整数ではありません`)
      }
    }
    const levels = new Map<number, Level>()
    for (const c of personCols) {
      const v = (r[c] ?? '').trim()
      if (BLANK_MARKS.has(v)) continue
      const lv = LEVEL_CHARS[v]
      const idx = personIndexByCol.get(c)
      if (!lv) {
        badCols.add(c)
        problem(`「${names.get(c)}」の列の「${v}」はレベル（1〜4）ではありません`)
      } else if (idx !== undefined) levels.set(idx, lv)
    }
    // 氏名の無い列に値があるのは、列がずれているしるし
    r.forEach((c, j) => {
      if (j >= firstPersonCol && !names.has(j) && !BLANK_MARKS.has(c.trim())) warnCols.add(j)
    })
    if ([...warnCols].some((c) => c >= firstPersonCol)) {
      warnings.push(`${line}行目: 氏名の無い列に値があります（取り込みません）。列がずれていないか確かめてください`)
    }
    const k = key(name, workContent, criteria)
    const dup = seenKeys.get(k)
    if (name && dup !== undefined && cCriteria >= 0) badCols.add(cCriteria)
    if (name && dup !== undefined) problem(`${dup}行目と同じスキル（作業工程・内容・基準が同じ）です。どちらかの基準の文を変えてください`)
    else if (name) seenKeys.set(k, line)
    const ex = name ? existingByKey.get(k) : undefined
    rows.push({
      line,
      name,
      workContent,
      criteria,
      frequency,
      requiredCount,
      levels,
      existing: ex ? { requirement: ex.requirement, skill: ex.skill } : undefined,
      problems,
      badCols,
      warnCols,
    })
  }
  return { people, rows, errors, warnings }
}

/** 取り込みで新しく追加する評価(今のレベルと同じマスは追加しない) */
export function skillImportAssessments(
  data: Dataset,
  plan: SkillImportPlan,
): { rowIndex: number; personIndex: number; level: Level }[] {
  const out: { rowIndex: number; personIndex: number; level: Level }[] = []
  plan.rows.forEach((row, rowIndex) => {
    row.levels.forEach((level, personIndex) => {
      const person = plan.people[personIndex]?.person
      if (person && row.existing) {
        const cur = currentAssessment(data.assessments, person.id, row.existing.skill.id)
        if (cur?.level === level) return
      }
      out.push({ rowIndex, personIndex, level })
    })
  })
  return out
}
