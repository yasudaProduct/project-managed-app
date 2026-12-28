import { injectable, inject } from 'inversify';
import type { ISystemSettingsRepository } from './isystem-settings-repository';
import { SystemSettings } from '@/domains/system-settings/system-settings';
import { SYMBOL } from '@/types/symbol';
import type { BufferProbabilityPcts } from '@/types/buffer';

/**
 * システム設定アプリケーションサービスのインターフェース
 */
export interface ISystemSettingsApplicationService {
  getSystemSettings(): Promise<SystemSettings>;
  updateSystemSettings(
    standardWorkingHours: number,
    defaultUserCostPerHour: number | null
  ): Promise<void>;
  /** バッファの発生確率の値だけを更新する（登録済みの明細の値は変わらない） */
  updateBufferProbabilityPcts(pcts: BufferProbabilityPcts): Promise<void>;
}

/**
 * システム設定アプリケーションサービスの実装
 */
@injectable()
export class SystemSettingsApplicationService
  implements ISystemSettingsApplicationService {
  constructor(
    @inject(SYMBOL.ISystemSettingsRepository)
    private readonly systemSettingsRepository: ISystemSettingsRepository
  ) { }

  async getSystemSettings(): Promise<SystemSettings> {
    return await this.systemSettingsRepository.get();
  }

  async updateSystemSettings(
    standardWorkingHours: number,
    defaultUserCostPerHour: number | null
  ): Promise<void> {
    const current = await this.systemSettingsRepository.get();
    const settings = SystemSettings.create(
      standardWorkingHours,
      defaultUserCostPerHour,
      current.bufferProbabilityPcts
    );
    await this.systemSettingsRepository.update(settings);
  }

  async updateBufferProbabilityPcts(pcts: BufferProbabilityPcts): Promise<void> {
    const current = await this.systemSettingsRepository.get();
    await this.systemSettingsRepository.update(
      SystemSettings.create(current.standardWorkingHours, current.defaultUserCostPerHour, pcts)
    );
  }
}
