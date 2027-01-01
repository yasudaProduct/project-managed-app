/**
 * 月報（Geppo）の MEMBER_ID を、キーの対応表に移す。
 *
 * これまで月報の取り込みは、MEMBER_ID を「ユーザーIDと同じ」または「メールアドレスの前方に一致する」
 * 利用者に対応づけていた。メールアドレスの前方一致はやめ、キーの対応表（インポート設定 → 月報（MySQL）
 * → キーの対応表）に置き換えた。このスクリプトは、前方一致でだけ対応づいていた MEMBER_ID のうち、
 * 1人に決まるものを対応表に登録する。すでに対応表にある MEMBER_ID は変えない。
 *
 *   npm run geppo:migrate-user-keys            … 登録する内容を表示するだけ（何も書き込まない）
 *   npm run geppo:migrate-user-keys -- --apply … 対応表に登録する
 *
 * 月報のデータベース（GEPPO_DATABASE_URL）と、当システムのデータベース（DATABASE_URL）に接続する。
 */
import { PrismaClient } from '@prisma/client'
import { geppoPrisma } from '../src/lib/prisma/geppo'
import { planUserKeyMigration } from '../src/applications/geppo-import/user-key-migration'
import { GEPPO_MYSQL_SOURCE_KEY } from '../src/domains/external-import/import-source'

async function main() {
  const shouldApply = process.argv.includes('--apply')
  const prisma = new PrismaClient()

  try {
    const source = await prisma.importSource.findUnique({ where: { builtinKey: GEPPO_MYSQL_SOURCE_KEY } })
    if (!source) {
      throw new Error('月報の送信元が登録されていません。先にマイグレーション（npx prisma migrate deploy）を実行してください。')
    }

    const members = await geppoPrisma.geppo.findMany({ distinct: ['MEMBER_ID'], select: { MEMBER_ID: true } })
    const users = await prisma.users.findMany({ select: { id: true, name: true, email: true } })
    const registered = await prisma.externalKeyMapping.findMany({ where: { sourceId: source.id, kind: 'USER' } })
    const registeredKeys = new Set(registered.map((mapping) => mapping.externalKey))

    const plan = planUserKeyMigration(
      members.map((member) => member.MEMBER_ID).filter((memberId) => !registeredKeys.has(memberId)),
      users
    )

    console.log(`月報の MEMBER_ID: ${members.length} 件（対応表に登録済み: ${registeredKeys.size} 件）`)
    console.log(`ユーザーIDと同じ（登録は不要）: ${plan.matchedById.length} 件`)

    console.log(`\n対応表に登録する: ${plan.toRegister.length} 件`)
    for (const item of plan.toRegister) console.log(`  ${item.externalKey} → ${item.userName}（${item.userId}）`)

    console.log(`\n複数の利用者に当たるため登録しない（画面で対応づけてください）: ${plan.ambiguous.length} 件`)
    for (const item of plan.ambiguous) {
      console.log(`  ${item.externalKey} → ${item.candidates.map((candidate) => `${candidate.userName}（${candidate.userId}）`).join(' / ')}`)
    }

    console.log(`\nどの利用者にも当たらない（これまでも取り込めていない）: ${plan.unmatched.length} 件`)
    for (const memberId of plan.unmatched) console.log(`  ${memberId}`)

    if (!shouldApply) {
      console.log('\n何も書き込んでいません。登録するには --apply を付けて実行してください。')
      return
    }

    await prisma.externalKeyMapping.createMany({
      data: plan.toRegister.map((item) => ({ sourceId: source.id, kind: 'USER' as const, externalKey: item.externalKey, internalId: item.userId })),
      skipDuplicates: true,
    })
    console.log(`\n${plan.toRegister.length} 件を対応表に登録しました。`)
  } finally {
    await prisma.$disconnect()
    await geppoPrisma.$disconnect()
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
