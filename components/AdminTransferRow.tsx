import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabaseClient';
import { TransferTruckSvg } from './AdminLaneIcons';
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
    abertura: 'bg-slate-50/45',
    producao: 'bg-slate-50/25',
    fechamento: 'bg-orange-50/25',
    concluido: 'bg-emerald-50/35',
};

const PHASE_CARD_ACCENT: Record<AdminProcessPhase, string> = {
    abertura: 'border-l-4 border-l-[#0056D2]',
    producao: 'border-l-4 border-l-[#059669]',
    fechamento: 'border-l-4 border-l-[#EA580C]',
    concluido: 'border-l-4 border-l-[#15803D]',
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

    // Modal: Nova Transferência Mãe (Wizard Dinâmico Passo a Passo)
    const [isCreateOpen, setIsCreateOpen] = useState(false);
    const [wizardStep, setWizardStep] = useState<'sector' | 'material' | 'model' | 'lots' | 'ask_more' | 'confirm'>('sector');
    const [sectorChoice, setSectorChoice] = useState<'' | 'CA-50' | 'COLUNA' | 'OUTROS'>('');
    const [customSectorInput, setCustomSectorInput] = useState('');
    const [selectedMaterial, setSelectedMaterial] = useState<TransferMaterialCategory | null>(null);
    const [selectedModelKey, setSelectedModelKey] = useState<string | null>(null);
    const [modelSearch, setModelSearch] = useState('');
    const [lotSearch, setLotSearch] = useState('');
    const [selectedStockIds, setSelectedStockIds] = useState<Set<string>>(new Set());
    const [manualItems, setManualItems] = useState<TransferItemLine[]>([]);
    const [showManualAdder, setShowManualAdder] = useState(false);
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
    const [tripLotSearch, setTripLotSearch] = useState('');
    const [tripLotSort, setTripLotSort] = useState<'asc' | 'desc'>('asc');
    const [wizardLotSort, setWizardLotSort] = useState<'asc' | 'desc'>('asc');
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

    const resolvedDestination =
        sectorChoice === 'OUTROS' ? customSectorInput.trim() : sectorChoice;

    const openCreateWizard = () => {
        setWizardStep('sector');
        setSectorChoice('');
        setCustomSectorInput('');
        setSelectedMaterial(null);
        setSelectedModelKey(null);
        setModelSearch('');
        setLotSearch('');
        setSelectedStockIds(new Set());
        setManualItems([]);
        setShowManualAdder(false);
        setManualDesc('');
        setManualWeight('');
        setCreateNotes('');
        setConfirmPassword('');
        setPasswordError('');
        setIsCreateOpen(true);
    };

    // Todos os lotes disponíveis na Gestão de Lotes (CA-60, Fio Máquina, Treliça, Malha)
    const allAvailableLots = useMemo(() => {
        return stock.filter((s) => {
            if (!s || !s.internalLot) return false;
            const cat = normalizeMatCategory(s.materialType);
            if (!cat) return false;
            const st = String(s.status || '').toLowerCase();
            if (st.includes('consumido') || st.includes('transferido') || st.includes('sucata') || st.includes('finalizado')) {
                return false;
            }
            const rem = Number(s.remainingQuantity ?? s.initialQuantity ?? s.weight ?? 0);
            return rem > 0;
        });
    }, [stock]);

    const materialLotCounts = useMemo(() => {
        const counts: Record<TransferMaterialCategory, number> = {
            'Fio Máquina': 0,
            'CA-60': 0,
            'Treliça': 0,
            'Malha': 0,
        };
        allAvailableLots.forEach((s) => {
            const cat = normalizeMatCategory(s.materialType);
            if (cat) counts[cat] += 1;
        });
        return counts;
    }, [allAvailableLots]);

    // Agrupamento de modelos (Cód. + Descrição) para o material selecionado
    const modelsForSelectedMaterial = useMemo(() => {
        if (!selectedMaterial) return [];
        const map = new Map<
            string,
            {
                key: string;
                productCode: string;
                description: string;
                bitola: string;
                lots: StockItem[];
                totalWeight: number;
                selectedCount: number;
            }
        >();

        allAvailableLots.forEach((s) => {
            if (normalizeMatCategory(s.materialType) !== selectedMaterial) return;
            const code = String(s.productCode || '').trim();
            const desc = String(s.description || `${s.materialType} ${s.bitola || ''}`).trim();
            const bitola = String(s.bitola || '').trim();
            const key = `${code}||${desc}`;
            const cur = map.get(key) || {
                key,
                productCode: code,
                description: desc,
                bitola,
                lots: [],
                totalWeight: 0,
                selectedCount: 0,
            };
            cur.lots.push(s);
            cur.totalWeight += Number(s.remainingQuantity ?? s.initialQuantity ?? s.weight ?? 0);
            if (selectedStockIds.has(s.id)) cur.selectedCount += 1;
            map.set(key, cur);
        });

        const q = modelSearch.trim().toLowerCase();
        return Array.from(map.values())
            .filter((m) => {
                if (!q) return true;
                return `${m.productCode} ${m.description} ${m.bitola}`.toLowerCase().includes(q);
            })
            .sort((a, b) => b.lots.length - a.lots.length);
    }, [allAvailableLots, selectedMaterial, selectedStockIds, modelSearch]);

    const activeModelGroup = useMemo(
        () => modelsForSelectedMaterial.find((m) => m.key === selectedModelKey) || null,
        [modelsForSelectedMaterial, selectedModelKey]
    );

    const lotsForSelectedModel = useMemo(() => {
        if (!activeModelGroup) return [];
        const q = lotSearch.trim().toLowerCase();
        return activeModelGroup.lots
            .filter((s) => {
                if (!q) return true;
                return `${s.internalLot} ${s.runNumber || ''} ${s.bitola || ''}`.toLowerCase().includes(q);
            })
            .sort((a, b) => {
                const cmp = String(a.internalLot || '').localeCompare(String(b.internalLot || ''), undefined, { numeric: true });
                return wizardLotSort === 'asc' ? cmp : -cmp;
            });
    }, [activeModelGroup, lotSearch, wizardLotSort]);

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
        const matToUse = selectedMaterial || manualMat;
        const item: TransferItemLine = {
            id: `manual:${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            lotNumber: `${matToUse.slice(0, 3).toUpperCase()}-${manualItems.length + 1}`,
            materialType: matToUse,
            bitolaOrModel: manualDesc.trim(),
            weightKg: Number(manualWeight),
        };
        setManualItems((prev) => [...prev, item]);
        setManualDesc('');
        setManualWeight('');
        setShowManualAdder(false);
        setWizardStep('ask_more');
    };

    const handleCreateTransferMother = async (e: React.FormEvent) => {
        e.preventDefault();
        setPasswordError('');

        if (!resolvedDestination) {
            showNotification('Selecione o setor de entrada da transferência.', 'warning');
            setWizardStep('sector');
            return;
        }
        if (previewTotalItemsCount === 0) {
            showNotification('Selecione pelo menos 1 lote ou adicione 1 item para transferir.', 'warning');
            setWizardStep('material');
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
                quantityPcs: Number(s.quantity || 0) > 0 ? Number(s.quantity) : undefined,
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
                    destination: resolvedDestination,
                    stockItemIds: stockIdsToDeduct,
                    performedBy: userName,
                });
            }

            // 2. Cria a Transferência Mãe no Processos ADM
            const newOrder: TransferMotherOrder = {
                id: `trf:${Date.now()}`,
                code,
                sequenceNumber: seq,
                destination: resolvedDestination,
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
                        note: `Setor Entrada: ${resolvedDestination} • ${allLines.length} lote(s) • ${Math.round(previewTotalWeightKg).toLocaleString('pt-BR')} kg (estoque baixado com senha)`,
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
        setTripLotSearch('');
        setTripLotSort('asc');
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
            printTransferRomaneio(updatedOrder, newTrip, stock);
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
                {/* Bloco Colorido Fixo à Esquerda — Verde Esmeralda + Caminhão SVG */}
                <div className="bg-gradient-to-br from-[#047857] via-[#059669] to-[#10B981] text-white p-2 flex flex-col justify-between gap-1 border-r border-slate-200">
                    <div>
                        <div className="text-[11px] font-black tracking-wide uppercase leading-tight">
                            TRANSFERÊNCIAS
                        </div>
                        <div className="text-[9.5px] font-semibold text-white/85 mt-0.5">
                            {activeCount} {activeCount === 1 ? 'ativa' : 'ativas'} •{' '}
                            {inTransitCount > 0 ? 'Em Trânsito' : activeCount > 0 ? 'Separando' : 'Livre'}
                        </div>
                    </div>
                    <div className="flex items-center justify-center py-0.5 text-white/95">
                        <TransferTruckSvg className="w-12 h-7" />
                    </div>
                    <button
                        type="button"
                        onClick={openCreateWizard}
                        className="w-full py-0.5 px-1.5 rounded-md bg-black/20 hover:bg-black/30 border border-white/20 text-white text-[9px] font-black uppercase tracking-wide transition cursor-pointer text-center"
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
                                className={`${PHASE_CELL_BG[phase]} p-1 border-r border-slate-200/80 flex items-center justify-center min-h-[66px]`}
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
                    const uniqueModels = Array.from(
                        new Set(
                            order.items.map((i) =>
                                `${i.productCode ? `[${i.productCode}] ` : ''}${i.bitolaOrModel || i.materialType}`.trim()
                            )
                        )
                    );
                    const productSummary =
                        uniqueModels.length === 0
                            ? ''
                            : uniqueModels.length === 1
                                ? uniqueModels[0]
                                : `${uniqueModels[0]} (+${uniqueModels.length - 1})`;

                    return (
                        <div
                            key={phase}
                            className={`${PHASE_CELL_BG[phase]} p-1 border-r border-slate-200/80 flex flex-col justify-between gap-1 min-h-[66px]`}
                        >
                            <div
                                className={`bg-white rounded-lg border border-slate-200 ${PHASE_CARD_ACCENT[phase]} p-1.5 shadow-sm hover:shadow transition flex flex-col justify-between gap-1 flex-1`}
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

                                    {/* Destino + Descrição do Produto + Peso Total */}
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
                                        {productSummary && (
                                            <div
                                                className="text-[10px] font-bold text-slate-700 truncate mt-0.5"
                                                title={uniqueModels.join(' • ')}
                                            >
                                                {productSummary}
                                            </div>
                                        )}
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
                                        onClick={() => printTransferRomaneio(order, undefined, stock)}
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

            {/* MODAL 1: WIZARD DINÂMICO DE NOVA TRANSFERÊNCIA (1. Setor → 2. Material → 3. Modelo → 4. Lotes → Mais? → 5. Confirmar) */}
            {isCreateOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-slate-200">
                        {/* Cabeçalho */}
                        <div className="bg-gradient-to-r from-[#0A2A3D] via-teal-800 to-emerald-700 text-white px-5 py-3.5 flex items-center justify-between shrink-0">
                            <div>
                                <div className="text-[10px] font-black uppercase tracking-wider text-teal-200">
                                    Requisição Interna • Código: {formatMotherCode(store.nextSequence)}
                                    {resolvedDestination ? ` • Para: ${resolvedDestination}` : ''}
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

                        {/* Barra de Etapas do Wizard */}
                        <div className="bg-slate-100 border-b border-slate-200 px-4 py-2 flex items-center justify-between gap-1 overflow-x-auto shrink-0">
                            {[
                                { id: 'sector', num: '1', label: 'Setor' },
                                { id: 'material', num: '2', label: 'Material' },
                                { id: 'model', num: '3', label: 'Modelo' },
                                { id: 'lots', num: '4', label: 'Lotes' },
                                { id: 'confirm', num: '5', label: 'Gerar Doc.' },
                            ].map((st) => {
                                const isCurrent =
                                    wizardStep === st.id ||
                                    (wizardStep === 'ask_more' && st.id === 'lots');
                                const canJump =
                                    st.id === 'sector' ||
                                    (st.id === 'material' && Boolean(resolvedDestination)) ||
                                    (st.id === 'model' && Boolean(resolvedDestination && selectedMaterial)) ||
                                    (st.id === 'lots' && Boolean(resolvedDestination && selectedMaterial && selectedModelKey)) ||
                                    (st.id === 'confirm' && Boolean(resolvedDestination && previewTotalItemsCount > 0));
                                return (
                                    <button
                                        key={st.id}
                                        type="button"
                                        disabled={!canJump}
                                        onClick={() => canJump && setWizardStep(st.id as any)}
                                        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-black transition shrink-0 ${
                                            isCurrent
                                                ? 'bg-teal-700 text-white shadow-sm'
                                                : canJump
                                                    ? 'bg-white text-slate-700 hover:bg-teal-50 border border-slate-200 cursor-pointer'
                                                    : 'bg-slate-200/60 text-slate-400 cursor-not-allowed'
                                        }`}
                                    >
                                        <span className="w-4 h-4 rounded-full bg-black/15 flex items-center justify-center text-[10px]">
                                            {st.num}
                                        </span>
                                        <span>{st.label}</span>
                                    </button>
                                );
                            })}
                            {previewTotalItemsCount > 0 && (
                                <span className="ml-auto px-2.5 py-1 rounded-full bg-emerald-100 border border-emerald-300 text-emerald-900 text-[10px] font-black shrink-0">
                                    📦 {previewTotalItemsCount} {previewTotalItemsCount === 1 ? 'lote' : 'lotes'} • {Math.round(previewTotalWeightKg).toLocaleString('pt-BR')} kg
                                </span>
                            )}
                        </div>

                        <div className="p-5 overflow-y-auto space-y-4 flex-1">
                            {/* PASSO 1: PARA QUAL SETOR? */}
                            {wizardStep === 'sector' && (
                                <div className="space-y-4">
                                    <div>
                                        <div className="text-xs font-black uppercase text-teal-800">
                                            Etapa 1 de 5 • Setor de Entrada
                                        </div>
                                        <h3 className="text-base font-black text-slate-900 mt-0.5">
                                            Para qual setor será feita a transferência?
                                        </h3>
                                        <p className="text-xs text-slate-500 font-semibold mt-0.5">
                                            Setor de saída padrão: <strong className="text-slate-700">LAMINAÇÃO E TREFILAÇÃO</strong>
                                        </p>
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                        {([
                                            { id: 'CA-50', emoji: '🏗️', desc: 'Setor CA-50' },
                                            { id: 'COLUNA', emoji: '🏛️', desc: 'Setor Coluna' },
                                            { id: 'OUTROS', emoji: '📦', desc: 'Informar outro setor/destino' },
                                        ] as const).map((opt) => {
                                            const active = sectorChoice === opt.id;
                                            return (
                                                <button
                                                    key={opt.id}
                                                    type="button"
                                                    onClick={() => {
                                                        setSectorChoice(opt.id);
                                                        if (opt.id !== 'OUTROS') {
                                                            setWizardStep('material');
                                                        }
                                                    }}
                                                    className={`p-4 rounded-2xl border-2 text-left transition cursor-pointer flex flex-col gap-1.5 ${
                                                        active
                                                            ? 'border-teal-600 bg-teal-50 shadow-md'
                                                            : 'border-slate-200 bg-white hover:border-teal-400 hover:bg-teal-50/40'
                                                    }`}
                                                >
                                                    <span className="text-2xl">{opt.emoji}</span>
                                                    <span className="text-base font-black text-slate-900">{opt.id}</span>
                                                    <span className="text-[11px] font-semibold text-slate-500">{opt.desc}</span>
                                                </button>
                                            );
                                        })}
                                    </div>

                                    {sectorChoice === 'OUTROS' && (
                                        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                                            <label className="block text-[11px] font-black uppercase text-slate-600">
                                                Digite o Setor / Destino *
                                            </label>
                                            <input
                                                type="text"
                                                autoFocus
                                                value={customSectorInput}
                                                onChange={(e) => setCustomSectorInput(e.target.value)}
                                                placeholder="Ex: Filial Sorocaba, Estribo, Obra Centro, Expedição..."
                                                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-bold bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                                            />
                                            <div className="flex justify-end">
                                                <button
                                                    type="button"
                                                    disabled={!customSectorInput.trim()}
                                                    onClick={() => setWizardStep('material')}
                                                    className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-black cursor-pointer"
                                                >
                                                    Avançar para Material ›
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* PASSO 2: QUAL MATERIAL? */}
                            {wizardStep === 'material' && (
                                <div className="space-y-4">
                                    <div className="flex items-start justify-between gap-2">
                                        <div>
                                            <div className="text-xs font-black uppercase text-teal-800">
                                                Etapa 2 de 5 • Escolha o Material
                                            </div>
                                            <h3 className="text-base font-black text-slate-900 mt-0.5">
                                                Qual material você vai transferir para <span className="text-teal-700">{resolvedDestination}</span>?
                                            </h3>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setWizardStep('sector')}
                                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-black cursor-pointer"
                                        >
                                            ← Setor
                                        </button>
                                    </div>

                                    {previewTotalItemsCount > 0 && (
                                        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex items-center justify-between gap-2">
                                            <div className="text-xs font-black text-emerald-950">
                                                ✅ Já selecionados nesta transferência: {previewTotalItemsCount} lote(s) • {Math.round(previewTotalWeightKg).toLocaleString('pt-BR')} kg
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setWizardStep('confirm')}
                                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-black cursor-pointer shrink-0"
                                            >
                                                Ir p/ Finalizar ›
                                            </button>
                                        </div>
                                    )}

                                    <div className="grid grid-cols-2 gap-3">
                                        {([
                                            { id: 'Fio Máquina', emoji: '🧵', color: 'hover:border-sky-400 hover:bg-sky-50/40' },
                                            { id: 'CA-60', emoji: '🔩', color: 'hover:border-teal-400 hover:bg-teal-50/40' },
                                            { id: 'Treliça', emoji: '📐', color: 'hover:border-indigo-400 hover:bg-indigo-50/40' },
                                            { id: 'Malha', emoji: '🔲', color: 'hover:border-purple-400 hover:bg-purple-50/40' },
                                        ] as const).map((m) => (
                                            <button
                                                key={m.id}
                                                type="button"
                                                onClick={() => {
                                                    setSelectedMaterial(m.id);
                                                    setSelectedModelKey(null);
                                                    setModelSearch('');
                                                    setShowManualAdder(false);
                                                    setWizardStep('model');
                                                }}
                                                className={`p-4 rounded-2xl border-2 border-slate-200 bg-white text-left transition cursor-pointer flex items-center justify-between gap-2 ${m.color}`}
                                            >
                                                <div className="flex items-center gap-3">
                                                    <span className="text-2xl">{m.emoji}</span>
                                                    <div>
                                                        <div className="text-sm font-black text-slate-900">{m.id}</div>
                                                        <div className="text-[11px] font-semibold text-slate-500">
                                                            {materialLotCounts[m.id]} {materialLotCounts[m.id] === 1 ? 'lote disponível' : 'lotes disponíveis'}
                                                        </div>
                                                    </div>
                                                </div>
                                                <span className="text-slate-400 font-black text-lg">›</span>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* PASSO 3: QUAL MODELO (CÓD. + DESCRIÇÃO)? */}
                            {wizardStep === 'model' && selectedMaterial && (
                                <div className="space-y-3">
                                    <div className="flex items-start justify-between gap-2">
                                        <div>
                                            <div className="text-xs font-black uppercase text-teal-800">
                                                Etapa 3 de 5 • {selectedMaterial}
                                            </div>
                                            <h3 className="text-base font-black text-slate-900 mt-0.5">
                                                Selecione o Modelo / Código de {selectedMaterial}:
                                            </h3>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setWizardStep('material')}
                                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-black cursor-pointer"
                                        >
                                            ← Materiais
                                        </button>
                                    </div>

                                    <div className="flex items-center gap-2">
                                        <input
                                            type="text"
                                            value={modelSearch}
                                            onChange={(e) => setModelSearch(e.target.value)}
                                            placeholder="Buscar por código, bitola ou descrição..."
                                            className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setManualMat(selectedMaterial);
                                                setShowManualAdder((v) => !v);
                                            }}
                                            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-black cursor-pointer shrink-0"
                                        >
                                            + Item Avulso
                                        </button>
                                    </div>

                                    {showManualAdder && (
                                        <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 space-y-2">
                                            <div className="text-[11px] font-black uppercase text-indigo-900">
                                                Adicionar {selectedMaterial} Avulso (sem lote individual na Gestão de Lotes)
                                            </div>
                                            <div className="flex flex-wrap gap-2">
                                                <input
                                                    type="text"
                                                    value={manualDesc}
                                                    onChange={(e) => setManualDesc(e.target.value)}
                                                    placeholder="Ex: TRELIÇA H12 PESADA 6M (4734 peças)"
                                                    className="flex-1 min-w-[200px] px-3 py-2 rounded-lg border border-indigo-300 text-xs font-bold bg-white"
                                                />
                                                <input
                                                    type="number"
                                                    value={manualWeight}
                                                    onChange={(e) => setManualWeight(e.target.value)}
                                                    placeholder="Peso (kg)"
                                                    className="w-28 px-3 py-2 rounded-lg border border-indigo-300 text-xs font-bold bg-white"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={handleAddManualItem}
                                                    className="px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-600 text-white text-xs font-black cursor-pointer"
                                                >
                                                    + Incluir
                                                </button>
                                            </div>
                                        </div>
                                    )}

                                    <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                                        {modelsForSelectedMaterial.length === 0 ? (
                                            <div className="p-6 text-center rounded-xl border border-dashed border-slate-300 text-xs font-semibold text-slate-500">
                                                Nenhum lote cadastrado disponível para <strong>{selectedMaterial}</strong>. Use o botão <strong>"+ Item Avulso"</strong> acima se quiser lançar manualmente.
                                            </div>
                                        ) : (
                                            modelsForSelectedMaterial.map((m) => (
                                                <button
                                                    key={m.key}
                                                    type="button"
                                                    onClick={() => {
                                                        setSelectedModelKey(m.key);
                                                        setLotSearch('');
                                                        setWizardStep('lots');
                                                    }}
                                                    className={`w-full p-3 rounded-xl border text-left transition cursor-pointer flex items-center justify-between gap-3 ${
                                                        m.selectedCount > 0
                                                            ? 'border-teal-500 bg-teal-50/70'
                                                            : 'border-slate-200 bg-white hover:border-teal-400 hover:bg-slate-50'
                                                    }`}
                                                >
                                                    <div className="min-w-0">
                                                        <div className="flex items-center gap-1.5 flex-wrap">
                                                            {m.productCode && (
                                                                <span className="px-2 py-0.5 rounded bg-[#0A2A3D] text-white text-[10px] font-black">
                                                                    Cód {m.productCode}
                                                                </span>
                                                            )}
                                                            <span className="text-xs font-black text-slate-900">
                                                                {m.description}
                                                            </span>
                                                        </div>
                                                        <div className="text-[11px] font-semibold text-slate-500 mt-1">
                                                            {m.lots.length} {m.lots.length === 1 ? 'lote disponível' : 'lotes disponíveis'} •{' '}
                                                            <strong className="text-slate-700">
                                                                {Math.round(m.totalWeight).toLocaleString('pt-BR')} kg
                                                            </strong>
                                                            {m.selectedCount > 0 && (
                                                                <span className="ml-2 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-black">
                                                                    ✓ {m.selectedCount} já marcado(s)
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <span className="text-teal-700 font-black text-sm shrink-0">
                                                        Escolher Lotes ›
                                                    </span>
                                                </button>
                                            ))
                                        )}
                                    </div>
                                </div>
                            )}

                            {/* PASSO 4: SELECIONAR LOTES DO MODELO */}
                            {wizardStep === 'lots' && activeModelGroup && (
                                <div className="space-y-3">
                                    <div className="flex items-start justify-between gap-2">
                                        <div>
                                            <div className="text-xs font-black uppercase text-teal-800">
                                                Etapa 4 de 5 • Selecionar Lotes
                                            </div>
                                            <h3 className="text-sm font-black text-slate-900 mt-0.5">
                                                {activeModelGroup.productCode ? `[Cód ${activeModelGroup.productCode}] ` : ''}
                                                {activeModelGroup.description}
                                            </h3>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setWizardStep('model')}
                                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-black cursor-pointer"
                                        >
                                            ← Modelos
                                        </button>
                                    </div>

                                    <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-2 rounded-xl border border-slate-200">
                                        <input
                                            type="text"
                                            value={lotSearch}
                                            onChange={(e) => setLotSearch(e.target.value)}
                                            placeholder="Buscar nº do lote ou corrida..."
                                            className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold bg-white"
                                        />
                                        <div className="flex items-center gap-1.5">
                                            <button
                                                type="button"
                                                onClick={() => setWizardLotSort((s) => (s === 'asc' ? 'desc' : 'asc'))}
                                                className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11px] font-black cursor-pointer"
                                                title="Alternar ordem crescente / decrescente"
                                            >
                                                {wizardLotSort === 'asc' ? '↑ Crescente' : '↓ Decrescente'}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setSelectedStockIds((prev) => {
                                                        const next = new Set(prev);
                                                        lotsForSelectedModel.forEach((l) => next.add(l.id));
                                                        return next;
                                                    });
                                                }}
                                                className="px-2.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-black cursor-pointer"
                                            >
                                                ✓ Marcar Todos ({lotsForSelectedModel.length})
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setSelectedStockIds((prev) => {
                                                        const next = new Set(prev);
                                                        lotsForSelectedModel.forEach((l) => next.delete(l.id));
                                                        return next;
                                                    });
                                                }}
                                                className="px-2.5 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 text-[11px] font-black cursor-pointer"
                                            >
                                                Limpar
                                            </button>
                                        </div>
                                    </div>

                                    <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl bg-white">
                                        {lotsForSelectedModel.map((s) => {
                                            const checked = selectedStockIds.has(s.id);
                                            const w = Number(s.remainingQuantity ?? s.initialQuantity ?? s.weight ?? 0);
                                            return (
                                                <label
                                                    key={s.id}
                                                    className={`flex items-center justify-between gap-2 px-3 py-2.5 text-xs cursor-pointer transition ${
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
                                                            <div className="font-black text-slate-900">
                                                                Lote {s.internalLot}
                                                                {s.runNumber && (
                                                                    <span className="ml-2 text-[10px] font-semibold text-slate-500">
                                                                        Corrida: {s.runNumber}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </div>
                                                    <span className="font-black text-slate-800 shrink-0">
                                                        {Math.round(w).toLocaleString('pt-BR')} kg
                                                    </span>
                                                </label>
                                            );
                                        })}
                                    </div>

                                    <div className="flex items-center justify-between pt-1">
                                        <span className="text-xs font-bold text-slate-600">
                                            Marcados neste modelo:{' '}
                                            <strong className="text-teal-800">{activeModelGroup.selectedCount} lote(s)</strong>
                                        </span>
                                        <button
                                            type="button"
                                            disabled={previewTotalItemsCount === 0}
                                            onClick={() => setWizardStep('ask_more')}
                                            className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-black shadow-md cursor-pointer"
                                        >
                                            Confirmar Lotes Selecionados ›
                                        </button>
                                    </div>
                                </div>
                            )}

                            {/* PASSO 4B: DESEJA TRANSFERIR MAIS ALGUM OUTRO MATERIAL? */}
                            {wizardStep === 'ask_more' && (
                                <div className="space-y-4">
                                    <div className="bg-teal-50 border-2 border-teal-300 rounded-2xl p-4 text-center space-y-2">
                                        <div className="text-2xl">📦</div>
                                        <h3 className="text-base font-black text-teal-950">
                                            Deseja transferir mais algum outro material ou modelo nesta mesma transferência?
                                        </h3>
                                        <p className="text-xs font-semibold text-teal-800">
                                            Até agora você selecionou <strong>{previewTotalItemsCount} lote(s)</strong> totalizando{' '}
                                            <strong>{Math.round(previewTotalWeightKg).toLocaleString('pt-BR')} kg</strong> para{' '}
                                            <strong>{resolvedDestination}</strong>.
                                        </p>
                                        <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-2">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setSelectedMaterial(null);
                                                    setSelectedModelKey(null);
                                                    setWizardStep('material');
                                                }}
                                                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-white hover:bg-teal-100 border-2 border-teal-600 text-teal-900 text-xs font-black cursor-pointer"
                                            >
                                                ➕ Sim, adicionar outro material / modelo
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setWizardStep('confirm')}
                                                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-black shadow-md cursor-pointer"
                                            >
                                                ✅ Não, avançar e gerar documento ›
                                            </button>
                                        </div>
                                    </div>

                                    {/* Lista resumida dos lotes já selecionados */}
                                    <div className="border border-slate-200 rounded-xl overflow-hidden">
                                        <div className="bg-slate-100 px-3 py-2 text-[11px] font-black uppercase text-slate-700">
                                            Lotes / Itens já incluídos na {formatMotherCode(store.nextSequence)} ({previewTotalItemsCount})
                                        </div>
                                        <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 bg-white">
                                            {selectedStockItemsList.map((s) => (
                                                <div key={s.id} className="px-3 py-2 flex items-center justify-between text-xs">
                                                    <div className="truncate">
                                                        <strong className="text-slate-900">Lote {s.internalLot}</strong>{' '}
                                                        <span className="text-slate-500">
                                                            • {s.materialType} {s.productCode ? `[${s.productCode}] ` : ''}{s.description || s.bitola}
                                                        </span>
                                                    </div>
                                                    <div className="flex items-center gap-2 shrink-0">
                                                        <span className="font-black text-slate-800">
                                                            {Math.round(Number(s.remainingQuantity ?? s.initialQuantity ?? s.weight ?? 0)).toLocaleString('pt-BR')} kg
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setSelectedStockIds((prev) => {
                                                                    const next = new Set(prev);
                                                                    next.delete(s.id);
                                                                    return next;
                                                                });
                                                            }}
                                                            className="text-rose-600 hover:text-rose-800 font-black px-1 cursor-pointer"
                                                            title="Remover lote"
                                                        >
                                                            ×
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
                                            {manualItems.map((m) => (
                                                <div key={m.id} className="px-3 py-2 flex items-center justify-between text-xs bg-indigo-50/40">
                                                    <div className="truncate">
                                                        <strong className="text-indigo-900">{m.lotNumber}</strong>{' '}
                                                        <span className="text-slate-600">• {m.materialType}: {m.bitolaOrModel}</span>
                                                    </div>
                                                    <div className="flex items-center gap-2 shrink-0">
                                                        <span className="font-black text-slate-800">
                                                            {Math.round(m.weightKg).toLocaleString('pt-BR')} kg
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() => setManualItems((prev) => prev.filter((x) => x.id !== m.id))}
                                                            className="text-rose-600 hover:text-rose-800 font-black px-1 cursor-pointer"
                                                        >
                                                            ×
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* PASSO 5: REVISÃO FINAL, ALERTA DE BAIXA IMEDIATA E SENHA */}
                            {wizardStep === 'confirm' && (
                                <form onSubmit={handleCreateTransferMother} className="space-y-4">
                                    {/* Alerta obrigatório de baixa imediata */}
                                    <div className="bg-rose-50 border-2 border-rose-300 rounded-xl p-3 text-xs text-rose-950 flex items-start gap-2.5">
                                        <span className="text-lg shrink-0">⚠️</span>
                                        <div>
                                            <div className="font-black uppercase">
                                                ATENÇÃO: Baixa Imediata no Estoque na Criação!
                                            </div>
                                            <p className="mt-0.5 font-semibold text-rose-900/90">
                                                Ao confirmar <strong>{formatMotherCode(store.nextSequence)}</strong>, os{' '}
                                                <strong>{selectedStockItemsList.length} lote(s)</strong> da Gestão de Lotes serão{' '}
                                                <strong>baixados imediatamente</strong> (status: Transferido) e o documento oficial de Requisição Interna será gerado.
                                            </p>
                                        </div>
                                    </div>

                                    {/* Resumo Setor + Totais */}
                                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs">
                                        <div>
                                            <div className="text-[10px] font-black uppercase text-slate-500">Setor Saída</div>
                                            <div className="font-black text-slate-900">LAMINAÇÃO E TREFILAÇÃO</div>
                                        </div>
                                        <div>
                                            <div className="text-[10px] font-black uppercase text-slate-500">Setor Entrada</div>
                                            <div className="font-black text-teal-800">{resolvedDestination}</div>
                                        </div>
                                        <div>
                                            <div className="text-[10px] font-black uppercase text-slate-500">Total Selecionado</div>
                                            <div className="font-black text-slate-900">
                                                {previewTotalItemsCount} lote(s) • {Math.round(previewTotalWeightKg).toLocaleString('pt-BR')} kg
                                            </div>
                                        </div>
                                    </div>

                                    {/* Lista resumida */}
                                    <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 bg-white">
                                        {selectedStockItemsList.map((s) => (
                                            <div key={s.id} className="px-3 py-1.5 flex items-center justify-between text-xs">
                                                <span className="truncate">
                                                    <strong>Lote {s.internalLot}</strong> • {s.materialType}{' '}
                                                    {s.productCode ? `[${s.productCode}] ` : ''}
                                                    {s.description || s.bitola}
                                                </span>
                                                <span className="font-black text-slate-800 shrink-0 ml-2">
                                                    {Math.round(Number(s.remainingQuantity ?? s.initialQuantity ?? s.weight ?? 0)).toLocaleString('pt-BR')} kg
                                                </span>
                                            </div>
                                        ))}
                                        {manualItems.map((m) => (
                                            <div key={m.id} className="px-3 py-1.5 flex items-center justify-between text-xs bg-indigo-50/30">
                                                <span className="truncate">
                                                    <strong>{m.lotNumber}</strong> • {m.materialType}: {m.bitolaOrModel}
                                                </span>
                                                <span className="font-black text-slate-800 shrink-0 ml-2">
                                                    {Math.round(m.weightKg).toLocaleString('pt-BR')} kg
                                                </span>
                                            </div>
                                        ))}
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div>
                                            <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">
                                                Observação (Opcional)
                                            </label>
                                            <input
                                                type="text"
                                                value={createNotes}
                                                onChange={(e) => setCreateNotes(e.target.value)}
                                                placeholder="Ex: Transporte em 2 viagens..."
                                                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
                                            />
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

                                    <div className="flex items-center justify-between gap-2 pt-1">
                                        <button
                                            type="button"
                                            disabled={isSubmitting}
                                            onClick={() => setWizardStep('ask_more')}
                                            className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-black cursor-pointer"
                                        >
                                            ← Voltar / Adicionar Mais
                                        </button>
                                        <button
                                            type="submit"
                                            disabled={isSubmitting || previewTotalItemsCount === 0}
                                            className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-black shadow-md cursor-pointer"
                                        >
                                            {isSubmitting
                                                ? 'Gerando e baixando estoque...'
                                                : `✅ Confirmar, Baixar Estoque e Gerar ${formatMotherCode(store.nextSequence)} ›`}
                                        </button>
                                    </div>
                                </form>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL PÓS-CRIAÇÃO: IMPRIMIR REQUISIÇÃO INTERNA NA HORA */}
            {createdMotherModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200">
                        <div className="bg-gradient-to-r from-emerald-600 to-teal-600 text-white px-5 py-4">
                            <div className="text-[10px] font-black uppercase tracking-wider text-emerald-100">
                                Estoque Baixado • Documento Pronto
                            </div>
                            <h2 className="text-lg font-black !text-white mt-0.5">
                                ✅ Transferência {createdMotherModal.code} Criada!
                            </h2>
                        </div>
                        <div className="p-5 space-y-4">
                            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-xs space-y-1">
                                <div className="font-black text-emerald-950">
                                    Setor Entrada: {createdMotherModal.destination}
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
                                        printTransferRomaneio(createdMotherModal, undefined, stock);
                                        setCreatedMotherModal(null);
                                    }}
                                    className="w-full py-2.5 px-4 rounded-xl bg-[#0F3F5C] hover:bg-[#145374] text-white font-black text-xs shadow-md cursor-pointer"
                                >
                                    🖨️ Imprimir Requisição Interna + Lista de Lotes ({createdMotherModal.code})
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
                                    🚛 Já Lançar 1ª Viagem Parcial ({formatPartialCode(createdMotherModal.code, 1)}) ›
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
                const qLot = tripLotSearch.trim().toLowerCase();
                const visibleRemainingItems = [...remainingItems]
                    .filter((i) => {
                        if (!qLot) return true;
                        return `${i.lotNumber} ${i.bitolaOrModel} ${i.productCode || ''}`.toLowerCase().includes(qLot);
                    })
                    .sort((a, b) => {
                        const cmp = String(a.lotNumber || '').localeCompare(String(b.lotNumber || ''), undefined, { numeric: true });
                        return tripLotSort === 'asc' ? cmp : -cmp;
                    });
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

                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Observação (Opcional)</label>
                                    <input
                                        type="text"
                                        value={tripNotes}
                                        onChange={(e) => setTripNotes(e.target.value)}
                                        placeholder="Observação desta viagem..."
                                        className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold"
                                    />
                                </div>

                                {/* Busca + Ordenação + Checkboxes dos lotes restantes */}
                                <div className="border border-slate-200 rounded-xl overflow-hidden">
                                    <div className="bg-slate-100 px-3 py-2 space-y-2 border-b border-slate-200">
                                        <div className="flex items-center justify-between gap-2 text-[11px] font-black text-slate-700">
                                            <span>
                                                Marque os lotes carregados nesta viagem ({tripSelectedItemIds.size}/{remainingItems.length}):
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const allVisibleSelected =
                                                        visibleRemainingItems.length > 0 &&
                                                        visibleRemainingItems.every((i) => tripSelectedItemIds.has(i.id));
                                                    setTripSelectedItemIds((prev) => {
                                                        const next = new Set(prev);
                                                        if (allVisibleSelected) {
                                                            visibleRemainingItems.forEach((i) => next.delete(i.id));
                                                        } else {
                                                            visibleRemainingItems.forEach((i) => next.add(i.id));
                                                        }
                                                        return next;
                                                    });
                                                }}
                                                className="text-teal-700 hover:underline cursor-pointer shrink-0"
                                            >
                                                {visibleRemainingItems.length > 0 &&
                                                visibleRemainingItems.every((i) => tripSelectedItemIds.has(i.id))
                                                    ? 'Desmarcar'
                                                    : qLot
                                                        ? `✓ Marcar filtrados (${visibleRemainingItems.length})`
                                                        : '✓ Selecionar todos'}
                                            </button>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <div className="relative flex-1">
                                                <input
                                                    type="text"
                                                    value={tripLotSearch}
                                                    onChange={(e) => setTripLotSearch(e.target.value)}
                                                    placeholder="🔍 Procurar nº do lote..."
                                                    className="w-full px-2.5 py-1.5 pr-7 rounded-lg border border-slate-300 text-xs font-bold bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                                                />
                                                {tripLotSearch && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setTripLotSearch('')}
                                                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 font-black text-xs cursor-pointer"
                                                    >
                                                        ×
                                                    </button>
                                                )}
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setTripLotSort((s) => (s === 'asc' ? 'desc' : 'asc'))}
                                                className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-[11px] font-black cursor-pointer shrink-0"
                                                title="Ordenar lotes crescente ou decrescente"
                                            >
                                                {tripLotSort === 'asc' ? '↑ Crescente' : '↓ Decrescente'}
                                            </button>
                                        </div>
                                    </div>
                                    <div className="max-h-52 overflow-y-auto divide-y divide-slate-100">
                                        {visibleRemainingItems.length === 0 ? (
                                            <div className="p-4 text-center text-xs font-semibold text-slate-400">
                                                Nenhum lote encontrado para "{tripLotSearch}".
                                            </div>
                                        ) : (
                                            visibleRemainingItems.map((it) => {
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
                                        })
                                        )}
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
                                    onClick={() => printTransferRomaneio(detailOrder, undefined, stock)}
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
                                                onClick={() => printTransferRomaneio(detailOrder, trip, stock)}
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
