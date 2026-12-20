import { supabase } from '../supabaseClient';
import {
    loadQlpState,
    saveQlpState,
    resolveGaugeCode,
    dateToQuarter,
    evaluateSample,
    QlpSample,
} from './statisticalControlService';

export interface LabLotTest {
    id: string;
    orderId: string;
    orderNumber: string;
    machine: string;
    lotId: string;
    lote: string;
    corrida: string;
    fornecedor: string;
    targetBitola: string;
    date: string; // YYYY-MM-DD
    massaLinear: number; // kg/m
    bitolaMm: number; // mm
    le: number; // MPa
    lr: number; // MPa (RT)
    relacao: number; // LR / LE
    alongamento: number; // %
    dobramento: 'C' | 'NC';
    caracteristicaGeometrica: 'C' | 'NC';
    verificacaoMarcacao: 'C' | 'NC';
    approved: boolean;
    failedReasons: string[];
    operatorLab: string;
    notes?: string;
    updatedAt: string;
}

const REMOTE_RECORD_ID = 'lab_op_tests_v1';
const LOCAL_STORAGE_KEY = 'ita_lab_op_tests_v1';

/** Calcula diâmetro (mm) aproximado a partir da massa linear (kg/m) do aço (ρ = 7850 kg/m³) */
export const calcDiameterFromLinearMass = (massaKgPerM: number): number => {
    if (!Number.isFinite(massaKgPerM) || massaKgPerM <= 0) return 0;
    // m = ρ * π * (d/2)^2 => d(mm) = sqrt(m / 0.006165375)
    return Number(Math.sqrt(massaKgPerM / 0.006165375).toFixed(2));
};

export const loadLabLotTests = async (): Promise<LabLotTest[]> => {
    try {
        const { data, error } = await supabase
            .from('pcp_shift_config')
            .select('work_days')
            .eq('id', REMOTE_RECORD_ID)
            .maybeSingle();

        if (!error && data?.work_days && Array.isArray(data.work_days.tests)) {
            const tests = data.work_days.tests as LabLotTest[];
            try {
                localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(tests));
            } catch {
                // ignore
            }
            return tests;
        }
    } catch (e) {
        console.warn('[LabKanban] Falha ao carregar do Supabase, usando cache local:', e);
    }

    try {
        const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (cached) {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed)) return parsed as LabLotTest[];
        }
    } catch {
        // ignore
    }

    return [];
};

export const saveLabLotTests = async (tests: LabLotTest[]): Promise<void> => {
    try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(tests));
    } catch {
        // ignore
    }

    try {
        const { error } = await supabase
            .from('pcp_shift_config')
            .upsert({
                id: REMOTE_RECORD_ID,
                work_days: {
                    tests,
                    updatedAt: new Date().toISOString(),
                },
                updated_at: new Date().toISOString(),
            });
        if (error) {
            console.error('[LabKanban] Erro ao salvar no Supabase:', error);
        }
    } catch (e) {
        console.error('[LabKanban] Erro de rede ao salvar no Supabase:', e);
    }
};

/** Converte um LabLotTest em QlpSample compatível com Controle Estatístico (ABNT NBR 7480) */
export const labTestToQlpSample = (test: LabLotTest, gaugeCode: string): QlpSample => ({
    id: `labtest-${test.id}`,
    date: test.date,
    quarter: dateToQuarter(test.date),
    gaugeCode,
    corrida: test.corrida || '',
    lote: test.lote || '',
    massa: test.massaLinear,
    le: test.le,
    lr: test.lr,
    relacao: test.relacao,
    alongamento: test.alongamento,
    dobramento: test.dobramento,
    notes: `OP #${test.orderNumber} (${test.machine}) — Lab: ${test.operatorLab}`,
    createdBy: test.operatorLab,
});

/** Salva ou atualiza o ensaio no Laboratório E sincroniza automaticamente no Controle Estatístico (QLP) */
export const upsertLabLotTestAndSyncQlp = async (
    test: LabLotTest,
    allExistingTests?: LabLotTest[]
): Promise<LabLotTest[]> => {
    const current = allExistingTests ? [...allExistingTests] : await loadLabLotTests();
    const idx = current.findIndex(
        t =>
            t.id === test.id ||
            (t.orderId === test.orderId && t.lotId === test.lotId && test.lotId !== '')
    );

    const next = idx >= 0
        ? current.map((t, i) => (i === idx ? test : t))
        : [test, ...current];

    await saveLabLotTests(next);

    // Sincronizar automaticamente com Controle Estatístico (QLP)
    try {
        const qlpState = await loadQlpState();
        const gaugeCode = resolveGaugeCode(test.targetBitola, qlpState.gaugeSpecs);
        const sample = labTestToQlpSample(test, gaugeCode);
        const sampleIdx = qlpState.samples.findIndex(s => s.id === sample.id);
        const nextSamples = sampleIdx >= 0
            ? qlpState.samples.map((s, i) => (i === sampleIdx ? sample : s))
            : [sample, ...qlpState.samples];
        await saveQlpState({ ...qlpState, samples: nextSamples });
    } catch (e) {
        console.warn('[LabKanban] Erro ao sincronizar com QLP:', e);
    }

    return next;
};

/** Remove um ensaio do Laboratório e também do QLP */
export const deleteLabLotTestAndSyncQlp = async (
    testId: string,
    allExistingTests?: LabLotTest[]
): Promise<LabLotTest[]> => {
    const current = allExistingTests ? [...allExistingTests] : await loadLabLotTests();
    const next = current.filter(t => t.id !== testId);
    await saveLabLotTests(next);

    try {
        const qlpState = await loadQlpState();
        const targetSampleId = `labtest-${testId}`;
        if (qlpState.samples.some(s => s.id === targetSampleId)) {
            await saveQlpState({
                ...qlpState,
                samples: qlpState.samples.filter(s => s.id !== targetSampleId),
            });
        }
    } catch (e) {
        console.warn('[LabKanban] Erro ao remover do QLP:', e);
    }

    return next;
};

/** Sincroniza todos os ensaios do Laboratório para o Controle Estatístico (QLP) */
export const syncAllLabTestsToQlp = async (): Promise<number> => {
    const [tests, qlpState] = await Promise.all([loadLabLotTests(), loadQlpState()]);
    if (tests.length === 0) return 0;

    let addedOrUpdated = 0;
    const sampleMap = new Map<string, QlpSample>();
    qlpState.samples.forEach(s => sampleMap.set(s.id, s));

    for (const test of tests) {
        const gaugeCode = resolveGaugeCode(test.targetBitola, qlpState.gaugeSpecs);
        const sample = labTestToQlpSample(test, gaugeCode);
        sampleMap.set(sample.id, sample);
        addedOrUpdated++;
    }

    const nextSamples = Array.from(sampleMap.values()).sort((a, b) => b.date.localeCompare(a.date));
    await saveQlpState({ ...qlpState, samples: nextSamples });
    return addedOrUpdated;
};

/** Valida os 7 critérios da NBR 7480 + Caract. Geométrica + Marcação */
export const validateLabLotTest = async (input: {
    targetBitola: string;
    date: string;
    corrida: string;
    lote: string;
    massaLinear: number;
    le: number;
    lr: number;
    relacao: number;
    alongamento: number;
    dobramento: 'C' | 'NC';
    caracteristicaGeometrica: 'C' | 'NC';
    verificacaoMarcacao: 'C' | 'NC';
}): Promise<{ approved: boolean; failedReasons: string[] }> => {
    const qlpState = await loadQlpState();
    const gaugeCode = resolveGaugeCode(input.targetBitola, qlpState.gaugeSpecs);
    const ev = evaluateSample(
        {
            id: 'check',
            date: input.date,
            quarter: dateToQuarter(input.date),
            gaugeCode,
            corrida: input.corrida,
            lote: input.lote,
            massa: input.massaLinear,
            le: input.le,
            lr: input.lr,
            relacao: input.relacao,
            alongamento: input.alongamento,
            dobramento: input.dobramento,
        },
        qlpState.gaugeSpecs,
        qlpState.normLimits
    );

    const reasons = [...ev.failedReasons];
    if (input.caracteristicaGeometrica !== 'C') reasons.push('Caract. Geométrica NC');
    if (input.verificacaoMarcacao !== 'C') reasons.push('Verif. Marcação NC');

    return {
        approved: ev.approved && input.caracteristicaGeometrica === 'C' && input.verificacaoMarcacao === 'C',
        failedReasons: reasons,
    };
};

/** Encontra o ensaio de laboratório correspondente a uma linha da OP Trefila */
export const findLabTestForOpLot = (
    tests: LabLotTest[],
    orderId: string,
    orderNumber: string,
    lotId?: string,
    lote?: string
): LabLotTest | undefined => {
    const cleanOrderNum = String(orderNumber || '').trim();
    const cleanLote = String(lote || '').trim().toLowerCase();

    return tests.find(t => {
        const sameOrder =
            (orderId && t.orderId === orderId) ||
            (cleanOrderNum && String(t.orderNumber || '').trim() === cleanOrderNum);
        if (!sameOrder) return false;
        if (lotId && t.lotId && t.lotId === lotId) return true;
        if (cleanLote && String(t.lote || '').trim().toLowerCase() === cleanLote) return true;
        return false;
    });
};
