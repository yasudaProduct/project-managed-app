import { DEFAULT_BUFFER_PROBABILITY_PCTS, type BufferProbabilityPcts } from '@/types/buffer';

/**
 * システム全体設定
 */
export class SystemSettings {
  private constructor(
    public readonly standardWorkingHours: number,
    public readonly defaultUserCostPerHour: number | null,
    public readonly bufferProbabilityPcts: BufferProbabilityPcts
  ) {
    if (standardWorkingHours <= 0) {
      throw new Error('standardWorkingHours must be positive');
    }
    if (defaultUserCostPerHour !== null && defaultUserCostPerHour < 0) {
      throw new Error('defaultUserCostPerHour must be non-negative');
    }
    const { HIGH, MEDIUM, LOW } = bufferProbabilityPcts;
    if ([HIGH, MEDIUM, LOW].some((pct) => !Number.isInteger(pct) || pct < 1 || pct > 100)) {
      throw new Error('bufferProbabilityPcts must be integers between 1 and 100');
    }
    if (HIGH <= MEDIUM || MEDIUM <= LOW) {
      throw new Error('bufferProbabilityPcts must be in descending order (HIGH > MEDIUM > LOW)');
    }
  }

  /**
   * システム設定を作成する
   * @param standardWorkingHours 1日の基本稼働時間
   * @param defaultUserCostPerHour デフォルト人員原価（時間単位）
   * @param bufferProbabilityPcts バッファの発生確率の値（高・中・低の%）
   */
  static create(
    standardWorkingHours: number,
    defaultUserCostPerHour: number | null = null,
    bufferProbabilityPcts: BufferProbabilityPcts = DEFAULT_BUFFER_PROBABILITY_PCTS
  ): SystemSettings {
    return new SystemSettings(standardWorkingHours, defaultUserCostPerHour, bufferProbabilityPcts);
  }

  /**
   * デフォルト値でシステム設定を作成する
   */
  static createDefault(): SystemSettings {
    return SystemSettings.create(7.5);
  }
}
