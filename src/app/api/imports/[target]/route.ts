import { NextRequest } from 'next/server'
import { z } from 'zod'
import { container } from '@/lib/inversify.config'
import { SYMBOL } from '@/types/symbol'
import type { IExternalImportApplicationService } from '@/applications/external-import/external-import-application-service'
import type { IImportSourceTokenService } from '@/applications/external-import/import-source-token-service'
import { createApiResponse, createApiError } from '@/lib/api-response'
import type { ImportPreviewDto, ImportTarget } from '@/types/external-import'

/** URL の対象の名前 */
const TARGET_BY_SLUG: Record<string, ImportTarget> = {
  schedule: 'SCHEDULE',
  'work-record': 'WORK_RECORD',
}

/** 受け取るファイルの大きさの上限（バイト）。画面からの取り込みと同じ */
const MAX_BYTES = 10 * 1024 * 1024

/** 実在する日付の YYYY-MM-DD */
const ymdSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`)
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  })

const querySchema = z
  .object({
    from: ymdSchema,
    to: ymdSchema,
    dryRun: z.enum(['true', 'false']).optional(),
    fileName: z.string().trim().min(1).max(255).optional(),
  })
  .refine(({ from, to }) => from <= to)

/** 応答に含める、取り込みの計画の要約 */
function summarize(preview: ImportPreviewDto) {
  return {
    period: preview.period,
    totalRows: preview.totalRows,
    importCount: preview.importCount,
    deleteCount: preview.deleteCount,
    outOfPeriodCount: preview.outOfPeriodCount,
    unmatchedUsers: preview.unmatchedUsers,
    errorCount: preview.errorCount,
    errors: preview.errors,
    ...(preview.workRecord
      ? {
        targetWbsNames: preview.workRecord.targetWbsNames,
        unmatchedProjects: preview.workRecord.unmatchedProjects,
        unmatchedTasks: preview.workRecord.unmatchedTasks,
        zeroHourRowCount: preview.workRecord.zeroHourRowCount,
      }
      : {}),
  }
}

/**
 * POST /api/imports/{target} - 外部システムが出力したファイルを受け取って取り込む
 *
 * - target: schedule（スケジュール）／ work-record（作業実績）
 * - Authorization: Bearer <送信元の API トークン>。トークンの送信元のマッピングでファイルを読む
 * - 本文: ファイルの内容そのもの（CSV / TSV）
 * - クエリ: from / to（取り込み範囲の期間。YYYY-MM-DD。必須）、dryRun（true なら検証だけ）、fileName（記録に残す名前）
 *
 * 検証に通ればそのまま取り込む（202）。通らなければ何も書き込まない（422）。
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ target: string }> }) {
  try {
    const tokenService = container.get<IImportSourceTokenService>(SYMBOL.IImportSourceTokenService)
    const source = await tokenService.authenticate(request.headers.get('Authorization'))
    if (!source) return createApiError('認証に失敗しました', 401)

    const target = TARGET_BY_SLUG[(await params).target]
    if (!target) return createApiError('対象が見つかりません（schedule または work-record を指定してください）', 404)

    const { searchParams } = new URL(request.url)
    const parsed = querySchema.safeParse(Object.fromEntries(searchParams))
    if (!parsed.success) {
      return createApiError('from と to に、取り込み範囲の期間を YYYY-MM-DD で指定してください（from ≦ to）。dryRun は true か false です', 400)
    }

    const tooLarge = () => createApiError(`ファイルが大きすぎます（上限 ${MAX_BYTES / 1024 / 1024}MB）`, 413)
    if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BYTES) return tooLarge()
    const content = new Uint8Array(await request.arrayBuffer())
    if (content.byteLength > MAX_BYTES) return tooLarge()

    const { from, to, dryRun, fileName } = parsed.data
    const service = container.get<IExternalImportApplicationService>(SYMBOL.IExternalImportApplicationService)
    const result = await service.submit({
      target,
      sourceId: source.id,
      fileName: fileName ?? 'upload.csv',
      content,
      period: { from, to },
      dryRun: dryRun === 'true',
    })

    if (result.status === 'rejected') {
      return createApiError(result.reason, 422, result.preview ? summarize(result.preview) : undefined)
    }
    if (result.status === 'validated') {
      return createApiResponse({ dryRun: true, summary: summarize(result.preview) }, '検証に通りました（何も書き込んでいません）')
    }
    return createApiResponse(
      { jobId: result.jobId, status: 'PENDING', summary: summarize(result.preview) },
      '取り込みを受け付けました。結果は GET /api/import-jobs/{jobId} で確認できます',
      202
    )
  } catch (error) {
    console.error('ファイルの取り込みの受け付けに失敗しました:', error)
    return createApiError('ファイルの取り込みの受け付けに失敗しました', 500)
  }
}
