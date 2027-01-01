/** 対応表に登録する対応（月報の MEMBER_ID → 利用者） */
export interface UserKeyRegistration {
  externalKey: string
  userId: string
  userName: string
}

export interface UserKeyMigrationPlan {
  /** ユーザーIDと同じ MEMBER_ID（登録しなくても対応づく） */
  matchedById: string[]
  /** 対応表に登録する MEMBER_ID */
  toRegister: UserKeyRegistration[]
  /** メールアドレスの前方一致で、複数の利用者に当たる MEMBER_ID（人が決める） */
  ambiguous: { externalKey: string; candidates: { userId: string; userName: string }[] }[]
  /** どの利用者にも当たらない MEMBER_ID */
  unmatched: string[]
}

/**
 * 月報の MEMBER_ID を「メールアドレスの前方一致」で利用者に対応づける規則をやめるための、移行の計画。
 * この規則でだけ対応づいていた MEMBER_ID のうち、1人に決まるものを、キーの対応表に登録する。
 */
export function planUserKeyMigration(
  memberIds: string[],
  users: { id: string; name: string; email: string }[]
): UserKeyMigrationPlan {
  const plan: UserKeyMigrationPlan = { matchedById: [], toRegister: [], ambiguous: [], unmatched: [] }
  const userIds = new Set(users.map((user) => user.id))

  for (const memberId of new Set(memberIds)) {
    if (memberId === '') continue
    if (userIds.has(memberId)) {
      plan.matchedById.push(memberId)
      continue
    }
    const candidates = users.filter((user) => user.email.startsWith(memberId))
    if (candidates.length === 1) {
      plan.toRegister.push({ externalKey: memberId, userId: candidates[0].id, userName: candidates[0].name })
    } else if (candidates.length > 1) {
      plan.ambiguous.push({ externalKey: memberId, candidates: candidates.map((user) => ({ userId: user.id, userName: user.name })) })
    } else {
      plan.unmatched.push(memberId)
    }
  }
  return plan
}
