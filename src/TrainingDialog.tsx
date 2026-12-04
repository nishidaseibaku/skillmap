import { useState, type FormEvent } from 'react'
import { trainingStatus, type Dataset } from './calc'
import { MAX_CERTIFICATE_BYTES, addTraining, cancelRecord, updateTraining } from './data'
import { TrainingStatusMark } from './TrainingStatusMark'
import type { Person, Training } from './types'
import { Dialog, today } from './ui'

/**
 * 研修受講の登録・期間の修正ダイアログ。
 * 研修名は研修マスタから選ぶ。修了状況は入力せず、期間(開始日・終了日)から自動判定する。
 * existing を渡すと、その記録の期間を直す(研修名は変えない)。
 * 受講がキャンセルになったときは、取り消し(記録を無効にして未受講に戻す)ができる。
 * 「この受講を取り消す」ボタンか、開始日を空欄にして保存すると取り消しになる。記録は物理削除しない。
 */
export function TrainingDialog({
  data,
  person,
  courseId: presetCourseId,
  existing,
  onClose,
  onSaved,
  onManageCourses,
}: {
  data: Dataset
  person: Person
  /** マトリクスのセルから開いたときの研修 */
  courseId?: string
  existing?: Training
  onClose: () => void
  onSaved: (message: string) => void
  onManageCourses: () => void
}) {
  const courses = data.trainingCourses
    .filter((c) => c.isActive)
    .sort((a, b) => a.name.localeCompare(b.name, 'ja'))
  const [courseId, setCourseId] = useState(presetCourseId ?? '')
  const [start, setStart] = useState(existing?.attendedOn ?? today())
  const [end, setEnd] = useState(existing?.endDate ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const [touched, setTouched] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)

  const course = courses.find((c) => c.id === courseId)
  const name = existing?.name ?? course?.name ?? ''
  /** 既存の記録で開始日を消した → 保存すると受講を取り消して未受講に戻す */
  const clearing = !!existing && !start
  const problems = {
    course: existing || course ? '' : '研修を選んでください',
    start: start || clearing ? '' : '開始日を入力してください',
    end: end && start && end < start ? '終了日は開始日以降にしてください' : '',
    file: file && file.size > MAX_CERTIFICATE_BYTES ? 'ファイルは10MBまでです' : '',
  }
  const invalid = Object.values(problems).some(Boolean)
  const preview = start && !problems.end ? trainingStatus({ attendedOn: start, endDate: end || null }, today()) : undefined

  async function submit(e: FormEvent) {
    e.preventDefault()
    setTouched(true)
    if (invalid || saving) return
    setSaving(true)
    setError(undefined)
    try {
      if (existing && clearing) {
        await cancelRecord('trainings', existing.id)
        onSaved(`${person.name} さんの研修「${name}」の受講を取り消しました（未受講に戻しました）`)
      } else if (existing) {
        await updateTraining({ id: existing.id, personId: person.id, attendedOn: start, endDate: end || null, file })
        onSaved(`${person.name} さんの研修「${name}」の期間を更新しました`)
      } else {
        await addTraining({
          personId: person.id,
          courseId: course!.id,
          name: course!.name,
          attendedOn: start,
          endDate: end || null,
          file,
        })
        onSaved(`${person.name} さんの研修「${name}」を登録しました`)
      }
      onClose()
    } catch (err) {
      setError(`保存できませんでした。入力内容はそのまま残っています。もう一度お試しください。(${(err as Error).message})`)
      setSaving(false)
    }
  }

  async function cancelAttendance() {
    if (!existing || saving) return
    setSaving(true)
    setError(undefined)
    try {
      await cancelRecord('trainings', existing.id)
      onSaved(`${person.name} さんの研修「${name}」の受講を取り消しました（未受講に戻しました）`)
      onClose()
    } catch (err) {
      setError(`取り消せませんでした。もう一度お試しください。(${(err as Error).message})`)
      setSaving(false)
    }
  }

  return (
    <Dialog title={existing ? '研修受講の期間を修正' : '研修受講を登録'} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <p className="dialog-sub">
          <b>{person.name}</b> さん
        </p>
        <div className="field">
          <label htmlFor="trn-course">研修</label>
          {existing ? (
            <p className="static-value" id="trn-course">
              {existing.name}
            </p>
          ) : courses.length === 0 ? (
            <p className="hint">
              研修がまだ登録されていません。{' '}
              <button type="button" className="link-btn" onClick={onManageCourses}>
                研修を管理
              </button>
              から追加してください。
            </p>
          ) : (
            <div className="inline-field">
              <select id="trn-course" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
                <option value="">選んでください</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button type="button" className="link-btn" onClick={onManageCourses}>
                研修を追加・削除
              </button>
            </div>
          )}
          {touched && problems.course && <p className="error-text">{problems.course}</p>}
        </div>
        <div className="field-row">
          <div className="field">
            <label htmlFor="trn-start">開始日</label>
            <input id="trn-start" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            {touched && problems.start && <p className="error-text">{problems.start}</p>}
          </div>
          <div className="field">
            <label htmlFor="trn-end">終了日（1日だけなら空欄）</label>
            <input id="trn-end" type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} />
            {problems.end && <p className="error-text">{problems.end}</p>}
          </div>
        </div>
        <p className="status-preview" aria-live="polite">
          受講状況（期間から自動判定）:{' '}
          {clearing ? <TrainingStatusMark status="未受講" /> : preview ? <TrainingStatusMark status={preview} /> : '—'}
        </p>
        {clearing && (
          <p className="note-box" role="status">
            開始日が空欄です。このまま保存すると、この受講記録を取り消して「未受講」に戻します。
          </p>
        )}
        <div className="field">
          <label htmlFor="trn-file">{existing?.certificate ? '証明書（登録済み。追加する場合のみ選択）' : '証明書（任意）'}</label>
          <input
            id="trn-file"
            type="file"
            accept="application/pdf,image/*"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          {touched && problems.file && <p className="error-text">{problems.file}</p>}
        </div>
        {error && (
          <p className="error-box" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          {existing && confirmCancel ? (
            <>
              <span className="spacer">
                「<b>{name}</b>」の受講を取り消して、未受講に戻します。
              </span>
              <button type="button" className="btn" onClick={() => setConfirmCancel(false)} disabled={saving}>
                戻る
              </button>
              <button type="button" className="btn primary" onClick={cancelAttendance} disabled={saving}>
                {saving ? '処理中…' : '取り消す'}
              </button>
            </>
          ) : (
            <>
              {existing && (
                <button
                  type="button"
                  className="btn danger spacer"
                  onClick={() => setConfirmCancel(true)}
                  disabled={saving}
                >
                  この受講を取り消す
                </button>
              )}
              <button type="button" className="btn" onClick={onClose} disabled={saving}>
                キャンセル
              </button>
              <button type="submit" className="btn primary" disabled={saving}>
                {saving
                  ? '保存中…'
                  : error
                    ? '再試行して保存'
                    : clearing
                      ? '受講を取り消して保存'
                      : existing
                        ? '更新'
                        : '登録'}
              </button>
            </>
          )}
        </div>
      </form>
    </Dialog>
  )
}
