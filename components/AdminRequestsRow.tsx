import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabaseClient';
import { RequestsSafetySvg } from './AdminLaneIcons';
import type { Page, User } from '../types';
import type { AdminProcessPhase } from '../services/adminProcessService';
import {
    EpiRequest,
    copyRequestsImageForWhatsApp,
    getEpiRequestAdmStage,
    loadEpiRequests,
    printRequestsListDocument,
    saveEpiRequests,
} from '../services/epiRequestService';

interface AdminRequestsRowProps {
    currentUser: User | null;
    activePhases: AdminProcessPhase[];
    gridColsStyle: React.CSSProperties;
    searchTerm: string;
    setPage: (page: Page) => void;
    showNotification: (message: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

interface GroupedRequestCard {
    key: string;
    kind: 'epi_batch' | 'part_item';
    stage: 'chegada' | 'solicitado' | 'entregue';
    title: string;
    subtitle: string;
    sentTo: string;
    items: EpiRequest[];
    isUrgent: boolean;
    isTuesdayAlert: boolean;
    sortTime: number;
}

const PHASE_CELL_BG: Record<AdminProcessPhase, string> = {
    abertura: 'bg-slate-50/45',
    producao: 'bg-slate-50/25',
    fechamento: 'bg-orange-50/25',
    concluido: 'bg-emerald-50/35',
};

const PHASE_CARD_ACCENT: Record<AdminProcessPhase, string> = {
    abertura: 'border-l-4 border-l-[#DC2626]',
    producao: 'border-l-4 border-l-[#0056D2]',
    fechamento: 'border-l-4 border-l-[#EA580C]',
    concluido: 'border-l-4 border-l-[#15803D]',
};

const AdminRequestsRow: React.FC<AdminRequestsRowProps> = ({
    currentUser,
    activePhases,
    gridColsStyle,
    searchTerm,
    setPage,
    showNotification,
}) => {
    const [requests, setRequests] = useState<EpiRequest[]>([]);
    const [queueIdxByPhase, setQueueIdxByPhase] = useState<Record<string, number>>({});
    const [detailCard, setDetailCard] = useState<GroupedRequestCard | null>(null);
    const [selectedDeliverIds, setSelectedDeliverIds] = useState<Set<string>>(new Set());
    const [admNoteInput, setAdmNoteInput] = useState('');

    const userName = currentUser?.username || 'gestor';

    useEffect(() => {
        let mounted = true;
        loadEpiRequests().then((list) => {
            if (mounted) setRequests(list);
        });

        const channel = supabase
            .channel('admin-requests-row-realtime')
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'pcp_shift_config', filter: 'id=eq.epi_requests_v1' },
                async () => {
                    const fresh = await loadEpiRequests();
                    if (mounted) setRequests(fresh);
                }
            )
            .subscribe();

        return () => {
            mounted = false;
            supabase.removeChannel(channel);
        };
    }, []);

    const persistRequests = async (next: EpiRequest[]) => {
        setRequests(next);
        await saveEpiRequests(next);
    };

    // Verifica se hoje é Terça-feira (day === 2) ou se há EPI pendente há >= 7 dias
    const isTodayTuesday = new Date().getDay() === 2;

    const cardsByStage = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        const filtered = requests.filter((r) => {
            if (!q) return true;
            const hay = `${r.employeeName} ${r.item} ${r.machine || ''} ${r.sector || ''} ${r.admBatchLabel || ''}`.toLowerCase();
            return hay.includes(q);
        });

        const chegadaCards: GroupedRequestCard[] = [];
        const solicitadoCards: GroupedRequestCard[] = [];
        const entregueCards: GroupedRequestCard[] = [];

        // 1. CHEGADA — EPIs agrupados no Lote Semanal da Terça-feira + Peças imediatas
        const openEpis = filtered.filter(
            (r) => (r.requestType || 'epi') === 'epi' && getEpiRequestAdmStage(r) === 'chegada'
        );
        if (openEpis.length > 0) {
            const oldestMs = Math.min(...openEpis.map((e) => new Date(e.requestedAt).getTime() || Date.now()));
            const daysOld = Math.floor((Date.now() - oldestMs) / (1000 * 60 * 60 * 24));
            const isOverdue = isTodayTuesday || daysOld >= 7;
            chegadaCards.push({
                key: 'epi-open-batch',
                kind: 'epi_batch',
                stage: 'chegada',
                title: `Lote EPIs (${openEpis.length} ${openEpis.length === 1 ? 'pedido' : 'pedidos'})`,
                subtitle: isTodayTuesday
                    ? 'HOJE É TERÇA! Fechar e enviar p/ Téc. Segurança'
                    : daysOld >= 7
                        ? `Pendente há ${daysOld}d • Enviar p/ Téc. Segurança`
                        : 'Fechamento toda Terça-feira → Téc. Segurança',
                sentTo: 'Técnico de Segurança',
                items: openEpis,
                isUrgent: openEpis.some((e) => e.priority === 'Urgente'),
                isTuesdayAlert: isOverdue,
                sortTime: Date.now() + (isOverdue ? 10_000_000 : 0),
            });
        }

        const openParts = filtered
            .filter((r) => r.requestType === 'peca_ferramenta' && getEpiRequestAdmStage(r) === 'chegada')
            .sort((a, b) => {
                if (a.priority === 'Urgente' && b.priority !== 'Urgente') return -1;
                if (b.priority === 'Urgente' && a.priority !== 'Urgente') return 1;
                return new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime();
            });
        openParts.forEach((p) => {
            chegadaCards.push({
                key: `part-open-${p.id}`,
                kind: 'part_item',
                stage: 'chegada',
                title: `${p.quantity}x ${p.item}`,
                subtitle: `${p.employeeName}${p.machine ? ` • ${p.machine}` : p.sector ? ` • ${p.sector}` : ''}`,
                sentTo: 'Compras',
                items: [p],
                isUrgent: p.priority === 'Urgente',
                isTuesdayAlert: false,
                sortTime: new Date(p.requestedAt).getTime() + (p.priority === 'Urgente' ? 20_000_000 : 0),
            });
        });
        chegadaCards.sort((a, b) => b.sortTime - a.sortTime);

        // 2. SOLICITADO — EPIs agrupados por admBatchId + Peças individuais
        const solicitedEpis = filtered.filter(
            (r) => (r.requestType || 'epi') === 'epi' && getEpiRequestAdmStage(r) === 'solicitado'
        );
        const epiBatchMap = new Map<string, EpiRequest[]>();
        solicitedEpis.forEach((e) => {
            const bKey = e.admBatchId || 'epi-solicitado-geral';
            const list = epiBatchMap.get(bKey) || [];
            list.push(e);
            epiBatchMap.set(bKey, list);
        });
        epiBatchMap.forEach((batchItems, bKey) => {
            const first = batchItems[0];
            solicitadoCards.push({
                key: `epi-sol-${bKey}`,
                kind: 'epi_batch',
                stage: 'solicitado',
                title: `${first.admBatchLabel || 'Lote EPI'} (${batchItems.length})`,
                subtitle: `Enviado p/ Técnico de Segurança`,
                sentTo: 'Técnico de Segurança',
                items: batchItems,
                isUrgent: batchItems.some((e) => e.priority === 'Urgente'),
                isTuesdayAlert: false,
                sortTime: new Date(first.admRequestedAt || first.requestedAt).getTime(),
            });
        });

        const solicitedParts = filtered.filter(
            (r) => r.requestType === 'peca_ferramenta' && getEpiRequestAdmStage(r) === 'solicitado'
        );
        solicitedParts.forEach((p) => {
            solicitadoCards.push({
                key: `part-sol-${p.id}`,
                kind: 'part_item',
                stage: 'solicitado',
                title: `${p.quantity}x ${p.item}`,
                subtitle: `${p.employeeName} • Compras`,
                sentTo: 'Compras',
                items: [p],
                isUrgent: p.priority === 'Urgente',
                isTuesdayAlert: false,
                sortTime: new Date(p.admRequestedAt || p.requestedAt).getTime(),
            });
        });
        solicitadoCards.sort((a, b) => b.sortTime - a.sortTime);

        // 3. ENTREGUE — últimos lotes de EPI e peças entregues
        const deliveredEpis = filtered.filter(
            (r) => (r.requestType || 'epi') === 'epi' && getEpiRequestAdmStage(r) === 'entregue'
        );
        const delEpiMap = new Map<string, EpiRequest[]>();
        deliveredEpis.forEach((e) => {
            const dtDay = (e.deliveredAt || e.requestedAt).slice(0, 10);
            const bKey = e.admBatchId || `epi-del-${dtDay}`;
            const list = delEpiMap.get(bKey) || [];
            list.push(e);
            delEpiMap.set(bKey, list);
        });
        delEpiMap.forEach((batchItems, bKey) => {
            const first = batchItems[0];
            const dtBr = (first.deliveredAt || first.requestedAt).slice(0, 10).split('-').reverse().join('/');
            entregueCards.push({
                key: `epi-del-${bKey}`,
                kind: 'epi_batch',
                stage: 'entregue',
                title: `${first.admBatchLabel || `EPIs ${dtBr}`} (${batchItems.length})`,
                subtitle: `Entregue em ${dtBr}`,
                sentTo: 'Técnico de Segurança',
                items: batchItems,
                isUrgent: false,
                isTuesdayAlert: false,
                sortTime: new Date(first.deliveredAt || first.requestedAt).getTime(),
            });
        });

        const deliveredParts = filtered
            .filter((r) => r.requestType === 'peca_ferramenta' && getEpiRequestAdmStage(r) === 'entregue')
            .slice(0, 15);
        deliveredParts.forEach((p) => {
            const dtBr = (p.deliveredAt || p.requestedAt).slice(0, 10).split('-').reverse().join('/');
            entregueCards.push({
                key: `part-del-${p.id}`,
                kind: 'part_item',
                stage: 'entregue',
                title: `${p.quantity}x ${p.item}`,
                subtitle: `${p.employeeName} • Entregue ${dtBr}`,
                sentTo: 'Compras',
                items: [p],
                isUrgent: false,
                isTuesdayAlert: false,
                sortTime: new Date(p.deliveredAt || p.requestedAt).getTime(),
            });
        });
        entregueCards.sort((a, b) => b.sortTime - a.sortTime);

        return { chegada: chegadaCards, solicitado: solicitadoCards, entregue: entregueCards };
    }, [requests, searchTerm, isTodayTuesday]);

    const openTotalCount = requests.filter((r) => getEpiRequestAdmStage(r) === 'chegada').length;
    const solicitedTotalCount = requests.filter((r) => getEpiRequestAdmStage(r) === 'solicitado').length;

    const handleCopyWhatsApp = async (card: GroupedRequestCard) => {
        try {
            const res = await copyRequestsImageForWhatsApp(
                card.kind === 'epi_batch' ? `Requisição de EPIs — ${card.title}` : `Requisição de Peça / Ferramenta`,
                card.sentTo,
                card.items,
                userName
            );
            if (res === 'copied') {
                showNotification('🖼️ Imagem oficial copiada! Agora dê Ctrl+V no WhatsApp.', 'success');
            } else {
                showNotification('📥 Imagem oficial baixada! Envie o arquivo PNG no WhatsApp.', 'info');
            }
        } catch {
            showNotification('Não foi possível gerar a imagem para o WhatsApp.', 'error');
        }
    };

    const handlePrintCard = (card: GroupedRequestCard) => {
        printRequestsListDocument(
            card.kind === 'epi_batch' ? `Requisição de EPIs — ${card.title}` : `Requisição de Peça / Ferramenta`,
            card.sentTo,
            card.items,
            userName
        );
    };

    const handleAdvanceToSolicitado = async (card: GroupedRequestCard, note?: string) => {
        const nowIso = new Date().toISOString();
        const todayShort = nowIso.slice(0, 10).split('-').reverse().slice(0, 2).join('/');
        const batchId = card.kind === 'epi_batch' ? `EPI-${Date.now()}` : undefined;
        const batchLabel = card.kind === 'epi_batch' ? `Lote EPI ${todayShort}` : undefined;
        const ids = new Set(card.items.map((i) => i.id));

        const next = requests.map((r) =>
            ids.has(r.id)
                ? {
                      ...r,
                      admStage: 'solicitado' as const,
                      admBatchId: batchId || r.admBatchId,
                      admBatchLabel: batchLabel || r.admBatchLabel,
                      admRequestedAt: nowIso,
                      admRequestedBy: userName,
                      admSentTo: card.sentTo,
                      admNote: note?.trim() || r.admNote,
                  }
                : r
        );
        await persistRequests(next);
        setDetailCard(null);
        setAdmNoteInput('');
        showNotification(
            card.kind === 'epi_batch'
                ? `📤 Lote de ${card.items.length} EPI(s) fechado e enviado p/ Técnico de Segurança!`
                : `🛒 Peça enviada p/ Compras!`,
            'success'
        );
    };

    const handleMarkDelivered = async (card: GroupedRequestCard, onlyIds?: Set<string>) => {
        const nowIso = new Date().toISOString();
        const targetIds = onlyIds && onlyIds.size > 0 ? onlyIds : new Set(card.items.map((i) => i.id));
        const deliveredCount = card.items.filter((i) => targetIds.has(i.id)).length;
        if (deliveredCount === 0) {
            showNotification('Marque pelo menos 1 item que foi entregue.', 'warning');
            return;
        }
        const next = requests.map((r) =>
            targetIds.has(r.id)
                ? {
                      ...r,
                      status: 'entregue' as const,
                      admStage: 'entregue' as const,
                      deliveredAt: nowIso,
                      deliveredBy: userName,
                  }
                : r
        );
        await persistRequests(next);
        setSelectedDeliverIds(new Set());
        setDetailCard(null);
        const remainingCount = card.items.length - deliveredCount;
        showNotification(
            remainingCount > 0
                ? `✅ ${deliveredCount} de ${card.items.length} entregue(s)! Os outros ${remainingCount} continuam em Solicitado.`
                : `✅ Todos os ${deliveredCount} pedido(s) marcados como ENTREGUE!`,
            'success'
        );
    };

    const handleMarkSingleItemDelivered = async (itemId: string) => {
        const nowIso = new Date().toISOString();
        const next = requests.map((r) =>
            r.id === itemId
                ? {
                      ...r,
                      status: 'entregue' as const,
                      admStage: 'entregue' as const,
                      deliveredAt: nowIso,
                      deliveredBy: userName,
                  }
                : r
        );
        await persistRequests(next);
        if (detailCard) {
            const remaining = detailCard.items.filter((i) => i.id !== itemId);
            if (remaining.length === 0) setDetailCard(null);
            else setDetailCard({ ...detailCard, items: remaining });
        }
        showNotification('✅ Item marcado como entregue!', 'success');
    };

    return (
        <>
            {/* Linha Fixa: 🦺🔧 REQUISIÇÕES (3 Etapas: Chegada -> Solicitado -> Entregue) */}
            <div className="grid items-stretch" style={gridColsStyle}>
                {/* Bloco Colorido Fixo à Esquerda — Vermelho Carmesim Vivo + Capacete SVG */}
                <div className="bg-gradient-to-br from-[#B91C1C] via-[#DC2626] to-[#EF4444] text-white p-2 flex flex-col justify-between gap-1 border-r border-slate-200">
                    <div>
                        <div className="text-[11px] font-black tracking-wide uppercase leading-tight">
                            REQUISIÇÕES
                        </div>
                        <div className="text-[9.5px] font-semibold text-white/85 mt-0.5">
                            {openTotalCount} novas • {solicitedTotalCount} solic.
                        </div>
                    </div>
                    <div className="flex items-center justify-center py-0.5 text-white/95">
                        <RequestsSafetySvg className="w-10 h-7" />
                    </div>
                    <button
                        type="button"
                        onClick={() => setPage('epiRequests')}
                        className="w-full py-0.5 px-1.5 rounded-md bg-black/20 hover:bg-black/30 border border-white/20 text-white text-[9px] font-black uppercase tracking-wide transition cursor-pointer text-center"
                    >
                        Abrir Lista
                    </button>
                </div>

                {/* Células das 4 Colunas (3 Etapas: Abertura=Chegada, Produção=Solicitado, Fechamento=vazio, Concluído=Entregue) */}
                {activePhases.map((phase) => {
                    if (phase === 'fechamento') {
                        return (
                            <div
                                key={phase}
                                className={`${PHASE_CELL_BG[phase]} p-1 border-r border-slate-200/80 flex items-center justify-center min-h-[66px]`}
                            >
                                <span className="text-[9.5px] font-semibold text-slate-300 select-none">
                                    — 3 Etapas (1→2→3) —
                                </span>
                            </div>
                        );
                    }

                    const stageKey = phase === 'abertura' ? 'chegada' : phase === 'producao' ? 'solicitado' : 'entregue';
                    const cellCards = cardsByStage[stageKey];
                    const totalInCell = cellCards.length;
                    const rawIdx = queueIdxByPhase[phase] || 0;
                    const safeIdx = totalInCell > 0 ? Math.min(rawIdx, totalInCell - 1) : 0;
                    const card = cellCards[safeIdx];

                    if (!card) {
                        return (
                            <div
                                key={phase}
                                className={`${PHASE_CELL_BG[phase]} p-1 border-r border-slate-200/80 flex items-center justify-center min-h-[66px]`}
                            >
                                <span className="text-[10px] font-semibold text-slate-300 select-none">
                                    — {stageKey === 'chegada' ? 'Sem pedidos novos' : stageKey === 'solicitado' ? 'Nenhuma solicitada' : 'Nenhuma entregue'} —
                                </span>
                            </div>
                        );
                    }

                    return (
                        <div
                            key={phase}
                            className={`${PHASE_CELL_BG[phase]} p-1 border-r border-slate-200/80 flex flex-col justify-between gap-1 min-h-[66px]`}
                        >
                            <div
                                className={`bg-white rounded-lg border ${
                                    card.isUrgent || card.isTuesdayAlert ? 'border-rose-400 ring-1 ring-rose-300' : 'border-slate-200'
                                } ${PHASE_CARD_ACCENT[phase]} p-1.5 shadow-sm hover:shadow transition flex flex-col justify-between gap-1 flex-1`}
                            >
                                <div>
                                    {/* Topo: Tipo + Alerta */}
                                    <div className="flex items-center justify-between gap-1 mb-0.5">
                                        <span
                                            className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                                                card.kind === 'epi_batch'
                                                    ? 'bg-amber-100 text-amber-900'
                                                    : 'bg-sky-100 text-sky-900'
                                            }`}
                                        >
                                            {card.kind === 'epi_batch' ? '🦺 EPI • Terça' : '🔧 Peça • Imediato'}
                                        </span>
                                        {card.isUrgent && card.stage !== 'entregue' && (
                                            <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[8.5px] font-black animate-pulse">
                                                🚨 URGENTE
                                            </span>
                                        )}
                                        {card.isTuesdayAlert && card.stage === 'chegada' && (
                                            <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[8.5px] font-black animate-pulse">
                                                🔔 FECHAR TERÇA
                                            </span>
                                        )}
                                    </div>

                                    {/* Título + Subtítulo */}
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setAdmNoteInput(card.items[0]?.admNote || '');
                                            setSelectedDeliverIds(new Set());
                                            setDetailCard(card);
                                        }}
                                        className="w-full text-left group cursor-pointer"
                                    >
                                        <div className="text-xs font-black text-slate-900 group-hover:text-rose-700 truncate">
                                            {card.title}
                                        </div>
                                        <div className="text-[10px] font-semibold text-slate-500 truncate mt-0.5">
                                            {card.subtitle}
                                        </div>
                                    </button>
                                </div>

                                {/* Botões de Ação */}
                                <div className="flex items-center gap-1 pt-1 border-t border-slate-100">
                                    <button
                                        type="button"
                                        onClick={() => handleCopyWhatsApp(card)}
                                        className="px-1.5 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[10px] font-black cursor-pointer"
                                        title="Copiar lista pronta para WhatsApp"
                                    >
                                        📋
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handlePrintCard(card)}
                                        className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold cursor-pointer"
                                        title="Imprimir requisição em A4"
                                    >
                                        🖨️
                                    </button>

                                    {card.stage === 'chegada' && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setAdmNoteInput('');
                                                setDetailCard(card);
                                            }}
                                            className={`flex-1 py-1 px-2 rounded text-[10px] font-black transition cursor-pointer truncate ${
                                                card.kind === 'epi_batch'
                                                    ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                                                    : 'bg-sky-600 hover:bg-sky-500 text-white'
                                            }`}
                                        >
                                            {card.kind === 'epi_batch' ? '📤 Fechar → Segur. ›' : '🛒 Pedir Compras ›'}
                                        </button>
                                    )}

                                    {card.stage === 'solicitado' && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (card.items.length <= 1) {
                                                    handleMarkDelivered(card);
                                                } else {
                                                    setSelectedDeliverIds(new Set());
                                                    setDetailCard(card);
                                                }
                                            }}
                                            className="flex-1 py-1 px-2 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black transition cursor-pointer truncate"
                                        >
                                            {card.items.length > 1 ? `✅ Entregar (${card.items.length}) ›` : '✅ Entregue ›'}
                                        </button>
                                    )}

                                    {card.stage === 'entregue' && (
                                        <button
                                            type="button"
                                            onClick={() => setDetailCard(card)}
                                            className="flex-1 py-1 px-2 rounded bg-emerald-100 hover:bg-emerald-200 text-emerald-900 text-[10px] font-black transition cursor-pointer truncate"
                                        >
                                            ✅ Ver Itens
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Fila quando houver mais de 1 card na coluna */}
                            {totalInCell > 1 && (
                                <div className="flex items-center justify-between gap-1 bg-slate-900 text-white rounded-md px-1.5 py-0.5 text-[9.5px] font-black">
                                    <span>
                                        📚 Fila: +{totalInCell - 1} ({safeIdx + 1}/{totalInCell})
                                    </span>
                                    <div className="flex items-center gap-0.5">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setQueueIdxByPhase((p) => ({
                                                    ...p,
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
                                                setQueueIdxByPhase((p) => ({
                                                    ...p,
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

            {/* MODAL DE DETALHES / FECHAMENTO / WHATSAPP / IMPRESSÃO */}
            {detailCard && (
                <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200">
                        <div
                            className={`px-5 py-4 text-white flex items-center justify-between shrink-0 ${
                                detailCard.kind === 'epi_batch'
                                    ? 'bg-gradient-to-r from-amber-600 to-orange-600'
                                    : 'bg-gradient-to-r from-sky-700 to-indigo-700'
                            }`}
                        >
                            <div>
                                <div className="text-[10px] font-black uppercase tracking-wider text-white/85">
                                    {detailCard.stage === 'chegada'
                                        ? 'Etapa 1/3 • Chegada'
                                        : detailCard.stage === 'solicitado'
                                            ? 'Etapa 2/3 • Solicitado'
                                            : 'Etapa 3/3 • Entregue'}{' '}
                                    • Destino: {detailCard.sentTo}
                                </div>
                                <h2 className="text-lg font-black !text-white">
                                    {detailCard.kind === 'epi_batch' ? '🦺 ' : '🔧 '}
                                    {detailCard.title}
                                </h2>
                            </div>
                            <button
                                type="button"
                                onClick={() => setDetailCard(null)}
                                className="text-white/80 hover:text-white text-2xl font-black px-2 cursor-pointer"
                            >
                                ×
                            </button>
                        </div>

                        <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
                            {/* Lista de Itens do Card / Lote (com checkboxes p/ entrega parcial quando em Solicitado) */}
                            <div className="border border-slate-200 rounded-xl overflow-hidden">
                                <div className="bg-slate-100 px-3 py-2 flex items-center justify-between gap-2 text-[11px] font-black uppercase text-slate-700">
                                    <span>
                                        {detailCard.stage === 'solicitado'
                                            ? `Marque os itens entregues (${selectedDeliverIds.size}/${detailCard.items.length} selecionados)`
                                            : `Itens da Requisição (${detailCard.items.length})`}
                                    </span>
                                    {detailCard.stage === 'solicitado' && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (selectedDeliverIds.size === detailCard.items.length) {
                                                    setSelectedDeliverIds(new Set());
                                                } else {
                                                    setSelectedDeliverIds(new Set(detailCard.items.map((i) => i.id)));
                                                }
                                            }}
                                            className="text-emerald-700 hover:underline cursor-pointer normal-case font-black"
                                        >
                                            {selectedDeliverIds.size === detailCard.items.length ? 'Desmarcar todos' : '✓ Selecionar todos'}
                                        </button>
                                    )}
                                </div>
                                <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto bg-white">
                                    {detailCard.items.map((it) => {
                                        const isChecked = selectedDeliverIds.has(it.id);
                                        return (
                                            <label
                                                key={it.id}
                                                className={`px-3 py-2.5 flex items-center justify-between gap-2.5 ${
                                                    detailCard.stage === 'solicitado' ? 'cursor-pointer' : ''
                                                } ${isChecked ? 'bg-emerald-50' : 'hover:bg-slate-50'}`}
                                            >
                                                <div className="flex items-start gap-2.5 min-w-0">
                                                    {detailCard.stage === 'solicitado' && (
                                                        <input
                                                            type="checkbox"
                                                            checked={isChecked}
                                                            onChange={() => {
                                                                setSelectedDeliverIds((prev) => {
                                                                    const next = new Set(prev);
                                                                    if (next.has(it.id)) next.delete(it.id);
                                                                    else next.add(it.id);
                                                                    return next;
                                                                });
                                                            }}
                                                            className="w-4 h-4 mt-0.5 accent-emerald-600 shrink-0"
                                                        />
                                                    )}
                                                    <div className="min-w-0">
                                                        <div className="font-black text-slate-900">
                                                            {it.quantity}x {it.item}
                                                            {it.size && (
                                                                <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                                                                    Tam/Det: {it.size}
                                                                </span>
                                                            )}
                                                            {it.priority === 'Urgente' && (
                                                                <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-black">
                                                                    🚨 URGENTE
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="text-[11px] text-slate-600 mt-0.5">
                                                            👤 <strong>{it.employeeName}</strong>
                                                            {it.machine ? ` • Máq: ${it.machine}` : it.sector ? ` • Setor: ${it.sector}` : ''}
                                                            {' • '}
                                                            {new Date(it.requestedAt).toLocaleDateString('pt-BR')}
                                                        </div>
                                                        {it.notes && (
                                                            <div className="text-[10.5px] text-slate-500 italic mt-0.5">
                                                                Obs.: {it.notes}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                                {detailCard.stage === 'solicitado' && isChecked && (
                                                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black shrink-0">
                                                        ✓ Vai entregar
                                                    </span>
                                                )}
                                            </label>
                                        );
                                    })}
                                </div>
                            </div>

                            {detailCard.stage === 'chegada' && (
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">
                                        Observação ADM (Opcional)
                                    </label>
                                    <input
                                        type="text"
                                        value={admNoteInput}
                                        onChange={(e) => setAdmNoteInput(e.target.value)}
                                        placeholder={
                                            detailCard.kind === 'epi_batch'
                                                ? 'Ex: Enviado no WhatsApp do Téc. de Segurança na terça...'
                                                : 'Ex: Solicitado cotação no Compras...'
                                        }
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                                    />
                                </div>
                            )}

                            {/* Botões de Copiar p/ WhatsApp, Imprimir e Avançar Etapa */}
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                                <div className="flex flex-wrap items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => handleCopyWhatsApp(detailCard)}
                                        className="px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-900 font-black cursor-pointer"
                                    >
                                        📋 Copiar p/ WhatsApp
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handlePrintCard(detailCard)}
                                        className="px-3.5 py-2 rounded-xl bg-[#002060] hover:bg-blue-900 text-white font-black cursor-pointer"
                                    >
                                        🖨️ Imprimir Lista
                                    </button>
                                </div>

                                <div className="flex items-center gap-2">
                                    {detailCard.stage === 'chegada' && (
                                        <button
                                            type="button"
                                            onClick={() => handleAdvanceToSolicitado(detailCard, admNoteInput)}
                                            className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black shadow-md cursor-pointer"
                                        >
                                            {detailCard.kind === 'epi_batch'
                                                ? '📤 Fechar e Enviar p/ Téc. Segurança ›'
                                                : '🛒 Enviar p/ Compras ›'}
                                        </button>
                                    )}
                                    {detailCard.stage === 'solicitado' && (
                                        <button
                                            type="button"
                                            onClick={() =>
                                                handleMarkDelivered(
                                                    detailCard,
                                                    selectedDeliverIds.size > 0 ? selectedDeliverIds : undefined
                                                )
                                            }
                                            className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black shadow-md cursor-pointer"
                                        >
                                            {selectedDeliverIds.size > 0 && selectedDeliverIds.size < detailCard.items.length
                                                ? `✅ Confirmar Entrega Parcial (${selectedDeliverIds.size}/${detailCard.items.length})`
                                                : `✅ Marcar Todos como Entregue (${detailCard.items.length})`}
                                        </button>
                                    )}
                                    {detailCard.stage === 'entregue' && (
                                        <button
                                            type="button"
                                            onClick={() => setDetailCard(null)}
                                            className="px-4 py-2 rounded-xl bg-slate-900 text-white font-black cursor-pointer"
                                        >
                                            Fechar
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
};

export default AdminRequestsRow;
