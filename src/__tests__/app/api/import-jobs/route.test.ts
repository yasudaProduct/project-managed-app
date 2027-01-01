/**
 * @jest-environment node
 */

jest.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({
      json: async () => body,
      status: init?.status ?? 200,
    }),
  },
}))

jest.mock('@/lib/inversify.config', () => ({
  container: {
    get: jest.fn(),
  },
}))

import type { NextRequest } from 'next/server'
import { POST } from '@/app/api/import-jobs/route'
import { container } from '@/lib/inversify.config'
import { ImportJob } from '@/domains/import-job/import-job'
import { SYMBOL } from '@/types/symbol'

/**
 * POST /api/import-jobs は画面以外（cron など）から月報のインポートジョブを作成する入口。
 * WBSのジョブや、外部キー違反になる createdBy を受け付けないことを検証する。
 */
describe('POST /api/import-jobs', () => {
  const mockImportJobService = {
    createJob: jest.fn(),
  }

  // この API は認証しない（このアプリは社内のネットワークでだけ使うため。2027-01 の判断）。
  // 認証を戻すときは、route.ts のコメントと一緒に、下のコメントアウトしたモックとテストを戻す。
  // const mockTokenService = {
  //   authenticate: jest.fn(),
  // }
  // const geppoSource = { id: 4, name: '月報（MySQL）', description: null, builtinKey: 'GEPPO_MYSQL' }

  const makeRequest = (body: unknown, authorization: string | null = null) =>
    ({
      json: async () => body,
      headers: { get: (name: string) => (name.toLowerCase() === 'authorization' ? authorization : null) },
    }) as unknown as NextRequest

  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    ;(container.get as jest.Mock).mockReset()
    // 取り込みのジョブのサービスだけを返す。トークンのサービスを取りに来たら、テストを失敗させる
    ;(container.get as jest.Mock).mockImplementation((symbol: symbol) => {
      if (symbol !== SYMBOL.IImportJobApplicationService) throw new Error('この API は、トークンを確かめない')
      return mockImportJobService
    })
    // ;(container.get as jest.Mock).mockImplementation((symbol: symbol) =>
    //   symbol === SYMBOL.IImportSourceTokenService ? mockTokenService : mockImportJobService
    // )
    // mockTokenService.authenticate.mockReset()
    // mockTokenService.authenticate.mockImplementation(async (header: string | null) =>
    //   header === 'Bearer pmi_geppo' ? geppoSource : header === 'Bearer pmi_other' ? { id: 7, name: '勤怠システム', description: null, builtinKey: null } : null
    // )
    mockImportJobService.createJob.mockReset()
    mockImportJobService.createJob.mockImplementation(async (options) =>
      Object.assign(ImportJob.create(options), { id: 'job-1' })
    )
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('body の createdBy は無視し、作成者なしでジョブを作成する（存在しないユーザーIDでの外部キー違反を防ぐ）', async () => {
    const response = await POST(makeRequest({ type: 'GEPPO', targetMonth: '2026-09', createdBy: 'system' }))
    const body = await response.json()

    expect(response.status).toBe(201)
    expect(body.success).toBe(true)
    expect(body.data.id).toBe('job-1')
    expect(mockImportJobService.createJob).toHaveBeenCalledTimes(1)
    const [options] = mockImportJobService.createJob.mock.calls[0]
    expect(options.createdBy).toBeUndefined()
    expect(options).toEqual(expect.objectContaining({ type: 'GEPPO', targetMonth: '2026-09' }))
  })

  it.each([null, 'Bearer pmi_anything'])(
    'Authorization ヘッダーがなくても、何が入っていても（%s）、ジョブを作成する（社内でだけ使うため、認証しない）',
    async (authorization) => {
      const response = await POST(makeRequest({ type: 'GEPPO', targetMonth: '2026-09' }, authorization))

      expect(response.status).toBe(201)
      expect(mockImportJobService.createJob).toHaveBeenCalledTimes(1)
    }
  )

  // 認証していたときのテスト。認証を戻すときに、上のテストと入れ替える
  // it.each([null, 'Bearer pmi_wrong'])('トークンがない・誤っている（%s）ときは 401 を返し、ジョブを作成しない', async (authorization) => {
  //   const response = await POST(makeRequest({ type: 'GEPPO', targetMonth: '2026-09' }, authorization))
  //
  //   expect(response.status).toBe(401)
  //   expect(mockImportJobService.createJob).not.toHaveBeenCalled()
  // })
  //
  // it('月報（MySQL）以外の送信元のトークンでは 403 を返し、ジョブを作成しない', async () => {
  //   const response = await POST(makeRequest({ type: 'GEPPO', targetMonth: '2026-09' }, 'Bearer pmi_other'))
  //
  //   expect(response.status).toBe(403)
  //   expect(mockImportJobService.createJob).not.toHaveBeenCalled()
  // })

  it('type=WBS は 400 を返し、ジョブを作成しない（WBSは画面でプレビューを確認してから取り込む）', async () => {
    const response = await POST(
      makeRequest({ type: 'WBS', wbsId: 3, options: { syncMode: 'diff', confirmedDeletedTaskNos: [] } })
    )
    const body = await response.json()

    expect(response.status).toBe(400)
    expect(body.success).toBe(false)
    expect(mockImportJobService.createJob).not.toHaveBeenCalled()
  })

  it('wbsId が正の整数でない場合は 400 を返す', async () => {
    const response = await POST(makeRequest({ type: 'GEPPO', wbsId: '3' }))

    expect(response.status).toBe(400)
    expect(mockImportJobService.createJob).not.toHaveBeenCalled()
  })

  it.each(['2026-9', '2026-13', '202609', 'last month'])(
    'targetMonth が YYYY-MM 形式でない場合（%s）は 400 を返す',
    async (targetMonth) => {
      const response = await POST(makeRequest({ type: 'GEPPO', targetMonth }))

      expect(response.status).toBe(400)
      expect(mockImportJobService.createJob).not.toHaveBeenCalled()
    }
  )

  it('type が不正な場合は 400 を返す', async () => {
    const response = await POST(makeRequest({ type: 'UNKNOWN' }))

    expect(response.status).toBe(400)
    expect(mockImportJobService.createJob).not.toHaveBeenCalled()
  })
})
