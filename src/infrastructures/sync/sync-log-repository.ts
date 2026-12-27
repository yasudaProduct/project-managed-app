import { injectable } from 'inversify';
import { ISyncLogRepository, SyncLog } from '@/applications/wbs-sync/isync-log-repository';
import prisma from '@/lib/prisma/prisma';
import { Prisma } from '@prisma/client';

@injectable()
export class SyncLogRepository implements ISyncLogRepository {
  async recordSync(log: Omit<SyncLog, 'id' | 'createdAt' | 'updatedAt'>): Promise<number> {
    const created = await prisma.syncLog.create({
      data: {
        projectId: log.projectId,
        syncStatus: log.syncStatus,
        syncedAt: log.syncedAt,
        recordCount: log.recordCount,
        addedCount: log.addedCount,
        updatedCount: log.updatedCount,
        deletedCount: log.deletedCount,
        errorDetails:
          log.errorDetails == null
            ? (Prisma.JsonNull as Prisma.NullableJsonNullValueInput)
            : (log.errorDetails as Prisma.InputJsonValue),
      },
    });
    return created.id;
  }
}
