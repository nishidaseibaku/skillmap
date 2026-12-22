import { useState, type FormEvent } from 'react'
import { orgLabel, skillHolders, teamTabs, type Dataset } from './calc'
import { createSkillForTeam, removeSkillFromTeam, touchOrgs, updateSkillAndRequirement } from './data'
import { Dialog, LevelBadge } from './ui'
import type { Skill } from './types'

/** チームのスキル一覧から開くスキル管理ダイアログ。新しいスキルの追加(requirementId なし)・編集・外す */
export function TeamSkillDialog({
  data,
  orgId,
  requirementId,
  initialTabId,
  placeAfter,
  onClose,
  onSaved,
}: {
  data: Dataset
  orgId: string
  requirementId?: string
  /** 追加時に選んでおくタブ(表示中のタブ)。all・未分類は null */
  initialTabId?: string | null
  /** 「この下に作業内容を追加」から開いたとき: afterId の行のすぐ下に入れる。スキル名とタブはその行から引き継ぐ */
  placeAfter?: { afterId: string; orderedIds: string[] }
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const org = data.orgs.find((o) => o.id === orgId)!
  const requirement = requirementId ? data.requirements.find((r) => r.id === requirementId) : undefined
  const skill = requirement ? data.skills.find((s) => s.id === requirement.skillId) : undefined
  const editing = !!(requirement && skill)
  const afterReq = placeAfter ? data.requirements.find((r) => r.id === placeAfter.afterId) : undefined
  const afterSkill = afterReq ? data.skills.find((s) => s.id === afterReq.skillId) : undefined

  // 追加したスキルはチームの一覧の末尾に置く
  const nextOrder =
    Math.max(0, ...data.requirements.filter((r) => r.orgId === orgId && r.isActive).map((r) => r.order ?? 0)) + 1
  const versions = skill
    ? data.skillVersions.filter((v) => v.skillId === skill.id).sort((a, b) => b.version - a.version)
    : []

  const [name, setName] = useState(skill?.name ?? afterSkill?.name ?? '')
  const [workContent, setWorkContent] = useState(skill?.workContent ?? '')
  const [criteria, setCriteria] = useState(skill?.criteria ?? '')
  const [important, setImportant] = useState(skill?.important ?? false)
  const [foodSafety, setFoodSafety] = useState(skill?.foodSafety ?? false)
  const [count, setCount] = useState(String(requirement?.requiredCount ?? 1))
  const tabs = teamTabs(data, orgId)
  const [tabId, setTabId] = useState<string>(() => {
    const t = requirement ? requirement.tabId : afterReq ? afterReq.tabId : initialTabId
    return t && tabs.some((x) => x.id === t) ? t : ''
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const [touched, setTouched] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)

  const countNum = Number(count)
  const problems = {
    name: name.trim() ? '' : 'スキル名を入力してください',
    count: Number.isInteger(countNum) && countNum >= 0 ? '' : '0以上の整数を入力してください',
  }
  const invalid = Object.values(problems).some(Boolean)

  async function run(action: () => Promise<void>, doneMessage: string) {
    setSaving(true)
    setError(undefined)
    try {
      await action()
      await touchOrgs([orgId])
      onSaved(doneMessage)
      onClose()
    } catch (err) {
      setError(`保存できませんでした。入力内容はそのまま残っています。もう一度お試しください。(${(err as Error).message})`)
      setSaving(false)
    }
  }

  /** 結果メッセージを保存処理が決める版(通知文に新しい版番号を入れる) */
  async function runWith(action: () => Promise<string>) {
    setSaving(true)
    setError(undefined)
    try {
      const message = await action()
      await touchOrgs([orgId])
      onSaved(message)
      onClose()
    } catch (err) {
      setError(`保存できませんでした。入力内容はそのまま残っています。もう一度お試しください。(${(err as Error).message})`)
      setSaving(false)
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    setTouched(true)
    if (invalid || saving) return
    const input = { name: name.trim(), workContent: workContent.trim(), criteria: criteria.trim(), important, foodSafety }
    const tab = tabId || null
    if (editing) {
      return runWith(async () => {
        const v = await updateSkillAndRequirement({
          current: skill,
          skill: input,
          requirementId: requirement.id,
          requiredCount: countNum,
          tabId: tab,
        })
        return v ? `スキル「${input.name}」を更新しました（基準の版 v${v}）` : `スキル「${input.name}」を更新しました`
      })
    }
    return run(
      () =>
        createSkillForTeam({
          skill: input,
          orgId,
          requiredCount: countNum,
          order: nextOrder,
          tabId: tab,
          placeAfter: afterReq ? placeAfter : undefined,
        }),
      afterReq
        ? `「${input.name}」に作業内容${input.workContent ? `「${input.workContent}」` : ''}を追加しました`
        : `スキル「${input.name}」を${org.name}に追加しました`,
    )
  }

  return (
    <Dialog title={editing ? 'スキルを編集' : afterReq ? '作業内容を追加' : 'スキルを追加'} onClose={onClose} wide>
      <form onSubmit={submit} noValidate>
        <>
            {afterReq && afterSkill && (
              <p className="dialog-sub">
                「{afterSkill.name}」の{afterSkill.workContent ? <>「{afterSkill.workContent}」の</> : null}すぐ下に入れます。
              </p>
            )}
            <div className="field">
              <label htmlFor="ts-name">スキル名</label>
              <input id="ts-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
              {touched && problems.name && <p className="error-text">{problems.name}</p>}
            </div>
            <div className="field">
              <label htmlFor="ts-work">作業内容</label>
              <textarea
                id="ts-work"
                rows={3}
                value={workContent}
                onChange={(e) => setWorkContent(e.target.value)}
                placeholder="例：浸麦槽の水位・水温を設定し、工程中に確認・記録する"
              />
            </div>
            <div className="field">
              <label htmlFor="ts-criteria">基準</label>
              <textarea id="ts-criteria" rows={5} value={criteria} onChange={(e) => setCriteria(e.target.value)} />
            </div>
            <label className="check">
              <input type="checkbox" checked={important} onChange={(e) => setImportant(e.target.checked)} />
              コアスキル
            </label>
            <label className="check">
              <input type="checkbox" checked={foodSafety} onChange={(e) => setFoodSafety(e.target.checked)} />
              CCP/O-PRP に関連する業務
            </label>
            {editing && versions.length > 0 && (
              <details className="history">
                <summary>
                  版の履歴（現在 v{skill.version}／全{versions.length}版）
                </summary>
                <ul>
                  {versions.map((v) => (
                    <li key={v.id}>
                      <span className="tag">v{v.version}</span>{' '}
                      <span className="muted">{new Date(v.createdAt).toLocaleString('ja-JP')}</span>
                      <div className="basis">
                        {v.name}
                        {v.important ? '（コア）' : ''}
                        {v.foodSafety ? '（CCP/O-PRP）' : ''}
                      </div>
                      {v.workContent && <div className="basis">作業内容: {v.workContent}</div>}
                      {v.criteria && <div className="basis">基準: {v.criteria}</div>}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {editing && skill && <SkillHolders data={data} skill={skill} />}
        </>

        <div className="field" style={{ marginTop: 14 }}>
          <label htmlFor="ts-tab">タブ（{org.name}）</label>
          <select id="ts-tab" value={tabId} onChange={(e) => setTabId(e.target.value)} style={{ width: 'auto' }}>
            <option value="">未分類（「all」にだけ表示）</option>
            {tabs.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="ts-count">適正人数（{org.name}）</label>
          <input
            id="ts-count"
            type="number"
            min={0}
            step={1}
            value={count}
            onChange={(e) => setCount(e.target.value)}
            style={{ width: 120 }}
          />
          {touched && problems.count && <p className="error-text">{problems.count}</p>}
        </div>

        {error && (
          <p className="error-box" role="alert">
            {error}
          </p>
        )}

        <div className="dialog-actions">
          {editing && !confirmRemove && (
            <button type="button" className="btn danger spacer" onClick={() => setConfirmRemove(true)} disabled={saving}>
              このチームから外す
            </button>
          )}
          {editing && confirmRemove ? (
            <>
              <span className="spacer">
                「<b>{skill.name}</b>」を外します。評価履歴は残ります。
              </span>
              <button type="button" className="btn" onClick={() => setConfirmRemove(false)} disabled={saving}>
                戻る
              </button>
              <button
                type="button"
                className="btn primary"
                disabled={saving}
                onClick={() =>
                  run(() => removeSkillFromTeam(requirement.id), `「${skill.name}」を${org.name}から外しました`)
                }
              >
                {saving ? '処理中…' : '外す'}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn" onClick={onClose} disabled={saving}>
                キャンセル
              </button>
              <button type="submit" className="btn primary" disabled={saving}>
                {saving ? '保存中…' : error ? '再試行して保存' : '保存'}
              </button>
            </>
          )}
        </div>
      </form>
    </Dialog>
  )
}

/**
 * このスキルの評価(1〜4)がある人を全チームから一覧にする。人手が足りないときに応援を頼める人を探すため。
 * ふだんは閉じておき、押したときだけ開く
 */
function SkillHolders({ data, skill }: { data: Dataset; skill: Skill }) {
  const holders = skillHolders(data, skill)
  return (
    <details className="history holders">
      <summary>このスキルの評価がある人（全チーム・{holders.length}人）</summary>
      {holders.length === 0 ? (
        <p className="muted">まだ誰も評価されていません。</p>
      ) : (
        <ul>
          {holders.map((h) => (
            <li key={h.person.id}>
              <LevelBadge level={h.level} compact /> <b>{h.person.name}</b>{' '}
              <span className="muted">{orgLabel(data, h.org)}</span>
            </li>
          ))}
        </ul>
      )}
    </details>
  )
}
