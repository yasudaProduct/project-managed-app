import React from "react";
import { createPortal } from "react-dom";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DataTable } from "@/components/data-table";
import "@testing-library/jest-dom";

// テスト用のモックカラム
const testColumns = [
  {
    accessorKey: "name",
    header: "名前",
  },
  {
    accessorKey: "email",
    header: "メールアドレス",
  },
];

const mockedUseRouter = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => mockedUseRouter(),
  usePathname: jest.fn().mockReturnValue("/some-route"),
}));

describe("DataTable", () => {
  it("データがある場合、テーブルの行と列が正しく表示されること", () => {
    const testData = [
      {
        id: "1",
        name: "山田太郎",
        email: "taro@example.com",
        link: "/projects/1",
      },
      {
        id: "2",
        name: "佐藤花子",
        email: "hanako@example.com",
        link: "/projects/2",
      },
    ];

    render(<DataTable columns={testColumns} data={testData} />);

    // ヘッダーが表示されていることを確認
    expect(screen.getByText("名前")).toBeInTheDocument();
    expect(screen.getByText("メールアドレス")).toBeInTheDocument();

    // データが表示されていることを確認
    expect(screen.getByText("山田太郎")).toBeInTheDocument();
    expect(screen.getByText("taro@example.com")).toBeInTheDocument();
    expect(screen.getByText("佐藤花子")).toBeInTheDocument();
    expect(screen.getByText("hanako@example.com")).toBeInTheDocument();
  });

  it("データがない場合、「結果がありません。」と表示されること", () => {
    render(<DataTable columns={testColumns} data={[]} />);

    // 「結果がありません。」というテキストが表示されていることを確認
    expect(screen.getByText("結果がありません。")).toBeInTheDocument();
  });

  describe("行クリックによる遷移", () => {
    const push = jest.fn();
    const testData = [
      { name: "山田太郎", email: "taro@example.com", link: "/projects/1" },
    ];

    beforeEach(() => {
      push.mockClear();
      mockedUseRouter.mockReturnValue({ push });
    });

    it("行のセルをクリックした場合、リンク先へ遷移すること", async () => {
      render(<DataTable columns={testColumns} data={testData} />);

      await userEvent.click(screen.getByText("山田太郎"));

      expect(push).toHaveBeenCalledWith("/projects/1");
    });

    it("行内からポータルで表示した要素をクリックした場合、遷移しないこと", async () => {
      // メニューやダイアログは DOM 上は行の外にあるが、React のイベントは行まで伝播する
      const columns = [
        ...testColumns,
        {
          id: "actions",
          cell: () =>
            createPortal(<div role="menuitem">編集</div>, document.body),
        },
      ];
      render(<DataTable columns={columns} data={testData} />);

      await userEvent.click(screen.getByRole("menuitem", { name: "編集" }));

      expect(push).not.toHaveBeenCalled();
    });
  });
});
