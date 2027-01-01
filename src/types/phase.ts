export type PhaseTemplate = {
    id: number
    name: string
    code: string
    seq: number
}

/** 案件分析：基準の工程に対する工数の係数 */
export type PhaseCoefficient = {
    templateId: number | null;
    phaseName: string;
    phaseCode: string;
    totalHours: number;
    coefficient: number | null;
    wbsCount: number;
    isBase: boolean;
};

/** 案件分析：全体の工数に対する工程の割合 */
export type PhaseProportion = {
    templateId: number | null;
    phaseName: string;
    phaseCode: string;
    totalHours: number;
    proportion: number;
    customProportion?: number | null;
};
