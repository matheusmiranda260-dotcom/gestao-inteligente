import { supabase } from '../supabaseClient';
import type { ProductionOrderData } from '../types';

export type AdminProcessStageId =
    | 'recebimento_samuel'
    | 'gerado_msm'
    | 'enviado_maquina'
    | 'em_producao'
    | 'planilha_fechamento'
    | 'etiqueta_merco'
    | 'levar_pcp_samuel'
    | 'baixar_estoque_msm'
    | 'arquivar_documento'
    | 'concluido';

export type AdminProcessPhase = 'abertura' | 'producao' | 'fechamento' | 'concluido';
export type AdminMachineSector = 'Trefila' | 'Treliça' | 'Malha';

export interface AdminProcessStageDef {
    id: AdminProcessStageId;
    order: number;
    label: string;
    shortLabel: string;
    emoji: string;
    phase: AdminProcessPhase;
    headerBg: string;
    borderColor: string;
    badgeBg: string;
    autoManaged?: boolean;
}

export const ADMIN_PROCESS_STAGES: AdminProcessStageDef[] = [
    {
        id: 'recebimento_samuel',
        order: 1,
        label: 'Recebimento OP (Samuel)',
        shortLabel: 'Receb. Samuel',
        emoji: '📩',
        phase: 'abertura',
        headerBg: 'bg-sky-600',
        borderColor: 'border-sky-300',
        badgeBg: 'bg-sky-100 text-sky-800',
    },
    {
        id: 'gerado_msm',
        order: 2,
        label: 'OP Criada no MSM',
        shortLabel: 'Criar OP',
        emoji: '➕',
        phase: 'abertura',
        headerBg: 'bg-blue-600',
        borderColor: 'border-blue-300',
        badgeBg: 'bg-blue-100 text-blue-800',
    },
    {
        id: 'enviado_maquina',
        order: 3,
        label: 'Aguardando Operador',
        shortLabel: 'Enviar p/ Máquina',
        emoji: '🏭',
        phase: 'producao',
        headerBg: 'bg-indigo-600',
        borderColor: 'border-indigo-300',
        badgeBg: 'bg-amber-100 text-amber-900',
    },
    {
        id: 'em_producao',
        order: 4,
        label: 'Em Produção',
        shortLabel: 'Em Produção',
        emoji: '⚙️',
        phase: 'producao',
        headerBg: 'bg-violet-600',
        borderColor: 'border-violet-300',
        badgeBg: 'bg-violet-100 text-violet-800',
        autoManaged: true,
    },
    {
        id: 'planilha_fechamento',
        order: 5,
        label: 'Planilha de Fechamento',
        shortLabel: 'Planilha Fech.',
        emoji: '📊',
        phase: 'fechamento',
        headerBg: 'bg-amber-600',
        borderColor: 'border-amber-300',
        badgeBg: 'bg-amber-100 text-amber-900',
    },
    {
        id: 'etiqueta_merco',
        order: 6,
        label: 'Gerar Etiqueta (Merco)',
        shortLabel: 'Etiq. Merco',
        emoji: '🏷️',
        phase: 'fechamento',
        headerBg: 'bg-orange-600',
        borderColor: 'border-orange-300',
        badgeBg: 'bg-orange-100 text-orange-900',
    },
    {
        id: 'levar_pcp_samuel',
        order: 7,
        label: 'Levar p/ PCP (Samuel)',
        shortLabel: 'PCP (Samuel)',
        emoji: '📤',
        phase: 'fechamento',
        headerBg: 'bg-rose-600',
        borderColor: 'border-rose-300',
        badgeBg: 'bg-rose-100 text-rose-900',
    },
    {
        id: 'baixar_estoque_msm',
        order: 8,
        label: 'Baixar Estoque no MSM',
        shortLabel: 'Baixa MSM',
        emoji: '📦',
        phase: 'fechamento',
        headerBg: 'bg-fuchsia-600',
        borderColor: 'border-fuchsia-300',
        badgeBg: 'bg-fuchsia-100 text-fuchsia-900',
    },
    {
        id: 'arquivar_documento',
        order: 9,
        label: 'Arquivar Documento',
        shortLabel: 'Arquivar',
        emoji: '🗂️',
        phase: 'fechamento',
        headerBg: 'bg-teal-600',
        borderColor: 'border-teal-300',
        badgeBg: 'bg-teal-100 text-teal-900',
    },
    {
        id: 'concluido',
        order: 10,
        label: 'Concluído (Zerada)',
        shortLabel: 'Concluído',
        emoji: '✅',
        phase: 'concluido',
        headerBg: 'bg-emerald-600',
        borderColor: 'border-emerald-300',
        badgeBg: 'bg-emerald-100 text-emerald-900',
    },
];

export interface AdminStageHistoryEntry {
    stage: AdminProcessStageId;
    at: string; // ISO
    by: string;
    note?: string;
}

export interface AdminProcessCard {
    id: string; // `op:<orderId>` when linked to system OP, or `manual:<timestamp>` when created at Recebimento Samuel
    orderNumber: string;
    linkedOrderId?: string;
    sector: AdminMachineSector;
    machineLabel?: string; // e.g., "Trefila 1", "Treliça 2", "Malha 1"
    productCode?: string; // Código do produto principal / saída (CA-60, Treliça, Malha)
    productLabel: string; // e.g., "Bitola 4.20mm" or "ET12 LEVE 12M"
    inputProductCode?: string; // Trefila: código do Fio Máquina de entrada
    inputProductLabel?: string; // Trefila: bitola/descrição do Fio Máquina de entrada
    quantityLabel?: string; // e.g., "2.500 kg" or "1.000 pçs"
    stage: AdminProcessStageId;
    stageEnteredAt: string; // ISO
    createdAt: string; // ISO
    createdBy: string;
    notes?: string;
    queuePriority?: number; // Ordem de sequência na fila da máquina (menor = próxima a rodar)
    closingSheetDraft?: any; // Rascunho/dados salvos da Planilha de Fechamento (editável pelo ADM)
    mercoWorkSeconds?: number; // Tempo ativo cronometrado gerando etiquetas no Merco
    pcpDeliveryAlertMuted?: boolean; // Permite silenciar manualmente o alerta no Quadro PCP na etapa 7
    history: AdminStageHistoryEntry[];
    archived?: boolean; // hidden/dismissed manually
}

export interface MachineNoOpAlert {
    machineName: string;
    message: string;
    triggeredAt: string; // ISO
    triggeredBy: string;
}

export interface AdminProcessStore {
    cutoffDate: string; // YYYY-MM-DD (OPs antigas antes desta data não são puxadas automaticamente)
    cards: Record<string, AdminProcessCard>;
    machineNoOpAlerts?: Record<string, MachineNoOpAlert>;
}

const LOCAL_STORAGE_KEY = 'msm_admin_process_kanban_v1';
const DB_CONFIG_ID = 'admin_process_kanban_v1';

export const getTodayDateStr = (): string => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
};

export const getDefaultAdminProcessStore = (): AdminProcessStore => ({
    cutoffDate: getTodayDateStr(),
    cards: {},
    machineNoOpAlerts: {},
});

export const loadAdminProcessStore = async (): Promise<AdminProcessStore> => {
    let localStore: AdminProcessStore = getDefaultAdminProcessStore();
    try {
        const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
                localStore = {
                    cutoffDate: parsed.cutoffDate || getTodayDateStr(),
                    cards: parsed.cards || {},
                    machineNoOpAlerts: parsed.machineNoOpAlerts || {},
                };
            }
        }
    } catch (_) {}

    try {
        const { data, error } = await supabase
            .from('pcp_shift_config')
            .select('work_days')
            .eq('id', DB_CONFIG_ID)
            .maybeSingle();

        if (!error && data && data.work_days && typeof data.work_days === 'object' && !Array.isArray(data.work_days)) {
            const remote = data.work_days as Partial<AdminProcessStore>;
            const merged: AdminProcessStore = {
                cutoffDate: remote.cutoffDate || localStore.cutoffDate || getTodayDateStr(),
                cards: remote.cards || {},
                machineNoOpAlerts: remote.machineNoOpAlerts || {},
            };
            try {
                localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(merged));
            } catch (_) {}
            return merged;
        }
    } catch (_) {}

    return localStore;
};

export const saveAdminProcessStore = async (store: AdminProcessStore): Promise<boolean> => {
    try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(store));
    } catch (_) {}

    try {
        const { error } = await supabase
            .from('pcp_shift_config')
            .upsert(
                {
                    id: DB_CONFIG_ID,
                    work_start: store.cutoffDate,
                    work_end: 'admin_kanban_v1',
                    lunch_start: '00:00',
                    lunch_end: '00:00',
                    work_days: store,
                    updated_at: new Date().toISOString(),
                },
                { onConflict: 'id' }
            );
        return !error;
    } catch (_) {
        return false;
    }
};

/**
 * Remove automaticamente do Processos ADM qualquer card vinculado a uma OP excluída no PCP/sistema.
 */
export const removeAdminProcessCardsForOrder = async (
    orderId: string,
    orderNumber?: string
): Promise<void> => {
    try {
        const store = await loadAdminProcessStore();
        const normTarget = normalizeOpNumber(orderNumber);
        let changed = false;

        for (const [key, card] of Object.entries(store.cards)) {
            const matchById = card.linkedOrderId === orderId || key === `op:${orderId}`;
            const matchByNum =
                Boolean(normTarget) &&
                normalizeOpNumber(card.orderNumber) === normTarget &&
                card.stage !== 'recebimento_samuel';

            if (matchById || matchByNum) {
                delete store.cards[key];
                changed = true;
            }
        }

        if (changed) {
            await saveAdminProcessStore(store);
        }
    } catch (err) {
        console.error('Erro ao limpar card do Processos ADM após exclusão de OP:', err);
    }
};

export const detectOrderSector = (order: ProductionOrderData): AdminMachineSector => {
    const m = (order.machine || '').toLowerCase();
    if (m.includes('malha')) return 'Malha';
    if (m.includes('treli') || order.trelicaModel || order.tamanho) return 'Treliça';
    return 'Trefila';
};

export const buildOrderProductLabel = (order: ProductionOrderData): string => {
    const sector = detectOrderSector(order);
    if (sector === 'Trefila') {
        return order.targetBitola ? `Bitola ${order.targetBitola}mm` : (order.trelicaModel || 'Trefila CA-60');
    }
    const parts = [order.trelicaModel, order.tamanho ? `${order.tamanho}m` : ''].filter(Boolean);
    return parts.join(' • ') || (order.targetBitola ? `Ø ${order.targetBitola}mm` : sector);
};

export const buildOrderQuantityLabel = (order: ProductionOrderData): string => {
    const sector = detectOrderSector(order);
    if (sector === 'Trefila') {
        const w = order.actualProducedWeight || order.totalWeight || 0;
        return w > 0 ? `${Math.round(w).toLocaleString('pt-BR')} kg` : '';
    }
    const qty = order.actualProducedQuantity || order.quantityToProduce || 0;
    return qty > 0 ? `${Math.round(qty).toLocaleString('pt-BR')} pçs` : '';
};

const normalizeOpNumber = (num?: string): string =>
    (num || '').replace(/[#\s]/g, '').toUpperCase();

const getOrderDateStr = (order: ProductionOrderData): string => {
    const candidate = order.endTime || order.startTime || order.creationDate || '';
    if (!candidate) return '';
    return candidate.slice(0, 10);
};

export const STAGE_INDEX_MAP: Record<AdminProcessStageId, number> = ADMIN_PROCESS_STAGES.reduce(
    (acc, s, idx) => {
        acc[s.id] = idx;
        return acc;
    },
    {} as Record<AdminProcessStageId, number>
);

export const getNextStage = (stage: AdminProcessStageId): AdminProcessStageId | null => {
    const idx = STAGE_INDEX_MAP[stage];
    if (idx === undefined || idx >= ADMIN_PROCESS_STAGES.length - 1) return null;
    return ADMIN_PROCESS_STAGES[idx + 1].id;
};

export const getPrevStage = (stage: AdminProcessStageId): AdminProcessStageId | null => {
    const idx = STAGE_INDEX_MAP[stage];
    if (idx === undefined || idx <= 0) return null;
    return ADMIN_PROCESS_STAGES[idx - 1].id;
};

/**
 * Mescla os cards persistidos no Kanban ADM com as OPs reais do sistema (`productionOrders`):
 * - OPs manuais criadas em "Recebimento OP (Samuel)" são vinculadas automaticamente quando uma OP com o mesmo número aparece no MSM.
 * - OPs que entram em `in_progress` avançam automaticamente para `em_producao`.
 * - OPs que entram em `completed` avançam automaticamente para `planilha_fechamento` (se ainda estiverem em etapa anterior).
 * - OPs antigas finalizadas antes de `cutoffDate` são ignoradas para manter o quadro limpo.
 */
export const buildMergedKanbanCards = (
    store: AdminProcessStore,
    productionOrders: ProductionOrderData[]
): AdminProcessCard[] => {
    const resultMap: Record<string, AdminProcessCard> = {};
    const claimedOrderIds = new Set<string>();

    // Index system orders by normalized orderNumber and by id
    const ordersById = new Map<string, ProductionOrderData>();
    const ordersByNum = new Map<string, ProductionOrderData>();
    for (const o of productionOrders) {
        if ((o as any).isGhostOrder) continue;
        ordersById.set(o.id, o);
        const norm = normalizeOpNumber(o.orderNumber);
        if (norm) ordersByNum.set(norm, o);
    }

    // 1. Process stored cards first (manual or previously synced)
    const hasLoadedSystemOrders = productionOrders.length > 0;
    for (const card of Object.values(store.cards)) {
        if (card.archived) continue;

        let linkedOrder: ProductionOrderData | undefined;
        if (card.linkedOrderId) {
            linkedOrder = ordersById.get(card.linkedOrderId);
        }
        if (!linkedOrder && card.orderNumber) {
            linkedOrder = ordersByNum.get(normalizeOpNumber(card.orderNumber));
        }

        // Se o card estava vinculado a uma OP do PCP (ou já avançou além de Recebimento Samuel)
        // e a OP foi excluída do sistema, não exibir card "fantasma"!
        const wasLinkedToPcp = Boolean(card.linkedOrderId) || card.id.startsWith('op:');
        if (hasLoadedSystemOrders && wasLinkedToPcp && !linkedOrder) {
            continue;
        }

        const merged: AdminProcessCard = { ...card };

        if (linkedOrder) {
            claimedOrderIds.add(linkedOrder.id);
            merged.linkedOrderId = linkedOrder.id;
            merged.orderNumber = linkedOrder.orderNumber || merged.orderNumber;
            merged.sector = detectOrderSector(linkedOrder);
            merged.machineLabel = linkedOrder.machine || merged.machineLabel;
            if (linkedOrder.productCode && !merged.productCode) {
                merged.productCode = linkedOrder.productCode;
            }
            const qty = buildOrderQuantityLabel(linkedOrder);
            if (qty) merged.quantityLabel = qty;

            // Auto-advance based on live machine status
            if (linkedOrder.status === 'in_progress' && STAGE_INDEX_MAP[merged.stage] < STAGE_INDEX_MAP.em_producao) {
                merged.stage = 'em_producao';
                merged.stageEnteredAt = linkedOrder.startTime || merged.stageEnteredAt;
            } else if (
                linkedOrder.status === 'completed' &&
                STAGE_INDEX_MAP[merged.stage] <= STAGE_INDEX_MAP.em_producao
            ) {
                merged.stage = 'planilha_fechamento';
                merged.stageEnteredAt = linkedOrder.endTime || merged.stageEnteredAt;
            }
        }

        resultMap[merged.id] = merged;
    }

    // 2. Pull live/recent system OPs that aren't in store yet
    const cutoff = store.cutoffDate || getTodayDateStr();
    for (const order of productionOrders) {
        if ((order as any).isGhostOrder) continue;
        if (claimedOrderIds.has(order.id)) continue;

        const key = `op:${order.id}`;
        if (store.cards[key]?.archived) continue;

        const orderDate = getOrderDateStr(order);
        const isActiveNow = order.status === 'in_progress' || order.status === 'pending';
        const isRecentCompleted = order.status === 'completed' && orderDate >= cutoff;

        if (!isActiveNow && !isRecentCompleted) continue;

        let initialStage: AdminProcessStageId = 'enviado_maquina';
        let enteredAt = order.creationDate || new Date().toISOString();
        if (order.status === 'in_progress') {
            initialStage = 'em_producao';
            enteredAt = order.startTime || enteredAt;
        } else if (order.status === 'completed') {
            initialStage = 'planilha_fechamento';
            enteredAt = order.endTime || enteredAt;
        }

        const sector = detectOrderSector(order);
        resultMap[key] = {
            id: key,
            orderNumber: order.orderNumber || order.id.slice(0, 8),
            linkedOrderId: order.id,
            sector,
            machineLabel: order.machine || sector,
            productCode: order.productCode || undefined,
            productLabel: buildOrderProductLabel(order),
            quantityLabel: buildOrderQuantityLabel(order),
            stage: initialStage,
            stageEnteredAt: enteredAt,
            createdAt: order.creationDate || enteredAt,
            createdBy: 'Sistema (MSM)',
            history: [
                {
                    stage: initialStage,
                    at: enteredAt,
                    by: 'Sistema (MSM)',
                    note:
                        order.status === 'completed'
                            ? 'OP finalizada na máquina — puxada automaticamente para fechamento'
                            : order.status === 'in_progress'
                                ? 'OP em produção na máquina'
                                : 'OP programada na fila da máquina',
                },
            ],
        };
    }

    return Object.values(resultMap).sort((a, b) => {
        const ta = new Date(a.stageEnteredAt || a.createdAt).getTime();
        const tb = new Date(b.stageEnteredAt || b.createdAt).getTime();
        return tb - ta;
    });
};

export const formatTimeWaiting = (isoDate?: string): { text: string; severity: 'ok' | 'warn' | 'late' } => {
    if (!isoDate) return { text: 'agora', severity: 'ok' };
    const diffMs = Math.max(0, Date.now() - new Date(isoDate).getTime());
    const mins = Math.floor(diffMs / 60000);
    const hours = Math.floor(mins / 60);
    const days = Math.floor(hours / 24);

    if (days >= 2) return { text: `há ${days}d`, severity: 'late' };
    if (days === 1) return { text: `há 1d ${hours % 24}h`, severity: 'warn' };
    if (hours >= 1) return { text: `há ${hours}h`, severity: hours >= 18 ? 'warn' : 'ok' };
    if (mins >= 1) return { text: `há ${mins}m`, severity: 'ok' };
    return { text: 'agora', severity: 'ok' };
};

export const formatDurationMs = (ms: number): string => {
    const safeMs = Math.max(0, ms);
    const totalSec = Math.floor(safeMs / 1000);
    if (totalSec < 60) return `${totalSec}s`;
    const totalMin = Math.floor(totalSec / 60);
    const hours = Math.floor(totalMin / 60);
    const days = Math.floor(hours / 24);
    if (days >= 1) {
        const remH = hours % 24;
        return remH > 0 ? `${days}d ${remH}h` : `${days}d`;
    }
    if (hours >= 1) {
        const remM = totalMin % 60;
        return remM > 0 ? `${hours}h ${remM}m` : `${hours}h`;
    }
    return `${totalMin}m`;
};

export interface StageTimingSummary {
    stage: AdminProcessStageId;
    durationMs: number;
    isCurrent: boolean;
}

/**
 * Calcula o tempo gasto em cada etapa do processo e o tempo total do ciclo da OP no ADM.
 */
export const computeCardStageTimings = (
    card: AdminProcessCard
): {
    stages: StageTimingSummary[];
    currentStageMs: number;
    totalCycleMs: number;
    admClosingMs: number;
} => {
    const now = Date.now();
    const sorted = [...(card.history || [])]
        .filter((h) => h && h.at)
        .sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

    const totalsByStage = new Map<AdminProcessStageId, number>();

    // Consolidar apenas transições reais de etapa para medir tempo exato em cada etapa
    const transitions: { stage: AdminProcessStageId; atMs: number }[] = [];
    for (const h of sorted) {
        const t = new Date(h.at).getTime();
        if (isNaN(t)) continue;
        const last = transitions[transitions.length - 1];
        if (!last || last.stage !== h.stage) {
            transitions.push({ stage: h.stage, atMs: t });
        }
    }

    if (transitions.length === 0) {
        const start = new Date(card.stageEnteredAt || card.createdAt || now).getTime();
        transitions.push({ stage: card.stage, atMs: isNaN(start) ? now : start });
    }

    for (let i = 0; i < transitions.length; i++) {
        const cur = transitions[i];
        const next = transitions[i + 1];
        if (cur.stage === 'concluido') continue;
        const endMs = next ? next.atMs : now;
        const dur = Math.max(0, endMs - cur.atMs);
        totalsByStage.set(cur.stage, (totalsByStage.get(cur.stage) || 0) + dur);
    }

    const stages: StageTimingSummary[] = ADMIN_PROCESS_STAGES.filter((s) =>
        totalsByStage.has(s.id)
    ).map((s) => ({
        stage: s.id,
        durationMs: totalsByStage.get(s.id) || 0,
        isCurrent: card.stage === s.id && card.stage !== 'concluido',
    }));

    const firstStartMs = transitions[0]?.atMs || now;
    const lastTransition = transitions[transitions.length - 1];
    const cycleEndMs =
        card.stage === 'concluido' && lastTransition ? lastTransition.atMs : now;
    const totalCycleMs = Math.max(0, cycleEndMs - firstStartMs);

    const currentStageStartMs = new Date(card.stageEnteredAt || card.createdAt || now).getTime();
    const currentStageMs =
        card.stage === 'concluido' ? 0 : Math.max(0, now - (isNaN(currentStageStartMs) ? now : currentStageStartMs));

    const closingStageIds: AdminProcessStageId[] = [
        'planilha_fechamento',
        'etiqueta_merco',
        'levar_pcp_samuel',
        'baixar_estoque_msm',
        'arquivar_documento',
    ];
    const admClosingMs = closingStageIds.reduce((sum, id) => sum + (totalsByStage.get(id) || 0), 0);

    return { stages, currentStageMs, totalCycleMs, admClosingMs };
};
