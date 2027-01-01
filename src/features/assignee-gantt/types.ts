/** 担当者別ガントの行とセルで使う、タスクごとの配分 */
export interface TaskAllocationUI {
  taskId: string;
  taskName: string;
  allocatedHours: number;
  projectName?: string;
}

/** 担当者別ガントの行とセルで使う、1日分の作業負荷 */
export interface DailyWorkAllocationUI {
  date: Date;
  availableHours: number;
  taskAllocations: TaskAllocationUI[];
  allocatedHours: number;
  isOverloaded: boolean;
  utilizationRate: number;
  overloadedHours: number;
  isWeekend: boolean;
  isCompanyHoliday: boolean;
  userSchedules: {
    title: string;
    startTime: string;
    endTime: string;
    durationHours: number;
  }[];
  isOverloadedByStandard: boolean;
  overloadedByStandardHours: number;
  isOverRateCapacity: boolean;
  overRateHours: number;
}
