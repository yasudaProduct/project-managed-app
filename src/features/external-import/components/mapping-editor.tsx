"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileUp, TriangleAlert, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/utils/utils";
import {
  IMPORT_TARGET_LABELS,
  type ColumnMapping,
  type MappingDefinition,
  type MappingEditorDto,
  type ReadOptions,
  type SampleFileDto,
  type ScopeUsersMode,
} from "@/types/external-import";
import { readSampleFile, saveMappingProfile } from "../actions/import-settings-actions";
import { useMappingPreview } from "../hooks/use-mapping-preview";
import { IMPORT_SETTINGS_PATH } from "../utils/target-slug";
import { MappingBoard } from "./mapping-board";
import { MappingPreviewTable } from "./mapping-preview-table";

const DEFAULT_READ_OPTIONS: ReadOptions = { delimiter: "comma", encoding: "utf8", headerRow: 1 };

const SCOPE_USERS_OPTIONS: { value: ScopeUsersMode; label: string; description: string }[] = [
  {
    value: "IN_FILE",
    label: "ファイルに載っている人だけ",
    description: "載っていない人のデータには触れません。一部の人だけのファイルを取り込む場合はこちら。",
  },
  {
    value: "ALL",
    label: "全員",
    description: "ファイルに載っていない人のデータも、取り込む期間の中は消えます。ファイルが常に全員分の場合だけ選んでください。",
  },
];

type Sample = { id: number; file: File; data: SampleFileDto };

type Props = { editor: MappingEditorDto };

function Pill({ tone, children }: { tone: "ok" | "need" | "warn"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-3 py-0.5 text-xs font-semibold",
        tone === "ok" && "border-emerald-600 bg-emerald-50 text-emerald-700",
        tone === "need" && "border-amber-500 bg-amber-50 text-amber-700",
        tone === "warn" && "border-red-500 bg-red-50 text-red-700"
      )}
    >
      {children}
    </span>
  );
}

/** マッピングの設定。見本のファイルを見ながら、列を標準形式の項目につなぐ */
export function MappingEditor({ editor }: Props) {
  const { source, target, fields, formats } = editor;
  const router = useRouter();
  const { toast } = useToast();
  const [isPending, startTransition] = useTransition();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [definition, setDefinition] = useState<MappingDefinition>(
    editor.definition ?? { readOptions: DEFAULT_READ_OPTIONS, columns: {}, scopeUsers: "IN_FILE" }
  );
  const [autoFormatFields, setAutoFormatFields] = useState<Set<string>>(new Set());
  const [sample, setSample] = useState<Sample | null>(null);
  const [headerRowText, setHeaderRowText] = useState(String(definition.readOptions.headerRow));

  const { data: preview, error: previewError } = useMappingPreview(target, definition, sample?.data.table ?? null, sample?.id ?? 0);

  // サーバーが見本の値から推定した書式を、書式を決めていない項目に入れる
  useEffect(() => {
    if (!preview) return;
    const detected: Record<string, string> = {};
    for (const [key, mapping] of Object.entries(definition.columns)) {
      const resolved = preview.definition.columns[key];
      if (mapping.kind !== "column" || mapping.format !== undefined) continue;
      if (resolved?.kind === "column" && resolved.column === mapping.column && resolved.format !== undefined) {
        detected[key] = resolved.format;
      }
    }
    const keys = Object.keys(detected);
    if (keys.length === 0) return;
    setDefinition((current) => {
      const columns = { ...current.columns };
      for (const key of keys) {
        const mapping = columns[key];
        if (mapping?.kind === "column" && mapping.format === undefined) columns[key] = { ...mapping, format: detected[key] };
      }
      return { ...current, columns };
    });
    setAutoFormatFields((current) => new Set([...current, ...keys]));
  }, [preview, definition.columns]);

  const columns =
    sample?.data.table.columns ??
    [...new Set(Object.values(definition.columns).flatMap((mapping) => (mapping.kind === "column" ? [mapping.column] : [])))];

  const isSet = (mapping: ColumnMapping | undefined) =>
    mapping !== undefined && (mapping.kind === "column" || mapping.value.trim() !== "");
  const requiredFields = fields.filter((field) => field.required);
  const missingRequired = requiredFields.filter((field) => !isSet(definition.columns[field.key]));
  const canSave = missingRequired.length === 0;

  const setColumns = (update: (columns: Record<string, ColumnMapping>) => Record<string, ColumnMapping>) =>
    setDefinition((current) => ({ ...current, columns: update(current.columns) }));
  const forgetAutoFormat = (fieldKey: string) =>
    setAutoFormatFields((current) => {
      if (!current.has(fieldKey)) return current;
      const next = new Set(current);
      next.delete(fieldKey);
      return next;
    });

  const loadSample = (file: File, readOptions: ReadOptions | null) => {
    const formData = new FormData();
    formData.set("target", target);
    formData.set("file", file);
    if (readOptions) {
      formData.set("delimiter", readOptions.delimiter);
      formData.set("encoding", readOptions.encoding);
      formData.set("headerRow", String(readOptions.headerRow));
    }
    startTransition(async () => {
      const result = await readSampleFile(formData);
      if (!result.success) {
        toast({ title: "見本のファイルを読めません", description: result.error, variant: "destructive" });
        return;
      }
      const { data } = result;
      const isBlank = Object.keys(definition.columns).length === 0;
      setSample((current) => ({ id: (current?.id ?? 0) + 1, file, data }));
      setHeaderRowText(String(data.readOptions.headerRow));
      // まだ何もつないでいなければ、列名から推定した候補をつないだ状態で始める
      setDefinition((current) => ({
        ...current,
        readOptions: data.readOptions,
        columns: isBlank ? data.suggested.columns : current.columns,
      }));
      if (isBlank) {
        setAutoFormatFields(
          new Set(Object.entries(data.suggested.columns).flatMap(([key, mapping]) => (mapping.kind === "column" && mapping.format ? [key] : [])))
        );
      }
    });
  };

  /** 見本のファイルを選んだとき。保存済みのマッピングがあればその読み方で読み、なければファイルから推定する */
  const handleSelectFile = (file: File | undefined) => {
    if (!file) return;
    loadSample(file, editor.definition || sample ? definition.readOptions : null);
  };

  const changeReadOptions = (patch: Partial<ReadOptions>) => {
    const readOptions = { ...definition.readOptions, ...patch };
    setDefinition((current) => ({ ...current, readOptions }));
    if (sample) loadSample(sample.file, readOptions);
  };

  const commitHeaderRow = () => {
    const headerRow = Number(headerRowText);
    if (!Number.isInteger(headerRow) || headerRow < 1 || headerRow > 1000) {
      setHeaderRowText(String(definition.readOptions.headerRow));
      return;
    }
    if (headerRow !== definition.readOptions.headerRow) changeReadOptions({ headerRow });
  };

  const applySuggestion = () => {
    if (!sample) return;
    const added: string[] = [];
    setColumns((current) => {
      const next = { ...current };
      for (const [key, mapping] of Object.entries(sample.data.suggested.columns)) {
        if (!isSet(next[key])) {
          next[key] = mapping;
          added.push(key);
        }
      }
      return next;
    });
    setAutoFormatFields((current) => new Set([...current, ...added]));
  };

  const handleSave = () => {
    startTransition(async () => {
      const result = await saveMappingProfile({ sourceId: source.id, target, definition });
      if (!result.success) {
        toast({ title: "マッピングを保存できません", description: result.error, variant: "destructive" });
        return;
      }
      toast({ title: "マッピングを保存しました", description: `${source.name} ／ ${IMPORT_TARGET_LABELS[target]}` });
      router.push(IMPORT_SETTINGS_PATH);
    });
  };

  return (
    <div className="space-y-6 pb-24">
      <section
        className="space-y-4 rounded-lg border p-4"
        aria-label="見本のファイルと読み取りの設定"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          handleSelectFile(event.dataTransfer.files[0]);
        }}
      >
        <div className="flex flex-wrap items-center gap-3">
          <Input
            ref={fileInputRef}
            type="file"
            accept=".csv,.tsv,.txt"
            className="hidden"
            aria-label="見本のファイル"
            onChange={(event) => {
              handleSelectFile(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          <Button variant={sample ? "outline" : "default"} disabled={isPending} onClick={() => fileInputRef.current?.click()}>
            <FileUp className="mr-1 h-4 w-4" />
            {sample ? "見本のファイルを選び直す" : "見本のファイルを選ぶ"}
          </Button>
          {sample ? (
            <span className="text-sm">
              <span className="font-mono">{sample.file.name}</span>
              <span className="ml-2 text-muted-foreground">
                {sample.data.totalRows.toLocaleString()} 行（先頭 {sample.data.table.rows.length} 行を見本に使います）
              </span>
            </span>
          ) : (
            <span className="text-sm text-muted-foreground">
              送信元が出力したファイルを1つ選ぶと、列が並び、変換結果を確かめながら設定できます（ファイルは保存されません）。
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-end gap-4">
          <div className="space-y-1">
            <Label htmlFor="read-delimiter">区切り</Label>
            <Select value={definition.readOptions.delimiter} onValueChange={(value) => changeReadOptions({ delimiter: value as ReadOptions["delimiter"] })}>
              <SelectTrigger id="read-delimiter" className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="comma">カンマ</SelectItem>
                <SelectItem value="tab">タブ</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="read-encoding">文字コード</Label>
            <Select value={definition.readOptions.encoding} onValueChange={(value) => changeReadOptions({ encoding: value as ReadOptions["encoding"] })}>
              <SelectTrigger id="read-encoding" className="w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="utf8">UTF-8</SelectItem>
                <SelectItem value="sjis">Shift_JIS</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="read-header-row">見出しの行</Label>
            <div className="flex items-center gap-1">
              <Input
                id="read-header-row"
                type="number"
                min={1}
                max={1000}
                className="w-20"
                value={headerRowText}
                onChange={(event) => setHeaderRowText(event.target.value)}
                onBlur={commitHeaderRow}
                onKeyDown={(event) => event.key === "Enter" && commitHeaderRow()}
              />
              <span className="text-sm text-muted-foreground">行目</span>
            </div>
          </div>
          {sample && !editor.definition && <span className="pb-2 text-xs text-muted-foreground">読み方はファイルから自動判定しました</span>}
        </div>
      </section>

      <section className="space-y-3 rounded-lg border p-4" aria-label="列の対応づけ">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold">列の対応づけ</h2>
            <p className="text-sm text-muted-foreground">
              左の列を右の項目へドラッグするか、列をクリックしてから項目をクリックします。項目の一覧から選ぶこともできます。
            </p>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={!sample} onClick={applySuggestion}>
              <Wand2 className="mr-1 h-4 w-4" />
              候補を割り当てる
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setColumns(() => ({}));
                setAutoFormatFields(new Set());
              }}
            >
              すべて解除
            </Button>
          </div>
        </div>
        <MappingBoard
          columns={columns}
          sampleTable={sample?.data.table ?? null}
          fields={fields}
          formats={formats}
          mappings={definition.columns}
          autoFormatFields={autoFormatFields}
          preview={sample ? preview ?? null : null}
          onAssign={(fieldKey, column) => {
            // 書式は、サーバーが見本の値から推定して入れる
            setColumns((current) => ({ ...current, [fieldKey]: { kind: "column", column } }));
            forgetAutoFormat(fieldKey);
          }}
          onSetConstant={(fieldKey, value) => setColumns((current) => ({ ...current, [fieldKey]: { kind: "constant", value } }))}
          onSetFormat={(fieldKey, format) => {
            setColumns((current) => {
              const mapping = current[fieldKey];
              return mapping?.kind === "column" ? { ...current, [fieldKey]: { ...mapping, format } } : current;
            });
            forgetAutoFormat(fieldKey);
          }}
          onClear={(fieldKey) => {
            setColumns((current) => {
              const next = { ...current };
              delete next[fieldKey];
              return next;
            });
            forgetAutoFormat(fieldKey);
          }}
        />
      </section>

      <section className="space-y-3 rounded-lg border p-4" aria-label="取り込むときに置き換える対象者">
        <h2 className="font-semibold">取り込むときに置き換える対象者</h2>
        <p className="text-sm text-muted-foreground">
          取り込みは、取り込む期間の中のデータを、ファイルの内容で置き換えます。誰のデータを置き換えるかを選びます。
        </p>
        <RadioGroup
          value={definition.scopeUsers}
          onValueChange={(value) => setDefinition((current) => ({ ...current, scopeUsers: value as ScopeUsersMode }))}
          className="gap-3"
        >
          {SCOPE_USERS_OPTIONS.map((option) => (
            <div key={option.value} className="flex items-start gap-2">
              <RadioGroupItem value={option.value} id={`scope-users-${option.value}`} className="mt-1" />
              <Label htmlFor={`scope-users-${option.value}`} className="font-normal">
                <span className="font-semibold">{option.label}</span>
                <span className="block text-sm text-muted-foreground">{option.description}</span>
              </Label>
            </div>
          ))}
        </RadioGroup>
      </section>

      <section className="space-y-3 rounded-lg border p-4" aria-label="変換結果">
        <h2 className="font-semibold">変換結果</h2>
        {!sample && <p className="text-sm text-muted-foreground">見本のファイルを選ぶと、いまの設定で読み替えた結果をここで確かめられます。</p>}
        {sample && previewError && <p className="text-sm text-red-600">{previewError.message}</p>}
        {sample && preview && (
          <>
            <p className="text-sm text-muted-foreground">見本の先頭 {preview.rows.length} 行を、いまの設定で読み替えた結果です。</p>
            <MappingPreviewTable fields={fields} rows={preview.rows} />
          </>
        )}
      </section>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 backdrop-blur">
        <div className="container mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-3">
          <div className="flex flex-wrap items-center gap-2" role="status">
            {canSave ? (
              <Pill tone="ok">
                <CheckCircle2 className="h-3.5 w-3.5" />
                必須の項目 {requiredFields.length} / {requiredFields.length}
              </Pill>
            ) : (
              <Pill tone="need">
                必須の項目 {requiredFields.length - missingRequired.length} / {requiredFields.length}
                （未設定: {missingRequired.map((field) => field.label).join("・")}）
              </Pill>
            )}
            {sample && preview && preview.missingColumns.length > 0 && (
              <Pill tone="warn">
                <TriangleAlert className="h-3.5 w-3.5" />
                見本にない列: {preview.missingColumns.join("・")}
              </Pill>
            )}
            {sample && preview && preview.rows.length > 0 && (
              preview.errorRowCount === 0 ? (
                <Pill tone="ok">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  見本の {preview.rows.length} 行すべて読めます
                </Pill>
              ) : (
                <Pill tone="warn">
                  <TriangleAlert className="h-3.5 w-3.5" />
                  読めない値のある行: {preview.errorRowCount} / {preview.rows.length}
                </Pill>
              )
            )}
          </div>
          <div className="flex gap-2">
            <Button asChild variant="outline">
              <Link href={IMPORT_SETTINGS_PATH}>キャンセル</Link>
            </Button>
            <Button disabled={!canSave || isPending} onClick={handleSave}>
              保存
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
