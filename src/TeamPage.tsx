import { Fragment, useState, type DragEvent, type KeyboardEvent } from 'react'
import {
  ALL_TAB,
  activeMembers,
  orderMembers,
  departmentOf,
  clusterByName,
  groupRowsByTab,
  moveSkillRow,
  moveBlock,
  workGroupKey,
  skillNameSpans,
  workContentSpans,
  currentAssessment,
  memberCoreRates,
  currentOrgs,
  teamTwins,
  rowsForStaff,
  rowsInTab,
  staffKindOf,
  teamSkillRows,
  teamStats,
  teamTabs,
  type Dataset,
  type StaffKind,
} from './calc'
import { reorderRequirements, setSkillAssistant, setSkillCore, setSkillFoodSafety, setSkillFrequency, touchOrgs } from './data'
import { personHref } from './router'
import { FREQUENCIES, type Frequency, type Skill } from './types'
import { LevelBadge, StatCards, Unrated } from './ui'

export function TeamPage({
  data,
  orgId,
  onEvaluate,
  onAddSkill,
  onEditSkill,
  onManageTabs,
  onAddPerson,
  onMerge,
  onImportExcel,
  onToast,
}: {
  data: Dataset
  orgId: string
  onEvaluate: (personId: string, skillId: string) => void
  /** tabId: 表示中のタブ(all のときは null)。追加したスキルをそのタブに入れる */
  onAddSkill: (tabId: string | null, placeAfter?: { afterId: string; orderedIds: string[] }) => void
  onEditSkill: (requirementId: string) => void
  onManageTabs: () => void
  onAddPerson: () => void
  onMerge: (personId: string) => void
  /** 開いているタブを渡す(取り込んだスキルをそのタブに入れる初期値) */
  onImportExcel: (tabKey: string) => void
  onToast: (message: string) => void
}) {
  const [dragId, setDragId] = useState<string>()
  const [over, setOver] = useState<{ id: string; after: boolean }>()
  // 作業内容のまとまりごと動かしているときの行(1行だけ動かすときは undefined)
  const [dragBlock, setDragBlock] = useState<string[]>()
  // 選んだタブはチームごとに覚えておく(チームを行き来しても戻る)
  const [tabByOrg, setTabByOrg] = useState<Record<string, string>>({})
  const [staffKind, setStaffKind] = useState<StaffKind>('正社員')
  const [savingCore, setSavingCore] = useState<Set<string>>(new Set())

  const org = data.orgs.find((o) => o.id === orgId)
  if (!org) return <p className="empty">チームが見つかりません。</p>

  const tabs = teamTabs(data, orgId)
  const chosen = tabByOrg[orgId]
  // 未選択、または選んでいたタブが削除された場合は左端の all
  const tabKey = tabs.some((t) => t.id === chosen) ? chosen : ALL_TAB
  const selectTab = (key: string) => setTabByOrg((m) => ({ ...m, [orgId]: key }))

  const members = orderMembers(activeMembers(data.persons, data.assignments, orgId), org?.memberOrder)
  // このチームに同じ氏名で2人以上登録されている人(別のチームにいる同じ氏名の人は対象外)。残す人の候補は、所属が多い(兼務にした)方
  const duplicated = [
    ...new Map(
      members
        .map((m) => [m, ...teamTwins(data, m).filter((p) => members.some((x) => x.id === p.id))])
        .filter((list) => list.length > 1)
        .map((list) => {
          const keep = [...list].sort((a, b) => currentOrgs(data, b.id).length - currentOrgs(data, a.id).length || a.id.localeCompare(b.id))[0]
          return [keep.id, { keep, count: list.length }] as const
        }),
    ).values(),
  ]
  // 表の列に出す人。パート・派遣の人は「パート・派遣」にだけ、それ以外の人は「正社員」にだけ出す
  const shownMembers = members.filter((m) => staffKindOf(m) === staffKind)
  // 同じスキル名(作業内容ごとに分けたスキル)は離れていても1か所にまとめて表示する
  const allRows = clusterByName(teamSkillRows(data, orgId))
  const nameById = new Map(allRows.map((r) => [r.requirement.id, r.skill.name]))
  const nameOf = (id: string) => nameById.get(id) ?? ''
  // all ではタブの並び順にまとめ、まとまりごとにタブ名の見出し行を出す(タブが無いチームは見出しなし)
  const showGroupHeads = tabKey === ALL_TAB && tabs.length > 0
  const staffRows = rowsForStaff(allRows, staffKind)
  const groups = showGroupHeads ? groupRowsByTab(staffRows, tabs) : [{ tab: undefined, rows: rowsInTab(staffRows, tabKey) }]
  const rows = groups.flatMap((g) => g.rows)
  const allIds = allRows.map((r) => r.requirement.id)
  const ids = rows.map((r) => r.requirement.id)
  // 並び替えは同じまとまり(タブ)の中だけ。別のタブへ移すときはスキルの編集画面でタブを選ぶ
  const groupOf = new Map(groups.flatMap((g, gi) => g.rows.map((r) => [r.requirement.id, gi] as const)))
  const sameGroup = (a: string, b: string) => groupOf.get(a) === groupOf.get(b)
  // 作業内容のまとまり(同じスキル名・同じ作業内容の行)。チーム全体の並び順で持つ
  const workKeyById = new Map(allRows.map((r) => [r.requirement.id, workGroupKey(r.skill, r.requirement.id)]))
  const workIdsByKey = new Map<string, string[]>()
  for (const r of allRows) {
    const k = workKeyById.get(r.requirement.id)!
    workIdsByKey.set(k, [...(workIdsByKey.get(k) ?? []), r.requirement.id])
  }
  const workIdsOf = (id: string) => workIdsByKey.get(workKeyById.get(id) ?? '') ?? [id]
  const sameName = (a: string, b: string) => nameOf(a).trim() === nameOf(b).trim()

  /** 「＋」: 押した作業内容のまとまりのすぐ下に、同じスキルの作業内容を追加する */
  function addWorkBelow(id: string) {
    const block = workIdsOf(id)
    onAddSkill(tabKey === ALL_TAB ? null : tabKey, { afterId: block[block.length - 1], orderedIds: allIds })
  }
  const columnCount = 10 + shownMembers.length

  // 並び順はチーム全体で1つ。タブで絞り込んでいても、全体の並びの中で動かして保存する
  function persist(next: string[]) {
    if (next.join() === allIds.join()) return
    reorderRequirements(next)
      .then(() => touchOrgs([orgId]))
      .catch((err: Error) =>
      onToast(`並び順を保存できませんでした。もう一度お試しください。(${err.message})`),
    )
  }

  async function toggleCore(skill: Skill, important: boolean) {
    await saveFlag(
      skill,
      () => setSkillCore(skill.id, important),
      important ? `「${skill.name}」をコアスキルにしました` : `「${skill.name}」をコアスキルから外しました`,
      'コアスキル',
    )
  }

  async function toggleFoodSafety(skill: Skill, foodSafety: boolean) {
    await saveFlag(
      skill,
      () => setSkillFoodSafety(skill.id, foodSafety),
      foodSafety ? `「${skill.name}」を CCP/O-PRP に関連する業務にしました` : `「${skill.name}」を CCP/O-PRP から外しました`,
      'CCP/O-PRP',
    )
  }

  async function toggleAssistant(skill: Skill) {
    const next = !skill.assistant
    await saveFlag(
      skill,
      () => setSkillAssistant(skill.id, next),
      next ? `「${skill.name}」をアシスタント対象作業にしました` : `「${skill.name}」をアシスタント対象作業から外しました`,
      'アシスタント対象作業',
    )
  }

  async function changeFrequency(skill: Skill, value: string) {
    const frequency = value === '' ? null : (value as Frequency)
    await saveFlag(
      skill,
      () => setSkillFrequency(skill.id, frequency),
      frequency ? `「${skill.name}」の頻度を${frequency}にしました` : `「${skill.name}」の頻度を消しました`,
      '頻度',
    )
  }

  /** コア・CCP/O-PRP のチェックを保存する。保存中はそのスキルのチェックを押せなくする */
  async function saveFlag(skill: Skill, action: () => Promise<void>, message: string, label: string) {
    setSavingCore((s) => new Set(s).add(skill.id))
    try {
      await action()
      await touchOrgs([orgId])
      onToast(message)
    } catch (err) {
      onToast(`${label}の設定を保存できませんでした。もう一度お試しください。(${(err as Error).message})`)
    } finally {
      setSavingCore((s) => {
        const next = new Set(s)
        next.delete(skill.id)
        return next
      })
    }
  }

  const endDrag = () => {
    setDragId(undefined)
    setDragBlock(undefined)
    setOver(undefined)
  }

  function onRowDragOver(e: DragEvent<HTMLTableRowElement>, id: string) {
    if (!dragId || !sameGroup(dragId, id)) return
    const rect = e.currentTarget.getBoundingClientRect()
    const after = e.clientY > rect.top + rect.height / 2
    if (dragBlock) {
      // 作業内容ごと動かすのは同じスキルの中だけ。入れる位置は相手の作業内容のまとまりの前か後ろ
      if (dragBlock.includes(id) || !sameName(dragId, id)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      const target = workIdsOf(id).filter((x) => ids.includes(x))
      setOver({ id: after ? target[target.length - 1] : target[0], after })
      return
    }
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    setOver({ id, after })
  }

  function onRowDrop(e: DragEvent<HTMLTableRowElement>) {
    e.preventDefault()
    if (dragBlock && over) persist(moveBlock(allIds, dragBlock, workIdsOf(over.id), over.after))
    else if (dragId && over && dragId !== over.id) persist(moveSkillRow(allIds, nameOf, dragId, over.id, over.after))
    endDrag()
  }

  // 作業内容の ⋮⋮ を ↑↓ キーで動かす。隣の作業内容のまとまりと入れ替える(同じスキルの中だけ)
  function onWorkHandleKeyDown(e: KeyboardEvent<HTMLButtonElement>, id: string) {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    const block = workIdsOf(id)
    const shown = block.filter((x) => ids.includes(x))
    const edge = e.key === 'ArrowUp' ? ids.indexOf(shown[0]) - 1 : ids.indexOf(shown[shown.length - 1]) + 1
    const target = ids[edge]
    if (target && sameGroup(id, target) && sameName(id, target)) {
      persist(moveBlock(allIds, block, workIdsOf(target), e.key === 'ArrowDown'))
    }
  }

  // キーボードでも並べ替えられるようにする(↑↓)。表示中の行の隣と入れ替える
  function onHandleKeyDown(e: KeyboardEvent<HTMLButtonElement>, id: string) {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    const i = ids.indexOf(id)
    const target = ids[e.key === 'ArrowUp' ? i - 1 : i + 1]
    if (target && sameGroup(id, target)) persist(moveSkillRow(allIds, nameOf, id, target, e.key === 'ArrowDown'))
  }

  const tabItems = [{ key: ALL_TAB, name: 'all' }, ...tabs.map((t) => ({ key: t.id, name: t.name }))]
  const usedInTeams = (skillId: string) =>
    new Set(data.requirements.filter((r) => r.skillId === skillId && r.isActive).map((r) => r.orgId)).size

  return (
    <>
      <header className="page-head person-head">
        <div>
          {departmentOf(data, org) && <p className="muted dept-name">{departmentOf(data, org)?.name}</p>}
          <h1>{org.name}</h1>
          <p className="muted updated-at">
            最終更新：{org.updatedAt ? formatDateTime(org.updatedAt) : '記録なし'}
          </p>
        </div>
        <div className="head-actions">
          <button type="button" className="btn" onClick={() => onImportExcel(tabKey)}>
            Excel から取り込む
          </button>
          <button type="button" className="btn" onClick={onAddPerson}>
            氏名を追加
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => onAddSkill(tabKey === ALL_TAB ? null : tabKey)}
          >
            スキルを追加
          </button>
        </div>
      </header>

      {allRows.length > 0 && (
        <div className="team-stats">
          <section className="stats-group" aria-labelledby="stats-team-title">
            <h2 id="stats-team-title" className="stats-group-title">チーム</h2>
            <StatCards stats={teamStats(allRows)} />
          </section>
          {members.length > 0 && (
            <section className="stats-group" aria-labelledby="stats-member-title">
              <h2 id="stats-member-title" className="stats-group-title">個人のコアスキル習得率</h2>
              <MemberCoreRates items={memberCoreRates(data, allRows, members)} />
            </section>
          )}
        </div>
      )}

      {duplicated.map(({ keep, count }) => (
        <div key={keep.id} className="merge-notice">
          <span>
            <b>{keep.name}</b> さんがこのチームに {count}人登録されています。同じ人なら、記録を残したまま1人にまとめられます。
          </span>
          <button type="button" className="btn small" onClick={() => onMerge(keep.id)}>
            1人にまとめる
          </button>
        </div>
      ))}

      <div className="team-tabs">
        <div role="tablist" aria-label="スキルの分類">
          {tabItems.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              id={`team-tab-${t.key}`}
              aria-selected={t.key === tabKey}
              aria-controls="team-tabpanel"
              className="team-tab"
              onClick={() => selectTab(t.key)}
            >
              {t.name}
            </button>
          ))}
        </div>
        <button type="button" className="btn small tab-edit" onClick={onManageTabs}>
          ＋ タブを追加・編集
        </button>
      </div>

      <div id="team-tabpanel" role="tabpanel" aria-labelledby={`team-tab-${tabKey}`} className="team-tabpanel">
        <fieldset className="staff-kind">
          <legend className="sr-only">表示する雇用区分</legend>
          {(['正社員', 'パート・派遣'] as const).map((k) => (
            <label key={k}>
              <input
                type="radio"
                name="staff-kind"
                value={k}
                checked={staffKind === k}
                onChange={() => setStaffKind(k)}
              />
              {k}（{members.filter((m) => staffKindOf(m) === k).length}名）
            </label>
          ))}
        </fieldset>
        {staffKind === 'パート・派遣' && allRows.length > 0 && (
          <p className="hint">
            アシスタント対象に ○ が付いたスキルと、雇用区分が「パート」「派遣」の人を表示しています。適正人数・習得人数はチーム全体（正社員とパート・派遣の合計）です。
            {shownMembers.length === 0 && ' このチームには、雇用区分が「パート」「派遣」の人がいません。雇用区分は、氏名を押した画面の「氏名を編集・削除」で変えられます。'}
          </p>
        )}

        {allRows.length === 0 ? (
          <p className="empty">
            このチームにはまだスキルが登録されていません（メンバー {members.length}人）。「スキルを追加」から登録してください。
          </p>
        ) : rows.length === 0 && staffKind === 'パート・派遣' ? (
          <p className="empty">
            {tabKey === ALL_TAB ? 'このチーム' : 'このタブ'}には、アシスタント対象のスキルがまだありません。「正社員」の表の「アシスタント対象」の列で ○ を付けると、ここに出ます。
          </p>
        ) : rows.length === 0 ? (
          <p className="empty">
            このタブにはまだスキルがありません。「スキルを追加」で追加するか、スキル名を押して編集画面でこのタブを選んでください。
          </p>
        ) : (
          <section aria-label="力量マトリクス">
            <div className="table-wrap">
              <table className="matrix">
                <thead>
                  <tr>
                    <th className="sticky-col handle-col" scope="col">
                      <span className="sr-only">並び替え</span>
                    </th>
                    <th className="sticky-col core-col" scope="col" title="チェックするとコアスキルになります">
                      コア
                    </th>
                    <th className="sticky-col fs-col" scope="col" title="CCP・O-PRP に関連する業務にチェックします">
                      CCP/
                      <br />
                      O-PRP
                    </th>
                    <th className="sticky-col skill-col" scope="col">
                      スキル
                    </th>
                    <th scope="col">作業内容</th>
                    <th scope="col">基準</th>
                    <th scope="col" className="freq-col">
                      頻度
                    </th>
                    <th scope="col" className="num-col">
                      適正人数
                    </th>
                    <th scope="col" className="num-col" title="評価3以上の人数">
                      習得人数
                    </th>
                    <th scope="col" className="as-col" title="アシスタント対象作業に ○ を付けます（押すたびに付け外し）。○ のスキルは「パート・派遣」の表にも出ます">
                      アシスタ
                      <br />
                      ント対象
                    </th>
                    {shownMembers.map((m) => (
                      <th key={m.id} scope="col" className="member-col">
                        <a href={personHref(m.id)}>{m.name}</a>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {groups.map((g, gi) => (
                    <Fragment key={g.tab?.id ?? `none-${gi}`}>
                      {showGroupHeads && (
                        <tr className="tab-group-head">
                          <th colSpan={columnCount} scope="colgroup">
                            <span>{g.tab?.name ?? '未分類'}</span>
                          </th>
                        </tr>
                      )}
                  {(() => {
                    // 同じスキル名が続く行は、スキル名のセルを1つにまとめる(作業内容ごとに分けたスキル)
                    const spans = skillNameSpans(g.rows)
                    // 同じスキルで作業内容も同じ行は、作業内容のセルもまとめる
                    const workSpans = workContentSpans(g.rows)
                    return g.rows.map((r, ri) => {
                    const id = r.requirement.id
                    const span = spans[ri]
                    const workSpan = workSpans[ri]
                    const dropClass =
                      over?.id === id && dragId !== id ? (over.after ? ' drop-after' : ' drop-before') : ''
                    const isDragging = dragBlock ? dragBlock.includes(id) : dragId === id
                    const hasWork = !!r.skill.workContent?.trim()
                    const shared = usedInTeams(r.skill.id) > 1
                    return (
                      <tr
                        key={id}
                        className={`${isDragging ? 'dragging' : ''}${dropClass}${r.shortage > 0 ? ' row-short' : ''}`}
                        onDragOver={(e) => onRowDragOver(e, id)}
                        onDrop={onRowDrop}
                        title="クリックして編集"
                        tabIndex={0}
                        aria-label={`${r.skill.name}${r.skill.workContent ? `（${r.skill.workContent}）` : ''}。Enterで編集`}
                        onClick={(e) => {
                          // チェックボックス・並び替え・評価セル・まとめたスキル名のセルは除く
                          if ((e.target as Element).closest('button, input, select, a, .cell-td, .skill-merged, .work-merged')) return
                          onEditSkill(id)
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && e.target === e.currentTarget) onEditSkill(id)
                        }}
                      >
                        <td className="sticky-col handle-col">
                          <button
                            type="button"
                            className="drag-handle"
                            draggable
                            title="ドラッグして並び替え（↑↓キーでも移動できます）"
                            aria-label={`${r.skill.name}の並び順を変更。上下キーで移動`}
                            onDragStart={(e) => {
                              e.dataTransfer.effectAllowed = 'move'
                              e.dataTransfer.setData('text/plain', id)
                              const tr = e.currentTarget.closest('tr')
                              if (tr) e.dataTransfer.setDragImage(tr, 16, 16)
                              setDragId(id)
                            }}
                            onDragEnd={endDrag}
                            onKeyDown={(e) => onHandleKeyDown(e, id)}
                          >
                            ⋮⋮
                          </button>
                        </td>
                        <td className="sticky-col core-col">
                          <input
                            type="checkbox"
                            className="core-check"
                            checked={r.skill.important}
                            disabled={savingCore.has(r.skill.id)}
                            aria-label={`${r.skill.name}をコアスキルにする`}
                            title={
                              shared
                                ? 'このスキルは他のチームでも使われています。コアの設定は全チーム共通です'
                                : 'チェックするとコアスキルになります'
                            }
                            onChange={(e) => toggleCore(r.skill, e.target.checked)}
                          />
                        </td>
                        <td className="sticky-col fs-col">
                          <input
                            type="checkbox"
                            className="core-check"
                            checked={r.skill.foodSafety ?? false}
                            disabled={savingCore.has(r.skill.id)}
                            aria-label={`${r.skill.name}を CCP/O-PRP に関連する業務にする`}
                            title={
                              shared
                                ? 'このスキルは他のチームでも使われています。CCP/O-PRP の設定は全チーム共通です'
                                : 'CCP・O-PRP に関連する業務にチェックします'
                            }
                            onChange={(e) => toggleFoodSafety(r.skill, e.target.checked)}
                          />
                        </td>
                        {span > 0 && (
                          <th className={`sticky-col skill-col${span > 1 ? ' skill-merged' : ''}`} scope="row" rowSpan={span}>
                            <div className="skill-cell">
                              <span
                                className="skill-name"
                                title={span > 1 ? '編集したい行（作業内容など）をクリックしてください' : undefined}
                              >
                                {r.skill.name}
                              </span>
                            </div>
                          </th>
                        )}
                        {workSpan > 0 && (
                          <td
                            className={`criteria-cell${workSpan > 1 ? ' work-merged' : ''}`}
                            rowSpan={workSpan}
                            title={workSpan > 1 ? '編集したい行（基準など）をクリックしてください' : undefined}
                          >
                            <div className="work-cell">
                              <span className="work-text">{r.skill.workContent}</span>
                              <span className="work-tools">
                                {hasWork && (
                                  <button
                                    type="button"
                                    className="drag-handle work-handle"
                                    draggable
                                    title="ドラッグして、この作業内容（基準をまとめて）を並び替え（↑↓キーでも移動できます）"
                                    aria-label={`作業内容「${r.skill.workContent}」をまとめて並び替え。上下キーで移動`}
                                    onDragStart={(e) => {
                                      e.dataTransfer.effectAllowed = 'move'
                                      e.dataTransfer.setData('text/plain', id)
                                      const tr = e.currentTarget.closest('tr')
                                      if (tr) e.dataTransfer.setDragImage(tr, 16, 16)
                                      setDragId(id)
                                      setDragBlock(workIdsOf(id))
                                    }}
                                    onDragEnd={endDrag}
                                    onKeyDown={(e) => onWorkHandleKeyDown(e, id)}
                                  >
                                    ⋮⋮
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="work-add"
                                  title={`「${r.skill.name}」に作業内容を追加して、この下に入れます`}
                                  aria-label={`「${r.skill.name}」の${hasWork ? `「${r.skill.workContent}」の` : ''}下に作業内容を追加`}
                                  onClick={() => addWorkBelow(id)}
                                >
                                  ＋ 下に追加
                                </button>
                              </span>
                            </div>
                          </td>
                        )}
                        <td className="criteria-cell">{r.skill.criteria}</td>
                        <td className="freq-col">
                          <select
                            className="freq-select"
                            value={r.skill.frequency ?? ''}
                            disabled={savingCore.has(r.skill.id)}
                            aria-label={`${r.skill.name}の頻度`}
                            onChange={(e) => void changeFrequency(r.skill, e.target.value)}
                          >
                            <option value="">—</option>
                            {FREQUENCIES.map((f) => (
                              <option key={f} value={f}>
                                {f}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="num-col">{r.requirement.requiredCount}人</td>
                        <td className={`num-col${r.shortage > 0 ? ' num-short' : ''}`}>
                          {r.masteredCount}人
                          {r.shortage > 0 && <small>（{r.shortage}人不足）</small>}
                        </td>
                        <td className="as-col">
                          <button
                            type="button"
                            className="as-toggle"
                            aria-pressed={r.skill.assistant ?? false}
                            disabled={savingCore.has(r.skill.id)}
                            aria-label={`${r.skill.name}をアシスタント対象作業にする`}
                            title={r.skill.assistant ? '押すと ○ を外します' : '押すと ○ を付けます'}
                            onClick={() => toggleAssistant(r.skill)}
                          >
                            {r.skill.assistant ? '○' : ''}
                          </button>
                        </td>
                        {shownMembers.map((m) => {
                          const cur = currentAssessment(data.assessments, m.id, r.skill.id)
                          const below = cur !== undefined && cur.level < r.requirement.masteryLevel
                          const label = cur ? `レベル${cur.level}` : '未評価'
                          return (
                            <td key={m.id} className="cell-td">
                              <button
                                type="button"
                                className={`cell ${below || !cur ? 'below' : ''}`}
                                aria-label={`${m.name}、${r.skill.name}: ${label}。評価を登録`}
                                onClick={() => onEvaluate(m.id, r.skill.id)}
                              >
                                {cur ? <LevelBadge level={cur.level} compact /> : <Unrated dash />}
                              </button>
                            </td>
                          )
                        })}
                      </tr>
                    )
                  })
                  })()}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </>
  )
}

/** 例: 2026/12/04 10:30 */
function formatDateTime(ms: number): string {
  const d = new Date(ms)
  const p2 = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}/${p2(d.getMonth() + 1)}/${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`
}

/**
 * メンバーごとのコアスキル習得率。チーム全体(all)のコアスキルで計算する。
 * 1人1つの小さな枠にして、チームの充足率の右(別枠)に2段で並べる(最大14名程度 → 1段7名)
 */
function MemberCoreRates({ items }: { items: ReturnType<typeof memberCoreRates> }) {
  return (
    <ul
      className="member-rates"
      aria-labelledby="stats-member-title"
      style={{ gridTemplateColumns: `repeat(${Math.ceil(items.length / 2)}, 112px)` }}
    >
      {items.map((m) => (
        <li key={m.person.id}>
          <a
            href={personHref(m.person.id)}
            className="member-rate"
            title={m.total ? `${m.person.name}：コアスキル ${m.total} のうち ${m.mastered} を習得` : 'コアスキルなし'}
          >
            <span className="member-rate-name">{m.person.name}</span>
            <span className="member-rate-value">{m.rate === undefined ? '—' : `${Math.round(m.rate * 100)}%`}</span>
          </a>
        </li>
      ))}
    </ul>
  )
}
