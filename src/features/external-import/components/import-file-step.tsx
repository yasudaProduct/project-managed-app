"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Upload } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ImportSourceOptionDto } from "@/types/external-import";
import { IMPORT_SETTINGS_PATH } from "../utils/target-slug";

/** Select の値。送信元を選ばない「標準形式どおり」は id が null のため、別の値で表す */
const STANDARD_VALUE = "standard";
const toValue = (id: number | null) => (id === null ? STANDARD_VALUE : String(id));

type Props = {
  sources: ImportSourceOptionDto[];
  isUploading: boolean;
  /** sourceId が null のときは「標準形式どおり」 */
  onSelectFile: (file: File, sourceId: number | null) => void;
};

/** 手順1: 送信元を選び、ファイルを渡す */
export function ImportFileStep({ sources, isUploading, onSelectFile }: Props) {
  const [sourceValue, setSourceValue] = useState(toValue(sources[0]?.id ?? null));
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const selected = sources.find((source) => toValue(source.id) === sourceValue);

  const submit = (file: File | undefined) => {
    if (!file || isUploading) return;
    onSelectFile(file, sourceValue === STANDARD_VALUE ? null : Number(sourceValue));
  };

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Label htmlFor="import-source">送信元</Label>
        <Select value={sourceValue} onValueChange={setSourceValue} disabled={isUploading}>
          <SelectTrigger id="import-source" className="max-w-md">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {sources.map((source) => (
              <SelectItem key={toValue(source.id)} value={toValue(source.id)}>
                {source.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {selected?.description && <p className="text-sm text-muted-foreground">{selected.description}</p>}
        <p className="text-sm text-muted-foreground">
          送信元の追加や、ファイルの読み替え方（マッピング）の変更は、
          <Link href={IMPORT_SETTINGS_PATH} className="underline">
            インポート設定
          </Link>
          で行います。
        </p>
      </div>

      <div
        role="button"
        tabIndex={0}
        aria-label="取り込むファイルを選ぶ"
        className={`relative rounded-lg border-2 border-dashed p-8 text-center transition-colors ${
          isDragging ? "border-blue-500 bg-blue-50" : "border-gray-300 hover:border-gray-400"
        } ${isUploading ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
        onDragOver={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={(event) => {
          event.preventDefault();
          setIsDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setIsDragging(false);
          submit(event.dataTransfer.files[0]);
        }}
        onClick={() => fileInputRef.current?.click()}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") fileInputRef.current?.click();
        }}
      >
        <Input
          ref={fileInputRef}
          type="file"
          accept=".csv,.tsv,.txt"
          className="hidden"
          disabled={isUploading}
          onChange={(event) => {
            submit(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
        <div className="flex flex-col items-center space-y-3">
          <Upload className={`h-12 w-12 ${isDragging ? "text-blue-500" : "text-gray-400"}`} />
          <p className="text-lg font-medium text-gray-700">
            {isUploading ? "ファイルを読んでいます..." : "ファイルをドラッグ＆ドロップ、またはクリックして選択"}
          </p>
          <p className="text-xs text-gray-500">対応形式: CSV / TSV（.csv .tsv .txt）</p>
        </div>
      </div>

      <p className="text-sm text-muted-foreground">
        この時点では取り込みません。次の画面で、取り込む内容を確認してから実行します。
      </p>
    </div>
  );
}
