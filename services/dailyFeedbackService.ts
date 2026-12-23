import { supabase } from '../supabaseClient';

export type DailyFeedbackType = 'elogio' | 'alerta';

export type DailyFeedbackCategory =
    | 'seguranca'
    | 'organizacao'
    | 'disciplina'
    | 'producao'
    | 'equipe'
    | 'app';

export const FEEDBACK_CATEGORIES: Array<{
    id: DailyFeedbackCategory;
    label: string;
    emoji: string;
}> = [
    { id: 'seguranca', label: 'Segurança / EPI', emoji: '🦺' },
    { id: 'organizacao', label: 'Organização / 5S', emoji: '🧹' },
    { id: 'disciplina', label: 'Disciplina / Postura', emoji: '🎯' },
    { id: 'producao', label: 'Produção / Resultado', emoji: '🏭' },
    { id: 'app', label: 'Uso do App', emoji: '📱' },
    { id: 'equipe', label: 'Trabalho em Equipe', emoji: '🤝' },
];

export interface EmployeeDailyFeedback {
    id: string;
    employeeId: string;
    employeeName: string;
    month: string; // YYYY-MM
    type: DailyFeedbackType;
    category: DailyFeedbackCategory;
    points: number; // positivo (+0.2, +0.5, +1.0) ou negativo (-0.2, -0.5, -1.0)
    description: string;
    createdBy: string;
    createdAt: string;
    acknowledgedAt?: string;
}

const REMOTE_RECORD_ID = 'employee_daily_feedbacks_v1';
const LOCAL_STORAGE_KEY = 'ita_employee_daily_feedbacks_v1';

export const getFeedbackCategoryMeta = (id: DailyFeedbackCategory) =>
    FEEDBACK_CATEGORIES.find(c => c.id === id) || FEEDBACK_CATEGORIES[0];

export const loadDailyFeedbacks = async (): Promise<EmployeeDailyFeedback[]> => {
    try {
        const { data, error } = await supabase
            .from('pcp_shift_config')
            .select('work_days')
            .eq('id', REMOTE_RECORD_ID)
            .maybeSingle();

        if (!error && data?.work_days && Array.isArray(data.work_days.feedbacks)) {
            const list = data.work_days.feedbacks as EmployeeDailyFeedback[];
            try {
                localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(list));
            } catch {
                // ignore
            }
            return list;
        }
    } catch (e) {
        console.warn('[DailyFeedback] Falha ao carregar do Supabase, usando cache local:', e);
    }

    try {
        const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (cached) {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed)) return parsed as EmployeeDailyFeedback[];
        }
    } catch {
        // ignore
    }

    return [];
};

const saveDailyFeedbacks = async (feedbacks: EmployeeDailyFeedback[]): Promise<void> => {
    try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(feedbacks));
    } catch {
        // ignore
    }

    try {
        const { error } = await supabase.from('pcp_shift_config').upsert({
            id: REMOTE_RECORD_ID,
            work_days: {
                feedbacks,
                updatedAt: new Date().toISOString(),
            },
            updated_at: new Date().toISOString(),
        });
        if (error) {
            console.error('[DailyFeedback] Erro ao salvar no Supabase:', error);
        }
    } catch (e) {
        console.error('[DailyFeedback] Erro de rede ao salvar no Supabase:', e);
    }
};

export const createDailyFeedback = async (input: {
    employeeId: string;
    employeeName: string;
    month?: string;
    type: DailyFeedbackType;
    category: DailyFeedbackCategory;
    pointsMagnitude: number; // sempre positivo (ex: 0.2, 0.5, 1.0)
    description: string;
    createdBy: string;
}): Promise<EmployeeDailyFeedback[]> => {
    const now = new Date();
    const month =
        input.month ||
        `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const signedPoints =
        input.type === 'elogio'
            ? Math.abs(input.pointsMagnitude)
            : -Math.abs(input.pointsMagnitude);

    const record: EmployeeDailyFeedback = {
        id: `fb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        employeeId: input.employeeId,
        employeeName: input.employeeName,
        month,
        type: input.type,
        category: input.category,
        points: Number(signedPoints.toFixed(2)),
        description: input.description.trim(),
        createdBy: input.createdBy,
        createdAt: now.toISOString(),
    };

    const current = await loadDailyFeedbacks();
    const next = [record, ...current];
    await saveDailyFeedbacks(next);
    return next;
};

export const acknowledgeDailyFeedback = async (id: string): Promise<EmployeeDailyFeedback[]> => {
    const current = await loadDailyFeedbacks();
    const nowIso = new Date().toISOString();
    const next = current.map(f => (f.id === id ? { ...f, acknowledgedAt: nowIso } : f));
    await saveDailyFeedbacks(next);
    return next;
};

export const deleteDailyFeedback = async (id: string): Promise<EmployeeDailyFeedback[]> => {
    const current = await loadDailyFeedbacks();
    const next = current.filter(f => f.id !== id);
    await saveDailyFeedbacks(next);
    return next;
};
