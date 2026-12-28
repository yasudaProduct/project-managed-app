import { SystemSettings } from '@/domains/system-settings/system-settings';

describe('SystemSettings', () => {
  describe('create', () => {
    it('基本稼働時間のみで作成できる', () => {
      const settings = SystemSettings.create(7.5);

      expect(settings.standardWorkingHours).toBe(7.5);
      expect(settings.defaultUserCostPerHour).toBeNull();
    });

    it('基本稼働時間とデフォルト人員原価で作成できる', () => {
      const settings = SystemSettings.create(8.0, 5000);

      expect(settings.standardWorkingHours).toBe(8.0);
      expect(settings.defaultUserCostPerHour).toBe(5000);
    });

    it('基本稼働時間が0以下の場合はエラーになる', () => {
      expect(() => SystemSettings.create(0)).toThrow(
        'standardWorkingHours must be positive'
      );
      expect(() => SystemSettings.create(-1)).toThrow(
        'standardWorkingHours must be positive'
      );
    });

    it('デフォルト人員原価が負の値の場合はエラーになる', () => {
      expect(() => SystemSettings.create(7.5, -1000)).toThrow(
        'defaultUserCostPerHour must be non-negative'
      );
    });

    it('デフォルト人員原価が0の場合は許容される', () => {
      const settings = SystemSettings.create(7.5, 0);
      expect(settings.defaultUserCostPerHour).toBe(0);
    });
  });

  describe('createDefault', () => {
    it('デフォルト値で作成できる', () => {
      const settings = SystemSettings.createDefault();

      expect(settings.standardWorkingHours).toBe(7.5);
      expect(settings.defaultUserCostPerHour).toBeNull();
    });
  });

  describe('バッファの発生確率の値', () => {
    it('指定しなければ初期値（高70%・中40%・低10%）になる', () => {
      expect(SystemSettings.create(7.5).bufferProbabilityPcts).toEqual({ HIGH: 70, MEDIUM: 40, LOW: 10 });
      expect(SystemSettings.createDefault().bufferProbabilityPcts).toEqual({ HIGH: 70, MEDIUM: 40, LOW: 10 });
    });

    it('指定した値で作成できる', () => {
      const pcts = { HIGH: 80, MEDIUM: 50, LOW: 20 };
      expect(SystemSettings.create(7.5, null, pcts).bufferProbabilityPcts).toEqual(pcts);
    });

    it.each([
      { HIGH: 101, MEDIUM: 40, LOW: 10 },
      { HIGH: 70, MEDIUM: 40, LOW: 0 },
      { HIGH: 70, MEDIUM: 40.5, LOW: 10 },
    ])('1〜100 の整数でなければエラーになる: %p', (pcts) => {
      expect(() => SystemSettings.create(7.5, null, pcts)).toThrow(
        'bufferProbabilityPcts must be integers between 1 and 100'
      );
    });

    it.each([
      { HIGH: 40, MEDIUM: 40, LOW: 10 },
      { HIGH: 70, MEDIUM: 10, LOW: 40 },
    ])('高 > 中 > 低 の順でなければエラーになる: %p', (pcts) => {
      expect(() => SystemSettings.create(7.5, null, pcts)).toThrow(
        'bufferProbabilityPcts must be in descending order (HIGH > MEDIUM > LOW)'
      );
    });
  });
});
