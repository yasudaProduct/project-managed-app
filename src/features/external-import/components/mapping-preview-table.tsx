"use client";

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { PreviewRow, StandardFieldDto } from "@/types/external-import";

type Props = {
  fields: StandardFieldDto[];
  rows: PreviewRow[];
};

/** 見本の行を、いまの設定で標準形式に読み替えた結果 */
export function MappingPreviewTable({ fields, rows }: Props) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-14">行</TableHead>
            {fields.map((field) => (
              <TableHead key={field.key} className="whitespace-nowrap">
                {field.label}
                {field.required && <span className="text-amber-600"> *</span>}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.rowNumber}>
              <TableCell className="tabular-nums text-muted-foreground">{row.rowNumber}</TableCell>
              {fields.map((field) => {
                const cell = row.cells[field.key];
                if (!cell || cell.kind === "unset") {
                  return (
                    <TableCell key={field.key} className="whitespace-nowrap text-muted-foreground">
                      未設定
                    </TableCell>
                  );
                }
                if (cell.kind === "empty") {
                  return (
                    <TableCell key={field.key} className="text-muted-foreground">
                      —
                    </TableCell>
                  );
                }
                if (cell.kind === "error") {
                  return (
                    <TableCell key={field.key} className="whitespace-nowrap bg-red-50 font-semibold text-red-700">
                      ⚠ {cell.raw === "" ? "（空）" : cell.raw}
                      <span className="block text-xs font-normal">{cell.message}</span>
                    </TableCell>
                  );
                }
                return (
                  <TableCell key={field.key} className="whitespace-nowrap">
                    {cell.value}
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
