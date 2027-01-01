"use client";

import { useRouter } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { Edit, MoreHorizontal, Trash } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "@/hooks/use-toast";
import { deleteWbsAssignee } from "../actions/wbs-assignee-actions";
import Link from "next/link";

export type WbsAssignee = {
  id: number;
  wbsId: number;
  assignee: {
    id: string;
    name: string;
    rate: number;
    seq: number;
  };
};

/** 行メニュー（編集・削除） */
function WbsAssigneeActions({ wbsAssignee }: { wbsAssignee: WbsAssignee }) {
  const router = useRouter();

  const handleDelete = async (id: number) => {
    try {
      const result = await deleteWbsAssignee(id);
      if (result.success) {
        toast({ title: "削除しました。" });
        router.refresh();
      } else {
        toast({
          title: "エラーが発生しました。",
          description: result.error,
          variant: "destructive",
        });
      }
    } catch (error) {
      toast({
        title: "エラーが発生しました。",
        description:
          error instanceof Error ? error.message : "不明なエラー",
        variant: "destructive",
      });
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-8 w-8 p-0">
          <span className="sr-only">メニューを開く</span>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <Link href={`/wbs/assignee/${wbsAssignee.id}/edit`}>
            <Edit className="h-4 w-4" />
            編集
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          className="text-destructive"
          onClick={() => handleDelete(wbsAssignee.id)}
        >
          <Trash className="h-4 w-4" />
          削除
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export const columns: ColumnDef<WbsAssignee & { link?: string }>[] = [
  {
    accessorKey: "assignee.id",
    header: "ID",
  },
  {
    accessorKey: "assignee.name",
    header: "担当者",
  },
  {
    accessorKey: "assignee.rate",
    header: "割合",
  },
  {
    accessorKey: "assignee.seq",
    header: "順序",
  },
  {
    id: "actions",
    cell: ({ row }) => <WbsAssigneeActions wbsAssignee={row.original} />,
  },
];
