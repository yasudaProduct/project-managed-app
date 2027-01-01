import { planChangeReasonFormSchema } from '@/features/plan-change/schemas';

describe('planChangeReasonFormSchema', () => {
  it.each(['REPLAN', 'CORRECTION'])('%s は、承認が未設定でも null として受け付ける', (category) => {
    const result = planChangeReasonFormSchema.safeParse({ category, description: '説明' });

    expect(result.data).toEqual({ category, approval: null, description: '説明' });
  });

  it('区分が未選択なら、区分の選択を求める', () => {
    const result = planChangeReasonFormSchema.safeParse({ category: '', description: '説明' });

    expect(result.error?.issues.map(({ message }) => message)).toEqual(['区分を選択してください']);
  });
});
