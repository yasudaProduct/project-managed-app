import { planUserKeyMigration } from '@/applications/geppo-import/user-key-migration';

const users = [
  { id: 'A0012', name: '山田 太郎', email: 'yamada@example.com' },
  { id: 'A0034', name: '佐藤 花子', email: 'sato.hanako@example.com' },
  { id: 'A0056', name: '佐藤 次郎', email: 'sato.jiro@example.com' },
];

/**
 * 月報の MEMBER_ID を「メールアドレスの前方一致」で利用者に対応づける規則をやめるにあたり、
 * この規則でだけ対応づいていた MEMBER_ID を、キーの対応表に登録する計画
 */
describe('planUserKeyMigration', () => {
  it('ユーザーIDと同じ MEMBER_ID は、登録しなくても対応づく', () => {
    const plan = planUserKeyMigration(['A0012'], users);

    expect(plan).toEqual({ matchedById: ['A0012'], toRegister: [], ambiguous: [], unmatched: [] });
  });

  it('メールアドレスの前方一致で1人に決まる MEMBER_ID は、対応表に登録する', () => {
    const plan = planUserKeyMigration(['yamada'], users);

    expect(plan.toRegister).toEqual([{ externalKey: 'yamada', userId: 'A0012', userName: '山田 太郎' }]);
  });

  it('前方一致で複数の人に当たる MEMBER_ID は、登録せず、候補を示す', () => {
    const plan = planUserKeyMigration(['sato'], users);

    expect(plan.toRegister).toEqual([]);
    expect(plan.ambiguous).toEqual([
      { externalKey: 'sato', candidates: [{ userId: 'A0034', userName: '佐藤 花子' }, { userId: 'A0056', userName: '佐藤 次郎' }] },
    ]);
  });

  it('どの利用者にも当たらない MEMBER_ID は、対応づかないものとして示す', () => {
    const plan = planUserKeyMigration(['nobody', ''], users);

    expect(plan.unmatched).toEqual(['nobody']);
  });

  it('同じ MEMBER_ID は1回だけ扱う', () => {
    const plan = planUserKeyMigration(['yamada', 'yamada', 'A0012', 'A0012'], users);

    expect(plan.matchedById).toEqual(['A0012']);
    expect(plan.toRegister).toHaveLength(1);
  });
});
