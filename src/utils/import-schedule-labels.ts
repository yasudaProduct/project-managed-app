import { IMPORT_SCHEDULE_PRESETS } from "@/types/import-schedule";

/** 実行タイミング（cron 式）の表示名。画面の選択肢にないものはカスタムとして cron 式を表示する */
export function getImportScheduleLabel(cronExpression: string): string {
  const preset = IMPORT_SCHEDULE_PRESETS.find((p) => p.cronExpression === cronExpression);
  return preset ? preset.label : `カスタム（${cronExpression}）`;
}
