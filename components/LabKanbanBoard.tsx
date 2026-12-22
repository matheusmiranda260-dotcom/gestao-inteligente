import React, { useState, useEffect, useMemo } from 'react';
import type { User, ProductionOrderData, StockItem } from '../types';
import { fetchTable } from '../services/supabaseService';
import {
    LabLotTest,
    DrakoLiveState,
    DEFAULT_DRAKO_STATE,
    isDrakoShiftOpenToday,
    loadLabLotTests,
    loadDrakoLiveState,
    saveDrakoLiveState,
    upsertLabLotTestAndSyncQlp,
    deleteLabLotTestAndSyncQlp,
    calcDiameterFromLinearMass,
} from '../services/labKanbanService';
import { notifyLabRejected } from '../services/whatsappAlertService';
import {
    loadQlpState,
    QlpState,
    DEFAULT_QLP_STATE,
    resolveGaugeCode,
    evaluateSample,
    dateToQuarter,
    parsePtNumber,
    formatNumBR,
    formatDateBR,
} from '../services/statisticalControlService';
import {
    SearchIcon,
    XIcon,
    CheckCircleIcon,
    ExclamationIcon,
    TrashIcon,
    PencilIcon,
} from './icons';

interface LabKanbanBoardProps {
    currentUser: User | null;
}

type KanbanStage = 'production' | 'waiting_lab' | 'approved' | 'rejected';

interface KanbanCardItem {
    key: string;
    stage: KanbanStage;
    orderId: string;
    orderNumber: string;
    orderStatus: string;
    machine: string;
    targetBitola: string;
    plannedDate: string;
    lotId: string;
    lote: string;
    corrida: string;
    fornecedor: string;
    pesoEtiqueta: number;
    pesoBalanca: number | null;
    isRunningNow: boolean;
    processedAt?: string;
    test?: LabLotTest;
}

const LabKanbanBoard: React.FC<LabKanbanBoardProps> = ({ currentUser }) => {
    const [orders, setOrders] = useState<ProductionOrderData[]>([]);
    const [stock, setStock] = useState<StockItem[]>([]);
    const [tests, setTests] = useState<LabLotTest[]>([]);
    const [qlpConfig, setQlpConfig] = useState<QlpState>(DEFAULT_QLP_STATE);
    const [drakoState, setDrakoState] = useState<DrakoLiveState>(DEFAULT_DRAKO_STATE);
    const [nowMs, setNowMs] = useState<number>(Date.now());
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);

    // Filters
    const [opFilter, setOpFilter] = useState<string>('ALL');
    const [bitolaFilter, setBitolaFilter] = useState<string>('ALL');
    const [searchTerm, setSearchTerm] = useState('');
    const [showCompletedOps, setShowCompletedOps] = useState(false);

    // Stop DRAKO modal
    const [isStopModalOpen, setIsStopModalOpen] = useState(false);
    const [stopReason, setStopReason] = useState('Calibração');

    // Modal state
    const [activeCard, setActiveCard] = useState<KanbanCardItem | null>(null);
    const [fDate, setFDate] = useState(new Date().toISOString().slice(0, 10));
    const [fMassaLinear, setFMassaLinear] = useState('');
    const [fBitolaMm, setFBitolaMm] = useState('');
    const [fLE, setFLE] = useState('');
    const [fLR, setFLR] = useState('');
    const [fRelacao, setFRelacao] = useState('');
    const [fAlongamento, setFAlongamento] = useState('');
    const [fDobramento, setFDobramento] = useState<'C' | 'NC'>('C');
    const [fCaractGeom, setFCaractGeom] = useState<'C' | 'NC'>('C');
    const [fVerifMarc, setFVerifMarc] = useState<'C' | 'NC'>('C');
    const [fNotes, setFNotes] = useState('');
    const [savingTest, setSavingTest] = useState(false);

    // Toast
    const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const showToast = (type: 'success' | 'error', text: string) => {
        setToast({ type, text });
        setTimeout(() => setToast(null), 3500);
    };

    const loadAll = async (isRefresh = false) => {
        if (isRefresh) setRefreshing(true);
        else setLoading(true);

        try {
            const [opsData, stockData, testsData, qlpData, drakoData] = await Promise.all([
                fetchTable<ProductionOrderData>('production_orders'),
                fetchTable<StockItem>('stock_items'),
                loadLabLotTests(),
                loadQlpState(),
                loadDrakoLiveState(),
            ]);

            const trefilaOps = (opsData || []).filter(o => {
                const m = String(o.scheduledMachine || o.machine || '').toLowerCase();
                return m.includes('trefila') && o.status !== 'Cancelada';
            });

            setOrders(trefilaOps.sort((a, b) => String(b.plannedStartDate || b.startTime || '').localeCompare(String(a.plannedStartDate || a.startTime || ''))));
            setStock(stockData || []);
            setTests(testsData);
            setQlpConfig(qlpData);
            setDrakoState(drakoData);
        } catch (e) {
            console.error('[LabKanban] Erro ao carregar dados:', e);
            showToast('error', 'Erro ao carregar OPs e ensaios.');
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    };

    useEffect(() => {
        loadAll(false);
    }, []);

    // Live 1s clock for DRAKO stopwatch
    useEffect(() => {
        const iv = setInterval(() => setNowMs(Date.now()), 1000);
        return () => clearInterval(iv);
    }, []);

    const updateDrako = async (next: DrakoLiveState) => {
        setDrakoState(next);
        await saveDrakoLiveState(next);
    };

    const formatClock = (ms: number): string => {
        const sec = Math.max(0, Math.floor(ms / 1000));
        const h = Math.floor(sec / 3600);
        const m = Math.floor((sec % 3600) / 60);
        const s = sec % 60;
        return h > 0
            ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
            : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    };

    // Today's DRAKO stats
    const todayStats = useMemo(() => {
        const todayStr = new Date().toISOString().slice(0, 10);
        const todayTests = tests.filter(t => t.date === todayStr);
        const approved = todayTests.filter(t => t.approved).length;
        const rejected = todayTests.length - approved;
        const durations = todayTests.map(t => t.durationSec || 0).filter(d => d > 0);
        const avgSec = durations.length > 0 ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : 0;
        return { total: todayTests.length, approved, rejected, avgSec };
    }, [tests]);

    // Build all Kanban cards from Trefila OPs + processedLots + LabLotTests
    const allCards = useMemo<KanbanCardItem[]>(() => {
        const cards: KanbanCardItem[] = [];
        const stockById = new Map<string, StockItem>();
        const stockByInternal = new Map<string, StockItem>();
        stock.forEach(s => {
            if (s.id) stockById.set(s.id, s);
            if (s.internalLot) stockByInternal.set(String(s.internalLot).trim().toLowerCase(), s);
        });

        // Filtrar somente OPs a partir da Data de Corte (evita trazer 400+ lotes antigos do histórico)
        const cutoff = drakoState.kanbanStartDate || '2026-12-22';
        const testedOrderIds = new Set(tests.map(t => t.orderId));
        const relevantOrders = orders.filter((op) => {
            if (testedOrderIds.has(op.id)) return true;
            const isOpen = op.status !== 'completed' && op.status !== 'Finalizado';
            const opDate = String(op.plannedStartDate || op.creationDate || op.startTime || '').slice(0, 10);
            const isAfterCutoff = !opDate || opDate >= cutoff;
            if (!isAfterCutoff) return false;
            return isOpen || showCompletedOps;
        });

        for (const op of relevantOrders) {
            const machine = String(op.scheduledMachine || op.machine || 'Trefila 1');
            const targetBitola = String(op.targetBitola || '').replace('mm', '').trim();
            const plannedDate = op.plannedStartDate || (op.startTime ? op.startTime.slice(0, 10) : new Date().toISOString().slice(0, 10));

            let lotIds: string[] = [];
            if (Array.isArray(op.selectedLotIds)) {
                lotIds = op.selectedLotIds.filter(Boolean);
            } else if (op.selectedLotIds && typeof op.selectedLotIds === 'object') {
                lotIds = Object.values(op.selectedLotIds).filter(Boolean) as string[];
            }

            const processedList: any[] = Array.isArray(op.processedLots) ? op.processedLots : [];
            const processedByLotId = new Map<string, any>();
            processedList.forEach(pl => {
                if (pl?.lotId) processedByLotId.set(pl.lotId, pl);
                if (pl?.lotId && !lotIds.includes(pl.lotId)) lotIds.push(pl.lotId);
            });

            const activeLotId = op.activeLotProcessing?.lotId || '';

            for (const lotId of lotIds) {
                const st = stockById.get(lotId) || stockByInternal.get(String(lotId).trim().toLowerCase());
                const lote = st?.internalLot || st?.supplierLot || lotId;
                const corrida = st?.runNumber || '';
                const fornecedor = st?.supplier || '';
                const pesoEtiqueta = Number(st?.labelWeight || st?.initialQuantity || 0);

                const proc = processedByLotId.get(lotId);
                const pesoBalanca = proc ? Number(proc.finalWeight ?? proc.final_weight ?? 0) : null;
                const processedAt = proc?.endTime || proc?.end_time;
                const isRunningNow = Boolean(activeLotId && activeLotId === lotId);

                const matchedTest = tests.find(
                    t =>
                        (t.orderId === op.id || String(t.orderNumber) === String(op.orderNumber)) &&
                        (t.lotId === lotId || String(t.lote).trim().toLowerCase() === String(lote).trim().toLowerCase())
                );

                let stage: KanbanStage = 'production';
                if (matchedTest) {
                    stage = matchedTest.approved ? 'approved' : 'rejected';
                } else if (proc && (pesoBalanca === null || pesoBalanca >= 0)) {
                    stage = 'waiting_lab';
                }

                cards.push({
                    key: `${op.id}__${lotId}`,
                    stage,
                    orderId: op.id,
                    orderNumber: op.orderNumber,
                    orderStatus: op.status,
                    machine,
                    targetBitola,
                    plannedDate,
                    lotId,
                    lote,
                    corrida,
                    fornecedor,
                    pesoEtiqueta,
                    pesoBalanca,
                    isRunningNow,
                    processedAt,
                    test: matchedTest,
                });
            }
        }

        return cards;
    }, [orders, stock, tests, showCompletedOps, drakoState.kanbanStartDate]);

    // Filter options
    const opOptions = useMemo(() => {
        const seen = new Map<string, { orderNumber: string; machine: string; bitola: string }>();
        allCards.forEach(c => {
            if (!seen.has(c.orderId)) {
                seen.set(c.orderId, { orderNumber: c.orderNumber, machine: c.machine, bitola: c.targetBitola });
            }
        });
        return Array.from(seen.entries());
    }, [allCards]);

    const bitolaOptions = useMemo(() => {
        return Array.from(new Set(allCards.map(c => c.targetBitola).filter(Boolean))).sort();
    }, [allCards]);

    const filteredCards = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        return allCards.filter(c => {
            if (opFilter !== 'ALL' && c.orderId !== opFilter) return false;
            if (bitolaFilter !== 'ALL' && c.targetBitola !== bitolaFilter) return false;
            if (q) {
                const hit =
                    c.lote.toLowerCase().includes(q) ||
                    c.corrida.toLowerCase().includes(q) ||
                    c.orderNumber.toLowerCase().includes(q) ||
                    c.fornecedor.toLowerCase().includes(q);
                if (!hit) return false;
            }
            return true;
        });
    }, [allCards, opFilter, bitolaFilter, searchTerm]);

    const columns = useMemo(() => ({
        production: filteredCards.filter(c => c.stage === 'production'),
        waiting_lab: filteredCards.filter(c => c.stage === 'waiting_lab'),
        approved: filteredCards.filter(c => c.stage === 'approved'),
        rejected: filteredCards.filter(c => c.stage === 'rejected'),
    }), [filteredCards]);

    // Open Modal for a card (and mark DRAKO as EM TESTE + Shift Open if starting a new test)
    const openTestModal = (card: KanbanCardItem) => {
        setActiveCard(card);
        if (!card.test && drakoState.status !== 'stopped') {
            const alreadyTestingThis =
                drakoState.status === 'testing' &&
                drakoState.activeTest?.orderId === card.orderId &&
                drakoState.activeTest?.lotId === card.lotId;
            if (!alreadyTestingThis) {
                const nowIso = new Date().toISOString();
                const tech = currentUser?.username || 'Laboratório';
                updateDrako({
                    ...drakoState,
                    shiftOpen: true,
                    shiftOperator: drakoState.shiftOperator || tech,
                    shiftStartedAt: isDrakoShiftOpenToday(drakoState) ? drakoState.shiftStartedAt : nowIso,
                    status: 'testing',
                    activeTest: {
                        orderId: card.orderId,
                        orderNumber: card.orderNumber,
                        lotId: card.lotId,
                        lote: card.lote,
                        targetBitola: card.targetBitola,
                        operator: tech,
                        startedAt: nowIso,
                    },
                });
            }
        }
        if (card.test) {
            setFDate(card.test.date);
            setFMassaLinear(String(card.test.massaLinear).replace('.', ','));
            setFBitolaMm(String(card.test.bitolaMm).replace('.', ','));
            setFLE(String(card.test.le).replace('.', ','));
            setFLR(String(card.test.lr).replace('.', ','));
            setFRelacao(card.test.relacao.toFixed(4).replace('.', ','));
            setFAlongamento(String(card.test.alongamento).replace('.', ','));
            setFDobramento(card.test.dobramento);
            setFCaractGeom(card.test.caracteristicaGeometrica);
            setFVerifMarc(card.test.verificacaoMarcacao);
            setFNotes(card.test.notes || '');
        } else {
            setFDate(new Date().toISOString().slice(0, 10));
            setFMassaLinear('');
            setFBitolaMm(card.targetBitola.replace('.', ','));
            setFLE('');
            setFLR('');
            setFRelacao('');
            setFAlongamento('');
            setFDobramento('C');
            setFCaractGeom('C');
            setFVerifMarc('C');
            setFNotes('');
        }
    };

    // Live NBR 7480 validation inside Modal
    const liveEval = useMemo(() => {
        if (!activeCard) return null;
        const massa = parsePtNumber(fMassaLinear);
        const le = parsePtNumber(fLE);
        const lr = parsePtNumber(fLR);
        const rel = fRelacao.trim() ? parsePtNumber(fRelacao) : (le > 0 && lr > 0 ? lr / le : NaN);
        const along = parsePtNumber(fAlongamento);
        if ([massa, le, lr, rel, along].some(n => Number.isNaN(n) || n <= 0)) return null;

        const gaugeCode = resolveGaugeCode(activeCard.targetBitola, qlpConfig.gaugeSpecs);
        const ev = evaluateSample(
            {
                id: 'live',
                date: fDate,
                quarter: dateToQuarter(fDate),
                gaugeCode,
                corrida: activeCard.corrida,
                lote: activeCard.lote,
                massa,
                le,
                lr,
                relacao: rel,
                alongamento: along,
                dobramento: fDobramento,
            },
            qlpConfig.gaugeSpecs,
            qlpConfig.normLimits
        );

        const reasons = [...ev.failedReasons];
        if (fCaractGeom !== 'C') reasons.push('Caract. Geométrica NC');
        if (fVerifMarc !== 'C') reasons.push('Verif. Marcação NC');

        return {
            approved: ev.approved && fCaractGeom === 'C' && fVerifMarc === 'C',
            failedReasons: reasons,
        };
    }, [activeCard, fDate, fMassaLinear, fLE, fLR, fRelacao, fAlongamento, fDobramento, fCaractGeom, fVerifMarc, qlpConfig]);

    const handleSaveTest = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!activeCard) return;

        const massa = parsePtNumber(fMassaLinear);
        const le = parsePtNumber(fLE);
        const lr = parsePtNumber(fLR);
        const relacao = fRelacao.trim() ? parsePtNumber(fRelacao) : (le > 0 ? lr / le : NaN);
        const alongamento = parsePtNumber(fAlongamento);
        const bitolaMm = fBitolaMm.trim() ? parsePtNumber(fBitolaMm) : calcDiameterFromLinearMass(massa);

        if ([massa, le, lr, relacao, alongamento].some(n => Number.isNaN(n) || n <= 0)) {
            showToast('error', 'Preencha valores válidos para Massa Linear, LE, LR e Alongamento.');
            return;
        }

        setSavingTest(true);
        try {
            const approved = liveEval ? liveEval.approved : false;
            const failedReasons = liveEval ? liveEval.failedReasons : [];

            const startedAtMs =
                drakoState.activeTest?.orderId === activeCard.orderId &&
                drakoState.activeTest?.lotId === activeCard.lotId &&
                drakoState.activeTest?.startedAt
                    ? new Date(drakoState.activeTest.startedAt).getTime()
                    : null;
            const durationSec = startedAtMs ? Math.max(1, Math.round((Date.now() - startedAtMs) / 1000)) : activeCard.test?.durationSec;

            const testRecord: LabLotTest = {
                id: activeCard.test?.id || `lt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                orderId: activeCard.orderId,
                orderNumber: activeCard.orderNumber,
                machine: activeCard.machine,
                lotId: activeCard.lotId,
                lote: activeCard.lote,
                corrida: activeCard.corrida,
                fornecedor: activeCard.fornecedor,
                targetBitola: activeCard.targetBitola,
                date: fDate,
                massaLinear: massa,
                bitolaMm: Number.isNaN(bitolaMm) ? 0 : bitolaMm,
                le,
                lr,
                relacao,
                alongamento,
                dobramento: fDobramento,
                caracteristicaGeometrica: fCaractGeom,
                verificacaoMarcacao: fVerifMarc,
                approved,
                failedReasons,
                operatorLab: currentUser?.username || 'Laboratório',
                notes: fNotes.trim() || undefined,
                durationSec,
                updatedAt: new Date().toISOString(),
            };

            const nextTests = await upsertLabLotTestAndSyncQlp(testRecord, tests);
            setTests(nextTests);

            // Libera a DRAKO após finalizar o ensaio
            if (drakoState.status === 'testing') {
                await updateDrako({
                    ...drakoState,
                    status: 'idle',
                    activeTest: null,
                });
            }

            // Alerta imediato no celular (ntfy) se o ensaio reprovou (NC)
            if (!approved) {
                notifyLabRejected(
                    activeCard.orderNumber,
                    activeCard.lote,
                    activeCard.targetBitola,
                    failedReasons,
                    currentUser?.username || 'Laboratório'
                );
            }

            setActiveCard(null);
            showToast(
                'success',
                `Lote ${activeCard.lote} ${approved ? 'APROVADO' : 'REPROVADO (NC)'} — gravado na OP #${activeCard.orderNumber} e sincronizado no QLP!`
            );
        } catch (err: any) {
            console.error('[LabKanban] Erro ao salvar ensaio:', err);
            showToast('error', err?.message || 'Erro ao salvar ensaio.');
        } finally {
            setSavingTest(false);
        }
    };

    const handleDeleteTest = async (card: KanbanCardItem) => {
        if (!card.test) return;
        if (!window.confirm(`Remover o ensaio do lote ${card.lote} (OP #${card.orderNumber})? Ele voltará para Aguardando Laboratório.`)) return;
        const nextTests = await deleteLabLotTestAndSyncQlp(card.test.id, tests);
        setTests(nextTests);
        setActiveCard(null);
        showToast('success', `Ensaio do lote ${card.lote} removido.`);
    };

    const renderCard = (card: KanbanCardItem) => {
        const isWaiting = card.stage === 'waiting_lab';
        const isApproved = card.stage === 'approved';
        const isRejected = card.stage === 'rejected';

        return (
            <div
                key={card.key}
                className={`bg-white rounded-xl border p-3 shadow-xs transition hover:shadow-md space-y-2 ${
                    isWaiting
                        ? 'border-amber-300 ring-1 ring-amber-200/60'
                        : isApproved
                            ? 'border-emerald-200'
                            : isRejected
                                ? 'border-red-300 bg-red-50/30'
                                : 'border-slate-200'
                }`}
            >
                {/* Top row: OP + Bitola */}
                <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] font-extrabold text-[#0F3F5C] bg-sky-50 border border-sky-200 px-1.5 py-0.5 rounded">
                            OP #{card.orderNumber}
                        </span>
                        <span className="text-[11px] font-bold text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded">
                            Ø {card.targetBitola}mm
                        </span>
                    </div>
                    {card.isRunningNow && card.stage === 'production' && (
                        <span className="text-[10px] font-extrabold bg-blue-600 text-white px-1.5 py-0.5 rounded-full animate-pulse">
                            ⚡ Rodando
                        </span>
                    )}
                </div>

                {/* Lote & Corrida */}
                <div>
                    <div className="text-sm font-black text-slate-800">Lote: {card.lote}</div>
                    <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-2">
                        {card.corrida && <span>Corrida: <strong>{card.corrida}</strong></span>}
                        {card.fornecedor && <span>• {card.fornecedor}</span>}
                    </div>
                </div>

                {/* Weights */}
                <div className="grid grid-cols-2 gap-1.5 text-[11px] bg-slate-50 rounded-lg p-2 border border-slate-100">
                    <div>
                        <span className="text-slate-400 block text-[10px]">Peso Etiqueta</span>
                        <strong className="text-slate-700">{card.pesoEtiqueta > 0 ? `${formatNumBR(card.pesoEtiqueta, 0)} kg` : '—'}</strong>
                    </div>
                    <div>
                        <span className="text-slate-400 block text-[10px]">Peso Balança</span>
                        <strong className={card.pesoBalanca !== null ? 'text-emerald-700' : 'text-slate-400'}>
                            {card.pesoBalanca !== null ? `${formatNumBR(card.pesoBalanca, 0)} kg` : 'Aguardando'}
                        </strong>
                    </div>
                </div>

                {/* Test Results Summary (if tested) */}
                {card.test && (
                    <div className="text-[11px] space-y-1 pt-1 border-t border-slate-100">
                        <div className="grid grid-cols-3 gap-1 text-center">
                            <div className="bg-slate-50 rounded px-1 py-0.5">
                                <span className="text-[9px] text-slate-400 block">LE</span>
                                <strong className="text-slate-800">{formatNumBR(card.test.le, 0)}</strong>
                            </div>
                            <div className="bg-slate-50 rounded px-1 py-0.5">
                                <span className="text-[9px] text-slate-400 block">LR</span>
                                <strong className="text-slate-800">{formatNumBR(card.test.lr, 0)}</strong>
                            </div>
                            <div className="bg-slate-50 rounded px-1 py-0.5">
                                <span className="text-[9px] text-slate-400 block">Along.</span>
                                <strong className="text-slate-800">{formatNumBR(card.test.alongamento, 1)}%</strong>
                            </div>
                        </div>
                        <div className="flex items-center justify-between text-[10px] text-slate-500">
                            <span>Massa: <strong>{formatNumBR(card.test.massaLinear, 4)}</strong></span>
                            <span>RT/LE: <strong>{formatNumBR(card.test.relacao, 2)}</strong></span>
                            <span>Dobr: <strong>{card.test.dobramento}</strong></span>
                        </div>
                        {card.test.failedReasons.length > 0 && (
                            <div className="text-[10px] font-bold text-red-700 bg-red-100/80 rounded px-2 py-1">
                                ✕ {card.test.failedReasons.join(' • ')}
                            </div>
                        )}
                        <div className="text-[10px] text-emerald-700 font-semibold flex items-center justify-between pt-0.5">
                            <span>✓ Vinculado na OP & QLP</span>
                            <span className="text-slate-400">{formatDateBR(card.test.date)}</span>
                        </div>
                    </div>
                )}

                {/* Action Button */}
                <div className="pt-1">
                    {isWaiting ? (
                        <button
                            onClick={() => openTestModal(card)}
                            className="w-full py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold shadow-xs transition cursor-pointer"
                        >
                            🧪 Lançar Ensaio
                        </button>
                    ) : card.stage === 'production' ? (
                        <button
                            onClick={() => openTestModal(card)}
                            className="w-full py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-bold transition cursor-pointer"
                        >
                            Adiantar Ensaio
                        </button>
                    ) : (
                        <button
                            onClick={() => openTestModal(card)}
                            className="w-full py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold flex items-center justify-center gap-1 transition cursor-pointer"
                        >
                            <PencilIcon className="h-3 w-3" />
                            <span>Ver / Editar Ensaio</span>
                        </button>
                    )}
                </div>
            </div>
        );
    };

    return (
        <div className="space-y-4">
            {/* Toast */}
            {toast && (
                <div
                    className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl shadow-lg text-sm font-semibold flex items-center gap-2 border ${
                        toast.type === 'success'
                            ? 'bg-emerald-600 text-white border-emerald-700'
                            : 'bg-red-600 text-white border-red-700'
                    }`}
                >
                    {toast.type === 'success' ? <CheckCircleIcon className="h-5 w-5" /> : <ExclamationIcon className="h-5 w-5" />}
                    <span>{toast.text}</span>
                </div>
            )}

            {/* DRAKO Live Station Panel */}
            {(() => {
                const shiftOpen = isDrakoShiftOpenToday(drakoState);
                return (
            <div className="bg-gradient-to-r from-[#0a1929] via-[#0F3F5C] to-[#134e6f] text-white rounded-2xl p-4 shadow-md border border-sky-400/20 space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                    <div className="flex items-start sm:items-center gap-3">
                        <div className={`w-12 h-12 rounded-2xl flex items-center justify-center text-2xl shrink-0 border ${
                            !shiftOpen
                                ? 'bg-slate-700/40 border-slate-500/40'
                                : drakoState.status === 'testing'
                                    ? 'bg-sky-500/25 border-sky-300/60 animate-pulse'
                                    : drakoState.status === 'stopped'
                                        ? 'bg-rose-500/25 border-rose-400/60'
                                        : 'bg-emerald-500/25 border-emerald-300/60'
                        }`}>
                            🔬
                        </div>
                        <div>
                            <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[11px] font-black uppercase tracking-wider text-sky-200">
                                    ESTAÇÃO DRAKO • LABORATÓRIO AO VIVO
                                </span>
                                {!shiftOpen ? (
                                    <span className="px-2 py-0.5 rounded-full bg-slate-600 text-slate-200 text-[10px] font-black uppercase">
                                        ⚫ TURNO ENCERRADO
                                    </span>
                                ) : drakoState.status === 'testing' && drakoState.activeTest ? (
                                    <span className="px-2 py-0.5 rounded-full bg-sky-400 text-slate-950 text-[10px] font-black uppercase">
                                        🔵 EM TESTE • {formatClock(nowMs - new Date(drakoState.activeTest.startedAt).getTime())}
                                    </span>
                                ) : drakoState.status === 'stopped' && drakoState.stopInfo ? (
                                    <span className="px-2 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-black uppercase">
                                        🔴 PARADA ({drakoState.stopInfo.reason}) • {formatClock(nowMs - new Date(drakoState.stopInfo.startedAt).getTime())}
                                    </span>
                                ) : (
                                    <span className="px-2 py-0.5 rounded-full bg-emerald-400 text-slate-950 text-[10px] font-black uppercase">
                                        🟢 LABORATÓRIO ABERTO {columns.waiting_lab.length > 0 ? `• ${columns.waiting_lab.length} NA FILA` : ''}
                                    </span>
                                )}
                            </div>
                            <h2 className="text-base sm:text-lg font-extrabold !text-white mt-0.5">
                                {!shiftOpen
                                    ? 'Clique em "Iniciar Turno" para abrir o Laboratório no Quadro PCP'
                                    : drakoState.status === 'testing' && drakoState.activeTest
                                        ? `Em Teste: Lote ${drakoState.activeTest.lote} (OP #${drakoState.activeTest.orderNumber} • Ø ${drakoState.activeTest.targetBitola}mm)`
                                        : drakoState.status === 'stopped' && drakoState.stopInfo
                                            ? `DRAKO Indisponível: ${drakoState.stopInfo.reason}`
                                            : `Técnico: ${drakoState.shiftOperator || currentUser?.username || 'Laboratório'} • Laboratório Aberto`}
                            </h2>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        {!shiftOpen ? (
                            <button
                                onClick={async () => {
                                    await updateDrako({
                                        ...drakoState,
                                        shiftOpen: true,
                                        shiftOperator: currentUser?.username || 'Laboratório',
                                        shiftStartedAt: new Date().toISOString(),
                                        status: 'idle',
                                        activeTest: null,
                                        stopInfo: null,
                                    });
                                    showToast('success', 'Turno do Laboratório iniciado! Aparecendo como ABERTO no Quadro PCP.');
                                }}
                                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-black shadow-md transition cursor-pointer"
                            >
                                🟢 Iniciar Turno Laboratório
                            </button>
                        ) : (
                            <>
                                {drakoState.status === 'testing' && (
                                    <button
                                        onClick={() => updateDrako({ ...drakoState, status: 'idle', activeTest: null })}
                                        className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition cursor-pointer"
                                    >
                                        ⏹️ Cancelar Teste
                                    </button>
                                )}
                                {drakoState.status === 'stopped' ? (
                                    <button
                                        onClick={() => updateDrako({ ...drakoState, status: 'idle', stopInfo: null })}
                                        className="px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-extrabold transition cursor-pointer"
                                    >
                                        🟢 Retomar DRAKO
                                    </button>
                                ) : (
                                    <button
                                        onClick={() => setIsStopModalOpen(true)}
                                        className="px-3 py-1.5 rounded-xl bg-amber-500/85 hover:bg-amber-500 text-slate-950 text-xs font-extrabold transition cursor-pointer"
                                    >
                                        ⏸️ Parada / Calibração
                                    </button>
                                )}
                                <button
                                    onClick={async () => {
                                        if (!window.confirm('Encerrar o turno do Laboratório agora?')) return;
                                        await updateDrako({
                                            ...drakoState,
                                            shiftOpen: false,
                                            status: 'idle',
                                            activeTest: null,
                                            stopInfo: null,
                                        });
                                        showToast('success', 'Turno do Laboratório encerrado.');
                                    }}
                                    className="px-3 py-1.5 rounded-xl bg-rose-600/85 hover:bg-rose-500 text-white text-xs font-bold transition cursor-pointer"
                                >
                                    🔴 Encerrar Turno
                                </button>
                            </>
                        )}
                        <button
                            onClick={() => loadAll(true)}
                            disabled={refreshing}
                            className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition cursor-pointer disabled:opacity-50"
                        >
                            {refreshing ? 'Atualizando...' : '🔄 Atualizar'}
                        </button>
                    </div>
                </div>

                {/* Live KPIs Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-white/15 text-xs">
                    <div className="bg-black/25 rounded-xl px-3 py-2">
                        <span className="text-[10px] text-sky-200/80 uppercase font-bold block">Ensaios Hoje</span>
                        <strong className="text-base font-black text-white">{todayStats.total}</strong>
                    </div>
                    <div className="bg-black/25 rounded-xl px-3 py-2">
                        <span className="text-[10px] text-emerald-300/90 uppercase font-bold block">Aprovados Hoje</span>
                        <strong className="text-base font-black text-emerald-300">
                            {todayStats.approved} {todayStats.total > 0 ? `(${Math.round((todayStats.approved / todayStats.total) * 100)}%)` : ''}
                        </strong>
                    </div>
                    <div className="bg-black/25 rounded-xl px-3 py-2">
                        <span className="text-[10px] text-rose-300/90 uppercase font-bold block">Reprovados (NC)</span>
                        <strong className="text-base font-black text-rose-300">{todayStats.rejected}</strong>
                    </div>
                    <div className="bg-black/25 rounded-xl px-3 py-2">
                        <span className="text-[10px] text-amber-200/90 uppercase font-bold block">Tempo Médio Ensaio</span>
                        <strong className="text-base font-black text-amber-200">
                            {todayStats.avgSec > 0 ? formatClock(todayStats.avgSec * 1000) : '—'}
                        </strong>
                    </div>
                </div>
            </div>
                );
            })()}

            {/* Filter Bar */}
            <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-sm flex flex-wrap items-center gap-2.5">
                <div className="relative flex-1 min-w-[180px] max-w-xs">
                    <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                        type="text"
                        value={searchTerm}
                        onChange={e => setSearchTerm(e.target.value)}
                        placeholder="Buscar lote, corrida ou OP..."
                        className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-[#0F3F5C]"
                    />
                </div>

                <div className="flex items-center gap-1.5 bg-sky-50 border border-sky-200 rounded-xl px-2.5 py-1">
                    <span className="text-[11px] font-extrabold text-[#0F3F5C] whitespace-nowrap">OPs a partir de:</span>
                    <input
                        type="date"
                        value={drakoState.kanbanStartDate}
                        onChange={e => {
                            if (e.target.value) {
                                updateDrako({ ...drakoState, kanbanStartDate: e.target.value });
                            }
                        }}
                        className="text-xs font-bold text-[#0F3F5C] bg-transparent outline-none cursor-pointer"
                        title="Mostra somente OPs a partir desta data (mantém a fila limpa sem lotes antigos)"
                    />
                </div>

                <select
                    value={opFilter}
                    onChange={e => setOpFilter(e.target.value)}
                    className="px-3 py-1.5 text-xs sm:text-sm border border-slate-200 rounded-xl bg-white font-semibold"
                >
                    <option value="ALL">Todas as OPs ({opOptions.length})</option>
                    {opOptions.map(([id, info]) => (
                        <option key={id} value={id}>
                            OP #{info.orderNumber} • {info.machine} • {info.bitola}mm
                        </option>
                    ))}
                </select>

                <select
                    value={bitolaFilter}
                    onChange={e => setBitolaFilter(e.target.value)}
                    className="px-3 py-1.5 text-xs sm:text-sm border border-slate-200 rounded-xl bg-white font-semibold"
                >
                    <option value="ALL">Todas Bitolas</option>
                    {bitolaOptions.map(b => (
                        <option key={b} value={b}>Ø {b} mm</option>
                    ))}
                </select>

                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 ml-auto cursor-pointer">
                    <input
                        type="checkbox"
                        checked={showCompletedOps}
                        onChange={e => setShowCompletedOps(e.target.checked)}
                        className="accent-[#0F3F5C]"
                    />
                    Incluir OPs finalizadas
                </label>
            </div>

            {/* 4-Column Kanban Board */}
            {loading ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500">
                    Carregando quadro Kanban de ensaios...
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
                    {/* Col 1: Na Trefila */}
                    <div className="bg-slate-100/80 rounded-2xl border border-slate-200 p-3 space-y-3">
                        <div className="flex items-center justify-between px-1">
                            <div className="flex items-center gap-2">
                                <span className="w-2.5 h-2.5 rounded-full bg-blue-600" />
                                <h3 className="text-xs font-black uppercase text-slate-700">1. Na Trefila</h3>
                            </div>
                            <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 text-xs font-extrabold">
                                {columns.production.length}
                            </span>
                        </div>
                        <div className="space-y-2.5 max-h-[65vh] overflow-y-auto pr-0.5">
                            {columns.production.length === 0 ? (
                                <div className="text-xs text-slate-400 text-center py-6">Nenhum lote aguardando produção.</div>
                            ) : (
                                columns.production.map(renderCard)
                            )}
                        </div>
                    </div>

                    {/* Col 2: Aguardando Laboratório */}
                    <div className="bg-amber-50/70 rounded-2xl border border-amber-200 p-3 space-y-3">
                        <div className="flex items-center justify-between px-1">
                            <div className="flex items-center gap-2">
                                <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse" />
                                <h3 className="text-xs font-black uppercase text-amber-900">2. Aguardando Lab</h3>
                            </div>
                            <span className="px-2 py-0.5 rounded-full bg-amber-200 text-amber-900 text-xs font-extrabold">
                                {columns.waiting_lab.length}
                            </span>
                        </div>
                        <div className="space-y-2.5 max-h-[65vh] overflow-y-auto pr-0.5">
                            {columns.waiting_lab.length === 0 ? (
                                <div className="text-xs text-amber-700/70 text-center py-6">
                                    ✓ Fila zerada! Todos os lotes pesados já foram ensaiados.
                                </div>
                            ) : (
                                columns.waiting_lab.map(renderCard)
                            )}
                        </div>
                    </div>

                    {/* Col 3: Aprovados */}
                    <div className="bg-emerald-50/60 rounded-2xl border border-emerald-200 p-3 space-y-3">
                        <div className="flex items-center justify-between px-1">
                            <div className="flex items-center gap-2">
                                <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
                                <h3 className="text-xs font-black uppercase text-emerald-900">3. Aprovados (OK)</h3>
                            </div>
                            <span className="px-2 py-0.5 rounded-full bg-emerald-200 text-emerald-900 text-xs font-extrabold">
                                {columns.approved.length}
                            </span>
                        </div>
                        <div className="space-y-2.5 max-h-[65vh] overflow-y-auto pr-0.5">
                            {columns.approved.length === 0 ? (
                                <div className="text-xs text-slate-400 text-center py-6">Nenhum lote aprovado ainda.</div>
                            ) : (
                                columns.approved.map(renderCard)
                            )}
                        </div>
                    </div>

                    {/* Col 4: Reprovados NC */}
                    <div className="bg-red-50/60 rounded-2xl border border-red-200 p-3 space-y-3">
                        <div className="flex items-center justify-between px-1">
                            <div className="flex items-center gap-2">
                                <span className="w-2.5 h-2.5 rounded-full bg-red-600" />
                                <h3 className="text-xs font-black uppercase text-red-900">4. Reprovados (NC)</h3>
                            </div>
                            <span className="px-2 py-0.5 rounded-full bg-red-200 text-red-900 text-xs font-extrabold">
                                {columns.rejected.length}
                            </span>
                        </div>
                        <div className="space-y-2.5 max-h-[65vh] overflow-y-auto pr-0.5">
                            {columns.rejected.length === 0 ? (
                                <div className="text-xs text-slate-400 text-center py-6">Nenhuma não conformidade.</div>
                            ) : (
                                columns.rejected.map(renderCard)
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL DE ENSAIO DO LABORATÓRIO */}
            {activeCard && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl max-h-[92vh] overflow-y-auto border border-slate-200">
                        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white z-10">
                            <div>
                                <h3 className="text-base font-extrabold text-[#0F3F5C]">
                                    🧪 Ensaio de Liberação — Lote {activeCard.lote}
                                </h3>
                                <p className="text-xs text-slate-500">
                                    OP #{activeCard.orderNumber} • {activeCard.machine} • Bitola Ø {activeCard.targetBitola} mm
                                </p>
                            </div>
                            <button
                                onClick={() => setActiveCard(null)}
                                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
                            >
                                <XIcon className="h-5 w-5" />
                            </button>
                        </div>

                        <form onSubmit={handleSaveTest} className="p-5 space-y-4">
                            {/* Dados puxados automaticamente da OP */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs">
                                <div>
                                    <span className="text-[10px] text-slate-400 uppercase font-bold block">Corrida</span>
                                    <strong className="text-slate-800">{activeCard.corrida || '—'}</strong>
                                </div>
                                <div>
                                    <span className="text-[10px] text-slate-400 uppercase font-bold block">Fornecedor</span>
                                    <strong className="text-slate-800 truncate block">{activeCard.fornecedor || '—'}</strong>
                                </div>
                                <div>
                                    <span className="text-[10px] text-slate-400 uppercase font-bold block">Peso Etiqueta</span>
                                    <strong className="text-slate-800">{activeCard.pesoEtiqueta > 0 ? `${formatNumBR(activeCard.pesoEtiqueta, 0)} kg` : '—'}</strong>
                                </div>
                                <div>
                                    <span className="text-[10px] text-slate-400 uppercase font-bold block">Peso Balança</span>
                                    <strong className="text-emerald-700">{activeCard.pesoBalanca !== null ? `${formatNumBR(activeCard.pesoBalanca, 0)} kg` : '—'}</strong>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Data Ensaio *</label>
                                    <input
                                        type="date"
                                        required
                                        value={fDate}
                                        onChange={e => setFDate(e.target.value)}
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Massa Linear (kg/m) *</label>
                                    <input
                                        type="text"
                                        required
                                        value={fMassaLinear}
                                        onChange={e => {
                                            setFMassaLinear(e.target.value);
                                            const m = parsePtNumber(e.target.value);
                                            if (m > 0) {
                                                setFBitolaMm(calcDiameterFromLinearMass(m).toFixed(2).replace('.', ','));
                                            }
                                        }}
                                        placeholder="Ex: 0,1045"
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-bold"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Bitola (mm)</label>
                                    <input
                                        type="text"
                                        value={fBitolaMm}
                                        onChange={e => setFBitolaMm(e.target.value)}
                                        placeholder="Auto"
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-slate-50 font-semibold"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">LE — Escoamento (MPa) *</label>
                                    <input
                                        type="text"
                                        required
                                        value={fLE}
                                        onChange={e => {
                                            setFLE(e.target.value);
                                            const leV = parsePtNumber(e.target.value);
                                            const lrV = parsePtNumber(fLR);
                                            if (leV > 0 && lrV > 0) {
                                                setFRelacao((lrV / leV).toFixed(4).replace('.', ','));
                                            }
                                        }}
                                        placeholder="≥ 600"
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-bold"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">LR / RT — Tração (MPa) *</label>
                                    <input
                                        type="text"
                                        required
                                        value={fLR}
                                        onChange={e => {
                                            setFLR(e.target.value);
                                            const leV = parsePtNumber(fLE);
                                            const lrV = parsePtNumber(e.target.value);
                                            if (leV > 0 && lrV > 0) {
                                                setFRelacao((lrV / leV).toFixed(4).replace('.', ','));
                                            }
                                        }}
                                        placeholder="≥ 660"
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-bold"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Relação (RT/LE)</label>
                                    <input
                                        type="text"
                                        value={fRelacao}
                                        onChange={e => setFRelacao(e.target.value)}
                                        placeholder="Auto (≥ 1,05)"
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-slate-50 font-semibold"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Alongamento (%) *</label>
                                    <input
                                        type="text"
                                        required
                                        value={fAlongamento}
                                        onChange={e => setFAlongamento(e.target.value)}
                                        placeholder="≥ 5,0"
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-bold"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Dobramento *</label>
                                    <select
                                        value={fDobramento}
                                        onChange={e => setFDobramento(e.target.value as 'C' | 'NC')}
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white font-bold"
                                    >
                                        <option value="C">C — Conforme</option>
                                        <option value="NC">NC — Não Conforme</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Caract. Geom. *</label>
                                    <select
                                        value={fCaractGeom}
                                        onChange={e => setFCaractGeom(e.target.value as 'C' | 'NC')}
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white font-bold"
                                    >
                                        <option value="C">C — Conforme</option>
                                        <option value="NC">NC — Não Conforme</option>
                                    </select>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Verif. Marcação *</label>
                                    <select
                                        value={fVerifMarc}
                                        onChange={e => setFVerifMarc(e.target.value as 'C' | 'NC')}
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white font-bold"
                                    >
                                        <option value="C">C — Conforme</option>
                                        <option value="NC">NC — Não Conforme</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">Observações (Opcional)</label>
                                    <input
                                        type="text"
                                        value={fNotes}
                                        onChange={e => setFNotes(e.target.value)}
                                        placeholder="Ex: Amostra ponta inicial..."
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                                    />
                                </div>
                            </div>

                            {/* Live validation banner */}
                            {liveEval && (
                                <div
                                    className={`p-3 rounded-xl text-xs font-bold border ${
                                        liveEval.approved
                                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                            : 'bg-red-50 border-red-200 text-red-800'
                                    }`}
                                >
                                    {liveEval.approved ? (
                                        <span>✓ APROVADO (ABNT NBR 7480) — Ao salvar, libera na Ficha OP #{activeCard.orderNumber} e grava no Controle Estatístico (QLP).</span>
                                    ) : (
                                        <span>✕ REPROVADO (NC): {liveEval.failedReasons.join(' • ')}</span>
                                    )}
                                </div>
                            )}

                            <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
                                {activeCard.test ? (
                                    <button
                                        type="button"
                                        onClick={() => handleDeleteTest(activeCard)}
                                        className="px-3 py-2 rounded-xl text-xs font-bold text-red-600 hover:bg-red-50 flex items-center gap-1"
                                    >
                                        <TrashIcon className="h-4 w-4" />
                                        <span>Excluir Ensaio</span>
                                    </button>
                                ) : (
                                    <div />
                                )}

                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setActiveCard(null)}
                                        className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100"
                                    >
                                        Cancelar
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={savingTest}
                                        className="px-5 py-2 rounded-xl bg-[#0F3F5C] hover:bg-[#1a557a] text-white text-sm font-bold shadow-md disabled:opacity-50"
                                    >
                                        {savingTest ? 'Salvando...' : 'Salvar & Sincronizar'}
                                    </button>
                                </div>
                            </div>
                        </form>
                    </div>
                </div>
            )}
            {/* MODAL: PARADA / CALIBRAÇÃO DRAKO */}
            {isStopModalOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md border border-slate-200 overflow-hidden">
                        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                            <h3 className="text-base font-extrabold text-rose-700">⏸️ Registrar Parada — DRAKO</h3>
                            <button onClick={() => setIsStopModalOpen(false)} className="p-1 text-slate-400 hover:bg-slate-100 rounded-lg">
                                <XIcon className="h-5 w-5" />
                            </button>
                        </div>
                        <div className="p-5 space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Motivo da Parada / Indisponibilidade</label>
                                <select
                                    value={stopReason}
                                    onChange={e => setStopReason(e.target.value)}
                                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white font-semibold"
                                >
                                    <option value="Calibração">Calibração</option>
                                    <option value="Manutenção Preventiva">Manutenção Preventiva</option>
                                    <option value="Manutenção Corretiva / Garra">Manutenção Corretiva / Garra</option>
                                    <option value="Aguardando Amostra">Aguardando Amostra</option>
                                    <option value="Intervalo / Turno">Intervalo / Turno</option>
                                    <option value="Outro">Outro</option>
                                </select>
                            </div>
                            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setIsStopModalOpen(false)}
                                    className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="button"
                                    onClick={async () => {
                                        await updateDrako({
                                            ...drakoState,
                                            status: 'stopped',
                                            activeTest: null,
                                            stopInfo: {
                                                reason: stopReason,
                                                operator: currentUser?.username || 'Laboratório',
                                                startedAt: new Date().toISOString(),
                                            },
                                        });
                                        setIsStopModalOpen(false);
                                        showToast('success', `DRAKO marcada como parada (${stopReason}).`);
                                    }}
                                    className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-bold"
                                >
                                    Confirmar Parada
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default LabKanbanBoard;
