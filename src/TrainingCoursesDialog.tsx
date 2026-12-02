import { useState, type FormEvent } from 'react'
import type { Dataset } from './calc'
import { addTrainingCourse, removeTrainingCourse } from './data'
import { Dialog } from './ui'

/**
 * 研修マスタ(研修名の選択肢)の追加・削除。
 * 削除しても受講記録は消えない(研修画面の列は、記録がある間は残る)。新しく登録する選択肢から外れるだけ。
 */
export function TrainingCoursesDialog({
  data,
  onClose,
  onSaved,
}: {
  data: Dataset
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const courses = data.trainingCourses
    .filter((c) => c.isActive)
    .sort((a, b) => a.name.localeCompare(b.name, 'ja'))
  const [name, setName] = useState('')
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState<string>()

  const recordCount = (courseName: string) =>
    data.trainings.filter((t) => t.isActive && t.name === courseName).length

  async function add(e: FormEvent) {
    e.preventDefault()
    const n = name.trim().replace(/\s+/g, ' ')
    if (!n) return setError('研修名を入力してください')
    if (courses.some((c) => c.name === n)) return setError(`「${n}」はすでにあります`)
    setBusy(true)
    setError(undefined)
    try {
      const inactive = data.trainingCourses.find((c) => !c.isActive && c.name === n)
      await addTrainingCourse(n, inactive?.id)
      onSaved(`研修「${n}」を追加しました`)
      setName('')
    } catch (err) {
      setError(`追加できませんでした。もう一度お試しください。(${(err as Error).message})`)
    } finally {
      setBusy(false)
    }
  }

  async function remove(id: string, courseName: string) {
    setBusy(true)
    try {
      await removeTrainingCourse(id)
      onSaved(`研修「${courseName}」を削除しました`)
    } catch (err) {
      setError(`削除できませんでした。もう一度お試しください。(${(err as Error).message})`)
    } finally {
      setBusy(false)
      setRemoving(undefined)
    }
  }

  return (
    <Dialog title="研修を管理" onClose={onClose}>
      <form onSubmit={add} className="inline-field" noValidate>
        <label htmlFor="course-name" className="sr-only">
          追加する研修名
        </label>
        <input
          id="course-name"
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setError(undefined)
          }}
          placeholder="追加する研修名"
          autoComplete="off"
        />
        <button type="submit" className="btn primary" disabled={busy}>
          追加
        </button>
      </form>
      {error && <p className="error-text">{error}</p>}
      <p className="hint">削除しても、登録済みの受講記録は残ります。新しく登録するときの選択肢から外れます。</p>

      {courses.length === 0 ? (
        <p className="empty">研修はまだありません。上の欄から追加してください。</p>
      ) : (
        <ul className="course-list">
          {courses.map((c) => {
            const count = recordCount(c.name)
            return (
              <li key={c.id}>
                <span>
                  {c.name} <small>受講記録 {count}件</small>
                </span>
                {removing === c.id ? (
                  <span>
                    <button type="button" className="btn small danger" disabled={busy} onClick={() => remove(c.id, c.name)}>
                      削除する（確定）
                    </button>{' '}
                    <button type="button" className="btn small" onClick={() => setRemoving(undefined)}>
                      戻る
                    </button>
                  </span>
                ) : (
                  <button type="button" className="btn small" onClick={() => setRemoving(c.id)}>
                    削除
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          閉じる
        </button>
      </div>
    </Dialog>
  )
}
