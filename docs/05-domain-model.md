# ドメインモデル概要

ER図と実装中の`src/domains/`配下を要約し、主要集約と境界を明確化します。詳細は`docs/ERD.md`及びコード参照。

## 主要集約

### Project 集約
- `projects`, `project_settings`
- 責務: プロジェクトのライフサイクル、ステータス管理、設定（進捗測定方式・見通し計算方式・EVM除外設定等）
- 主要エンティティ: `Project`（id, name, status, kind, category, description, startDate, endDate）
- 種別（`kind`）: `PROJECT`（案件。従来どおり）/ `STANDING`（常設。保守・社内雑務など定常・不定期作業の受け皿。EVM・ポートフォリオ・見積精度・通知の対象外で、担当者負荷にだけ反映する。[構想・実装設計](./plans/non-project-work-management.md)）

### WBS 集約
- `wbs`, `wbs_phase`, `wbs_task`, `task_period`, `task_kosu`, `task_status_log`, `milestone`, `task_dependencies`, `wbs_assignee`, `wbs_tag`
- 責務: タスク分解、期間/工数管理、依存関係、担当者割当、タグ分類
- バッファは WBS 集約に含めず、集約「バッファ計画」で扱う
- 主要エンティティ:
  - `Wbs`（id, projectId, name）
  - `WbsAssignee`（wbsId, userId, rate, costPerHour, seq）
  - `WbsTag`（wbsId, name）
  - `MonthlyTaskAllocation`（月別工数按分結果）

### Buffer 集約（バッファ計画）
- `buffer_plan`, `buffer_item`, `buffer_ledger_entry`, `buffer_baseline_task`, 参照: `wbs`, `wbs_phase`, `plan_change`（比率の対象にするスコープ変更）
- 責務: WBS ごとのバッファの明細と確保量、確定と確定の取り消し、確定後の操作（追加・取り崩し・取り崩しの取り消し・解放・見直し）、台帳、消化と判定・リザーブ分析の計算（詳細は [15-buffer](./specs/15-buffer.md)）
- 主要エンティティ:
  - `BufferPlan`（wbsId, items, confirmation=当初BAC・換算単価とその決め方, version。集約ルート）
  - `RiskBufferItem`（リスクの明細。確保量 = 発生確率 × 影響工数。状態と現在の発生確率は、確定後も見直しで更新する）
  - `RatioBufferItem`（比率の明細。確保量 = 対象（WBS全体／工程／スコープ変更で増えた範囲）の基準工数 × 比率）
  - `BufferLedger`（台帳。追記のみで、確保量・取り崩し累計・解放累計は記録の合計で求める。記録は種類ごとに必要な項目が違う）
- タスクへの参照（確定時のタスク一覧、台帳の取り崩し）は値として持ち、外部キーにしない

### PlanChange 集約（計画変更の記録）
- `plan_change`, `plan_change_item`, 参照: `wbs`, `buffer_ledger_entry`（どの確定に対する変更か）
- 責務: バッファ計画の確定後に行った、タスクの追加・削除・基準の変更を理由と一緒に残す。追記のみ（詳細は [15-buffer](./specs/15-buffer.md) 8章）
- 主要エンティティ:
  - `PlanChange`（wbsId, confirmationEntryId, changedOn, category, approval=有償か無償か・承認者・承認日, description, source, registeredBy, items。集約ルート）
  - `PlanChangeItem`（type, taskId, taskNo, taskName, before / after=変更前後の基準工数・基準日程, deltaHours）
- タスクへの参照は値として持ち、外部キーにしない（削除したタスクの記録も残す）

### Task 集約
- `wbs_task`, `task_period`, `task_kosu`
- 責務: 個別タスクの管理、期間・工数・進捗率の保持
- 主要エンティティ:
  - `Task`（taskNo, wbsId, name, status, phaseId, assigneeId, periods, workRecords, progressRate）
  - `Period`（startDate, endDate, type, manHours）
  - `ManHour`（kosu, type）
  - `Assignee`（担当者情報）

### Phase 集約
- `wbs_phase`, `phase_template`
- 責務: プロジェクトフェーズの定義・順序管理
- 主要エンティティ: `Phase`（id, name, code, seq, period, templateId）

### TaskDependency 集約
- `task_dependencies`
- 責務: タスク間の依存関係の定義・循環検出
- 主要エンティティ: `TaskDependency`（predecessorTaskId, successorTaskId, wbsId）

### Milestone
- `milestone`
- 責務: マイルストーンの定義
- 主要エンティティ: `Milestone`（id, name, date）

### WorkRecord 集約
- `work_records`, 参照: `users`, `wbs_task`
- 責務: 実績工数の記録（Geppoインポート対応）
- 主要エンティティ: `WorkRecord`（userId, taskId, startDate, endDate, manHours）

### StandingWork 集約（常設プロジェクトの定常枠）
- `steady_work_plan`, 参照: `wbs_task`, `projects`
- 責務: 常設プロジェクトの定常タスクについて「担当者が使う予定量」を定常枠（1営業日あたり / 1か月あたりの時間 + 有効期間）として持ち、日別の負荷へ展開する（詳細は [構想・実装設計 §6.4, §11](./plans/non-project-work-management.md)）
- 主要エンティティ:
  - `SteadyWorkPlan`（taskId, unit=`PER_DAY`/`PER_MONTH`, hours, validFrom, validTo?）
  - `SteadyWorkTaskInput`（定常枠を持つタスクの配分計算入力）

### Calendar 集約
- `company_holidays`, `user_schedule`
- 責務: 会社カレンダー（祝日・休日）、担当者固有の稼働カレンダー、営業日計算・工数按分
- 主要エンティティ:
  - `CompanyCalendar`（standardWorkingHours, 会社休日リスト）
  - `AssigneeWorkingCalendar`（担当者固有の稼働率・個人予定を考慮）
  - `BusinessDayPeriod`（期間内の営業日計算・月別工数按分）

### AssigneeWorkload 集約
- 参照: `wbs_assignee`, `user_schedule`, `company_holidays`
- 責務: 担当者ごとの日別作業負荷・超過警告・複数WBS（プロジェクト）横断の合算（詳細は`docs/specs/08-assignee-workload-heatmap.md`）
- 主要エンティティ:
  - `AssigneeWorkload`（assigneeId, dailyAllocations, assigneeRate）
  - `DailyWorkAllocation`（特定日の稼働可能時間・タスク配分）
  - `TaskAllocation`（taskId, allocatedHours, totalHours, projectName?＝他WBS合算時の所属プロジェクトラベル）

### EVM 集約
- 参照: `wbs_task`, `task_period`, `task_kosu`, `work_records`, `project_settings`
- 責務: EVM指標（PV, EV, AC, BAC, SPI, CPI, EAC等）の計算
- 主要エンティティ:
  - `EvmMetrics`（PV, EV, AC, BAC + 計算プロパティ群）
  - `TaskEvmData`（タスク単位のEVM計算データ）

### Notification 集約
- `notifications`, `notification_preferences`, `push_subscriptions`
- 責務: 通知の作成/配信/既読管理、ユーザー別通知設定、プッシュ通知購読管理
- 主要エンティティ:
  - `Notification`（userId, type, priority, title, message, channels, isRead）
  - `NotificationPreference`（enablePush/InApp/Email, タイプ別設定）
  - `NotificationRule`（type, priority, channels, conditions, テンプレート）

### Import 集約
- `import_jobs`, `import_job_progress`
- 責務: インポートジョブのライフサイクル管理（ステートマシン）、進捗・監査の記録、実行順序の制御（作成順に1件ずつ実行）
- 主要エンティティ: `ImportJob`（type, status, progress, totalRecords, processedRecords）

### ImportSchedule 集約
- `wbs_import_schedules`, `import_schedule_settings`
- 責務: WBSごとの月報の定期インポート設定と、期限が来た予定からのインポートジョブ（月報のみ）作成（実行は Import 集約に任せる。Import 集約は本集約に依存しない）
- 主要エンティティ:
  - `WbsImportSchedule`（wbsId, isEnabled, 実行タイミング=`ScheduleExpression`, nextRunAt, lastRunAt）
  - `ScheduleExpression`（cron式 + タイムゾーン。値オブジェクト）
  - `ImportScheduleSettings`（定期インポート全体の有効/無効）

### Auth 集約
- `users`, `user_sessions`
- 責務: 認証・セッション管理
- 主要エンティティ:
  - `User`（id, email, name, displayName, password）
  - `UserSession`（userId, token, expiresAt）

### User 集約
- `users`, `user_schedule`
- 責務: ユーザー情報管理、人員原価
- 主要エンティティ: `User`（id, name, displayName, email, costPerHour）

### SystemSettings
- `system_settings`
- 責務: システム全体設定（シングルトン）
- 主要エンティティ: `SystemSettings`（standardWorkingHours, defaultUserCostPerHour, bufferProbabilityPcts＝バッファの発生確率の値）

### Sync 集約
- `sync_logs`
- 責務: Excel WBSインポートの変換・差分検出（プレビューと実行で共通）・ログ
- 主要型: `ExcelWbs`, `WbsImportDiff`, `SyncResult`, `SyncStatus`

### Geppo 集約
- 参照: `work_records`, `import_jobs`
- 責務: Geppo月報データの取得・インポート
- 主要型: `Geppo`, `GeppoImportOptions`, `GeppoImportResult`

### Forecast
- 参照: `wbs_task`, `task_kosu`, `work_records`, `project_settings`
- 責務: 見通し工数の計算（保守的/現実的/楽観的/予定実績優先）

## 値オブジェクト

| 値オブジェクト | ドメイン | 説明 |
|---|---|---|
| TaskNo | task | タスクID（`<工程コード>-<番号>` 形式） |
| PeriodType | task | `KIJUN`（基準）/ `YOTEI`（予定）/ `JISSEKI`（実績） |
| KosuType (ManHourType) | task | `NORMAL` / `RISK` |
| TaskStatus | task | `NOT_STARTED` / `IN_PROGRESS` / `COMPLETED` / `ON_HOLD` |
| PhaseCode | phase | フェーズコード（英数字のみ） |
| ProjectStatus | project | `INACTIVE` / `ACTIVE` / `DONE` / `CANCELLED` / `PENDING` |
| ProjectKind | project | `PROJECT`（案件）/ `STANDING`（常設） |
| StandingCategory | project | `MAINTENANCE` / `INTERNAL` / `OTHER`（常設の分類） |
| SteadyPlanUnit | standing-work | `PER_DAY`（1営業日あたり）/ `PER_MONTH`（1か月あたり） |
| BufferPlanStatus | buffer | `PLANNING`（計画中）/ `CONFIRMED`（確定済み） |
| BufferItemType | buffer | `RISK`（リスク）/ `RATIO`（比率） |
| BufferProbabilityLevel | buffer | `HIGH` / `MEDIUM` / `LOW`（発生確率の段階。%はシステム設定） |
| BufferLedgerEntryType | buffer | `CONFIRM`（確定）/ `CONFIRM_CANCEL`（確定の取り消し）/ `ADDITION`（追加）/ `DRAWDOWN`（取り崩し）/ `DRAWDOWN_CANCEL`（取り崩しの取り消し）/ `RELEASE`（解放） |
| BufferItemOrigin | buffer | `INITIAL`（当初）/ `ADDITION`（追加） |
| BufferRiskStatus | buffer | `OPEN`（未発生）/ `OCCURRED`（発生）/ `CLOSED`（クローズ） |
| BufferDrawdownCause | buffer | `RISK_OCCURRENCE`（リスクの発生）/ `OMISSION`（計画漏れ） |
| BufferDrawnTaskHandling | buffer | `DELETE`（削除）/ `RECLASSIFY`（計画変更の記録への付け替え） |
| BufferReleaseDestination | buffer | `PROFIT_FORECAST`（見込み利益の上方修正） |
| BufferZone | buffer | `healthy`（健全）/ `warning`（注意）/ `critical`（危険） |
| PlanChangeCategory | plan-change | `SCOPE_CHANGE`（スコープ変更）/ `REPLAN`（計画の詳細化・組み替え）/ `CORRECTION`（入力の誤りの訂正） |
| PlanChangeItemType | plan-change | `ADD`（追加）/ `REMOVE`（削除）/ `BASELINE_CHANGE`（基準の変更） |
| PlanChangeSource | plan-change | `SCREEN`（画面）/ `IMPORT`（インポート） |
| TaskAllocation | assignee-workload | タスクIDと配分工数のペア（不変） |
| EvmCalculationMode | evm | `hours` / `cost` |
| ProgressMeasurementMethod | evm | `ZERO_HUNDRED` / `FIFTY_FIFTY` / `SELF_REPORTED` |
| ForecastCalculationMethod | project-settings | `CONSERVATIVE` / `REALISTIC` / `OPTIMISTIC` / `PLANNED_OR_ACTUAL` |
| NotificationType | notification | タスク期限警告・工数警告・アサイン・遅延等 |
| NotificationPriority | notification | `LOW` / `MEDIUM` / `HIGH` / `URGENT`（数値序列 1〜4） |
| NotificationChannel | notification | `PUSH` / `IN_APP` / `EMAIL` |
| ImportJobType | import-job | `WBS` / `GEPPO` |
| ImportJobStatus | import-job | `PENDING` / `RUNNING` / `COMPLETED` / `FAILED` / `CANCELLED` |
| ImportJobStartResult | import-job | `STARTED` / `BUSY` / `NOT_PENDING` |
| WbsSyncMode | wbs-sync | `diff` / `replace` |
| SyncStatus | sync | `SUCCESS` / `FAILED` / `PARTIAL` |
| CompanyHolidayType | calendar | `NATIONAL` / `COMPANY` / `SPECIAL` |

## 不変条件

### Project
- `startDate ≤ endDate`（開始日は終了日より前）
- 新規作成時のデフォルトステータスは `INACTIVE`
- 種別（`kind`）は作成後に変更しない。分類（`category`）は常設（`STANDING`）のみ持てる

### SteadyWorkPlan
- `hours ≥ 0`、`validFrom ≤ validTo`（`validTo` なしは無期限）
- 同一タスクの定常枠は有効期間が重ならない（`assertNoOverlap`）
- 定常枠を持てるのは常設プロジェクトの WBS のタスクで、担当者が設定されていること（Application 層で検証）

### BufferPlan
- WBS に1件。明細を追加・編集・削除できるのは計画中だけ
- 確定には、明細が1件以上あり、タスクの基準工数の合計と確保量の合計が 0h より大きいことが必要
- 確定後は、確保量・対象工数・当初BAC・換算単価を変えない
- 確定を取り消せるのは、最後の確定より後の操作（追加・取り崩し・解放など）が台帳に1件もないときだけ。理由が必須
- 台帳は追記のみ（更新・削除しない）。取り消しは逆向きの記録として足す
- リスクの明細は `impactHours > 0`、発生確率は 1〜100% の整数。比率の明細は `0 < ratioPct ≤ 100`

### PlanChange
- `PlanChange.create()`: 説明と、1件以上の明細が必須。同じタスクを1件の記録に2回入れられない
- `SCOPE_CHANGE`: 有償か無償か・承認者・承認日（登録日以前）が必須
- `REPLAN`: 工数の増減の合計が 0h であること
- `CORRECTION`: タスクの追加はできない
- 基準の変更は、着手済みでないタスク（`Task.isStarted()` が false）だけ。追加するタスクは基準が必須

### Task / Period / ManHour
- `Period`: `startDate ≤ endDate`
- `ManHour`: `kosu ≥ 0`
- `Task.update()`: name、status、assigneeId、phaseId は全て必須
- `Task.isStarted()`: 状態が未着手以外・作業実績がある・進捗率が 0% より大きい、のいずれかなら着手済み
- `TaskNo`: `<工程コード>-<番号>` 形式（`/^.+-[0-9-A-Za-z]+$/`）

### Phase
- `PhaseCode`: 英数字のみ（`/^[a-zA-Z0-9]+$/`）
- `Phase`: `period.start < period.end`

### TaskDependency
- 自己依存禁止（`predecessorTaskId ≠ successorTaskId`）
- タスクID・wbsId は正整数
- 先行・後続タスクは同一WBS内に存在すること
- 重複依存関係の禁止
- 循環参照の禁止（DFSで検出）

### WorkRecord
- `manHours ≥ 0`
- `startDate ≤ endDate`

### User
- メールアドレスフォーマット検証
- `costPerHour ≥ 0`

### Calendar / AssigneeWorkload
- `CompanyCalendar.standardWorkingHours > 0`
- `DailyWorkAllocation.availableHours ≥ 0`
- `TaskAllocation.allocatedHours ≥ 0`
- 稼働率 0 の担当者は稼働不可
- 全日休暇キーワード一致で稼働不可

### ImportJob（ステートマシン）
- `start()`: `PENDING` → `RUNNING` のみ
- `updateProgress()`: `RUNNING` 状態のみ
- `complete()`: `RUNNING` → `COMPLETED` のみ
- `fail()`: `RUNNING` or `PENDING` → `FAILED` のみ
- `cancel()`: `COMPLETED` / `FAILED` からはキャンセル不可

- `isTimedOut()`: `RUNNING` のまま `RUNNING_TIMEOUT_MS`（30分）を超えたら true（中断されたジョブの回収用）
- 同時に `RUNNING` にできるジョブは1件まで（開始判定は `IImportJobRepository.updateIfStartable` で排他）

### WbsImportSchedule
- 実行タイミングは5フィールドの cron 式（分 時 日 月 曜日）と有効なタイムゾーン
- 有効な場合のみ `nextRunAt` を持つ（設定変更時に再計算、前回実行日時は保持）
- 実行・スキップ時は `nextRunAt` を現在時刻より後へ進める（実行を逃した過去分は遡らない）
- 実績取込の対象月は、設定のタイムゾーンでの前月・当月

### SystemSettings
- `standardWorkingHours > 0`
- `defaultUserCostPerHour ≥ 0`（null許容）

### WbsTag
- タグ名は空・空白のみ不可

### AllocationQuantizer
- 量子化単位（unit） > 0
- ハミルトン方式で合計値を保持（丸め誤差を最終要素で吸収）

### Notification
- `NotificationType` / `NotificationPriority` / `NotificationChannel`: 不明な文字列は拒否
- `markAsRead()`: 冪等性保証（既読済みは変更なし）

## ドメインサービス

| サービス | ドメイン | 責務 |
|---|---|---|
| WorkingHoursAllocationService | calendar | タスク工数の月別営業日按分（単月/複数月対応） |
| WorkloadCalculationService | assignee-workload | 担当者の日別作業配分計算（稼働可能時間比率で按分） |
| WorkloadMergeService | assignee-workload | 複数WBS（プロジェクト）分の日別配分をユーザー単位で合算（分母は参画率キャップなしの標準勤務時間−個人予定） |
| WorkloadWarningService | assignee-workload | 実現不可能タスクの検知（`NO_WORKING_DAYS`） |
| SteadyWorkAllocationService | standing-work | 定常枠の日別配分（`PER_DAY` は稼働日に固定値、`PER_MONTH` は月額を稼働可能時間比で按分。参画率は見ない）と通常タスク配分との合流 |
| evaluateBufferConsumption | buffer | バッファの消化率・バッファ残・出来高率と判定（健全／注意／危険） |
| resolveBufferHourlyRate | buffer | バッファを金額に換算する単価の決定（WBS平均単価／デフォルト単価） |
| calculateBacBreakdown | plan-change | 当初BACから現在のBACまでの差を、計画変更の区分ごとの増減と「理由の記録がない差」に分ける |
| ExternalLoadAwareCalendar | task-scheduling | 他WBS負荷を考慮した稼働カレンダー。参画率を「取り分の予約」として扱い、外部負荷を取り分外の時間から優先消費 |
| TaskDependencyValidator | task-dependency | 循環参照チェック・重複検出・妥当性検証 |
| TaskProgressCalculator | task | 実効進捗率計算（0/100法・50/50法・自己申告）、加重平均進捗率 |
| ForecastCalculationService | forecast | 見通し工数計算（conservative/realistic/optimistic/plannedOrActual） |
| PhaseCoefficientService | wbs | 基準フェーズに対するフェーズ係数の計算 |
| PhaseProportionService | wbs | フェーズ構成比の計算（全体比・カスタム比） |
| AllocationQuantizer | wbs | 0.25単位での工数量子化（ハミルトン方式） |
| ScheduleGenerate | wbs | 稼働可能時間を考慮したスケジュール自動生成 |
| WbsDataMapper | sync | Excel → ドメインモデル変換（ステータス・進捗率・期間のマッピング） |
| NotificationRule | notification | デフォルト通知ルールの定義、テンプレート補間（`{{field.path}}`） |

## リポジトリ境界

- Application層にIFを定義（例: `ITaskRepository`, `IWbsRepository`, `IProjectRepository`）
- InfrastructureでPrisma実装（例: `PrismaTaskRepository`）
- 主要リポジトリIF:
  - `IProjectRepository`, `ITaskRepository`, `IPhaseRepository`
  - `IWbsRepository`, `IWbsAssigneeRepository`, `IWbsTagRepository`, `IWbsCrossQueryRepository`
  - `IAuthRepository`, `IUserRepository`
  - `ICompanyHolidayRepository`, `IUserScheduleRepository`
  - `INotificationRepository`, `IImportJobRepository`
  - `IWbsImportScheduleRepository`, `IImportScheduleSettingsRepository`
  - `IWorkRecordRepository`, `IGeppoRepository`
  - `IWbsEvmRepository`, `IDashboardQueryRepository`
  - `ISystemSettingsRepository`
  - `ISyncLogRepository`, `IExcelWbsRepository`
  - `ITaskDependencyRepository`
  - `ITargetWbsQueryRepository`（未開始・進行中プロジェクトの最新WBSを解決。担当者別作業負荷ヒートマップの横断集計で使用。`kinds` で案件のみに絞れる）
  - `IBufferPlanRepository`（バッファ計画。確定・取り消しは、計画・明細・台帳・確定時のタスク一覧を1つのトランザクションで保存する。確定では、未設定の基準の補完も同じトランザクションに含める。確定後の操作は、台帳の記録と、明細・作ったタスク・計画変更の記録を1つのトランザクションで保存し、計画の版が変わっていれば反映しない）
  - `IPlanChangeRepository`（計画変更の記録。記録とタスクの追加・削除・基準の変更を1つのトランザクションで保存し、バッファ計画の版が変わっていれば反映しない）
  - `ISteadyWorkPlanRepository`（定常枠。範囲と交差する枠を所属タスク情報付きで返す `findActiveByWbsIds`）

## 境界づけられたコンテキスト

- **計画（WBS/Task）と実績（WorkRecord）** は別境界。計画の正はシステム、実績の正は月報（Excel）で、実績の取り込みはGeppoインポートが担う
- **常設プロジェクト（StandingWork）** は計画境界の一部だが、案件分析（EVM / Forecast / ポートフォリオ / 見積精度 / 通知）からは `kind` で除外し、担当者負荷（AssigneeWorkload）とデータ鮮度（入力漏れ）にだけ合流する
- **EVM / Forecast** は計画・実績の双方を横断する分析境界
- **通知（Notification）** は横断境界（イベント入力、配信出力）
- **カレンダー（Calendar）** は計画・負荷計算の共通基盤
- **認証（Auth）** は独立境界（セッションベース認証）
- **Sync** はExcel連携の外部境界（変換・差分検出・ログ記録）
- **SystemSettings** はシステム全体の設定を提供する共有カーネル
