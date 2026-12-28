import { injectable } from 'inversify';
import prisma from '@/lib/prisma/prisma';
import { ISystemSettingsRepository } from '@/applications/system-settings/isystem-settings-repository';
import { SystemSettings } from '@/domains/system-settings/system-settings';

/**
 * システム設定リポジトリの実装
 */
@injectable()
export class SystemSettingsRepository implements ISystemSettingsRepository {
  async get(): Promise<SystemSettings> {
    const record = await prisma.systemSettings.findUnique({
      where: { id: 1 },
    });

    if (!record) {
      // レコードが存在しない場合はデフォルト値を作成して保存
      const defaultSettings = SystemSettings.createDefault();
      await this.update(defaultSettings);
      return defaultSettings;
    }

    return SystemSettings.create(
      record.standardWorkingHours,
      record.defaultUserCostPerHour,
      {
        HIGH: record.bufferProbabilityHighPct,
        MEDIUM: record.bufferProbabilityMediumPct,
        LOW: record.bufferProbabilityLowPct,
      }
    );
  }

  async update(settings: SystemSettings): Promise<void> {
    const columns = {
      standardWorkingHours: settings.standardWorkingHours,
      defaultUserCostPerHour: settings.defaultUserCostPerHour,
      bufferProbabilityHighPct: settings.bufferProbabilityPcts.HIGH,
      bufferProbabilityMediumPct: settings.bufferProbabilityPcts.MEDIUM,
      bufferProbabilityLowPct: settings.bufferProbabilityPcts.LOW,
    };
    await prisma.systemSettings.upsert({
      where: { id: 1 },
      update: columns,
      create: { id: 1, ...columns },
    });
  }
}
