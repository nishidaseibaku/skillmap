import { useState, type FormEvent } from 'react'
import { goalMetricOptions, sortedOrgs, type Dashboard, type Dataset } from './calc'
import { addGoal, removeGoal, updateGoal } from './data'
import { GOAL_KINDS, type Goal, type GoalKind } from './types'
import { Dialog } from './ui'

/**
 * KGI・KPI を登録・修正するポップアップ。
 * 全体には KGI と KPI、チームには KPI を登録できる。
 * 測り方を自動の指標にすると、現在値はダッシュボードの数字(%)を使う。
 */
export function GoalDialog({
  data,
  dash,
  goal,
  initialOrgId = null,
  onClose,
  onSaved,
}: {
  data: Dataset
  dash: Dashboard
  /** 修正するときの目標。新しく登録するときは undefined */
  goal?: Goal
  /** 新しく登録するときの対象(null は全体) */
  initialOrgId?: string | null
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const orgs = sortedOrgs(data)
  const [orgId, setOrgId] = useState<string | null>(goal?.orgId ?? initialOrgId)
  const [kind, setKind] = useState<GoalKind>(goal?.kind ?? (initialOrgId ? 'KPI' : 'KGI'))
  const [title, setTitle] = useState(goal?.title ?? '')
  const [metric, setMetric] = useState(goal?.metric ?? 'manual')
  const [target, setTarget] = useState(goal ? String(goal.target) : '')
  const [current, setCurrent] = useState(goal?.current != null ? String(goal.current) : '')
  const [unit, setUnit] = useState(goal?.unit ?? '')
  const [dueDate, setDueDate] = useState(goal?.dueDate ?? '')
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [confirmRemove, setConfirmRemove] = useState(false)

  const manual = metric === 'manual'
  // チームの目標は KPI だけ
  const effectiveKind: GoalKind = orgId === null ? kind : 'KPI'
  const targetNum = Number(target)
  const currentNum = current.trim() === '' ? null : Number(current)
  const problems = {
    title: title.trim() ? undefined : '目標の名前を入力してください',
    target: target.trim() !== '' && Number.isFinite(targetNum) && targetNum > 0 ? undefined : '目標値は 0 より大きい数字で入力してください',
    current: currentNum === null || Number.isFinite(currentNum) ? undefined : '現在値は数字で入力してください',
  }
  const invalid = Object.values(problems).some(Boolean)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setTouched(true)
    if (invalid) return
    setBusy(true)
    setError(undefined)
    const input = {
      kind: effectiveKind,
      orgId,
      title: title.trim(),
      metric,
      target: targetNum,
      current: manual ? currentNum : null,
      unit: manual ? unit.trim() : '%',
      dueDate: dueDate || null,
    }
    try {
      if (goal) await updateGoal(goal.id, input)
      else await addGoal(input)
      onSaved(`${effectiveKind}「${input.title}」を${goal ? '保存' : '登録'}しました`)
      onClose()
    } catch (err) {
      setError(`保存できませんでした。もう一度お試しください。(${(err as Error).message})`)
      setBusy(false)
    }
  }

  async function remove() {
    if (!goal) return
    setBusy(true)
    try {
      await removeGoal(goal.id)
      onSaved(`${goal.kind}「${goal.title}」を削除しました`)
      onClose()
    } catch (err) {
      setError(`削除できませんでした。もう一度お試しください。(${(err as Error).message})`)
      setBusy(false)
    }
  }

  return (
    <Dialog title={goal ? 'KGI・KPI を修正' : 'KGI・KPI を登録'} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <div className="field-row">
          <div className="field">
            <label htmlFor="goal-org">対象</label>
            <select id="goal-org" value={orgId ?? ''} onChange={(e) => setOrgId(e.target.value || null)}>
              <option value="">全体</option>
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="goal-kind">種類</label>
            <select
              id="goal-kind"
              value={effectiveKind}
              onChange={(e) => setKind(e.target.value as GoalKind)}
              disabled={orgId !== null}
            >
              {GOAL_KINDS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </div>
        </div>
        {orgId !== null && <p className="hint">チームには KPI を登録します。</p>}

        <div className="field">
          <label htmlFor="goal-title">目標の名前</label>
          <input
            id="goal-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            autoComplete="off"
            placeholder={effectiveKind === 'KGI' ? '例：一人前パートナーを増やす' : '例：コアスキル習得率を上げる'}
          />
          {touched && problems.title && <p className="error-text">{problems.title}</p>}
        </div>

        <div className="field">
          <label htmlFor="goal-metric">測り方</label>
          <select id="goal-metric" value={metric} onChange={(e) => setMetric(e.target.value)}>
            {goalMetricOptions(dash).map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
          {!manual && <p className="hint">現在値はダッシュボードの数字（%）を自動で使います。</p>}
        </div>

        <div className="field-row">
          <div className="field">
            <label htmlFor="goal-target">目標値{manual ? '' : '（%）'}</label>
            <input
              id="goal-target"
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder={manual ? '例：10' : '例：80'}
            />
            {touched && problems.target && <p className="error-text">{problems.target}</p>}
          </div>
          {manual && (
            <>
              <div className="field">
                <label htmlFor="goal-current">現在値</label>
                <input
                  id="goal-current"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  value={current}
                  onChange={(e) => setCurrent(e.target.value)}
                  placeholder="例：4"
                />
                {touched && problems.current && <p className="error-text">{problems.current}</p>}
              </div>
              <div className="field">
                <label htmlFor="goal-unit">単位</label>
                <input
                  id="goal-unit"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  autoComplete="off"
                  placeholder="例：名"
                />
              </div>
            </>
          )}
        </div>

        <div className="field">
          <label htmlFor="goal-due">期限（任意）</label>
          <input id="goal-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} style={{ width: 'auto' }} />
        </div>

        {error && (
          <p className="error-box" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          {goal &&
            (confirmRemove ? (
              <span className="goal-remove">
                <button type="button" className="btn danger" disabled={busy} onClick={() => void remove()}>
                  削除する（確定）
                </button>
                <button type="button" className="btn" onClick={() => setConfirmRemove(false)}>
                  戻る
                </button>
              </span>
            ) : (
              <button type="button" className="btn goal-remove" onClick={() => setConfirmRemove(true)}>
                削除
              </button>
            ))}
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            キャンセル
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? '保存中…' : goal ? '保存' : '登録'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
