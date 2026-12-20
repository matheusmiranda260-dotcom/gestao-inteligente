import { supabase } from '../supabaseClient';

export interface QlpGaugeSpec {
    id: string;
    code: string;        // Ex: '34000000'
    label: string;       // Ex: '3,4 mm'
    diameterMm: number;  // Ex: 3.4
    minMass: number;     // kg/m (f Norma)
    maxMass: number;     // kg/m
}

export interface QlpNormLimits {
    minLE: number;           // 600 MPa
    minLR: number;           // 660 MPa
    minRelacao: number;      // 1.05
    minAlongamento: number;  // 5 %
    minSamples: number;      // 30
    maxSamples: number;      // 200
}

export interface QlpSample {
    id: string;
    date: string;            // YYYY-MM-DD
    quarter: string;         // Ex: '2026-Q3'
    gaugeCode: string;       // Matches QlpGaugeSpec.code
    corrida: string;
    lote: string;
    massa: number;           // kg/m
    le: number;              // MPa
    lr: number;              // MPa
    relacao: number;         // LR / LE
    alongamento: number;     // %
    dobramento: 'C' | 'NC';
    notes?: string;
    createdBy?: string;
}

export interface QlpState {
    responsible: string;
    normLimits: QlpNormLimits;
    gaugeSpecs: QlpGaugeSpec[];
    samples: QlpSample[];
}

export interface QlpSampleEvaluation {
    validCode: boolean;
    massMinOk: boolean;
    massMaxOk: boolean;
    leOk: boolean;
    lrOk: boolean;
    relacaoOk: boolean;
    alongamentoOk: boolean;
    dobramentoOk: boolean;
    approved: boolean;
    failedReasons: string[];
}

export type QlpStatus = 'C' | 'NC' | 'NA';

export interface QlpMetricResult {
    fNorma: number;
    mean: number;    // M
    stdDev: number;  // σ (desvio padrão populacional - DESVPAD.P)
    k: number;       // Índice de aceitabilidade ABNT NBR 7480
    qlp: number;     // f + (k * σ)
    status: QlpStatus; // M >= QLP => C, senão NC (ou NA se n < 30)
}

export interface QlpGaugeSummary {
    spec: QlpGaugeSpec;
    totalSamples: number;
    approvedCount: number;
    usedForQlpCount: number;
    rejectedCount: number;
    ncCounts: {
        massMin: number;
        massMax: number;
        le: number;
        lr: number;
        relacao: number;
        alongamento: number;
        dobramento: number;
    };
    k: number;
    massa: QlpMetricResult;
    le: QlpMetricResult;
    lr: QlpMetricResult;
    relacao: QlpMetricResult;
    alongamento: QlpMetricResult;
    dobramentoOk: boolean;
    overallStatus: QlpStatus;
}

const REMOTE_RECORD_ID = 'qlp_statistical_control_v1';
const LOCAL_STORAGE_KEY = 'ita_qlp_statistical_v1';

export const DEFAULT_NORM_LIMITS: QlpNormLimits = {
    minLE: 600,
    minLR: 660,
    minRelacao: 1.05,
    minAlongamento: 5,
    minSamples: 30,
    maxSamples: 200,
};

export const DEFAULT_GAUGE_SPECS: QlpGaugeSpec[] = [
    { id: 'g-34', code: '34000000', label: '3,4 mm', diameterMm: 3.4, minMass: 0.067, maxMass: 0.076 },
    { id: 'g-38', code: '38000000', label: '3,8 mm', diameterMm: 3.8, minMass: 0.084, maxMass: 0.094 },
    { id: 'g-42', code: '42000000', label: '4,2 mm', diameterMm: 4.2, minMass: 0.102, maxMass: 0.115 },
    { id: 'g-50', code: '50000000', label: '5,0 mm', diameterMm: 5.0, minMass: 0.145, maxMass: 0.163 },
    { id: 'g-60', code: '60000000', label: '6,0 mm', diameterMm: 6.0, minMass: 0.209, maxMass: 0.235 },
    { id: 'g-70', code: '70000000', label: '7,0 mm', diameterMm: 7.0, minMass: 0.284, maxMass: 0.320 },
    { id: 'g-80', code: '80000000', label: '8,0 mm', diameterMm: 8.0, minMass: 0.371, maxMass: 0.418 },
];

/**
 * Índice de Aceitabilidade k conforme ABNT NBR 7480 / PE-005.17
 * Nível de aceitação de 95% (p = 0,95) com intervalo de confiança de 90% (1 - α = 0,90).
 * Válido para n entre 30 e 200 amostras.
 */
export const getAbntFactorK = (n: number): number => {
    if (n < 30) return 0;
    const clamped = Math.min(200, Math.floor(n));
    let k: number;
    if (clamped <= 40) {
        k = 2.080 - (clamped - 30) * 0.007;
    } else if (clamped <= 60) {
        k = 2.010 - (clamped - 40) * 0.004;
    } else if (clamped <= 70) {
        k = 1.930 - (clamped - 60) * 0.003;
    } else if (clamped <= 80) {
        k = 1.900 - (clamped - 70) * 0.001;
    } else if (clamped <= 90) {
        k = 1.890 - (clamped - 80) * 0.002;
    } else if (clamped <= 100) {
        k = 1.870 - (clamped - 90) * 0.001;
    } else if (clamped <= 150) {
        k = 1.860 - (clamped - 100) * 0.0008;
    } else {
        k = 1.820 - (clamped - 150) * 0.0006;
    }
    return Number(k.toFixed(4));
};

export const dateToQuarter = (isoDate: string): string => {
    const match = isoDate.match(/^(\d{4})-(\d{2})/);
    if (!match) {
        const now = new Date();
        const q = Math.floor(now.getMonth() / 3) + 1;
        return `${now.getFullYear()}-Q${q}`;
    }
    const year = match[1];
    const month = parseInt(match[2], 10);
    const q = Math.min(4, Math.max(1, Math.ceil(month / 3)));
    return `${year}-Q${q}`;
};

export const formatQuarterLabel = (quarter: string): string => {
    if (quarter === 'ALL') return 'Todos os Períodos (Acumulado)';
    const m = quarter.match(/^(\d{4})-Q([1-4])$/);
    if (!m) return quarter;
    return `${m[2]}º Trimestre ${m[1]}`;
};

export const getCurrentQuarter = (): string => {
    const now = new Date();
    const q = Math.floor(now.getMonth() / 3) + 1;
    return `${now.getFullYear()}-Q${q}`;
};

export const evaluateSample = (
    sample: QlpSample,
    gaugeSpecs: QlpGaugeSpec[],
    limits: QlpNormLimits
): QlpSampleEvaluation => {
    const spec = gaugeSpecs.find(g => g.code === sample.gaugeCode);
    const validCode = !!spec;
    const massMinOk = spec ? sample.massa >= spec.minMass : false;
    const massMaxOk = spec ? sample.massa <= spec.maxMass : false;
    const leOk = sample.le >= limits.minLE;
    const lrOk = sample.lr >= limits.minLR;
    const relacaoOk = sample.relacao >= limits.minRelacao;
    const alongamentoOk = sample.alongamento >= limits.minAlongamento;
    const dobramentoOk = sample.dobramento === 'C';

    const failedReasons: string[] = [];
    if (!validCode) failedReasons.push('Bitola não cadastrada');
    if (validCode && !massMinOk) failedReasons.push('Massa < Mín');
    if (validCode && !massMaxOk) failedReasons.push('Massa > Máx');
    if (!leOk) failedReasons.push(`LE < ${limits.minLE}`);
    if (!lrOk) failedReasons.push(`LR < ${limits.minLR}`);
    if (!relacaoOk) failedReasons.push(`Relação < ${limits.minRelacao}`);
    if (!alongamentoOk) failedReasons.push(`Along. < ${limits.minAlongamento}%`);
    if (!dobramentoOk) failedReasons.push('Dobramento NC');

    const approved =
        validCode &&
        massMinOk &&
        massMaxOk &&
        leOk &&
        lrOk &&
        relacaoOk &&
        alongamentoOk &&
        dobramentoOk;

    return {
        validCode,
        massMinOk,
        massMaxOk,
        leOk,
        lrOk,
        relacaoOk,
        alongamentoOk,
        dobramentoOk,
        approved,
        failedReasons,
    };
};

const calcMean = (values: number[]): number => {
    if (values.length === 0) return 0;
    return values.reduce((acc, v) => acc + v, 0) / values.length;
};

/** Desvio Padrão Populacional (equivalente a DESVPAD.P / STDEV.P conforme ABNT NBR 7480) */
const calcStdDevP = (values: number[], mean: number): number => {
    if (values.length === 0) return 0;
    const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length;
    return Math.sqrt(variance);
};

const buildMetric = (
    values: number[],
    fNorma: number,
    k: number,
    minSamples: number
): QlpMetricResult => {
    const n = values.length;
    const mean = calcMean(values);
    const stdDev = calcStdDevP(values, mean);
    const qlp = n >= minSamples ? fNorma + k * stdDev : fNorma;
    // Regra oficial ABNT NBR 7480 / MTO 005 item 1.4.2: M >= f + k * σ (ou seja, M >= QLP)
    const status: QlpStatus = n < minSamples ? 'NA' : mean >= qlp ? 'C' : 'NC';

    return { fNorma, mean, stdDev, k, qlp, status };
};

export const computeGaugeSummaries = (
    samples: QlpSample[],
    gaugeSpecs: QlpGaugeSpec[],
    limits: QlpNormLimits
): QlpGaugeSummary[] => {
    return gaugeSpecs.map(spec => {
        const gaugeSamples = samples.filter(s => s.gaugeCode === spec.code);
        const evaluated = gaugeSamples.map(s => ({
            sample: s,
            eval: evaluateSample(s, gaugeSpecs, limits),
        }));

        const ncCounts = {
            massMin: evaluated.filter(e => !e.eval.massMinOk).length,
            massMax: evaluated.filter(e => !e.eval.massMaxOk).length,
            le: evaluated.filter(e => !e.eval.leOk).length,
            lr: evaluated.filter(e => !e.eval.lrOk).length,
            relacao: evaluated.filter(e => !e.eval.relacaoOk).length,
            alongamento: evaluated.filter(e => !e.eval.alongamentoOk).length,
            dobramento: evaluated.filter(e => !e.eval.dobramentoOk).length,
        };

        const approvedItems = evaluated.filter(e => e.eval.approved).map(e => e.sample);
        // ABNT: máximo de 200 amostras para avaliação estatística (pega as 200 mais recentes se exceder)
        const sortedApproved = [...approvedItems].sort((a, b) => b.date.localeCompare(a.date));
        const usedForQlp = sortedApproved.slice(0, limits.maxSamples);

        const n = usedForQlp.length;
        const k = getAbntFactorK(n);

        const massa = buildMetric(usedForQlp.map(s => s.massa), spec.minMass, k, limits.minSamples);
        const le = buildMetric(usedForQlp.map(s => s.le), limits.minLE, k, limits.minSamples);
        const lr = buildMetric(usedForQlp.map(s => s.lr), limits.minLR, k, limits.minSamples);
        const relacao = buildMetric(usedForQlp.map(s => s.relacao), limits.minRelacao, k, limits.minSamples);
        const alongamento = buildMetric(usedForQlp.map(s => s.alongamento), limits.minAlongamento, k, limits.minSamples);
        const dobramentoOk = ncCounts.dobramento === 0;

        let overallStatus: QlpStatus = 'NA';
        if (n >= limits.minSamples) {
            const allC =
                massa.status === 'C' &&
                le.status === 'C' &&
                lr.status === 'C' &&
                relacao.status === 'C' &&
                alongamento.status === 'C';
            overallStatus = allC ? 'C' : 'NC';
        }

        return {
            spec,
            totalSamples: gaugeSamples.length,
            approvedCount: approvedItems.length,
            usedForQlpCount: n,
            rejectedCount: gaugeSamples.length - approvedItems.length,
            ncCounts,
            k,
            massa,
            le,
            lr,
            relacao,
            alongamento,
            dobramentoOk,
            overallStatus,
        };
    });
};

/** Parse flexible numeric input (accepts "682,15" or "682.15") */
export const parsePtNumber = (raw: string): number => {
    const cleaned = String(raw || '').trim().replace(/\s+/g, '');
    if (!cleaned) return NaN;
    // If contains both '.' and ',', assume Brazilian format 1.234,56
    if (cleaned.includes('.') && cleaned.includes(',')) {
        return Number(cleaned.replace(/\./g, '').replace(',', '.'));
    }
    return Number(cleaned.replace(',', '.'));
};

/** Match bitola code or diameter text like "3,4", "3.4 mm", "34000000" to a QlpGaugeSpec.code */
export const resolveGaugeCode = (raw: string, specs: QlpGaugeSpec[]): string => {
    const clean = String(raw || '').trim().toLowerCase().replace('mm', '').trim();
    const byCode = specs.find(s => s.code.toLowerCase() === clean);
    if (byCode) return byCode.code;

    const num = parsePtNumber(clean);
    if (!Number.isNaN(num)) {
        const byDiam = specs.find(s => Math.abs(s.diameterMm - num) < 0.05);
        if (byDiam) return byDiam.code;
    }
    return String(raw || '').trim();
};

/** Parse Brazilian or ISO date (e.g. "20/10/2026" or "2026-10-20") into YYYY-MM-DD */
export const parseFlexibleDate = (raw: string): string => {
    const s = String(raw || '').trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const br = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (br) {
        const dd = br[1].padStart(2, '0');
        const mm = br[2].padStart(2, '0');
        const yyyy = br[3].length === 2 ? `20${br[3]}` : br[3];
        return `${yyyy}-${mm}-${dd}`;
    }
    return new Date().toISOString().slice(0, 10);
};

export const formatDateBR = (iso?: string): string => {
    if (!iso) return '—';
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return iso;
    return `${m[3]}/${m[2]}/${m[1]}`;
};

export const formatNumBR = (val: number, decimals = 2): string => {
    if (!Number.isFinite(val)) return '—';
    return val.toLocaleString('pt-BR', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
    });
};

export const DEFAULT_QLP_STATE: QlpState = {
    responsible: '',
    normLimits: { ...DEFAULT_NORM_LIMITS },
    gaugeSpecs: DEFAULT_GAUGE_SPECS.map(g => ({ ...g })),
    samples: [],
};

export const loadQlpState = async (): Promise<QlpState> => {
    try {
        const { data, error } = await supabase
            .from('pcp_shift_config')
            .select('work_days')
            .eq('id', REMOTE_RECORD_ID)
            .maybeSingle();

        if (!error && data?.work_days && typeof data.work_days === 'object') {
            const state: QlpState = {
                responsible: data.work_days.responsible || '',
                normLimits: { ...DEFAULT_NORM_LIMITS, ...(data.work_days.normLimits || {}) },
                gaugeSpecs: Array.isArray(data.work_days.gaugeSpecs) && data.work_days.gaugeSpecs.length > 0
                    ? data.work_days.gaugeSpecs
                    : DEFAULT_GAUGE_SPECS.map(g => ({ ...g })),
                samples: Array.isArray(data.work_days.samples) ? data.work_days.samples : [],
            };
            try {
                localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
            } catch {
                // ignore
            }
            return state;
        }
    } catch (e) {
        console.warn('[QLP] Falha ao carregar do Supabase, tentando cache local:', e);
    }

    try {
        const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (cached) {
            const parsed = JSON.parse(cached);
            return {
                responsible: parsed.responsible || '',
                normLimits: { ...DEFAULT_NORM_LIMITS, ...(parsed.normLimits || {}) },
                gaugeSpecs: Array.isArray(parsed.gaugeSpecs) && parsed.gaugeSpecs.length > 0
                    ? parsed.gaugeSpecs
                    : DEFAULT_GAUGE_SPECS.map(g => ({ ...g })),
                samples: Array.isArray(parsed.samples) ? parsed.samples : [],
            };
        }
    } catch {
        // ignore
    }

    return {
        ...DEFAULT_QLP_STATE,
        normLimits: { ...DEFAULT_NORM_LIMITS },
        gaugeSpecs: DEFAULT_GAUGE_SPECS.map(g => ({ ...g })),
        samples: [],
    };
};

export const saveQlpState = async (state: QlpState): Promise<void> => {
    try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
    } catch {
        // ignore
    }

    try {
        const { error } = await supabase
            .from('pcp_shift_config')
            .upsert({
                id: REMOTE_RECORD_ID,
                work_days: {
                    ...state,
                    updatedAt: new Date().toISOString(),
                },
                updated_at: new Date().toISOString(),
            });
        if (error) {
            console.error('[QLP] Erro ao salvar no Supabase:', error);
        }
    } catch (e) {
        console.error('[QLP] Erro de rede ao salvar no Supabase:', e);
    }
};
