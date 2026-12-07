import { useState, type FormEvent } from 'react'
import type { TrainingCourse } from './types'
import { sortedCourses, type Dataset } from './calc'
import { addTrainingCourse, removeTrainingCourse, reorderTrainingCourses, setCourseRecommendation } from './data'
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
  // 並び順は研修画面の列の順(左から)
  const courses = sortedCourses(data.trainingCourses)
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

  async function save(action: () => Promise<void>, message: string) {
    setBusy(true)
    setError(undefined)
    try {
      await action()
      onSaved(message)
    } catch (err) {
      setError(`保存できませんでした。もう一度お試しください。(${(err as Error).message})`)
    } finally {
      setBusy(false)
    }
  }

  function move(index: number, delta: -1 | 1) {
    const ids = courses.map((c) => c.id)
    const j = index + delta
    if (j < 0 || j >= ids.length) return
    ;[ids[index], ids[j]] = [ids[j], ids[index]]
    void save(() => reorderTrainingCourses(ids), '研修の並び順を変えました')
  }

  /** 推奨時期の入力欄を離れたときに保存(空欄は未設定) */
  function saveRecommendation(c: (typeof courses)[number], fromText: string, toText: string) {
    const parse = (t: string) => {
      const n = Number(t.trim())
      return t.trim() === '' || !Number.isInteger(n) || n < 1 ? null : n
    }
    const from = parse(fromText)
    const to = parse(toText)
    if (from === (c.recommendedFrom ?? null) && to === (c.recommendedTo ?? null)) return
    const label = from || to ? `入社${from ?? to}年目〜${to ?? from}年目` : 'なし'
    void save(() => setCourseRecommendation(c.id, from, to), `「${c.name}」の推奨受講時期を${label}にしました`)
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
    <Dialog title="研修を管理" onClose={onClose} wide>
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
      <p className="hint">
        ↑↓で研修画面の列の並び順を変えられます。推奨受講時期（入社◯年目〜◯年目）を入れると、研修画面で勤続年数が当てはまる人のマスが薄い黄色（過ぎても未受講なら薄い赤）になり、「推奨研修の進捗」の表に出ます。削除しても、登録済みの受講記録は残ります。
      </p>

      {courses.length === 0 ? (
        <p className="empty">研修はまだありません。上の欄から追加してください。</p>
      ) : (
        <ul className="course-list">
          {courses.map((c, i) => {
            const count = recordCount(c.name)
            return (
              <li key={c.id}>
                <span className="course-order">
                  <button
                    type="button"
                    className="btn small icon"
                    aria-label={`${c.name}を上へ`}
                    disabled={busy || i === 0}
                    onClick={() => move(i, -1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="btn small icon"
                    aria-label={`${c.name}を下へ`}
                    disabled={busy || i === courses.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    ↓
                  </button>
                </span>
                <span className="course-name">
                  {c.name}
                  <small>受講記録 {count}件</small>
                </span>
                <RecommendationInput
                  key={`${c.id}:${c.recommendedFrom ?? ""}:${c.recommendedTo ?? ""}`}
                  course={c}
                  onCommit={saveRecommendation}
                />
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

/** 推奨受講時期「入社[ ]年目〜[ ]年目」。2つの欄の外へ移ったとき(または Enter)に保存する */
function RecommendationInput({
  course,
  onCommit,
}: {
  course: TrainingCourse
  onCommit: (course: TrainingCourse, fromText: string, toText: string) => void
}) {
  const [from, setFrom] = useState(course.recommendedFrom?.toString() ?? '')
  const [to, setTo] = useState(course.recommendedTo?.toString() ?? '')
  const commit = () => onCommit(course, from, to)
  return (
    <span
      className="course-rec"
      role="group"
      aria-label={`${course.name}の推奨受講時期`}
      // 2つの欄の間を移動している間は保存しない(途中の値で保存して入力が消えるのを防ぐ)
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) commit()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLElement).blur()
      }}
    >
      推奨 入社
      <input
        type="number"
        min={1}
        value={from}
        aria-label="推奨受講時期の始め（入社◯年目）"
        onChange={(e) => setFrom(e.target.value)}
      />
      〜
      <input
        type="number"
        min={1}
        value={to}
        aria-label="推奨受講時期の終わり（入社◯年目）"
        onChange={(e) => setTo(e.target.value)}
      />
      年目
    </span>
  )
}
