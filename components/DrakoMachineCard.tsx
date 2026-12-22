import React, { useState, useEffect, useMemo } from 'react';
import type { Page, ProductionOrderData } from '../types';
import {
    DrakoLiveState,
    DEFAULT_DRAKO_STATE,
    LabLotTest,
    loadDrakoLiveState,
    loadLabLotTests,
} from '../services/labKanbanService';
import { ClockIcon, CheckCircleIcon } from './icons';

interface DrakoMachineCardProps {
    productionOrders: ProductionOrderData[];
    setPage: (page: Page) => void;
}

const formatClock = (ms: number): string => {
    const sec = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

const DrakoMachineCard: React.FC<DrakoMachineCardProps> = ({ productionOrders, setPage }) => {
    const [drako, setDrako] = useState<DrakoLiveState>(DEFAULT_DRAKO_STATE);
    const [tests, setTests] = useState<LabLotTest[]>([]);
    const [nowMs, setNowMs] = useState(Date.now());

    useEffect(() => {
        let mounted = true;
        const refresh = async () => {
            const [d, t] = await Promise.all([loadDrakoLiveState(), loadLabLotTests()]);
            if (mounted) {
                setDrako(d);
                setTests(t);
            }
        };
        refresh();
        const poll = setInterval(refresh, 15_000);
        const tick = setInterval(() => setNowMs(Date.now()), 1000);
        return () => {
            mounted = false;
            clearInterval(poll);
            clearInterval(tick);
        };
    }, []);

    // Calculate waiting queue from Trefila OPs after cutoff date
    const queueInfo = useMemo(() => {
        const cutoff = drako.kanbanStartDate || '2026-12-22';
        let waitingCount = 0;
        let oldestProcessedMs: number | null = null;

        const trefilaOps = (productionOrders || []).filter(o => {
            const m = String(o.scheduledMachine || o.machine || '').toLowerCase();
            if (!m.includes('trefila') || o.status === 'Cancelada') return false;
            const opDate = String(o.plannedStartDate || o.creationDate || o.startTime || '').slice(0, 10);
            return !opDate || opDate >= cutoff;
        });

        for (const op of trefilaOps) {
            const processed: any[] = Array.isArray(op.processedLots) ? op.processedLots : [];
            for (const pl of processed) {
                if (!pl?.lotId) continue;
                const tested = tests.some(
                    t => (t.orderId === op.id || String(t.orderNumber) === String(op.orderNumber)) && t.lotId === pl.lotId
                );
                if (!tested) {
                    waitingCount++;
                    const tMs = pl.endTime || pl.end_time ? new Date(pl.endTime || pl.end_time).getTime() : NaN;
                    if (!Number.isNaN(tMs)) {
                        if (oldestProcessedMs === null || tMs < oldestProcessedMs) {
                            oldestProcessedMs = tMs;
                        }
                    }
                }
            }
        }

        return { waitingCount, oldestProcessedMs };
    }, [productionOrders, tests, drako.kanbanStartDate]);

    const todayStats = useMemo(() => {
        const todayStr = new Date().toISOString().slice(0, 10);
        const todayTests = tests.filter(t => t.date === todayStr);
        const approved = todayTests.filter(t => t.approved).length;
        const rejected = todayTests.length - approved;
        const durations = todayTests.map(t => t.durationSec || 0).filter(d => d > 0);
        const avgSec = durations.length > 0 ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : 0;
        const latest = tests[0] || null;
        return {
            total: todayTests.length,
            approved,
            rejected,
            rate: todayTests.length > 0 ? Math.round((approved / todayTests.length) * 100) : 100,
            avgSec,
            latest,
        };
    }, [tests]);

    // Determine visual state
    const mode =
        drako.status === 'testing' && drako.activeTest
            ? 'testing'
            : drako.status === 'stopped' && drako.stopInfo
                ? 'stopped'
                : queueInfo.waitingCount > 0
                    ? 'queue'
                    : 'ready';

    const styleMap = {
        testing: {
            border: 'border-[#00E5FF]/40',
            badgeBg: 'bg-[#00E5FF]/15 text-[#00E5FF] border-[#00E5FF]/40',
            dot: 'bg-[#00E5FF] animate-ping',
            label: 'ENSAIANDO AO VIVO',
        },
        stopped: {
            border: 'border-rose-500/40',
            badgeBg: 'bg-rose-500/15 text-rose-400 border-rose-500/40',
            dot: 'bg-rose-500',
            label: 'PARADA / CALIBRAÇÃO',
        },
        queue: {
            border: 'border-amber-500/40',
            badgeBg: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
            dot: 'bg-amber-400 animate-pulse',
            label: `FILA AGUARDANDO (${queueInfo.waitingCount})`,
        },
        ready: {
            border: 'border-emerald-500/30',
            badgeBg: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
            dot: 'bg-emerald-400',
            label: 'EM DIA / DISPONÍVEL',
        },
    }[mode];

    const liveElapsedMs =
        mode === 'testing' && drako.activeTest
            ? nowMs - new Date(drako.activeTest.startedAt).getTime()
            : mode === 'stopped' && drako.stopInfo
                ? nowMs - new Date(drako.stopInfo.startedAt).getTime()
                : mode === 'queue' && queueInfo.oldestProcessedMs
                    ? nowMs - queueInfo.oldestProcessedMs
                    : 0;

    return (
        <div
            onClick={() => setPage('laboratory')}
            className={`relative bg-[#0a0f1c]/90 backdrop-blur-xl rounded-[2rem] border ${styleMap.border} p-6 shadow-2xl cursor-pointer transition-all hover:scale-[1.005] hover:border-sky-400/60 overflow-hidden`}
        >
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/10">
                <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-2xl">
                        🔬
                    </div>
                    <div>
                        <p className="text-[10px] font-black text-sky-400 uppercase tracking-[0.25em]">
                            LABORATÓRIO • MÁQUINA DE TRAÇÃO
                        </p>
                        <h3 className="text-xl font-black text-white tracking-tight">
                            DRAKO (Autocontrole CA-60)
                        </h3>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <span className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-[11px] font-black uppercase tracking-wider ${styleMap.badgeBg}`}>
                        <span className={`w-2 h-2 rounded-full ${styleMap.dot}`} />
                        {styleMap.label}
                    </span>
                </div>
            </div>

            {/* Middle: Active Status + Live Timer */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 py-5">
                <div className="md:col-span-2 bg-black/35 rounded-2xl border border-white/5 p-4 flex flex-col justify-center">
                    {mode === 'testing' && drako.activeTest ? (
                        <>
                            <span className="text-[10px] font-black uppercase tracking-widest text-[#00E5FF]">
                                Ensaio em Andamento
                            </span>
                            <div className="text-lg font-black text-white mt-1">
                                Lote {drako.activeTest.lote} • OP #{drako.activeTest.orderNumber}
                            </div>
                            <div className="text-xs text-slate-400 mt-1">
                                Bitola Ø {drako.activeTest.targetBitola} mm • Técnico: <strong className="text-slate-200">{drako.activeTest.operator}</strong>
                            </div>
                        </>
                    ) : mode === 'stopped' && drako.stopInfo ? (
                        <>
                            <span className="text-[10px] font-black uppercase tracking-widest text-rose-400">
                                Equipamento Indisponível
                            </span>
                            <div className="text-lg font-black text-white mt-1">
                                {drako.stopInfo.reason}
                            </div>
                            <div className="text-xs text-slate-400 mt-1">
                                Registrado por: <strong className="text-slate-200">{drako.stopInfo.operator}</strong>
                            </div>
                        </>
                    ) : mode === 'queue' ? (
                        <>
                            <span className="text-[10px] font-black uppercase tracking-widest text-amber-400">
                                Lotes Pesados Aguardando Ensaio
                            </span>
                            <div className="text-lg font-black text-white mt-1">
                                {queueInfo.waitingCount} lote(s) na fila do Laboratório
                            </div>
                            <div className="text-xs text-slate-400 mt-1">
                                Clique aqui para abrir o Kanban da DRAKO e iniciar o próximo ensaio.
                            </div>
                        </>
                    ) : (
                        <>
                            <span className="text-[10px] font-black uppercase tracking-widest text-emerald-400">
                                Fila Zerada
                            </span>
                            <div className="text-lg font-black text-white mt-1">
                                Todos os lotes produzidos estão ensaiados
                            </div>
                            <div className="text-xs text-slate-400 mt-1">
                                {todayStats.latest
                                    ? `Último liberado: Lote ${todayStats.latest.lote} (OP #${todayStats.latest.orderNumber}) — ${todayStats.latest.approved ? 'APROVADO' : 'NC'}`
                                    : 'Aguardando novos lotes da Trefila.'}
                            </div>
                        </>
                    )}
                </div>

                {/* Live Stopwatch */}
                <div className="bg-black/45 rounded-2xl border border-white/5 p-4 flex flex-col items-center justify-center text-center">
                    <ClockIcon className="h-5 w-5 text-[#00E5FF] mb-1" />
                    <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest">
                        {mode === 'testing'
                            ? 'Tempo do Ensaio'
                            : mode === 'stopped'
                                ? 'Tempo Parada'
                                : mode === 'queue'
                                    ? 'Maior Espera'
                                    : 'Tempo Médio'}
                    </span>
                    <div className="text-2xl font-black font-mono text-white mt-1">
                        {mode === 'ready'
                            ? (todayStats.avgSec > 0 ? formatClock(todayStats.avgSec * 1000) : '00:00:00')
                            : formatClock(liveElapsedMs)}
                    </div>
                </div>
            </div>

            {/* Bottom KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-white/10">
                <div className="bg-black/30 rounded-xl p-3 text-center">
                    <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Ensaios Hoje</span>
                    <span className="text-xl font-black text-white">{todayStats.total}</span>
                </div>
                <div className="bg-black/30 rounded-xl p-3 text-center">
                    <span className="text-[9px] font-black text-emerald-400 uppercase tracking-wider block">Aprovados</span>
                    <span className="text-xl font-black text-emerald-400 flex items-center justify-center gap-1">
                        <CheckCircleIcon className="h-4 w-4" />
                        {todayStats.approved}
                    </span>
                </div>
                <div className="bg-black/30 rounded-xl p-3 text-center">
                    <span className="text-[9px] font-black text-rose-400 uppercase tracking-wider block">Reprovados (NC)</span>
                    <span className="text-xl font-black text-rose-400">{todayStats.rejected}</span>
                </div>
                <div className="bg-black/30 rounded-xl p-3 text-center">
                    <span className="text-[9px] font-black text-sky-400 uppercase tracking-wider block">Taxa Aprovação</span>
                    <span className="text-xl font-black text-sky-300">{todayStats.rate}%</span>
                </div>
            </div>
        </div>
    );
};

export default DrakoMachineCard;
