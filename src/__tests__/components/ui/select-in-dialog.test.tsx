import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

// jsdom に無い API（Radix が要求）をスタブ
beforeAll(() => {
  Element.prototype.scrollIntoView = jest.fn();
  Element.prototype.hasPointerCapture = jest.fn().mockReturnValue(false);
  Element.prototype.releasePointerCapture = jest.fn();
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

/** ダイアログの中の選択欄を、キーボードで開いた状態にする */
const openSelectByKeyboard = async () => {
  const user = userEvent.setup();
  render(
    <Dialog defaultOpen>
      <DialogContent>
        <DialogTitle>タスクの編集</DialogTitle>
        <DialogDescription>工程を選びます</DialogDescription>
        <Select>
          <SelectTrigger aria-label="工程">
            <SelectValue placeholder="選択してください" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="design">設計</SelectItem>
            <SelectItem value="build">製造</SelectItem>
          </SelectContent>
        </Select>
      </DialogContent>
    </Dialog>
  );
  screen.getByRole("combobox", { name: "工程" }).focus();
  await user.keyboard("{Enter}");
  return user;
};

describe("ダイアログの中の選択欄", () => {
  // Radix の部品は、フォーカスの閉じ込め（focus-scope）と重なりの順（dismissable-layer）を、同じパッケージを使うことで共有する。
  // 部品ごとに別の版が入ると互いに気づけず、jsdom ではフォーカスの奪い合いが止まらずテストが終わらないため、先に確かめる
  beforeAll(() => {
    for (const shared of ["@radix-ui/react-focus-scope", "@radix-ui/react-dismissable-layer"]) {
      const resolveFrom = (component: string) => require.resolve(shared, { paths: [require.resolve(component)] });
      expect(resolveFrom("@radix-ui/react-select")).toBe(resolveFrom("@radix-ui/react-dialog"));
    }
  });

  it("開くと項目にフォーカスが移り、矢印キーと Enter で選べる", async () => {
    const user = await openSelectByKeyboard();
    expect(screen.getByRole("option", { name: "設計" })).toHaveFocus();

    await user.keyboard("{ArrowDown}{Enter}");

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "工程" })).toHaveTextContent("製造");
    expect(screen.getByRole("combobox", { name: "工程" })).toHaveFocus();
  });

  it("一覧を開いて Escape を押すと、一覧だけが閉じ、ダイアログは残る", async () => {
    const user = await openSelectByKeyboard();

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});
