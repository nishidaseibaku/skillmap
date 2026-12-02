import type { TrainingStatus } from './types'

const MARK: Record<TrainingStatus, { mark: string; cls: string }> = {
  修了: { mark: '●', cls: 'tm-done' },
  受講中: { mark: '◐', cls: 'tm-wip' },
  受講予定: { mark: '○', cls: 'tm-plan' },
  未受講: { mark: '—', cls: 'tm-none' },
}

/** 受講状況。色だけに頼らず、記号と文字を併記する */
export function TrainingStatusMark({ status }: { status: TrainingStatus }) {
  const { mark, cls } = MARK[status]
  return (
    <span className={`tm-mark ${cls}`}>
      <span aria-hidden="true">{mark}</span> {status}
    </span>
  )
}
