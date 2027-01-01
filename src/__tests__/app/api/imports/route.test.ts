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
import { POST } from '@/app/api/imports/[target]/route'
import { container } from '@/lib/inversify.config'
import { SYMBOL } from '@/types/symbol'

/**
 * POST /api/imports/{target} は、外部システムが出力したファイルを受け取って取り込む入口。
 * 送信元のトークンで認証し、検証に通ればそのまま取り込む。通らなければ何も書き込まない。
 */
describe('POST /api/imports/{target}', () => {
  const source = { id: 7, name: '勤怠システム', description: null, builtinKey: null }
  const preview = { totalRows: 3, importCount: 3, deleteCount: 2, canExecute: true, blockReason: null, period: { from: '2027-01-01', to: '2027-01-31' } }
  const mockTokenService = { authenticate: jest.fn() }
  const mockImportService = { submit: jest.fn() }
  const content = new TextEncoder().encode('userKey,date\nA0012,2027-01-06\n')

  const makeRequest = (query: string, options: { authorization?: string | null; body?: Uint8Array; contentLength?: string } = {}) => {
    const { authorization = 'Bearer pmi_ok', body = content, contentLength } = options
    const headers: Record<string, string | null> = { authorization, 'content-length': contentLength ?? String(body.byteLength) }
    return {
      url: `http://localhost/api/imports/work-record${query}`,
      headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
      arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength),
    } as unknown as NextRequest
  }
  const call = (query: string, options?: Parameters<typeof makeRequest>[1], target = 'work-record') =>
    POST(makeRequest(query, options), { params: Promise.resolve({ target }) })
  const PERIOD = '?from=2027-01-01&to=2027-01-31'

  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    ;(container.get as jest.Mock).mockReset()
    ;(container.get as jest.Mock).mockImplementation((symbol: symbol) =>
      symbol === SYMBOL.IImportSourceTokenService ? mockTokenService : mockImportService
    )
    mockTokenService.authenticate.mockReset()
    mockTokenService.authenticate.mockImplementation(async (header: string | null) => (header === 'Bearer pmi_ok' ? source : null))
    mockImportService.submit.mockReset()
    mockImportService.submit.mockResolvedValue({ status: 'accepted', jobId: 'job-1', preview })
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('検証に通れば 202 を返し、トークンの送信元のマッピングで、指定の期間を取り込む', async () => {
    const response = await call(`${PERIOD}&fileName=work-202701.csv`)
    const body = await response.json()

    expect(response.status).toBe(202)
    expect(mockImportService.submit).toHaveBeenCalledWith({
      target: 'WORK_RECORD',
      sourceId: 7,
      fileName: 'work-202701.csv',
      content,
      period: { from: '2027-01-01', to: '2027-01-31' },
      dryRun: false,
    })
    expect(body).toMatchObject({ success: true, data: { jobId: 'job-1', status: 'PENDING', summary: { importCount: 3, deleteCount: 2 } } })
  })

  it('対象は URL で決まる（schedule はスケジュール）。ファイル名を省くと、既定の名前にする', async () => {
    await call(PERIOD, undefined, 'schedule')

    expect(mockImportService.submit).toHaveBeenCalledWith(expect.objectContaining({ target: 'SCHEDULE', fileName: 'upload.csv' }))
  })

  it('dryRun=true なら 200 を返し、検証の結果だけを返す', async () => {
    mockImportService.submit.mockResolvedValue({ status: 'validated', preview })

    const response = await call(`${PERIOD}&dryRun=true`)
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(mockImportService.submit).toHaveBeenCalledWith(expect.objectContaining({ dryRun: true }))
    expect(body.data).toMatchObject({ dryRun: true, summary: { importCount: 3 } })
    expect(body.data.jobId).toBeUndefined()
  })

  it('検証に通らなければ 422 を返し、理由と内訳を返す', async () => {
    const blocked = { ...preview, canExecute: false, blockReason: '利用者が対応づかない行があります（X-999）', unmatchedUsers: [{ key: 'X-999', rowCount: 1 }] }
    mockImportService.submit.mockResolvedValue({ status: 'rejected', reason: blocked.blockReason, preview: blocked })

    const response = await call(PERIOD)
    const body = await response.json()

    expect(response.status).toBe(422)
    expect(body).toMatchObject({ success: false, error: '利用者が対応づかない行があります（X-999）', errors: { unmatchedUsers: [{ key: 'X-999', rowCount: 1 }] } })
  })

  it.each([null, 'Bearer pmi_wrong'])('トークンがない・誤っている（%s）ときは 401 を返し、ファイルを読まない', async (authorization) => {
    const response = await call(PERIOD, { authorization })

    expect(response.status).toBe(401)
    expect(mockImportService.submit).not.toHaveBeenCalled()
  })

  it('知らない対象は 404 を返す', async () => {
    const response = await call(PERIOD, undefined, 'wbs')

    expect(response.status).toBe(404)
    expect(mockImportService.submit).not.toHaveBeenCalled()
  })

  it.each(['', '?from=2027-01-01', '?from=2027/01/01&to=2027/01/31', '?from=2027-02-30&to=2027-03-01', '?from=2027-02-01&to=2027-01-31', `${PERIOD}&dryRun=yes`])(
    '期間や dryRun の指定が正しくない（%s）ときは 400 を返す',
    async (query) => {
      const response = await call(query)

      expect(response.status).toBe(400)
      expect(mockImportService.submit).not.toHaveBeenCalled()
    }
  )

  it('大きすぎるファイルは、読む前に 413 を返す', async () => {
    const response = await call(PERIOD, { contentLength: String(10 * 1024 * 1024 + 1) })

    expect(response.status).toBe(413)
    expect(mockImportService.submit).not.toHaveBeenCalled()
  })

  it('予期しない障害は 500 を返し、内部の情報を返さない', async () => {
    mockImportService.submit.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.5:5432'))

    const response = await call(PERIOD)
    const body = await response.json()

    expect(response.status).toBe(500)
    expect(JSON.stringify(body)).not.toContain('ECONNREFUSED')
  })
})
