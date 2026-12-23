// 要件定義書 §5 の論理モデルのうち、MVP で使う最小限の項目。
// 「未評価」は評価が1件も無い状態で表現し、レベル0・空欄・ハイフンは使わない(§2 の曖昧さ対策)。

export type Level = 1 | 2 | 3 | 4

export interface Person {
  id: string
  empNo: string
  name: string
  employmentType: string
  isActive: boolean
  /** 勤続年数。「入社◯年目」の数(入社3年目なら 3)。いまは研修画面で手入力。将来は別のマスタアプリの入社年月日から計算する */
  yearsOfService?: number | null
  /** パートナー区分。研修画面で選ぶ。未設定は null / undefined */
  partnerRank?: PartnerRank | null
}

export const FREQUENCIES = ['日次', '週次', '隔週', '月次', '年次', '随時'] as const
export type Frequency = (typeof FREQUENCIES)[number]

export const PARTNER_RANKS = ['一般パートナー', '一人前パートナー'] as const
export type PartnerRank = (typeof PARTNER_RANKS)[number]

/** 部門(例: 醸造部門)。チームをまとめる上位の階層 */
export interface Department {
  id: string
  name: string
  /** 表示順(小さいほど上) */
  order: number
  isActive: boolean
}

/** チーム。部門に属する(部門未設定の古いデータは departmentId なし) */
export interface Org {
  id: string
  name: string
  isActive: boolean
  departmentId?: string | null
  /** 部門内の表示順(小さいほど上)。未設定は末尾に名称順 */
  order?: number
  /** チーム画面の内容を最後に編集した日時(ミリ秒)。v0.14 より前は無い */
  updatedAt?: number
  /** チーム画面のメンバーの並び(人の ID)。Excel 取込のときに Excel の氏名の順で保存する。ここに無い人は後ろに社員番号順 */
  memberOrder?: string[]
}

/** 所属履歴。endDate が null のものが現所属(現在地)。 */
export interface Assignment {
  id: string
  personId: string
  orgId: string
  startDate: string
  endDate: string | null
}

export interface Skill {
  id: string
  name: string
  /** 作業内容(このスキルで行う作業の説明)。v0.12 より前のスキルには無い */
  workContent?: string
  criteria: string
  /** 重要スキル。習得者が1名以下だと属人化として警告する */
  important: boolean
  /** CCP・O-PRP に関連する業務。区分けの表示だけで、集計には使わない。v0.23 より前のスキルには無い */
  foodSafety?: boolean
  /** アシスタント対象作業。チーム画面の「○」で付け外しする表示用の印(版は増やさない・集計しない) */
  assistant?: boolean
  /** 作業の頻度(FREQUENCIES のどれか)。チーム画面のプルダウンで選ぶ表示用の項目(版は増やさない・集計しない) */
  frequency?: Frequency | null
  isActive: boolean
  /** 現在の版番号。内容(名称・作業内容・基準・コア・CCP/O-PRP)を変更するたびに +1 する */
  version: number
}

/** スキルの版。内容を変更するたびに追記し、上書きしない(§4) */
export interface SkillVersion {
  id: string
  skillId: string
  version: number
  name: string
  workContent?: string
  criteria: string
  important: boolean
  foodSafety?: boolean
  createdAt: number
}

/** チーム要求スキル。適正人数と習得判定レベルはチームごとに持つ */
export interface Requirement {
  id: string
  orgId: string
  skillId: string
  requiredCount: number
  masteryLevel: Level
  isActive: boolean
  /** チーム内の表示順(小さいほど上)。未設定の古いデータは末尾に名称順で並べる */
  order?: number
  /** 所属するタブ(SkillTab の ID)。未設定・null は「未分類」で、「all」タブにだけ表示する */
  tabId?: string | null
}

/** チーム画面のタブ(スキルの分類。例: 製造・包装)。チームごとに増減・名称変更できる。削除は isActive=false */
export interface SkillTab {
  id: string
  orgId: string
  name: string
  /** タブの並び順(小さいほど左) */
  order: number
  isActive: boolean
  createdAt: number
}

/** スキル評価。追記専用(上書きせず履歴として積む) */
export interface Assessment {
  id: string
  personId: string
  skillId: string
  /** null は「評価の取り消し」(未評価に戻す)。評価は上書きしないので、取り消しも1件の記録として追記する */
  level: Level | null
  assessedOn: string
  assessor: string
  basis: string
  /** 評価時点のスキルの版。未記録の古いデータは版1とみなす */
  skillVersion?: number
  createdAt: number
}

/** 証明書ファイル(Cloud Storage上のパスと元のファイル名)。ファイル本体は Firestore に持たない */
export interface Certificate {
  path: string
  name: string
}

/** 資格・免許。人に紐づく。更新(再取得)は新しい記録として追加し、誤登録は「取り消し」(isActive=false) で扱う */
export interface PersonLicense {
  id: string
  personId: string
  name: string
  acquiredOn: string
  /** 有効期限。期限の無い資格は null */
  expiresOn: string | null
  certificate: Certificate | null
  isActive: boolean
  createdAt: number
}

/** 資格マスタ。資格名の選択肢。削除は物理削除せず isActive=false にする */
export interface LicenseType {
  id: string
  name: string
  isActive: boolean
  createdAt: number
  /** 資格画面「資格ごと」の並び順(小さいほど上)。未設定は末尾に名称順 */
  order?: number
}

/** 旧形式(v0.9)の研修記録で手入力していた修了状況。v0.10 以降は期間から自動判定する */
export type Completion = '修了' | '受講中' | '未修了'

/** 研修の受講状況。期間(開始日・終了日)と今日の日付から自動判定する。記録が無ければ「未受講」 */
export type TrainingStatus = '修了' | '受講中' | '受講予定' | '未受講'

/** 研修マスタ。研修名の選択肢。削除は物理削除せず isActive=false にする */
export interface TrainingCourse {
  id: string
  name: string
  isActive: boolean
  createdAt: number
  /** 研修画面の列の並び順(小さいほど左)。未設定は末尾に名称順 */
  order?: number
  /** 推奨受講時期「入社◯年目〜◯年目」。勤続年数(◯年目)と同じ数え方 */
  recommendedFrom?: number | null
  recommendedTo?: number | null
}

/** 研修受講履歴。人に紐づく */
export interface Training {
  id: string
  personId: string
  /** 研修マスタのID。旧形式の記録には無い */
  courseId?: string
  /** 研修名(登録時点の研修マスタの名称) */
  name: string
  /** 開始日(1日だけの研修は受講日) */
  attendedOn: string
  /** 終了日。1日だけの研修は null。旧形式の記録には無い(undefined) */
  endDate?: string | null
  /** 旧形式の記録だけが持つ手入力の修了状況 */
  completion?: Completion
  certificate: Certificate | null
  isActive: boolean
  createdAt: number
}

export const LEVELS: { level: Level; short: string; description: string }[] = [
  { level: 1, short: '補助', description: '補助ができる' },
  { level: 2, short: '指導下', description: '指導を受けながらできる' },
  { level: 3, short: '単独', description: '単独でできる' },
  { level: 4, short: '指導可', description: '他の人に指導できる' },
]

export const levelShort = (l: Level) => LEVELS[l - 1].short

/**
 * 人財育成の目標(KGI・KPI)。orgId が null なら全体の目標、チームの id ならそのチームの KPI。
 * metric が 'manual' なら現在値を手で入れる。それ以外はダッシュボードの数字(%)から自動で現在値を出す。
 * 削除は物理削除せず isActive=false にする
 */
export interface Goal {
  id: string
  kind: GoalKind
  orgId: string | null
  title: string
  metric: GoalMetric
  /** 目標値。自動の指標では %(例: 80) */
  target: number
  /** 手入力の現在値。自動の指標では使わない */
  current: number | null
  /** 手入力のときの単位(例: 名、件、%)。自動の指標では % */
  unit: string
  /** 期限(YYYY-MM-DD)。任意 */
  dueDate: string | null
  isActive: boolean
  createdAt: number
  updatedAt: number
}

export type GoalKind = 'KGI' | 'KPI'
export const GOAL_KINDS: readonly GoalKind[] = ['KGI', 'KPI']

/** 'manual' | 'ichininmae' | 'core' | 'items' | 'training:<研修名>' */
export type GoalMetric = string
