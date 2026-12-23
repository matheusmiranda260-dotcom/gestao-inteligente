import type { ProductionOrderData, ShiftReport, UserAccessLog } from '../types';

export type EngagementLevel = 'excelente' | 'bom' | 'ruim_2h' | 'ruim_3h' | 'sem_acesso';

export interface EngagementTier {
    level: EngagementLevel;
    label: string;
    shortLabel: string;
    emoji: string;
    score: number; // 0 a 5
    badgeCls: string;
    textCls: string;
    bgCls: string;
}

export interface DailyEngagementEntry {
    dateKey: string;   // YYYY-MM-DD
    dateLabel: string; // DD/MM
    accesses: number;
    firstTime: string;
    lastTime: string;
    avgIntervalMinutes: number;
    tier: EngagementTier;
}

export interface MonthlyEngagementSummary {
    month: string;
    activeDays: number;
    totalAccesses: number;
    todayAccesses: number;
    avgAccessesPerDay: number;
    avgIntervalMinutes: number;
    overallTier: EngagementTier;
    daily: DailyEngagementEntry[];
}

export const classifyEngagementInterval = (
    avgIntervalMinutes: number,
    accesses: number
): EngagementTier => {
    if (accesses <= 0) {
        return {
            level: 'sem_acesso',
            label: 'Sem acesso',
            shortLabel: 'Sem acesso',
            emoji: '⚪',
            score: 0,
            badgeCls: 'bg-slate-100 text-slate-500 border-slate-200',
            textCls: 'text-slate-500',
            bgCls: 'bg-slate-50 border-slate-200',
        };
    }

    // < 60 min (menos de 1 hora entre acessos) = Excelente
    if (avgIntervalMinutes < 60) {
        return {
            level: 'excelente',
            label: 'Excelente (< 1h)',
            shortLabel: 'Excelente',
            emoji: '🟢',
            score: 5.0,
            badgeCls: 'bg-emerald-100 text-emerald-800 border-emerald-300',
            textCls: 'text-emerald-700',
            bgCls: 'bg-emerald-50 border-emerald-200',
        };
    }

    // 60 a 95 min (~1 acesso a cada 1 hora) = Bom
    if (avgIntervalMinutes <= 95) {
        return {
            level: 'bom',
            label: 'Bom (~1h)',
            shortLabel: 'Bom',
            emoji: '🔵',
            score: 4.0,
            badgeCls: 'bg-sky-100 text-sky-800 border-sky-300',
            textCls: 'text-sky-700',
            bgCls: 'bg-sky-50 border-sky-200',
        };
    }

    // 96 a 179 min (~1 acesso a cada 2 horas) = Ruim (2h)
    if (avgIntervalMinutes < 180) {
        return {
            level: 'ruim_2h',
            label: 'Ruim (~2h)',
            shortLabel: 'Ruim (2h)',
            emoji: '🟠',
            score: 2.0,
            badgeCls: 'bg-amber-100 text-amber-900 border-amber-300',
            textCls: 'text-amber-700',
            bgCls: 'bg-amber-50 border-amber-200',
        };
    }

    // >= 180 min (mais de 3 horas entre acessos) = Ruim (3h+)
    return {
        level: 'ruim_3h',
        label: 'Ruim (3h+)',
        shortLabel: 'Ruim (3h+)',
        emoji: '🔴',
        score: 1.0,
        badgeCls: 'bg-rose-100 text-rose-800 border-rose-300',
        textCls: 'text-rose-700',
        bgCls: 'bg-rose-50 border-rose-200',
    };
};

export const formatIntervalFriendly = (minutes: number): string => {
    if (!minutes || !isFinite(minutes) || minutes <= 0) return '—';
    const rounded = Math.round(minutes);
    if (rounded < 60) return `a cada ${rounded} min`;
    const h = Math.floor(rounded / 60);
    const m = rounded % 60;
    return m > 0 ? `a cada ${h}h${String(m).padStart(2, '0')}` : `a cada ${h}h`;
};

const SHIFT_DURATION_MINUTES = 480; // Turno padrão de 8 horas

const fmtHm = (iso?: string): string => {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export const computeMonthlyEngagement = (
    logs: UserAccessLog[],
    monthKey: string
): MonthlyEngagementSummary => {
    const todayKey = new Date().toISOString().slice(0, 10);
    const nowMs = Date.now();

    const byDay = new Map<string, { accesses: number; timestamps: number[]; firstTime: string; lastTime: string }>();

    logs.forEach(log => {
        const loginIso = String(log.loginAt || '');
        if (!loginIso.startsWith(monthKey)) return;
        const dk = loginIso.slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dk)) return;
        const ts = new Date(loginIso).getTime();
        if (isNaN(ts)) return;

        let cur = byDay.get(dk);
        if (!cur) {
            cur = { accesses: 0, timestamps: [], firstTime: '', lastTime: '' };
            byDay.set(dk, cur);
        }
        cur.accesses += 1;
        cur.timestamps.push(ts);
        const hm = fmtHm(loginIso);
        if (hm) {
            if (!cur.firstTime || hm < cur.firstTime) cur.firstTime = hm;
            if (!cur.lastTime || hm > cur.lastTime) cur.lastTime = hm;
        }
    });

    const daily: DailyEngagementEntry[] = Array.from(byDay.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([dateKey, info]) => {
            const [, mm, dd] = dateKey.split('-');
            const minTs = Math.min(...info.timestamps);
            // Para hoje em andamento, usa o tempo decorrido desde o 1º acesso (mínimo 60 min, máximo 480 min)
            // Para dias fechados, usa o turno padrão de 8h (480 min)
            const windowMinutes =
                dateKey === todayKey
                    ? Math.min(SHIFT_DURATION_MINUTES, Math.max(60, (nowMs - minTs) / 60000))
                    : SHIFT_DURATION_MINUTES;

            const avgIntervalMinutes = Math.round(windowMinutes / Math.max(1, info.accesses));
            return {
                dateKey,
                dateLabel: `${dd}/${mm}`,
                accesses: info.accesses,
                firstTime: info.firstTime,
                lastTime: info.lastTime,
                avgIntervalMinutes,
                tier: classifyEngagementInterval(avgIntervalMinutes, info.accesses),
            };
        });

    const activeDays = daily.length;
    const totalAccesses = daily.reduce((acc, d) => acc + d.accesses, 0);
    const todayAccesses = byDay.get(todayKey)?.accesses || 0;
    const avgAccessesPerDay = activeDays > 0 ? Number((totalAccesses / activeDays).toFixed(1)) : 0;
    const avgIntervalMinutes =
        activeDays > 0
            ? Math.round(daily.reduce((acc, d) => acc + d.avgIntervalMinutes, 0) / activeDays)
            : 0;

    const overallTier = classifyEngagementInterval(avgIntervalMinutes, totalAccesses);

    return {
        month: monthKey,
        activeDays,
        totalAccesses,
        todayAccesses,
        avgAccessesPerDay,
        avgIntervalMinutes,
        overallTier,
        daily,
    };
};

export interface PersonalBestRecord {
    category: 'Trefila' | 'Treliça' | 'Malha';
    emoji: string;
    value: number;
    unit: 'kg' | 'pçs';
    dateKey: string;
    dateLabel: string; // DD/MM/AA
    modelLabel?: string; // Ex: "ET12 LEVE" ou "MALHA Q61 3,00X2,00" ou "CA-60 Ø 4,20mm"
    sizeLabel?: string;  // Ex: "12m", "6m", "6,00X2,45"
    detail?: string;
}

export const computeEmployeeBestRecords = (
    employeeName: string,
    linkedUsername: string | undefined,
    shiftReports: ShiftReport[],
    productionOrders: ProductionOrderData[] = []
): PersonalBestRecord[] => {
    const fullLower = String(employeeName || '').trim().toLowerCase();
    const firstLower = fullLower.split(' ')[0] || '';
    const userLower = String(linkedUsername || '').trim().toLowerCase();

    const opById = new Map<string, ProductionOrderData>();
    productionOrders.forEach(op => {
        if (op.id) opById.set(op.id, op);
    });

    const matchesOperator = (op?: string): boolean => {
        const clean = String(op || '').trim().toLowerCase();
        if (!clean) return false;
        if (fullLower && clean === fullLower) return true;
        if (userLower && clean === userLower) return true;
        if (firstLower.length >= 3 && (clean === firstLower || clean.includes(firstLower))) return true;
        return false;
    };

    const dayTotals = new Map<
        string,
        {
            category: 'Trefila' | 'Treliça' | 'Malha';
            dateKey: string;
            value: number;
            modelLabel?: string;
            sizeLabel?: string;
        }
    >();

    shiftReports.forEach(sr => {
        if (!matchesOperator(sr.operator)) return;
        const mach = String(sr.machine || '').toLowerCase();
        let category: 'Trefila' | 'Treliça' | 'Malha' | null = null;
        if (mach.includes('trefila')) category = 'Trefila';
        else if (mach.includes('treliça') || mach.includes('trelica')) category = 'Treliça';
        else if (mach.includes('malha')) category = 'Malha';
        if (!category) return;

        const rawDate = String(sr.date || sr.shiftStartTime || sr.startTime || '').slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) return;

        const value =
            category === 'Trefila'
                ? Number(sr.totalProducedWeight || sr.totalWeight) || 0
                : Number(sr.totalProducedQuantity || sr.totalPcs) || 0;

        if (value <= 0) return;

        const linkedOp = sr.productionOrderId ? opById.get(sr.productionOrderId) : undefined;

        let modelLabel: string | undefined;
        let sizeLabel: string | undefined;

        if (category === 'Trefila') {
            const bitola = sr.targetBitola || linkedOp?.targetBitola;
            modelLabel = bitola ? `CA-60 Ø ${bitola}${String(bitola).includes('mm') ? '' : 'mm'}` : linkedOp?.productDescription;
        } else if (category === 'Treliça') {
            modelLabel = sr.trelicaModel || linkedOp?.trelicaModel || linkedOp?.productDescription;
            const rawSize = sr.tamanho || linkedOp?.tamanho;
            if (rawSize) {
                const s = String(rawSize).trim();
                sizeLabel = /m$/i.test(s) ? s : `${s}m`;
            }
        } else {
            modelLabel = linkedOp?.malhaModel || linkedOp?.productDescription || sr.trelicaModel;
            const rawSize = sr.tamanho || linkedOp?.tamanho;
            if (rawSize) {
                sizeLabel = String(rawSize).trim();
            }
        }

        const key = `${category}|${rawDate}`;
        const existing = dayTotals.get(key);
        if (existing) {
            existing.value += value;
            if (!existing.modelLabel && modelLabel) existing.modelLabel = modelLabel;
            if (!existing.sizeLabel && sizeLabel) existing.sizeLabel = sizeLabel;
        } else {
            dayTotals.set(key, { category, dateKey: rawDate, value, modelLabel, sizeLabel });
        }
    });

    const bestByCat = new Map<
        'Trefila' | 'Treliça' | 'Malha',
        { dateKey: string; value: number; modelLabel?: string; sizeLabel?: string }
    >();
    dayTotals.forEach(entry => {
        const cur = bestByCat.get(entry.category);
        if (!cur || entry.value > cur.value) {
            bestByCat.set(entry.category, {
                dateKey: entry.dateKey,
                value: Math.round(entry.value),
                modelLabel: entry.modelLabel,
                sizeLabel: entry.sizeLabel,
            });
        }
    });

    const order: Array<{ cat: 'Trefila' | 'Treliça' | 'Malha'; emoji: string; unit: 'kg' | 'pçs' }> = [
        { cat: 'Trefila', emoji: '⚡', unit: 'kg' },
        { cat: 'Treliça', emoji: '🏗️', unit: 'pçs' },
        { cat: 'Malha', emoji: '🕸️', unit: 'pçs' },
    ];

    const records: PersonalBestRecord[] = [];
    order.forEach(({ cat, emoji, unit }) => {
        const best = bestByCat.get(cat);
        if (best) {
            const [yy, mm, dd] = best.dateKey.split('-');
            const detailParts = [best.modelLabel, best.sizeLabel].filter(Boolean);
            records.push({
                category: cat,
                emoji,
                value: best.value,
                unit,
                dateKey: best.dateKey,
                dateLabel: `${dd}/${mm}/${yy.slice(-2)}`,
                modelLabel: best.modelLabel,
                sizeLabel: best.sizeLabel,
                detail: detailParts.join(' • ') || undefined,
            });
        }
    });

    return records;
};
