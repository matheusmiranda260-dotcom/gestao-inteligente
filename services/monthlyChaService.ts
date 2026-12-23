import { supabase } from '../supabaseClient';

export interface MonthlyChaEvaluation {
    id: string;
    employeeId: string;
    employeeName: string;
    month: string; // YYYY-MM (ex: '2026-12')
    evaluationDate: string; // YYYY-MM-DD (último dia útil do mês)
    conhecimento: number; // 0 a 5
    habilidade: number;   // 0 a 5
    atitude: number;      // 0 a 5
    resultados?: number;  // 0 a 5 (Resultados & Uso do App)
    media: number;        // média dos pilares (0 a 5)
    improvementPlan: string; // O que deve melhorar para o próximo mês
    strengths?: string;      // Pontos positivos (opcional)
    evaluator: string;
    updatedAt: string;
    // Ciência e resposta do colaborador
    acknowledgedAt?: string;
    acknowledgedBy?: string;
    employeeReply?: string;
}

const REMOTE_RECORD_ID = 'monthly_cha_evaluations_v1';
const LOCAL_STORAGE_KEY = 'ita_monthly_cha_evaluations_v1';

const MONTH_NAMES = [
    'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

export const getCurrentMonthKey = (): string => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

export const formatMonthLabel = (monthKey: string): string => {
    const m = monthKey.match(/^(\d{4})-(\d{2})$/);
    if (!m) return monthKey;
    const idx = parseInt(m[2], 10) - 1;
    return `${MONTH_NAMES[idx] || m[2]}/${m[1]}`;
};

export const formatMonthShort = (monthKey: string): string => {
    const m = monthKey.match(/^(\d{4})-(\d{2})$/);
    if (!m) return monthKey;
    const idx = parseInt(m[2], 10) - 1;
    const shortName = (MONTH_NAMES[idx] || m[2]).slice(0, 3);
    return `${shortName}/${m[1].slice(2)}`;
};

/** Calcula o último dia útil (segunda a sexta) de um mês YYYY-MM */
export const getLastBusinessDayOfMonth = (monthKey: string): string => {
    const m = monthKey.match(/^(\d{4})-(\d{2})$/);
    if (!m) return new Date().toISOString().slice(0, 10);
    const year = parseInt(m[1], 10);
    const month = parseInt(m[2], 10);
    // Dia 0 do mês seguinte = último dia do mês atual
    const d = new Date(year, month, 0);
    while (d.getDay() === 0 || d.getDay() === 6) {
        d.setDate(d.getDate() - 1);
    }
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const loadMonthlyChaEvaluations = async (): Promise<MonthlyChaEvaluation[]> => {
    try {
        const { data, error } = await supabase
            .from('pcp_shift_config')
            .select('work_days')
            .eq('id', REMOTE_RECORD_ID)
            .maybeSingle();

        if (!error && data?.work_days && Array.isArray(data.work_days.evaluations)) {
            const list = data.work_days.evaluations as MonthlyChaEvaluation[];
            try {
                localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(list));
            } catch {
                // ignore
            }
            return list;
        }
    } catch (e) {
        console.warn('[CHA] Falha ao carregar do Supabase, usando cache local:', e);
    }

    try {
        const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (cached) {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed)) return parsed as MonthlyChaEvaluation[];
        }
    } catch {
        // ignore
    }

    return [];
};

export const saveMonthlyChaEvaluations = async (evaluations: MonthlyChaEvaluation[]): Promise<void> => {
    try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(evaluations));
    } catch {
        // ignore
    }

    try {
        const { error } = await supabase
            .from('pcp_shift_config')
            .upsert({
                id: REMOTE_RECORD_ID,
                work_days: {
                    evaluations,
                    updatedAt: new Date().toISOString(),
                },
                updated_at: new Date().toISOString(),
            });
        if (error) {
            console.error('[CHA] Erro ao salvar no Supabase:', error);
        }
    } catch (e) {
        console.error('[CHA] Erro de rede ao salvar no Supabase:', e);
    }
};

export const upsertMonthlyChaEvaluation = async (input: {
    employeeId: string;
    employeeName: string;
    month: string;
    conhecimento: number;
    habilidade: number;
    atitude: number;
    resultados?: number;
    improvementPlan: string;
    strengths?: string;
    evaluator: string;
}): Promise<MonthlyChaEvaluation[]> => {
    const current = await loadMonthlyChaEvaluations();
    const hasResults = typeof input.resultados === 'number' && !isNaN(input.resultados);
    const media = hasResults
        ? Number(((input.conhecimento + input.habilidade + input.atitude + input.resultados!) / 4).toFixed(2))
        : Number(((input.conhecimento + input.habilidade + input.atitude) / 3).toFixed(2));
    const existingIdx = current.findIndex(
        e => e.employeeId === input.employeeId && e.month === input.month
    );

    const prevRecord = existingIdx >= 0 ? current[existingIdx] : null;
    const record: MonthlyChaEvaluation = {
        id: prevRecord ? prevRecord.id : `cha-${input.employeeId}-${input.month}`,
        employeeId: input.employeeId,
        employeeName: input.employeeName,
        month: input.month,
        evaluationDate: getLastBusinessDayOfMonth(input.month),
        conhecimento: input.conhecimento,
        habilidade: input.habilidade,
        atitude: input.atitude,
        resultados: hasResults ? input.resultados : undefined,
        media,
        improvementPlan: input.improvementPlan.trim(),
        strengths: input.strengths?.trim() || undefined,
        evaluator: input.evaluator,
        updatedAt: new Date().toISOString(),
        acknowledgedAt: prevRecord?.acknowledgedAt,
        acknowledgedBy: prevRecord?.acknowledgedBy,
        employeeReply: prevRecord?.employeeReply,
    };

    const next = existingIdx >= 0
        ? current.map((e, i) => (i === existingIdx ? record : e))
        : [record, ...current];

    await saveMonthlyChaEvaluations(next);
    return next;
};

export const acknowledgeMonthlyChaEvaluation = async (
    evaluationId: string,
    reply: string,
    acknowledgedBy: string
): Promise<MonthlyChaEvaluation[]> => {
    const current = await loadMonthlyChaEvaluations();
    const nowIso = new Date().toISOString();
    const next = current.map(ev =>
        ev.id === evaluationId
            ? {
                  ...ev,
                  acknowledgedAt: nowIso,
                  acknowledgedBy,
                  employeeReply: reply.trim(),
              }
            : ev
    );
    await saveMonthlyChaEvaluations(next);
    return next;
};

export const deleteMonthlyChaEvaluation = async (id: string): Promise<MonthlyChaEvaluation[]> => {
    const current = await loadMonthlyChaEvaluations();
    const next = current.filter(e => e.id !== id);
    await saveMonthlyChaEvaluations(next);
    return next;
};
