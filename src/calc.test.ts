import { describe, expect, it } from 'vitest'
import { ALL_TAB, trainingSummary, trainingCellAlert, inRecommendedPeriod, skillHolders, skillAssessors, memberCoreRates, clusterByName, groupRowsByTab, moveSkillRow, skillNameSpans, workContentSpans, orgLabel, orgsByDepartment, sameEmpNo, activeMembers, currentAssessment, rowsInTab, teamTabs, expiryState, licenseRows, licensesByName, licenseNameOptions, skillTeams, dashboard, rowsForStaff, teamTwins, staffKindOf, currentOrgs, orderMembers, parseSkillGrid, trimGrid, unifyLevelMarks, moveBlock, insertAfter, parseTsv, parseSkillImport, skillImportAssessments, parseRoster, goalProgress, activeGoals, unlistedLicenseNames, sortedLicenseTypes, licensesByPerson, teamStats, moveId, personView, teamSkillRows, trainingMatrix, trainingStatus, type Dataset } from './calc'
import type { Assessment, Goal, PersonLicense, Training } from './types'

let seq = 0
const assess = (p: Partial<Assessment> & Pick<Assessment, 'personId' | 'skillId' | 'level'>): Assessment => ({
  id: `a${++seq}`,
  assessedOn: '2026-10-01',
  assessor: 'x',
  basis: '',
  createdAt: seq,
  ...p,
})

const base = (): Dataset => ({
  departments: [],
  persons: [
    { id: 'p1', empNo: '001', name: 'A', employmentType: '正社員', isActive: true },
    { id: 'p2', empNo: '002', name: 'B', employmentType: '正社員', isActive: true },
    { id: 'p3', empNo: '003', name: 'C', employmentType: '正社員', isActive: false },
  ],
  orgs: [
    { id: 'o1', name: '1チーム', isActive: true },
    { id: 'o2', name: '2チーム', isActive: true },
  ],
  assignments: [
    { id: 'g1', personId: 'p1', orgId: 'o1', startDate: '2026-04-01', endDate: null },
    { id: 'g2', personId: 'p2', orgId: 'o1', startDate: '2026-04-01', endDate: null },
    { id: 'g3', personId: 'p3', orgId: 'o1', startDate: '2026-04-01', endDate: null },
  ],
  skills: [
    { id: 's1', name: '重要', criteria: '', important: true, isActive: true },
    { id: 's2', name: '通常', criteria: '', important: false, isActive: true },
  ],
  requirements: [
    { id: 'r1', orgId: 'o1', skillId: 's1', requiredCount: 2, masteryLevel: 3, isActive: true },
    { id: 'r2', orgId: 'o1', skillId: 's2', requiredCount: 2, masteryLevel: 3, isActive: true },
  ],
  assessments: [],
  personLicenses: [],
  trainings: [],
  trainingCourses: [],
  licenseTypes: [],
  skillTabs: [],
  goals: [],
})

describe('currentAssessment', () => {
  it('評価日が最新の評価を返し、同日なら後から登録したものを返す', () => {
    const a = [
      assess({ personId: 'p1', skillId: 's1', level: 2, assessedOn: '2026-09-01' }),
      assess({ personId: 'p1', skillId: 's1', level: 4, assessedOn: '2026-10-01' }),
      assess({ personId: 'p1', skillId: 's1', level: 3, assessedOn: '2026-10-01' }),
      assess({ personId: 'p1', skillId: 's1', level: 1, assessedOn: '2026-08-01' }),
    ]
    expect(currentAssessment(a, 'p1', 's1')?.level).toBe(3)
  })
  it('評価が無ければ undefined(未評価)', () => {
    expect(currentAssessment([], 'p1', 's1')).toBeUndefined()
  })
})

describe('teamSkillRows', () => {
  it('在籍者のみ数え、習得判定レベル以上を習得者とする', () => {
    const d = base()
    d.assessments = [
      assess({ personId: 'p1', skillId: 's2', level: 3 }),
      assess({ personId: 'p2', skillId: 's2', level: 2 }), // 未達
      assess({ personId: 'p3', skillId: 's2', level: 4 }), // 非在籍
    ]
    const row = teamSkillRows(d, 'o1').find((r) => r.skill.id === 's2')!
    expect(row.masteredCount).toBe(1)
    expect(row.shortage).toBe(1)
    expect(row.status).toBe('short')
  })
  it('習得者0名は none、重要スキルで1名は single', () => {
    const d = base()
    d.assessments = [assess({ personId: 'p1', skillId: 's1', level: 3 })]
    const rows = teamSkillRows(d, 'o1')
    expect(rows.find((r) => r.skill.id === 's1')!.status).toBe('single')
    expect(rows.find((r) => r.skill.id === 's2')!.status).toBe('none')
  })
  it('適正人数を満たせば ok、不足は負にならない', () => {
    const d = base()
    d.assessments = [
      assess({ personId: 'p1', skillId: 's2', level: 3 }),
      assess({ personId: 'p2', skillId: 's2', level: 4 }),
    ]
    d.requirements[1].requiredCount = 1
    const row = teamSkillRows(d, 'o1').find((r) => r.skill.id === 's2')!
    expect(row.shortage).toBe(0)
    expect(row.status).toBe('ok')
  })
})

describe('異動後の扱い', () => {
  it('旧所属で得たスキルは消えず、現所属外として保持される', () => {
    const d = base()
    d.assessments = [assess({ personId: 'p1', skillId: 's1', level: 4 })]
    // p1 を o2 へ異動(o2 の要求スキルは s2 のみ)
    d.assignments[0].endDate = '2026-10-15'
    d.assignments.push({ id: 'g4', personId: 'p1', orgId: 'o2', startDate: '2026-10-15', endDate: null })
    d.requirements.push({ id: 'r3', orgId: 'o2', skillId: 's2', requiredCount: 1, masteryLevel: 3, isActive: true })

    const v = personView(d, 'p1')
    expect(v.currentOrg?.id).toBe('o2')
    expect(v.required.map((r) => r.skill.id)).toEqual(['s2'])
    expect(v.retained.map((r) => [r.skill.id, r.level])).toEqual([['s1', 4]])
    // 旧チームの習得人数からは外れる
    expect(activeMembers(d.persons, d.assignments, 'o1').map((p) => p.id)).toEqual(['p2'])
  })
})

describe('スキルの並び順', () => {
  it('order が小さい順に並び、order 未設定は末尾', () => {
    const d = base()
    d.requirements[0].order = 2
    d.requirements[1].order = 1
    expect(teamSkillRows(d, 'o1').map((r) => r.skill.id)).toEqual(['s2', 's1'])
    delete d.requirements[1].order
    expect(teamSkillRows(d, 'o1').map((r) => r.skill.id)).toEqual(['s1', 's2'])
  })
  it('moveId は対象の前後へ移動する', () => {
    expect(moveId(['a', 'b', 'c'], 'a', 'c', true)).toEqual(['b', 'c', 'a'])
    expect(moveId(['a', 'b', 'c'], 'c', 'a', false)).toEqual(['c', 'a', 'b'])
    expect(moveId(['a', 'b', 'c'], 'b', 'b', true)).toEqual(['a', 'b', 'c'])
  })
})

describe('資格の有効期限', () => {
  it('期限切れ・60日以内・それ以外・期限なしを判定する', () => {
    expect(expiryState('2026-10-29', '2026-10-30')).toBe('expired')
    expect(expiryState('2026-10-30', '2026-10-30')).toBe('soon')
    expect(expiryState('2026-12-29', '2026-10-30')).toBe('soon')
    expect(expiryState('2026-12-30', '2026-10-30')).toBe('ok')
    expect(expiryState(null, '2026-10-30')).toBe('none')
  })
})

describe('チームの集計', () => {
  it('コアスキル充足率は、習得者が適正人数に達したコアスキルの割合', () => {
    const d = base()
    d.skills.push({ id: 's3', name: 'コア2', criteria: '', important: true, isActive: true })
    d.requirements.push({ id: 'r3', orgId: 'o1', skillId: 's3', requiredCount: 1, masteryLevel: 3, isActive: true })
    // s1(コア, 適正2) は1名のみ → 未充足 / s3(コア, 適正1) は1名 → 充足 / s2 は非コア
    d.assessments = [
      assess({ personId: 'p1', skillId: 's1', level: 3 }),
      assess({ personId: 'p1', skillId: 's3', level: 4 }),
    ]
    const stat = teamStats(teamSkillRows(d, 'o1'))[0]
    expect(stat.rate).toBe(0.5)
    expect(stat.detail).toBe('充足 1 / コア 2')
  })
  it('コアスキルが無ければ算出しない', () => {
    const d = base()
    d.skills[0] = { ...d.skills[0], important: false }
    expect(teamStats(teamSkillRows(d, 'o1'))[0].rate).toBeUndefined()
  })
})

const license = (p: Partial<PersonLicense> & Pick<PersonLicense, 'id' | 'personId'>): PersonLicense => ({
  name: '資格',
  acquiredOn: '2025-01-01',
  expiresOn: null,
  certificate: null,
  isActive: true,
  createdAt: 0,
  ...p,
})

const training = (p: Partial<Training> & Pick<Training, 'id' | 'personId'>): Training => ({
  name: '研修',
  attendedOn: '2026-01-01',
  endDate: null,
  certificate: null,
  isActive: true,
  createdAt: 0,
  ...p,
})

describe('licenseRows', () => {
  it('期限切れ → まもなく期限 → 期限の近い順 → 期限なし の順に並べる', () => {
    const d = base()
    d.personLicenses = [
      license({ id: 'none', personId: 'p1', expiresOn: null }),
      license({ id: 'far', personId: 'p1', expiresOn: '2028-01-01' }),
      license({ id: 'soon', personId: 'p2', expiresOn: '2026-11-01' }),
      license({ id: 'expired', personId: 'p2', expiresOn: '2026-09-01' }),
      license({ id: 'near', personId: 'p1', expiresOn: '2027-06-01' }),
    ]
    expect(licenseRows(d, 'all', '2026-10-15').map((r) => r.record.id)).toEqual([
      'expired',
      'soon',
      'near',
      'far',
      'none',
    ])
  })
  it('取り消した記録と退職者の記録は出さない', () => {
    const d = base()
    d.personLicenses = [
      license({ id: 'ok', personId: 'p1' }),
      license({ id: 'cancelled', personId: 'p1', isActive: false }),
      license({ id: 'retired', personId: 'p3' }),
    ]
    expect(licenseRows(d, 'all', '2026-10-15').map((r) => r.record.id)).toEqual(['ok'])
  })
})

describe('trainingMatrix', () => {
  const ids = (m: ReturnType<typeof trainingMatrix>) =>
    m.groups.map((g) => [g.org?.id ?? 'none', g.rows.map((r) => r.person.id)])

  it('在籍者は研修が無くても行に出し、所属ごと(未所属は最後)・社員番号順に並べる', () => {
    const d = base()
    d.persons.push(
      { id: 'p4', empNo: '004', name: 'D', employmentType: '正社員', isActive: true },
      { id: 'p5', empNo: '010', name: 'E', employmentType: '正社員', isActive: true },
      { id: 'p6', empNo: '9', name: 'F', employmentType: '正社員', isActive: true },
    )
    d.assignments.push(
      { id: 'g5', personId: 'p5', orgId: 'o2', startDate: '2026-04-01', endDate: null },
      { id: 'g6', personId: 'p6', orgId: 'o2', startDate: '2026-04-01', endDate: null },
    )
    d.trainings = [training({ id: 't1', personId: 'p2', name: '安全' })]
    // p3 は退職者なので出さない。社員番号は数値として比べる(9 < 010)
    expect(ids(trainingMatrix(d, 'all'))).toEqual([
      ['o1', ['p1', 'p2']],
      ['o2', ['p6', 'p5']],
      ['none', ['p4']],
    ])
    expect(ids(trainingMatrix(d, 'o2'))).toEqual([['o2', ['p6', 'p5']]])
    expect(ids(trainingMatrix(d, 'none'))).toEqual([['none', ['p4']]])
  })

  it('同じ研修は開始日が最新の記録を使い、取り消しと退職者の記録は除く', () => {
    const d = base()
    d.trainings = [
      training({ id: 'old', personId: 'p1', name: 'B研修', attendedOn: '2025-01-01' }),
      training({ id: 'new', personId: 'p1', name: 'B研修', attendedOn: '2026-01-01' }),
      training({ id: 'a', personId: 'p2', name: 'A研修' }),
      training({ id: 'x', personId: 'p2', name: 'C研修', isActive: false }),
      training({ id: 'retired', personId: 'p3', name: 'D研修' }),
    ]
    const m = trainingMatrix(d, 'all')
    expect(m.columns.map((c) => c.name)).toEqual(['A研修', 'B研修'])
    const [p1, p2] = m.groups[0].rows
    expect(p1.cells.get('B研修')?.id).toBe('new')
    expect(p1.cells.has('A研修')).toBe(false)
    expect(p2.cells.get('A研修')?.id).toBe('a')
  })

  it('列は有効な研修マスタすべて＋記録が残っている削除済みの研修(名称順)', () => {
    const d = base()
    d.trainingCourses = [
      { id: 'c1', name: 'B研修', isActive: true, createdAt: 0 },
      { id: 'c2', name: 'D研修', isActive: true, createdAt: 0 },
      { id: 'c3', name: 'A研修', isActive: false, createdAt: 0 },
      { id: 'c4', name: 'E研修', isActive: false, createdAt: 0 },
    ]
    d.trainings = [training({ id: 'a', personId: 'p1', name: 'A研修' })]
    const m = trainingMatrix(d, 'all')
    // D研修は誰も受けていないが、登録できるよう列に出す。E研修は削除済みで記録も無いので出さない
    expect(m.columns.map((c) => [c.name, c.course?.id])).toEqual([
      ['A研修', undefined],
      ['B研修', 'c1'],
      ['D研修', 'c2'],
    ])
  })
})

describe('trainingStatus', () => {
  const t = (attendedOn: string, endDate: string | null) => ({ attendedOn, endDate })
  it('開始前は受講予定、期間中は受講中、終了後は修了', () => {
    expect(trainingStatus(t('2026-12-10', '2027-05-31'), '2026-12-02')).toBe('受講予定')
    expect(trainingStatus(t('2026-06-01', '2026-12-02'), '2026-12-02')).toBe('受講中')
    expect(trainingStatus(t('2026-06-01', '2026-12-01'), '2026-12-02')).toBe('修了')
  })
  it('終了日が無い(1日だけの)研修は、当日が受講中・翌日から修了', () => {
    expect(trainingStatus(t('2026-12-02', null), '2026-12-02')).toBe('受講中')
    expect(trainingStatus(t('2026-12-01', null), '2026-12-02')).toBe('修了')
    expect(trainingStatus(t('2026-12-03', null), '2026-12-02')).toBe('受講予定')
  })
  it('旧形式(期間なし・手入力の修了状況)の記録は手入力の値を使い、未修了は未受講とみなす', () => {
    expect(trainingStatus({ attendedOn: '2020-01-01', completion: '受講中' }, '2026-12-02')).toBe('受講中')
    expect(trainingStatus({ attendedOn: '2020-01-01', completion: '未修了' }, '2026-12-02')).toBe('未受講')
    expect(trainingStatus({ attendedOn: '2020-01-01', completion: '修了' }, '2026-12-02')).toBe('修了')
  })
})

describe('licensesByPerson', () => {
  it('在籍者は資格が無くても出し、資格は期限切れ → まもなく → 期限の近い順 → 期限なし', () => {
    const d = base()
    d.personLicenses = [
      license({ id: 'none', personId: 'p1', name: 'A', expiresOn: null }),
      license({ id: 'far', personId: 'p1', name: 'B', expiresOn: '2030-01-01' }),
      license({ id: 'expired', personId: 'p1', name: 'C', expiresOn: '2026-01-01' }),
      license({ id: 'soon', personId: 'p1', name: 'D', expiresOn: '2026-11-01' }),
      license({ id: 'cancelled', personId: 'p1', name: 'E', isActive: false }),
      license({ id: 'retired', personId: 'p3', name: 'F' }),
    ]
    const groups = licensesByPerson(d, 'all', '2026-10-15')
    expect(groups.map((g) => [g.org?.id, g.rows.map((r) => r.person.id)])).toEqual([['o1', ['p1', 'p2']]])
    expect(groups[0].rows[0].licenses.map((l) => l.id)).toEqual(['expired', 'soon', 'far', 'none'])
    expect(groups[0].rows[1].licenses).toEqual([])
  })
})

describe('orgsByDepartment / orgLabel', () => {
  it('部門の順・部門内の順でまとめ、部門未設定のチームは最後。ラベルには部門名を付ける', () => {
    const d = base()
    d.departments = [
      { id: 'd2', name: '飼料部門', order: 2, isActive: true },
      { id: 'd1', name: '醸造部門', order: 1, isActive: true },
    ]
    d.orgs = [
      { id: 'x', name: '旧チーム', isActive: true },
      { id: 'a', name: '営業チーム', isActive: true, departmentId: 'd1', order: 2 },
      { id: 'b', name: '製造チーム', isActive: true, departmentId: 'd1', order: 1 },
      { id: 'c', name: '製造チーム', isActive: true, departmentId: 'd2', order: 1 },
    ]
    const groups = orgsByDepartment(d)
    expect(groups.map((g) => [g.department?.name, g.orgs.map((o) => o.id)])).toEqual([
      ['醸造部門', ['b', 'a']],
      ['飼料部門', ['c']],
      [undefined, ['x']],
    ])
    expect(orgLabel(d, d.orgs[3])).toBe('飼料部門 / 製造チーム')
    expect(orgLabel(d, d.orgs[0])).toBe('旧チーム')
  })
})

describe('groupRowsByTab', () => {
  it('タブの並び順にまとめ、未分類(削除済みタブを含む)は最後。空のまとまりは出さない', () => {
    const d = base()
    d.skills.push({ id: 's3', name: '三', criteria: '', important: false, isActive: true })
    d.requirements = [
      { id: 'r1', orgId: 'o1', skillId: 's1', requiredCount: 1, masteryLevel: 3, isActive: true, order: 1, tabId: 't2' },
      { id: 'r2', orgId: 'o1', skillId: 's2', requiredCount: 1, masteryLevel: 3, isActive: true, order: 2, tabId: 'gone' },
      { id: 'r3', orgId: 'o1', skillId: 's3', requiredCount: 1, masteryLevel: 3, isActive: true, order: 3, tabId: 't1' },
    ]
    d.skillTabs = [
      { id: 't1', orgId: 'o1', name: '製造', order: 1, isActive: true, createdAt: 1 },
      { id: 't2', orgId: 'o1', name: '出荷', order: 2, isActive: true, createdAt: 2 },
      { id: 't3', orgId: 'o1', name: '空', order: 3, isActive: true, createdAt: 3 },
    ]
    const groups = groupRowsByTab(teamSkillRows(d, 'o1'), teamTabs(d, 'o1'))
    expect(groups.map((g) => [g.tab?.name, g.rows.map((r) => r.requirement.id)])).toEqual([
      ['製造', ['r3']],
      ['出荷', ['r1']],
      [undefined, ['r2']],
    ])
  })
})

describe('skillNameSpans', () => {
  it('連続する同じスキル名(前後の空白は無視)を1つにまとめ、離れた同名はまとめない', () => {
    const row = (name: string) => ({ skill: { name } }) as Parameters<typeof skillNameSpans>[0][number]
    const rows = ['A', 'B', 'B ', 'B', 'C', 'B'].map(row)
    expect(skillNameSpans(rows)).toEqual([1, 3, 0, 0, 1, 1])
    expect(skillNameSpans([])).toEqual([])
  })
})

describe('workContentSpans', () => {
  it('同じスキル名で作業内容が同じ行をまとめる。空欄や別のスキル名とはまとめない', () => {
    const row = (name: string, workContent: string) => ({ skill: { name, workContent } }) as Parameters<typeof workContentSpans>[0][number]
    const rows = [row('P', 'ラダー'), row('P', 'ラダー '), row('P', ''), row('P', ''), row('Q', 'ラダー')]
    expect(workContentSpans(rows)).toEqual([2, 0, 1, 1, 1])
  })
})

describe('clusterByName', () => {
  it('同じスキル名の中で、離れた同じ作業内容を寄せる', () => {
    const rows = [['P', 'x'], ['P', 'y'], ['P', 'x'], ['P', '']].map(([name, workContent], i) => ({ i, skill: { name, workContent } }))
    expect(clusterByName(rows).map((r) => r.i)).toEqual([0, 2, 1, 3])
  })

  it('離れた同じスキル名を最初の位置に寄せる。それ以外の順は変えない', () => {
    const rows = ['A', 'B', 'C', 'B ', 'A', 'D'].map((name, i) => ({ i, skill: { name } }))
    expect(clusterByName(rows).map((r) => r.i)).toEqual([0, 4, 1, 3, 2, 5])
  })
})

describe('moveSkillRow', () => {
  const names: Record<string, string> = { a1: 'A', a2: 'A', b1: 'B', c1: 'C', c2: 'C' }
  const nameOf = (id: string) => names[id]
  const order = ['a1', 'a2', 'b1', 'c1', 'c2']
  it('同じ名前の中では1行だけ動かす', () => {
    expect(moveSkillRow(order, nameOf, 'a2', 'a1', false)).toEqual(['a2', 'a1', 'b1', 'c1', 'c2'])
  })
  it('別の名前へは同じ名前の行をまとめて、相手のまとまりの前後へ動かす', () => {
    expect(moveSkillRow(order, nameOf, 'a1', 'c1', true)).toEqual(['b1', 'c1', 'c2', 'a1', 'a2'])
    expect(moveSkillRow(order, nameOf, 'c2', 'b1', false)).toEqual(['a1', 'a2', 'c1', 'c2', 'b1'])
  })
})

describe('memberCoreRates', () => {
  it('コアスキルのうち習得レベル以上の評価がある割合。コア以外は数えない', () => {
    const d = base()
    d.skills.push({ id: 's3', name: '重要2', criteria: '', important: true, isActive: true })
    d.requirements.push({ id: 'r3', orgId: 'o1', skillId: 's3', requiredCount: 1, masteryLevel: 3, isActive: true })
    const a = (id: string, personId: string, skillId: string, level: 1 | 2 | 3 | 4) =>
      ({ id, personId, skillId, level, assessedOn: '2026-12-01', assessor: 'x', basis: '', createdAt: 1 })
    d.assessments = [a('a1', 'p1', 's1', 3), a('a2', 'p1', 's2', 4), a('a3', 'p2', 's3', 2)]
    const members = activeMembers(d.persons, d.assignments, 'o1')
    const rates = memberCoreRates(d, teamSkillRows(d, 'o1'), members)
    expect(rates.map((r) => [r.person.id, r.mastered, r.total, r.rate])).toEqual([
      ['p1', 1, 2, 0.5],
      ['p2', 0, 2, 0],
    ])
  })
})

describe('skillAssessors', () => {
  it('同じチームで、そのスキルの現在の評価が4の在籍者だけ。本人・退職者・別チームの人は除く', () => {
    const d = base()
    d.persons.push({ id: 'p4', empNo: '004', name: 'D', employmentType: '正社員', isActive: true })
    d.persons.push({ id: 'p5', empNo: '005', name: 'E', employmentType: '正社員', isActive: true })
    d.assignments.push({ id: 'g4', personId: 'p4', orgId: 'o1', startDate: '2026-04-01', endDate: null })
    d.assignments.push({ id: 'g5', personId: 'p5', orgId: 'o2', startDate: '2026-04-01', endDate: null })
    const a = (id: string, personId: string, level: 1 | 2 | 3 | 4, createdAt: number) =>
      ({ id, personId, skillId: 's1', level, assessedOn: '2026-12-01', assessor: 'x', basis: '', createdAt })
    d.assessments = [
      a('a1', 'p1', 4, 1),
      a('a2', 'p2', 4, 1),
      a('a3', 'p2', 3, 2), // 最新は3なので対象外
      a('a4', 'p3', 4, 1), // 退職者
      a('a5', 'p4', 4, 1),
      a('a6', 'p5', 4, 1), // 別のチーム
    ]
    expect(skillAssessors(d, 's1', 'p2').map((p) => p.id)).toEqual(['p1', 'p4'])
    expect(skillAssessors(d, 's1', 'p1').map((p) => p.id)).toEqual(['p4'])
    expect(skillAssessors(d, 's1', 'p5')).toEqual([])
    expect(skillAssessors(d, 's2', 'p2')).toEqual([])
  })
})

describe('currentAssessment の取り消し', () => {
  it('最新の記録が取り消し(level null)なら未評価。その後に評価し直せばその評価', () => {
    const a = (id: string, level: 3 | null, createdAt: number) =>
      ({ id, personId: 'p1', skillId: 's1', level, assessedOn: '2026-12-04', assessor: 'x', basis: '', createdAt })
    expect(currentAssessment([a('a1', 3, 1), a('a2', null, 2)], 'p1', 's1')).toBeUndefined()
    expect(currentAssessment([a('a1', 3, 1), a('a2', null, 2), a('a3', 3, 3)], 'p1', 's1')?.id).toBe('a3')
  })
})

describe('skillHolders', () => {
  it('全チームの評価がある在籍者を高い順に。同名・同作業内容の別スキルも合わせ、取り消し・退職者は除く', () => {
    const d = base()
    d.skills = [
      { id: 's1', name: 'PLC', workContent: 'ラダー', criteria: '', important: true, isActive: true },
      { id: 's9', name: 'PLC ', workContent: 'ラダー', criteria: '', important: false, isActive: true },
      { id: 's8', name: 'PLC', workContent: '別作業', criteria: '', important: false, isActive: true },
    ]
    d.persons.push({ id: 'p4', empNo: '004', name: 'D', employmentType: '正社員', isActive: true })
    d.assignments.push({ id: 'g4', personId: 'p4', orgId: 'o2', startDate: '2026-04-01', endDate: null })
    const a = (id: string, personId: string, skillId: string, level: 1 | 2 | 3 | 4 | null, createdAt = 1) =>
      ({ id, personId, skillId, level, assessedOn: '2026-12-01', assessor: 'x', basis: '', createdAt })
    d.assessments = [
      a('a1', 'p1', 's1', 2),
      a('a2', 'p1', 's9', 3), // 同じスキル(別登録)の高いほう
      a('a3', 'p2', 's1', 4),
      a('a4', 'p2', 's1', null, 2), // 取り消し
      a('a5', 'p3', 's1', 4), // 退職者
      a('a6', 'p4', 's9', 1), // 別チーム
      a('a7', 'p4', 's8', 4), // 作業内容が違うので別スキル
    ]
    expect(skillHolders(d, d.skills[0]).map((h) => [h.person.id, h.level, h.orgs[0]?.id])).toEqual([
      ['p1', 3, 'o1'],
      ['p4', 1, 'o2'],
    ])
  })
})

describe('inRecommendedPeriod', () => {
  const c = (recommendedFrom: number | null, recommendedTo: number | null) =>
    ({ id: 'c', name: 'SA', isActive: true, createdAt: 1, recommendedFrom, recommendedTo })
  it('勤続年数(入社◯年目)が推奨の範囲に入るか', () => {
    // SA: 入社2年目〜3年目 → 勤続年数 2・3 が該当
    expect(inRecommendedPeriod(c(2, 3), 1)).toBe(false)
    expect(inRecommendedPeriod(c(2, 3), 2)).toBe(true)
    expect(inRecommendedPeriod(c(2, 3), 3)).toBe(true)
    expect(inRecommendedPeriod(c(2, 3), 4)).toBe(false)
  })
  it('未入力なら該当しない。片方だけならその1年', () => {
    expect(inRecommendedPeriod(c(2, 3), null)).toBe(false)
    expect(inRecommendedPeriod(c(null, null), 1)).toBe(false)
    expect(inRecommendedPeriod(c(4, null), 4)).toBe(true)
    expect(inRecommendedPeriod(c(4, null), 3)).toBe(false)
    expect(inRecommendedPeriod(undefined, 1)).toBe(false)
  })
})

describe('trainingCellAlert', () => {
  const sa = { id: 'c', name: 'SA', isActive: true, createdAt: 1, recommendedFrom: 2, recommendedTo: 3 }
  it('推奨時期の中で未修了は黄(due)、過ぎて未受講は赤(overdue)', () => {
    expect(trainingCellAlert(sa, 1, '未受講')).toBeUndefined()
    expect(trainingCellAlert(sa, 2, '未受講')).toBe('due')
    expect(trainingCellAlert(sa, 3, '受講予定')).toBe('due')
    expect(trainingCellAlert(sa, 3, '修了')).toBeUndefined()
    expect(trainingCellAlert(sa, 4, '未受講')).toBe('overdue')
    expect(trainingCellAlert(sa, 4, '受講予定')).toBeUndefined()
    expect(trainingCellAlert(sa, 4, '修了')).toBeUndefined()
    expect(trainingCellAlert(sa, null, '未受講')).toBeUndefined()
  })
})

describe('trainingSummary', () => {
  it('推奨時期のある研修だけ。月ごとの予定者、対象者(推奨時期の中)、受講済、進捗率', () => {
    const d = base()
    d.persons.push({ id: 'p4', empNo: '004', name: 'D', employmentType: '正社員', isActive: true })
    d.assignments.push({ id: 'g4', personId: 'p4', orgId: 'o1', startDate: '2026-04-01', endDate: null })
    d.persons[0].yearsOfService = 2 // p1: SA の対象
    d.persons[1].yearsOfService = 3 // p2: SA の対象
    d.persons[3].yearsOfService = 5 // p4: 対象外
    d.trainingCourses = [
      { id: 'c1', name: 'SA', isActive: true, createdAt: 1, order: 1, recommendedFrom: 2, recommendedTo: 3 },
      { id: 'c2', name: 'HACCP', isActive: true, createdAt: 1, order: 2 },
    ]
    const tr = (id: string, personId: string, name: string, attendedOn: string) =>
      ({ id, personId, courseId: 'c1', name, attendedOn, endDate: null, isActive: true, createdAt: 1, certificate: null })
    d.trainings = [
      tr('t1', 'p1', 'SA', '2026-11-10'), // 修了
      tr('t2', 'p2', 'SA', '2026-12-20'), // 今月の予定
      tr('t3', 'p4', 'SA', '2027-01-15'), // 来月の予定(対象外の人でも予定者には数える)
      tr('t4', 'p1', 'HACCP', '2026-12-01'),
    ]
    const s = trainingSummary(d, trainingMatrix(d, 'all'), '2026-12-07')
    expect(s.months).toEqual(['2026-12', '2027-01'])
    expect(s.columns.map((c) => [c.name, c.monthly, c.target, c.done, c.rate])).toEqual([['SA', [1, 1], 2, 1, 0.5]])
    expect([s.total.target, s.total.done, s.total.rate]).toEqual([2, 1, 0.5])
  })
})

describe.each(['パート', '派遣'])('研修の集計から%sを外す', (employmentType) => {
  const d = () => {
    const x = base()
    x.persons[0] = { ...x.persons[0], yearsOfService: 2 }
    x.persons[1] = { ...x.persons[1], yearsOfService: 2, employmentType }
    x.trainingCourses = [{ id: 'c1', name: 'SA', isActive: true, createdAt: 1, order: 1, recommendedFrom: 2, recommendedTo: 3 }]
    x.trainings = [
      { id: 't1', personId: 'p2', courseId: 'c1', name: 'SA', attendedOn: '2026-12-01', endDate: null, isActive: true, createdAt: 1, certificate: null },
    ]
    return x
  }
  it('includePart が false なら行に出さない', () => {
    const ids = (part: boolean) => trainingMatrix(d(), 'all', part).groups.flatMap((g) => g.rows.map((r) => r.person.id))
    expect(ids(true)).toEqual(['p1', 'p2'])
    expect(ids(false)).toEqual(['p1'])
  })
  it('表示していても、進捗表とダッシュボードの受講率には数えない', () => {
    const x = d()
    const s = trainingSummary(x, trainingMatrix(x, 'all', true), '2026-12-24')
    expect(s.columns.map((c) => [c.monthly, c.target, c.done])).toEqual([[[0, 0], 1, 0]])
    const dash = dashboard(x, '2026-12-24')
    expect(dash.total.trainings[0].ratio).toMatchObject({ num: 0, den: 1 })
    // 一人前比率からも除く
    x.persons[1].partnerRank = '一人前パートナー'
    const after = dashboard(x, '2026-12-24')
    expect(after.total.ichininmae).toMatchObject({ num: 0, den: 1 })
    expect(after.groups.flatMap((g) => g.rows).find((r) => r.org.id === 'o1')?.ichininmae).toMatchObject({ num: 0, den: 1 })
    // 人数には含めたまま
    expect(dash.total.members).toBe(2)
  })
})

describe('sameEmpNo', () => {
  it('先頭の0や前後の空白だけが違う番号は同じとみなす', () => {
    expect(sameEmpNo('0001', '00001')).toBe(true)
    expect(sameEmpNo(' 1001', '1001')).toBe(true)
    expect(sameEmpNo('0', '000')).toBe(true)
    expect(sameEmpNo('1001', '1002')).toBe(false)
    expect(sameEmpNo('A01', 'A1')).toBe(false)
  })
})

describe('teamTabs / rowsInTab', () => {
  it('有効なタブだけを並び順で返し、タブにはそのタブのスキルだけ、all には全スキルを出す', () => {
    const d = base()
    d.skillTabs = [
      { id: 't2', orgId: 'o1', name: '包装', order: 2, isActive: true, createdAt: 1 },
      { id: 't1', orgId: 'o1', name: '製造', order: 1, isActive: true, createdAt: 2 },
      { id: 't3', orgId: 'o1', name: '削除済み', order: 3, isActive: false, createdAt: 3 },
      { id: 't4', orgId: 'o2', name: '他チーム', order: 1, isActive: true, createdAt: 4 },
    ]
    d.requirements[0].tabId = 't1'
    d.requirements[1].tabId = 't3' // 削除済みタブのスキルは all にだけ出る
    expect(teamTabs(d, 'o1').map((t) => t.id)).toEqual(['t1', 't2'])
    const rows = teamSkillRows(d, 'o1')
    expect(rowsInTab(rows, 't1').map((r) => r.skill.id)).toEqual(['s1'])
    expect(rowsInTab(rows, 't2')).toEqual([])
    expect(rowsInTab(rows, ALL_TAB).map((r) => r.skill.id)).toEqual(['s1', 's2'])
  })
})

describe('licensesByName', () => {
  it('資格名ごとにまとめ(名称順)、保有者は期限が気になる人から', () => {
    const d = base()
    d.personLicenses = [
      license({ id: 'x1', personId: 'p1', name: 'フォークリフト', expiresOn: null }),
      license({ id: 'x2', personId: 'p2', name: 'フォークリフト', expiresOn: '2026-01-01' }),
      license({ id: 'y1', personId: 'p1', name: 'QC検定' }),
    ]
    const items = licensesByName(d, 'all', '2026-10-15')
    expect(items.map((i) => [i.name, i.holders.map((h) => h.record.id)])).toEqual([
      ['QC検定', ['y1']],
      ['フォークリフト', ['x2', 'x1']],
    ])
  })
})

describe('資格マスタ', () => {
  const withTypes = () => {
    const d = base()
    d.licenseTypes = [
      { id: 't1', name: 'フォークリフト', isActive: true, createdAt: 1, order: 1 },
      { id: 't2', name: '危険物乙4', isActive: true, createdAt: 2, order: 2 },
      { id: 't3', name: '削除済み', isActive: false, createdAt: 3, order: 0 },
    ]
    d.personLicenses = [
      license({ id: 'x1', personId: 'p1', name: 'フォークリフト' }),
      license({ id: 'y1', personId: 'p1', name: 'QC検定' }),
      license({ id: 'z1', personId: 'p2', name: '危険物乙4' }),
      license({ id: 'c1', personId: 'p2', name: '取り消し済み', isActive: false }),
    ]
    return d
  }
  it('候補はマスタの並び順(まだ誰も持っていない資格も含む)のあとに、マスタに無い登録済みの名称', () => {
    const d = withTypes()
    d.licenseTypes.push({ id: 't4', name: '未保有の資格', isActive: true, createdAt: 4, order: 3 })
    expect(licenseNameOptions(d)).toEqual(['フォークリフト', '危険物乙4', '未保有の資格', 'QC検定'])
    expect(unlistedLicenseNames(d)).toEqual(['QC検定'])
  })
  it('資格ごとの表示はマスタの並び順、マスタに無いものは後ろ', () => {
    expect(licensesByName(withTypes(), 'all', '2026-10-15').map((i) => i.name)).toEqual([
      'フォークリフト',
      '危険物乙4',
      'QC検定',
    ])
  })
  it('無効化した資格は並び順・候補に使わない', () => {
    expect(sortedLicenseTypes(withTypes().licenseTypes).map((t) => t.id)).toEqual(['t1', 't2'])
  })
})

describe('skillTeams', () => {
  it('いま要求スキルにしているチームを返し、どこにも無ければ外したチームを返す', () => {
    const d = base()
    d.requirements.push(
      { id: 'r3', orgId: 'o2', skillId: 's1', requiredCount: 1, masteryLevel: 3, isActive: false },
      { id: 'r4', orgId: 'o2', skillId: 's3', requiredCount: 1, masteryLevel: 3, isActive: false },
    )
    expect(skillTeams(d, 's1').map((o) => o.id)).toEqual(['o1'])
    expect(skillTeams(d, 's3').map((o) => o.id)).toEqual(['o2'])
    expect(skillTeams(d, 'none')).toEqual([])
  })
})

describe('dashboard', () => {
  it('チームごとに一人前比率・コア習得率・充足項目を出し、全体は合計で計算する', () => {
    const d = base()
    d.persons[0] = { ...d.persons[0], partnerRank: '一人前パートナー' }
    d.assessments = [
      assess({ personId: 'p1', skillId: 's1', level: 3 }),
      assess({ personId: 'p2', skillId: 's1', level: 4 }),
      assess({ personId: 'p1', skillId: 's2', level: 3 }),
    ]
    const dash = dashboard(d, '2026-12-17')
    const o1 = dash.groups.flatMap((g) => g.rows).find((r) => r.org.id === 'o1')!
    expect(o1.members).toBe(2)
    expect(o1.ichininmae).toEqual({ num: 1, den: 2, rate: 0.5 })
    expect(o1.core).toEqual({ num: 1, den: 1, rate: 1 })
    expect(o1.items).toEqual({ num: 1, den: 2, rate: 0.5 })
    const o2 = dash.groups.flatMap((g) => g.rows).find((r) => r.org.id === 'o2')!
    expect(o2.core.rate).toBeUndefined()
    expect(dash.total.items).toEqual({ num: 1, den: 2, rate: 0.5 })
    expect(dash.total.members).toBe(2)
  })

  it('研修の受講率は推奨時期の中の人と推奨時期を過ぎた人を対象者にする', () => {
    const d = base()
    d.persons[0].yearsOfService = 2 // p1: 推奨時期の中・修了
    d.persons[1].yearsOfService = 5 // p2: 推奨時期を過ぎて未受講
    d.trainingCourses = [{ id: 'c1', name: 'SA', isActive: true, createdAt: 1, order: 1, recommendedFrom: 2, recommendedTo: 3 }]
    d.trainings = [
      { id: 't1', personId: 'p1', courseId: 'c1', name: 'SA', attendedOn: '2026-11-10', endDate: null, isActive: true, createdAt: 1, certificate: null },
    ]
    const dash = dashboard(d, '2026-12-17')
    const o1 = dash.groups.flatMap((g) => g.rows).find((r) => r.org.id === 'o1')!
    expect(o1.trainings).toEqual([{ name: 'SA', ratio: { num: 1, den: 2, rate: 0.5 } }])
    expect(dash.total.trainings).toEqual([{ name: 'SA', ratio: { num: 1, den: 2, rate: 0.5 } }])
  })
})

describe('goalProgress', () => {
  const goal = (over: Partial<Goal>): Goal => ({
    id: 'g', kind: 'KPI', orgId: null, title: 't', metric: 'manual', target: 10, current: null, unit: '名',
    dueDate: null, isActive: true, createdAt: 1, updatedAt: 1, ...over,
  })
  it('手入力は現在値 / 目標値。自動の指標はダッシュボードの % を現在値にする', () => {
    const d = base()
    d.assessments = [assess({ personId: 'p1', skillId: 's1', level: 3 }), assess({ personId: 'p2', skillId: 's1', level: 3 })]
    const dash = dashboard(d, '2026-12-17')
    expect(goalProgress(goal({ current: 4 }), dash)).toEqual({ current: 4, unit: '名', rate: 0.4 })
    expect(goalProgress(goal({}), dash).rate).toBeUndefined()
    // o1 のコア習得率は 100%、目標 80% → 進捗率 125%
    expect(goalProgress(goal({ orgId: 'o1', metric: 'core', target: 80 }), dash)).toEqual({ current: 100, unit: '%', rate: 1.25 })
    // 全体の適正人数を満たす項目 1/2 = 50%、目標 100%
    expect(goalProgress(goal({ metric: 'items', target: 100 }), dash).rate).toBe(0.5)
  })
  it('activeGoals は無効なものを除き、KGI を先に並べる', () => {
    const gs = [goal({ id: 'a', createdAt: 1 }), goal({ id: 'b', kind: 'KGI', createdAt: 2 }), goal({ id: 'c', isActive: false }), goal({ id: 'd', orgId: 'o1' })]
    expect(activeGoals(gs, null).map((g) => g.id)).toEqual(['b', 'a'])
  })
})

describe('parseRoster', () => {
  it('タブ・カンマ区切りと、チーム名の下に字下げした氏名の書き方を読み、新規・移動・変更なしに分ける', () => {
    const d = base()
    const text = ['チーム名\t氏名', '1チーム\tA', '2チーム\tB', '2チーム, 新人 太郎', '1チーム', '　新人 花子', '2チーム\t別人\t001'].join('\n')
    const plan = parseRoster(d, text)
    expect(plan.errors).toEqual([])
    expect(plan.entries.map((e) => [e.line, e.org.id, e.name, e.action, e.fromOrgs[0]?.id])).toEqual([
      [2, 'o1', 'A', 'same', undefined],
      [3, 'o2', 'B', 'move', 'o1'],
      [4, 'o2', '新人 太郎', 'new', undefined],
      [6, 'o1', '新人 花子', 'new', undefined],
      // 社員番号があれば番号で同じ人を探す(001 は A)。A は2行目で1チームにも書いてあるので兼務
      [7, 'o2', '別人', 'add', undefined],
    ])
    expect(plan.entries[4].person?.id).toBe('p1')
  })
  it('見つからないチーム・同名チーム・重複はエラーにする', () => {
    const d = base()
    d.departments = [
      { id: 'd1', name: '醸造部門', order: 1, isActive: true },
      { id: 'd2', name: '飼料部門', order: 2, isActive: true },
    ]
    d.orgs = [
      { id: 'o1', name: '製造チーム', isActive: true, departmentId: 'd1' },
      { id: 'o2', name: '製造チーム', isActive: true, departmentId: 'd2' },
    ]
    const plan = parseRoster(d, ['製造チーム\tX', '飼料部門/製造チーム\tY', '飼料部門 / 製造チーム\tY', 'ないチーム\tZ'].join('\n'))
    expect(plan.entries.map((e) => [e.org.id, e.name])).toEqual([['o2', 'Y']])
    expect(plan.errors).toHaveLength(3)
    expect(plan.errors[0]).toContain('複数の部門')
    expect(plan.errors[1]).toContain('2行目と同じ人')
    expect(plan.errors[2]).toContain('見つかりません')
  })
})

describe('兼務(2つ以上のチームに所属)', () => {
  const dual = () => {
    const d = base()
    d.assignments.push({ id: 'g9', personId: 'p1', orgId: 'o2', startDate: '2026-05-01', endDate: null })
    return d
  }
  it('両方のチームのメンバーになり、先に所属したほうを主な所属にする', () => {
    const d = dual()
    expect(activeMembers(d.persons, d.assignments, 'o1').map((p) => p.id)).toContain('p1')
    expect(activeMembers(d.persons, d.assignments, 'o2').map((p) => p.id)).toEqual(['p1'])
    expect(currentOrgs(d, 'p1').map((o) => o.id)).toEqual(['o1', 'o2'])
  })
  it('人財画面は両方の要求スキルを出す', () => {
    const d = dual()
    d.skills.push({ id: 's3', name: '別チーム', criteria: '', important: false, isActive: true })
    d.requirements.push({ id: 'r3', orgId: 'o2', skillId: 's3', requiredCount: 1, masteryLevel: 3, isActive: true })
    const v = personView(d, 'p1')
    expect(v.required.map((r) => [r.skill.id, r.teams.map((o) => o.id)]).sort()).toEqual([
      ['s1', ['o1']],
      ['s2', ['o1']],
      ['s3', ['o2']],
    ])
  })
  it('要求スキルをチームごとに、チーム画面の並び順で分ける。両方で使うスキルは両方に出し、判定はチームごと', () => {
    const d = dual()
    d.requirements[0].order = 2
    d.requirements[1].order = 1
    d.requirements.push({ id: 'r3', orgId: 'o2', skillId: 's1', requiredCount: 1, masteryLevel: 2, isActive: true })
    d.assessments = [assess({ personId: 'p1', skillId: 's1', level: 2, assessedOn: '2026-12-01' })]
    expect(personView(d, 'p1').requiredByOrg.map((g) => [g.org.id, g.rows.map((r) => [r.skill.id, r.achieved])])).toEqual([
      ['o1', [['s2', false], ['s1', false]]],
      ['o2', [['s1', true]]],
    ])
  })
  it('研修の一覧は、最初に所属したチームにだけ出す(あとから兼務したチームには出さない)', () => {
    const d = dual()
    const ids = (f: string) => trainingMatrix(d, f).groups.flatMap((g) => g.rows.map((r) => [g.org?.id, r.person.id]))
    expect(ids('all').filter(([, p]) => p === 'p1')).toEqual([['o1', 'p1']])
    expect(ids('o1')).toContainEqual(['o1', 'p1'])
    expect(ids('o2')).toEqual([])
  })
  it('開始日が同じなら、先に登録した方を最初の所属とする', () => {
    const d = dual()
    d.assignments = d.assignments.map((a) => (a.id === 'g9' ? { ...a, id: 'a0', startDate: '2026-04-01', createdAt: 5 } : a))
    expect(currentOrgs(d, 'p1').map((o) => o.id)).toEqual(['o1', 'o2'])
  })
  it('同じ氏名の人は、同じチームにいるときだけ統合の対象にする', () => {
    const d = base()
    d.persons.push({ id: 'p9', empNo: '', name: 'A', employmentType: '正社員', isActive: true })
    d.assignments.push({ id: 'h1', personId: 'p9', orgId: 'o2', startDate: '2026-05-01', endDate: null })
    expect(teamTwins(d, d.persons[0])).toEqual([])
    d.assignments.push({ id: 'h2', personId: 'p1', orgId: 'o2', startDate: '2026-06-01', endDate: null })
    expect(teamTwins(d, d.persons[0]).map((p) => p.id)).toEqual(['p9'])
  })
  it('ダッシュボードの合計は1人として数える', () => {
    const one = dashboard(base(), '2026-12-23')
    const two = dashboard(dual(), '2026-12-23')
    expect(two.total.members).toBe(one.total.members)
    expect(two.groups.flatMap((g) => g.rows).find((r) => r.org.id === 'o2')?.members).toBe(1)
  })
  it('名簿: 2チームに書いた人は両方に所属し、mode が add なら今のチームも残す', () => {
    const show = (d: Dataset, text: string, mode?: 'move' | 'add') =>
      parseRoster(d, text, mode).entries.map((e) => [e.org.id, e.name, e.action, e.fromOrgs.map((o) => o.id)])
    expect(show(base(), '1チーム\t新人\n2チーム\t新人')).toEqual([['o1', '新人', 'new', []], ['o2', '新人', 'add', []]])
    expect(show(base(), '1チーム\tA\n2チーム\tA')).toEqual([['o1', 'A', 'same', []], ['o2', 'A', 'add', []]])
    expect(show(base(), '2チーム\tA', 'add')).toEqual([['o2', 'A', 'add', []]])
    expect(show(base(), '2チーム\tA')).toEqual([['o2', 'A', 'move', ['o1']]])
  })
  it('Excel 取り込み: 別のチームの同じ氏名は兼務が初期値で、別の人としても登録できる', () => {
    const table = [['作業工程', '作業内容', '作業基準', '氏名'], ['', '', '', 'A'], ['X', 'Y', 'Z', '3']]
    const a = parseSkillGrid(base(), 'o2', table)
    expect(a.people.map((p) => [p.person?.id, p.status])).toEqual([['p1', 'other']])
    const b = parseSkillGrid(base(), 'o2', table, { A: 'new' })
    expect(b.people.map((p) => [p.person?.id, p.status, p.candidates.length])).toEqual([[undefined, 'other', 1]])
  })
})

describe('正社員／パート・派遣の切り替え', () => {
  it('雇用区分がパートと派遣の人をパート・派遣に、それ以外(未入力を含む)は正社員に出す', () => {
    expect(['正社員', 'パート', '派遣', ''].map((employmentType) => staffKindOf({ employmentType }))).toEqual(['正社員', 'パート・派遣', 'パート・派遣', '正社員'])
  })
  it('アシスタント対象のスキルはパート・派遣にも出し、正社員には全部出す', () => {
    const d = base()
    d.skills[1].assistant = true
    const rows = teamSkillRows(d, 'o1')
    expect(rowsForStaff(rows, 'パート・派遣').map((r) => r.skill.id)).toEqual(['s2'])
    expect(rowsForStaff(rows, '正社員')).toHaveLength(2)
  })
})

describe('parseTsv', () => {
  it('タブ区切りと、" で囲まれた改行入りのセルを読む', () => {
    expect(parseTsv('a\t"x\ny ""z"""\tb\r\nc\t\td\n')).toEqual([
      ['a', 'x\ny "z"', 'b'],
      ['c', '', 'd'],
    ])
  })
})

describe('parseSkillImport', () => {
  const t = (rows: string[][]) => rows.map((r) => r.map((c) => (c.includes('\n') ? `"${c}"` : c)).join('\t')).join('\n')
  const excel = t([
    ['作業工程', '作業(スキル)内容', '作業(スキル)基準', '頻度', '適性\n人数\nクリア', '適正\n人数', '現在\n習得\n人数', '氏名', '', ''],
    ['', '', '', '', '', '', '', 'A', 'B', '新人'],
    ['基礎教育計画', '', '教育計画に沿ったカリキュラムを履修している', '随時', '×', '4', '3', '2', '4', '－'],
    ['クラフトライン', '保守・機能改善', '各種マスタ設定\n業者と相談', '随時', '○', '2', '2', '4', '4', '-'],
    ['', '運用フロー', '食品部門の運用フローを理解\nしている', '随時', '○', '2', '2', '4', '3', '2'],
    ['', '', '醸造部門の運用フローを理解している', '週次', '○', '2', '2', '4', '', ''],
    ['', '', '', '', '', '', '', '', '', ''],
  ])
  it('結合セルの空欄を引き継ぎ、氏名・頻度・適正人数・レベルを読む', () => {
    const d = base()
    const plan = parseSkillImport(d, 'o1', excel)
    expect(plan.errors).toEqual([])
    expect(plan.people.map((p) => [p.name, p.status])).toEqual([['A', 'team'], ['B', 'team'], ['新人', 'new']])
    expect(plan.rows.map((r) => [r.line, r.name, r.workContent, r.criteria, r.frequency, r.requiredCount, [...r.levels]])).toEqual([
      [3, '基礎教育計画', '', '教育計画に沿ったカリキュラムを履修している', '随時', 4, [[0, 2], [1, 4]]],
      [4, 'クラフトライン', '保守・機能改善', '各種マスタ設定\n業者と相談', '随時', 2, [[0, 4], [1, 4]]],
      [5, 'クラフトライン', '運用フロー', '食品部門の運用フローを理解\nしている', '随時', 2, [[0, 4], [1, 3], [2, 2]]],
      [6, 'クラフトライン', '運用フロー', '醸造部門の運用フローを理解している', '週次', 2, [[0, 4]]],
    ])
  })
  it('同じスキルがあれば更新扱いにし、今と同じレベルの評価は追加しない', () => {
    const d = base()
    d.skills.push({ id: 's9', name: 'クラフトライン', workContent: '保守・機能改善', criteria: '各種マスタ設定\n業者と相談', important: false, isActive: true })
    d.requirements.push({ id: 'r9', orgId: 'o1', skillId: 's9', requiredCount: 1, masteryLevel: 3, isActive: true })
    d.assessments = [assess({ personId: 'p1', skillId: 's9', level: 4 })]
    const plan = parseSkillImport(d, 'o1', excel)
    expect(plan.rows[1].existing?.skill.id).toBe('s9')
    const adds = skillImportAssessments(d, plan).filter((a) => a.rowIndex === 1)
    expect(adds).toEqual([{ rowIndex: 1, personIndex: 1, level: 4 }])
  })
  it('見出しが無い・レベル以外の値はエラーにする', () => {
    const d = base()
    expect(parseSkillImport(d, 'o1', 'a\tb').errors[0]).toContain('見出し')
    const bad = excel.replace('2\t4\t－', '○\t4\t－')
    expect(parseSkillImport(d, 'o1', bad).errors[0]).toContain('レベル（1〜4）ではありません')
  })
  it('評価の 0・－・空欄を「ー」にそろえ、評価なしとして読む(適正人数などの 0 は変えない)', () => {
    const d = base()
    const g = unifyLevelMarks(trimGrid(parseTsv(excel.replace('2\t4\t－', '0\t４\t０').replace('×\t4\t3', '×\t0\t0'))))
    expect(g).toHaveLength(6) // 末尾の空の行は落とす
    expect(g[2].slice(5)).toEqual(['0', '0', 'ー', '4', 'ー'])
    expect(g[5].slice(7)).toEqual(['4', 'ー', 'ー'])
    const plan = parseSkillGrid(d, 'o1', g)
    expect(plan.errors).toEqual([])
    expect([...plan.rows[0].levels]).toEqual([[1, 4]])
  })
  it('0 は表をそろえる前でもエラーにしない', () => {
    expect(parseSkillImport(base(), 'o1', excel.replace('2\t4\t－', '0\t4\t－')).errors).toEqual([])
  })
  it('原因のマスの列番号を付け、氏名の無い列の値は知らせる', () => {
    const plan = parseSkillImport(base(), 'o1', excel.replace('2\t4\t－', '○\t4\t－\t3'))
    expect([...plan.rows[0].badCols]).toEqual([7])
    expect([...plan.rows[0].warnCols]).toEqual([10])
    expect(plan.warnings.some((w) => w.startsWith('3行目: 氏名の無い列'))).toBe(true)
  })
  it('頻度の隔週・年次を読む', () => {
    const plan = parseSkillImport(base(), 'o1', excel.replace('履修している\t随時', '履修している\t隔週').replace('週次', '年次'))
    expect([plan.rows[0].frequency, plan.rows[3].frequency]).toEqual(['隔週', '年次'])
    expect(plan.warnings).toEqual([])
  })
  it('エラーは行に付け、読めなかったマスと場所(何行目・作業工程・基準)が分かるようにする', () => {
    const d = base()
    const plan = parseSkillImport(d, 'o1', excel.replace('2\t4\t－', '○\t4\t－'))
    const row = plan.rows.find((r) => r.line === 3)!
    expect(row.problems).toHaveLength(1)
    expect([...row.badCols]).toEqual([7])
    expect(plan.errors[0]).toMatch(/^3行目（基礎教育計画／教育計画に沿ったカリキュラムを履修し…）: 「A」の列/)
    expect(plan.rows.filter((r) => r.problems.length === 0)).toHaveLength(3)
  })
})

describe('orderMembers', () => {
  it('チームの並びの順に並べ、並びに無い人は後ろに元の順で置く', () => {
    const d = base()
    const ps = [d.persons[0], d.persons[1], d.persons[2]]
    expect(orderMembers(ps, ['p3', 'p1']).map((p) => p.id)).toEqual(['p3', 'p1', 'p2'])
    expect(orderMembers(ps, undefined).map((p) => p.id)).toEqual(['p1', 'p2', 'p3'])
  })
})

describe('moveBlock / insertAfter', () => {
  it('作業内容のまとまりを、相手のまとまりの前か後ろへまとめて動かす', () => {
    const order = ['a1', 'a2', 'b1', 'c1', 'c2']
    expect(moveBlock(order, ['c1', 'c2'], ['a1', 'a2'], false)).toEqual(['c1', 'c2', 'a1', 'a2', 'b1'])
    expect(moveBlock(order, ['a1', 'a2'], ['b1'], true)).toEqual(['b1', 'a1', 'a2', 'c1', 'c2'])
    expect(moveBlock(order, ['a1', 'a2'], ['a2'], true)).toEqual(order)
  })
  it('新しい行を指定した行のすぐ後ろに入れる(見つからなければ末尾)', () => {
    expect(insertAfter(['a', 'b', 'c'], 'a', 'n')).toEqual(['a', 'n', 'b', 'c'])
    expect(insertAfter(['a', 'b'], 'x', 'n')).toEqual(['a', 'b', 'n'])
  })
})
