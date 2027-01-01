import 'reflect-metadata';
import { createHash } from 'crypto';
import { container } from '@/lib/inversify.config';
import { SYMBOL } from '@/types/symbol';
import type { IImportUploadProcessor } from '@/applications/external-import/import-upload-processor';
import type { IImportUploadRepository } from '@/applications/external-import/iimport-upload-repository';
// global.prisma は、このモジュールの読み込みで用意される
import '@/lib/prisma/prisma';

const USER_A = 'it-wr-import-a';
const USER_B = 'it-wr-import-b';
const USER_C = 'it-wr-import-c';
const USERS = [USER_A, USER_B, USER_C];
const WBS_NAME = 'it-wr-import-wbs';
const SOURCE_NAME = 'it-wr-import-source';
const PROJECT_NAME = 'it-wr-import-project';
const utc = (date: string) => new Date(`${date}T00:00:00.000Z`);

/**
 * 作業実績のファイルの取り込み（標準形式・マッピング・キーの対応表・範囲の置き換え）を、
 * ファイルを受け取るところから DB への書き込みまで通して確かめる。
 */
describe('作業実績のファイルの取り込み Integration Tests', () => {
  let processor: IImportUploadProcessor;
  let uploadRepository: IImportUploadRepository;
  let wbsId = 0;
  let taskId = 0;
  let sourceId = 0;

  const cleanupRecords = () => global.prisma.workRecord.deleteMany({ where: { userId: { in: USERS } } });
  const cleanupSource = () => global.prisma.importSource.deleteMany({ where: { name: SOURCE_NAME } });
  /** プロジェクトと、その WBS・フェーズ・タスクを消す（外部キーの順に） */
  const cleanupProject = async () => {
    const wbsFilter = { wbs: { project: { name: PROJECT_NAME } } };
    await global.prisma.wbsTask.deleteMany({ where: wbsFilter });
    await global.prisma.wbsPhase.deleteMany({ where: wbsFilter });
    await global.prisma.wbs.deleteMany({ where: { project: { name: PROJECT_NAME } } });
    await global.prisma.projects.deleteMany({ where: { name: PROJECT_NAME } });
  };
  const findRecords = () =>
    global.prisma.workRecord
      .findMany({ where: { userId: { in: USERS } }, orderBy: [{ userId: 'asc' }, { date: 'asc' }, { id: 'asc' }] })
      .then((rows) =>
        rows.map(
          (row) =>
            `${row.userId} ${row.date.toISOString().slice(0, 10)} wbs=${row.wbsId === wbsId ? 'main' : row.wbsId} task=${row.taskId === taskId ? 'T-1' : row.taskId} ${Number(row.hours_worked)}h`
        )
      );

  const upload = async (text: string, source: number | null = null): Promise<string> => {
    const content = new TextEncoder().encode(text);
    const created = await uploadRepository.create({
      target: 'WORK_RECORD',
      sourceId: source,
      fileName: 'work.csv',
      content,
      contentHash: createHash('sha256').update(content).digest('hex'),
      createdBy: USER_A,
    });
    return created.id;
  };

  beforeAll(async () => {
    processor = container.get<IImportUploadProcessor>(SYMBOL.IImportUploadProcessor);
    uploadRepository = container.get<IImportUploadRepository>(SYMBOL.IImportUploadRepository);
    await cleanupRecords();
    await cleanupSource();
    await cleanupProject();
    for (const id of USERS) {
      await global.prisma.users.upsert({ where: { id }, update: {}, create: { id, email: `${id}@example.com`, name: id, displayName: id } });
    }
    const project = await global.prisma.projects.create({
      data: { name: PROJECT_NAME, status: 'ACTIVE', startDate: utc('2027-01-01'), endDate: utc('2027-12-31') },
    });
    wbsId = (await global.prisma.wbs.create({ data: { name: WBS_NAME, projectId: project.id } })).id;
    const phase = await global.prisma.wbsPhase.create({ data: { wbsId, name: 'phase', code: 'P', seq: 1 } });
    taskId = (await global.prisma.wbsTask.create({ data: { taskNo: 'T-1', wbsId, phaseId: phase.id, name: 'task', status: 'IN_PROGRESS' } })).id;
  });

  beforeEach(async () => {
    await cleanupRecords();
    await cleanupSource();
    await global.prisma.workRecord.createMany({
      data: [
        // 取り込みで置き換わる（期間の中・ファイルに載っている人・ファイルに載っている WBS）
        { userId: USER_A, wbsId, taskId, date: utc('2027-01-05'), hours_worked: 1 },
        // 残る：期間の外
        { userId: USER_A, wbsId, taskId, date: utc('2027-02-01'), hours_worked: 2 },
        // 残る：ファイルに載っていない人
        { userId: USER_C, wbsId, taskId: null, date: utc('2027-01-05'), hours_worked: 3 },
      ],
    });
  });

  afterAll(async () => {
    await cleanupRecords();
    await cleanupSource();
    await global.prisma.importUpload.deleteMany({ where: { createdBy: USER_A } });
    await cleanupProject();
    await global.prisma.users.deleteMany({ where: { id: { in: USERS } } }).catch(() => { });
  });

  const STANDARD_FILE = [
    'userKey,date,projectKey,taskKey,hours',
    `${USER_A},2027-01-05,${WBS_NAME},T-1,7.5`,
    `${USER_A},2027-01-06,${WBS_NAME},NO-SUCH-TASK,4`,
    `${USER_B},2027-01-06,${WBS_NAME},,8`,
    `${USER_A},2027-01-06,社内業務,,3.5`,
  ].join('\n');

  it('標準形式どおりのファイルを、範囲（期間 × 載っている人 × 載っている WBS）の置き換えとして取り込む', async () => {
    const uploadId = await upload(STANDARD_FILE);

    const preview = await processor.preview(uploadId);

    expect(preview).toMatchObject({
      target: 'WORK_RECORD',
      period: { from: '2027-01-05', to: '2027-01-06' },
      importCount: 3,
      deleteCount: 1,
      canExecute: true,
      workRecord: {
        targetWbsNames: [WBS_NAME],
        unmatchedProjects: [{ key: '社内業務', rowCount: 1 }],
        unmatchedTasks: [{ key: `${WBS_NAME} / NO-SUCH-TASK`, rowCount: 1 }],
      },
    });
    // プレビューでは書き込まない
    expect(await findRecords()).toHaveLength(3);

    const result = await processor.execute(uploadId, preview.period!, preview.digest);

    expect(result).toMatchObject({ createdCount: 3, deletedCount: 1 });
    expect(await findRecords()).toEqual([
      `${USER_A} 2027-01-05 wbs=main task=T-1 7.5h`,
      `${USER_A} 2027-01-06 wbs=main task=null 4h`,
      `${USER_A} 2027-02-01 wbs=main task=T-1 2h`,
      `${USER_B} 2027-01-06 wbs=main task=null 8h`,
      `${USER_C} 2027-01-05 wbs=main task=null 3h`,
    ]);
  });

  it('同じファイルを2回取り込んでも、結果は同じ', async () => {
    for (let count = 0; count < 2; count++) {
      const uploadId = await upload(STANDARD_FILE);
      const preview = await processor.preview(uploadId);
      await processor.execute(uploadId, preview.period!, preview.digest);
    }

    expect(await findRecords()).toHaveLength(5);
  });

  it('利用者が対応づかない行があれば、何も書き込まない', async () => {
    const uploadId = await upload(`${STANDARD_FILE}\nNO-SUCH-USER,2027-01-06,${WBS_NAME},,1`);

    const preview = await processor.preview(uploadId);

    expect(preview.canExecute).toBe(false);
    expect(preview.unmatchedUsers).toEqual([{ key: 'NO-SUCH-USER', rowCount: 1 }]);
    await expect(processor.execute(uploadId, preview.period!, preview.digest)).rejects.toThrow('NO-SUCH-USER');
    expect(await findRecords()).toHaveLength(3);
  });

  it('送信元のマッピングとキーの対応表で、外部の列名・キー・書式のファイルを取り込む', async () => {
    const source = await global.prisma.importSource.create({ data: { name: SOURCE_NAME } });
    sourceId = source.id;
    await global.prisma.importMappingProfile.create({
      data: {
        sourceId,
        target: 'WORK_RECORD',
        definition: {
          readOptions: { delimiter: 'tab', encoding: 'utf8', headerRow: 1 },
          scopeUsers: 'IN_FILE',
          columns: {
            userKey: { kind: 'column', column: '社員番号' },
            date: { kind: 'column', column: '作業日', format: 'ymd_slash' },
            projectKey: { kind: 'column', column: '案件コード' },
            taskKey: { kind: 'column', column: '作業コード' },
            hours: { kind: 'column', column: '工数(分)', format: 'minute' },
          },
        },
      },
    });
    await global.prisma.externalKeyMapping.createMany({
      data: [
        { sourceId, kind: 'USER', externalKey: 'E-1001', internalId: USER_A },
        { sourceId, kind: 'PROJECT', externalKey: 'PJ-2027-001', internalId: String(wbsId) },
      ],
    });
    const uploadId = await upload(['社員番号\t作業日\t案件コード\t作業コード\t工数(分)', 'E-1001\t2027/01/05\tPJ-2027-001\tT-1\t90'].join('\n'), sourceId);

    const preview = await processor.preview(uploadId);
    expect(preview).toMatchObject({ sourceName: SOURCE_NAME, importCount: 1, deleteCount: 1, canExecute: true });
    await processor.execute(uploadId, preview.period!, preview.digest);

    expect(await findRecords()).toEqual([
      `${USER_A} 2027-01-05 wbs=main task=T-1 1.5h`,
      `${USER_A} 2027-02-01 wbs=main task=T-1 2h`,
      `${USER_C} 2027-01-05 wbs=main task=null 3h`,
    ]);
  });
});
