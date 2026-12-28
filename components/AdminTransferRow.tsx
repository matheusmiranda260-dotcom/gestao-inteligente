import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabaseClient';
import type { StockItem, User } from '../types';
import type { AdminProcessPhase } from '../services/adminProcessService';
import {
    TransferControlStore,
    TransferItemLine,
    TransferMaterialCategory,
    TransferMotherOrder,
    TransferPartialTrip,
    TransferStageId,
    formatMotherCode,
    formatPartialCode,
    getDefaultTransferStore,
    loadTransferControlStore,
    printTransferRomaneio,
    saveTransferControlStore,
} from '../services/transferControlService';

interface AdminTransferRowProps {
    stock: StockItem[];
    users: User[];
    currentUser: User | null;
    activePhases: AdminProcessPhase[];
    gridColsStyle: React.CSSProperties;
    searchTerm: string;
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
    showNotification: (message: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

const PHASE_TO_TRANSFER_STAGE: Record<AdminProcessPhase, TransferStageId> = {
    abertura: 'abertura',
    producao: 'em_transporte',
    fechamento: 'fechamento',
    concluido: 'concluido',
};

const PHASE_CELL_BG: Record<AdminProcessPhase, string> = {
    abertura: 'bg-sky-50/45',
    producao: 'bg-violet-50/45',
    fechamento: 'bg-amber-50/50',
    concluido: 'bg-emerald-50/40',
};

const PHASE_CARD_ACCENT: Record<AdminProcessPhase, string> = {
    abertura: 'border-l-4 border-l-sky-500',
    producao: 'border-l-4 border-l-violet-500',
    fechamento: 'border-l-4 border-l-amber-500',
    concluido: 'border-l-4 border-l-emerald-500',
};

const normalizeMatCategory = (raw?: string): TransferMaterialCategory | null => {
    const s = String(raw || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (s.includes('CA-60') || s.includes('CA60')) return 'CA-60';
    if (s.includes('FIO MAQUINA')) return 'Fio Máquina';
    if (s.includes('TRELICA')) return 'Treliça';
    if (s.includes('MALHA')) return 'Malha';
    return null;
};

const AdminTransferRow: React.FC<AdminTransferRowProps> = ({
    stock,
    users,
    currentUser,
    activePhases,
    gridColsStyle,
    searchTerm,
    onDeductTransferStock,
    onRestoreTransferStock,
    showNotification,
}) => {
    const [store, setStore] = useState<TransferControlStore>(getDefaultTransferStore);
    const [queueIdxByPhase, setQueueIdxByPhase] = useState<Record<string, number>>({});

    // Modal: Nova Transferência Mãe
    const [isCreateOpen, setIsCreateOpen] = useState(false);
    const [destInput, setDestInput] = useState('');
    const [matFilter, setMatFilter] = useState<'Todos' | TransferMaterialCategory>('CA-60');
    const [lotSearch, setLotSearch] = useState('');
    const [selectedStockIds, setSelectedStockIds] = useState<Set<string>>(new Set());
    const [manualItems, setManualItems] = useState<TransferItemLine[]>([]);
    const [manualMat, setManualMat] = useState<TransferMaterialCategory>('Treliça');
    const [manualDesc, setManualDesc] = useState('');
    const [manualWeight, setManualWeight] = useState('');
    const [createNotes, setCreateNotes] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [passwordError, setPasswordError] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);

    // Modal Pós-Criação (Imprimir Mãe na hora)
    const [createdMotherModal, setCreatedMotherModal] = useState<TransferMotherOrder | null>(null);

    // Modal: Nova Viagem Parcial (TRF-001-01)
    const [tripModalOrder, setTripModalOrder] = useState<TransferMotherOrder | null>(null);
    const [tripDate, setTripDate] = useState(() => new Date().toISOString().slice(0, 10));
    const [tripTime, setTripTime] = useState(() =>
        new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    );
    const [tripTruck, setTripTruck] = useState('');
    const [tripDriver, setTripDriver] = useState('');
    const [tripInvoice, setTripInvoice] = useState('');
    const [tripNotes, setTripNotes] = useState('');
    const [tripSelectedItemIds, setTripSelectedItemIds] = useState<Set<string>>(new Set());

    // Modal: Detalhes / Histórico / Reimpressão
    const [detailOrder, setDetailOrder] = useState<TransferMotherOrder | null>(null);

    const userName = currentUser?.username || 'gestor';

    useEffect(() => {
        let mounted = true;
        loadTransferControlStore().then((loaded) => {
            if (mounted) setStore(loaded);
        });

        const channel = supabase
            .channel('admin-transfers-control-realtime')
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'pcp_shift_config', filter: 'id=eq.admin_transfers_control_v1' },
                async () => {
                    const fresh = await loadTransferControlStore();
                    if (mounted) setStore(fresh);
                }
            )
            .subscribe();

        return () => {
            mounted = false;
            supabase.removeChannel(channel);
        };
    }, []);

    const persistStore = async (next: TransferControlStore) => {
        setStore(next);
        await saveTransferControlStore(next);
    };

    const allOrders = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        return Object.values(store.orders)
            .filter((o) => !o.archived)
            .filter((o) => {
                if (!q) return true;
                const hay = `${o.code} ${o.destination} ${o.materialCategory} ${o.items.map((i) => i.lotNumber).join(' ')}`.toLowerCase();
                return hay.includes(q);
            })
            .sort((a, b) => b.sequenceNumber - a.sequenceNumber);
    }, [store.orders, searchTerm]);

    const activeCount = allOrders.filter((o) => o.stage !== 'concluido').length;
    const inTransitCount = allOrders.filter((o) => o.stage === 'em_transporte').length;

    // Lotes disponíveis na Gestão de Lotes para CA-60, Fio Máquina, Treliça e Malha
    const availableStockLots = useMemo(() => {
        const q = lotSearch.trim().toLowerCase();
        return stock
            .filter((s) => {
                if (!s || !s.internalLot) return false;
                const cat = normalizeMatCategory(s.materialType);
                if (!cat) return false;
                const st = String(s.status || '').toLowerCase();
                if (st.includes('consumido') || st.includes('transferido') || st.includes('sucata') || st.includes('finalizado')) {
                    return false;
                }
                const rem = Number(s.remainingQuantity ?? s.initialQuantity ?? s.weight ?? 0);
                if (rem <= 0) return false;
                if (matFilter !== 'Todos' && cat !== matFilter) return false;
                if (q) {
                    const hay = `${s.internalLot} ${s.bitola || ''} ${s.productCode || ''} ${s.description || ''} ${s.runNumber || ''}`.toLowerCase();
                    return hay.includes(q);
                }
                return true;
            })
            .slice(0, 120);
    }, [stock, matFilter, lotSearch]);

    const selectedStockItemsList = useMemo(
        () => stock.filter((s) => selectedStockIds.has(s.id)),
        [stock, selectedStockIds]
    );

    const previewTotalItemsCount = selectedStockItemsList.length + manualItems.length;
    const previewTotalWeightKg =
        selectedStockItemsList.reduce(
            (sum, s) => sum + Number(s.remainingQuantity ?? s.initialQuantity ?? s.weight ?? 0),
            0
        ) + manualItems.reduce((sum, m) => sum + Number(m.weightKg || 0), 0);

    const handleAddManualItem = () => {
        if (!manualDesc.trim() || !manualWeight || Number(manualWeight) <= 0) {
            showNotification('Informe a descrição/modelo e o peso (kg) do item.', 'warning');
            return;
        }
        const item: TransferItemLine = {
            id: `manual:${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            lotNumber: `${manualMat.slice(0, 3).toUpperCase()}-${manualItems.length + 1}`,
            materialType: manualMat,
            bitolaOrModel: manualDesc.trim(),
            weightKg: Number(manualWeight),
        };
        setManualItems((prev) => [...prev, item]);
        setManualDesc('');
        setManualWeight('');
    };

    const handleCreateTransferMother = async (e: React.FormEvent) => {
        e.preventDefault();
        setPasswordError('');

        if (!destInput.trim()) {
            showNotification('Informe o destino / filial da transferência.', 'warning');
            return;
        }
        if (previewTotalItemsCount === 0) {
            showNotification('Selecione pelo menos 1 lote ou adicione 1 item para transferir.', 'warning');
            return;
        }

        // Valida senha do usuário para confirmar a baixa imediata no estoque
        const matchedUser =
            users.find((u) => u.id === currentUser?.id) ||
            users.find((u) => u.username?.toLowerCase() === currentUser?.username?.toLowerCase()) ||
            currentUser;
        const expectedPassword = matchedUser?.password || currentUser?.password || '';
        if (!confirmPassword.trim()) {
            setPasswordError('Digite sua senha de usuário para confirmar a baixa imediata no estoque.');
            return;
        }
        if (expectedPassword && confirmPassword !== expectedPassword) {
            setPasswordError('Senha incorreta! Digite a mesma senha do seu login.');
            return;
        }

        setIsSubmitting(true);
        try {
            const seq = store.nextSequence || 1;
            const code = formatMotherCode(seq);
            const nowIso = new Date().toISOString();

            const stockLines: TransferItemLine[] = selectedStockItemsList.map((s) => ({
                id: s.id,
                stockItemId: s.id,
                lotNumber: s.internalLot,
                materialType: normalizeMatCategory(s.materialType) || 'CA-60',
                bitolaOrModel: s.description || `${s.materialType} ${s.bitola || ''}`.trim(),
                productCode: s.productCode,
                weightKg: Number(s.remainingQuantity ?? s.initialQuantity ?? s.weight ?? 0),
                runNumber: s.runNumber,
            }));

            const allLines = [...stockLines, ...manualItems];
            const uniqueMats = Array.from(new Set(allLines.map((i) => i.materialType)));
            const category: TransferMaterialCategory | 'Misto' =
                uniqueMats.length === 1 ? uniqueMats[0] : 'Misto';

            // 1. Baixa imediata na Gestão de Lotes
            const stockIdsToDeduct = stockLines.map((l) => l.stockItemId!).filter(Boolean);
            if (stockIdsToDeduct.length > 0 && onDeductTransferStock) {
                await onDeductTransferStock({
                    transferCode: code,
                    destination: destInput.trim(),
                    stockItemIds: stockIdsToDeduct,
                    performedBy: userName,
                });
            }

            // 2. Cria a Transferência Mãe no Processos ADM
            const newOrder: TransferMotherOrder = {
                id: `trf:${Date.now()}`,
                code,
                sequenceNumber: seq,
                destination: destInput.trim(),
                materialCategory: category,
                notes: createNotes.trim() || undefined,
                items: allLines,
                totalWeightKg: previewTotalWeightKg,
                trips: [],
                stage: 'abertura',
                stageEnteredAt: nowIso,
                createdAt: nowIso,
                createdBy: userName,
                stockDeducted: stockIdsToDeduct.length > 0,
                history: [
                    {
                        at: nowIso,
                        by: userName,
                        action: `Transferência Mãe ${code} criada`,
                        note: `Destino: ${destInput.trim()} • ${allLines.length} lote(s) • ${Math.round(previewTotalWeightKg).toLocaleString('pt-BR')} kg (estoque baixado com senha)`,
                    },
                ],
            };

            const nextStore: TransferControlStore = {
                nextSequence: seq + 1,
                orders: {
                    ...store.orders,
                    [newOrder.id]: newOrder,
                },
            };
            await persistStore(nextStore);

            // Reset modal e abre confirmação para imprimir Mãe
            setIsCreateOpen(false);
            setDestInput('');
            setSelectedStockIds(new Set());
            setManualItems([]);
            setCreateNotes('');
            setConfirmPassword('');
            setCreatedMotherModal(newOrder);
            showNotification(
                `✅ Transferência ${code} criada e ${stockIdsToDeduct.length} lote(s) baixado(s) do estoque!`,
                'success'
            );
        } catch (err) {
            console.error('Erro ao criar transferência:', err);
            showNotification('Erro ao criar transferência. Tente novamente.', 'error');
        } finally {
            setIsSubmitting(false);
        }
    };

    const openPartialTripModal = (order: TransferMotherOrder) => {
        const remaining = order.items.filter((i) => !i.shippedInTripCode);
        setTripModalOrder(order);
        setTripDate(new Date().toISOString().slice(0, 10));
        setTripTime(new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
        setTripTruck('');
        setTripDriver('');
        setTripInvoice('');
        setTripNotes('');
        setTripSelectedItemIds(new Set(remaining.length === 1 ? [remaining[0].id] : []));
    };

    const handleSavePartialTrip = async (andPrint: boolean) => {
        if (!tripModalOrder) return;
        if (tripSelectedItemIds.size === 0) {
            showNotification('Marque pelo menos 1 lote carregado nesta viagem.', 'warning');
            return;
        }

        const nextTripNum = (tripModalOrder.trips?.length || 0) + 1;
        const tripCode = formatPartialCode(tripModalOrder.code, nextTripNum);
        const nowIso = new Date().toISOString();
        const selectedIdsArr = Array.from(tripSelectedItemIds);

        const updatedItems = tripModalOrder.items.map((it) =>
            tripSelectedItemIds.has(it.id) ? { ...it, shippedInTripCode: tripCode } : it
        );

        const tripWeight = updatedItems
            .filter((it) => tripSelectedItemIds.has(it.id))
            .reduce((sum, it) => sum + Number(it.weightKg || 0), 0);

        const newTrip: TransferPartialTrip = {
            code: tripCode,
            tripNumber: nextTripNum,
            date: tripDate,
            time: tripTime,
            truckPlate: tripTruck.trim().toUpperCase(),
            driverName: tripDriver.trim(),
            invoiceNumber: tripInvoice.trim() || undefined,
            notes: tripNotes.trim() || undefined,
            itemIds: selectedIdsArr,
            totalWeightKg: tripWeight,
            createdAt: nowIso,
            createdBy: userName,
        };

        const allShippedNow = updatedItems.every((it) => Boolean(it.shippedInTripCode));
        const nextStage: TransferStageId = allShippedNow ? 'fechamento' : 'em_transporte';

        const updatedOrder: TransferMotherOrder = {
            ...tripModalOrder,
            items: updatedItems,
            trips: [...(tripModalOrder.trips || []), newTrip],
            stage: nextStage,
            stageEnteredAt: nowIso,
            history: [
                ...tripModalOrder.history,
                {
                    at: nowIso,
                    by: userName,
                    action: `Viagem Parcial ${tripCode} registrada`,
                    note: `${selectedIdsArr.length} lote(s) (${Math.round(tripWeight).toLocaleString('pt-BR')} kg) • Caminhão: ${newTrip.truckPlate || '-'} • Motorista: ${newTrip.driverName || '-'}${allShippedNow ? ' — 100% CARREGADO!' : ''}`,
                },
            ],
        };

        await persistStore({
            ...store,
            orders: {
                ...store.orders,
                [updatedOrder.id]: updatedOrder,
            },
        });

        setTripModalOrder(null);
        showNotification(
            allShippedNow
                ? `🎉 Viagem ${tripCode} registrada! Transferência ${updatedOrder.code} 100% carregada → Fechamento ADM.`
                : `🚛 Viagem ${tripCode} registrada (${selectedIdsArr.length} lote(s))!`,
            'success'
        );

        if (andPrint) {
            printTransferRomaneio(updatedOrder, newTrip);
        }
    };

    const handleFinalizeTransferOrder = async (order: TransferMotherOrder) => {
        const nowIso = new Date().toISOString();
        const updated: TransferMotherOrder = {
            ...order,
            stage: 'concluido',
            stageEnteredAt: nowIso,
            history: [
                ...order.history,
                {
                    at: nowIso,
                    by: userName,
                    action: `Transferência ${order.code} arquivada e zerada`,
                },
            ],
        };
        await persistStore({
            ...store,
            orders: {
                ...store.orders,
                [updated.id]: updated,
            },
        });
        if (detailOrder?.id === order.id) setDetailOrder(updated);
        showNotification(`✅ Transferência ${order.code} concluída e arquivada!`, 'success');
    };

    const handleCancelTransferOrder = async (order: TransferMotherOrder) => {
        const hasTrips = order.trips.length > 0;
        const msg = hasTrips
            ? `⚠️ Cancelar a Transferência ${order.code} (já possui ${order.trips.length} viagem(ns))?\nOs lotes baixados serão ESTORNADOS para Disponível na Gestão de Lotes.`
            : `Cancelar a Transferência ${order.code} e estornar os lotes para Disponível na Gestão de Lotes?`;
        if (!window.confirm(msg)) return;

        const stockIds = order.items.map((i) => i.stockItemId).filter(Boolean) as string[];
        if (stockIds.length > 0 && onRestoreTransferStock) {
            await onRestoreTransferStock({
                transferCode: order.code,
                stockItemIds: stockIds,
                performedBy: userName,
            });
        }

        const nextOrders = { ...store.orders };
        delete nextOrders[order.id];
        await persistStore({ ...store, orders: nextOrders });
        setDetailOrder(null);
        showNotification(`Transferência ${order.code} cancelada e lotes restaurados ao estoque.`, 'info');
    };

    return (
        <>
            {/* Linha Fixa: 🚛 TRANSFERÊNCIAS alinhada com as 4 colunas do Processos ADM */}
            <div className="grid items-stretch" style={gridColsStyle}>
                {/* Bloco Colorido Fixo à Esquerda */}
                <div className="bg-gradient-to-br from-teal-700 via-emerald-700 to-cyan-800 text-white p-2 flex flex-col justify-between gap-1 border-r border-slate-200">
                    <div className="flex items-start justify-between gap-1">
                        <div className="min-w-0">
                            <div className="text-xs font-black tracking-tight uppercase leading-tight">
                                TRANSFERÊNCIAS
                            </div>
                            <div className="text-[9.5px] font-semibold text-white/90 mt-0.5">
                                {activeCount} {activeCount === 1 ? 'ativa' : 'ativas'} •{' '}
                                {inTransitCount > 0 ? 'Em Trânsito' : activeCount > 0 ? 'Separando' : 'Livre'}
                            </div>
                        </div>
                        <span className="text-sm opacity-90 shrink-0">🚛</span>
                    </div>
                    <button
                        type="button"
                        onClick={() => {
                            setConfirmPassword('');
                            setPasswordError('');
                            setIsCreateOpen(true);
                        }}
                        className="w-full py-0.5 px-1.5 rounded bg-white/15 hover:bg-white/25 border border-white/25 text-white text-[9px] font-black uppercase tracking-wide transition cursor-pointer text-center"
                    >
                        + Nova Transf.
                    </button>
                </div>

                {/* Células das 4 Fases */}
                {activePhases.map((phase) => {
                    const targetStage = PHASE_TO_TRANSFER_STAGE[phase];
                    const cellOrders = allOrders.filter((o) => o.stage === targetStage);
                    const totalInCell = cellOrders.length;
                    const rawIdx = queueIdxByPhase[phase] || 0;
                    const safeIdx = totalInCell > 0 ? Math.min(rawIdx, totalInCell - 1) : 0;
                    const order = cellOrders[safeIdx];

                    if (!order) {
                        return (
                            <div
                                key={phase}
                                className={`${PHASE_CELL_BG[phase]} p-1.5 border-r border-slate-200/80 flex items-center justify-center min-h-[82px]`}
                            >
                                <span className="text-[10px] font-semibold text-slate-300 select-none">
                                    — {phase === 'abertura' ? 'Sem transferência' : phase === 'producao' ? 'Sem transporte parcial' : phase === 'fechamento' ? 'Sem fechamento' : 'Nenhuma zerada'} —
                                </span>
                            </div>
                        );
                    }

                    const shippedCount = order.items.filter((i) => Boolean(i.shippedInTripCode)).length;
                    const totalItems = order.items.length;
                    const remainingCount = totalItems - shippedCount;
                    const pct = totalItems > 0 ? Math.round((shippedCount / totalItems) * 100) : 0;
                    const nextTripCode = formatPartialCode(order.code, (order.trips?.length || 0) + 1);

                    return (
                        <div
                            key={phase}
                            className={`${PHASE_CELL_BG[phase]} p-1.5 border-r border-slate-200/80 flex flex-col justify-between gap-1 min-h-[82px]`}
                        >
                            <div
                                className={`bg-white rounded-lg border border-slate-200 ${PHASE_CARD_ACCENT[phase]} p-2 shadow-sm hover:shadow transition flex flex-col justify-between gap-1 flex-1`}
                            >
                                <div>
                                    {/* Topo: Código Mãe + Categoria */}
                                    <div className="flex items-center justify-between gap-1 mb-0.5">
                                        <span className="px-1.5 py-0.5 rounded bg-teal-100 text-teal-900 text-[9px] font-black uppercase">
                                            🚛 {order.code} • {order.materialCategory}
                                        </span>
                                        <span className="text-[9px] font-black text-slate-500 shrink-0">
                                            {order.trips.length} {order.trips.length === 1 ? 'viagem' : 'viagens'}
                                        </span>
                                    </div>

                                    {/* Destino + Peso Total */}
                                    <button
                                        type="button"
                                        onClick={() => setDetailOrder(order)}
                                        className="w-full text-left group cursor-pointer"
                                    >
                                        <div className="flex items-center justify-between gap-1">
                                            <span className="text-xs font-black text-slate-900 group-hover:text-teal-700 truncate">
                                                {order.destination}
                                            </span>
                                            <span className="text-[10px] font-extrabold text-slate-600 shrink-0">
                                                {Math.round(order.totalWeightKg).toLocaleString('pt-BR')} kg
                                            </span>
                                        </div>
                                        <div className="mt-1 space-y-0.5">
                                            <div className="flex items-center justify-between text-[9.5px] font-bold text-slate-600">
                                                <span>
                                                    Carregado: <strong>{shippedCount}/{totalItems}</strong> lotes
                                                </span>
                                                <span className={remainingCount === 0 ? 'text-emerald-700 font-black' : 'text-amber-700 font-black'}>
                                                    {remainingCount === 0 ? '100% Zerada' : `Faltam ${remainingCount}`}
                                                </span>
                                            </div>
                                            <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                                <div
                                                    className={`h-full rounded-full transition-all ${
                                                        pct === 100 ? 'bg-emerald-500' : 'bg-teal-600'
                                                    }`}
                                                    style={{ width: `${pct}%` }}
                                                />
                                            </div>
                                        </div>
                                    </button>
                                </div>

                                {/* Botões de Ação */}
                                <div className="flex items-center gap-1 pt-1 border-t border-slate-100">
                                    <button
                                        type="button"
                                        onClick={() => setDetailOrder(order)}
                                        className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 text-[10px] font-bold cursor-pointer"
                                        title="Ver lotes, viagens parciais e histórico"
                                    >
                                        📜
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => printTransferRomaneio(order)}
                                        className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold cursor-pointer"
                                        title={`Imprimir Ordem Mãe ${order.code}`}
                                    >
                                        🖨️
                                    </button>

                                    {(order.stage === 'abertura' || order.stage === 'em_transporte') && remainingCount > 0 ? (
                                        <button
                                            type="button"
                                            onClick={() => openPartialTripModal(order)}
                                            className="flex-1 px-2 py-1 rounded-md bg-teal-600 hover:bg-teal-500 text-white text-[10px] font-black shadow-sm transition cursor-pointer truncate animate-pulse"
                                            title={`Registrar viagem parcial ${nextTripCode}`}
                                        >
                                            🚛 Viagem {nextTripCode.replace('TRF-', '')} ›
                                        </button>
                                    ) : order.stage === 'fechamento' ? (
                                        <button
                                            type="button"
                                            onClick={() => handleFinalizeTransferOrder(order)}
                                            className="flex-1 px-2 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black shadow-sm transition cursor-pointer truncate"
                                        >
                                            ✅ Arquivar / Zerar ›
                                        </button>
                                    ) : (
                                        <span className="flex-1 text-center text-[10px] font-black text-emerald-700 bg-emerald-50 py-0.5 rounded-md">
                                            ✅ Zerada
                                        </span>
                                    )}
                                </div>
                            </div>

                            {totalInCell > 1 && (
                                <div className="flex items-center justify-between gap-1 bg-slate-900 text-white rounded-lg px-2 py-0.5 text-[9.5px] font-black">
                                    <span>
                                        📚 Fila: +{totalInCell - 1} ({safeIdx + 1}/{totalInCell})
                                    </span>
                                    <div className="flex items-center gap-0.5">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setQueueIdxByPhase((prev) => ({
                                                    ...prev,
                                                    [phase]: (safeIdx - 1 + totalInCell) % totalInCell,
                                                }))
                                            }
                                            className="px-1.5 py-0.5 rounded bg-white/15 hover:bg-white/30 cursor-pointer"
                                        >
                                            ◀
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setQueueIdxByPhase((prev) => ({
                                                    ...prev,
                                                    [phase]: (safeIdx + 1) % totalInCell,
                                                }))
                                            }
                                            className="px-1.5 py-0.5 rounded bg-white/15 hover:bg-white/30 cursor-pointer"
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

            {/* MODAL 1: CRIAR NOVA TRANSFERÊNCIA MÃE (TRF-XXX) + BAIXA IMEDIATA COM SENHA */}
            {isCreateOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-slate-200">
                        <div className="bg-gradient-to-r from-teal-700 to-emerald-700 text-white px-5 py-4 flex items-center justify-between shrink-0">
                            <div>
                                <div className="text-[10px] font-black uppercase tracking-wider text-teal-100">
                                    Ordem de Transferência (Mãe) • Próximo Código: {formatMotherCode(store.nextSequence)}
                                </div>
                                <h2 className="text-lg font-black !text-white">
                                    🚛 Nova Transferência de Material
                                </h2>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsCreateOpen(false)}
                                className="text-white/80 hover:text-white text-2xl font-black px-2 cursor-pointer"
                            >
                                ×
                            </button>
                        </div>

                        <form onSubmit={handleCreateTransferMother} className="p-5 overflow-y-auto space-y-4 flex-1">
                            {/* Alerta obrigatório de baixa imediata */}
                            <div className="bg-rose-50 border-2 border-rose-300 rounded-xl p-3 text-xs text-rose-950 flex items-start gap-2.5">
                                <span className="text-lg shrink-0">⚠️</span>
                                <div>
                                    <div className="font-black uppercase">
                                        ATENÇÃO: Baixa Imediata no Estoque na Criação!
                                    </div>
                                    <p className="mt-0.5 font-semibold text-rose-900/90">
                                        Ao confirmar esta transferência (<strong>{formatMotherCode(store.nextSequence)}</strong>), todos os lotes selecionados abaixo serão <strong>baixados imediatamente da Gestão de Lotes</strong> (status: Transferido). Depois você controla o carregamento parcial por viagem ({formatMotherCode(store.nextSequence)}-01, -02...) até zerar!
                                    </p>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-[11px] font-black uppercase text-slate-600 mb-1">
                                        Destino / Filial / Cliente *
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={destInput}
                                        onChange={(e) => setDestInput(e.target.value)}
                                        placeholder="Ex: Filial Sorocaba / Obra Centro / Galpão 2"
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-teal-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-black uppercase text-slate-600 mb-1">
                                        Observação (Opcional)
                                    </label>
                                    <input
                                        type="text"
                                        value={createNotes}
                                        onChange={(e) => setCreateNotes(e.target.value)}
                                        placeholder="Ex: Entregar em 2 caminhões..."
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-teal-500"
                                    />
                                </div>
                            </div>

                            {/* Seletor de Lotes do Estoque (CA-60, Fio Máquina, Treliça, Malha) */}
                            <div className="border border-slate-200 rounded-xl overflow-hidden">
                                <div className="bg-slate-100 p-2.5 flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-1">
                                        {(['CA-60', 'Fio Máquina', 'Treliça', 'Malha', 'Todos'] as const).map((m) => (
                                            <button
                                                key={m}
                                                type="button"
                                                onClick={() => setMatFilter(m)}
                                                className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition cursor-pointer ${
                                                    matFilter === m
                                                        ? 'bg-teal-700 text-white'
                                                        : 'bg-white text-slate-600 hover:bg-slate-200'
                                                }`}
                                            >
                                                {m}
                                            </button>
                                        ))}
                                    </div>
                                    <input
                                        type="text"
                                        value={lotSearch}
                                        onChange={(e) => setLotSearch(e.target.value)}
                                        placeholder="Buscar lote, bitola ou cód..."
                                        className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-semibold bg-white w-full sm:w-48"
                                    />
                                </div>

                                <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 bg-white">
                                    {availableStockLots.length === 0 ? (
                                        <div className="p-4 text-center text-xs font-semibold text-slate-400">
                                            Nenhum lote disponível em estoque para este filtro. (Você pode adicionar itens manuais abaixo para Treliça/Malha!)
                                        </div>
                                    ) : (
                                        availableStockLots.map((s) => {
                                            const checked = selectedStockIds.has(s.id);
                                            const w = Number(s.remainingQuantity ?? s.initialQuantity ?? s.weight ?? 0);
                                            return (
                                                <label
                                                    key={s.id}
                                                    className={`flex items-center justify-between gap-2 px-3 py-2 text-xs cursor-pointer transition ${
                                                        checked ? 'bg-teal-50' : 'hover:bg-slate-50'
                                                    }`}
                                                >
                                                    <div className="flex items-center gap-2.5 min-w-0">
                                                        <input
                                                            type="checkbox"
                                                            checked={checked}
                                                            onChange={() => {
                                                                setSelectedStockIds((prev) => {
                                                                    const next = new Set(prev);
                                                                    if (next.has(s.id)) next.delete(s.id);
                                                                    else next.add(s.id);
                                                                    return next;
                                                                });
                                                            }}
                                                            className="w-4 h-4 accent-teal-600"
                                                        />
                                                        <div className="min-w-0">
                                                            <div className="font-black text-slate-800 truncate">
                                                                Lote {s.internalLot}{' '}
                                                                <span className="px-1.5 py-0.2 rounded bg-slate-200 text-slate-700 text-[10px] font-bold">
                                                                    {s.materialType} {s.bitola || ''}
                                                                </span>
                                                                {s.productCode && (
                                                                    <span className="ml-1 text-[10px] text-teal-700 font-black">
                                                                        Cód {s.productCode}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            {s.description && (
                                                                <div className="text-[10px] text-slate-500 truncate">
                                                                    {s.description}
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <span className="font-black text-slate-800 shrink-0">
                                                        {Math.round(w).toLocaleString('pt-BR')} kg
                                                    </span>
                                                </label>
                                            );
                                        })
                                    )}
                                </div>

                                {/* Adicionar item avulso (ex.: Treliça ou Malha sem lote individual) */}
                                <div className="bg-slate-50 border-t border-slate-200 p-2.5 space-y-2">
                                    <div className="text-[10px] font-black uppercase text-slate-500">
                                        + Adicionar Item Avulso (ex.: Pacotes de Treliça / Malha):
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <select
                                            value={manualMat}
                                            onChange={(e) => setManualMat(e.target.value as TransferMaterialCategory)}
                                            className="px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-bold bg-white"
                                        >
                                            <option value="Treliça">Treliça</option>
                                            <option value="Malha">Malha</option>
                                            <option value="CA-60">CA-60</option>
                                            <option value="Fio Máquina">Fio Máquina</option>
                                        </select>
                                        <input
                                            type="text"
                                            value={manualDesc}
                                            onChange={(e) => setManualDesc(e.target.value)}
                                            placeholder="Ex: ET12 LEVE 12m (200 pçs) / Malha Q61..."
                                            className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold bg-white"
                                        />
                                        <input
                                            type="number"
                                            value={manualWeight}
                                            onChange={(e) => setManualWeight(e.target.value)}
                                            placeholder="Peso (kg)"
                                            className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold bg-white"
                                        />
                                        <button
                                            type="button"
                                            onClick={handleAddManualItem}
                                            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-black cursor-pointer"
                                        >
                                            + Add
                                        </button>
                                    </div>
                                    {manualItems.length > 0 && (
                                        <div className="flex flex-wrap gap-1.5 pt-1">
                                            {manualItems.map((m) => (
                                                <span
                                                    key={m.id}
                                                    className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-900 text-[11px] font-bold"
                                                >
                                                    {m.materialType}: {m.bitolaOrModel} ({Math.round(m.weightKg)} kg)
                                                    <button
                                                        type="button"
                                                        onClick={() => setManualItems((prev) => prev.filter((x) => x.id !== m.id))}
                                                        className="text-rose-600 font-black cursor-pointer"
                                                    >
                                                        ×
                                                    </button>
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Resumo Selecionado + Senha */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center bg-teal-50/70 border border-teal-200 rounded-xl p-3">
                                <div>
                                    <div className="text-[10px] font-black uppercase text-teal-800">
                                        Resumo da Transferência {formatMotherCode(store.nextSequence)}
                                    </div>
                                    <div className="text-sm font-black text-teal-950 mt-0.5">
                                        {previewTotalItemsCount} {previewTotalItemsCount === 1 ? 'lote/item' : 'lotes/itens'} •{' '}
                                        {Math.round(previewTotalWeightKg).toLocaleString('pt-BR')} kg
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-700 mb-1">
                                        🔐 Senha do usuário ({userName}) p/ baixar estoque *
                                    </label>
                                    <input
                                        type="password"
                                        required
                                        value={confirmPassword}
                                        onChange={(e) => {
                                            setConfirmPassword(e.target.value);
                                            if (passwordError) setPasswordError('');
                                        }}
                                        placeholder="Digite sua senha de login..."
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                                    />
                                    {passwordError && (
                                        <div className="text-[11px] font-black text-rose-600 mt-1">❌ {passwordError}</div>
                                    )}
                                </div>
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-1">
                                <button
                                    type="button"
                                    disabled={isSubmitting}
                                    onClick={() => setIsCreateOpen(false)}
                                    className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-black cursor-pointer"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSubmitting || previewTotalItemsCount === 0}
                                    className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-black shadow-md cursor-pointer"
                                >
                                    {isSubmitting
                                        ? 'Criando e baixando estoque...'
                                        : `✅ Criar ${formatMotherCode(store.nextSequence)} e Baixar Estoque ›`}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* MODAL PÓS-CRIAÇÃO: IMPRIMIR ORDEM MÃE NA HORA */}
            {createdMotherModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200">
                        <div className="bg-gradient-to-r from-emerald-600 to-teal-600 text-white px-5 py-4">
                            <div className="text-[10px] font-black uppercase tracking-wider text-emerald-100">
                                Estoque Baixado com Sucesso
                            </div>
                            <h2 className="text-lg font-black !text-white mt-0.5">
                                ✅ Transferência {createdMotherModal.code} Criada!
                            </h2>
                        </div>
                        <div className="p-5 space-y-4">
                            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-xs space-y-1">
                                <div className="font-black text-emerald-950">
                                    Destino: {createdMotherModal.destination}
                                </div>
                                <div className="font-semibold text-emerald-800">
                                    {createdMotherModal.items.length} lote(s) •{' '}
                                    {Math.round(createdMotherModal.totalWeightKg).toLocaleString('pt-BR')} kg
                                </div>
                            </div>
                            <div className="flex flex-col gap-2">
                                <button
                                    type="button"
                                    onClick={() => {
                                        printTransferRomaneio(createdMotherModal);
                                        setCreatedMotherModal(null);
                                    }}
                                    className="w-full py-2.5 px-4 rounded-xl bg-[#0F3F5C] hover:bg-[#145374] text-white font-black text-xs shadow-md cursor-pointer"
                                >
                                    🖨️ Imprimir Ordem de Transferência ({createdMotherModal.code})
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        const ord = createdMotherModal;
                                        setCreatedMotherModal(null);
                                        openPartialTripModal(ord);
                                    }}
                                    className="w-full py-2.5 px-4 rounded-xl bg-teal-100 hover:bg-teal-200 border border-teal-300 text-teal-950 font-black text-xs cursor-pointer"
                                >
                                    🚛 Já Lançar 1ª Viagem ({formatPartialCode(createdMotherModal.code, 1)}) ›
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setCreatedMotherModal(null)}
                                    className="w-full py-2 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold text-xs cursor-pointer"
                                >
                                    Voltar para Processos ADM
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL 2: REGISTRAR VIAGEM PARCIAL (TRF-001-01, -02...) */}
            {tripModalOrder && (() => {
                const nextTripNum = (tripModalOrder.trips?.length || 0) + 1;
                const tripCode = formatPartialCode(tripModalOrder.code, nextTripNum);
                const remainingItems = tripModalOrder.items.filter((i) => !i.shippedInTripCode);
                const selectedWeight = remainingItems
                    .filter((i) => tripSelectedItemIds.has(i.id))
                    .reduce((sum, i) => sum + Number(i.weightKg || 0), 0);

                return (
                    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
                        <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200">
                            <div className="bg-gradient-to-r from-teal-700 to-sky-700 text-white px-5 py-4 flex items-center justify-between shrink-0">
                                <div>
                                    <div className="text-[10px] font-black uppercase tracking-wider text-cyan-200">
                                        Transporte Parcial • Mãe {tripModalOrder.code} → {tripModalOrder.destination}
                                    </div>
                                    <h2 className="text-lg font-black !text-white">
                                        🚛 Viagem {tripCode} ({remainingItems.length} lotes restantes)
                                    </h2>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setTripModalOrder(null)}
                                    className="text-white/80 hover:text-white text-2xl font-black px-2 cursor-pointer"
                                >
                                    ×
                                </button>
                            </div>

                            <div className="p-5 overflow-y-auto space-y-4 flex-1">
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                                    <div>
                                        <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Data *</label>
                                        <input
                                            type="date"
                                            value={tripDate}
                                            onChange={(e) => setTripDate(e.target.value)}
                                            className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs font-bold"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Hora</label>
                                        <input
                                            type="time"
                                            value={tripTime}
                                            onChange={(e) => setTripTime(e.target.value)}
                                            className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs font-bold"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Caminhão / Placa</label>
                                        <input
                                            type="text"
                                            value={tripTruck}
                                            onChange={(e) => setTripTruck(e.target.value)}
                                            placeholder="Ex: ABC-1D23"
                                            className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs font-bold uppercase"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Motorista</label>
                                        <input
                                            type="text"
                                            value={tripDriver}
                                            onChange={(e) => setTripDriver(e.target.value)}
                                            placeholder="Nome do motorista"
                                            className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold"
                                        />
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                    <div>
                                        <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">NF / Romaneio (Opcional)</label>
                                        <input
                                            type="text"
                                            value={tripInvoice}
                                            onChange={(e) => setTripInvoice(e.target.value)}
                                            placeholder="Nº Nota Fiscal"
                                            className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Observação</label>
                                        <input
                                            type="text"
                                            value={tripNotes}
                                            onChange={(e) => setTripNotes(e.target.value)}
                                            placeholder="Observação desta viagem..."
                                            className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold"
                                        />
                                    </div>
                                </div>

                                {/* Checkboxes dos lotes restantes */}
                                <div className="border border-slate-200 rounded-xl overflow-hidden">
                                    <div className="bg-slate-100 px-3 py-2 flex items-center justify-between text-[11px] font-black text-slate-700">
                                        <span>Marque os lotes carregados nesta viagem ({tripSelectedItemIds.size}/{remainingItems.length}):</span>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (tripSelectedItemIds.size === remainingItems.length) {
                                                    setTripSelectedItemIds(new Set());
                                                } else {
                                                    setTripSelectedItemIds(new Set(remainingItems.map((i) => i.id)));
                                                }
                                            }}
                                            className="text-teal-700 hover:underline cursor-pointer"
                                        >
                                            {tripSelectedItemIds.size === remainingItems.length ? 'Desmarcar todos' : '✓ Selecionar todos'}
                                        </button>
                                    </div>
                                    <div className="max-h-52 overflow-y-auto divide-y divide-slate-100">
                                        {remainingItems.map((it) => {
                                            const checked = tripSelectedItemIds.has(it.id);
                                            return (
                                                <label
                                                    key={it.id}
                                                    className={`flex items-center justify-between gap-2 px-3 py-2 text-xs cursor-pointer ${
                                                        checked ? 'bg-teal-50' : 'hover:bg-slate-50'
                                                    }`}
                                                >
                                                    <div className="flex items-center gap-2.5 min-w-0">
                                                        <input
                                                            type="checkbox"
                                                            checked={checked}
                                                            onChange={() => {
                                                                setTripSelectedItemIds((prev) => {
                                                                    const next = new Set(prev);
                                                                    if (next.has(it.id)) next.delete(it.id);
                                                                    else next.add(it.id);
                                                                    return next;
                                                                });
                                                            }}
                                                            className="w-4 h-4 accent-teal-600"
                                                        />
                                                        <div className="min-w-0">
                                                            <span className="font-black text-slate-900">Lote {it.lotNumber}</span>{' '}
                                                            <span className="text-slate-600 font-semibold">
                                                                • {it.materialType} — {it.bitolaOrModel}
                                                            </span>
                                                        </div>
                                                    </div>
                                                    <span className="font-black text-teal-800 shrink-0">
                                                        {Math.round(it.weightKg).toLocaleString('pt-BR')} kg
                                                    </span>
                                                </label>
                                            );
                                        })}
                                    </div>
                                </div>

                                <div className="bg-teal-50 border border-teal-200 rounded-xl p-3 flex items-center justify-between text-xs font-black text-teal-950">
                                    <span>Total desta viagem ({tripCode}):</span>
                                    <span>
                                        {tripSelectedItemIds.size} lote(s) • {Math.round(selectedWeight).toLocaleString('pt-BR')} kg
                                    </span>
                                </div>
                            </div>

                            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2 shrink-0">
                                <button
                                    type="button"
                                    onClick={() => setTripModalOrder(null)}
                                    className="px-3.5 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-bold cursor-pointer"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleSavePartialTrip(false)}
                                    className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-black cursor-pointer"
                                >
                                    💾 Salvar Viagem {tripCode}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleSavePartialTrip(true)}
                                    className="px-4 py-2 rounded-xl bg-[#0F3F5C] hover:bg-[#145374] text-white text-xs font-black shadow-sm cursor-pointer"
                                >
                                    🖨️ Salvar e Imprimir Parcial ({tripCode})
                                </button>
                            </div>
                        </div>
                    </div>
                );
            })()}

            {/* MODAL 3: DETALHES / VIAGENS / REIMPRESSÃO */}
            {detailOrder && (
                <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden border border-slate-200">
                        <div className="bg-[#0F3F5C] text-white px-5 py-4 flex items-center justify-between shrink-0">
                            <div>
                                <div className="text-[10px] font-black uppercase tracking-wider text-cyan-200">
                                    Controle de Transferência • {detailOrder.materialCategory}
                                </div>
                                <h2 className="text-lg font-black !text-white">
                                    🚛 {detailOrder.code} — {detailOrder.destination}
                                </h2>
                            </div>
                            <button
                                type="button"
                                onClick={() => setDetailOrder(null)}
                                className="text-white/80 hover:text-white text-2xl font-black px-2 cursor-pointer"
                            >
                                ×
                            </button>
                        </div>

                        <div className="p-5 overflow-y-auto space-y-4 flex-1">
                            {/* Botão imprimir Mãe */}
                            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl p-3">
                                <div className="text-xs font-bold text-slate-700">
                                    Total Mãe: <strong>{detailOrder.items.length} lotes</strong> •{' '}
                                    <strong>{Math.round(detailOrder.totalWeightKg).toLocaleString('pt-BR')} kg</strong>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => printTransferRomaneio(detailOrder)}
                                    className="px-3 py-1.5 rounded-lg bg-[#0F3F5C] hover:bg-[#145374] text-white text-xs font-black cursor-pointer"
                                >
                                    🖨️ Imprimir Ordem Mãe ({detailOrder.code})
                                </button>
                            </div>

                            {/* Viagens Parciais Registradas */}
                            <div className="space-y-2">
                                <div className="text-[11px] font-black uppercase text-slate-500">
                                    Viagens Parciais ({detailOrder.trips.length}):
                                </div>
                                {detailOrder.trips.length === 0 ? (
                                    <div className="text-xs text-slate-400 bg-slate-50 p-3 rounded-xl border border-dashed border-slate-200 text-center">
                                        Nenhuma viagem registrada ainda.
                                    </div>
                                ) : (
                                    detailOrder.trips.map((trip) => (
                                        <div
                                            key={trip.code}
                                            className="bg-teal-50/70 border border-teal-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2"
                                        >
                                            <div className="text-xs space-y-0.5">
                                                <div className="font-black text-teal-950">
                                                    🚛 {trip.code} — {trip.date.split('-').reverse().join('/')} às {trip.time}
                                                </div>
                                                <div className="text-[11px] font-semibold text-slate-600">
                                                    Caminhão: <strong>{trip.truckPlate || '-'}</strong> • Motorista:{' '}
                                                    <strong>{trip.driverName || '-'}</strong> •{' '}
                                                    <strong>{trip.itemIds.length} lote(s)</strong> (
                                                    {Math.round(trip.totalWeightKg).toLocaleString('pt-BR')} kg)
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => printTransferRomaneio(detailOrder, trip)}
                                                className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-teal-100 border border-teal-300 text-teal-900 text-[11px] font-black cursor-pointer"
                                            >
                                                🖨️ Imprimir Parcial
                                            </button>
                                        </div>
                                    ))
                                )}
                            </div>

                            {/* Lista de Lotes da Mãe */}
                            <div className="space-y-1.5">
                                <div className="text-[11px] font-black uppercase text-slate-500">
                                    Lotes da Transferência ({detailOrder.items.length}):
                                </div>
                                <div className="border border-slate-200 rounded-xl overflow-hidden max-h-48 overflow-y-auto">
                                    <table className="w-full text-xs">
                                        <thead className="bg-slate-100 text-[10px] uppercase text-slate-500">
                                            <tr>
                                                <th className="py-1.5 px-2 text-left">Lote</th>
                                                <th className="py-1.5 px-2 text-left">Material</th>
                                                <th className="py-1.5 px-2 text-right">Peso</th>
                                                <th className="py-1.5 px-2 text-center">Viagem</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                            {detailOrder.items.map((it) => (
                                                <tr key={it.id}>
                                                    <td className="py-1.5 px-2 font-black text-slate-800">{it.lotNumber}</td>
                                                    <td className="py-1.5 px-2 text-slate-600 truncate max-w-[200px]">
                                                        {it.materialType} • {it.bitolaOrModel}
                                                    </td>
                                                    <td className="py-1.5 px-2 text-right font-bold text-slate-800">
                                                        {Math.round(it.weightKg).toLocaleString('pt-BR')} kg
                                                    </td>
                                                    <td className="py-1.5 px-2 text-center">
                                                        {it.shippedInTripCode ? (
                                                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-black">
                                                                ✓ {it.shippedInTripCode}
                                                            </span>
                                                        ) : (
                                                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                                                Aguardando
                                                            </span>
                                                        )}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>

                        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
                            <button
                                type="button"
                                onClick={() => handleCancelTransferOrder(detailOrder)}
                                className="px-3 py-1.5 rounded-lg text-xs font-bold text-rose-600 hover:bg-rose-50 cursor-pointer"
                            >
                                🗑️ Cancelar e Estornar Estoque
                            </button>
                            <button
                                type="button"
                                onClick={() => setDetailOrder(null)}
                                className="px-4 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-black cursor-pointer"
                            >
                                Fechar
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
};

export default AdminTransferRow;
