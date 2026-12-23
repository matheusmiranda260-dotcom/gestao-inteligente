import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabaseClient';
import type { Page, ProductionOrderData, User } from '../types';
import {
    ADMIN_PROCESS_STAGES,
    AdminMachineSector,
    AdminProcessCard,
    AdminProcessPhase,
    AdminProcessStageId,
    AdminProcessStore,
    STAGE_INDEX_MAP,
    buildMergedKanbanCards,
    formatTimeWaiting,
    getDefaultAdminProcessStore,
    getNextStage,
    getPrevStage,
    loadAdminProcessStore,
    saveAdminProcessStore,
} from '../services/adminProcessService';

interface AdminProcessKanbanProps {
    productionOrders: ProductionOrderData[];
    currentUser: User | null;
    setPage: (page: Page) => void;
    showNotification: (message: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

const SECTOR_BADGE: Record<AdminMachineSector, string> = {
    Trefila: 'bg-sky-100 text-sky-800 border-sky-200',
    'Treliça': 'bg-indigo-100 text-indigo-800 border-indigo-200',
    Malha: 'bg-purple-100 text-purple-800 border-purple-200',
};

const PHASE_FILTERS: { id: 'all' | AdminProcessPhase; label: string }[] = [
    { id: 'all', label: '📋 Fluxo Completo (1–10)' },
    { id: 'abertura', label: '📩 Abertura OP (1–3)' },
    { id: 'producao', label: '⚙️ Em Produção (4)' },
    { id: 'fechamento', label: '📊 Fechamento ADM (5–9)' },
    { id: 'concluido', label: '✅ Concluídas (10)' },
];

const AdminProcessKanban: React.FC<AdminProcessKanbanProps> = ({
    productionOrders,
    currentUser,
    showNotification,
}) => {
    const [store, setStore] = useState<AdminProcessStore>(getDefaultAdminProcessStore);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);

    // Filters
    const [sectorFilter, setSectorFilter] = useState<'Todas' | AdminMachineSector>('Todas');
    const [phaseFilter, setPhaseFilter] = useState<'all' | AdminProcessPhase>('all');
    const [searchTerm, setSearchTerm] = useState('');

    // Modals
    const [isNewModalOpen, setIsNewModalOpen] = useState(false);
    const [newOpNumber, setNewOpNumber] = useState('');
    const [newSector, setNewSector] = useState<AdminMachineSector>('Malha');
    const [newMachineLabel, setNewMachineLabel] = useState('Malha 1');
    const [newProductLabel, setNewProductLabel] = useState('');
    const [newQuantityLabel, setNewQuantityLabel] = useState('');
    const [newNotes, setNewNotes] = useState('');

    const [detailCard, setDetailCard] = useState<AdminProcessCard | null>(null);
    const [detailNoteInput, setDetailNoteInput] = useState('');
    const [showCutoffConfig, setShowCutoffConfig] = useState(false);

    const userName = currentUser?.username || 'gestor';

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
                const hay = `${card.orderNumber} ${card.productLabel} ${card.machineLabel || ''} ${card.notes || ''}`.toLowerCase();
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
        const abertura = base.filter((c) => STAGE_INDEX_MAP[c.stage] <= 2).length;
        const producao = base.filter((c) => c.stage === 'em_producao').length;
        const fechamento = base.filter((c) => STAGE_INDEX_MAP[c.stage] >= 4 && STAGE_INDEX_MAP[c.stage] <= 8).length;
        const concluido = base.filter((c) => c.stage === 'concluido').length;
        return { abertura, producao, fechamento, concluido };
    }, [allCards, sectorFilter]);

    const handleMoveCard = async (card: AdminProcessCard, targetStage: AdminProcessStageId, note?: string) => {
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
        if (!confirm(`Remover a OP #${card.orderNumber} do quadro Processos ADM?`)) return;
        const nextStore: AdminProcessStore = {
            ...store,
            cards: {
                ...store.cards,
                [card.id]: { ...card, archived: true },
            },
        };
        await persistStore(nextStore);
        setDetailCard(null);
        showNotification(`OP #${card.orderNumber} removida do quadro.`, 'info');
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
        const now = new Date().toISOString();
        const id = `manual:${Date.now()}`;
        const newCard: AdminProcessCard = {
            id,
            orderNumber: newOpNumber.trim().replace(/^#/, ''),
            sector: newSector,
            machineLabel: newMachineLabel.trim() || newSector,
            productLabel: newProductLabel.trim() || `${newSector} (Aguardando cadastro)`,
            quantityLabel: newQuantityLabel.trim() || undefined,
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

        const nextStore: AdminProcessStore = {
            ...store,
            cards: {
                ...store.cards,
                [id]: newCard,
            },
        };
        await persistStore(nextStore);
        setIsNewModalOpen(false);
        setNewOpNumber('');
        setNewProductLabel('');
        setNewQuantityLabel('');
        setNewNotes('');
        showNotification(`OP #${newCard.orderNumber} adicionada em Recebimento OP (Samuel)!`, 'success');
    };

    const handleChangeSectorInModal = (sec: AdminMachineSector) => {
        setNewSector(sec);
        if (sec === 'Trefila') setNewMachineLabel('Trefila 1');
        else if (sec === 'Treliça') setNewMachineLabel('Treliça 1');
        else setNewMachineLabel('Malha 1');
    };

    const handleUpdateCutoffDate = async (newDate: string) => {
        if (!newDate) return;
        await persistStore({ ...store, cutoffDate: newDate });
        showNotification(`Data de início atualizada para ${newDate.split('-').reverse().join('/')}.`, 'info');
    };

    return (
        <div className="space-y-4 pb-8">
            {/* Header Banner */}
            <div className="bg-gradient-to-r from-[#0A2A3D] via-[#0F3F5C] to-[#145374] rounded-2xl p-4 sm:p-5 text-white shadow-lg">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div>
                        <div className="flex items-center gap-2">
                            <span className="px-2.5 py-0.5 rounded-full bg-cyan-400/20 border border-cyan-300/40 text-cyan-200 text-[10px] font-black uppercase tracking-wider">
                                Kanban Ponta a Ponta • Trefila • Treliça • Malha
                            </span>
                            {saving && (
                                <span className="text-[11px] font-bold text-amber-300 animate-pulse">
                                    Salvando...
                                </span>
                            )}
                        </div>
                        <h1 className="text-xl sm:text-2xl font-black tracking-tight mt-1 flex items-center gap-2">
                            <span>📋</span>
                            <span>Processos ADM — Ciclo Completo da OP</span>
                        </h1>
                        <p className="text-xs sm:text-sm text-sky-100/85 mt-0.5">
                            Recebimento (Samuel) → MSM → Máquina → Em Produção → Fechamento → Merco → PCP → Baixa MSM → Arquivo
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={() => setIsNewModalOpen(true)}
                            className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs sm:text-sm shadow-md flex items-center gap-2 transition cursor-pointer"
                        >
                            <span>➕</span>
                            <span>Receber Nova OP (Samuel)</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setShowCutoffConfig((v) => !v)}
                            className="px-3 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white font-bold text-xs flex items-center gap-1.5 transition cursor-pointer"
                            title="Definir a partir de qual data puxar OPs finalizadas automaticamente"
                        >
                            <span>📅</span>
                            <span>Desde {store.cutoffDate.split('-').reverse().join('/')}</span>
                        </button>
                    </div>
                </div>

                {showCutoffConfig && (
                    <div className="mt-3 pt-3 border-t border-white/15 flex flex-wrap items-center gap-3 text-xs">
                        <span className="text-sky-100 font-semibold">
                            Puxar OPs finalizadas automaticamente a partir de:
                        </span>
                        <input
                            type="date"
                            value={store.cutoffDate}
                            onChange={(e) => handleUpdateCutoffDate(e.target.value)}
                            className="px-2.5 py-1 rounded-lg bg-white text-slate-900 font-bold text-xs"
                        />
                        <span className="text-sky-200/80 text-[11px]">
                            (OPs em produção hoje e OPs cadastradas aqui sempre aparecem)
                        </span>
                    </div>
                )}

                {/* KPI Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-4">
                    <button
                        type="button"
                        onClick={() => setPhaseFilter(phaseFilter === 'abertura' ? 'all' : 'abertura')}
                        className={`rounded-xl p-3 text-left border transition cursor-pointer ${
                            phaseFilter === 'abertura'
                                ? 'bg-sky-500/35 border-sky-300 ring-2 ring-sky-300/60'
                                : 'bg-white/10 border-white/15 hover:bg-white/15'
                        }`}
                    >
                        <div className="text-[10px] font-black uppercase tracking-wider text-sky-200">
                            📩 Abertura (1–3)
                        </div>
                        <div className="text-2xl font-black mt-0.5">{kpis.abertura}</div>
                    </button>
                    <button
                        type="button"
                        onClick={() => setPhaseFilter(phaseFilter === 'producao' ? 'all' : 'producao')}
                        className={`rounded-xl p-3 text-left border transition cursor-pointer ${
                            phaseFilter === 'producao'
                                ? 'bg-violet-500/35 border-violet-300 ring-2 ring-violet-300/60'
                                : 'bg-white/10 border-white/15 hover:bg-white/15'
                        }`}
                    >
                        <div className="text-[10px] font-black uppercase tracking-wider text-violet-200">
                            ⚙️ Em Produção (4)
                        </div>
                        <div className="text-2xl font-black mt-0.5">{kpis.producao}</div>
                    </button>
                    <button
                        type="button"
                        onClick={() => setPhaseFilter(phaseFilter === 'fechamento' ? 'all' : 'fechamento')}
                        className={`rounded-xl p-3 text-left border transition cursor-pointer ${
                            phaseFilter === 'fechamento'
                                ? 'bg-amber-500/35 border-amber-300 ring-2 ring-amber-300/60'
                                : kpis.fechamento > 0
                                    ? 'bg-amber-500/20 border-amber-300/60 hover:bg-amber-500/30'
                                    : 'bg-white/10 border-white/15 hover:bg-white/15'
                        }`}
                    >
                        <div className="text-[10px] font-black uppercase tracking-wider text-amber-200">
                            📊 Fechamento ADM (5–9)
                        </div>
                        <div className="text-2xl font-black mt-0.5">{kpis.fechamento}</div>
                    </button>
                    <button
                        type="button"
                        onClick={() => setPhaseFilter(phaseFilter === 'concluido' ? 'all' : 'concluido')}
                        className={`rounded-xl p-3 text-left border transition cursor-pointer ${
                            phaseFilter === 'concluido'
                                ? 'bg-emerald-500/35 border-emerald-300 ring-2 ring-emerald-300/60'
                                : 'bg-white/10 border-white/15 hover:bg-white/15'
                        }`}
                    >
                        <div className="text-[10px] font-black uppercase tracking-wider text-emerald-200">
                            ✅ Zeradas (10)
                        </div>
                        <div className="text-2xl font-black mt-0.5">{kpis.concluido}</div>
                    </button>
                </div>
            </div>

            {/* Filter Bar */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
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

                    <input
                        type="text"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        placeholder="Buscar Nº OP ou produto..."
                        className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-sky-500 w-full sm:w-52"
                    />
                </div>
            </div>

            {/* Kanban Columns */}
            {loading ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500 font-bold text-sm">
                    Carregando quadro Processos ADM...
                </div>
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
                                                            <div className="text-xs font-semibold text-slate-600 line-clamp-2 mt-0.5">
                                                                {card.productLabel}
                                                            </div>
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
                                                                    onClick={() => handleMoveCard(card, nextStage)}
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
                    <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200">
                        <div className="bg-[#0F3F5C] text-white px-5 py-4 flex items-center justify-between">
                            <div>
                                <div className="text-[10px] font-black uppercase tracking-wider text-cyan-200">
                                    Etapa 1 • Abertura de OP
                                </div>
                                <h2 className="text-base font-black">📩 Recebimento de OP (Samuel)</h2>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsNewModalOpen(false)}
                                className="text-white/70 hover:text-white text-xl font-black px-2 cursor-pointer"
                            >
                                ×
                            </button>
                        </div>
                        <form onSubmit={handleCreateManualOp} className="p-5 space-y-3.5">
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
                                        <option value="Malha">Malha</option>
                                        <option value="Treliça">Treliça</option>
                                        <option value="Trefila">Trefila</option>
                                    </select>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-[11px] font-black uppercase text-slate-600 mb-1">
                                        Máquina
                                    </label>
                                    <input
                                        type="text"
                                        value={newMachineLabel}
                                        onChange={(e) => setNewMachineLabel(e.target.value)}
                                        placeholder="Ex: Malha 1 / Treliça 2"
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-sky-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-black uppercase text-slate-600 mb-1">
                                        Qtd / Peso
                                    </label>
                                    <input
                                        type="text"
                                        value={newQuantityLabel}
                                        onChange={(e) => setNewQuantityLabel(e.target.value)}
                                        placeholder="Ex: 600 pçs ou 5.000 kg"
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-sky-500"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-[11px] font-black uppercase text-slate-600 mb-1">
                                    Produto / Bitola / Modelo
                                </label>
                                <input
                                    type="text"
                                    value={newProductLabel}
                                    onChange={(e) => setNewProductLabel(e.target.value)}
                                    placeholder="Ex: Q61 15x15 3,40mm / ET12 12m / Bitola 4,20mm"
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

                            <p className="text-[11px] text-slate-500 bg-sky-50 border border-sky-200 rounded-xl p-2.5">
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
                                <h2 className="text-lg font-black mt-0.5">OP #{detailCard.orderNumber}</h2>
                                <p className="text-xs text-sky-100/90">{detailCard.productLabel}</p>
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
                            {/* Jump directly to any stage */}
                            <div>
                                <label className="block text-[11px] font-black uppercase text-slate-500 mb-1.5">
                                    Etapa Atual (clique para mover direto):
                                </label>
                                <div className="grid grid-cols-2 gap-1.5">
                                    {ADMIN_PROCESS_STAGES.map((st) => {
                                        const isCurrent = detailCard.stage === st.id;
                                        const isDone = STAGE_INDEX_MAP[detailCard.stage] > STAGE_INDEX_MAP[st.id];
                                        return (
                                            <button
                                                key={st.id}
                                                type="button"
                                                onClick={() => handleMoveCard(detailCard, st.id)}
                                                className={`px-2.5 py-2 rounded-xl text-left text-[11px] font-bold border transition flex items-center gap-1.5 cursor-pointer ${
                                                    isCurrent
                                                        ? `${st.headerBg} text-white border-transparent shadow-sm`
                                                        : isDone
                                                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                                                            : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                                                }`}
                                            >
                                                <span>{isDone ? '✓' : st.emoji}</span>
                                                <span className="truncate">
                                                    {st.order}. {st.shortLabel}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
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
                                🗑️ Remover do Quadro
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
        </div>
    );
};

export default AdminProcessKanban;
