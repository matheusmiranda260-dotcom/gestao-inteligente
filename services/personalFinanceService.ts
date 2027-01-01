import { supabase } from '../supabaseClient';

export type FinanceColumnType = 'saida' | 'entrada';

export interface FinanceColumn {
    id: string;
    name: string;
    dueLabel?: string; // Ex: "Venc. dia 05", "Dia 20", "Mensal"
    type: FinanceColumnType;
}

export interface FinanceExtraItem {
    id: string;
    monthKey: string;
    type: FinanceColumnType;
    description: string;
    amount: number;
    paid: boolean;
    date?: string;
}

export interface FinanceMonthRow {
    key: string; // '2025-12', '2026-01' .. '2026-12'
    label: string; // 'DEZ', 'JAN', ...
    subLabel?: string; // '2025' / '2026'
    values: Record<string, number>; // colId -> valor R$
    paid: Record<string, boolean>; // colId -> pago/recebido?
}

export interface PersonalFinanceStore {
    yearTitle: string;
    customPin?: string; // PIN rápido opcional (se vazio, usa a senha do usuário gestor)
    columns: FinanceColumn[];
    months: FinanceMonthRow[];
    extras: FinanceExtraItem[];
    updatedAt: string;
}

const DB_ID = 'gestor_personal_finance_vault_v1';
const LOCAL_KEY = 'ita_gestor_personal_finance_vault_v1';

export const formatBRL = (val: number, hidden = false): string => {
    if (hidden) return 'R$ •••••';
    const num = Number.isFinite(val) ? val : 0;
    return num.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
};

export const getDefaultPersonalFinanceStore = (): PersonalFinanceStore => {
    const columns: FinanceColumn[] = [
        // SAÍDAS (CUSTOS DO MÊS)
        { id: 's_santander', name: 'Santander', dueLabel: 'Venc. dia 05', type: 'saida' },
        { id: 's_mp', name: 'Mercado Pago', dueLabel: 'Venc. dia 05', type: 'saida' },
        { id: 's_agua', name: 'Água', dueLabel: 'Venc. dia 12', type: 'saida' },
        { id: 's_luz', name: 'Luz', dueLabel: 'Venc. dia 12', type: 'saida' },
        { id: 's_net', name: 'Net', dueLabel: 'Venc. dia 10', type: 'saida' },
        { id: 's_terreno', name: 'Terreno', dueLabel: 'Venc. dia 08', type: 'saida' },
        // ENTRADAS (RECEITAS)
        { id: 'e_bicos', name: 'Bicos', dueLabel: 'Extra', type: 'entrada' },
        { id: 'e_clt', name: 'Salário CLT', dueLabel: 'Dia 05', type: 'entrada' },
        { id: 'e_fora', name: 'Salário Fora', dueLabel: 'Dia 30', type: 'entrada' },
        { id: 'e_vale', name: 'Vale', dueLabel: 'Dia 20', type: 'entrada' },
        { id: 'e_daniel', name: 'Daniel', dueLabel: 'Dia 08', type: 'entrada' },
        { id: 'e_mariane', name: 'Mariane', dueLabel: 'Mensal', type: 'entrada' },
        { id: 'e_keila', name: 'Keila', dueLabel: 'Dia 20', type: 'entrada' },
    ];

    const months: FinanceMonthRow[] = [
        {
            key: 'm00_dez',
            label: 'DEZ',
            subLabel: 'Inicial',
            values: {
                s_santander: 4000.0, s_mp: 3450.02, s_agua: 150, s_luz: 300, s_net: 100, s_terreno: 850,
                e_bicos: 0, e_clt: 3400, e_fora: 3400, e_vale: 400, e_daniel: 1000, e_mariane: 820, e_keila: 535,
            },
            paid: {},
        },
        {
            key: 'm01_jan',
            label: 'JAN',
            values: {
                s_santander: 4618.46, s_mp: 1498.97, s_agua: 150, s_luz: 300, s_net: 100, s_terreno: 850,
                e_bicos: 0, e_clt: 3400, e_fora: 3400, e_vale: 400, e_daniel: 1000, e_mariane: 820, e_keila: 535,
            },
            paid: {},
        },
        {
            key: 'm02_fev',
            label: 'FEV',
            values: {
                s_santander: 3320.91, s_mp: 1498.97, s_agua: 150, s_luz: 300, s_net: 100, s_terreno: 850,
                e_bicos: 0, e_clt: 3400, e_fora: 3400, e_vale: 400, e_daniel: 1000, e_mariane: 820, e_keila: 535,
            },
            paid: {},
        },
        {
            key: 'm03_mar',
            label: 'MAR',
            values: {
                s_santander: 2814.96, s_mp: 1498.97, s_agua: 150, s_luz: 300, s_net: 100, s_terreno: 850,
                e_bicos: 0, e_clt: 3400, e_fora: 3400, e_vale: 400, e_daniel: 1000, e_mariane: 820, e_keila: 0,
            },
            paid: {},
        },
        {
            key: 'm04_abr',
            label: 'ABR',
            values: {
                s_santander: 2301.46, s_mp: 1498.97, s_agua: 150, s_luz: 300, s_net: 100, s_terreno: 850,
                e_bicos: 0, e_clt: 3400, e_fora: 3400, e_vale: 400, e_daniel: 500, e_mariane: 820, e_keila: 0,
            },
            paid: {},
        },
        {
            key: 'm05_mai',
            label: 'MAI',
            values: {
                s_santander: 2301.46, s_mp: 1498.97, s_agua: 150, s_luz: 300, s_net: 100, s_terreno: 850,
                e_bicos: 0, e_clt: 3400, e_fora: 3400, e_vale: 400, e_daniel: 0, e_mariane: 820, e_keila: 0,
            },
            paid: {},
        },
        {
            key: 'm06_jun',
            label: 'JUN',
            values: {
                s_santander: 2301.46, s_mp: 599.49, s_agua: 150, s_luz: 300, s_net: 100, s_terreno: 850,
                e_bicos: 0, e_clt: 3400, e_fora: 3400, e_vale: 400, e_daniel: 0, e_mariane: 820, e_keila: 0,
            },
            paid: {},
        },
        {
            key: 'm07_jul',
            label: 'JUL',
            values: {
                s_santander: 1851.72, s_mp: 564.06, s_agua: 150, s_luz: 300, s_net: 100, s_terreno: 850,
                e_bicos: 0, e_clt: 3400, e_fora: 3400, e_vale: 400, e_daniel: 0, e_mariane: 820, e_keila: 0,
            },
            paid: {},
        },
        {
            key: 'm08_ago',
            label: 'AGO',
            values: {
                s_santander: 1851.72, s_mp: 564.06, s_agua: 150, s_luz: 300, s_net: 100, s_terreno: 850,
                e_bicos: 0, e_clt: 3400, e_fora: 3400, e_vale: 400, e_daniel: 0, e_mariane: 214, e_keila: 0,
            },
            paid: {},
        },
        {
            key: 'm09_set',
            label: 'SET',
            values: {
                s_santander: 565.9, s_mp: 215.98, s_agua: 150, s_luz: 300, s_net: 100, s_terreno: 850,
                e_bicos: 0, e_clt: 3400, e_fora: 3400, e_vale: 400, e_daniel: 0, e_mariane: 0, e_keila: 0,
            },
            paid: {},
        },
        { key: 'm10_out', label: 'OUT', values: {}, paid: {} },
        { key: 'm11_nov', label: 'NOV', values: {}, paid: {} },
        { key: 'm12_dez', label: 'DEZ', subLabel: 'Final', values: {}, paid: {} },
    ];

    return {
        yearTitle: 'Controle Financeiro Anual — Entradas vs. Saídas',
        columns,
        months,
        extras: [],
        updatedAt: new Date().toISOString(),
    };
};

export const loadPersonalFinanceStore = async (): Promise<PersonalFinanceStore> => {
    try {
        const { data, error } = await supabase
            .from('pcp_shift_config')
            .select('work_days')
            .eq('id', DB_ID)
            .maybeSingle();

        if (!error && data?.work_days && Array.isArray(data.work_days.months) && Array.isArray(data.work_days.columns)) {
            const store = data.work_days as PersonalFinanceStore;
            try {
                localStorage.setItem(LOCAL_KEY, JSON.stringify(store));
            } catch {}
            return store;
        }
    } catch {}

    try {
        const raw = localStorage.getItem(LOCAL_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed?.months && parsed?.columns) return parsed as PersonalFinanceStore;
        }
    } catch {}

    return getDefaultPersonalFinanceStore();
};

export const savePersonalFinanceStore = async (store: PersonalFinanceStore): Promise<boolean> => {
    const payload: PersonalFinanceStore = { ...store, updatedAt: new Date().toISOString() };
    try {
        localStorage.setItem(LOCAL_KEY, JSON.stringify(payload));
    } catch {}

    try {
        const { error } = await supabase.from('pcp_shift_config').upsert(
            {
                id: DB_ID,
                work_start: String(payload.months.length),
                work_end: 'pfin_v1',
                lunch_start: '00:00',
                lunch_end: '00:00',
                work_days: payload,
                updated_at: payload.updatedAt,
            },
            { onConflict: 'id' }
        );
        return !error;
    } catch {
        return false;
    }
};
