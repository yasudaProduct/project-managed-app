import { NextRequest } from 'next/server'
import { z } from 'zod'
import { container } from '@/lib/inversify.config'
import { SYMBOL } from '@/types/symbol'
import { IImportJobApplicationService } from '@/applications/import-job/import-job-application-service'
import type { IWbsApplicationService } from '@/applications/wbs/wbs-application-service'
// 認証を戻すときに使う（下の POST のコメントを参照）
// import type { IImportSourceTokenService } from '@/applications/external-import/import-source-token-service'
// import { GEPPO_MYSQL_SOURCE_KEY } from '@/types/external-import'
import { createApiResponse, createApiError, createImportResponse } from '@/lib/api-response'

function formatJob(job: Awaited<ReturnType<IImportJobApplicationService['getJob']>>, wbsMap: Map<number, string>) {
  if (!job) return null
  return {
    id: job.id,
    type: job.type,
    status: job.status,
    progress: job.progress,
    totalRecords: job.totalRecords,
    processedRecords: job.processedRecords,
    successCount: job.successCount,
    errorCount: job.errorCount,
    createdAt: job.createdAt.toISOString(),
    startedAt: job.startedAt?.toISOString(),
    completedAt: job.completedAt?.toISOString(),
    targetMonth: job.targetMonth,
    wbsId: job.wbsId,
    wbsName: job.type === 'WBS'
      ? (job.wbsId ? (wbsMap.get(job.wbsId) ?? null) : null)
      : (job.targetProjectIds && job.targetProjectIds.length > 0
        ? job.targetProjectIds.join(',')
        : null),
    errorDetails: job.errorDetails,
    result: job.result,
  }
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const rawUserId = searchParams.get('userId')
    const statusFilter = searchParams.get('status')
    const userId = rawUserId && rawUserId.trim() !== '' && rawUserId !== 'null' && rawUserId !== 'undefined'
      ? rawUserId
      : null
    const importJobService = container.get<IImportJobApplicationService>(SYMBOL.IImportJobApplicationService)
    let jobs = [] as Awaited<ReturnType<IImportJobApplicationService['getAllJobs']>>

    if (statusFilter === 'PENDING') {
      jobs = await importJobService.getPendingJobs()
    } else if (statusFilter === 'RUNNING') {
      jobs = await importJobService.getRunningJobs()
    } else {
      jobs = userId
        ? await importJobService.getUserJobs(userId)
        : await importJobService.getAllJobs()
    }

    const wbsService = container.get<IWbsApplicationService>(SYMBOL.IWbsApplicationService)
    const wbsIdSet = new Set<number>()
    for (const job of jobs) {
      if (job.type === 'WBS' && job.wbsId) {
        wbsIdSet.add(job.wbsId)
      }
    }
    const wbsIdList = Array.from(wbsIdSet)
    const wbsMap = new Map<number, string>()
    if (wbsIdList.length > 0) {
      const results = await Promise.all(
        wbsIdList.map(async (id) => {
          const wbs = await wbsService.getWbsById(id)
          return [id, wbs?.name ?? ''] as const
        })
      )
      for (const [id, name] of results) {
        wbsMap.set(id, name)
      }
    }

    return createApiResponse(jobs.map(job => formatJob(job, wbsMap)))
  } catch (error) {
    console.error(error)
    return createApiError('インポートジョブの取得に失敗しました', 500)
  }
}

// - WBS は受け付けない（タスクの正はシステム。ExcelのWBSは画面でプレビューを確認してから取り込む）
// - createdBy は受け付けない（認証のない cron 等から任意のユーザーIDを指定させない。存在しないIDは外部キー違反になる）
const createImportJobSchema = z.object({
  type: z.literal('GEPPO', {
    message: 'type は GEPPO を指定してください（WBSは画面からインポートします）',
  }),
  wbsId: z.number().int().positive().optional(),
  targetMonth: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'targetMonth は YYYY-MM 形式で指定してください')
    .optional(),
  targetProjectIds: z.array(z.string()).optional(),
  options: z.record(z.string(), z.unknown()).optional(),
})

/**
 * POST /api/import-jobs - 月報のデータベースからの取り込みを実行する
 * 認証はしない（下のコメントを参照）。アプリをネットワークで保護すること
 */
export async function POST(request: NextRequest) {
  try {
    // 認証しない。このアプリは社内のネットワークでだけ使うため（2027-01 の判断）。
    // 送信元「月報（MySQL）」の API トークンでの認証を実装したが、使っていない。
    // この API は実績を置き換えるので、社外から届くようにする場合は、下のコメントと、
    // ファイルの先頭の import 2行のコメントを外して、認証を戻すこと
    // （テスト src/__tests__/app/api/import-jobs/route.test.ts と、インポート設定の一覧の「API トークン」の列も戻す）。
    //
    // const tokenService = container.get<IImportSourceTokenService>(SYMBOL.IImportSourceTokenService)
    // const source = await tokenService.authenticate(request.headers.get('Authorization'))
    // if (!source) return createApiError('認証に失敗しました', 401)
    // if (source.builtinKey !== GEPPO_MYSQL_SOURCE_KEY) {
    //   return createApiError('このトークンでは、月報のデータベースからの取り込みは実行できません（送信元「月報（MySQL）」のトークンを使ってください）', 403)
    // }

    const parsed = createImportJobSchema.safeParse(await request.json())
    if (!parsed.success) {
      return createApiError('リクエストが不正です', 400, parsed.error.flatten().fieldErrors)
    }

    const importJobService = container.get<IImportJobApplicationService>(SYMBOL.IImportJobApplicationService)

    const job = await importJobService.createJob({
      ...parsed.data,
      options: parsed.data.options ?? {},
    })

    return createImportResponse({
      id: job.id,
      type: job.type,
      status: job.status,
      createdAt: job.createdAt.toISOString(),
    }, undefined, 201)
  } catch (error) {
    console.error('Failed to create import job:', error)
    return createApiError('Failed to create import job', 500)
  }
}
