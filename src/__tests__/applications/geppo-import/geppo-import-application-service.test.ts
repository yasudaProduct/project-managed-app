import { GeppoImportApplicationService } from '@/applications/geppo-import/geppo-import-application-service'
import type { IGeppoRepository } from '@/applications/geppo/igeppo-repository'
import type { IWorkRecordImportService, WorkRecordImportPlan } from '@/applications/external-import/work-record-import-service'
import type { IImportSourceRepository } from '@/applications/external-import/iimport-source-repository'
import type { IWbsRepository } from '@/applications/wbs/iwbs-repository'
import type { Geppo } from '@/domains/geppo/types'
import type { Wbs } from '@/domains/wbs/wbs'

/**
 * 月報（Geppo）の MySQL 取り込み。取得 → 標準形式への変換 → 共通の取り込み本体、の受け渡しを確かめる。
 * 行の判定（WBS・利用者・タスクの対応づけ、置き換えの範囲）は work-record-import-service.test.ts、
 * 日ごとの展開は geppo-standard-row-converter.test.ts、
 * 実DBを通した結果は evm-operational-flows.integration.test.ts を参照。
 */

/** 全31日を0で初期化した geppo 行を作る */
const makeGeppo = (overrides: Partial<Geppo>): Geppo => {
  const days = Object.fromEntries(
    Array.from({ length: 31 }, (_, i) => [`day${String(i + 1).padStart(2, '0')}`, 0])
  )
  return {
    MEMBER_ID: 'member-1',
    GEPPO_YYYYMM: '202509',
    ROW_NO: 1,
    PROJECT_ID: 'PROJ-A',
    WBS_NO: 'A1-0001',
    ...days,
    ...overrides,
  } as Geppo
}

const makePlan = (overrides: Partial<WorkRecordImportPlan['summary']> = {}): WorkRecordImportPlan => ({
  scope: { from: new Date('2025-09-01T00:00:00.000Z'), to: new Date('2025-09-30T00:00:00.000Z'), userIds: ['u1'], wbsIds: [10] },
  workRecords: [
    { userId: 'u1', wbsId: 10, taskId: 100, date: new Date('2025-09-01T00:00:00.000Z'), hours: 8 },
    { userId: 'u1', wbsId: 10, taskId: 100, date: new Date('2025-09-02T00:00:00.000Z'), hours: 6 },
  ],
  summary: {
    totalRows: 2,
    importCount: 2,
    canExecute: true,
    blockReason: null,
    workRecord: { unmatchedProjectRowCount: 4 },
    ...overrides,
  } as WorkRecordImportPlan['summary'],
})

describe('GeppoImportApplicationService', () => {
  let geppoRepository: jest.Mocked<IGeppoRepository>
  let workRecordImportService: jest.Mocked<IWorkRecordImportService>
  let sourceRepository: jest.Mocked<Pick<IImportSourceRepository, 'findByBuiltinKey'>>
  let wbsRepository: jest.Mocked<Pick<IWbsRepository, 'findAll'>>
  let service: GeppoImportApplicationService

  // テストごとに差し替えるスタブデータ
  let geppoRows: Geppo[] = []

  beforeEach(() => {
    geppoRows = [makeGeppo({ day01: 8, day02: 6 })]

    geppoRepository = {
      searchWorkEntries: jest.fn().mockImplementation(async () => ({
        geppos: geppoRows,
        total: geppoRows.length,
        page: 1,
        limit: 10000,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      })),
      testConnection: jest.fn().mockResolvedValue(true),
    }
    workRecordImportService = {
      plan: jest.fn().mockResolvedValue(makePlan()),
      execute: jest.fn().mockResolvedValue({ deletedCount: 3, createdCount: 2 }),
    }
    sourceRepository = {
      findByBuiltinKey: jest.fn().mockResolvedValue({ id: 5, name: '月報（MySQL）', description: null, builtinKey: 'GEPPO_MYSQL' }),
    }
    wbsRepository = {
      findAll: jest.fn().mockResolvedValue([
        { id: 10, name: 'PROJ-A' },
        { id: 20, name: 'PROJ-B' },
      ] as unknown as Wbs[]),
    }

    service = new GeppoImportApplicationService(
      geppoRepository,
      workRecordImportService,
      sourceRepository as unknown as IImportSourceRepository,
      wbsRepository as unknown as IWbsRepository
    )
  })

  it('月報の行を標準形式に変換し、月報の送信元のキーの対応表を使って、共通の取り込み本体に渡す', async () => {
    await service.executeImport({ targetMonth: '2025-09', dryRun: false })

    expect(sourceRepository.findByBuiltinKey).toHaveBeenCalledWith('GEPPO_MYSQL')
    expect(workRecordImportService.plan).toHaveBeenCalledWith({
      records: [
        { rowNumber: 1, values: { userKey: 'member-1', date: '2025-09-01', projectKey: 'PROJ-A', taskKey: 'A1-0001', hours: '8' }, errors: [] },
        { rowNumber: 1, values: { userKey: 'member-1', date: '2025-09-02', projectKey: 'PROJ-A', taskKey: 'A1-0001', hours: '6' }, errors: [] },
      ],
      sourceId: 5,
      usersMode: 'IN_FILE',
      period: { from: '2025-09-01', to: '2025-09-30' },
      targetWbsIds: undefined,
      defaultPeriodUnit: 'month',
    })
  })

  it('対象月を指定すると、その月の月報だけを取得し、その月の初日〜末日を置き換える', async () => {
    await service.executeImport({ targetMonth: '2025-06', dryRun: false })

    const [filters] = geppoRepository.searchWorkEntries.mock.calls[0]
    expect((filters.dateFrom as Date | undefined)?.toISOString()).toBe('2025-06-01T00:00:00.000Z')
    expect((filters.dateTo as Date | undefined)?.toISOString()).toBe('2025-06-30T00:00:00.000Z')
    expect(workRecordImportService.plan).toHaveBeenCalledWith(
      expect.objectContaining({ period: { from: '2025-06-01', to: '2025-06-30' } })
    )
  })

  it('対象月を指定しなければ、全期間を取得し、置き換える期間は月単位で決めさせる', async () => {
    await service.executeImport({ dryRun: false })

    expect(geppoRepository.searchWorkEntries.mock.calls[0][0]).toEqual({})
    expect(workRecordImportService.plan).toHaveBeenCalledWith(
      expect.objectContaining({ period: undefined, defaultPeriodUnit: 'month' })
    )
  })

  it('対象の WBS（名前で指定）を、WBS のIDにして渡す', async () => {
    await service.executeImport({ targetMonth: '2025-09', targetProjectNames: ['PROJ-B', 'NO-SUCH-WBS'], dryRun: false })

    expect(workRecordImportService.plan).toHaveBeenCalledWith(expect.objectContaining({ targetWbsIds: [20] }))
  })

  it('取り込みの結果を、ジョブに記録する件数にして返す', async () => {
    const result = await service.executeImport({ targetMonth: '2025-09', dryRun: false })

    expect(workRecordImportService.execute).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({
      totalGeppoRecords: 1,
      totalWorkRecords: 2,
      successCount: 2,
      errorCount: 0,
      skippedCount: 4,
      createdCount: 2,
      updatedCount: 0,
      deletedCount: 3,
      errors: [],
    })
  })

  it('ドライランでは、書き込まずに、登録する件数を返す', async () => {
    const result = await service.executeImport({ targetMonth: '2025-09', dryRun: true })

    expect(workRecordImportService.execute).not.toHaveBeenCalled()
    expect(result).toMatchObject({ createdCount: 2, deletedCount: 0, totalWorkRecords: 2 })
    expect(result.importedRecords).toEqual([
      { memberId: 'u1', date: new Date('2025-09-01T00:00:00.000Z'), hoursWorked: 8 },
      { memberId: 'u1', date: new Date('2025-09-02T00:00:00.000Z'), hoursWorked: 6 },
    ])
  })

  it('存在しない日（30日までの月の31日）の作業時間は、エラーとして数え、取り込みは続ける', async () => {
    geppoRows = [makeGeppo({ GEPPO_YYYYMM: '202511', day30: 4, day31: 5 })]

    const result = await service.executeImport({ targetMonth: '2025-11', dryRun: false })

    expect(result.errorCount).toBe(1)
    expect(result.errors[0].message).toContain('存在しない日（31日）')
    expect(workRecordImportService.execute).toHaveBeenCalledTimes(1)
  })

  it('取り込めない計画（利用者が対応づかない など）は、理由を示して中止する', async () => {
    workRecordImportService.plan.mockResolvedValue(
      makePlan({ canExecute: false, blockReason: '利用者が対応づかない行があります（member-9）' })
    )

    await expect(service.executeImport({ targetMonth: '2025-09', dryRun: false })).rejects.toThrow(
      '利用者が対応づかない行があります（member-9）'
    )
    expect(workRecordImportService.execute).not.toHaveBeenCalled()
  })

  it('月報のデータがなければ、中止する', async () => {
    geppoRows = []

    await expect(service.executeImport({ targetMonth: '2025-08', dryRun: false })).rejects.toThrow(
      '対象月 2025-08 のGeppoデータが見つかりません'
    )
    expect(workRecordImportService.plan).not.toHaveBeenCalled()
  })

  it('月報の送信元がなければ、キーの対応表を使わずに取り込む', async () => {
    sourceRepository.findByBuiltinKey.mockResolvedValue(null)

    await service.executeImport({ targetMonth: '2025-09', dryRun: false })

    expect(workRecordImportService.plan).toHaveBeenCalledWith(expect.objectContaining({ sourceId: null }))
  })
})
