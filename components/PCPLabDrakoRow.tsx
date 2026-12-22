import React, { useState, useEffect, useMemo } from 'react';
import type { Page, ProductionOrderData } from '../types';
import {
    DrakoLiveState,
    DEFAULT_DRAKO_STATE,
    LabLotTest,
    isDrakoShiftOpenToday,
    loadDrakoLiveState,
    loadLabLotTests,
} from '../services/labKanbanService';

interface PCPLabDrakoRowProps {
    weekDays: Date[];
    formatDateString: (d: Date) => string;
    holidaysMap: Map<string, string>;
    productionOrders: ProductionOrderData[];
    setPage?: (page: Page) => void;
    variant: 'desktop' | 'mobile';
}

const formatStopwatch = (ms: number): string => {
    const sec = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

const formatTimeHHMM = (iso?: string): string => {
    if (!iso) return '--:--';
    try {
        return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    } catch {
        return '--:--';
    }
};

const PCPLabDrakoRow: React.FC<PCPLabDrakoRowProps> = ({
    weekDays,
    formatDateString,
    holidaysMap,
    productionOrders,
    setPage,
    variant,
}) => {
    const [drako, setDrako] = useState<DrakoLiveState>(DEFAULT_DRAKO_STATE);
    const [tests, setTests] = useState<LabLotTest[]>([]);
    const [nowMs, setNowMs] = useState<number>(Date.now());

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
        const poll = setInterval(refresh, 10_000);
        const tick = setInterval(() => setNowMs(Date.now()), 1000);
        return () => {
            mounted = false;
            clearInterval(poll);
            clearInterval(tick);
        };
    }, []);

    const todayStr = formatDateString(new Date());
    const shiftOpen = isDrakoShiftOpenToday(drako);

    // Waiting queue from Trefila OPs after cutoff date
    const waitingCount = useMemo(() => {
        const cutoff = drako.kanbanStartDate || '2026-12-22';
        let count = 0;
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
                if (!tested) count++;
            }
        }
        return count;
    }, [productionOrders, tests, drako.kanbanStartDate]);

    const todayTests = useMemo(() => tests.filter(t => t.date === todayStr), [tests, todayStr]);
    const todayApproved = todayTests.filter(t => t.approved).length;
    const todayRejected = todayTests.length - todayApproved;

    const isTesting = shiftOpen && drako.status === 'testing' && Boolean(drako.activeTest);
    const isStopped = shiftOpen && drako.status === 'stopped' && Boolean(drako.stopInfo);

    const liveElapsedMs = isTesting && drako.activeTest
        ? nowMs - new Date(drako.activeTest.startedAt).getTime()
        : isStopped && drako.stopInfo
            ? nowMs - new Date(drako.stopInfo.startedAt).getTime()
            : 0;

    const handleOpenLab = () => {
        if (setPage) setPage('laboratory');
    };

    // MOBILE CARD VARIANT
    if (variant === 'mobile') {
        return (
            <div
                onClick={handleOpenLab}
                className="bg-white rounded-2xl border-2 border-sky-200 border-l-4 border-l-sky-600 p-3.5 shadow-sm space-y-2.5 cursor-pointer active:scale-[0.99]"
            >
                <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                        <span className="text-base">🔬</span>
                        <span className="font-black text-sm text-[#0F3F5C]">Laboratório (DRAKO)</span>
                    </div>
                    {!shiftOpen ? (
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-black uppercase">
                            TURNO ENCERRADO
                        </span>
                    ) : isTesting ? (
                        <span className="px-2 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-black uppercase animate-pulse">
                            EM TESTE • {formatStopwatch(liveElapsedMs)}
                        </span>
                    ) : isStopped ? (
                        <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black uppercase">
                            PARADA • {formatStopwatch(liveElapsedMs)}
                        </span>
                    ) : (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black uppercase">
                            LABORATÓRIO ABERTO
                        </span>
                    )}
                </div>

                <div className="text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2 bg-slate-50 rounded-xl px-3 py-2">
                    <span>
                        {shiftOpen ? `Técnico: ${drako.shiftOperator || 'Laboratório'}` : 'Aguardando técnico abrir turno'}
                    </span>
                    <span className="font-extrabold text-[#0F3F5C]">
                        Hoje: {todayTests.length} ensaio(s) ({todayApproved} OK • {todayRejected} NC)
                    </span>
                </div>

                {isTesting && drako.activeTest && (
                    <div className="bg-blue-50 border border-blue-200 rounded-xl px-3 py-2 text-xs text-blue-900 font-bold">
                        🧪 Testando Lote {drako.activeTest.lote} (OP #{drako.activeTest.orderNumber} • Ø {drako.activeTest.targetBitola}mm)
                    </div>
                )}

                {waitingCount > 0 && (
                    <div className="bg-amber-50 border border-amber-200 rounded-xl px-3 py-1.5 text-xs text-amber-800 font-bold">
                        ⏳ {waitingCount} lote(s) pesado(s) aguardando ensaio
                    </div>
                )}
            </div>
        );
    }

    // DESKTOP TIMELINE ROW VARIANT (matches pcp-timeline-grid pixel-for-pixel)
    return (
        <div className="pcp-timeline-grid border-t-2 border-sky-200 bg-white hover:bg-sky-50/20 transition-colors min-h-[118px]">
            {/* Coluna 1: Estação Lab DRAKO + Status do Turno */}
            <div
                onClick={handleOpenLab}
                className="p-2.5 border-r border-slate-200 border-l-4 border-l-sky-600 sticky left-0 z-20 bg-white flex flex-col justify-between gap-2 cursor-pointer group"
                title="Clique para abrir a aba Laboratório (DRAKO)"
            >
                <div className="flex items-center justify-between gap-1">
                    <span className="font-black text-sm text-[#0F3F5C] group-hover:text-sky-600 transition flex items-center gap-1.5">
                        <span>🔬</span>
                        <span>Lab DRAKO</span>
                    </span>
                    <span className="text-[9px] font-extrabold text-sky-700 bg-sky-50 border border-sky-200 px-1.5 py-0.5 rounded uppercase">
                        LAB
                    </span>
                </div>

                {/* Card de Turno/Operador idêntico ao das máquinas */}
                {!shiftOpen ? (
                    <div className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2">
                        <div className="flex flex-col min-w-0">
                            <span className="text-[10px] font-black tracking-wide text-slate-700 uppercase truncate">
                                Turno Encerrado
                            </span>
                            <span className="text-[9px] font-medium text-slate-500 truncate">
                                Aguardando técnico
                            </span>
                        </div>
                        <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 uppercase">
                            OFF
                        </span>
                    </div>
                ) : isTesting ? (
                    <div className="bg-blue-50 border border-blue-300 rounded-xl px-2.5 py-2 space-y-1">
                        <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] font-black text-blue-900 truncate">
                                {drako.activeTest?.operator || drako.shiftOperator || 'Técnico Lab'}
                            </span>
                            <span className="w-2 h-2 rounded-full bg-blue-600 animate-ping shrink-0" />
                        </div>
                        <div className="text-[10px] font-extrabold text-blue-700 uppercase">
                            🔵 Em Teste • {formatStopwatch(liveElapsedMs)}
                        </div>
                    </div>
                ) : isStopped ? (
                    <div className="bg-rose-50 border border-rose-300 rounded-xl px-2.5 py-2 space-y-1">
                        <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] font-black text-rose-900 truncate">
                                {drako.stopInfo?.operator || drako.shiftOperator || 'Técnico Lab'}
                            </span>
                            <span className="w-2 h-2 rounded-full bg-rose-600 shrink-0" />
                        </div>
                        <div className="text-[10px] font-extrabold text-rose-700 truncate">
                            🔴 {drako.stopInfo?.reason} • {formatStopwatch(liveElapsedMs)}
                        </div>
                    </div>
                ) : (
                    <div className="bg-emerald-50 border border-emerald-300 rounded-xl px-2.5 py-2 space-y-0.5">
                        <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] font-black text-emerald-950 truncate">
                                {drako.shiftOperator || 'Técnico Lab'}
                            </span>
                            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                        </div>
                        <div className="text-[10px] font-extrabold text-emerald-700 flex items-center justify-between">
                            <span>🟢 Lab Aberto</span>
                            <span className="font-mono text-[9px] text-emerald-800">
                                {formatTimeHHMM(drako.shiftStartedAt)}
                            </span>
                        </div>
                    </div>
                )}
            </div>

            {/* Colunas dos Dias da Semana (Segunda a Sexta) */}
            {weekDays.map((day, idx) => {
                const dayStr = formatDateString(day);
                const isToday = dayStr === todayStr;
                const holidayName = holidaysMap.get(dayStr);
                const dayTests = tests.filter(t => t.date === dayStr);
                const okCount = dayTests.filter(t => t.approved).length;
                const ncCount = dayTests.length - okCount;
                const rate = dayTests.length > 0 ? Math.round((okCount / dayTests.length) * 100) : 0;

                return (
                    <div
                        key={idx}
                        onClick={handleOpenLab}
                        className={`p-2 border-l border-slate-200 flex flex-col justify-center cursor-pointer transition ${
                            isToday ? 'bg-sky-50/40' : holidayName ? 'bg-rose-50/40' : ''
                        }`}
                    >
                        {holidayName && dayTests.length === 0 && !isToday ? (
                            <div className="text-center text-[11px] font-bold text-rose-400">
                                🌴 {holidayName}
                            </div>
                        ) : isToday ? (
                            isTesting && drako.activeTest ? (
                                <div className="rounded-xl bg-gradient-to-br from-blue-500 to-sky-600 text-white p-2.5 shadow-md border border-blue-400 space-y-1">
                                    <div className="flex items-center justify-between">
                                        <span className="text-[9px] font-black uppercase tracking-wider bg-white/20 px-1.5 py-0.5 rounded">
                                            🔵 EM TESTE
                                        </span>
                                        <span className="text-[11px] font-mono font-black">
                                            {formatStopwatch(liveElapsedMs)}
                                        </span>
                                    </div>
                                    <div className="text-xs font-black truncate">
                                        Lote {drako.activeTest.lote} • Ø {drako.activeTest.targetBitola}mm
                                    </div>
                                    <div className="text-[10px] text-sky-100 flex items-center justify-between">
                                        <span>OP #{drako.activeTest.orderNumber}</span>
                                        <span className="font-bold">{dayTests.length} feitos hoje</span>
                                    </div>
                                </div>
                            ) : isStopped && drako.stopInfo ? (
                                <div className="rounded-xl bg-rose-50 border-2 border-rose-300 text-rose-900 p-2.5 space-y-1">
                                    <div className="flex items-center justify-between">
                                        <span className="text-[9px] font-black uppercase bg-rose-200 text-rose-800 px-1.5 py-0.5 rounded">
                                            🔴 PARADA DRAKO
                                        </span>
                                        <span className="text-[11px] font-mono font-black text-rose-700">
                                            {formatStopwatch(liveElapsedMs)}
                                        </span>
                                    </div>
                                    <div className="text-xs font-black truncate">{drako.stopInfo.reason}</div>
                                    <div className="text-[10px] text-rose-700 font-semibold">
                                        {dayTests.length} ensaio(s) hoje
                                    </div>
                                </div>
                            ) : shiftOpen ? (
                                <div className="rounded-xl bg-emerald-50 border-2 border-emerald-300 p-2.5 space-y-1">
                                    <div className="flex items-center justify-between gap-1">
                                        <span className="text-[9px] font-black uppercase bg-emerald-200 text-emerald-900 px-1.5 py-0.5 rounded">
                                            🟢 LAB ABERTO
                                        </span>
                                        {waitingCount > 0 && (
                                            <span className="text-[9px] font-black bg-amber-200 text-amber-900 px-1.5 py-0.5 rounded">
                                                ⏳ {waitingCount} fila
                                            </span>
                                        )}
                                    </div>
                                    <div className="text-lg font-black text-emerald-800 leading-tight">
                                        {dayTests.length} <span className="text-xs font-bold">ensaio(s)</span>
                                    </div>
                                    <div className="text-[10px] font-bold text-slate-600 flex items-center justify-between">
                                        <span className="text-emerald-700">✓ {okCount} OK</span>
                                        <span className={ncCount > 0 ? 'text-rose-600' : 'text-slate-400'}>✕ {ncCount} NC</span>
                                    </div>
                                </div>
                            ) : (
                                <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 text-center space-y-1">
                                    <div className="text-[10px] font-black text-slate-500 uppercase">
                                        Turno Encerrado
                                    </div>
                                    {dayTests.length > 0 ? (
                                        <div className="text-xs font-extrabold text-slate-700">
                                            {dayTests.length} ensaios ({okCount} OK • {ncCount} NC)
                                        </div>
                                    ) : waitingCount > 0 ? (
                                        <div className="text-[10px] font-extrabold text-amber-700 bg-amber-100 rounded px-1.5 py-0.5 inline-block">
                                            ⏳ {waitingCount} lote(s) aguardando
                                        </div>
                                    ) : (
                                        <div className="text-[10px] text-slate-400">Sem ensaios hoje</div>
                                    )}
                                </div>
                            )
                        ) : dayTests.length > 0 ? (
                            <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-2.5 space-y-0.5">
                                <div className="text-sm font-black text-emerald-800">
                                    {dayTests.length} <span className="text-[11px] font-bold">ensaios</span>
                                </div>
                                <div className="text-[10px] font-bold text-slate-600 flex items-center justify-between">
                                    <span className="text-emerald-700">{okCount} OK</span>
                                    <span className={ncCount > 0 ? 'text-rose-600' : 'text-slate-400'}>{ncCount} NC</span>
                                    <span className="text-[#0F3F5C]">{rate}%</span>
                                </div>
                            </div>
                        ) : (
                            <div className="text-center text-[10px] text-slate-300">—</div>
                        )}
                    </div>
                );
            })}
        </div>
    );
};

export default PCPLabDrakoRow;
