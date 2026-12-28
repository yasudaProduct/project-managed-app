"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { releaseBuffer } from "@/app/wbs/[id]/actions/buffer-operation-actions";
import { createBufferReleaseFormSchema } from "@/app/wbs/[id]/buffer/schemas";
import { FormButtons } from "@/components/form/form-buttons";
import { runAction } from "@/components/form/run-action";
import { TextFormField } from "@/components/form/text-form-field";
import { Form } from "@/components/ui/form";
import { formatBufferHours } from "@/utils/buffer-format";

type BufferReleaseFormProps = {
  wbsId: number;
  planVersion: number;
  itemId: number;
  /** この明細で解放できる上限 */
  releasableHours: number;
  onClose: () => void;
};

/** 解放：不要になった分を、明細単位で落とす */
export function BufferReleaseForm({ wbsId, planVersion, itemId, releasableHours, onClose }: BufferReleaseFormProps) {
  const form = useForm<
    { hours: string; reason: string },
    unknown,
    z.output<ReturnType<typeof createBufferReleaseFormSchema>>
  >({
    resolver: zodResolver(createBufferReleaseFormSchema(releasableHours)),
    defaultValues: { hours: "", reason: "" },
  });

  const onSubmit = async (values: z.output<ReturnType<typeof createBufferReleaseFormSchema>>) => {
    const input = { planVersion, itemId, ...values };
    if (await runAction(() => releaseBuffer(wbsId, input), "バッファを解放しました")) onClose();
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
        <TextFormField
          control={form.control}
          name="hours"
          label="工数（h）"
          kind="number"
          description={`${formatBufferHours(releasableHours)} まで解放できます`}
        />
        <TextFormField
          control={form.control}
          name="reason"
          label="解放の理由"
          kind="textarea"
          description="不要になったと判断した根拠（例：外部API仕様が確定した）"
        />
        <FormButtons isSubmitting={form.formState.isSubmitting} onCancel={onClose} submitLabel="解放する" />
      </form>
    </Form>
  );
}
