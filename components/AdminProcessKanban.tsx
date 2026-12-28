import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabaseClient';
import AdminTransferRow from './AdminTransferRow';
import AdminReceivingRow from './AdminReceivingRow';
import {
    DefaultMalhaGauges,
    DefaultTrelicaGauges,
    type ConferenceData,
    type Page,
    type ProductionOrderData,
    type StockGauge,
    type StockItem,
    type User,
} from '../types';
import {
    ADMIN_PROCESS_STAGES,
    AdminMachineSector,
    AdminProcessCard,
    AdminProcessPhase,
    AdminProcessStageId,
    AdminProcessStore,
    STAGE_INDEX_MAP,
    buildMergedKanbanCards,
    computeCardStageTimings,
    formatDurationMs,
    formatTimeWaiting,
    getDefaultAdminProcessStore,
    getNextStage,
    getPrevStage,
    loadAdminProcessStore,
    saveAdminProcessStore,
} from '../services/adminProcessService';

export interface StockConversionPayload {
    orderNumber: string;
    machineName: string;
    performedBy: string;
    productionStartDate?: string;
    productionEndDate?: string;
    conversions: {
        sourceLotId?: string;
        sourceLotNumber: string;
        sourceBitola: string;
        sourceWeight: number;
        newLotNumber: string;
        outputBitola: string;
        outputWeight: number;
        outputProductCode?: string;
        outputDescription?: string;
    }[];
}

interface AdminProcessKanbanProps {
    productionOrders: ProductionOrderData[];
    gauges: StockGauge[];
    stock?: StockItem[];
    conferences?: ConferenceData[];
    users?: User[];
    currentUser: User | null;
    setPage: (page: Page) => void;
    deleteProductionOrder?: (orderId: string) => Promise<void>;
    onConvertStockToCa60?: (payload: StockConversionPayload) => Promise<void>;
    onDeductTransferStock?: (payload: {
        transferCode: string;
        destination: string;
        stockItemIds: string[];
        performedBy: string;
    }) => Promise<void>;
    onRestoreTransferStock?: (payload: {
        transferCode: string;
        stockItemIds: string[];
        performedBy: string;
    }) => Promise<void>;
    onFinalizeReceivingToStock?: (data: ConferenceData) => Promise<void>;
    showNotification: (message: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

const SECTOR_MACHINES: Record<AdminMachineSector, string[]> = {
    Trefila: ['Trefila 1', 'Trefila 2'],
    'Treliça': ['Treliça 1', 'Treliça 2'],
    Malha: ['Malha 1', 'Malha 2'],
};

const SECTOR_BADGE: Record<AdminMachineSector, string> = {
    Trefila: 'bg-sky-100 text-sky-800 border-sky-200',
    'Treliça': 'bg-indigo-100 text-indigo-800 border-indigo-200',
    Malha: 'bg-purple-100 text-purple-800 border-purple-200',
};

const PHASE_FILTERS: { id: 'all' | AdminProcessPhase; label: string }[] = [
    { id: 'all', label: '📋 Fluxo Completo (1–10)' },
    { id: 'abertura', label: '📩 Abertura OP (1–2)' },
    { id: 'producao', label: '⚙️ Em Produção (3–4)' },
    { id: 'fechamento', label: '📊 Fechamento ADM (5–9)' },
    { id: 'concluido', label: '✅ Concluídas (10)' },
];

const AdminProcessKanban: React.FC<AdminProcessKanbanProps> = ({
    productionOrders,
    gauges,
    stock = [],
    conferences = [],
    users = [],
    currentUser,
    setPage,
    deleteProductionOrder,
    onConvertStockToCa60,
    onDeductTransferStock,
    onRestoreTransferStock,
    onFinalizeReceivingToStock,
    showNotification,
}) => {
    const [store, setStore] = useState<AdminProcessStore>(getDefaultAdminProcessStore);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);

    // Filters
    const [sectorFilter, setSectorFilter] = useState<'Todas' | AdminMachineSector>('Todas');
    const [phaseFilter, setPhaseFilter] = useState<'all' | AdminProcessPhase>('all');
    const [viewMode, setViewMode] = useState<'lanes' | 'columns'>('lanes');
    const [searchTerm, setSearchTerm] = useState('');
    const [draggedCardId, setDraggedCardId] = useState<string | null>(null);
    const [dragOverCell, setDragOverCell] = useState<string | null>(null);

    // Modals
    const [isNewModalOpen, setIsNewModalOpen] = useState(false);
    const [newOpNumber, setNewOpNumber] = useState('');
    const [newSector, setNewSector] = useState<AdminMachineSector>('Treliça');
    const [newMachineLabel, setNewMachineLabel] = useState('Treliça 1');
    const [selectedProductKey, setSelectedProductKey] = useState('');
    const [selectedInputKey, setSelectedInputKey] = useState(''); // Trefila: Fio Máquina entrada
    const [selectedOutputKey, setSelectedOutputKey] = useState(''); // Trefila: CA-60 saída
    const [newQuantityLabel, setNewQuantityLabel] = useState('');
    const [newNotes, setNewNotes] = useState('');

    const [detailCard, setDetailCard] = useState<AdminProcessCard | null>(null);
    const [detailNoteInput, setDetailNoteInput] = useState('');
    const [showCutoffConfig, setShowCutoffConfig] = useState(false);
    const [queueIndexByCell, setQueueIndexByCell] = useState<Record<string, number>>({});
    const [queueModalCell, setQueueModalCell] = useState<{ laneName: string; phase: AdminProcessPhase } | null>(null);
    const [liveProcessCard, setLiveProcessCard] = useState<AdminProcessCard | null>(null);
    const [closingReviewCard, setClosingReviewCard] = useState<AdminProcessCard | null>(null);
    const [closingReviewNotes, setClosingReviewNotes] = useState('');
    const [mercoTimerCard, setMercoTimerCard] = useState<AdminProcessCard | null>(null);
    const [mercoSessionSec, setMercoSessionSec] = useState<number>(0);
    const [mercoNotes, setMercoNotes] = useState<string>('');
    const [stockBaixaCard, setStockBaixaCard] = useState<AdminProcessCard | null>(null);
    const [stockBaixaPassword, setStockBaixaPassword] = useState<string>('');
    const [stockBaixaError, setStockBaixaError] = useState<string>('');
    const [isConvertingStock, setIsConvertingStock] = useState<boolean>(false);
    const [convertedSuccessModal, setConvertedSuccessModal] = useState<{
        orderNumber: string;
        lots: { lotNumber: string; bitola: string; weight: number }[];
    } | null>(null);
    const [stageReviewModal, setStageReviewModal] = useState<{
        card: AdminProcessCard;
        stageId: AdminProcessStageId;
    } | null>(null);

    useEffect(() => {
        if (!mercoTimerCard) return;
        setMercoSessionSec(0);
        const timer = setInterval(() => {
            setMercoSessionSec((s) => s + 1);
        }, 1000);
        return () => clearInterval(timer);
    }, [mercoTimerCard?.id]);

    const userName = currentUser?.username || 'gestor';

    // Catálogos puxados do cadastro de Gestão de Lotes / Bitolas
    const catalogTrelica = useMemo(() => {
        const fromDb = gauges.filter((g) => (g.materialType || '').toLowerCase() === 'treliça');
        const map = new Map<string, StockGauge>();
        DefaultTrelicaGauges.forEach((d, idx) => {
            const key = (d.productCode || d.description || `def-tr-${idx}`).trim();
            map.set(key, { ...d, id: d.id || `def-tr-${idx}` });
        });
        fromDb.forEach((g) => {
            const key = (g.productCode || g.description || g.id).trim();
            map.set(key, g);
        });
        return Array.from(map.values()).sort((a, b) =>
            (a.description || a.gauge || '').localeCompare(b.description || b.gauge || '', 'pt-BR')
        );
    }, [gauges]);

    const catalogMalha = useMemo(() => {
        const fromDb = gauges.filter((g) => (g.materialType || '').toLowerCase() === 'malha');
        const map = new Map<string, StockGauge>();
        DefaultMalhaGauges.forEach((d, idx) => {
            const key = (d.productCode || d.description || `def-ml-${idx}`).trim();
            map.set(key, { ...d, id: d.id || `def-ml-${idx}` });
        });
        fromDb.forEach((g) => {
            const key = (g.productCode || g.description || g.id).trim();
            map.set(key, g);
        });
        return Array.from(map.values()).sort((a, b) =>
            (a.description || a.gauge || '').localeCompare(b.description || b.gauge || '', 'pt-BR')
        );
    }, [gauges]);

    const catalogFioMaquina = useMemo(() => {
        return gauges
            .filter((g) => {
                const t = (g.materialType || '').toLowerCase();
                return t === 'fio máquina' || t === 'fio maquina';
            })
            .sort((a, b) => parseFloat((a.gauge || '0').replace(',', '.')) - parseFloat((b.gauge || '0').replace(',', '.')));
    }, [gauges]);

    const catalogCa60 = useMemo(() => {
        return gauges
            .filter((g) => {
                const t = (g.materialType || '').toLowerCase();
                return t === 'ca-60' || t === 'ca60';
            })
            .sort((a, b) => parseFloat((a.gauge || '0').replace(',', '.')) - parseFloat((b.gauge || '0').replace(',', '.')));
    }, [gauges]);

    // Disponibilidade ao vivo das máquinas
    const machineAvailability = useMemo(() => {
        const info: Record<string, { inProgressOp?: string; pendingCount: number }> = {};
        (['Trefila 1', 'Trefila 2', 'Treliça 1', 'Treliça 2', 'Malha 1', 'Malha 2'] as const).forEach((m) => {
            info[m] = { pendingCount: 0 };
        });
        for (const o of productionOrders) {
            if ((o as any).isGhostOrder || !o.machine) continue;
            const m = o.machine;
            if (!info[m]) info[m] = { pendingCount: 0 };
            if (o.status === 'in_progress') {
                info[m].inProgressOp = o.orderNumber || o.id.slice(0, 6);
            } else if (o.status === 'pending') {
                info[m].pendingCount += 1;
            }
        }
        return info;
    }, [productionOrders]);

    useEffect(() => {
        let mounted = true;
        loadAdminProcessStore().then((loaded) => {
            if (mounted) {
                setStore(loaded);
                setLoading(false);
            }
        });

        const channel = supabase
            .channel('admin-process-kanban-realtime')
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'pcp_shift_config', filter: 'id=eq.admin_process_kanban_v1' },
                async () => {
                    const fresh = await loadAdminProcessStore();
                    if (mounted) setStore(fresh);
                }
            )
            .subscribe();

        return () => {
            mounted = false;
            supabase.removeChannel(channel);
        };
    }, []);

    const persistStore = async (next: AdminProcessStore) => {
        setStore(next);
        setSaving(true);
        const ok = await saveAdminProcessStore(next);
        setSaving(false);
        if (!ok) {
            showNotification('Salvo localmente, mas houve falha ao sincronizar na nuvem.', 'warning');
        }
    };

    const allCards = useMemo(
        () => buildMergedKanbanCards(store, productionOrders),
        [store, productionOrders]
    );

    const filteredCards = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        return allCards.filter((card) => {
            if (sectorFilter !== 'Todas' && card.sector !== sectorFilter) return false;
            if (q) {
                const hay = `${card.orderNumber} ${card.productCode || ''} ${card.inputProductCode || ''} ${card.productLabel} ${card.inputProductLabel || ''} ${card.machineLabel || ''} ${card.notes || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [allCards, sectorFilter, searchTerm]);

    const visibleStages = useMemo(() => {
        if (phaseFilter === 'all') return ADMIN_PROCESS_STAGES;
        return ADMIN_PROCESS_STAGES.filter((s) => s.phase === phaseFilter);
    }, [phaseFilter]);

    // KPI counts (respecting sectorFilter)
    const kpis = useMemo(() => {
        const base = sectorFilter === 'Todas' ? allCards : allCards.filter((c) => c.sector === sectorFilter);
        const abertura = base.filter((c) => STAGE_INDEX_MAP[c.stage] <= 1).length;
        const producao = base.filter((c) => c.stage === 'enviado_maquina' || c.stage === 'em_producao').length;
        const fechamento = base.filter((c) => STAGE_INDEX_MAP[c.stage] >= 4 && STAGE_INDEX_MAP[c.stage] <= 8).length;
        const concluido = base.filter((c) => c.stage === 'concluido').length;
        return { abertura, producao, fechamento, concluido };
    }, [allCards, sectorFilter]);

    // Resumo ao vivo da OP na máquina (Trabalhando / Pausada / Aguardando Operador + Início + Previsão de Término)
    const getLiveProductionSnapshot = (card: AdminProcessCard) => {
        const normNum = (card.orderNumber || '').replace(/[#\s]/g, '').toUpperCase();
        const linked = productionOrders.find(
            (o) =>
                (card.linkedOrderId && o.id === card.linkedOrderId) ||
                (normNum && (o.orderNumber || '').replace(/[#\s]/g, '').toUpperCase() === normNum)
        );

        const formatShortDate = (iso?: string) => {
            if (!iso) return '—';
            if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
                const [y, m, d] = iso.split('-');
                return `${d}/${m}`;
            }
            const dt = new Date(iso);
            if (isNaN(dt.getTime())) return '—';
            return dt.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
        };

        const addDaysStr = (baseIso?: string, days = 1) => {
            if (!baseIso) return '—';
            const dt = /^\d{4}-\d{2}-\d{2}$/.test(baseIso) ? new Date(`${baseIso}T12:00:00`) : new Date(baseIso);
            if (isNaN(dt.getTime())) return '—';
            const out = new Date(dt);
            out.setDate(out.getDate() + Math.max(0, days - 1));
            return out.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
        };

        if (!linked) {
            return {
                state: 'waiting' as const,
                statusLabel: '⏳ Aguardando Operador',
                badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
                startedAtText: 'Aguardando',
                forecastEndText: '—',
                progressText: card.quantityLabel || '',
                progressPct: 0,
                activeDowntimeReason: '',
                linkedOrder: null as ProductionOrderData | null,
            };
        }

        const rawAny = linked as any;
        const openDowntime = (linked.downtimeEvents || []).find((d: any) => !d.endTime && !d.resumeTime);
        const isPaused = Boolean(rawAny.isPaused || rawAny.status === 'paused' || openDowntime);
        const startIso = linked.startTime || rawAny.scheduledDate || linked.creationDate;
        const durationDays = Number(rawAny.durationDays || rawAny.scheduledDuration || 1);
        const forecastEndText = addDaysStr(rawAny.scheduledDate || linked.startTime || linked.creationDate, durationDays);

        let produced = 0;
        let target = 0;
        let unit = 'pçs';
        if (card.sector === 'Trefila') {
            produced = Number(linked.actualProducedWeight || 0);
            target = Number(linked.totalWeight || 0);
            unit = 'kg';
        } else {
            produced = Number(linked.actualProducedQuantity || 0);
            target = Number(linked.quantityToProduce || 0);
            unit = 'pçs';
        }
        const progressPct = target > 0 ? Math.min(100, Math.round((produced / target) * 100)) : 0;
        const progressText =
            target > 0
                ? `${Math.round(produced).toLocaleString('pt-BR')} / ${Math.round(target).toLocaleString('pt-BR')} ${unit}`
                : card.quantityLabel || '';

        if (linked.status === 'completed') {
            return {
                state: 'completed' as const,
                statusLabel: '✅ Finalizada na Máquina',
                badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
                startedAtText: formatShortDate(startIso),
                forecastEndText: formatShortDate(linked.endTime || forecastEndText),
                progressText,
                progressPct: 100,
                activeDowntimeReason: '',
                linkedOrder: linked,
            };
        }

        if (linked.status === 'pending' || card.stage === 'enviado_maquina') {
            return {
                state: 'waiting' as const,
                statusLabel: '⏳ Aguardando Operador',
                badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
                startedAtText: rawAny.scheduledDate ? `Prev. ${formatShortDate(rawAny.scheduledDate)}` : 'Aguardando',
                forecastEndText,
                progressText,
                progressPct,
                activeDowntimeReason: '',
                linkedOrder: linked,
            };
        }

        if (isPaused) {
            return {
                state: 'paused' as const,
                statusLabel: '⏸️ Pausada / Parada',
                badgeClass: 'bg-rose-100 text-rose-800 border-rose-300',
                startedAtText: formatShortDate(startIso),
                forecastEndText,
                progressText,
                progressPct,
                activeDowntimeReason: openDowntime?.reason || 'Parada registrada',
                linkedOrder: linked,
            };
        }

        return {
            state: 'running' as const,
            statusLabel: '🟢 Trabalhando',
            badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
            startedAtText: formatShortDate(startIso),
            forecastEndText,
            progressText,
            progressPct,
            activeDowntimeReason: '',
            linkedOrder: linked,
        };
    };

    const handleLaunchPcpCreateForCard = (card: AdminProcessCard) => {
        const machine = getCardMachineLaneName(card);
        try {
            sessionStorage.setItem(
                'msm_pcp_prefill_op',
                JSON.stringify({
                    adminCardId: card.id,
                    orderNumber: card.orderNumber,
                    machine,
                    sector: card.sector,
                    productCode: card.productCode || '',
                    productLabel: card.productLabel || '',
                    inputProductCode: card.inputProductCode || '',
                    inputProductLabel: card.inputProductLabel || '',
                    quantityLabel: card.quantityLabel || '',
                })
            );
        } catch (_) {}
        setPage('pcpBoard');
    };

    const handleLaunchFechamentoSheet = (card: AdminProcessCard) => {
        if (card.sector === 'Trefila') {
            try {
                sessionStorage.setItem(
                    'msm_fechamento_op_context',
                    JSON.stringify({
                        adminCardId: card.id,
                        linkedOrderId: card.linkedOrderId || '',
                        orderNumber: card.orderNumber,
                        inputProductLabel: card.inputProductLabel || '',
                        productLabel: card.productLabel || '',
                    })
                );
            } catch (_) {}
            setPage('trefilaFechamentoOP');
            return;
        }
        // Para Treliça e Malha: abre modal de revisão/fechamento rápido integrado
        setClosingReviewCard(card);
        setClosingReviewNotes(card.closingSheetDraft?.notes || card.notes || '');
    };

    const handleAdvanceButton = (card: AdminProcessCard, nextStage: AdminProcessStageId) => {
        // Quando sair de "Recebimento OP (Samuel)" para "Criar OP (MSM)",
        // abre o modal de Programação de OP no Quadro PCP já preenchido!
        if (card.stage === 'recebimento_samuel' && nextStage === 'gerado_msm' && !card.linkedOrderId) {
            handleLaunchPcpCreateForCard(card);
            return;
        }
        // Quando estiver em "5. Planilha de Fechamento", abre a Planilha preenchida automaticamente!
        if (card.stage === 'planilha_fechamento' && nextStage === 'etiqueta_merco') {
            handleLaunchFechamentoSheet(card);
            return;
        }
        // Quando estiver em "6. Gerar Etiqueta (Merco)", abre a janela com cronômetro de rastreamento!
        if (card.stage === 'etiqueta_merco' && nextStage === 'levar_pcp_samuel') {
            setMercoNotes('');
            setMercoTimerCard(card);
            return;
        }
        // Quando estiver em "8. Baixar Estoque no MSM", abre o modal de Conversão (Fio Máquina → CA-60) com senha!
        if (card.stage === 'baixar_estoque_msm' && nextStage === 'arquivar_documento') {
            setStockBaixaPassword('');
            setStockBaixaError('');
            setStockBaixaCard(card);
            return;
        }
        handleMoveCard(card, nextStage);
    };

    const handleMoveCard = async (card: AdminProcessCard, targetStage: AdminProcessStageId, note?: string) => {
        // Trava de segurança crítica: após Baixa/Conversão de estoque (etapa 9 ou 10), nunca permitir retroceder etapa!
        if (
            (card.stage === 'arquivar_documento' || card.stage === 'concluido') &&
            STAGE_INDEX_MAP[targetStage] < STAGE_INDEX_MAP[card.stage]
        ) {
            showNotification('🔒 Esta OP já teve o estoque baixado/convertido e não pode retroceder etapas.', 'warning');
            return;
        }
        const now = new Date().toISOString();
        const updatedCard: AdminProcessCard = {
            ...card,
            stage: targetStage,
            stageEnteredAt: now,
            notes: note?.trim() ? note.trim() : card.notes,
            history: [
                ...card.history,
                {
                    stage: targetStage,
                    at: now,
                    by: userName,
                    note: note?.trim() || undefined,
                },
            ],
        };

        const nextStore: AdminProcessStore = {
            ...store,
            cards: {
                ...store.cards,
                [card.id]: updatedCard,
            },
        };
        await persistStore(nextStore);
        if (detailCard?.id === card.id) {
            setDetailCard(updatedCard);
        }

        const stageDef = ADMIN_PROCESS_STAGES.find((s) => s.id === targetStage);
        showNotification(
            `OP #${card.orderNumber} movida para ${stageDef?.emoji || ''} ${stageDef?.label || targetStage}`,
            targetStage === 'concluido' ? 'success' : 'info'
        );
    };

    const handleArchiveCard = async (card: AdminProcessCard) => {
        // Se a OP está vinculada ao Quadro PCP / Sistema, cancela e exclui no sistema inteiro (PCP + lotes + ADM)!
        const linkedExists =
            card.linkedOrderId && productionOrders.some((o) => o.id === card.linkedOrderId);

        if (linkedExists && card.linkedOrderId && deleteProductionOrder) {
            await deleteProductionOrder(card.linkedOrderId);
            const fresh = await loadAdminProcessStore();
            setStore(fresh);
            setDetailCard(null);
            return;
        }

        if (!confirm(`Cancelar e remover a OP #${card.orderNumber} do Processos ADM?`)) return;
        const nextCards = { ...store.cards };
        delete nextCards[card.id];
        await persistStore({ ...store, cards: nextCards });
        setDetailCard(null);
        showNotification(`OP #${card.orderNumber} cancelada e removida.`, 'info');
    };

    const handleAddNote = async () => {
        if (!detailCard || !detailNoteInput.trim()) return;
        const now = new Date().toISOString();
        const updatedCard: AdminProcessCard = {
            ...detailCard,
            notes: detailNoteInput.trim(),
            history: [
                ...detailCard.history,
                {
                    stage: detailCard.stage,
                    at: now,
                    by: userName,
                    note: `Obs: ${detailNoteInput.trim()}`,
                },
            ],
        };
        const nextStore: AdminProcessStore = {
            ...store,
            cards: {
                ...store.cards,
                [detailCard.id]: updatedCard,
            },
        };
        await persistStore(nextStore);
        setDetailCard(updatedCard);
        setDetailNoteInput('');
        showNotification('Observação salva!', 'success');
    };

    const handleCreateManualOp = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newOpNumber.trim()) {
            showNotification('Informe o número da OP recebida do Samuel.', 'warning');
            return;
        }

        let productCode: string | undefined;
        let productLabel = '';
        let inputProductCode: string | undefined;
        let inputProductLabel: string | undefined;

        if (newSector === 'Trefila') {
            const inp = catalogFioMaquina.find((g) => (g.productCode || g.id) === selectedInputKey);
            const out = catalogCa60.find((g) => (g.productCode || g.id) === selectedOutputKey);
            if (!inp || !out) {
                showNotification('Selecione o Fio Máquina (Entrada) e o Fio CA-60 (Saída).', 'warning');
                return;
            }
            inputProductCode = inp.productCode || undefined;
            inputProductLabel = `Fio Máquina ${inp.gauge}${inp.description ? ` (${inp.description})` : ''}`;
            productCode = out.productCode || undefined;
            productLabel = `CA-60 ${out.gauge}${out.description ? ` (${out.description})` : ''}`;
        } else {
            const list = newSector === 'Treliça' ? catalogTrelica : catalogMalha;
            const chosen = list.find((g) => (g.productCode || g.id) === selectedProductKey);
            if (!chosen) {
                showNotification(`Selecione o modelo cadastrado de ${newSector}.`, 'warning');
                return;
            }
            productCode = chosen.productCode || undefined;
            productLabel = chosen.description || `${newSector} ${chosen.gauge}`;
        }

        const now = new Date().toISOString();
        const id = `manual:${Date.now()}`;
        const qtySuffix = newSector === 'Trefila' ? 'kg' : 'pçs';
        const formattedQty = newQuantityLabel.trim()
            ? /[a-zA-Z]/.test(newQuantityLabel)
                ? newQuantityLabel.trim()
                : `${newQuantityLabel.trim()} ${qtySuffix}`
            : undefined;

        const newCard: AdminProcessCard = {
            id,
            orderNumber: newOpNumber.trim().replace(/^#/, ''),
            sector: newSector,
            machineLabel: newMachineLabel.trim() || SECTOR_MACHINES[newSector][0],
            productCode,
            productLabel,
            inputProductCode,
            inputProductLabel,
            quantityLabel: formattedQty,
            stage: 'recebimento_samuel',
            stageEnteredAt: now,
            createdAt: now,
            createdBy: userName,
            notes: newNotes.trim() || undefined,
            history: [
                {
                    stage: 'recebimento_samuel',
                    at: now,
                    by: userName,
                    note: newNotes.trim() || 'OP recebida do PCP (Samuel)',
                },
            ],
        };

        const nextAlerts = { ...(store.machineNoOpAlerts || {}) };
        const assignedMachine = newCard.machineLabel || SECTOR_MACHINES[newSector][0];
        if (nextAlerts[assignedMachine]) {
            delete nextAlerts[assignedMachine];
        }

        const nextStore: AdminProcessStore = {
            ...store,
            cards: {
                ...store.cards,
                [id]: newCard,
            },
            machineNoOpAlerts: nextAlerts,
        };
        await persistStore(nextStore);
        setIsNewModalOpen(false);
        setNewOpNumber('');
        setSelectedProductKey('');
        setSelectedInputKey('');
        setSelectedOutputKey('');
        setNewQuantityLabel('');
        setNewNotes('');
        showNotification(`OP #${newCard.orderNumber} adicionada em Recebimento OP (Samuel)!`, 'success');
    };

    const handleChangeSectorInModal = (sec: AdminMachineSector) => {
        setNewSector(sec);
        setNewMachineLabel(SECTOR_MACHINES[sec][0]);
        setSelectedProductKey('');
        setSelectedInputKey('');
        setSelectedOutputKey('');
    };

    const openNewModalForMachine = (sec: AdminMachineSector, machineName: string) => {
        setNewSector(sec);
        setNewMachineLabel(machineName);
        setSelectedProductKey('');
        setSelectedInputKey('');
        setSelectedOutputKey('');
        setIsNewModalOpen(true);
    };

    const getCardMachineLaneName = (card: AdminProcessCard): string => {
        const raw = (card.machineLabel || '').trim();
        if (raw) {
            const lower = raw.toLowerCase();
            if (lower.includes('trefila 2')) return 'Trefila 2';
            if (lower.includes('trefila')) return 'Trefila 1';
            if (lower.includes('treli') && lower.includes('2')) return 'Treliça 2';
            if (lower.includes('treli')) return 'Treliça 1';
            if (lower.includes('malha') && lower.includes('2')) return 'Malha 2';
            if (lower.includes('malha')) return 'Malha 1';
        }
        return `${card.sector} 1`;
    };

    // Linhas (Swimlanes) por Máquina
    const machineLanes = useMemo(() => {
        const defaultLanes: {
            name: string;
            sector: AdminMachineSector;
            gradient: string;
            icon: string;
            alwaysShow: boolean;
        }[] = [
            { name: 'Trefila 1', sector: 'Trefila', gradient: 'from-[#1B3B59] to-[#2F6487]', icon: '⚙️', alwaysShow: true },
            { name: 'Trefila 2', sector: 'Trefila', gradient: 'from-[#0F4C75] to-[#3282B8]', icon: '⚙️', alwaysShow: false },
            { name: 'Treliça 1', sector: 'Treliça', gradient: 'from-[#6366F1] to-[#A855F7]', icon: '🏗️', alwaysShow: true },
            { name: 'Treliça 2', sector: 'Treliça', gradient: 'from-[#3B82F6] to-[#6366F1]', icon: '🏗️', alwaysShow: true },
            { name: 'Malha 1', sector: 'Malha', gradient: 'from-[#EC4899] to-[#F97316]', icon: '▦', alwaysShow: true },
            { name: 'Malha 2', sector: 'Malha', gradient: 'from-[#DB2777] to-[#EA580C]', icon: '▦', alwaysShow: false },
        ];

        const activeMachineNames = new Set(
            filteredCards.map((c) => getCardMachineLaneName(c))
        );

        return defaultLanes.filter((lane) => {
            if (sectorFilter !== 'Todas' && lane.sector !== sectorFilter) return false;
            return lane.alwaysShow || activeMachineNames.has(lane.name) || sectorFilter === lane.sector;
        });
    }, [filteredCards, sectorFilter]);

    const handleDropOnStage = async (targetStage: AdminProcessStageId) => {
        setDragOverCell(null);
        if (!draggedCardId) return;
        const card = allCards.find((c) => c.id === draggedCardId);
        setDraggedCardId(null);
        if (!card || card.stage === targetStage) return;
        await handleMoveCard(card, targetStage);
    };

    const handleUpdateCutoffDate = async (newDate: string) => {
        if (!newDate) return;
        await persistStore({ ...store, cutoffDate: newDate });
        showNotification(`Data de início atualizada para ${newDate.split('-').reverse().join('/')}.`, 'info');
    };

    const sortQueueCards = (cards: AdminProcessCard[]): AdminProcessCard[] => {
        return [...cards].sort((a, b) => {
            const pa = a.queuePriority ?? 999999;
            const pb = b.queuePriority ?? 999999;
            if (pa !== pb) return pa - pb;
            const sa = STAGE_INDEX_MAP[a.stage] - STAGE_INDEX_MAP[b.stage];
            if (sa !== 0) return sa;
            return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        });
    };

    const handleReorderQueue = async (orderedCards: AdminProcessCard[], fromIdx: number, toIdx: number) => {
        if (toIdx < 0 || toIdx >= orderedCards.length || fromIdx === toIdx) return;
        const reordered = [...orderedCards];
        const [moved] = reordered.splice(fromIdx, 1);
        reordered.splice(toIdx, 0, moved);

        const nextCards = { ...store.cards };
        reordered.forEach((c, index) => {
            nextCards[c.id] = {
                ...(nextCards[c.id] || c),
                queuePriority: index + 1,
            };
        });

        await persistStore({ ...store, cards: nextCards });
        showNotification(
            toIdx === 0
                ? `⭐ OP #${moved.orderNumber} definida como 1ª (Próxima) da fila!`
                : `Sequência da fila atualizada!`,
            'success'
        );
    };

    const handleTogglePcpDeliveryAlert = async (card: AdminProcessCard) => {
        const nextMuted = !card.pcpDeliveryAlertMuted;
        const updated: AdminProcessCard = {
            ...card,
            pcpDeliveryAlertMuted: nextMuted,
        };
        await persistStore({
            ...store,
            cards: {
                ...store.cards,
                [card.id]: updated,
            },
        });
        showNotification(
            nextMuted
                ? `Aviso da OP #${card.orderNumber} ocultado do Quadro PCP.`
                : `🔔 Alerta enviado ao Quadro PCP: OP #${card.orderNumber} finalizada — falta levar p/ PCP (Samuel)!`,
            nextMuted ? 'info' : 'warning'
        );
    };

    const handleToggleNoOpAlert = async (machineName: string, isOperatingNow = false) => {
        const currentAlerts = { ...(store.machineNoOpAlerts || {}) };
        if (currentAlerts[machineName]) {
            delete currentAlerts[machineName];
            await persistStore({ ...store, machineNoOpAlerts: currentAlerts });
            showNotification(`Alerta removido de ${machineName}.`, 'info');
        } else {
            const msg = isOperatingNow
                ? 'Sem próxima OP na fila — Verificar com PCP (Samuel)'
                : 'Sem OP — Verificar com PCP (Samuel)';
            currentAlerts[machineName] = {
                machineName,
                message: msg,
                triggeredAt: new Date().toISOString(),
                triggeredBy: userName,
            };
            await persistStore({ ...store, machineNoOpAlerts: currentAlerts });
            showNotification(`🚨 Alerta enviado ao Quadro PCP: ${machineName} (${msg})!`, 'warning');
        }
    };

    return (
        <div className="space-y-2 pb-4">
            {/* Header Banner Ultra-Compacto */}
            <div className="bg-gradient-to-r from-[#0A2A3D] via-[#0F3F5C] to-[#145374] rounded-xl px-3.5 py-2.5 text-white shadow-md">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
                    <div className="min-w-0 flex items-center gap-2.5 flex-wrap">
                        <h1 className="text-sm sm:text-base font-black tracking-tight flex items-center gap-1.5 !text-white">
                            <span>📋</span>
                            <span>Processos ADM</span>
                        </h1>
                        <span className="px-2 py-0.5 rounded-full bg-cyan-400/20 border border-cyan-300/30 text-cyan-200 text-[9px] font-black uppercase tracking-wider">
                            Trefila • Treliça • Malha
                        </span>
                        {saving && (
                            <span className="text-[10px] font-bold text-amber-300 animate-pulse">
                                Salvando...
                            </span>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                            type="button"
                            onClick={() => setIsNewModalOpen(true)}
                            className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[11px] shadow-sm flex items-center gap-1 transition cursor-pointer"
                        >
                            <span>➕</span>
                            <span>Receber OP (Samuel)</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setShowCutoffConfig((v) => !v)}
                            className="px-2 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white font-bold text-[10px] flex items-center gap-1 transition cursor-pointer"
                            title="Definir a partir de qual data puxar OPs finalizadas automaticamente"
                        >
                            <span>📅</span>
                            <span>Desde {store.cutoffDate.split('-').reverse().join('/')}</span>
                        </button>
                    </div>
                </div>

                {showCutoffConfig && (
                    <div className="mt-2 pt-2 border-t border-white/15 flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="text-sky-100 font-semibold">
                            Puxar OPs finalizadas automaticamente a partir de:
                        </span>
                        <input
                            type="date"
                            value={store.cutoffDate}
                            onChange={(e) => handleUpdateCutoffDate(e.target.value)}
                            className="px-2 py-0.5 rounded bg-white text-slate-900 font-bold text-[11px]"
                        />
                    </div>
                )}

                {/* KPI Strip Compacto */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 mt-2">
                    <button
                        type="button"
                        onClick={() => setPhaseFilter(phaseFilter === 'abertura' ? 'all' : 'abertura')}
                        className={`rounded-lg px-2.5 py-1 text-left border transition cursor-pointer flex items-center justify-between ${
                            phaseFilter === 'abertura'
                                ? 'bg-sky-500/35 border-sky-300 ring-1 ring-sky-300/60'
                                : 'bg-white/10 border-white/15 hover:bg-white/15'
                        }`}
                    >
                        <span className="text-[9.5px] font-black uppercase tracking-wider text-sky-200">
                            📩 Abertura (1–2)
                        </span>
                        <span className="text-sm font-black">{kpis.abertura}</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setPhaseFilter(phaseFilter === 'producao' ? 'all' : 'producao')}
                        className={`rounded-lg px-2.5 py-1 text-left border transition cursor-pointer flex items-center justify-between ${
                            phaseFilter === 'producao'
                                ? 'bg-violet-500/35 border-violet-300 ring-1 ring-violet-300/60'
                                : 'bg-white/10 border-white/15 hover:bg-white/15'
                        }`}
                    >
                        <span className="text-[9.5px] font-black uppercase tracking-wider text-violet-200">
                            ⚙️ Produção (3–4)
                        </span>
                        <span className="text-sm font-black">{kpis.producao}</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setPhaseFilter(phaseFilter === 'fechamento' ? 'all' : 'fechamento')}
                        className={`rounded-lg px-2.5 py-1 text-left border transition cursor-pointer flex items-center justify-between ${
                            phaseFilter === 'fechamento'
                                ? 'bg-amber-500/35 border-amber-300 ring-1 ring-amber-300/60'
                                : kpis.fechamento > 0
                                    ? 'bg-amber-500/20 border-amber-300/60 hover:bg-amber-500/30'
                                    : 'bg-white/10 border-white/15 hover:bg-white/15'
                        }`}
                    >
                        <span className="text-[9.5px] font-black uppercase tracking-wider text-amber-200">
                            📊 Fechamento (5–9)
                        </span>
                        <span className="text-sm font-black">{kpis.fechamento}</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setPhaseFilter(phaseFilter === 'concluido' ? 'all' : 'concluido')}
                        className={`rounded-lg px-2.5 py-1 text-left border transition cursor-pointer flex items-center justify-between ${
                            phaseFilter === 'concluido'
                                ? 'bg-emerald-500/35 border-emerald-300 ring-1 ring-emerald-300/60'
                                : 'bg-white/10 border-white/15 hover:bg-white/15'
                        }`}
                    >
                        <span className="text-[9.5px] font-black uppercase tracking-wider text-emerald-200">
                            ✅ Zeradas (10)
                        </span>
                        <span className="text-sm font-black">{kpis.concluido}</span>
                    </button>
                </div>
            </div>

            {/* Filter Bar Compacta */}
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm px-2.5 py-2 flex flex-col lg:flex-row lg:items-center justify-between gap-2">
                {/* Machine Sector Tabs */}
                <div className="flex flex-wrap items-center gap-1.5">
                    {(['Todas', 'Trefila', 'Treliça', 'Malha'] as const).map((sec) => {
                        const count =
                            sec === 'Todas'
                                ? allCards.filter((c) => c.stage !== 'concluido').length
                                : allCards.filter((c) => c.sector === sec && c.stage !== 'concluido').length;
                        return (
                            <button
                                key={sec}
                                type="button"
                                onClick={() => setSectorFilter(sec)}
                                className={`px-3 py-1.5 rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer ${
                                    sectorFilter === sec
                                        ? 'bg-[#0F3F5C] text-white shadow-sm'
                                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                }`}
                            >
                                <span>{sec === 'Todas' ? '🏭 Todas' : sec}</span>
                                <span
                                    className={`px-1.5 py-0.5 rounded-full text-[10px] ${
                                        sectorFilter === sec ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                                    }`}
                                >
                                    {count}
                                </span>
                            </button>
                        );
                    })}
                </div>

                {/* Phase Filter + Search */}
                <div className="flex flex-wrap items-center gap-2">
                    <div className="flex flex-wrap items-center gap-1">
                        {PHASE_FILTERS.map((pf) => (
                            <button
                                key={pf.id}
                                type="button"
                                onClick={() => setPhaseFilter(pf.id)}
                                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                                    phaseFilter === pf.id
                                        ? 'bg-slate-900 text-white'
                                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                }`}
                            >
                                {pf.label}
                            </button>
                        ))}
                    </div>

                    <div className="flex items-center bg-slate-100 rounded-xl p-0.5 border border-slate-200">
                        <button
                            type="button"
                            onClick={() => setViewMode('lanes')}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition cursor-pointer ${
                                viewMode === 'lanes'
                                    ? 'bg-[#0F3F5C] text-white shadow-sm'
                                    : 'text-slate-600 hover:text-slate-900'
                            }`}
                            title="4 colunas coloridas por máquina (tudo na tela sem rolar pro lado)"
                        >
                            📏 4 Fases
                        </button>
                        <button
                            type="button"
                            onClick={() => setViewMode('columns')}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition cursor-pointer ${
                                viewMode === 'columns'
                                    ? 'bg-[#0F3F5C] text-white shadow-sm'
                                    : 'text-slate-600 hover:text-slate-900'
                            }`}
                            title="Abrir todas as 10 etapas separadas em colunas individuais"
                        >
                            📋 10 Etapas
                        </button>
                    </div>

                    <input
                        type="text"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        placeholder="Buscar Nº OP ou cód..."
                        className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-sky-500 w-full sm:w-44"
                    />
                </div>
            </div>

            {/* Kanban Board */}
            {loading ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500 font-bold text-sm">
                    Carregando quadro Processos ADM...
                </div>
            ) : viewMode === 'lanes' ? (
                /* MODO LINHAS POR MÁQUINA COM 4 COLUNAS FIXAS DE FASE (COLORIDAS) + CONTROLE DE FILA */
                (() => {
                    const phaseColumns: {
                        phase: AdminProcessPhase;
                        title: string;
                        subtitle: string;
                        emoji: string;
                        headerClass: string;
                        cellBg: string;
                        cardAccent: string;
                        emptyText: string;
                    }[] = [
                        {
                            phase: 'abertura',
                            title: 'Abertura / Recebimento',
                            subtitle: '1. Receb. Samuel → 2. Criar OP (MSM)',
                            emoji: '📩',
                            headerClass: 'bg-sky-600 text-white',
                            cellBg: 'bg-sky-50/45',
                            cardAccent: 'border-l-4 border-l-sky-500',
                            emptyText: 'Sem OP em abertura',
                        },
                        {
                            phase: 'producao',
                            title: 'Em Produção (Máquina)',
                            subtitle: '3. Aguardando Operador → 4. Rodando',
                            emoji: '⚙️',
                            headerClass: 'bg-violet-600 text-white',
                            cellBg: 'bg-violet-50/45',
                            cardAccent: 'border-l-4 border-l-violet-500',
                            emptyText: 'Máquina livre',
                        },
                        {
                            phase: 'fechamento',
                            title: 'Fechamento ADM',
                            subtitle: '5. Planilha → 6. Merco → 7. PCP → 8. Baixa → 9. Arquivo',
                            emoji: '📊',
                            headerClass: 'bg-amber-500 text-slate-950',
                            cellBg: 'bg-amber-50/50',
                            cardAccent: 'border-l-4 border-l-amber-500',
                            emptyText: 'Sem fechamento',
                        },
                        {
                            phase: 'concluido',
                            title: 'Zeradas / Concluídas',
                            subtitle: '10. OP Arquivada e Zerada',
                            emoji: '✅',
                            headerClass: 'bg-emerald-600 text-white',
                            cellBg: 'bg-emerald-50/40',
                            cardAccent: 'border-l-4 border-l-emerald-500',
                            emptyText: 'Nenhuma zerada',
                        },
                    ];

                    const activePhaseColumns =
                        phaseFilter === 'all'
                            ? phaseColumns
                            : phaseColumns.filter((p) => p.phase === phaseFilter);

                    const gridColsStyle = {
                        gridTemplateColumns: `126px repeat(${activePhaseColumns.length}, minmax(195px, 1fr))`,
                    };

                    return (
                        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                            <div className="overflow-x-auto">
                                <div className="min-w-[780px]">
                                    {/* Cabeçalho Fixo das 4 Fases */}
                                    <div className="grid border-b-2 border-slate-200" style={gridColsStyle}>
                                        <div className="bg-[#0A2A3D] text-white px-2.5 py-2 flex items-center justify-between border-r border-slate-700">
                                            <span className="text-[10px] font-black uppercase tracking-wider">🏭 Máquina</span>
                                        </div>
                                        {activePhaseColumns.map((col) => {
                                            const colCount = filteredCards.filter((c) => {
                                                const st = ADMIN_PROCESS_STAGES.find((s) => s.id === c.stage);
                                                return st?.phase === col.phase;
                                            }).length;
                                            return (
                                                <div
                                                    key={col.phase}
                                                    className={`${col.headerClass} px-2.5 py-1.5 border-r border-white/20 flex items-center justify-between gap-1.5`}
                                                >
                                                    <div className="min-w-0 flex items-center gap-1">
                                                        <span className="text-xs shrink-0">{col.emoji}</span>
                                                        <div className="min-w-0">
                                                            <div className="text-[10.5px] font-black uppercase tracking-wide truncate leading-tight">
                                                                {col.title}
                                                            </div>
                                                            <div className="text-[8.5px] font-bold opacity-85 truncate leading-none mt-0.5">
                                                                {col.subtitle}
                                                            </div>
                                                        </div>
                                                    </div>
                                                    <span className="min-w-[20px] h-5 px-1 rounded-full bg-black/15 text-[11px] font-black flex items-center justify-center shrink-0">
                                                        {colCount}
                                                    </span>
                                                </div>
                                            );
                                        })}
                                    </div>

                                    {/* Linhas Fixas por Máquina */}
                                    <div className="divide-y divide-slate-200">
                                        {machineLanes.map((lane) => {
                                            const allLaneCards = filteredCards.filter(
                                                (c) => getCardMachineLaneName(c) === lane.name
                                            );
                                            const activeCount = allLaneCards.filter((c) => c.stage !== 'concluido').length;
                                            const isOperating = allLaneCards.some((c) => c.stage === 'em_producao');
                                            const hasNextOpInAbertura = allLaneCards.some((c) => {
                                                const st = ADMIN_PROCESS_STAGES.find((s) => s.id === c.stage);
                                                return st?.phase === 'abertura';
                                            });
                                            const hasNoOpAlert = Boolean(store.machineNoOpAlerts?.[lane.name]);
                                            const missingNextOp = !hasNextOpInAbertura;

                                            return (
                                                <div key={lane.name} className={`grid items-stretch ${hasNoOpAlert ? 'ring-2 ring-inset ring-rose-500' : ''}`} style={gridColsStyle}>
                                                    {/* Bloco Colorido Fixo da Máquina (Compacto) */}
                                                    <div
                                                        className={`bg-gradient-to-br ${hasNoOpAlert ? 'from-rose-700 to-red-600' : lane.gradient} text-white p-2 flex flex-col justify-between gap-1 border-r border-slate-200`}
                                                    >
                                                        <div className="flex items-start justify-between gap-1">
                                                            <div className="min-w-0">
                                                                <div className="text-xs font-black tracking-tight uppercase leading-tight">
                                                                    {lane.name}
                                                                </div>
                                                                <div className="text-[9.5px] font-semibold text-white/90 mt-0.5">
                                                                    {hasNoOpAlert ? (
                                                                        <span className="font-black text-amber-200 animate-pulse">
                                                                            🚨 {isOperating ? 'SEM PRÓX. OP' : 'SEM OP'}
                                                                        </span>
                                                                    ) : (
                                                                        <>
                                                                            {activeCount} {activeCount === 1 ? 'OP' : 'OPs'} •{' '}
                                                                            {isOperating ? 'Operando' : activeCount > 0 ? 'Ativa' : 'Livre'}
                                                                        </>
                                                                    )}
                                                                </div>
                                                            </div>
                                                            <span className="text-sm opacity-85 shrink-0">{hasNoOpAlert ? '🚨' : lane.icon}</span>
                                                        </div>
                                                        <div className="flex flex-col gap-1">
                                                            <button
                                                                type="button"
                                                                onClick={() => openNewModalForMachine(lane.sector, lane.name)}
                                                                className="w-full py-0.5 px-1.5 rounded bg-white/15 hover:bg-white/25 border border-white/25 text-white text-[9px] font-black uppercase tracking-wide transition cursor-pointer text-center"
                                                            >
                                                                + Receber OP
                                                            </button>
                                                            {(missingNextOp || hasNoOpAlert) && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleToggleNoOpAlert(lane.name, isOperating)}
                                                                    className={`w-full py-0.5 px-1.5 rounded text-[8.5px] font-black uppercase tracking-wide transition cursor-pointer text-center ${
                                                                        hasNoOpAlert
                                                                            ? 'bg-white text-rose-700 hover:bg-rose-50 shadow-sm'
                                                                            : 'bg-rose-500/90 hover:bg-rose-500 text-white border border-rose-300/60'
                                                                    }`}
                                                                >
                                                                    {hasNoOpAlert ? '✓ Tirar Alerta' : '🚨 Sem OP'}
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>

                                                    {/* Células das Fases na mesma linha */}
                                                    {activePhaseColumns.map((col) => {
                                                        const cellKey = `${lane.name}::${col.phase}`;
                                                        const cellCards = sortQueueCards(
                                                            allLaneCards.filter((c) => {
                                                                const st = ADMIN_PROCESS_STAGES.find((s) => s.id === c.stage);
                                                                return st?.phase === col.phase;
                                                            })
                                                        );

                                                        const totalInCell = cellCards.length;
                                                        const rawIdx = queueIndexByCell[cellKey] || 0;
                                                        const safeIdx = totalInCell > 0 ? Math.min(rawIdx, totalInCell - 1) : 0;
                                                        const card = cellCards[safeIdx];

                                                        if (!card) {
                                                            const isAberturaCell = col.phase === 'abertura';
                                                            const showInlineAlertControl = isAberturaCell;

                                                            return (
                                                                <div
                                                                    key={col.phase}
                                                                    className={`${col.cellBg} p-1.5 border-r border-slate-200/80 flex flex-col items-center justify-center gap-1 min-h-[82px]`}
                                                                >
                                                                    {showInlineAlertControl ? (
                                                                        hasNoOpAlert ? (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => handleToggleNoOpAlert(lane.name, isOperating)}
                                                                                className="w-full max-w-[210px] text-center px-2 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 border border-rose-400 text-white shadow-sm transition cursor-pointer animate-pulse"
                                                                                title="Clique para tirar o alerta"
                                                                            >
                                                                                <div className="text-[10px] font-black uppercase tracking-wide">
                                                                                    🚨 {isOperating ? 'SEM PRÓXIMA OP!' : 'SEM OP!'}
                                                                                </div>
                                                                                <div className="text-[9px] font-bold text-rose-100">
                                                                                    Verificar c/ PCP (Samuel) • ✓ Tirar
                                                                                </div>
                                                                            </button>
                                                                        ) : (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => handleToggleNoOpAlert(lane.name, isOperating)}
                                                                                className="group px-2.5 py-1.5 rounded-lg border border-dashed border-slate-300 hover:border-rose-400 bg-white/80 hover:bg-rose-50 text-center transition cursor-pointer"
                                                                                title="Clique para ativar alerta no Quadro PCP avisando que não há próxima OP"
                                                                            >
                                                                                <div className="text-[10px] font-bold text-slate-400 group-hover:text-rose-700">
                                                                                    — Sem próxima OP —
                                                                                </div>
                                                                                <div className="mt-0.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100/80 group-hover:bg-rose-600 text-rose-700 group-hover:text-white text-[8.5px] font-black uppercase transition">
                                                                                    <span>🚨</span>
                                                                                    <span>Dar Alerta PCP</span>
                                                                                </div>
                                                                            </button>
                                                                        )
                                                                    ) : hasNoOpAlert && col.phase === 'producao' ? (
                                                                        <div className="text-center px-2 py-1 rounded-lg bg-rose-100 border border-rose-300 text-rose-800 text-[9.5px] font-black animate-pulse">
                                                                            🚨 Sem OP — PCP (Samuel)
                                                                        </div>
                                                                    ) : (
                                                                        <span className="text-[10px] font-semibold text-slate-300 select-none">
                                                                            — {col.emptyText} —
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            );
                                                        }

                                                        const stageDef =
                                                            ADMIN_PROCESS_STAGES.find((s) => s.id === card.stage) ||
                                                            ADMIN_PROCESS_STAGES[0];
                                                        const waiting = formatTimeWaiting(card.stageEnteredAt);
                                                        const timings = computeCardStageTimings(card);
                                                        const nextStage = getNextStage(card.stage);
                                                        const prevStage = getPrevStage(card.stage);
                                                        const nextDef = nextStage
                                                            ? ADMIN_PROCESS_STAGES.find((s) => s.id === nextStage)
                                                            : null;

                                                        // Regras de amarração: não permite voltar OP já vinculada/em produção, fechada ou após Baixa/Conversão de estoque
                                                        const canGoBack =
                                                            Boolean(prevStage) &&
                                                            col.phase !== 'producao' &&
                                                            card.stage !== 'planilha_fechamento' &&
                                                            card.stage !== 'arquivar_documento' &&
                                                            card.stage !== 'concluido' &&
                                                            !(card.stage === 'gerado_msm' && Boolean(card.linkedOrderId));

                                                        return (
                                                            <div
                                                                key={col.phase}
                                                                className={`${col.cellBg} p-1.5 border-r border-slate-200/80 flex flex-col justify-between gap-1 min-h-[82px]`}
                                                            >
                                                                {/* Card Único Enxuto na Célula */}
                                                                <div
                                                                    className={`bg-white rounded-lg border ${col.cardAccent} p-2 shadow-sm hover:shadow transition flex flex-col justify-between gap-1 flex-1 ${
                                                                        card.stage !== 'concluido' && waiting.severity === 'late'
                                                                            ? 'border-rose-300'
                                                                            : card.stage !== 'concluido' && waiting.severity === 'warn'
                                                                                ? 'border-amber-300'
                                                                                : 'border-slate-200'
                                                                    }`}
                                                                >
                                                                    <div>
                                                                        {/* Etapa + Tempo */}
                                                                        <div className="flex items-center justify-between gap-1 mb-1">
                                                                            <div className="flex items-center gap-1 min-w-0">
                                                                                {totalInCell > 1 && safeIdx === 0 && (
                                                                                    <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[8px] font-black uppercase shrink-0">
                                                                                        1ª PRÓX.
                                                                                    </span>
                                                                                )}
                                                                                <span
                                                                                    className={`px-1.5 py-0.5 rounded text-[9px] font-black truncate ${stageDef.badgeBg}`}
                                                                                    title={`ETAPA ${stageDef.order}/10 - ${stageDef.label}`}
                                                                                >
                                                                                    {stageDef.order}/10 • {stageDef.label}
                                                                                </span>
                                                                                {card.stage === 'levar_pcp_samuel' && (
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={(e) => {
                                                                                            e.stopPropagation();
                                                                                            handleTogglePcpDeliveryAlert(card);
                                                                                        }}
                                                                                        className={`px-1.5 py-0.5 rounded text-[8.5px] font-black uppercase shrink-0 cursor-pointer transition ${
                                                                                            card.pcpDeliveryAlertMuted
                                                                                                ? 'bg-slate-200 text-slate-600 hover:bg-rose-100 hover:text-rose-700'
                                                                                                : 'bg-rose-600 text-white animate-pulse shadow-sm'
                                                                                        }`}
                                                                                        title={
                                                                                            card.pcpDeliveryAlertMuted
                                                                                                ? 'Clique para reativar o alerta no Quadro PCP'
                                                                                                : 'Alerta ativo no Quadro PCP: OP finalizada, falta levar p/ PCP (Samuel). Clique para pausar.'
                                                                                        }
                                                                                    >
                                                                                        {card.pcpDeliveryAlertMuted ? '🔕 Avisar PCP' : '🔔 Alerta PCP'}
                                                                                    </button>
                                                                                )}
                                                                            </div>
                                                                            <span
                                                                                className={`text-[9px] font-black px-1 py-0.5 rounded shrink-0 ${
                                                                                    card.stage === 'concluido'
                                                                                        ? 'bg-emerald-100 text-emerald-800'
                                                                                        : waiting.severity === 'late'
                                                                                            ? 'bg-rose-100 text-rose-700 animate-pulse'
                                                                                            : waiting.severity === 'warn'
                                                                                                ? 'bg-amber-100 text-amber-800'
                                                                                                : 'bg-slate-100 text-slate-600'
                                                                                }`}
                                                                                title={`Tempo nesta etapa: ${formatDurationMs(timings.currentStageMs)} | Ciclo total: ${formatDurationMs(timings.totalCycleMs)}`}
                                                                            >
                                                                                {card.stage === 'concluido'
                                                                                    ? `⏱ Total ${formatDurationMs(timings.totalCycleMs)}`
                                                                                    : `⏱ ${formatDurationMs(timings.currentStageMs)} • Tot ${formatDurationMs(timings.totalCycleMs)}`}
                                                                            </span>
                                                                        </div>

                                                                        {/* OP + Qtd + Produto */}
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => setDetailCard(card)}
                                                                            className="w-full text-left group cursor-pointer"
                                                                        >
                                                                            <div className="flex items-center justify-between gap-1">
                                                                                <span className="text-xs sm:text-sm font-black text-slate-900 group-hover:text-sky-700 truncate">
                                                                                    OP #{card.orderNumber}
                                                                                </span>
                                                                                {card.quantityLabel && (
                                                                                    <span className="text-[10px] font-extrabold text-slate-600 shrink-0">
                                                                                        {card.quantityLabel}
                                                                                    </span>
                                                                                )}
                                                                            </div>

                                                                            {card.sector === 'Trefila' && card.inputProductLabel ? (
                                                                                <div className="mt-0.5 text-[10px] leading-tight space-y-0.5">
                                                                                    <div className="text-slate-600 font-semibold truncate">
                                                                                        <strong>E:</strong> {card.inputProductCode ? `[${card.inputProductCode}] ` : ''}{card.inputProductLabel}
                                                                                    </div>
                                                                                    <div className="text-sky-900 font-bold truncate">
                                                                                        <strong className="text-sky-600">S:</strong> {card.productCode ? `[${card.productCode}] ` : ''}{card.productLabel}
                                                                                    </div>
                                                                                </div>
                                                                            ) : (
                                                                                <div className="text-[10px] font-semibold text-slate-500 truncate mt-0.5">
                                                                                    {card.productCode && (
                                                                                        <span className="font-black text-slate-700 mr-1">
                                                                                            [{card.productCode}]
                                                                                        </span>
                                                                                    )}
                                                                                    {card.productLabel}
                                                                                </div>
                                                                            )}
                                                                        </button>
                                                                    </div>

                                                                    {/* Bloco ao vivo exclusivo da coluna EM PRODUÇÃO (Status + Início + Previsão + Progresso) */}
                                                                    {col.phase === 'producao' && (() => {
                                                                        const live = getLiveProductionSnapshot(card);
                                                                        return (
                                                                            <div className="mt-1 p-1.5 rounded-lg bg-slate-50 border border-slate-200/80 space-y-1">
                                                                                <div className="flex items-center justify-between gap-1">
                                                                                    <span
                                                                                        className={`px-1.5 py-0.5 rounded border text-[9px] font-black uppercase ${live.badgeClass} ${
                                                                                            live.state === 'waiting' || live.state === 'paused' ? 'animate-pulse' : ''
                                                                                        }`}
                                                                                    >
                                                                                        {live.statusLabel}
                                                                                    </span>
                                                                                    {live.progressPct > 0 && (
                                                                                        <span className="text-[9px] font-black text-slate-700">
                                                                                            {live.progressPct}%
                                                                                        </span>
                                                                                    )}
                                                                                </div>
                                                                                <div className="grid grid-cols-2 gap-1 text-[9.5px] text-slate-600 font-semibold">
                                                                                    <div className="truncate">
                                                                                        <span className="text-slate-400 font-bold">Início:</span>{' '}
                                                                                        <strong className="text-slate-800">{live.startedAtText}</strong>
                                                                                    </div>
                                                                                    <div className="truncate text-right">
                                                                                        <span className="text-slate-400 font-bold">Prev.:</span>{' '}
                                                                                        <strong className="text-slate-800">{live.forecastEndText}</strong>
                                                                                    </div>
                                                                                </div>
                                                                                {live.progressText && (
                                                                                    <div className="space-y-0.5">
                                                                                        <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                                                                            <div
                                                                                                className={`h-full rounded-full transition-all ${
                                                                                                    live.state === 'paused'
                                                                                                        ? 'bg-rose-500'
                                                                                                        : live.state === 'waiting'
                                                                                                            ? 'bg-amber-400'
                                                                                                            : 'bg-emerald-500'
                                                                                                }`}
                                                                                                style={{ width: `${Math.max(live.progressPct, live.state === 'running' ? 6 : 0)}%` }}
                                                                                            />
                                                                                        </div>
                                                                                        <div className="text-[9px] font-bold text-slate-500 text-right">
                                                                                            {live.progressText}
                                                                                        </div>
                                                                                    </div>
                                                                                )}
                                                                            </div>
                                                                        );
                                                                    })()}

                                                                    {/* Mini-trilha de etapas: etapas concluídas abrem RESUMO / REIMPRESSÃO (sem nunca alterar a etapa da OP!) */}
                                                                    {(col.phase === 'abertura' || col.phase === 'fechamento') && (
                                                                        <div className="flex flex-wrap items-center gap-1 pt-1">
                                                                            {ADMIN_PROCESS_STAGES.filter((s) => s.phase === col.phase).map((sub) => {
                                                                                const isCurrent = card.stage === sub.id;
                                                                                const isDone = STAGE_INDEX_MAP[card.stage] > STAGE_INDEX_MAP[sub.id];
                                                                                if (isDone) {
                                                                                    return (
                                                                                        <button
                                                                                            key={sub.id}
                                                                                            type="button"
                                                                                            onClick={() => setStageReviewModal({ card, stageId: sub.id })}
                                                                                            title={`Visualizar resumo / reimprimir: ${sub.label} (somente consulta)`}
                                                                                            className="px-1.5 py-0.5 rounded text-[8.5px] font-black transition cursor-pointer bg-emerald-100 hover:bg-emerald-200 text-emerald-900 border border-emerald-300/70"
                                                                                        >
                                                                                            ✓ {sub.shortLabel}
                                                                                        </button>
                                                                                    );
                                                                                }
                                                                                return (
                                                                                    <span
                                                                                        key={sub.id}
                                                                                        title={`Etapa ${sub.order}/10: ${sub.label}`}
                                                                                        className={`px-1.5 py-0.5 rounded text-[8.5px] font-black select-none ${
                                                                                            isCurrent
                                                                                                ? `${sub.headerBg} text-white shadow-sm`
                                                                                                : 'bg-slate-100 text-slate-400'
                                                                                        }`}
                                                                                    >
                                                                                        {sub.order}. {sub.shortLabel}
                                                                                    </span>
                                                                                );
                                                                            })}
                                                                        </div>
                                                                    )}

                                                                    {/* Botões de Ação */}
                                                                    <div className="flex items-center gap-1 pt-1 border-t border-slate-100">
                                                                        {canGoBack && prevStage && (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => handleMoveCard(card, prevStage)}
                                                                                className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 text-[10px] font-black cursor-pointer"
                                                                                title="Voltar etapa"
                                                                            >
                                                                                ‹
                                                                            </button>
                                                                        )}
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => setDetailCard(card)}
                                                                            className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 text-[10px] font-bold cursor-pointer"
                                                                            title="Histórico e detalhes"
                                                                        >
                                                                            📜
                                                                        </button>
                                                                        {col.phase === 'producao' ? (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => setLiveProcessCard(card)}
                                                                                className="flex-1 px-2 py-1 rounded-md bg-violet-600 hover:bg-violet-500 text-white text-[10px] font-black shadow-sm transition cursor-pointer truncate"
                                                                                title="Acompanhar status ao vivo da máquina (avança para Fechamento ADM automaticamente ao encerrar a OP na máquina)"
                                                                            >
                                                                                👁️ Ver Processo
                                                                            </button>
                                                                        ) : nextStage && nextDef ? (
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => handleAdvanceButton(card, nextStage)}
                                                                                    className={`flex-1 px-2 py-1 rounded-md text-[10px] font-black shadow-sm transition cursor-pointer truncate ${
                                                                                        card.stage === 'recebimento_samuel'
                                                                                            ? 'bg-sky-600 hover:bg-sky-500 text-white ring-2 ring-sky-300 animate-pulse'
                                                                                            : card.stage === 'gerado_msm'
                                                                                                ? 'bg-indigo-600 hover:bg-indigo-500 text-white ring-2 ring-indigo-300 animate-pulse'
                                                                                                : card.stage === 'planilha_fechamento'
                                                                                                    ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 ring-2 ring-amber-300 animate-pulse'
                                                                                                    : card.stage === 'etiqueta_merco'
                                                                                                        ? 'bg-orange-600 hover:bg-orange-500 text-white ring-2 ring-orange-300 animate-pulse'
                                                                                                        : card.stage === 'levar_pcp_samuel'
                                                                                                            ? 'bg-rose-600 hover:bg-rose-500 text-white ring-2 ring-rose-300 animate-pulse'
                                                                                                            : card.stage === 'baixar_estoque_msm'
                                                                                                            ? 'bg-fuchsia-600 hover:bg-fuchsia-500 text-white ring-2 ring-fuchsia-300 animate-pulse'
                                                                                                            : nextStage === 'concluido'
                                                                                                                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                                                                                                : 'bg-[#0F3F5C] hover:bg-[#145374] text-white'
                                                                                    }`}
                                                                                    title={
                                                                                        card.stage === 'recebimento_samuel' && !card.linkedOrderId
                                                                                            ? 'Criar e programar OP no Quadro PCP'
                                                                                            : card.stage === 'gerado_msm'
                                                                                                ? 'Enviar OP para a máquina (vai para Em Produção aguardando operador)'
                                                                                                : card.stage === 'planilha_fechamento'
                                                                                                    ? 'Abrir Planilha de Fechamento preenchida automaticamente para revisar/editar'
                                                                                                    : card.stage === 'etiqueta_merco'
                                                                                                        ? 'Abrir cronômetro: Gerando Etiqueta pelo Merco'
                                                                                                        : card.stage === 'levar_pcp_samuel'
                                                                                                            ? 'Confirmar entrega da OP ao PCP (Samuel) e seguir para Baixa MSM'
                                                                                                            : card.stage === 'baixar_estoque_msm'
                                                                                                                ? 'Converter Fio Máquina → CA-60 e dar baixa no estoque MSM (requer senha)'
                                                                                                                : `Avançar para: ${nextDef.label}`
                                                                                    }
                                                                                >
                                                                                    {card.stage === 'recebimento_samuel'
                                                                                        ? '➕ Criar OP ›'
                                                                                        : card.stage === 'gerado_msm'
                                                                                            ? '🏭 Enviar p/ Máquina ›'
                                                                                            : card.stage === 'planilha_fechamento'
                                                                                                ? card.closingSheetDraft
                                                                                                    ? '📊 Continuar Planilha ›'
                                                                                                    : '📊 Abrir Planilha ›'
                                                                                                : card.stage === 'etiqueta_merco'
                                                                                                    ? '🏷️ Gerar Etiqueta (Merco) ›'
                                                                                                    : card.stage === 'levar_pcp_samuel'
                                                                                                        ? '📤 Entregue PCP (Samuel) ›'
                                                                                                        : card.stage === 'baixar_estoque_msm'
                                                                                                            ? card.sector === 'Trefila'
                                                                                                                ? '📦 Converter Fio → CA-60 ›'
                                                                                                                : '📦 Baixar Estoque MSM ›'
                                                                                                            : `${nextDef.emoji} ${nextDef.shortLabel} ›`}
                                                                                </button>
                                                                        ) : (
                                                                            <span className="flex-1 text-center text-[10px] font-black text-emerald-700 bg-emerald-50 py-0.5 rounded-md">
                                                                                ✅ Zerada
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                </div>

                                                                {/* Indicador de Fila quando há 2+ OPs na mesma máquina/fase */}
                                                                {totalInCell > 1 && (
                                                                    <div className="flex items-center justify-between gap-1 bg-slate-900 text-white rounded-lg px-2 py-1 text-[10px] font-black shadow-sm">
                                                                        <button
                                                                            type="button"
                                                                            onClick={() =>
                                                                                setQueueModalCell({
                                                                                    laneName: lane.name,
                                                                                    phase: col.phase,
                                                                                })
                                                                            }
                                                                            className="flex items-center gap-1 hover:text-cyan-300 transition cursor-pointer truncate"
                                                                            title="Abrir todas as OPs da fila desta etapa"
                                                                        >
                                                                            <span>📚</span>
                                                                            <span>
                                                                                Fila: +{totalInCell - 1}{' '}
                                                                                {totalInCell - 1 === 1 ? 'OP' : 'OPs'} ({safeIdx + 1}/{totalInCell})
                                                                            </span>
                                                                        </button>
                                                                        <div className="flex items-center gap-0.5 shrink-0">
                                                                            <button
                                                                                type="button"
                                                                                onClick={() =>
                                                                                    setQueueIndexByCell((prev) => ({
                                                                                        ...prev,
                                                                                        [cellKey]:
                                                                                            (safeIdx - 1 + totalInCell) % totalInCell,
                                                                                    }))
                                                                                }
                                                                                className="px-1.5 py-0.5 rounded bg-white/15 hover:bg-white/30 cursor-pointer"
                                                                                title="OP anterior na fila"
                                                                            >
                                                                                ◀
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                onClick={() =>
                                                                                    setQueueIndexByCell((prev) => ({
                                                                                        ...prev,
                                                                                        [cellKey]: (safeIdx + 1) % totalInCell,
                                                                                    }))
                                                                                }
                                                                                className="px-1.5 py-0.5 rounded bg-white/15 hover:bg-white/30 cursor-pointer"
                                                                                title="Próxima OP na fila"
                                                                            >
                                                                                ▶
                                                                            </button>
                                                                        </div>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            );
                                        })}

                                        {/* Linha Fixa: Controle de Transferências de Materiais */}
                                        {sectorFilter === 'Todas' && (
                                            <AdminTransferRow
                                                stock={stock}
                                                users={users}
                                                currentUser={currentUser}
                                                activePhases={activePhaseColumns.map((c) => c.phase)}
                                                gridColsStyle={gridColsStyle}
                                                searchTerm={searchTerm}
                                                onDeductTransferStock={onDeductTransferStock}
                                                onRestoreTransferStock={onRestoreTransferStock}
                                                showNotification={showNotification}
                                            />
                                        )}

                                        {/* Linha Fixa: Conferência de Entrada de Matéria-Prima (ISGQ-001) */}
                                        {sectorFilter === 'Todas' && (
                                            <AdminReceivingRow
                                                gauges={gauges}
                                                stock={stock}
                                                conferences={conferences}
                                                users={users}
                                                currentUser={currentUser}
                                                activePhases={activePhaseColumns.map((c) => c.phase)}
                                                gridColsStyle={gridColsStyle}
                                                searchTerm={searchTerm}
                                                onFinalizeReceivingToStock={onFinalizeReceivingToStock}
                                                showNotification={showNotification}
                                            />
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
                    );
                })()
            ) : (
                <div className="overflow-x-auto pb-4">
                    <div className="flex gap-3 min-w-max">
                        {visibleStages.map((stage) => {
                            const stageCards = filteredCards.filter((c) => c.stage === stage.id);
                            return (
                                <div
                                    key={stage.id}
                                    className={`w-[270px] sm:w-[285px] shrink-0 rounded-2xl border ${stage.borderColor} bg-slate-50/80 flex flex-col max-h-[72vh] shadow-sm`}
                                >
                                    {/* Column Header */}
                                    <div className={`${stage.headerBg} text-white px-3 py-2.5 rounded-t-2xl flex items-center justify-between gap-2`}>
                                        <div className="min-w-0 flex items-center gap-1.5">
                                            <span className="text-sm shrink-0">{stage.emoji}</span>
                                            <div className="min-w-0">
                                                <div className="text-[10px] font-black uppercase tracking-wider opacity-80 leading-none">
                                                    Etapa {stage.order}/10
                                                </div>
                                                <div className="text-xs font-black truncate mt-0.5">
                                                    {stage.label}
                                                </div>
                                            </div>
                                        </div>
                                        <span className="min-w-[24px] h-6 px-1.5 rounded-full bg-white/25 text-white text-xs font-black flex items-center justify-center shrink-0">
                                            {stageCards.length}
                                        </span>
                                    </div>

                                    {/* Column Body */}
                                    <div className="p-2.5 space-y-2.5 overflow-y-auto flex-1">
                                        {stageCards.length === 0 ? (
                                            <div className="text-center py-8 px-3 text-[11px] font-semibold text-slate-400 border border-dashed border-slate-200 rounded-xl bg-white/60">
                                                Nenhuma OP nesta etapa
                                            </div>
                                        ) : (
                                            stageCards.map((card) => {
                                                const waiting = formatTimeWaiting(card.stageEnteredAt);
                                                const nextStage = getNextStage(card.stage);
                                                const prevStage = getPrevStage(card.stage);
                                                const nextDef = nextStage
                                                    ? ADMIN_PROCESS_STAGES.find((s) => s.id === nextStage)
                                                    : null;
                                                const progressPct = Math.round(
                                                    ((STAGE_INDEX_MAP[card.stage] + 1) / ADMIN_PROCESS_STAGES.length) * 100
                                                );

                                                return (
                                                    <div
                                                        key={card.id}
                                                        className={`bg-white rounded-xl border p-3 shadow-sm hover:shadow-md transition flex flex-col gap-2 ${
                                                            card.stage !== 'concluido' && waiting.severity === 'late'
                                                                ? 'border-rose-300 ring-1 ring-rose-200'
                                                                : card.stage !== 'concluido' && waiting.severity === 'warn'
                                                                    ? 'border-amber-300'
                                                                    : 'border-slate-200'
                                                        }`}
                                                    >
                                                        {/* Top Row: Sector + Waiting Time */}
                                                        <div className="flex items-center justify-between gap-1.5">
                                                            <span
                                                                className={`px-2 py-0.5 rounded-md border text-[10px] font-black uppercase ${
                                                                    SECTOR_BADGE[card.sector]
                                                                }`}
                                                            >
                                                                {card.machineLabel || card.sector}
                                                            </span>
                                                            {card.stage !== 'concluido' && (
                                                                <span
                                                                    className={`text-[10px] font-black px-1.5 py-0.5 rounded-md ${
                                                                        waiting.severity === 'late'
                                                                            ? 'bg-rose-100 text-rose-700 animate-pulse'
                                                                            : waiting.severity === 'warn'
                                                                                ? 'bg-amber-100 text-amber-800'
                                                                                : 'bg-slate-100 text-slate-500'
                                                                    }`}
                                                                >
                                                                    ⏱ {waiting.text}
                                                                </span>
                                                            )}
                                                        </div>

                                                        {/* OP Number & Product */}
                                                        <button
                                                            type="button"
                                                            onClick={() => setDetailCard(card)}
                                                            className="text-left group cursor-pointer"
                                                        >
                                                            <div className="flex items-center justify-between gap-1">
                                                                <span className="text-sm font-black text-slate-900 group-hover:text-sky-700 transition">
                                                                    OP #{card.orderNumber}
                                                                </span>
                                                                {card.quantityLabel && (
                                                                    <span className="text-[11px] font-extrabold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded">
                                                                        {card.quantityLabel}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            {card.sector === 'Trefila' && card.inputProductLabel ? (
                                                                <div className="mt-1 space-y-0.5 text-[11px]">
                                                                    <div className="text-slate-600 font-semibold truncate">
                                                                        <span className="font-black text-slate-500">ENT:</span>{' '}
                                                                        {card.inputProductCode && (
                                                                            <span className="px-1 py-0.2 rounded bg-slate-200/80 text-slate-800 font-black mr-1">
                                                                                {card.inputProductCode}
                                                                            </span>
                                                                        )}
                                                                        {card.inputProductLabel}
                                                                    </div>
                                                                    <div className="text-sky-900 font-bold truncate">
                                                                        <span className="font-black text-sky-600">SAÍ:</span>{' '}
                                                                        {card.productCode && (
                                                                            <span className="px-1 py-0.2 rounded bg-sky-100 text-sky-900 font-black mr-1">
                                                                                {card.productCode}
                                                                            </span>
                                                                        )}
                                                                        {card.productLabel}
                                                                    </div>
                                                                </div>
                                                            ) : (
                                                                <div className="text-xs font-semibold text-slate-600 line-clamp-2 mt-0.5">
                                                                    {card.productCode && (
                                                                        <span className="inline-block px-1.5 py-0.2 rounded bg-slate-200 text-slate-800 text-[10px] font-black mr-1.5">
                                                                            CÓD {card.productCode}
                                                                        </span>
                                                                    )}
                                                                    {card.productLabel}
                                                                </div>
                                                            )}
                                                            {card.notes && (
                                                                <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200/70 rounded-lg px-2 py-1 mt-1.5 line-clamp-2">
                                                                    💬 {card.notes}
                                                                </div>
                                                            )}
                                                        </button>

                                                        {/* Progress Bar */}
                                                        <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                                            <div
                                                                className={`h-full rounded-full transition-all ${stage.headerBg}`}
                                                                style={{ width: `${progressPct}%` }}
                                                            />
                                                        </div>

                                                        {/* Action Buttons */}
                                                        <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-slate-100">
                                                            <div className="flex items-center gap-1">
                                                                {prevStage && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleMoveCard(card, prevStage)}
                                                                        className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-black transition cursor-pointer"
                                                                        title="Voltar para etapa anterior"
                                                                    >
                                                                        ‹
                                                                    </button>
                                                                )}
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setDetailCard(card)}
                                                                    className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-bold transition cursor-pointer"
                                                                    title="Ver histórico e observações"
                                                                >
                                                                    📜
                                                                </button>
                                                            </div>

                                                            {nextStage && nextDef ? (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleAdvanceButton(card, nextStage)}
                                                                    className={`flex-1 px-2.5 py-1.5 rounded-lg text-[11px] font-black text-white shadow-sm transition cursor-pointer truncate ${
                                                                        nextStage === 'concluido'
                                                                            ? 'bg-emerald-600 hover:bg-emerald-500'
                                                                            : 'bg-[#0F3F5C] hover:bg-[#145374]'
                                                                    }`}
                                                                    title={`Avançar para: ${nextDef.label}`}
                                                                >
                                                                    {nextDef.emoji} {nextDef.shortLabel} ›
                                                                </button>
                                                            ) : (
                                                                <span className="text-[11px] font-black text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg">
                                                                    ✅ OP Zerada
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                );
                                            })
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Modal: Receber Nova OP (Samuel) */}
            {isNewModalOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full max-h-[92vh] flex flex-col overflow-hidden border border-slate-200">
                        <div className="bg-[#0F3F5C] text-white px-5 py-4 flex items-center justify-between shrink-0">
                            <div>
                                <div className="text-[10px] font-black uppercase tracking-wider text-cyan-200">
                                    Etapa 1 • Abertura de OP
                                </div>
                                <h2 className="text-base font-black !text-white">📩 Recebimento de OP (Samuel)</h2>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsNewModalOpen(false)}
                                className="text-white/80 hover:text-white text-xl font-black px-2 cursor-pointer"
                            >
                                ×
                            </button>
                        </div>
                        <form onSubmit={handleCreateManualOp} className="p-5 space-y-3.5 overflow-y-auto flex-1">
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-[11px] font-black uppercase text-slate-600 mb-1">
                                        Nº da OP *
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={newOpNumber}
                                        onChange={(e) => setNewOpNumber(e.target.value)}
                                        placeholder="Ex: 89562"
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-sky-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-black uppercase text-slate-600 mb-1">
                                        Setor *
                                    </label>
                                    <select
                                        value={newSector}
                                        onChange={(e) => handleChangeSectorInModal(e.target.value as AdminMachineSector)}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                                    >
                                        <option value="Treliça">Treliça</option>
                                        <option value="Malha">Malha</option>
                                        <option value="Trefila">Trefila</option>
                                    </select>
                                </div>
                            </div>

                            {/* Disponibilidade das Máquinas do Setor */}
                            <div>
                                <label className="block text-[11px] font-black uppercase text-slate-600 mb-1.5">
                                    Máquina ({newSector}) — Disponibilidade ao Vivo *
                                </label>
                                <div className="grid grid-cols-2 gap-2">
                                    {SECTOR_MACHINES[newSector].map((mName) => {
                                        const avail = machineAvailability[mName] || { pendingCount: 0 };
                                        const isSelected = newMachineLabel === mName;
                                        return (
                                            <button
                                                key={mName}
                                                type="button"
                                                onClick={() => setNewMachineLabel(mName)}
                                                className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                                                    isSelected
                                                        ? 'bg-sky-50 border-sky-500 ring-2 ring-sky-400/40'
                                                        : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                                                }`}
                                            >
                                                <div className="flex items-center justify-between gap-1">
                                                    <span className="text-xs font-black text-slate-900">{mName}</span>
                                                    <span
                                                        className={`text-[10px] font-black px-1.5 py-0.5 rounded-full ${
                                                            avail.inProgressOp
                                                                ? 'bg-amber-100 text-amber-800'
                                                                : 'bg-emerald-100 text-emerald-800'
                                                        }`}
                                                    >
                                                        {avail.inProgressOp ? '⚙️ Ocupada' : '🟢 Livre'}
                                                    </span>
                                                </div>
                                                <div className="text-[10px] font-semibold text-slate-500 mt-1 truncate">
                                                    {avail.inProgressOp
                                                        ? `Rodando OP #${avail.inProgressOp}`
                                                        : 'Sem OP ativa agora'}
                                                    {avail.pendingCount > 0 ? ` • ${avail.pendingCount} na fila` : ''}
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Produto cadastrado (puxado da Gestão de Lotes / Bitolas) */}
                            {newSector === 'Trefila' ? (
                                <div className="space-y-3 bg-sky-50/70 border border-sky-200 rounded-xl p-3">
                                    <div className="text-[11px] font-black uppercase text-sky-900">
                                        🔗 Rastreamento Trefila (Cadastro de Gestão de Lotes)
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-black uppercase text-slate-600 mb-1">
                                            Fio Máquina — Entrada *
                                        </label>
                                        <select
                                            required
                                            value={selectedInputKey}
                                            onChange={(e) => setSelectedInputKey(e.target.value)}
                                            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                                        >
                                            <option value="">-- Selecione o Fio Máquina (Entrada) --</option>
                                            {catalogFioMaquina.map((g) => {
                                                const val = g.productCode || g.id;
                                                return (
                                                    <option key={g.id} value={val}>
                                                        {g.productCode ? `[CÓD ${g.productCode}] ` : ''}
                                                        Fio Máquina {g.gauge}
                                                        {g.description ? ` — ${g.description}` : ''}
                                                    </option>
                                                );
                                            })}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-black uppercase text-slate-600 mb-1">
                                            Fio CA-60 — Saída *
                                        </label>
                                        <select
                                            required
                                            value={selectedOutputKey}
                                            onChange={(e) => setSelectedOutputKey(e.target.value)}
                                            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                                        >
                                            <option value="">-- Selecione o Fio CA-60 (Saída) --</option>
                                            {catalogCa60.map((g) => {
                                                const val = g.productCode || g.id;
                                                return (
                                                    <option key={g.id} value={val}>
                                                        {g.productCode ? `[CÓD ${g.productCode}] ` : ''}
                                                        CA-60 {g.gauge}
                                                        {g.description ? ` — ${g.description}` : ''}
                                                    </option>
                                                );
                                            })}
                                        </select>
                                    </div>
                                </div>
                            ) : (
                                <div>
                                    <label className="block text-[11px] font-black uppercase text-slate-600 mb-1">
                                        Modelo Cadastrado ({newSector}) — Código + Descrição *
                                    </label>
                                    <select
                                        required
                                        value={selectedProductKey}
                                        onChange={(e) => setSelectedProductKey(e.target.value)}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                                    >
                                        <option value="">
                                            -- Selecione o modelo de {newSector} ({(newSector === 'Treliça' ? catalogTrelica : catalogMalha).length} cadastrados) --
                                        </option>
                                        {(newSector === 'Treliça' ? catalogTrelica : catalogMalha).map((g) => {
                                            const val = g.productCode || g.id;
                                            return (
                                                <option key={g.id} value={val}>
                                                    {g.productCode ? `[CÓD ${g.productCode}] ` : ''}
                                                    {g.description || g.gauge}
                                                </option>
                                            );
                                        })}
                                    </select>
                                </div>
                            )}

                            <div>
                                <label className="block text-[11px] font-black uppercase text-slate-600 mb-1">
                                    {newSector === 'Trefila' ? 'Peso Programado (kg)' : 'Quantidade Programada (pçs)'}
                                </label>
                                <input
                                    type="text"
                                    value={newQuantityLabel}
                                    onChange={(e) => setNewQuantityLabel(e.target.value)}
                                    placeholder={newSector === 'Trefila' ? 'Ex: 5.000 kg' : 'Ex: 1.000 pçs'}
                                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-sky-500"
                                />
                            </div>

                            <div>
                                <label className="block text-[11px] font-black uppercase text-slate-600 mb-1">
                                    Observação (Opcional)
                                </label>
                                <textarea
                                    rows={2}
                                    value={newNotes}
                                    onChange={(e) => setNewNotes(e.target.value)}
                                    placeholder="Ex: Prioridade entrega sexta-feira..."
                                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-sky-500"
                                />
                            </div>

                            <p className="text-[11px] text-slate-600 bg-sky-50 border border-sky-200 rounded-xl p-2.5">
                                💡 Dica: Quando essa OP com o mesmo número for iniciada ou finalizada na máquina no MSM, o card avança <strong>automaticamente</strong> para <em>Em Produção</em> e <em>Planilha de Fechamento</em>!
                            </p>

                            <div className="flex items-center justify-end gap-2 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setIsNewModalOpen(false)}
                                    className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="submit"
                                    className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs shadow-sm cursor-pointer"
                                >
                                    Salvar em Recebimento ›
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Modal: Detalhes e Histórico da OP */}
            {detailCard && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full max-h-[88vh] flex flex-col overflow-hidden border border-slate-200">
                        <div className="bg-[#0F3F5C] text-white px-5 py-4 flex items-center justify-between shrink-0">
                            <div>
                                <div className="flex items-center gap-2">
                                    <span className="px-2 py-0.5 rounded bg-white/20 text-[10px] font-black uppercase">
                                        {detailCard.machineLabel || detailCard.sector}
                                    </span>
                                    {detailCard.quantityLabel && (
                                        <span className="text-xs font-bold text-cyan-200">{detailCard.quantityLabel}</span>
                                    )}
                                </div>
                                <h2 className="text-lg font-black mt-0.5 !text-white">OP #{detailCard.orderNumber}</h2>
                                {detailCard.sector === 'Trefila' && detailCard.inputProductLabel ? (
                                    <div className="text-xs text-sky-100/95 mt-0.5 space-y-0.5">
                                        <div>
                                            <strong>Entrada:</strong> {detailCard.inputProductCode ? `[CÓD ${detailCard.inputProductCode}] ` : ''}{detailCard.inputProductLabel}
                                        </div>
                                        <div>
                                            <strong>Saída:</strong> {detailCard.productCode ? `[CÓD ${detailCard.productCode}] ` : ''}{detailCard.productLabel}
                                        </div>
                                    </div>
                                ) : (
                                    <p className="text-xs text-sky-100/90">
                                        {detailCard.productCode ? `[CÓD ${detailCard.productCode}] ` : ''}{detailCard.productLabel}
                                    </p>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={() => setDetailCard(null)}
                                className="text-white/70 hover:text-white text-2xl font-black px-2 cursor-pointer"
                            >
                                ×
                            </button>
                        </div>

                        <div className="p-5 overflow-y-auto space-y-4 flex-1">
                            {/* Etapas do Ciclo da OP (Somente Consulta/Reimpressão — nunca altera nem volta etapa!) */}
                            <div>
                                <div className="flex items-center justify-between gap-2 mb-1.5">
                                    <label className="block text-[11px] font-black uppercase text-slate-500">
                                        Etapas do Ciclo da OP (clique em ✓ para consultar):
                                    </label>
                                    <span className="text-[10px] font-black text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                                        🔒 Fluxo Blindado
                                    </span>
                                </div>
                                <div className="grid grid-cols-2 gap-1.5">
                                    {ADMIN_PROCESS_STAGES.map((st) => {
                                        const isCurrent = detailCard.stage === st.id;
                                        const isDone = STAGE_INDEX_MAP[detailCard.stage] > STAGE_INDEX_MAP[st.id];

                                        if (isDone) {
                                            return (
                                                <button
                                                    key={st.id}
                                                    type="button"
                                                    onClick={() => setStageReviewModal({ card: detailCard, stageId: st.id })}
                                                    title={`Consultar resumo / reimprimir: ${st.label} (somente visualização)`}
                                                    className="px-2.5 py-1.5 rounded-xl text-left text-[11px] font-bold border transition flex items-center justify-between gap-1.5 bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                                                >
                                                    <span className="truncate flex items-center gap-1.5">
                                                        <span>✓</span>
                                                        <span className="truncate">
                                                            {st.order}. {st.shortLabel}
                                                        </span>
                                                    </span>
                                                    <span className="text-[9px] font-black uppercase text-emerald-700 bg-white/80 px-1.5 py-0.5 rounded shrink-0">
                                                        👁️ Ver
                                                    </span>
                                                </button>
                                            );
                                        }

                                        return (
                                            <div
                                                key={st.id}
                                                className={`px-2.5 py-1.5 rounded-xl text-left text-[11px] font-bold border flex items-center justify-between gap-1.5 select-none ${
                                                    isCurrent
                                                        ? `${st.headerBg} text-white border-transparent shadow-sm`
                                                        : 'bg-slate-100 border-slate-200 text-slate-400 opacity-75'
                                                }`}
                                            >
                                                <span className="truncate flex items-center gap-1.5">
                                                    <span>{st.emoji}</span>
                                                    <span className="truncate">
                                                        {st.order}. {st.shortLabel}
                                                    </span>
                                                </span>
                                                {!isCurrent && <span className="text-[10px] shrink-0">🔒</span>}
                                            </div>
                                        );
                                    })}
                                </div>
                                {(detailCard.stage === 'enviado_maquina' || detailCard.stage === 'em_producao') && (
                                    <p className="text-[11px] text-violet-800 bg-violet-50 border border-violet-200 rounded-xl p-2 mt-2">
                                        🔒 Esta OP já está integrada à máquina. Assim que for encerrada na máquina ou no Quadro PCP, ela avançará <strong>automaticamente</strong> para <strong>5. Planilha de Fechamento</strong>.
                                    </p>
                                )}
                                {(detailCard.stage === 'arquivar_documento' || detailCard.stage === 'concluido') && (
                                    <p className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl p-2 mt-2">
                                        🔒 Fluxo finalizado e blindado — clique em qualquer etapa <strong>✓</strong> acima para consultar a planilha ou reimprimir etiquetas sem alterar o estoque.
                                    </p>
                                )}
                            </div>

                            {/* Add Note */}
                            <div>
                                <label className="block text-[11px] font-black uppercase text-slate-500 mb-1">
                                    Adicionar Observação
                                </label>
                                <div className="flex gap-2">
                                    <input
                                        type="text"
                                        value={detailNoteInput}
                                        onChange={(e) => setDetailNoteInput(e.target.value)}
                                        placeholder="Ex: Entregue ao Samuel, aguardando baixa..."
                                        className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-sky-500"
                                    />
                                    <button
                                        type="button"
                                        onClick={handleAddNote}
                                        className="px-3.5 py-2 rounded-xl bg-[#0F3F5C] hover:bg-[#145374] text-white text-xs font-black cursor-pointer"
                                    >
                                        Salvar
                                    </button>
                                </div>
                            </div>

                            {/* Resumo de Tempos por Processo (Lead Time) */}
                            {(() => {
                                const t = computeCardStageTimings(detailCard);
                                const workSec = Number(detailCard.closingSheetDraft?.workSeconds || 0);
                                return (
                                    <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 space-y-2">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-[11px] font-black uppercase text-slate-600">
                                                ⏱️ Tempo Gasto nos Processos
                                            </span>
                                            <span className="px-2 py-0.5 rounded-full bg-slate-900 text-white text-[10px] font-black">
                                                Ciclo Total: {formatDurationMs(t.totalCycleMs)}
                                            </span>
                                        </div>
                                        <div className="flex flex-wrap gap-1.5">
                                            {t.stages.map((stItem) => {
                                                const stDef = ADMIN_PROCESS_STAGES.find((s) => s.id === stItem.stage);
                                                return (
                                                    <div
                                                        key={stItem.stage}
                                                        className={`px-2 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1 ${
                                                            stItem.isCurrent
                                                                ? 'bg-sky-50 border-sky-300 text-sky-900'
                                                                : 'bg-white border-slate-200 text-slate-700'
                                                        }`}
                                                    >
                                                        <span>{stDef?.emoji}</span>
                                                        <span>{stDef?.shortLabel}:</span>
                                                        <strong className="text-slate-950">
                                                            {formatDurationMs(stItem.durationMs)}
                                                        </strong>
                                                    </div>
                                                );
                                            })}
                                            {workSec > 0 && (
                                                <div className="px-2 py-1 rounded-lg border bg-amber-50 border-amber-300 text-amber-900 text-[10px] font-bold">
                                                    📝 Editando Planilha: <strong>{formatDurationMs(workSec * 1000)}</strong>
                                                </div>
                                            )}
                                            {Number(detailCard.mercoWorkSeconds || 0) > 0 && (
                                                <div className="px-2 py-1 rounded-lg border bg-orange-50 border-orange-300 text-orange-900 text-[10px] font-bold">
                                                    🏷️ Etiqueta Merco: <strong>{formatDurationMs(Number(detailCard.mercoWorkSeconds) * 1000)}</strong>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                );
                            })()}

                            {/* Timeline History */}
                            <div>
                                <div className="text-[11px] font-black uppercase text-slate-500 mb-2">
                                    Histórico de Movimentações ({detailCard.history.length})
                                </div>
                                <div className="space-y-2 border-l-2 border-slate-200 pl-3 ml-1">
                                    {[...detailCard.history].reverse().map((h, i) => {
                                        const st = ADMIN_PROCESS_STAGES.find((s) => s.id === h.stage);
                                        return (
                                            <div key={i} className="text-xs bg-slate-50 rounded-xl p-2.5 border border-slate-200/80">
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="font-black text-slate-800">
                                                        {st?.emoji} {st?.label || h.stage}
                                                    </span>
                                                    <span className="text-[10px] font-semibold text-slate-400">
                                                        {new Date(h.at).toLocaleString('pt-BR', {
                                                            day: '2-digit',
                                                            month: '2-digit',
                                                            hour: '2-digit',
                                                            minute: '2-digit',
                                                        })}
                                                    </span>
                                                </div>
                                                <div className="text-[11px] text-slate-500 mt-0.5">
                                                    Por: <strong className="text-slate-700">{h.by}</strong>
                                                </div>
                                                {h.note && (
                                                    <div className="text-[11px] text-slate-700 mt-1 italic">"{h.note}"</div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>

                        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
                            <button
                                type="button"
                                onClick={() => handleArchiveCard(detailCard)}
                                className="px-3 py-1.5 rounded-lg text-xs font-bold text-rose-600 hover:bg-rose-50 cursor-pointer"
                            >
                                {detailCard.linkedOrderId && productionOrders.some((o) => o.id === detailCard.linkedOrderId)
                                    ? '🗑️ Cancelar OP (PCP + ADM)'
                                    : '🗑️ Cancelar / Remover OP'}
                            </button>
                            <button
                                type="button"
                                onClick={() => setDetailCard(null)}
                                className="px-4 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-black cursor-pointer"
                            >
                                Fechar
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal: Fila de OPs da Máquina na Fase */}
            {queueModalCell && (() => {
                const phaseTitles: Record<AdminProcessPhase, string> = {
                    abertura: '📩 Abertura / Recebimento (Etapas 1–3)',
                    producao: '⚙️ Em Produção (Etapa 4)',
                    fechamento: '📊 Fechamento ADM (Etapas 5–9)',
                    concluido: '✅ Zeradas / Concluídas (Etapa 10)',
                };
                const qCards = sortQueueCards(
                    filteredCards.filter((c) => {
                        const st = ADMIN_PROCESS_STAGES.find((s) => s.id === c.stage);
                        return getCardMachineLaneName(c) === queueModalCell.laneName && st?.phase === queueModalCell.phase;
                    })
                );

                return (
                    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
                        <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full max-h-[85vh] flex flex-col overflow-hidden border border-slate-200">
                            <div className="bg-[#0F3F5C] text-white px-5 py-3.5 flex items-center justify-between shrink-0">
                                <div>
                                    <div className="text-[10px] font-black uppercase tracking-wider text-cyan-200">
                                        {phaseTitles[queueModalCell.phase]} • Defina a sequência
                                    </div>
                                    <h2 className="text-base font-black !text-white">
                                        📚 Fila — {queueModalCell.laneName} ({qCards.length}{' '}
                                        {qCards.length === 1 ? 'OP' : 'OPs'})
                                    </h2>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setQueueModalCell(null)}
                                    className="text-white/80 hover:text-white text-2xl font-black px-2 cursor-pointer"
                                >
                                    ×
                                </button>
                            </div>
                            <div className="p-4 overflow-y-auto space-y-2.5 flex-1 bg-slate-50">
                                {qCards.length === 0 ? (
                                    <div className="text-center py-8 text-xs font-bold text-slate-400">
                                        Fila zerada nesta fase!
                                    </div>
                                ) : (
                                    qCards.map((card, idx) => {
                                        const st = ADMIN_PROCESS_STAGES.find((s) => s.id === card.stage) || ADMIN_PROCESS_STAGES[0];
                                        const nextStage = getNextStage(card.stage);
                                        const prevStage = getPrevStage(card.stage);
                                        const nextDef = nextStage
                                            ? ADMIN_PROCESS_STAGES.find((s) => s.id === nextStage)
                                            : null;
                                        const waiting = formatTimeWaiting(card.stageEnteredAt);

                                        return (
                                            <div
                                                key={card.id}
                                                className={`bg-white rounded-xl border p-3 shadow-sm flex flex-col gap-2 ${
                                                    idx === 0 ? 'border-emerald-400 ring-2 ring-emerald-200/70' : 'border-slate-200'
                                                }`}
                                            >
                                                <div className="flex items-center justify-between gap-2">
                                                    <div className="flex items-center gap-1.5 min-w-0">
                                                        <span
                                                            className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                                                                idx === 0
                                                                    ? 'bg-emerald-600 text-white'
                                                                    : 'bg-slate-800 text-white'
                                                            }`}
                                                        >
                                                            {idx === 0 ? '⭐ 1ª (PRÓXIMA)' : `${idx + 1}ª`}
                                                        </span>
                                                        <span className={`px-2 py-0.5 rounded text-[10px] font-black truncate ${st.badgeBg}`}>
                                                            {st.order}/10 • {st.label}
                                                        </span>
                                                    </div>
                                                    <div className="flex items-center gap-1 shrink-0">
                                                        {qCards.length > 1 && (
                                                            <>
                                                                {idx > 0 && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleReorderQueue(qCards, idx, 0)}
                                                                        className="px-1.5 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-[10px] font-black cursor-pointer"
                                                                        title="Colocar como 1ª (Próxima da fila)"
                                                                    >
                                                                        ⭐ Próxima
                                                                    </button>
                                                                )}
                                                                <button
                                                                    type="button"
                                                                    disabled={idx === 0}
                                                                    onClick={() => handleReorderQueue(qCards, idx, idx - 1)}
                                                                    className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 disabled:opacity-30 text-slate-700 text-[10px] font-black cursor-pointer"
                                                                    title="Subir na sequência"
                                                                >
                                                                    ▲
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    disabled={idx === qCards.length - 1}
                                                                    onClick={() => handleReorderQueue(qCards, idx, idx + 1)}
                                                                    className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 disabled:opacity-30 text-slate-700 text-[10px] font-black cursor-pointer"
                                                                    title="Descer na sequência"
                                                                >
                                                                    ▼
                                                                </button>
                                                            </>
                                                        )}
                                                        <span className="text-[10px] font-bold text-slate-400 ml-1">
                                                            ⏱ {waiting.text}
                                                        </span>
                                                    </div>
                                                </div>
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-sm font-black text-slate-900">
                                                        OP #{card.orderNumber}
                                                    </span>
                                                    {card.quantityLabel && (
                                                        <span className="text-xs font-extrabold text-slate-600">
                                                            {card.quantityLabel}
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="text-xs font-semibold text-slate-600">
                                                    {card.productCode ? `[${card.productCode}] ` : ''}
                                                    {card.productLabel}
                                                </div>
                                                <div className="flex items-center gap-1.5 pt-1 border-t border-slate-100">
                                                    {prevStage && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleMoveCard(card, prevStage)}
                                                            className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-black cursor-pointer"
                                                        >
                                                            ‹
                                                        </button>
                                                    )}
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setQueueModalCell(null);
                                                            setDetailCard(card);
                                                        }}
                                                        className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer"
                                                    >
                                                        📜 Detalhes
                                                    </button>
                                                    {nextStage && nextDef ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setQueueModalCell(null);
                                                                handleAdvanceButton(card, nextStage);
                                                            }}
                                                            className="flex-1 px-3 py-1.5 rounded-lg bg-[#0F3F5C] hover:bg-[#145374] text-white text-xs font-black cursor-pointer truncate"
                                                        >
                                                            {nextDef.emoji} Avançar p/ {nextDef.shortLabel} ›
                                                        </button>
                                                    ) : (
                                                        <span className="flex-1 text-center text-xs font-black text-emerald-700">
                                                            ✅ Zerada
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })
                                )}
                            </div>
                            <div className="px-5 py-3 bg-white border-t border-slate-200 flex justify-end shrink-0">
                                <button
                                    type="button"
                                    onClick={() => setQueueModalCell(null)}
                                    className="px-4 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-black cursor-pointer"
                                >
                                    Fechar
                                </button>
                            </div>
                        </div>
                    </div>
                );
            })()}

            {/* Modal: Acompanhamento Simples ao Vivo do Processo na Máquina (para o ADM) */}
            {liveProcessCard && (() => {
                const live = getLiveProductionSnapshot(liveProcessCard);
                return (
                    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
                        <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200">
                            <div className="bg-gradient-to-r from-[#0A2A3D] to-[#0F3F5C] text-white px-5 py-4 flex items-center justify-between">
                                <div>
                                    <div className="text-[10px] font-black uppercase tracking-wider text-cyan-200">
                                        Acompanhamento em Tempo Real • {liveProcessCard.machineLabel || liveProcessCard.sector}
                                    </div>
                                    <h2 className="text-lg font-black !text-white">
                                        OP #{liveProcessCard.orderNumber}
                                    </h2>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setLiveProcessCard(null)}
                                    className="text-white/80 hover:text-white text-2xl font-black px-2 cursor-pointer"
                                >
                                    ×
                                </button>
                            </div>

                            <div className="p-5 space-y-4">
                                {/* Status Grande e Claro */}
                                <div
                                    className={`rounded-xl p-3.5 border-2 text-center ${
                                        live.state === 'running'
                                            ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                                            : live.state === 'paused'
                                                ? 'bg-rose-50 border-rose-400 text-rose-900'
                                                : 'bg-amber-50 border-amber-400 text-amber-900'
                                    }`}
                                >
                                    <div className="text-base font-black uppercase tracking-wide">
                                        {live.statusLabel}
                                    </div>
                                    {live.activeDowntimeReason && (
                                        <div className="text-xs font-bold mt-1 text-rose-700">
                                            Motivo da parada: {live.activeDowntimeReason}
                                        </div>
                                    )}
                                    {live.state === 'waiting' && (
                                        <div className="text-[11px] font-semibold mt-1 opacity-80">
                                            OP já enviada para a máquina — aguardando o operador iniciar o turno/OP no celular.
                                        </div>
                                    )}
                                </div>

                                {/* Produto */}
                                <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 text-xs">
                                    <div className="text-[10px] font-black uppercase text-slate-400">Produto</div>
                                    <div className="font-bold text-slate-800 mt-0.5">
                                        {liveProcessCard.productCode ? `[CÓD ${liveProcessCard.productCode}] ` : ''}
                                        {liveProcessCard.productLabel}
                                    </div>
                                </div>

                                {/* Início e Previsão de Término */}
                                <div className="grid grid-cols-2 gap-3">
                                    <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                                        <div className="text-[10px] font-black uppercase text-slate-400">Início</div>
                                        <div className="text-sm font-black text-slate-900 mt-0.5">
                                            {live.startedAtText}
                                        </div>
                                    </div>
                                    <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                                        <div className="text-[10px] font-black uppercase text-slate-400">Previsão de Término</div>
                                        <div className="text-sm font-black text-slate-900 mt-0.5">
                                            {live.forecastEndText}
                                        </div>
                                    </div>
                                </div>

                                {/* Progresso */}
                                {live.progressText && (
                                    <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 space-y-1.5">
                                        <div className="flex items-center justify-between text-xs">
                                            <span className="font-black uppercase text-[10px] text-slate-500">Progresso da OP</span>
                                            <span className="font-black text-slate-900">{live.progressPct}%</span>
                                        </div>
                                        <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
                                            <div
                                                className={`h-full rounded-full transition-all ${
                                                    live.state === 'paused'
                                                        ? 'bg-rose-500'
                                                        : live.state === 'waiting'
                                                            ? 'bg-amber-400'
                                                            : 'bg-emerald-500'
                                                }`}
                                                style={{ width: `${live.progressPct}%` }}
                                            />
                                        </div>
                                        <div className="text-xs font-extrabold text-slate-700 text-right">
                                            {live.progressText}
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setLiveProcessCard(null);
                                        setPage('pcpBoard');
                                    }}
                                    className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-black cursor-pointer"
                                >
                                    📊 Abrir Quadro PCP
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setLiveProcessCard(null)}
                                    className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-black cursor-pointer"
                                >
                                    Fechar
                                </button>
                            </div>
                        </div>
                    </div>
                );
            })()}

            {/* Modal: Revisão / Fechamento de Planilha (Treliça / Malha) */}
            {closingReviewCard && (() => {
                const live = getLiveProductionSnapshot(closingReviewCard);
                const linked = live.linkedOrder;
                const weighedPkgs = linked?.weighedPackages || [];
                const totalPkgWeight = weighedPkgs.reduce((acc: number, p: any) => acc + Number(p.weight || 0), 0);

                const handleSaveClosingDraft = async (finalize: boolean) => {
                    const now = new Date().toISOString();
                    const nextStage: AdminProcessStageId = finalize ? 'etiqueta_merco' : 'planilha_fechamento';
                    const updated: AdminProcessCard = {
                        ...closingReviewCard,
                        stage: nextStage,
                        stageEnteredAt: finalize ? now : closingReviewCard.stageEnteredAt,
                        notes: closingReviewNotes.trim() || closingReviewCard.notes,
                        closingSheetDraft: {
                            notes: closingReviewNotes.trim(),
                            updatedAt: now,
                            updatedBy: userName,
                        },
                        history: [
                            ...closingReviewCard.history,
                            {
                                stage: nextStage,
                                at: now,
                                by: userName,
                                note: finalize
                                    ? `Planilha de fechamento finalizada${closingReviewNotes.trim() ? `: ${closingReviewNotes.trim()}` : ''}`
                                    : `Rascunho de fechamento salvo${closingReviewNotes.trim() ? `: ${closingReviewNotes.trim()}` : ''}`,
                            },
                        ],
                    };
                    await persistStore({
                        ...store,
                        cards: {
                            ...store.cards,
                            [closingReviewCard.id]: updated,
                        },
                    });
                    setClosingReviewCard(null);
                    showNotification(
                        finalize
                            ? `✅ Planilha da OP #${closingReviewCard.orderNumber} finalizada! Avançou para 6. Etiqueta Merco.`
                            : `💾 Rascunho salvo! OP #${closingReviewCard.orderNumber} mantida em 5. Planilha de Fechamento.`,
                        finalize ? 'success' : 'info'
                    );
                };

                return (
                    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
                        <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-200">
                            <div className="bg-gradient-to-r from-amber-600 to-orange-600 text-white px-5 py-4 flex items-center justify-between">
                                <div>
                                    <div className="text-[10px] font-black uppercase tracking-wider text-amber-100">
                                        Etapa 5/10 • Planilha de Fechamento ({closingReviewCard.machineLabel || closingReviewCard.sector})
                                    </div>
                                    <h2 className="text-lg font-black !text-white">
                                        📊 Fechamento OP #{closingReviewCard.orderNumber}
                                    </h2>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setClosingReviewCard(null)}
                                    className="text-white/80 hover:text-white text-2xl font-black px-2 cursor-pointer"
                                >
                                    ×
                                </button>
                            </div>

                            <div className="p-5 space-y-3.5">
                                <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 text-xs space-y-1">
                                    <div className="font-black text-slate-800">
                                        {closingReviewCard.productCode ? `[CÓD ${closingReviewCard.productCode}] ` : ''}
                                        {closingReviewCard.productLabel}
                                    </div>
                                    <div className="text-slate-600 font-semibold">
                                        Produzido: <strong>{live.progressText || closingReviewCard.quantityLabel || '—'}</strong>
                                        {weighedPkgs.length > 0 && (
                                            <> • Pacotes pesados: <strong>{weighedPkgs.length}</strong> ({Math.round(totalPkgWeight).toLocaleString('pt-BR')} kg)</>
                                        )}
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-[11px] font-black uppercase text-slate-600 mb-1">
                                        Revisão / Observações do Fechamento (ADM)
                                    </label>
                                    <textarea
                                        rows={3}
                                        value={closingReviewNotes}
                                        onChange={(e) => setClosingReviewNotes(e.target.value)}
                                        placeholder="Anote ajustes de peso, pacotes, sobras ou pendências antes de finalizar..."
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-amber-500"
                                    />
                                </div>

                                {closingReviewCard.sector === 'Treliça' && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setClosingReviewCard(null);
                                            setPage('trelicaFinalReport');
                                        }}
                                        className="w-full py-2 px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-xs font-black cursor-pointer"
                                    >
                                        📄 Abrir Relatório Final Completo da Treliça
                                    </button>
                                )}

                                <div className="pt-2 border-t border-slate-200 space-y-2">
                                    <div className="text-[11px] font-black text-slate-600 text-center">
                                        Esta planilha de fechamento está finalizada?
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                        <button
                                            type="button"
                                            onClick={() => handleSaveClosingDraft(false)}
                                            className="py-2.5 px-3 rounded-xl bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-950 text-xs font-black cursor-pointer"
                                        >
                                            💾 Salvar sem Finalizar e Voltar p/ ADM
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleSaveClosingDraft(true)}
                                            className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black shadow-sm cursor-pointer"
                                        >
                                            ✅ Sim — Ir p/ Etiqueta Merco ›
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                );
            })()}

            {/* Modal: Cronômetro — Gerando Etiqueta pelo Merco (Etapa 6/10) */}
            {mercoTimerCard && (() => {
                const prevSec = Number(mercoTimerCard.mercoWorkSeconds || 0);
                const totalSec = prevSec + mercoSessionSec;
                const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
                const secs = String(totalSec % 60).padStart(2, '0');
                const hrs = Math.floor(totalSec / 3600);
                const formattedClock = hrs > 0
                    ? `${String(hrs).padStart(2, '0')}:${String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0')}:${secs}`
                    : `${mins}:${secs}`;

                const handleFinishMerco = async (finalize: boolean) => {
                    const now = new Date().toISOString();
                    const nextStage: AdminProcessStageId = finalize ? 'levar_pcp_samuel' : 'etiqueta_merco';
                    const updated: AdminProcessCard = {
                        ...mercoTimerCard,
                        stage: nextStage,
                        stageEnteredAt: finalize ? now : mercoTimerCard.stageEnteredAt,
                        mercoWorkSeconds: totalSec,
                        notes: mercoNotes.trim() || mercoTimerCard.notes,
                        history: [
                            ...mercoTimerCard.history,
                            {
                                stage: nextStage,
                                at: now,
                                by: userName,
                                note: finalize
                                    ? `Etiqueta Merco finalizada (${formatDurationMs(totalSec * 1000)})${mercoNotes.trim() ? ` — ${mercoNotes.trim()}` : ''}`
                                    : `Pausado em Etiqueta Merco sem finalizar (${formatDurationMs(totalSec * 1000)})${mercoNotes.trim() ? ` — ${mercoNotes.trim()}` : ''}`,
                            },
                        ],
                    };
                    await persistStore({
                        ...store,
                        cards: {
                            ...store.cards,
                            [mercoTimerCard.id]: updated,
                        },
                    });
                    setMercoTimerCard(null);
                    showNotification(
                        finalize
                            ? `✅ Etiqueta Merco da OP #${mercoTimerCard.orderNumber} finalizada (${formattedClock})! Avançou para 7. PCP (Samuel).`
                            : `💾 Tempo salvo (${formattedClock}) sem finalizar. OP mantida em 6. Gerar Etiqueta (Merco).`,
                        finalize ? 'success' : 'info'
                    );
                };

                return (
                    <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-4">
                        <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200">
                            <div className="bg-gradient-to-r from-orange-600 to-amber-600 text-white px-5 py-4 flex items-center justify-between">
                                <div>
                                    <div className="text-[10px] font-black uppercase tracking-wider text-orange-100">
                                        Etapa 6/10 • Rastreamento Merco
                                    </div>
                                    <h2 className="text-lg font-black !text-white">
                                        🏷️ Gerando Etiqueta pelo Merco
                                    </h2>
                                </div>
                                <span className="w-3 h-3 rounded-full bg-white animate-ping shrink-0" />
                            </div>

                            <div className="p-5 space-y-4">
                                {/* Dados rápidos da OP */}
                                <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 text-xs">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="font-black text-slate-900 text-sm">
                                            OP #{mercoTimerCard.orderNumber}
                                        </span>
                                        <span className="px-2 py-0.5 rounded bg-orange-100 text-orange-900 font-black text-[10px]">
                                            {mercoTimerCard.machineLabel || mercoTimerCard.sector}
                                        </span>
                                    </div>
                                    <div className="text-slate-600 font-semibold mt-1">
                                        {mercoTimerCard.productCode ? `[CÓD ${mercoTimerCard.productCode}] ` : ''}
                                        {mercoTimerCard.productLabel}
                                    </div>
                                    {mercoTimerCard.quantityLabel && (
                                        <div className="text-slate-700 font-bold mt-0.5">
                                            📦 {mercoTimerCard.quantityLabel}
                                        </div>
                                    )}
                                </div>

                                {/* Cronômetro Grande ao Vivo */}
                                <div className="bg-orange-50 border-2 border-orange-300 rounded-2xl p-4 text-center">
                                    <div className="text-[10px] font-black uppercase tracking-widest text-orange-700">
                                        ⏱️ Tempo Gerando Etiqueta no Merco
                                    </div>
                                    <div className="text-4xl font-black font-mono text-orange-950 mt-1 tracking-wider">
                                        {formattedClock}
                                    </div>
                                    <div className="text-[10px] font-semibold text-orange-700/80 mt-1">
                                        Em andamento... assim que concluir no Merco, clique em Finalizar.
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                                        Observação (Opcional)
                                    </label>
                                    <input
                                        type="text"
                                        value={mercoNotes}
                                        onChange={(e) => setMercoNotes(e.target.value)}
                                        placeholder="Ex: Etiquetas impressas e coladas nos rolos..."
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-orange-500"
                                    />
                                </div>

                                <div className="flex flex-col gap-2 pt-1">
                                    <button
                                        type="button"
                                        onClick={() => handleFinishMerco(true)}
                                        className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs shadow-sm cursor-pointer"
                                    >
                                        ✅ Finalizar Etiqueta Merco → Ir p/ 7. PCP (Samuel) ›
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleFinishMerco(false)}
                                        className="w-full py-2.5 px-4 rounded-xl bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-950 font-black text-xs cursor-pointer"
                                    >
                                        💾 Salvar sem Finalizar e Voltar p/ ADM
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                );
            })()}

            {/* Modal: Baixa / Conversão de Estoque no MSM (Fio Máquina → CA-60) com Senha do Usuário */}
            {stockBaixaCard && (() => {
                const live = getLiveProductionSnapshot(stockBaixaCard);
                const linkedOrder = live.linkedOrder;
                const draft = stockBaixaCard.closingSheetDraft;
                const outputBitolaRaw =
                    draft?.bitolaProduzir ||
                    linkedOrder?.targetBitola ||
                    (stockBaixaCard.productLabel.match(/(\d+[.,]\d+)/)?.[1] || '').replace(',', '.');
                const outputBitola = String(outputBitolaRaw || '').replace(',', '.').replace(/[^\d.]/g, '');

                // Helper para resolver código, descrição e bitola exata do CA-60 cadastrado
                const resolveCa60Meta = (rawBitola: string) => {
                    const num = parseFloat(String(rawBitola || '0').replace(',', '.').replace(/[^\d.]/g, ''));
                    const matchedGauge = !isNaN(num) && num > 0
                        ? catalogCa60.find((g) => parseFloat(String(g.gauge || '0').replace(',', '.')) === num)
                        : undefined;
                    const exactBitola = matchedGauge?.gauge
                        ? String(matchedGauge.gauge).replace(',', '.').replace(/[^\d.]/g, '')
                        : String(rawBitola || '').replace(',', '.').replace(/[^\d.]/g, '');
                    return {
                        bitola: exactBitola || outputBitola,
                        productCode: matchedGauge?.productCode || stockBaixaCard.productCode || '',
                        description: matchedGauge?.description || stockBaixaCard.productLabel || `CA-60 ${exactBitola || outputBitola}mm`,
                    };
                };

                // Monta lista de conversões (DE Fio Máquina → PARA CA-60) a partir da Planilha salva ou da OP
                const conversions: StockConversionPayload['conversions'] = [];

                if (stockBaixaCard.sector === 'Trefila') {
                    if (draft && Array.isArray(draft.rows) && draft.rows.length > 0) {
                        draft.rows.forEach((r: any) => {
                            if (r.isSeparator || !r.lote) return;
                            const loteNum = String(r.lote).trim();
                            const srcLot = stock.find(
                                (s) => (s.internalLot || '').trim().toLowerCase() === loteNum.toLowerCase()
                            );
                            const srcWeight = Number(r.pesoEtiqueta || srcLot?.initialQuantity || 0);
                            const srcBitola = String(srcLot?.bitola || draft.fioMaquinaEntrada || '');
                            // Usa sempre a Bitola Nominal travada da OP (ex: 3.20) para o estoque, mesmo que a medida real da linha seja 3.19 ou 3.21
                            const meta = resolveCa60Meta(outputBitola || r.bitola || '');

                            if (draft.modoLancamento === 'simples') {
                                const wOut = Number(r.pesoSaida || 0);
                                if (wOut > 0) {
                                    conversions.push({
                                        sourceLotId: srcLot?.id,
                                        sourceLotNumber: loteNum,
                                        sourceBitola: srcBitola,
                                        sourceWeight: srcWeight,
                                        newLotNumber: `${loteNum}-1`,
                                        outputBitola: meta.bitola,
                                        outputWeight: wOut,
                                        outputProductCode: meta.productCode,
                                        outputDescription: meta.description,
                                    });
                                }
                            } else if (Array.isArray(r.subLotes)) {
                                r.subLotes.forEach((sl: any, idx: number) => {
                                    const wOut = Number(sl.pesoSaida || 0);
                                    if (wOut > 0) {
                                        conversions.push({
                                            sourceLotId: srcLot?.id,
                                            sourceLotNumber: loteNum,
                                            sourceBitola: srcBitola,
                                            sourceWeight: srcWeight,
                                            newLotNumber: `${loteNum}-${idx + 1}`,
                                            outputBitola: meta.bitola,
                                            outputWeight: wOut,
                                            outputProductCode: meta.productCode,
                                            outputDescription: meta.description,
                                        });
                                    }
                                });
                            }
                        });
                    } else if (linkedOrder && Array.isArray(linkedOrder.processedLots)) {
                        linkedOrder.processedLots.forEach((pl: any) => {
                            const srcLot = stock.find((s) => s.id === pl.lotId);
                            const wOut = Number(pl.finalWeight || 0);
                            const loteNum = srcLot?.internalLot || pl.internalLot || pl.lotId || '';
                            const meta = resolveCa60Meta(outputBitola || String(linkedOrder.targetBitola || ''));
                            if (loteNum && wOut > 0) {
                                conversions.push({
                                    sourceLotId: srcLot?.id,
                                    sourceLotNumber: loteNum,
                                    sourceBitola: String(srcLot?.bitola || ''),
                                    sourceWeight: Number(srcLot?.initialQuantity || pl.initialWeight || 0),
                                    newLotNumber: `${loteNum}-1`,
                                    outputBitola: meta.bitola,
                                    outputWeight: wOut,
                                    outputProductCode: meta.productCode,
                                    outputDescription: meta.description,
                                });
                            }
                        });
                    }
                }

                const totalInputKg = Array.from(
                    new Map(conversions.map((c) => [c.sourceLotNumber, c.sourceWeight])).values()
                ).reduce((a, b) => a + b, 0);
                const totalOutputKg = conversions.reduce((a, b) => a + b.outputWeight, 0);
                const todayBr = new Date().toLocaleDateString('pt-BR');

                const handleConfirmStockConversion = async (e: React.FormEvent) => {
                    e.preventDefault();
                    setStockBaixaError('');

                    // Valida senha cadastrada do usuário logado
                    const matchedUser =
                        users.find((u) => u.id === currentUser?.id) ||
                        users.find((u) => u.username?.toLowerCase() === currentUser?.username?.toLowerCase()) ||
                        currentUser;
                    const expectedPassword = matchedUser?.password || currentUser?.password || '';

                    if (!stockBaixaPassword.trim()) {
                        setStockBaixaError('Digite a sua senha de usuário para confirmar.');
                        return;
                    }
                    if (expectedPassword && stockBaixaPassword !== expectedPassword) {
                        setStockBaixaError('Senha incorreta! Digite a mesma senha do seu login.');
                        return;
                    }

                    setIsConvertingStock(true);
                    try {
                        if (stockBaixaCard.sector === 'Trefila' && conversions.length > 0 && onConvertStockToCa60) {
                            const rawLinked = linkedOrder as any;
                            await onConvertStockToCa60({
                                orderNumber: stockBaixaCard.orderNumber,
                                machineName: stockBaixaCard.machineLabel || linkedOrder?.machine || 'Trefila 1',
                                performedBy: userName,
                                productionStartDate: linkedOrder?.startTime || rawLinked?.scheduledDate || linkedOrder?.creationDate,
                                productionEndDate: linkedOrder?.endTime || new Date().toISOString(),
                                conversions,
                            });
                        }

                        const summaryNote =
                            stockBaixaCard.sector === 'Trefila' && conversions.length > 0
                                ? `Estoque convertido Fio Máquina → CA-60 (${conversions.length} lote(s) • ${Math.round(totalOutputKg).toLocaleString('pt-BR')} kg) na OP #${stockBaixaCard.orderNumber} em ${todayBr} (confirmado com senha por ${userName})`
                                : `Baixa de estoque no MSM confirmada com senha por ${userName} em ${todayBr}`;

                        await handleMoveCard(stockBaixaCard, 'arquivar_documento', summaryNote);
                        const convertedSummaryLots =
                            stockBaixaCard.sector === 'Trefila' && conversions.length > 0
                                ? conversions.map((c) => ({
                                      lotNumber: c.newLotNumber,
                                      bitola: c.outputBitola,
                                      weight: c.outputWeight,
                                  }))
                                : [];
                        const finishedOrderNum = stockBaixaCard.orderNumber;
                        setStockBaixaCard(null);
                        setStockBaixaPassword('');
                        showNotification(
                            convertedSummaryLots.length > 0
                                ? `✅ Estoque convertido! ${convertedSummaryLots.length} lote(s) de CA-60 gravados na Gestão de Lotes (OP #${finishedOrderNum}).`
                                : `✅ Baixa de estoque confirmada para a OP #${finishedOrderNum}!`,
                            'success'
                        );
                        if (convertedSummaryLots.length > 0) {
                            setConvertedSuccessModal({
                                orderNumber: finishedOrderNum,
                                lots: convertedSummaryLots,
                            });
                        }
                    } catch (err: any) {
                        console.error('Erro na conversão de estoque:', err);
                        setStockBaixaError('Erro ao atualizar o estoque. Tente novamente.');
                    } finally {
                        setIsConvertingStock(false);
                    }
                };

                return (
                    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
                        <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200">
                            <div className="bg-gradient-to-r from-fuchsia-700 via-purple-700 to-indigo-700 text-white px-5 py-4 flex items-center justify-between shrink-0">
                                <div>
                                    <div className="text-[10px] font-black uppercase tracking-wider text-fuchsia-200">
                                        Etapa 8/10 • Baixa & Conversão Oficial no Estoque MSM
                                    </div>
                                    <h2 className="text-lg font-black !text-white">
                                        {stockBaixaCard.sector === 'Trefila'
                                            ? `📦 Converter Fio Máquina → CA-60 (OP #${stockBaixaCard.orderNumber})`
                                            : `📦 Confirmar Baixa no Estoque MSM (OP #${stockBaixaCard.orderNumber})`}
                                    </h2>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setStockBaixaCard(null)}
                                    className="text-white/80 hover:text-white text-2xl font-black px-2 cursor-pointer"
                                >
                                    ×
                                </button>
                            </div>

                            <form onSubmit={handleConfirmStockConversion} className="p-5 overflow-y-auto space-y-4 flex-1">
                                {/* Aviso de Impacto no Estoque */}
                                <div className="bg-amber-50 border-2 border-amber-300 rounded-xl p-3 text-xs text-amber-950 flex items-start gap-2.5">
                                    <span className="text-lg shrink-0">⚠️</span>
                                    <div>
                                        <div className="font-black uppercase">
                                            Atenção: Alteração Oficial na Gestão de Lotes
                                        </div>
                                        <p className="mt-0.5 font-semibold text-amber-900/90">
                                            {stockBaixaCard.sector === 'Trefila'
                                                ? `Ao confirmar com sua senha, os lotes de Fio Máquina abaixo serão baixados (Consumidos) e convertidos em novos lotes de CA-60 com o peso de saída, gravando OP #${stockBaixaCard.orderNumber} e data ${todayBr}.`
                                                : `Confirme com sua senha que a baixa de estoque no MSM da OP #${stockBaixaCard.orderNumber} (${todayBr}) foi concluída.`}
                                        </p>
                                    </div>
                                </div>

                                {/* Tabela DE -> PARA para Trefila */}
                                {stockBaixaCard.sector === 'Trefila' && (
                                    <div className="border border-slate-200 rounded-xl overflow-hidden">
                                        <div className="bg-slate-100 px-3 py-2 text-[11px] font-black uppercase text-slate-700 flex items-center justify-between">
                                            <span>Lotes a Converter (DE Fio Máquina → PARA CA-60)</span>
                                            <span className="text-fuchsia-700">
                                                {conversions.length} {conversions.length === 1 ? 'lote saída' : 'lotes saída'}
                                            </span>
                                        </div>
                                        {conversions.length === 0 ? (
                                            <div className="p-4 text-center text-xs font-semibold text-slate-500">
                                                Nenhum lote com peso de saída encontrado na Planilha de Fechamento. Você pode voltar na etapa 5 para preencher os pesos ou confirmar apenas o registro administrativo.
                                            </div>
                                        ) : (
                                            <div className="overflow-x-auto">
                                                <table className="w-full text-xs">
                                                    <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500">
                                                        <tr>
                                                            <th className="py-2 px-3 text-left">DE: Fio Máquina</th>
                                                            <th className="py-2 px-2 text-center">→</th>
                                                            <th className="py-2 px-3 text-left">PARA: Novo Lote CA-60</th>
                                                            <th className="py-2 px-3 text-right">Peso Saída</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-slate-100">
                                                        {conversions.map((c, i) => (
                                                            <tr key={i} className="hover:bg-slate-50">
                                                                <td className="py-2 px-3">
                                                                    <div className="font-black text-slate-800">
                                                                        Lote {c.sourceLotNumber}
                                                                    </div>
                                                                    <div className="text-[10px] text-slate-500 font-semibold">
                                                                        Fio Máq. {c.sourceBitola ? `${c.sourceBitola}mm` : ''} • {Math.round(c.sourceWeight).toLocaleString('pt-BR')} kg
                                                                    </div>
                                                                </td>
                                                                <td className="py-2 px-2 text-center font-black text-fuchsia-600">
                                                                    ➔
                                                                </td>
                                                                <td className="py-2 px-3">
                                                                    <div className="font-black text-emerald-800">
                                                                        Lote {c.newLotNumber} • CA-60 {c.outputBitola}mm
                                                                    </div>
                                                                    <div className="text-[10px] text-slate-500 font-semibold">
                                                                        {c.outputProductCode ? `CÓD ${c.outputProductCode} • ` : ''}
                                                                        OP #{stockBaixaCard.orderNumber} • {todayBr}
                                                                    </div>
                                                                </td>
                                                                <td className="py-2 px-3 text-right font-black text-emerald-700">
                                                                    {Math.round(c.outputWeight).toLocaleString('pt-BR')} kg
                                                                </td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                    <tfoot className="bg-slate-50 border-t border-slate-200 text-[11px] font-black">
                                                        <tr>
                                                            <td className="py-2 px-3 text-slate-700">
                                                                Total Entrada: {Math.round(totalInputKg).toLocaleString('pt-BR')} kg
                                                            </td>
                                                            <td />
                                                            <td className="py-2 px-3 text-slate-600 text-right">
                                                                Total CA-60 Gerado:
                                                            </td>
                                                            <td className="py-2 px-3 text-right text-emerald-700">
                                                                {Math.round(totalOutputKg).toLocaleString('pt-BR')} kg
                                                            </td>
                                                        </tr>
                                                    </tfoot>
                                                </table>
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* Confirmação por Senha do Usuário */}
                                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
                                    <label className="block text-[11px] font-black uppercase text-slate-700">
                                        🔐 Confirme com sua senha de usuário ({userName}) *
                                    </label>
                                    <input
                                        type="password"
                                        required
                                        autoFocus
                                        value={stockBaixaPassword}
                                        onChange={(e) => {
                                            setStockBaixaPassword(e.target.value);
                                            if (stockBaixaError) setStockBaixaError('');
                                        }}
                                        placeholder="Digite a mesma senha do seu login no sistema..."
                                        className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-fuchsia-500 bg-white"
                                    />
                                    {stockBaixaError && (
                                        <div className="text-xs font-black text-rose-600">
                                            ❌ {stockBaixaError}
                                        </div>
                                    )}
                                </div>

                                <div className="flex items-center justify-end gap-2 pt-1">
                                    <button
                                        type="button"
                                        disabled={isConvertingStock}
                                        onClick={() => setStockBaixaCard(null)}
                                        className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-black cursor-pointer"
                                    >
                                        Cancelar
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={isConvertingStock}
                                        className="px-5 py-2.5 rounded-xl bg-fuchsia-600 hover:bg-fuchsia-500 disabled:opacity-50 text-white text-xs font-black shadow-md cursor-pointer"
                                    >
                                        {isConvertingStock
                                            ? 'Convertendo estoque...'
                                            : stockBaixaCard.sector === 'Trefila' && conversions.length > 0
                                                ? '✅ Confirmar Conversão no Estoque → 9. Arquivar ›'
                                                : '✅ Confirmar Baixa MSM → 9. Arquivar ›'}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                );
            })()}

            {/* Modal Pós-Conversão: Lotes convertidos com sucesso — Deseja imprimir as etiquetas? */}
            {convertedSuccessModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200">
                        <div className="bg-gradient-to-r from-emerald-600 to-teal-600 text-white px-5 py-4">
                            <div className="text-[10px] font-black uppercase tracking-wider text-emerald-100">
                                Estoque Atualizado • OP #{convertedSuccessModal.orderNumber}
                            </div>
                            <h2 className="text-lg font-black !text-white mt-0.5">
                                ✅ Lotes convertidos com sucesso!
                            </h2>
                        </div>
                        <div className="p-5 space-y-4">
                            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 space-y-1.5">
                                <div className="text-[10px] font-black uppercase text-emerald-800">
                                    Novos lotes CA-60 gerados ({convertedSuccessModal.lots.length}):
                                </div>
                                <div className="max-h-36 overflow-y-auto space-y-1">
                                    {convertedSuccessModal.lots.map((l, idx) => (
                                        <div
                                            key={idx}
                                            className="flex items-center justify-between text-xs bg-white px-2.5 py-1.5 rounded-lg border border-emerald-200/70 font-bold text-slate-800"
                                        >
                                            <span>
                                                🏷️ Lote <strong>{l.lotNumber}</strong> • Ø {l.bitola}mm
                                            </span>
                                            <span className="text-emerald-700 font-black">
                                                {Math.round(l.weight).toLocaleString('pt-BR')} kg
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            <div className="text-center text-xs font-bold text-slate-700">
                                Deseja imprimir todas as etiquetas dos lotes desta OP agora?
                            </div>

                            <div className="flex flex-col gap-2">
                                <button
                                    type="button"
                                    onClick={() => {
                                        try {
                                            sessionStorage.setItem(
                                                'msm_auto_select_label_lots',
                                                JSON.stringify({
                                                    orderNumber: convertedSuccessModal.orderNumber,
                                                    lotNumbers: convertedSuccessModal.lots.map((l) => l.lotNumber),
                                                })
                                            );
                                        } catch (_) {}
                                        setConvertedSuccessModal(null);
                                        setPage('stockLabels');
                                    }}
                                    className="w-full py-2.5 px-4 rounded-xl bg-[#0F3F5C] hover:bg-[#145374] text-white font-black text-xs shadow-md cursor-pointer"
                                >
                                    🖨️ Sim, Imprimir Etiquetas ({convertedSuccessModal.lots.length}{' '}
                                    {convertedSuccessModal.lots.length === 1 ? 'lote' : 'lotes'}) ›
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setConvertedSuccessModal(null)}
                                    className="w-full py-2 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                                >
                                    Não, Continuar no Processos ADM
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal Somente Consulta / Reimpressão de Etapa Concluída (sem alterar etapa da OP) */}
            {stageReviewModal && (() => {
                const { card, stageId } = stageReviewModal;
                const stDef = ADMIN_PROCESS_STAGES.find((s) => s.id === stageId);
                const draft = card.closingSheetDraft;
                const stageHistory = [...(card.history || [])]
                    .reverse()
                    .filter((h) => h.stage === stageId || (stageId === 'planilha_fechamento' && h.note?.toLowerCase().includes('planilha')));

                // Lotes da OP disponíveis para reimpressão de etiquetas
                const opConfTag = `OP-${card.orderNumber}`;
                const opConvertedLots = stock
                    .filter((s) => s.conferenceNumber === opConfTag && s.materialType === 'CA-60')
                    .map((s) => s.internalLot)
                    .filter(Boolean);

                const handleReprintOpLabels = () => {
                    const lotNums = opConvertedLots.length > 0
                        ? opConvertedLots
                        : (draft?.rows || [])
                              .filter((r: any) => !r.isSeparator && r.lote)
                              .flatMap((r: any) =>
                                  Array.isArray(r.subLotes) && r.subLotes.length > 0
                                      ? r.subLotes.map((_: any, idx: number) => `${String(r.lote).trim()}-${idx + 1}`)
                                      : [String(r.lote).trim()]
                              );
                    try {
                        sessionStorage.setItem(
                            'msm_auto_select_label_lots',
                            JSON.stringify({
                                orderNumber: card.orderNumber,
                                lotNumbers: lotNums,
                            })
                        );
                    } catch (_) {}
                    setStageReviewModal(null);
                    setPage('stockLabels');
                };

                const draftRows = Array.isArray(draft?.rows)
                    ? draft.rows.filter((r: any) => !r.isSeparator && r.lote)
                    : [];

                const totalInDraft = draftRows.reduce((acc: number, r: any) => acc + Number(r.pesoEtiqueta || 0), 0);
                const totalOutDraft = draftRows.reduce((acc: number, r: any) => {
                    if (draft?.modoLancamento === 'simples') return acc + Number(r.pesoSaida || 0);
                    return acc + (r.subLotes || []).reduce((s: number, sl: any) => s + Number(sl.pesoSaida || 0), 0);
                }, 0);
                const scrapKg = Math.max(0, totalInDraft - totalOutDraft);
                const scrapPct = totalInDraft > 0 ? ((scrapKg / totalInDraft) * 100).toFixed(2).replace('.', ',') : '0,00';

                return (
                    <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-4">
                        <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full max-h-[85vh] flex flex-col overflow-hidden border border-slate-200">
                            <div className="bg-[#0F3F5C] text-white px-5 py-4 flex items-center justify-between shrink-0">
                                <div>
                                    <div className="text-[10px] font-black uppercase tracking-wider text-emerald-300">
                                        🔒 Somente Consulta (Etapa Concluída) • OP #{card.orderNumber}
                                    </div>
                                    <h2 className="text-base font-black !text-white mt-0.5">
                                        {stDef?.emoji} {stDef?.label}
                                    </h2>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setStageReviewModal(null)}
                                    className="text-white/80 hover:text-white text-2xl font-black px-2 cursor-pointer"
                                >
                                    ×
                                </button>
                            </div>

                            <div className="p-5 overflow-y-auto space-y-4 flex-1">
                                {/* Resumo da Planilha de Fechamento */}
                                {stageId === 'planilha_fechamento' && (
                                    <div className="space-y-3">
                                        {draftRows.length > 0 ? (
                                            <>
                                                <div className="border border-slate-200 rounded-xl overflow-hidden">
                                                    <table className="w-full text-xs">
                                                        <thead className="bg-slate-100 text-[10px] uppercase text-slate-600">
                                                            <tr>
                                                                <th className="py-1.5 px-2 text-left">Lote</th>
                                                                <th className="py-1.5 px-2 text-right">Entrada</th>
                                                                <th className="py-1.5 px-2 text-right">Saída</th>
                                                                <th className="py-1.5 px-2 text-center">Bitola</th>
                                                            </tr>
                                                        </thead>
                                                        <tbody className="divide-y divide-slate-100">
                                                            {draftRows.map((r: any, idx: number) => {
                                                                const outW = draft?.modoLancamento === 'simples'
                                                                    ? Number(r.pesoSaida || 0)
                                                                    : (r.subLotes || []).reduce((s: number, sl: any) => s + Number(sl.pesoSaida || 0), 0);
                                                                return (
                                                                    <tr key={idx}>
                                                                        <td className="py-1.5 px-2 font-black text-slate-800">{r.lote}</td>
                                                                        <td className="py-1.5 px-2 text-right text-slate-600">{Math.round(Number(r.pesoEtiqueta || 0)).toLocaleString('pt-BR')} kg</td>
                                                                        <td className="py-1.5 px-2 text-right font-black text-emerald-700">{Math.round(outW).toLocaleString('pt-BR')} kg</td>
                                                                        <td className="py-1.5 px-2 text-center font-bold text-indigo-700">{r.bitola || '-'}</td>
                                                                    </tr>
                                                                );
                                                            })}
                                                        </tbody>
                                                    </table>
                                                </div>
                                                <div className="grid grid-cols-3 gap-2 text-center">
                                                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-2">
                                                        <div className="text-[9px] font-black uppercase text-slate-400">Entrada</div>
                                                        <div className="text-xs font-black text-slate-800">{Math.round(totalInDraft).toLocaleString('pt-BR')} kg</div>
                                                    </div>
                                                    <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-2">
                                                        <div className="text-[9px] font-black uppercase text-emerald-600">Saída</div>
                                                        <div className="text-xs font-black text-emerald-800">{Math.round(totalOutDraft).toLocaleString('pt-BR')} kg</div>
                                                    </div>
                                                    <div className="bg-rose-50 border border-rose-200 rounded-xl p-2">
                                                        <div className="text-[9px] font-black uppercase text-rose-500">Sucata</div>
                                                        <div className="text-xs font-black text-rose-700">{Math.round(scrapKg)} kg ({scrapPct}%)</div>
                                                    </div>
                                                </div>
                                            </>
                                        ) : (
                                            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-600">
                                                Planilha finalizada — {card.quantityLabel || 'sem resumo detalhado'}.
                                                {draft?.notes && <div className="mt-1 italic">"{draft.notes}"</div>}
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* Resumo Etiqueta Merco / Baixa MSM com Reimpressão */}
                                {(stageId === 'etiqueta_merco' || stageId === 'baixar_estoque_msm') && (
                                    <div className="space-y-3">
                                        {stageId === 'etiqueta_merco' && Number(card.mercoWorkSeconds || 0) > 0 && (
                                            <div className="bg-orange-50 border border-orange-200 rounded-xl p-3 text-xs font-bold text-orange-900">
                                                ⏱️ Tempo cronometrado no Merco:{' '}
                                                <strong>{formatDurationMs(Number(card.mercoWorkSeconds) * 1000)}</strong>
                                            </div>
                                        )}
                                        <button
                                            type="button"
                                            onClick={handleReprintOpLabels}
                                            className="w-full py-2.5 px-4 rounded-xl bg-[#0F3F5C] hover:bg-[#145374] text-white font-black text-xs shadow-sm cursor-pointer"
                                        >
                                            🖨️ Abrir / Reimprimir Etiquetas desta OP
                                        </button>
                                    </div>
                                )}

                                {/* Registros desta etapa no histórico */}
                                <div className="space-y-2">
                                    <div className="text-[10px] font-black uppercase text-slate-400">
                                        Registro desta etapa:
                                    </div>
                                    {stageHistory.length === 0 ? (
                                        <div className="text-xs text-slate-500 bg-slate-50 p-3 rounded-xl border border-slate-200">
                                            Etapa concluída no fluxo da OP #{card.orderNumber}.
                                        </div>
                                    ) : (
                                        stageHistory.map((h, i) => (
                                            <div key={i} className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs space-y-0.5">
                                                <div className="flex items-center justify-between text-[11px]">
                                                    <strong className="text-slate-800">{h.by}</strong>
                                                    <span className="text-slate-400 font-semibold">
                                                        {new Date(h.at).toLocaleString('pt-BR', {
                                                            day: '2-digit',
                                                            month: '2-digit',
                                                            hour: '2-digit',
                                                            minute: '2-digit',
                                                        })}
                                                    </span>
                                                </div>
                                                {h.note && <div className="text-slate-600">{h.note}</div>}
                                            </div>
                                        ))
                                    )}
                                </div>
                            </div>

                            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end shrink-0">
                                <button
                                    type="button"
                                    onClick={() => setStageReviewModal(null)}
                                    className="px-4 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-black cursor-pointer"
                                >
                                    Fechar
                                </button>
                            </div>
                        </div>
                    </div>
                );
            })()}
        </div>
    );
};

export default AdminProcessKanban;
