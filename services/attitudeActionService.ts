import { supabase } from '../supabaseClient';

export type AttitudeActionCategory =
    | 'sugestao'
    | 'melhoria'
    | 'limpeza'
    | 'organizacao'
    | 'seguranca'
    | 'equipe';

export interface AttitudeCategoryOption {
    id: AttitudeActionCategory;
    label: string;
    emoji: string;
    hint: string;
}

export const ATTITUDE_CATEGORIES: AttitudeCategoryOption[] = [
    { id: 'sugestao', label: 'Sugestão', emoji: '💡', hint: 'Ideia para melhorar processo ou máquina' },
    { id: 'melhoria', label: 'Melhoria Feita', emoji: '🛠️', hint: 'Algo que você já ajustou ou resolveu' },
    { id: 'limpeza', label: 'Limpeza', emoji: '🧹', hint: 'Limpeza de máquina, área ou bancada' },
    { id: 'organizacao', label: 'Organização 5S', emoji: '📦', hint: 'Organização de ferramentas, rolos ou setor' },
    { id: 'seguranca', label: 'Segurança', emoji: '🦺', hint: 'Prevenção de risco ou cuidado com EPI' },
    { id: 'equipe', label: 'Ajuda Equipe', emoji: '🤝', hint: 'Apoio a colega ou trabalho em equipe' },
];

export type AttitudeActionStatus = 'pendente' | 'aprovada' | 'recusada';

export interface EmployeeAttitudeAction {
    id: string;
    employeeId: string;
    employeeName: string;
    sector?: string;
    month: string; // YYYY-MM
    category: AttitudeActionCategory;
    description: string;
    photoUrl?: string;
    createdAt: string;
    status: AttitudeActionStatus;
    bonusPoints: number; // Pontos extras na Atitude (ex: 0.2, 0.5, 1.0)
    managerFeedback?: string;
    reviewedBy?: string;
    reviewedAt?: string;
}

const REMOTE_RECORD_ID = 'employee_attitude_actions_v1';
const LOCAL_STORAGE_KEY = 'ita_employee_attitude_actions_v1';

export const getCategoryMeta = (id: AttitudeActionCategory): AttitudeCategoryOption =>
    ATTITUDE_CATEGORIES.find(c => c.id === id) || ATTITUDE_CATEGORIES[0];

export const loadAttitudeActions = async (): Promise<EmployeeAttitudeAction[]> => {
    try {
        const { data, error } = await supabase
            .from('pcp_shift_config')
            .select('work_days')
            .eq('id', REMOTE_RECORD_ID)
            .maybeSingle();

        if (!error && data?.work_days && Array.isArray(data.work_days.actions)) {
            const list = data.work_days.actions as EmployeeAttitudeAction[];
            try {
                localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(list));
            } catch {
                // ignore
            }
            return list;
        }
    } catch (e) {
        console.warn('[AttitudeActions] Falha ao carregar do Supabase, usando cache local:', e);
    }

    try {
        const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (cached) {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed)) return parsed as EmployeeAttitudeAction[];
        }
    } catch {
        // ignore
    }

    return [];
};

const saveAttitudeActions = async (actions: EmployeeAttitudeAction[]): Promise<void> => {
    try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(actions));
    } catch {
        // ignore
    }

    try {
        const { error } = await supabase
            .from('pcp_shift_config')
            .upsert({
                id: REMOTE_RECORD_ID,
                work_days: {
                    actions,
                    updatedAt: new Date().toISOString(),
                },
                updated_at: new Date().toISOString(),
            });
        if (error) {
            console.error('[AttitudeActions] Erro ao salvar no Supabase:', error);
        }
    } catch (e) {
        console.error('[AttitudeActions] Erro de rede ao salvar no Supabase:', e);
    }
};

export const createAttitudeAction = async (input: {
    employeeId: string;
    employeeName: string;
    sector?: string;
    category: AttitudeActionCategory;
    description: string;
    photoUrl?: string;
}): Promise<EmployeeAttitudeAction[]> => {
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const current = await loadAttitudeActions();

    const record: EmployeeAttitudeAction = {
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        employeeId: input.employeeId,
        employeeName: input.employeeName,
        sector: input.sector,
        month,
        category: input.category,
        description: input.description.trim(),
        photoUrl: input.photoUrl || undefined,
        createdAt: now.toISOString(),
        status: 'pendente',
        bonusPoints: 0,
    };

    const next = [record, ...current];
    await saveAttitudeActions(next);
    return next;
};

export const reviewAttitudeAction = async (
    id: string,
    review: {
        status: 'aprovada' | 'recusada';
        bonusPoints: number;
        managerFeedback?: string;
        reviewedBy: string;
    }
): Promise<EmployeeAttitudeAction[]> => {
    const current = await loadAttitudeActions();
    const next = current.map(item =>
        item.id === id
            ? {
                  ...item,
                  status: review.status,
                  bonusPoints: review.status === 'aprovada' ? review.bonusPoints : 0,
                  managerFeedback: review.managerFeedback?.trim() || undefined,
                  reviewedBy: review.reviewedBy,
                  reviewedAt: new Date().toISOString(),
              }
            : item
    );
    await saveAttitudeActions(next);
    return next;
};

export const deleteAttitudeAction = async (id: string): Promise<EmployeeAttitudeAction[]> => {
    const current = await loadAttitudeActions();
    const next = current.filter(item => item.id !== id);
    await saveAttitudeActions(next);
    return next;
};
