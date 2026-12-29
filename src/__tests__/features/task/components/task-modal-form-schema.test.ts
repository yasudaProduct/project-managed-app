import { formSchema } from "@/features/task/components/task-modal";

// モーダルが読み込むサーバーアクション（DIコンテナとPrismaを読み込む）は、スキーマの検証に不要なのでモックする
jest.mock("@/features/task/actions/wbs-task-actions", () => ({
  createTask: jest.fn(),
  updateTask: jest.fn(),
}));
jest.mock("@/features/assignee/actions/assignee-actions", () => ({ getWbsAssignees: jest.fn() }));
jest.mock("@/features/phase/actions/wbs-phase-actions", () => ({ getWbsPhases: jest.fn() }));
jest.mock("@/features/plan-change/actions/plan-change-actions", () => ({ isPlanChangeRequired: jest.fn() }));
jest.mock("@/hooks/use-toast", () => ({ toast: jest.fn() }));

/** 基準以外は有効な入力（基準の欄だけを変えて検証する） */
const validBase = {
  name: "機能A作成",
  assigneeId: "1",
  yoteiStartDate: "2025/05/01",
  yoteiEndDate: "2025/05/31",
  yoteiKosu: 10,
  status: "NOT_STARTED" as const,
  phaseId: 1,
  kijunStartDate: "",
  kijunEndDate: "",
  kijunKosu: undefined as number | undefined,
};

const kijunErrors = (input: typeof validBase) => {
  const result = formSchema.safeParse(input);
  if (result.success) return [];
  return result.error.issues
    .filter((i) => String(i.path[0]).startsWith("kijun"))
    .map((i) => ({ path: String(i.path[0]), message: i.message }));
};

describe("タスクモーダルの基準の入力チェック", () => {
  it("基準を3つとも空にできる（基準を指定しない）", () => {
    expect(formSchema.safeParse(validBase).success).toBe(true);
  });

  it("基準を3つとも入力できる", () => {
    const result = formSchema.safeParse({
      ...validBase,
      kijunStartDate: "2025/05/01",
      kijunEndDate: "2025/05/20",
      kijunKosu: 8,
    });
    expect(result.success).toBe(true);
  });

  it("基準工数 0 も入力済みとして扱う", () => {
    const result = formSchema.safeParse({
      ...validBase,
      kijunStartDate: "2025/05/01",
      kijunEndDate: "2025/05/01",
      kijunKosu: 0,
    });
    expect(result.success).toBe(true);
  });

  it("基準の一部だけの入力はエラーにする", () => {
    expect(kijunErrors({ ...validBase, kijunKosu: 8 })).toEqual([
      {
        path: "kijunStartDate",
        message: "基準は開始日・終了日・工数をすべて入力するか、すべて空にしてください。",
      },
    ]);
  });

  it("基準終了日が基準開始日より前ならエラーにする", () => {
    expect(
      kijunErrors({
        ...validBase,
        kijunStartDate: "2025/05/20",
        kijunEndDate: "2025/05/01",
        kijunKosu: 8,
      })
    ).toEqual([
      {
        path: "kijunEndDate",
        message: "基準終了日は基準開始日以降の日付を入力してください。",
      },
    ]);
  });

  it("基準工数が負ならエラーにする", () => {
    expect(
      kijunErrors({
        ...validBase,
        kijunStartDate: "2025/05/01",
        kijunEndDate: "2025/05/20",
        kijunKosu: -1,
      })
    ).toEqual([
      { path: "kijunKosu", message: "基準工数は0以上の数値を入力してください。" },
    ]);
  });
});
