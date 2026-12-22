import { supabase } from '../supabaseClient';

export interface EpiCatalogItem {
    id: string;
    label: string;
    emoji: string;
    hasSize?: boolean;
    sizePlaceholder?: string;
}

export const EPI_CATALOG: EpiCatalogItem[] = [
    { id: 'oculos', label: 'Óculos', emoji: '🥽', hasSize: false },
    { id: 'calcas', label: 'Calças', emoji: '👖', hasSize: true, sizePlaceholder: 'Ex: 42, G, GG' },
    { id: 'camiseta', label: 'Camiseta', emoji: '👕', hasSize: true, sizePlaceholder: 'Ex: M, G, GG' },
    { id: 'luvas', label: 'Luvas', emoji: '🧤', hasSize: true, sizePlaceholder: 'Ex: M, G' },
    { id: 'mangote', label: 'Mangote', emoji: '🦾', hasSize: false },
    { id: 'outro', label: 'Outro EPI', emoji: '🦺', hasSize: true, sizePlaceholder: 'Tamanho / Detalhe' },
];

export interface EpiRequest {
    id: string;
    employeeId: string;
    employeeName: string;
    sector?: string;
    jobTitle?: string;
    item: string;
    quantity: number;
    size?: string;
    notes?: string;
    status: 'pendente' | 'entregue';
    requestedAt: string; // ISO string
    deliveredAt?: string;
    deliveredBy?: string;
}

const REMOTE_RECORD_ID = 'epi_requests_v1';
const LOCAL_STORAGE_KEY = 'ita_epi_requests_v1';

export const loadEpiRequests = async (): Promise<EpiRequest[]> => {
    try {
        const { data, error } = await supabase
            .from('pcp_shift_config')
            .select('work_days')
            .eq('id', REMOTE_RECORD_ID)
            .maybeSingle();

        if (!error && data?.work_days && Array.isArray(data.work_days.requests)) {
            const list = data.work_days.requests as EpiRequest[];
            try {
                localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(list));
            } catch {
                // ignore
            }
            return list;
        }
    } catch (e) {
        console.warn('[EPI] Falha ao carregar do Supabase, usando cache local:', e);
    }

    try {
        const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (cached) {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed)) return parsed as EpiRequest[];
        }
    } catch {
        // ignore
    }

    return [];
};

export const saveEpiRequests = async (requests: EpiRequest[]): Promise<void> => {
    try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(requests));
    } catch {
        // ignore
    }

    try {
        const { error } = await supabase
            .from('pcp_shift_config')
            .upsert({
                id: REMOTE_RECORD_ID,
                work_days: {
                    requests,
                    updatedAt: new Date().toISOString(),
                },
                updated_at: new Date().toISOString(),
            });
        if (error) {
            console.error('[EPI] Erro ao salvar no Supabase:', error);
        }
    } catch (e) {
        console.error('[EPI] Erro de rede ao salvar no Supabase:', e);
    }
};

export const createEpiRequest = async (input: {
    employeeId: string;
    employeeName: string;
    sector?: string;
    jobTitle?: string;
    item: string;
    quantity: number;
    size?: string;
    notes?: string;
}): Promise<EpiRequest[]> => {
    const current = await loadEpiRequests();
    const created: EpiRequest = {
        id: `epi-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        employeeId: input.employeeId,
        employeeName: input.employeeName,
        sector: input.sector,
        jobTitle: input.jobTitle,
        item: input.item,
        quantity: Math.max(1, Number(input.quantity) || 1),
        size: input.size?.trim() || undefined,
        notes: input.notes?.trim() || undefined,
        status: 'pendente',
        requestedAt: new Date().toISOString(),
    };
    const next = [created, ...current];
    await saveEpiRequests(next);
    return next;
};

export const markEpiRequestDelivered = async (
    id: string,
    deliveredBy: string
): Promise<EpiRequest[]> => {
    const current = await loadEpiRequests();
    const next = current.map(r =>
        r.id === id
            ? {
                ...r,
                status: 'entregue' as const,
                deliveredAt: new Date().toISOString(),
                deliveredBy,
            }
            : r
    );
    await saveEpiRequests(next);
    return next;
};

export const reopenEpiRequest = async (id: string): Promise<EpiRequest[]> => {
    const current = await loadEpiRequests();
    const next = current.map(r =>
        r.id === id
            ? {
                ...r,
                status: 'pendente' as const,
                deliveredAt: undefined,
                deliveredBy: undefined,
            }
            : r
    );
    await saveEpiRequests(next);
    return next;
};

export const deleteEpiRequest = async (id: string): Promise<EpiRequest[]> => {
    const current = await loadEpiRequests();
    const next = current.filter(r => r.id !== id);
    await saveEpiRequests(next);
    return next;
};

export const formatDateTimeBR = (iso?: string): { date: string; time: string } => {
    if (!iso) return { date: '—', time: '—' };
    try {
        const d = new Date(iso);
        return {
            date: d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
            time: d.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }),
        };
    } catch {
        return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
    }
};
