import { injectable, inject } from 'inversify'
import type { IWorkRecordRepository } from './iwork-record-repository'
import type { WorkRecordDetail } from '@/types/work-record'
import { SYMBOL } from '@/types/symbol'

export interface IWorkRecordApplicationService {
  getWorkRecords(): Promise<WorkRecordDetail[]>
}

@injectable()
export class WorkRecordApplicationService implements IWorkRecordApplicationService {
  constructor(
    @inject(SYMBOL.IWorkRecordRepository) private workRecordRepository: IWorkRecordRepository
  ) { }

  async getWorkRecords(): Promise<WorkRecordDetail[]> {
    return this.workRecordRepository.findAll()
  }
}
