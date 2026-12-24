import { describe, expect, it } from 'vitest'
import type { Dataset } from './calc'
import { planMerge } from './mergePerson'
import type { Assessment, Level } from './types'

const a = (id: string, personId: string, skillId: string, level: Level | null, assessedOn: string): Assessment =>
  ({ id, personId, skillId, level, assessedOn, assessor: '', basis: '', createdAt: 1 })

const base = (): Dataset => ({
  persons: [
    { id: 'k', empNo: '', name: '山田 太郎', employmentType: '正社員', isActive: true, yearsOfService: 3 },
    { id: 'x', empNo: '100', name: '山田太郎', employmentType: '正社員', isActive: true, yearsOfService: 5 },
  ],
  departments: [],
  orgs: [
    { id: 'o1', name: '1', isActive: true },
    { id: 'o2', name: '2', isActive: true, memberOrder: ['z', 'x', 'k'] },
  ],
  assignments: [
    { id: 'g1', personId: 'k', orgId: 'o1', startDate: '2026-04-01', endDate: null },
    { id: 'g2', personId: 'k', orgId: 'o2', startDate: '2026-12-24', endDate: null },
    { id: 'g3', personId: 'x', orgId: 'o2', startDate: '2026-05-01', endDate: null },
    { id: 'g4', personId: 'x', orgId: 'o1', startDate: '2025-04-01', endDate: '2026-01-01' },
  ],
  skills: ['s1', 's2', 's3', 's4'].map((id) => ({ id, name: id, criteria: '', important: false, isActive: true })),
  requirements: [], assessments: [], personLicenses: [], trainings: [], trainingCourses: [], licenseTypes: [], skillTabs: [], goals: [],
})

describe('planMerge', () => {
  it('評価を書き写し、違う評価は新しい日付の方にする。取り消し済み・同じ記録は写さない', () => {
    const d = base()
    d.assessments = [
      a('1', 'k', 's1', 2, '2026-12-01'),
      a('2', 'x', 's1', 4, '2026-12-10'),
      a('3', 'x', 's2', 3, '2026-12-01'),
      a('4', 'k', 's3', 3, '2026-12-01'),
      a('5', 'x', 's3', 2, '2026-12-02'),
      a('6', 'x', 's3', null, '2026-12-03'),
      a('7', 'k', 's4', 1, '2026-12-01'),
      a('8', 'x', 's4', 1, '2026-12-01'),
    ]
    const p = planMerge(d, 'k', 'x')!
    expect(p.copies.map((c) => [c.personId, c.skillId, c.level])).toEqual([['k', 's1', 4], ['k', 's2', 3]])
    expect(p.addedLevels).toBe(1)
    expect(p.levelChanges.map((c) => [c.skill.id, c.keep, c.other, c.result])).toEqual([['s1', 2, 4, 4]])
  })
  it('同じチームの所属は1つにして早い開始日にし、ほかの所属は付け替える', () => {
    const p = planMerge(base(), 'k', 'x')!
    expect(p.endAssignmentIds).toEqual(['g3'])
    expect(p.startDates).toEqual([{ assignmentId: 'g2', startDate: '2026-05-01' }])
    expect(p.assignmentIds).toEqual(['g4'])
    expect(p.memberOrders).toEqual([{ orgId: 'o2', memberOrder: ['z', 'k'] }])
  })
  it('未入力の項目だけ補い、違う値は残す人の方にする', () => {
    const p = planMerge(base(), 'k', 'x')!
    expect(p.personPatch).toEqual({ empNo: '100' })
    expect(p.conflicts).toEqual([{ label: '勤続年数', keep: '3', other: '5' }])
  })
  it('同じ資格・研修は付け替えない。証明書付きは付け替える', () => {
    const d = base()
    const l = (id: string, personId: string, certificate: { path: string; name: string } | null) =>
      ({ id, personId, name: 'フォークリフト', acquiredOn: '2020-01-01', expiresOn: null, certificate, isActive: true, createdAt: 1 })
    d.personLicenses = [l('l1', 'k', null), l('l2', 'x', null), l('l3', 'x', { path: 'p', name: 'n' })]
    d.trainings = [{ id: 't1', personId: 'x', name: 'SA', attendedOn: '2026-01-01', endDate: null, certificate: null, isActive: true, createdAt: 1 }]
    const p = planMerge(d, 'k', 'x')!
    expect([p.licenseIds, p.trainingIds, p.duplicateRecords]).toEqual([['l3'], ['t1'], 1])
  })
  it('同じ人どうし・削除済みの人はまとめられない', () => {
    const d = base()
    expect(planMerge(d, 'k', 'k')).toBeUndefined()
    d.persons[1].isActive = false
    expect(planMerge(d, 'k', 'x')).toBeUndefined()
  })
})
