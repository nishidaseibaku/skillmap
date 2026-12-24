import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  expiryState,
  currentOrgs,
  orgLabel,
  orgLabels,
  personView,
  sameNamePersons,
  trainingStatus,
  type Dataset,
  type PersonSkillRow,
} from './calc'
import { cancelRecord, openCertificate } from './data'
import { goBack, teamHref } from './router'
import type { Certificate, Org } from './types'
import { ExpiryTag, LevelBadge, Unrated, today } from './ui'
import { TrainingStatusMark } from './TrainingStatusMark'

export function PersonPage({
  data,
  personId,
  onEvaluate,
  onTransfer,
  onMerge,
  onEditPerson,
  onAddRecord,
  onEditTraining,
  onEditLicense,
  onToast,
}: {
  data: Dataset
  personId: string
  onEvaluate: (personId: string, skillId: string) => void
  onTransfer: (personId: string) => void
  onMerge: (personId: string) => void
  onEditPerson: (personId: string) => void
  onAddRecord: (kind: 'license' | 'training') => void
  onEditTraining: (trainingId: string) => void
  onEditLicense: (licenseId: string) => void
  onToast: (message: string) => void
}) {
  const [extraSkill, setExtraSkill] = useState('')
  const [cancelling, setCancelling] = useState<string>()
  const person = data.persons.find((p) => p.id === personId)
  if (!person) return <p className="empty">人財が見つかりません。</p>
  if (!person.isActive) return <p className="empty">{person.name} さんは削除されています。</p>

  const view = personView(data, personId)
  const skillName = (id: string) => data.skills.find((s) => s.id === id)
  const orgName = (id: string) => {
    const o = data.orgs.find((x) => x.id === id)
    return o ? orgLabel(data, o) : id
  }

  const history = data.assessments
    .filter((a) => a.personId === personId)
    .sort((a, b) => b.assessedOn.localeCompare(a.assessedOn) || b.createdAt - a.createdAt)
  // 根拠は記入しない運用になったので、過去に記入されたものがある場合だけ列を出す
  const showBasis = history.some((h) => h.basis)
  const assignments = data.assignments
    .filter((a) => a.personId === personId)
    .sort((a, b) => b.startDate.localeCompare(a.startDate))

  const licenses = data.personLicenses
    .filter((l) => l.personId === personId && l.isActive)
    .sort((a, b) => b.acquiredOn.localeCompare(a.acquiredOn) || b.createdAt - a.createdAt)
  const trainings = data.trainings
    .filter((t) => t.personId === personId && t.isActive)
    .sort((a, b) => b.attendedOn.localeCompare(a.attendedOn) || b.createdAt - a.createdAt)
  const todayIso = today()

  async function cancel(kind: 'personLicenses' | 'trainings', id: string, name: string) {
    try {
      await cancelRecord(kind, id)
      onToast(`「${name}」を取り消しました`)
    } catch (err) {
      onToast(`取り消せませんでした。もう一度お試しください。(${(err as Error).message})`)
    } finally {
      setCancelling(undefined)
    }
  }

  const expiredLicenses = licenses.filter((l) => expiryState(l.expiresOn, todayIso) === 'expired').length
  const soonLicenses = licenses.filter((l) => expiryState(l.expiresOn, todayIso) === 'soon').length

  const shownIds = new Set([...view.required, ...view.retained].map((r) => r.skill.id))
  const otherSkills = data.skills.filter((s) => s.isActive && !shownIds.has(s.id))


  return (
    <>
      <button
        type="button"
        className="back-btn"
        onClick={() => goBack(view.currentOrg ? teamHref(view.currentOrg.id) : '#/team')}
      >
        <span aria-hidden="true">←</span> 戻る
      </button>
      <header className="page-head person-head">
        <div>
          <h1>{person.name}</h1>
          <p className="muted">
            {person.empNo ? `社員番号 ${person.empNo}` : '社員番号 未入力'}
            {person.employmentType && ` ／ ${person.employmentType}`} ／ 現所属:{' '}
            {view.currentOrgs.length === 0
              ? '未所属'
              : view.currentOrgs.map((o, i) => (
                  <Fragment key={o.id}>
                    {i > 0 && '・'}
                    <a href={teamHref(o.id)}>{orgLabel(data, o)}</a>
                  </Fragment>
                ))}
            {view.currentOrgs.length > 1 && <span className="tag">兼務</span>}
          </p>
        </div>
        <div className="head-actions">
          <button type="button" className="btn" onClick={() => onEditPerson(personId)}>
            氏名を編集・削除
          </button>
          <button type="button" className="btn" onClick={() => onTransfer(personId)}>
            異動・兼務
          </button>
        </div>
      </header>

      {sameNamePersons(data, person.name).length > 1 && (
        <div className="merge-notice">
          <span>
            同じ氏名の人が、ほかにも登録されています（
            {sameNamePersons(data, person.name)
              .filter((p) => p.id !== personId)
              .map((p) => orgLabels(data, currentOrgs(data, p.id)))
              .join('、')}
            ）。同じ人なら、記録を残したまま1人にまとめられます。
          </span>
          <button type="button" className="btn small" onClick={() => onMerge(personId)}>
            1人にまとめる
          </button>
        </div>
      )}

      <FoldBar />

      <Fold id="req" title="現所属の要求スキル" count={view.required.length} defaultOpen>
        {view.required.length === 0 ? (
          <p className="empty">現所属に要求スキルが登録されていません。</p>
        ) : (
          <SkillTable
            data={data}
            groups={view.requiredByOrg}
            showGroupHeads={view.currentOrgs.length > 1}
            personId={personId}
            onEvaluate={onEvaluate}
            showRequirement
          />
        )}
      </Fold>

      <Fold id="ret" title="現所属外で保持しているスキル" count={view.retained.length}>
        {view.retained.length === 0 ? (
          <p className="empty">該当するスキルはありません。</p>
        ) : (
          <SkillTable data={data} groups={[{ rows: view.retained }]} personId={personId} onEvaluate={onEvaluate} showTeams />
        )}
        {otherSkills.length > 0 && (
          <div className="add-skill">
            <label htmlFor="extra">別のスキルを評価する</label>
            <select id="extra" value={extraSkill} onChange={(e) => setExtraSkill(e.target.value)}>
              <option value="">スキルを選択…</option>
              {otherSkills.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn"
              disabled={!extraSkill}
              onClick={() => {
                onEvaluate(personId, extraSkill)
                setExtraSkill('')
              }}
            >
              評価を登録
            </button>
          </div>
        )}
      </Fold>

      <Fold
        id="lic"
        title="資格・免許"
        count={licenses.length}
        badges={
          <>
            {expiredLicenses > 0 && <span className="tag tag-expired">期限切れ {expiredLicenses}</span>}
            {soonLicenses > 0 && <span className="tag tag-draft">まもなく期限 {soonLicenses}</span>}
          </>
        }
        action={
          <button type="button" className="btn small" onClick={() => onAddRecord('license')}>
            登録
          </button>
        }
      >
        {licenses.length === 0 ? (
          <p className="empty">登録された資格・免許はありません。</p>
        ) : (
          <div className="table-wrap">
            <table className="list">
              <thead>
                <tr>
                  <th scope="col">資格・免許</th>
                  <th scope="col">取得日</th>
                  <th scope="col">有効期限</th>
                  <th scope="col">証明書</th>
                  <th scope="col">
                    <span className="sr-only">操作</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {licenses.map((l) => (
                  <tr key={l.id}>
                    <td>{l.name}</td>
                    <td>{l.acquiredOn}</td>
                    <td>
                      {l.expiresOn ?? <span className="muted">なし</span>}
                      <ExpiryTag state={expiryState(l.expiresOn, todayIso)} />
                    </td>
                    <td>
                      <CertificateLink cert={l.certificate} onError={onToast} />
                    </td>
                    <td className="actions">
                      <button type="button" className="btn small" onClick={() => onEditLicense(l.id)}>
                        修正
                      </button>{' '}
                      <CancelButton
                        id={l.id}
                        cancelling={cancelling}
                        setCancelling={setCancelling}
                        onConfirm={() => cancel('personLicenses', l.id, l.name)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Fold>

      <Fold
        id="trn"
        title="研修受講履歴"
        count={trainings.length}
        action={
          <button type="button" className="btn small" onClick={() => onAddRecord('training')}>
            登録
          </button>
        }
      >
        {trainings.length === 0 ? (
          <p className="empty">登録された研修受講履歴はありません。</p>
        ) : (
          <div className="table-wrap">
            <table className="list">
              <thead>
                <tr>
                  <th scope="col">研修名</th>
                  <th scope="col">期間</th>
                  <th scope="col">受講状況</th>
                  <th scope="col">証明書</th>
                  <th scope="col">
                    <span className="sr-only">操作</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {trainings.map((t) => (
                  <tr key={t.id}>
                    <td>{t.name}</td>
                    <td>
                      {t.attendedOn}
                      {t.endDate && t.endDate !== t.attendedOn ? ` 〜 ${t.endDate}` : ''}
                    </td>
                    <td>
                      <TrainingStatusMark status={trainingStatus(t, todayIso)} />
                    </td>
                    <td>
                      <CertificateLink cert={t.certificate} onError={onToast} />
                    </td>
                    <td className="actions">
                      <button type="button" className="btn small" onClick={() => onEditTraining(t.id)}>
                        期間を修正
                      </button>{' '}
                      <CancelButton
                        id={t.id}
                        cancelling={cancelling}
                        setCancelling={setCancelling}
                        onConfirm={() => cancel('trainings', t.id, t.name)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Fold>

      <Fold id="hist" title="評価履歴" count={history.length}>
        {history.length === 0 ? (
          <p className="empty">まだ評価がありません。</p>
        ) : (
          <div className="table-wrap">
            <table className="list">
              <thead>
                <tr>
                  <th scope="col">評価日</th>
                  <th scope="col">スキル</th>
                  <th scope="col">レベル</th>
                  <th scope="col">評価者</th>
                  {showBasis && <th scope="col">根拠</th>}
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id}>
                    <td>{h.assessedOn}</td>
                    <td>
                      {skillName(h.skillId)?.name ?? h.skillId}
                    </td>
                    <td>
                      {h.level === null ? <span className="tag">取り消し</span> : <LevelBadge level={h.level} />}
                    </td>
                    <td>{h.assessor}</td>
                    {showBasis && <td className="basis-cell">{h.basis || <span className="muted">—</span>}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Fold>

      <Fold id="asg" title="所属履歴" count={assignments.length}>
        <ul className="timeline">
          {assignments.map((a) => (
            <li key={a.id}>
              <b>{orgName(a.orgId)}</b>
              <span className="muted">
                {a.startDate} 〜 {a.endDate ?? '現在'}
              </span>
              {a.endDate === null && <span className="tag tag-official">現所属</span>}
            </li>
          ))}
        </ul>
      </Fold>
    </>
  )
}

// ---- 折り畳み ----
// 開閉の状態は項目ごとにブラウザへ覚えておき、別の人のページを開いても同じ開き方にする。

const FOLD_IDS = ['req', 'ret', 'lic', 'trn', 'hist', 'asg'] as const
const FOLD_EVENT = 'person-fold-change'
const foldKey = (id: string) => `person-fold:${id}`

function readFold(id: string, defaultOpen: boolean): boolean {
  try {
    const v = localStorage.getItem(foldKey(id))
    return v === null ? defaultOpen : v === '1'
  } catch {
    return defaultOpen
  }
}

function writeFold(id: string, open: boolean) {
  try {
    localStorage.setItem(foldKey(id), open ? '1' : '0')
  } catch {
    // 保存できなくても開閉はできる
  }
}

/** 見出しを押すと開閉する項目。閉じていても件数と注意(期限切れなど)は見出しに出す */
function Fold({
  id,
  title,
  count,
  badges,
  action,
  defaultOpen = false,
  children,
}: {
  id: (typeof FOLD_IDS)[number]
  title: string
  count: number
  badges?: ReactNode
  action?: ReactNode
  defaultOpen?: boolean
  children: ReactNode
}) {
  const [open, setOpenState] = useState(() => readFold(id, defaultOpen))
  // 「すべて開く・閉じる」からの指示を受ける
  useFoldEvent(setOpenState)
  const setOpen = (v: boolean) => {
    setOpenState(v)
    writeFold(id, v)
  }
  const bodyId = `fold-${id}`
  const bodyRef = useRef<HTMLDivElement>(null)
  // 開いたとき・中身が変わったときに、一覧を10件分の高さに収める
  useLayoutEffect(() => {
    if (open && bodyRef.current) limitRows(bodyRef.current)
  })
  // 画面幅が変わると行の折り返しで高さが変わるので測り直す
  useEffect(() => {
    if (!open) return
    const onResize = () => bodyRef.current && limitRows(bodyRef.current)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [open])
  return (
    <section className={open ? 'fold open' : 'fold'} aria-labelledby={`${bodyId}-title`}>
      <div className="fold-head">
        <h2 id={`${bodyId}-title`}>
          <button type="button" className="fold-toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(!open)}>
            <span className="fold-icon" aria-hidden="true">
              ▶
            </span>
            {title}
            <span className="fold-count">{count}件</span>
          </button>
        </h2>
        {badges}
        {action && <span className="fold-action">{action}</span>}
      </div>
      <div id={bodyId} className="fold-body" hidden={!open} ref={bodyRef}>
        {children}
      </div>
    </section>
  )
}

/** 「すべて開く・閉じる」を受け取る。setOpen は useState のセッター(変わらない関数)を渡す */
function useFoldEvent(setOpen: (open: boolean) => void) {
  useEffect(() => {
    const listener = (e: Event) => setOpen((e as CustomEvent<boolean>).detail)
    window.addEventListener(FOLD_EVENT, listener)
    return () => window.removeEventListener(FOLD_EVENT, listener)
  }, [setOpen])
}

/** 一度に見せる件数。これを超える分は項目の中でスクロールして見る */
const VISIBLE_ROWS = 10

/**
 * 項目の中の一覧(表・所属履歴)を、VISIBLE_ROWS 件ちょうどの高さに収めてスクロールできるようにする。
 * 行の高さは内容で変わるので、11件目の行の位置を測って高さを決める。見出し行は固定(sticky)なので残る
 */
function limitRows(body: HTMLElement) {
  for (const box of body.querySelectorAll<HTMLElement>(':scope > .table-wrap, :scope > .timeline')) {
    const rows = box.querySelectorAll<HTMLElement>(':scope > table > tbody > tr, :scope > li')
    if (rows.length <= VISIBLE_ROWS) {
      box.style.maxHeight = ''
      box.classList.remove('fold-scroll')
      continue
    }
    // 文字サイズの切り替え(zoom)で縮んだ見た目の長さを、CSS の長さに戻す
    const zoom = Number(getComputedStyle(document.documentElement).getPropertyValue('--zoom')) || 1
    const top = box.getBoundingClientRect().top - box.scrollTop * zoom
    box.style.maxHeight = `${Math.ceil((rows[VISIBLE_ROWS].getBoundingClientRect().top - top) / zoom)}px`
    box.classList.add('fold-scroll')
  }
}

/** すべての項目を開く・閉じる */
function FoldBar() {
  const setAll = (open: boolean) => {
    FOLD_IDS.forEach((id) => writeFold(id, open))
    window.dispatchEvent(new CustomEvent(FOLD_EVENT, { detail: open }))
  }
  return (
    <div className="fold-bar">
      <button type="button" className="btn small" onClick={() => setAll(true)}>
        すべて開く
      </button>
      <button type="button" className="btn small" onClick={() => setAll(false)}>
        すべて閉じる
      </button>
    </div>
  )
}

function SkillTable({
  data,
  groups,
  showGroupHeads,
  personId,
  onEvaluate,
  showRequirement,
  showTeams,
}: {
  data: Dataset
  groups: { org?: Org; rows: PersonSkillRow[] }[]
  /** チームごとの見出しを出す(兼務の人の要求スキル) */
  showGroupHeads?: boolean
  personId: string
  onEvaluate: (personId: string, skillId: string) => void
  showRequirement?: boolean
  /** どこのチームのスキルかを出す(現所属外のスキル) */
  showTeams?: boolean
}) {
  return (
    <div className="table-wrap">
      <table className="list">
        <thead>
          <tr>
            {showTeams && <th scope="col">チーム</th>}
            <th scope="col">スキル</th>
            <th scope="col">作業内容</th>
            <th scope="col">基準</th>
            <th scope="col">現在のレベル</th>
            {showRequirement && <th scope="col">判定</th>}
            <th scope="col">
              <span className="sr-only">操作</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <Fragment key={g.org?.id ?? 'all'}>
              {showGroupHeads && g.org && (
                <tr className="group-head">
                  <th scope="colgroup" colSpan={6}>
                    <a href={teamHref(g.org.id)}>{orgLabel(data, g.org)}</a>　<small>{g.rows.length}件</small>
                  </th>
                </tr>
              )}
              {g.rows.map((r) => (
                <tr key={r.skill.id}>
                  {showTeams && (
                    <td className="team-cell">
                      {r.teams.length === 0 ? (
                        <span className="muted">どのチームにもない</span>
                      ) : (
                        r.teams.map((o) => (
                          <a key={o.id} href={teamHref(o.id)} className="team-link">
                            {orgLabel(data, o)}
                          </a>
                        ))
                      )}
                    </td>
                  )}
                  <td>
                    {r.skill.name}
                    {r.skill.important && <span className="tag tag-important">コア</span>}
                    {r.skill.foodSafety && <span className="tag tag-fs">CCP/O-PRP</span>}
                  </td>
                  <td className="criteria-cell">{r.skill.workContent}</td>
                  <td className="criteria-cell">{r.skill.criteria}</td>
                  <td>
                    {r.level ? <LevelBadge level={r.level} /> : <Unrated />}
                  </td>
                  {showRequirement && (
                    <td>
                      {r.achieved ? (
                        <span className="status status-ok">
                          <span aria-hidden="true">✓</span> 達成
                        </span>
                      ) : (
                        <span className="status status-short">
                          <span aria-hidden="true">▲</span> 未達
                        </span>
                      )}
                    </td>
                  )}
                  <td className="actions">
                    <button type="button" className="btn small" onClick={() => onEvaluate(personId, r.skill.id)}>
                      評価する
                    </button>
                  </td>
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function CertificateLink({ cert, onError }: { cert: Certificate | null; onError: (message: string) => void }) {
  if (!cert) return <span className="muted">—</span>
  return (
    <button
      type="button"
      className="link-btn"
      onClick={() =>
        openCertificate(cert).catch((err: Error) => onError(`証明書を開けませんでした。(${err.message})`))
      }
    >
      {cert.name}
    </button>
  )
}

/** 物理削除はしないので「取り消す」。誤クリック防止に2段階にする */
function CancelButton({
  id,
  cancelling,
  setCancelling,
  onConfirm,
}: {
  id: string
  cancelling: string | undefined
  setCancelling: (id: string | undefined) => void
  onConfirm: () => void
}) {
  if (cancelling !== id) {
    return (
      <button type="button" className="btn small" onClick={() => setCancelling(id)}>
        取り消す
      </button>
    )
  }
  return (
    <>
      <button type="button" className="btn small danger" onClick={onConfirm}>
        取り消す（確定）
      </button>{' '}
      <button type="button" className="btn small" onClick={() => setCancelling(undefined)}>
        戻る
      </button>
    </>
  )
}
