import { injectable, inject } from 'inversify'
import { SYMBOL } from '@/types/symbol'
import { GeppoImportOptions, GeppoImportResult } from '@/domains/geppo-import/geppo-import-result'
import type { IGeppoRepository } from '@/applications/geppo/igeppo-repository'
import type { IImportSourceRepository } from '@/applications/external-import/iimport-source-repository'
import type { IWorkRecordImportService } from '@/applications/external-import/work-record-import-service'
import type { IWbsRepository } from '@/applications/wbs/iwbs-repository'
import { ImportRuleError } from '@/domains/external-import/import-rule-error'
import { GEPPO_MYSQL_SOURCE_KEY } from '@/domains/external-import/import-source'
import { Geppo, GeppoSearchFilters } from '@/domains/geppo/types'
import type { ImportPeriod } from '@/types/external-import'
import { utcDateFromYmd } from '@/utils/date-util'
import { convertGeppoToStandardRecords } from './geppo-standard-row-converter'

export { createUtcDateFromYearMonthDay } from './geppo-standard-row-converter'

export interface IGeppoImportApplicationService {
  executeImport(options: GeppoImportOptions): Promise<GeppoImportResult>
}

/**
 * 月報（Geppo）のデータベースからの取り込み。
 * 月報の行を取得し、作業実績の標準形式に変換して、共通の取り込み本体（WorkRecordImportService）に渡す。
 * WBS・利用者・タスクの対応づけと、範囲の置き換えは、共通の取り込み本体が行う。
 */
@injectable()
export class GeppoImportApplicationService implements IGeppoImportApplicationService {
  constructor(
    @inject(SYMBOL.IGeppoRepository) private geppoRepository: IGeppoRepository,
    @inject(SYMBOL.IWorkRecordImportService) private workRecordImportService: IWorkRecordImportService,
    @inject(SYMBOL.IImportSourceRepository) private sourceRepository: IImportSourceRepository,
    @inject(SYMBOL.IWbsRepository) private wbsRepository: IWbsRepository
  ) { }

  /**
   * 1. 月報の行を取得する（対象月を指定しなければ全期間）
   * 2. 標準形式の行に変換する（日ごとに展開する）
   * 3. 取り込みの計画を立てる。取り込めなければ（利用者が対応づかない など）中止する
   * 4. ドライランでなければ、範囲（期間 × 月報に載っている人 × 月報に載っている WBS）を置き換える
   */
  async executeImport(options: GeppoImportOptions): Promise<GeppoImportResult> {
    const geppoRecords = await this.getGeppoRecords(options.targetMonth)
    if (geppoRecords.length === 0) {
      const periodDescription = options.targetMonth ? `対象月 ${options.targetMonth} ` : '指定期間'
      throw new ImportRuleError(`${periodDescription}のGeppoデータが見つかりません`)
    }

    const { records, errors } = convertGeppoToStandardRecords(geppoRecords)
    const source = await this.sourceRepository.findByBuiltinKey(GEPPO_MYSQL_SOURCE_KEY)
    const plan = await this.workRecordImportService.plan({
      records,
      sourceId: source?.id ?? null,
      usersMode: 'IN_FILE',
      // 月報は月単位のデータなので、月単位で置き換える
      period: options.targetMonth ? this.monthPeriod(options.targetMonth) : undefined,
      defaultPeriodUnit: 'month',
      targetWbsIds: await this.findTargetWbsIds(options.targetProjectNames),
    })
    if (!plan.summary.canExecute) {
      throw new ImportRuleError(plan.summary.blockReason ?? '取り込めません')
    }

    const counts = {
      totalGeppoRecords: geppoRecords.length,
      totalWorkRecords: plan.workRecords.length,
      successCount: plan.workRecords.length,
      errorCount: errors.length,
      // WBS に対応しないため取り込まなかった行（日ごとに展開したあとの行数）
      skippedCount: plan.summary.workRecord?.unmatchedProjectRowCount ?? 0,
      updatedCount: 0,
      errors,
    }

    if (options.dryRun) {
      return {
        ...counts,
        createdCount: plan.workRecords.length,
        deletedCount: 0,
        importedRecords: plan.workRecords.map((workRecord) => ({
          memberId: workRecord.userId,
          date: workRecord.date,
          hoursWorked: workRecord.hours,
        })),
      }
    }

    const { createdCount, deletedCount } = await this.workRecordImportService.execute(plan)
    return { ...counts, createdCount, deletedCount, importedRecords: [] }
  }

  private async getGeppoRecords(targetMonth?: string): Promise<Geppo[]> {
    const filters: GeppoSearchFilters = {}
    if (targetMonth) {
      // 月末はUTCで算出する（"-31" の連結は6月等で Invalid Date になる）
      const [year, month] = targetMonth.split('-').map((value) => parseInt(value, 10))
      filters.dateFrom = utcDateFromYmd(year, month, 1)
      filters.dateTo = new Date(Date.UTC(year, month, 0)) // 当月末日（翌月0日）
    }
    // 対象月を指定しなければ、全期間を対象にする（絞り込みなし）

    const result = await this.geppoRepository.searchWorkEntries(filters, { page: 1, limit: 10000 })
    return result.geppos
  }

  /** YYYY-MM の月の、初日〜末日 */
  private monthPeriod(targetMonth: string): ImportPeriod {
    const [year, month] = targetMonth.split('-').map((value) => parseInt(value, 10))
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
    const yearMonth = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`
    return { from: `${yearMonth}-01`, to: `${yearMonth}-${String(lastDay).padStart(2, '0')}` }
  }

  /** 対象の WBS（名前で指定）のID。指定がなければ undefined（絞らない） */
  private async findTargetWbsIds(targetProjectNames?: string[]): Promise<number[] | undefined> {
    if (!targetProjectNames || targetProjectNames.length === 0) return undefined
    const names = new Set(targetProjectNames)
    const wbsList = await this.wbsRepository.findAll()
    return wbsList.filter((wbs) => wbs.id !== undefined && names.has(wbs.name)).map((wbs) => wbs.id as number)
  }
}
