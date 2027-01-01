export const SYMBOL = {
    // アプリケーションサービス
    IProjectApplicationService: Symbol.for('IProjectApplicationService'),
    IUserApplicationService: Symbol.for('IUserApplicationService'),
    IWbsApplicationService: Symbol.for('IWbsApplicationService'),
    ITaskApplicationService: Symbol.for('ITaskApplicationService'),
    IAssigneeGanttService: Symbol.for('IAssigneeGanttService'),
    IDashboardApplicationService: Symbol.for('IDashboardApplicationService'),
    IPhaseApplicationService: Symbol.for('IPhaseApplicationService'),
    IMilestoneApplicationService: Symbol.for('IMilestoneApplicationService'),
    IScheduleApplicationService: Symbol.for('IScheduleApplicationService'),
    IFreeTimeApplicationService: Symbol.for('IFreeTimeApplicationService'),

    // リポジトリ
    IProjectRepository: Symbol.for('IProjectRepository'),
    IWbsRepository: Symbol.for('IWbsRepository'),
    IWbsAssigneeRepository: Symbol.for('IWbsAssigneeRepository'),
    IPhaseRepository: Symbol.for('IPhaseRepository'),
    ITaskRepository: Symbol.for('ITaskRepository'),
    IDashboardQueryRepository: Symbol.for('IDashboardQueryRepository'),
    IUserRepository: Symbol.for('IUserRepository'),
    IMilestoneRepository: Symbol.for('IMilestoneRepository'),

    // CQRS
    IQueryBus: Symbol.for('IQueryBus'),
    GetDashboardStatsHandler: Symbol.for('GetDashboardStatsHandler'),
    GetWbsSummaryHandler: Symbol.for('GetWbsSummaryHandler'),
    GetWbsTaskSummaryHandler: Symbol.for('GetWbsTaskSummaryHandler'),
    IWbsQueryRepository: Symbol.for('IWbsQueryRepository'),

    // Auth
    IAuthRepository: Symbol.for('IAuthRepository'),
    IAuthApplicationService: Symbol.for('IAuthApplicationService'),

    // Geppo
    IGeppoRepository: Symbol.for('IGeppoRepository'),
    IGeppoApplicationService: Symbol.for('IGeppoApplicationService'),

    // Work Records
    IWorkRecordRepository: Symbol.for('IWorkRecordRepository'),
    IWorkRecordApplicationService: Symbol.for('IWorkRecordApplicationService'),

    // Task Dependencies
    ITaskDependencyRepository: Symbol.for('ITaskDependencyRepository'),
    ITaskDependencyService: Symbol.for('ITaskDependencyService'),

    // Geppo Import
    IGeppoImportApplicationService: Symbol.for('IGeppoImportApplicationService'),
    ProjectMappingService: Symbol.for('ProjectMappingService'),
    UserMappingService: Symbol.for('UserMappingService'),
    TaskMappingService: Symbol.for('TaskMappingService'),

    // WBS Sync
    IExcelWbsRepository: Symbol.for('IExcelWbsRepository'),
    ISyncLogRepository: Symbol.for('ISyncLogRepository'),
    IWbsSyncApplicationService: Symbol.for('IWbsSyncApplicationService'),
    IConfirmedWbsImportService: Symbol.for('IConfirmedWbsImportService'),
    IConfirmedWbsImportRepository: Symbol.for('IConfirmedWbsImportRepository'),

    ITaskFactory: Symbol.for('ITaskFactory'),

    // Calendar
    ICompanyHolidayRepository: Symbol.for('ICompanyHolidayRepository'),
    ICompanyHolidayApplicationService: Symbol.for('ICompanyHolidayApplicationService'),
    IUserScheduleRepository: Symbol.for('IUserScheduleRepository'),

    // EVM
    IWbsEvmRepository: Symbol.for('IWbsEvmRepository'),
    IEvmService: Symbol.for('IEvmService'),

    // Import Job
    IImportJobRepository: Symbol.for('IImportJobRepository'),
    IImportJobApplicationService: Symbol.for('IImportJobApplicationService'),

    // Import Schedule
    IWbsImportScheduleRepository: Symbol.for('IWbsImportScheduleRepository'),
    IImportScheduleSettingsRepository: Symbol.for('IImportScheduleSettingsRepository'),
    IImportScheduleApplicationService: Symbol.for('IImportScheduleApplicationService'),

    // Notification
    INotificationService: Symbol.for('INotificationService'),
    INotificationRepository: Symbol.for('INotificationRepository'),
    IPushNotificationService: Symbol.for('IPushNotificationService'),
    NotificationEventDetector: Symbol.for('NotificationEventDetector'),

    // Task Scheduling
    ISchedulingApplicationService: Symbol.for('ISchedulingApplicationService'),
    ISchedulingSettingsRepository: Symbol.for('ISchedulingSettingsRepository'),

    // System Settings
    ISystemSettingsRepository: Symbol.for('ISystemSettingsRepository'),
    ISystemSettingsApplicationService: Symbol.for('ISystemSettingsApplicationService'),

    // Project Settings
    IProjectSettingsRepository: Symbol.for('IProjectSettingsRepository'),
    IProjectSettingsApplicationService: Symbol.for('IProjectSettingsApplicationService'),

    // Forecast
    IForecastApplicationService: Symbol.for('IForecastApplicationService'),

    // Task Delay（遅延タスク一覧）
    ITaskDelayApplicationService: Symbol.for('ITaskDelayApplicationService'),

    // Data Freshness（データの鮮度）
    IDataFreshnessApplicationService: Symbol.for('IDataFreshnessApplicationService'),

    // Progress Review（進捗確認サイクル・前回の確認日）
    IProgressReviewApplicationService: Symbol.for('IProgressReviewApplicationService'),

    // Portfolio（ポートフォリオ一覧）
    IPortfolioApplicationService: Symbol.for('IPortfolioApplicationService'),

    // EVM Trend（悪化トレンドの検知）
    IEvmTrendApplicationService: Symbol.for('IEvmTrendApplicationService'),

    // Estimation Accuracy（見積精度・CQRS）
    IEstimationAccuracyQueryRepository: Symbol.for('IEstimationAccuracyQueryRepository'),
    GetEstimationAccuracyHandler: Symbol.for('GetEstimationAccuracyHandler'),

    // WBS Tags
    IWbsTagRepository: Symbol.for('IWbsTagRepository'),
    IWbsTagApplicationService: Symbol.for('IWbsTagApplicationService'),

    // WBS Analytics
    IWbsCrossQueryRepository: Symbol.for('IWbsCrossQueryRepository'),
    IWbsAnalyticsApplicationService: Symbol.for('IWbsAnalyticsApplicationService'),

    // Cross WBS Workload
    ICrossWbsWorkloadService: Symbol.for('ICrossWbsWorkloadService'),
    ITargetWbsQueryRepository: Symbol.for('ITargetWbsQueryRepository'),

    // Standing Work（常設プロジェクトの定常枠）
    ISteadyWorkPlanRepository: Symbol.for('ISteadyWorkPlanRepository'),
    IStandingWorkApplicationService: Symbol.for('IStandingWorkApplicationService'),

    // Buffer（バッファ計画と計画変更の記録）
    IBufferPlanRepository: Symbol.for('IBufferPlanRepository'),
    IBufferPlanApplicationService: Symbol.for('IBufferPlanApplicationService'),
    IBufferOperationApplicationService: Symbol.for('IBufferOperationApplicationService'),
    IPlanChangeRepository: Symbol.for('IPlanChangeRepository'),
    IPlanChangeApplicationService: Symbol.for('IPlanChangeApplicationService'),

    // External Import（取り込み元に依存しないインポート）
    IKeyResolver: Symbol.for('IKeyResolver'),
    IScheduleImportService: Symbol.for('IScheduleImportService'),
    IImportUploadProcessor: Symbol.for('IImportUploadProcessor'),
    IExternalImportApplicationService: Symbol.for('IExternalImportApplicationService'),
    IImportSettingsApplicationService: Symbol.for('IImportSettingsApplicationService'),
    IImportSourceRepository: Symbol.for('IImportSourceRepository'),
    IImportUploadRepository: Symbol.for('IImportUploadRepository'),
    ITabularFileParser: Symbol.for('ITabularFileParser'),
    IExternalKeyMappingRepository: Symbol.for('IExternalKeyMappingRepository'),
    IKeyMappingApplicationService: Symbol.for('IKeyMappingApplicationService'),

    // Infrastructure
    PrismaClient: Symbol.for('PrismaClient'),
}
