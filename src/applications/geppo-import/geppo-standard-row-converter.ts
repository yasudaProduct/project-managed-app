import type { Geppo } from '@/domains/geppo/types'
import type { GeppoImportError } from '@/domains/geppo-import/geppo-import-result'
import type { StandardRecord } from '@/types/external-import'

/**
 * GeppoのYYYYMM＋日から作業実績日（WorkRecord.date）用のDateを生成する。
 *
 * WorkRecord.date は Prisma の `@db.Date`（TZなしの暦日）に保存され、Prisma は
 * Date の **UTC** の暦日を書き込む。`new Date(year, month, day)` はローカルTZの
 * 0時を表すため、UTC+9(JST)等の環境で生成すると前日（例: 9/3→9/2）として
 * 保存され、ガントチャート上の実績日が1日ずれる原因になる。
 * 日付ポリシー（保存は常にUTC）に従い、`Date.UTC` でUTC 0時として構築する。
 */
export function createUtcDateFromYearMonthDay(yyyymm: string, day: number): Date {
  const year = parseInt(yyyymm.substring(0, 4))
  const month = parseInt(yyyymm.substring(4, 6)) - 1 // Dateは0ベース
  return new Date(Date.UTC(year, month, day))
}

/** YYYYMMの月の実日数（例: 202511 → 30） */
function getDaysInMonth(yyyymm: string): number {
  const year = parseInt(yyyymm.substring(0, 4), 10)
  const month = parseInt(yyyymm.substring(4, 6), 10)
  return new Date(Date.UTC(year, month, 0)).getUTCDate() // 翌月0日 = 当月末日
}

const toYmd = (yyyymm: string, day: number) => `${yyyymm.substring(0, 4)}-${yyyymm.substring(4, 6)}-${String(day).padStart(2, '0')}`

/**
 * 月報（Geppo）の行を、作業実績の標準形式の行に変換する。
 * 月報は「1人 × 1か月 × 1つの作業」が1行で、日ごとの作業時間を day01〜day31 の列に持つ（横持ち）。
 * これを「1人 × 1日 × 1つの作業」の行に展開する。
 *
 * - 作業時間のある日だけを行にする
 * - 月の実日数を超える日（30日までの月の31日など）は行にせず、エラーとして返す。
 *   Date.UTC は存在しない日を翌月へ繰り上げるため、そのまま日付にすると翌月1日の実績になり、
 *   その月の置き換えの範囲から外れて、取り込み直すたびに増える
 * - 行にできる日が1つもない月報の行は、その月の初日の0時間の行にする。
 *   0時間の行は登録されないが、その人と WBS が置き換えの対象に残り、
 *   実績を全日0時間に訂正した月の古い実績が消える
 */
export function convertGeppoToStandardRecords(geppoRecords: Geppo[]): { records: StandardRecord[]; errors: GeppoImportError[] } {
  const records: StandardRecord[] = []
  const errors: GeppoImportError[] = []

  geppoRecords.forEach((geppo, index) => {
    const rowNumber = index + 1
    const keys = { userKey: geppo.MEMBER_ID, projectKey: geppo.PROJECT_ID ?? '', taskKey: geppo.WBS_NO ?? '' }
    const daysInMonth = getDaysInMonth(geppo.GEPPO_YYYYMM)
    let hasRecord = false

    for (let day = 1; day <= 31; day++) {
      const dayField = `day${day.toString().padStart(2, '0')}` as keyof Geppo
      const hoursWorked = geppo[dayField] as number
      if (!(hoursWorked > 0)) continue

      if (day > daysInMonth) {
        errors.push({
          memberId: geppo.MEMBER_ID,
          projectId: geppo.PROJECT_ID,
          date: createUtcDateFromYearMonthDay(geppo.GEPPO_YYYYMM, daysInMonth),
          errorType: 'INVALID_DATA',
          message: `${geppo.GEPPO_YYYYMM}に存在しない日（${day}日）に作業時間${hoursWorked}hが入力されているためスキップしました`,
          originalData: geppo,
        })
        continue
      }
      records.push({ rowNumber, values: { ...keys, date: toYmd(geppo.GEPPO_YYYYMM, day), hours: String(hoursWorked) }, errors: [] })
      hasRecord = true
    }

    if (!hasRecord) {
      records.push({ rowNumber, values: { ...keys, date: toYmd(geppo.GEPPO_YYYYMM, 1), hours: '0' }, errors: [] })
    }
  })

  return { records, errors }
}
