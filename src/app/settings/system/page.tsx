export const dynamic = "force-dynamic";

import { BufferProbabilitySettingsForm } from "@/features/system-settings/components/buffer-probability-settings-form";
import { SystemSettingsForm } from "@/features/system-settings/components/system-settings-form";
import { getImportScheduleOverview } from "@/features/import-schedule/actions/import-schedule-actions";
import { getSystemSettings } from "@/features/system-settings/actions/system-settings-actions";
import { ImportScheduleOverview } from "@/features/import-schedule/components/import-schedule-overview";

export default async function SystemSettingsPage() {
  const [importSchedule, { bufferProbabilityPcts }] = await Promise.all([
    getImportScheduleOverview(),
    getSystemSettings(),
  ]);

  return (
    <div className="container mx-auto p-6 max-w-6xl">
      <div className="mb-6">
        <h1 className="text-2xl font-bold">システム設定</h1>
        <p className="text-gray-500 mt-2">
          システム全体で使用される基本設定を管理します
        </p>
      </div>

      <div className="max-w-4xl space-y-6">
        <SystemSettingsForm />
        <BufferProbabilitySettingsForm pcts={bufferProbabilityPcts} />
      </div>

      <ImportScheduleOverview
        settings={importSchedule.settings}
        schedules={importSchedule.schedules}
      />
    </div>
  );
}
