import { useCallback, useState } from 'react'
import { currentAssignment, licenseNameOptions, orgsByDepartment, sortedOrgs, type Dataset } from './calc'
import { useDataset } from './data'
import { dashboardHref, licensesHref, trainingsHref, useRoute, teamHref } from './router'
import { DashboardPage } from './DashboardPage'
import { LicensesPage, TrainingsPage } from './RecordListPages'
import { AssessmentDialog } from './AssessmentDialog'
import { PersonPage } from './PersonPage'
import { TeamPage } from './TeamPage'
import { TextSizePicker } from './TextSizePicker'
import { PersonRecordDialog } from './PersonRecordDialog'
import { TeamSkillDialog } from './TeamSkillDialog'
import { TeamTabsDialog } from './TeamTabsDialog'
import { MergeDialog } from './MergeDialog'
import { PersonDialog } from './PersonDialog'
import { AddOrgDialog } from './AddOrgDialog'
import { StructureEditDialog } from './StructureEditDialog'
import { RosterDialog } from './RosterDialog'
import { SkillImportDialog } from './SkillImportDialog'
import { TransferDialog } from './TransferDialog'
import { TrainingDialog } from './TrainingDialog'
import { TrainingCoursesDialog } from './TrainingCoursesDialog'
import { LicenseTypesDialog } from './LicenseTypesDialog'
import { Toasts } from './ui'
import { UserBar } from './auth'
import type { User } from 'firebase/auth'

type DialogState =
  | { kind: 'assess'; personId: string; skillId: string }
  | { kind: 'transfer'; personId: string }
  /** 2人に分かれて登録された同じ人を1人にまとめる(personId の人を残す) */
  | { kind: 'merge'; personId: string }
  /** 資格・免許。licenseId があればその記録を修正、無ければ新規登録 */
  | { kind: 'license'; personId: string; licenseId?: string }
  /** 研修受講。trainingId があればその記録の期間を修正、無ければ新規登録(courseId で研修を選んだ状態にできる) */
  | { kind: 'training'; personId: string; courseId?: string; trainingId?: string }
  | { kind: 'trainingCourses' }
  | { kind: 'licenseTypes' }
  | {
      kind: 'teamSkill'
      orgId: string
      requirementId?: string
      tabId?: string | null
      placeAfter?: { afterId: string; orderedIds: string[] }
    }
  | { kind: 'teamTabs'; orgId: string }
  | { kind: 'skillImport'; orgId: string; tabId?: string }
  /** 氏名の追加(orgId)・編集と削除(personId) */
  | { kind: 'person'; orgId?: string; personId?: string }
  | { kind: 'addOrg'; departmentId?: string }
  | { kind: 'structureEdit' }
  | { kind: 'roster' }
  | undefined

export default function App({ user }: { user: User }) {
  const [retryKey, setRetryKey] = useState(0)
  const state = useDataset(retryKey)
  const route = useRoute()
  const [dialog, setDialog] = useState<DialogState>()
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([])
  // 左メニューで閉じた部門(キーは部門ID、部門なしは 'none')。表示中のチームがある部門は常に開く
  const [closedDepts, setClosedDepts] = useState<Set<string>>(new Set())

  const toast = useCallback((text: string) => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t, { id, text }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500)
  }, [])

  if (state.phase === 'loading') {
    return (
      <div className="center-screen" role="status">
        <div className="spinner" aria-hidden="true" />
        読み込み中…
      </div>
    )
  }
  if (state.phase === 'error') {
    return (
      <div className="center-screen" role="alert">
        <h1>データを読み込めませんでした</h1>
        <p className="muted">{state.message}</p>
        <p className="muted">
          {import.meta.env.DEV
            ? 'Firestore エミュレーターが起動しているか確認してください（npm start）。'
            : 'このアカウントでは表示する権限がない可能性があります。会社の Microsoft アカウントでログインし直してください。'}
        </p>
        <button className="btn primary" onClick={() => setRetryKey((k) => k + 1)}>
          再読み込み
        </button>
        <UserBar user={user} />
      </div>
    )
  }

  const data = state.data
  const orgs = sortedOrgs(data)

  if (data.persons.length === 0) {
    return (
      <div className="center-screen">
        <h1>データがまだありません</h1>
        <p className="muted">サンプルデータを投入してください。</p>
        <code>npm run seed</code>
        <button className="btn" onClick={() => setRetryKey((k) => k + 1)}>
          再読み込み
        </button>
      </div>
    )
  }

  // チーム画面でチーム未指定なら、先頭のチームを表示する
  const teamId = route.page === 'team' ? (route.id ?? orgs[0]?.id) : undefined
  const activeTeamId =
    route.page === 'person' ? currentTeamOf(data, route.id) : route.page === 'team' ? teamId : undefined
  // 人財画面はチームのスキルマップから開くので、スキルマップ側に含める
  const inSkillMap = route.page === 'team' || route.page === 'person'

  return (
    <div className="layout">
      <a className="skip-link" href="#main">
        本文へ移動
      </a>
      <nav className="sidebar" aria-label="メニュー">
        <div className="brand">
          スキルマップ
        </div>
        <ul className="nav-main">
          <li>
            <a
              href={dashboardHref}
              className="nav-section"
              aria-current={route.page === 'dashboard' ? 'page' : undefined}
            >
              ダッシュボード
            </a>
          </li>
          <li>
            <a
              href={orgs[0] ? teamHref(orgs[0].id) : '#/team'}
              className={`nav-section${inSkillMap ? ' active' : ''}`}
            >
              スキルマップ
            </a>
            <ul className="nav-sub" aria-label="部門・チーム">
              {orgsByDepartment(data).map((g) => {
                const key = g.department?.id ?? 'none'
                const open = !closedDepts.has(key) || g.orgs.some((o) => o.id === activeTeamId)
                return (
                  <li key={key} className="nav-dept">
                    <button
                      type="button"
                      className="nav-dept-toggle"
                      aria-expanded={open}
                      onClick={() =>
                        setClosedDepts((s) => {
                          const next = new Set(s)
                          if (open) next.add(key)
                          else next.delete(key)
                          return next
                        })
                      }
                    >
                      <span aria-hidden="true">{open ? '▾' : '▸'}</span> {g.department?.name ?? '部門なし'}
                    </button>
                    {open && (
                      <ul aria-label={`${g.department?.name ?? '部門なし'}のチーム`}>
                        {g.orgs.map((o) => (
                          <li key={o.id}>
                            <a href={teamHref(o.id)} aria-current={o.id === activeTeamId ? 'page' : undefined}>
                              <span>{o.name}</span>
                            </a>
                          </li>
                        ))}
                        {g.department && (
                          <li>
                            <button
                              type="button"
                              className="nav-add"
                              onClick={() => setDialog({ kind: 'addOrg', departmentId: g.department?.id })}
                            >
                              ＋ チームを追加
                            </button>
                          </li>
                        )}
                      </ul>
                    )}
                  </li>
                )
              })}
              <li>
                <button type="button" className="nav-add" onClick={() => setDialog({ kind: 'structureEdit' })}>
                  ✎ 部門・チームを編集
                </button>
              </li>
              <li>
                <button type="button" className="nav-add" onClick={() => setDialog({ kind: 'roster' })}>
                  ＋ 名簿をまとめて登録
                </button>
              </li>
            </ul>
          </li>
          <li>
            <a
              href={trainingsHref}
              className="nav-section"
              aria-current={route.page === 'trainings' ? 'page' : undefined}
            >
              研修
            </a>
          </li>
          <li>
            <a
              href={licensesHref}
              className="nav-section"
              aria-current={route.page === 'licenses' ? 'page' : undefined}
            >
              資格
            </a>
          </li>
        </ul>
        <TextSizePicker />
        <UserBar user={user} />
      </nav>

      <main id="main" className="main">
        {route.page === 'dashboard' ? (
          <DashboardPage data={data} onSaved={toast} />
        ) : route.page === 'trainings' ? (
          <TrainingsPage
            key={route.orgId ?? 'all'}
            data={data}
            initialOrgId={route.orgId}
            onOpenCell={(personId, column, existing) =>
              setDialog({ kind: 'training', personId, courseId: column.course?.id, trainingId: existing?.id })
            }
            onManageCourses={() => setDialog({ kind: 'trainingCourses' })}
            onToast={toast}
          />
        ) : route.page === 'licenses' ? (
          <LicensesPage
            data={data}
            onAddLicense={(personId) => setDialog({ kind: 'license', personId })}
            onEditLicense={(personId, licenseId) => setDialog({ kind: 'license', personId, licenseId })}
            onManageLicenseTypes={() => setDialog({ kind: 'licenseTypes' })}
          />
        ) : route.page === 'person' ? (
          <PersonPage
            data={data}
            personId={route.id}
            onEvaluate={(personId, skillId) => setDialog({ kind: 'assess', personId, skillId })}
            onTransfer={(personId) => setDialog({ kind: 'transfer', personId })}
            onMerge={(personId) => setDialog({ kind: 'merge', personId })}
            onEditPerson={(personId) => setDialog({ kind: 'person', personId })}
            onAddRecord={(recordKind) => setDialog({ kind: recordKind, personId: route.id })}
            onEditTraining={(trainingId) => setDialog({ kind: 'training', personId: route.id, trainingId })}
            onEditLicense={(licenseId) => setDialog({ kind: 'license', personId: route.id, licenseId })}
            onToast={toast}
          />
        ) : teamId ? (
          <TeamPage
            data={data}
            orgId={teamId}
            onEvaluate={(personId, skillId) => setDialog({ kind: 'assess', personId, skillId })}
            onAddSkill={(tabId, placeAfter) => setDialog({ kind: 'teamSkill', orgId: teamId, tabId, placeAfter })}
            onEditSkill={(requirementId) => setDialog({ kind: 'teamSkill', orgId: teamId, requirementId })}
            onManageTabs={() => setDialog({ kind: 'teamTabs', orgId: teamId })}
            onAddPerson={() => setDialog({ kind: 'person', orgId: teamId })}
            onMerge={(personId) => setDialog({ kind: 'merge', personId })}
            onImportExcel={(tabId) => setDialog({ kind: 'skillImport', orgId: teamId, tabId })}
            onToast={toast}
          />
        ) : (
          <p className="empty">チームが登録されていません。</p>
        )}
      </main>

      {dialog?.kind === 'assess' && (
        <AssessmentDialog
          data={data}
          personId={dialog.personId}
          skillId={dialog.skillId}
          onClose={() => setDialog(undefined)}
          onSaved={toast}
        />
      )}
      {dialog?.kind === 'transfer' && (
        <TransferDialog
          data={data}
          personId={dialog.personId}
          onClose={() => setDialog(undefined)}
          onSaved={toast}
        />
      )}
      {dialog?.kind === 'merge' && (
        <MergeDialog
          data={data}
          personId={dialog.personId}
          onClose={() => setDialog(undefined)}
          onSaved={toast}
        />
      )}
      {dialog?.kind === 'license' && (
        <PersonRecordDialog
          person={data.persons.find((p) => p.id === dialog.personId)!}
          existing={data.personLicenses.find((l) => l.id === dialog.licenseId)}
          nameSuggestions={licenseNameOptions(data)}
          onClose={() => setDialog(undefined)}
          onSaved={toast}
        />
      )}
      {dialog?.kind === 'training' && (
        <TrainingDialog
          data={data}
          person={data.persons.find((p) => p.id === dialog.personId)!}
          courseId={dialog.courseId}
          existing={data.trainings.find((t) => t.id === dialog.trainingId)}
          onClose={() => setDialog(undefined)}
          onSaved={toast}
          onManageCourses={() => setDialog({ kind: 'trainingCourses' })}
        />
      )}
      {dialog?.kind === 'trainingCourses' && (
        <TrainingCoursesDialog data={data} onClose={() => setDialog(undefined)} onSaved={toast} />
      )}
      {dialog?.kind === 'licenseTypes' && (
        <LicenseTypesDialog data={data} onClose={() => setDialog(undefined)} onSaved={toast} />
      )}
      {dialog?.kind === 'teamSkill' && (
        <TeamSkillDialog
          data={data}
          orgId={dialog.orgId}
          requirementId={dialog.requirementId}
          initialTabId={dialog.tabId}
          placeAfter={dialog.placeAfter}
          onClose={() => setDialog(undefined)}
          onSaved={toast}
        />
      )}
      {dialog?.kind === 'person' && (
        <PersonDialog
          data={data}
          orgId={dialog.orgId}
          personId={dialog.personId}
          onClose={() => setDialog(undefined)}
          onSaved={toast}
          onRemoved={(orgId) => {
            window.location.hash = orgId ? teamHref(orgId) : '#/team'
          }}
        />
      )}
      {dialog?.kind === 'addOrg' && (
        <AddOrgDialog
          data={data}
          initialDepartmentId={dialog.departmentId}
          onClose={() => setDialog(undefined)}
          onSaved={toast}
          onCreated={(orgId) => {
            window.location.hash = teamHref(orgId)
          }}
        />
      )}
      {dialog?.kind === 'skillImport' && (
        <SkillImportDialog data={data} orgId={dialog.orgId} initialTabId={dialog.tabId} onClose={() => setDialog(undefined)} onSaved={toast} />
      )}
      {dialog?.kind === 'roster' && (
        <RosterDialog data={data} onClose={() => setDialog(undefined)} onSaved={toast} />
      )}
      {dialog?.kind === 'structureEdit' && (
        <StructureEditDialog data={data} onClose={() => setDialog(undefined)} onSaved={toast} />
      )}
      {dialog?.kind === 'teamTabs' && (
        <TeamTabsDialog data={data} orgId={dialog.orgId} onClose={() => setDialog(undefined)} onSaved={toast} />
      )}
      <Toasts items={toasts} />
    </div>
  )
}

function currentTeamOf(data: Dataset, personId: string): string | undefined {
  return currentAssignment(data.assignments, personId)?.orgId
}
