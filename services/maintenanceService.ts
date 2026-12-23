import { supabase } from '../supabaseClient';

export type MaintenanceFrequency = 'turno_8h' | 'diario' | 'semanal' | 'mensal' | 'semestral' | 'anual';
export type MaintenanceRole = 'OPERADOR' | 'MECÂNICO';
export type MaintenanceStatus = 'ok' | 'nok' | 'stopped';

export interface MaintenanceActivity {
    id: string;
    number: string;
    title: string;
    frequency: MaintenanceFrequency;
    role: MaintenanceRole;
    machine: 'Trefila';
}

export interface MaintenanceLogEntry {
    activityId: string;
    date: string; // YYYY-MM-DD
    status: MaintenanceStatus;
    performedBy: string;
    performedAt: string; // ISO
    notes?: string;
    isRetroactive?: boolean;
}

export interface MaintenanceScheduleConfig {
    /** Data de início da cobrança automática ao operador (YYYY-MM-DD). Padrão: 2026-12-14 (segunda-feira) */
    operatorReminderStartDate: string;
    /** Dia da semana para atividades semanais (1=Seg ... 6=Sáb). Padrão: 1 (Segunda) */
    weeklyDueDay: number;
    /** Dia do mês para atividades mensais (1..28). Padrão: 1 */
    monthlyDueDay: number;
    /** Meses de atividades semestrais (1..12). Padrão: [6, 12] */
    semestralMonths: number[];
    /** Mês de atividades anuais (1..12). Padrão: 12 */
    annualMonth: number;
}

export const DEFAULT_MAINTENANCE_CONFIG: MaintenanceScheduleConfig = {
    operatorReminderStartDate: '2026-12-14',
    weeklyDueDay: 1, // Segunda-feira
    monthlyDueDay: 1, // Dia 1 (ou primeiro dia útil)
    semestralMonths: [6, 12],
    annualMonth: 12,
};

export const FREQUENCY_LABELS: Record<MaintenanceFrequency, string> = {
    turno_8h: 'Turno 8h',
    diario: 'Diário',
    semanal: 'Semanal',
    mensal: 'Mensal',
    semestral: 'Semestral',
    anual: 'Anual',
};

export const FREQUENCY_SHORT_LABELS: Record<MaintenanceFrequency, string> = {
    turno_8h: 'Turno 8h',
    diario: 'Diário',
    semanal: 'Semanal',
    mensal: 'Mensal',
    semestral: 'Semestral',
    anual: 'Anual',
};

/**
 * 26 Atividades oficiais do Manual Dhalmar DHTRF - V1.0.0
 * Separadas conforme Matriz Geral do Grupo Ita Aços (Operador vs Mecânico)
 */
export const TREFILA_MAINTENANCE_ACTIVITIES: MaintenanceActivity[] = [
    { id: 'dhtrf-01', number: '01', title: 'Lubrificar Mancal dos Cassetes', frequency: 'turno_8h', role: 'OPERADOR', machine: 'Trefila' },
    { id: 'dhtrf-02', number: '02', title: 'Repor Sabão na Caixa', frequency: 'turno_8h', role: 'OPERADOR', machine: 'Trefila' },
    { id: 'dhtrf-03', number: '03', title: 'Checar Vazamento de Água', frequency: 'turno_8h', role: 'OPERADOR', machine: 'Trefila' },
    { id: 'dhtrf-04', number: '04', title: 'Checar Proteções de Segurança', frequency: 'diario', role: 'OPERADOR', machine: 'Trefila' },
    { id: 'dhtrf-05', number: '05', title: 'Limpar Caixa de Carepa', frequency: 'diario', role: 'OPERADOR', machine: 'Trefila' },
    { id: 'dhtrf-06', number: '06', title: 'Limpar Área da Torre', frequency: 'diario', role: 'OPERADOR', machine: 'Trefila' },
    { id: 'dhtrf-07', number: '07', title: 'Checar Pressão do Sistema Pneumático', frequency: 'diario', role: 'OPERADOR', machine: 'Trefila' },
    { id: 'dhtrf-08', number: '08', title: 'Checar Vazamentos Hidráulicos', frequency: 'diario', role: 'OPERADOR', machine: 'Trefila' },
    { id: 'dhtrf-09', number: '09', title: 'Limpeza dos Filtros dos Painéis Elétricos', frequency: 'semanal', role: 'OPERADOR', machine: 'Trefila' },
    { id: 'dhtrf-10', number: '10', title: 'Checar Tensão das Correias', frequency: 'semanal', role: 'MECÂNICO', machine: 'Trefila' },
    { id: 'dhtrf-11', number: '11', title: 'Lubrificar Pinos, Eixos Articulados e Graxeiras Externas (Braços, etc.)', frequency: 'semanal', role: 'MECÂNICO', machine: 'Trefila' },
    { id: 'dhtrf-12', number: '12', title: 'Limpeza Geral da Máquina', frequency: 'mensal', role: 'OPERADOR', machine: 'Trefila' },
    { id: 'dhtrf-13', number: '13', title: 'Checar Nível do Óleo Hidráulico da Unidade da Torre', frequency: 'mensal', role: 'MECÂNICO', machine: 'Trefila' },
    { id: 'dhtrf-14', number: '14', title: 'Lubrificar Regulador de Bitola do Cassete (Entrada e Saída)', frequency: 'mensal', role: 'MECÂNICO', machine: 'Trefila' },
    { id: 'dhtrf-15', number: '15', title: 'Lubrificar Corrente do Espalhador', frequency: 'mensal', role: 'MECÂNICO', machine: 'Trefila' },
    { id: 'dhtrf-16', number: '16', title: 'Checar Vedação dos Painéis Elétricos', frequency: 'mensal', role: 'MECÂNICO', machine: 'Trefila' },
    { id: 'dhtrf-17', number: '17', title: 'Verificar Nível de Óleo dos Redutores em Geral', frequency: 'mensal', role: 'MECÂNICO', machine: 'Trefila' },
    { id: 'dhtrf-18', number: '18', title: 'Efetuar Backup das Receitas (Programas)', frequency: 'mensal', role: 'MECÂNICO', machine: 'Trefila' },
    { id: 'dhtrf-19', number: '19', title: 'Limpeza Interna dos Painéis Elétricos', frequency: 'semestral', role: 'MECÂNICO', machine: 'Trefila' },
    { id: 'dhtrf-20', number: '20', title: 'Testar Sistema de Segurança (Sensores, Cortes de Emergência)', frequency: 'semestral', role: 'MECÂNICO', machine: 'Trefila' },
    { id: 'dhtrf-21', number: '21', title: 'Limpeza Geral do Painel Elétrico com Aspirador de Pó', frequency: 'semestral', role: 'MECÂNICO', machine: 'Trefila' },
    { id: 'dhtrf-22', number: '22', title: 'Inspecionar Cintas de Içamento e Correntes de Elevação', frequency: 'semestral', role: 'MECÂNICO', machine: 'Trefila' },
    { id: 'dhtrf-23', number: '23', title: 'Checar Condições das Rodas/Rolamentos de Apoio de Cesto/Bobina', frequency: 'semestral', role: 'MECÂNICO', machine: 'Trefila' },
    { id: 'dhtrf-24', number: '24', title: 'Reaperto dos Cabos, Conectores e Sensores', frequency: 'semestral', role: 'MECÂNICO', machine: 'Trefila' },
    { id: 'dhtrf-25', number: '25', title: 'Trocar Óleo do Redutor dos Cabrestantes', frequency: 'anual', role: 'MECÂNICO', machine: 'Trefila' },
    { id: 'dhtrf-26', number: '26', title: 'Checar Calibração dos Sensores', frequency: 'anual', role: 'MECÂNICO', machine: 'Trefila' },
];

export type MaintenanceMonthMap = Record<string, MaintenanceLogEntry>; // key: `${activityId}|${YYYY-MM-DD}`

export const makeLogKey = (activityId: string, dateStr: string) => `${activityId}|${dateStr}`;

export const getLocalDateStr = (d: Date = new Date()): string => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

export const getMonthKeyFromDate = (dateStr: string): string => dateStr.slice(0, 7); // YYYY-MM

export const parseLocalDate = (dateStr: string): Date => {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
};

export const getWeekBounds = (dateStr: string): { start: string; end: string; days: string[] } => {
    const base = parseLocalDate(dateStr);
    const dow = base.getDay(); // 0=Dom, 1=Seg ... 6=Sáb
    const diffToMon = dow === 0 ? -6 : 1 - dow;
    const mon = new Date(base);
    mon.setDate(base.getDate() + diffToMon);
    const days: string[] = [];
    for (let i = 0; i < 6; i++) {
        // Seg a Sáb
        const cur = new Date(mon);
        cur.setDate(mon.getDate() + i);
        days.push(getLocalDateStr(cur));
    }
    return { start: days[0], end: days[days.length - 1], days };
};

/**
 * Verifica se uma atividade está programada / pendente para uma determinada data (YYYY-MM-DD).
 * - Turno 8h e Diário: todos os dias úteis (Seg–Sáb, excluindo Domingo).
 * - Semanal: pendente a partir do weeklyDueDay na semana até ser executada naquela semana.
 * - Mensal: pendente naquele mês até ser executada pelo menos 1 vez no mês.
 * - Semestral: pendente nos meses semestrais (Jun/Dez) até ser executada naquele mês.
 * - Anual: pendente no mês anual (Dez) até ser executada naquele ano.
 */
export const isActivityCompletedInPeriod = (
    activity: MaintenanceActivity,
    dateStr: string,
    logs: MaintenanceMonthMap
): MaintenanceLogEntry | null => {
    if (activity.frequency === 'turno_8h' || activity.frequency === 'diario') {
        return logs[makeLogKey(activity.id, dateStr)] || null;
    }

    if (activity.frequency === 'semanal') {
        const { days } = getWeekBounds(dateStr);
        for (const d of days) {
            const found = logs[makeLogKey(activity.id, d)];
            if (found) return found;
        }
        return null;
    }

    const monthPrefix = dateStr.slice(0, 7); // YYYY-MM
    if (activity.frequency === 'mensal' || activity.frequency === 'semestral') {
        for (const entry of Object.values(logs)) {
            if (entry.activityId === activity.id && entry.date.startsWith(monthPrefix)) {
                return entry;
            }
        }
        return null;
    }

    const yearPrefix = dateStr.slice(0, 4); // YYYY
    if (activity.frequency === 'anual') {
        for (const entry of Object.values(logs)) {
            if (entry.activityId === activity.id && entry.date.startsWith(yearPrefix)) {
                return entry;
            }
        }
        return null;
    }

    return null;
};

/**
 * Verifica se a atividade é exigível (deve ser cobrada) na data informada.
 */
export const isActivityDueOnDate = (
    activity: MaintenanceActivity,
    dateStr: string,
    config: MaintenanceScheduleConfig = DEFAULT_MAINTENANCE_CONFIG
): boolean => {
    const d = parseLocalDate(dateStr);
    const dow = d.getDay(); // 0=Domingo
    if (dow === 0) return false; // Domingo não há expediente padrão

    const month = d.getMonth() + 1;
    const dayOfMonth = d.getDate();

    switch (activity.frequency) {
        case 'turno_8h':
        case 'diario':
            return dow >= 1 && dow <= 5; // Segunda a Sexta (Sábado é opcional, pode lançar manualmente)
        case 'semanal':
            // Cobra a partir do dia configurado da semana (ex: Segunda) até sexta se ainda não foi feita
            return dow >= config.weeklyDueDay && dow <= 5;
        case 'mensal':
            return dayOfMonth >= config.monthlyDueDay && dow >= 1 && dow <= 5;
        case 'semestral':
            return config.semestralMonths.includes(month) && dow >= 1 && dow <= 5;
        case 'anual':
            return month === config.annualMonth && dow >= 1 && dow <= 5;
        default:
            return false;
    }
};

/**
 * Retorna TODAS as atividades (Operador + Mecânico) pendentes para a data informada.
 * Usado no alerta do Dashboard / Quadro PCP para avisar o gestor sobre manutenções agendadas da Trefila 1.
 */
export const getPendingMaintenanceForDate = (
    dateStr: string,
    logs: MaintenanceMonthMap,
    config: MaintenanceScheduleConfig = DEFAULT_MAINTENANCE_CONFIG
): MaintenanceActivity[] => {
    return TREFILA_MAINTENANCE_ACTIVITIES.filter(act => {
        if (!isActivityDueOnDate(act, dateStr, config)) return false;
        const done = isActivityCompletedInPeriod(act, dateStr, logs);
        return !done;
    });
};

/**
 * Retorna as atividades pendentes para o Operador hoje (usado na cobrança do app da Trefila).
 * Só ativa a partir de config.operatorReminderStartDate (padrão: 2026-12-14 - segunda-feira).
 */
export const getPendingOperatorActivitiesForDate = (
    dateStr: string,
    logs: MaintenanceMonthMap,
    config: MaintenanceScheduleConfig = DEFAULT_MAINTENANCE_CONFIG
): MaintenanceActivity[] => {
    if (dateStr < config.operatorReminderStartDate) return [];

    return TREFILA_MAINTENANCE_ACTIVITIES.filter(act => {
        if (act.role !== 'OPERADOR') return false;
        if (!isActivityDueOnDate(act, dateStr, config)) return false;
        const done = isActivityCompletedInPeriod(act, dateStr, logs);
        return !done;
    });
};

// =========================================================================
// PERSISTÊNCIA NO SUPABASE (pcp_shift_config JSONB) + CACHE LOCAL
// =========================================================================

const LOCAL_CONFIG_KEY = 'trefila_maint_config_v1';
const LOCAL_MONTH_PREFIX = 'trefila_maint_month_v1_';
const DB_CONFIG_ID = 'maint_trefila_config';
const DB_MONTH_PREFIX = 'maint_trefila_';

export const fetchMaintenanceConfig = async (): Promise<MaintenanceScheduleConfig> => {
    let localCfg: MaintenanceScheduleConfig = { ...DEFAULT_MAINTENANCE_CONFIG };
    try {
        const raw = localStorage.getItem(LOCAL_CONFIG_KEY);
        if (raw) localCfg = { ...DEFAULT_MAINTENANCE_CONFIG, ...JSON.parse(raw) };
    } catch (_) {}

    try {
        const { data, error } = await supabase
            .from('pcp_shift_config')
            .select('work_days')
            .eq('id', DB_CONFIG_ID)
            .maybeSingle();

        if (!error && data && data.work_days && typeof data.work_days === 'object' && !Array.isArray(data.work_days)) {
            const merged = { ...DEFAULT_MAINTENANCE_CONFIG, ...(data.work_days as Partial<MaintenanceScheduleConfig>) };
            try {
                localStorage.setItem(LOCAL_CONFIG_KEY, JSON.stringify(merged));
            } catch (_) {}
            return merged;
        }
    } catch (_) {}

    return localCfg;
};

export const saveMaintenanceConfig = async (cfg: MaintenanceScheduleConfig): Promise<boolean> => {
    try {
        localStorage.setItem(LOCAL_CONFIG_KEY, JSON.stringify(cfg));
    } catch (_) {}

    try {
        const { error } = await supabase
            .from('pcp_shift_config')
            .upsert(
                {
                    id: DB_CONFIG_ID,
                    work_start: cfg.operatorReminderStartDate,
                    work_end: 'maint_config_v1',
                    lunch_start: '00:00',
                    lunch_end: '00:00',
                    work_days: cfg,
                    updated_at: new Date().toISOString(),
                },
                { onConflict: 'id' }
            );
        return !error;
    } catch (_) {
        return false;
    }
};

export const fetchMaintenanceMonth = async (monthKey: string): Promise<MaintenanceMonthMap> => {
    let localMap: MaintenanceMonthMap = {};
    try {
        const raw = localStorage.getItem(`${LOCAL_MONTH_PREFIX}${monthKey}`);
        if (raw) localMap = JSON.parse(raw) || {};
    } catch (_) {}

    try {
        const { data, error } = await supabase
            .from('pcp_shift_config')
            .select('work_days')
            .eq('id', `${DB_MONTH_PREFIX}${monthKey}`)
            .maybeSingle();

        if (!error && data && data.work_days && typeof data.work_days === 'object' && !Array.isArray(data.work_days)) {
            const remoteMap = data.work_days as MaintenanceMonthMap;
            try {
                localStorage.setItem(`${LOCAL_MONTH_PREFIX}${monthKey}`, JSON.stringify(remoteMap));
            } catch (_) {}
            return remoteMap;
        }
    } catch (_) {}

    return localMap;
};

export const fetchMaintenanceMonths = async (monthKeys: string[]): Promise<MaintenanceMonthMap> => {
    const unique = Array.from(new Set(monthKeys));
    const combined: MaintenanceMonthMap = {};

    // Primeiro carrega localStorage para resposta rápida
    unique.forEach(mk => {
        try {
            const raw = localStorage.getItem(`${LOCAL_MONTH_PREFIX}${mk}`);
            if (raw) Object.assign(combined, JSON.parse(raw) || {});
        } catch (_) {}
    });

    try {
        const ids = unique.map(mk => `${DB_MONTH_PREFIX}${mk}`);
        const { data, error } = await supabase
            .from('pcp_shift_config')
            .select('id, work_days')
            .in('id', ids);

        if (!error && Array.isArray(data)) {
            data.forEach((row: any) => {
                if (row?.work_days && typeof row.work_days === 'object' && !Array.isArray(row.work_days)) {
                    const mk = String(row.id || '').replace(DB_MONTH_PREFIX, '');
                    try {
                        localStorage.setItem(`${LOCAL_MONTH_PREFIX}${mk}`, JSON.stringify(row.work_days));
                    } catch (_) {}
                    Object.assign(combined, row.work_days);
                }
            });
        }
    } catch (_) {}

    return combined;
};

export const saveMaintenanceMonth = async (monthKey: string, monthMap: MaintenanceMonthMap): Promise<boolean> => {
    // Filtrar apenas entradas daquele mês para manter o registro enxuto
    const filtered: MaintenanceMonthMap = {};
    Object.entries(monthMap).forEach(([k, v]) => {
        if (v && v.date && v.date.startsWith(monthKey)) {
            filtered[k] = v;
        }
    });

    try {
        localStorage.setItem(`${LOCAL_MONTH_PREFIX}${monthKey}`, JSON.stringify(filtered));
    } catch (_) {}

    try {
        const { error } = await supabase
            .from('pcp_shift_config')
            .upsert(
                {
                    id: `${DB_MONTH_PREFIX}${monthKey}`,
                    work_start: monthKey,
                    work_end: 'maint_month_v1',
                    lunch_start: '00:00',
                    lunch_end: '00:00',
                    work_days: filtered,
                    updated_at: new Date().toISOString(),
                },
                { onConflict: 'id' }
            );
        if (error) {
            console.error('Erro ao salvar manutenção no Supabase:', error);
            return false;
        }
        return true;
    } catch (err) {
        console.error('Exceção ao salvar manutenção:', err);
        return false;
    }
};

/**
 * Grava ou atualiza uma ou mais entradas de manutenção (agrupando por mês automaticamente).
 */
export const upsertMaintenanceEntries = async (
    entries: MaintenanceLogEntry[],
    currentMap?: MaintenanceMonthMap
): Promise<MaintenanceMonthMap> => {
    const byMonth = new Map<string, MaintenanceLogEntry[]>();
    entries.forEach(entry => {
        const mk = getMonthKeyFromDate(entry.date);
        const list = byMonth.get(mk) || [];
        list.push(entry);
        byMonth.set(mk, list);
    });

    const updatedAll: MaintenanceMonthMap = { ...(currentMap || {}) };

    for (const [mk, list] of byMonth.entries()) {
        // Sempre busca a versão mais recente do mês antes de mesclar para evitar sobrescrever ação de outro usuário
        const latestMonth = await fetchMaintenanceMonth(mk);
        const mergedMonth: MaintenanceMonthMap = { ...latestMonth };
        list.forEach(entry => {
            const key = makeLogKey(entry.activityId, entry.date);
            mergedMonth[key] = entry;
            updatedAll[key] = entry;
        });
        await saveMaintenanceMonth(mk, mergedMonth);
    }

    return updatedAll;
};

/**
 * Remove um registro específico (desmarcar célula no cronograma).
 */
export const removeMaintenanceEntry = async (
    activityId: string,
    dateStr: string,
    currentMap?: MaintenanceMonthMap
): Promise<MaintenanceMonthMap> => {
    const mk = getMonthKeyFromDate(dateStr);
    const key = makeLogKey(activityId, dateStr);
    const latestMonth = await fetchMaintenanceMonth(mk);
    delete latestMonth[key];
    await saveMaintenanceMonth(mk, latestMonth);

    const updatedAll: MaintenanceMonthMap = { ...(currentMap || {}) };
    delete updatedAll[key];
    return updatedAll;
};

/**
 * Gera lista de meses disponíveis: 6 meses retroativos (Jun/2026) até 12 meses à frente.
 */
export const getAvailableMonths = (): { key: string; label: string }[] => {
    const months: { key: string; label: string }[] = [];
    const monthNames = [
        'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
        'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
    ];
    // Começa em Junho/2026 (6 meses retroativos de Dez/2026) até Dezembro/2027
    const startYear = 2026;
    const startMonth = 6; // 1-indexed
    const now = new Date();
    const endYear = Math.max(2027, now.getFullYear() + 1);
    const endMonth = 12;

    let y = startYear;
    let m = startMonth;
    while (y < endYear || (y === endYear && m <= endMonth)) {
        const key = `${y}-${String(m).padStart(2, '0')}`;
        months.push({ key, label: `${monthNames[m - 1]} / ${y}` });
        m++;
        if (m > 12) {
            m = 1;
            y++;
        }
    }
    return months;
};
