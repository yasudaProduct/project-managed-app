"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import * as z from "zod";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  createWbsAssignee,
  updateWbsAssignee,
} from "../actions/wbs-assignee-actions";
import { toast } from "@/hooks/use-toast";
import { getUsers } from "@/features/user/actions/user-actions";
import { User } from "@/features/user/components/user-columns";
import { Input } from "@/components/ui/input";

const formSchema = z.object({
  assigneeId: z.string().nonempty("担当者を選択してください。"),
  rate: z.number().min(0).max(100).default(100),
  costPerHour: z.number().min(0).default(5000),
  seq: z.number().min(0).default(0),
});

type WbsAssigneeFormProps = {
  wbsId: number;
  assignee?: {
    id: number;
    assigneeId: string;
    name: string;
    rate: number;
    costPerHour: number;
    seq: number;
  };
};

export function WbsAssigneeForm({ wbsId, assignee }: WbsAssigneeFormProps) {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [users, setUsers] = useState<User[]>([]);

  const form = useForm<z.input<typeof formSchema>, unknown, z.output<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: assignee
      ? {
          assigneeId: assignee.assigneeId,
          rate: assignee.rate * 100,
          costPerHour: assignee.costPerHour,
          seq: assignee.seq,
        }
      : {
          assigneeId: "",
          rate: 100,
          costPerHour: 5000,
          seq: 0,
        },
  });

  useEffect(() => {
    async function fetchUsers() {
      const users = await getUsers();
      setUsers(users);
    }
    fetchUsers();
  }, []);

  async function onSubmit(values: z.infer<typeof formSchema>) {
    setIsSubmitting(true);
    try {
      const result = assignee
        ? await updateWbsAssignee(
            Number(assignee.id),
            values.assigneeId,
            values.rate,
            values.costPerHour,
            values.seq
          )
        : await createWbsAssignee(
            wbsId,
            values.assigneeId,
            values.rate,
            values.costPerHour,
            values.seq
          );
      if (result.success) {
        toast({
          title: assignee ? "担当者更新成功" : "担当者追加成功",
          description: assignee
            ? "担当者が更新されました。"
            : "担当者が追加されました。",
        });
        router.push(`/wbs/${wbsId}`);
        router.refresh();
      } else {
        toast({
          title: "エラー",
          description: result.error,
          variant: "destructive",
        });
      }
    } catch (error) {
      toast({
        title: "エラー",
        description: error instanceof Error ? error.message : "不明なエラー",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
        {assignee ? (
          <FormField
            control={form.control}
            name="assigneeId"
            render={({ field }) => (
              <FormItem>
                <FormLabel>担当者</FormLabel>
                <FormControl>
                  <Input {...field} value={assignee.name} disabled />
                </FormControl>
              </FormItem>
            )}
          />
        ) : (
          <FormField
            control={form.control}
            name="assigneeId"
            render={({ field }) => (
              <FormItem>
                <FormLabel>担当者を選択</FormLabel>
                <FormControl>
                  <Select
                    {...field}
                    onValueChange={(value) => {
                      field.onChange(value);
                      const selectedUser = users.find(
                        (user) => user.id === value
                      );
                      if (selectedUser && selectedUser.costPerHour) {
                        form.setValue("costPerHour", selectedUser.costPerHour);
                      }
                    }}
                  >
                    <SelectTrigger className="col-span-3">
                      <SelectValue placeholder="担当者を選択" />
                    </SelectTrigger>
                    <SelectContent>
                      {users.length > 0 ? (
                        users.map((user) => (
                          <SelectItem key={user.id} value={user.id}>
                            {user.id} | {user.name} | {user.displayName}
                          </SelectItem>
                        ))
                      ) : (
                        <SelectItem value="loading" disabled>
                          読み込み中...
                        </SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                </FormControl>
                <FormDescription>
                  WBSに追加する担当者を選択してください。
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        )}
        <FormField
          control={form.control}
          name="rate"
          render={({ field }) => (
            <FormItem>
              <FormLabel>割合(%)</FormLabel>
              <FormControl>
                <Input
                  type="number"
                  {...field}
                  value={field.value}
                  min={0}
                  max={100}
                  onChange={(e) => field.onChange(Number(e.target.value))}
                />
              </FormControl>
              <FormDescription>
                担当者の割合を入力してください。
              </FormDescription>
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="costPerHour"
          render={({ field }) => (
            <FormItem>
              <FormLabel>時間単価（円/時間）</FormLabel>
              <FormControl>
                <Input
                  type="number"
                  {...field}
                  value={field.value}
                  min={0}
                  onChange={(e) => field.onChange(Number(e.target.value))}
                />
              </FormControl>
              <FormDescription>
                担当者の時間単価を入力してください。
              </FormDescription>
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="seq"
          render={({ field }) => (
            <FormItem>
              <FormLabel>順序</FormLabel>
              <FormControl>
                <Input
                  type="number"
                  {...field}
                  onChange={(e) => field.onChange(Number(e.target.value))}
                />
              </FormControl>
              <FormDescription>
                担当者の表示順序を入力してください。
              </FormDescription>
            </FormItem>
          )}
        />
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting
            ? "追加中..."
            : assignee
            ? "担当者を更新"
            : "担当者を追加"}
        </Button>
      </form>
    </Form>
  );
}
