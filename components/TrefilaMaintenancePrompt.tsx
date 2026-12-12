import React, { useEffect, useState, useCallback } from 'react';
import type { User } from '../types';
import {
    FREQUENCY_LABELS,
    MaintenanceActivity,
    MaintenanceLogEntry,
    MaintenanceMonthMap,
    MaintenanceScheduleConfig,
    DEFAULT_MAINTENANCE_CONFIG,
    fetchMaintenanceConfig,
    fetchMaintenanceMonth,
    getLocalDateStr,
    getMonthKeyFromDate,
    getPendingOperatorActivitiesForDate,
    upsertMaintenanceEntries,
} from '../services/maintenanceService';

interface TrefilaMaintenancePromptProps {
    currentUser: User | null;
}

/**
 * Cobrança automática de manutenção preventiva na tela de Produção da Trefila (celular/tablet/PC).
 * - Ativa automaticamente a partir de config.operatorReminderStartDate (padrão: Segunda-feira 14/12/2026).
 * - Exibe aviso insistente "Você tem manutenção programada para hoje! Já fez?" até o operador confirmar todas.
 * - Se o operador minimizar ("Responder depois"), mantém um banner fixo pulsante no topo e volta a cobrar.
 */
const TrefilaMaintenancePrompt: React.FC<TrefilaMaintenancePromptProps> = ({ currentUser }) => {
    const [pendingActivities, setPendingActivities] = useState<MaintenanceActivity[]>([]);
    const [logs, setLogs] = useState<MaintenanceMonthMap>({});
    const [config, setConfig] = useState<MaintenanceScheduleConfig>(DEFAULT_MAINTENANCE_CONFIG);
    const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
    const [savingId, setSavingId] = useState<string | null>(null);
    const [nokDraft, setNokDraft] = useState<{ activity: MaintenanceActivity; notes: string } | null>(null);
    const [initialized, setInitialized] = useState<boolean>(false);

    const todayStr = getLocalDateStr();
    const monthKey = getMonthKeyFromDate(todayStr);

    const refreshPending = useCallback(async (openIfPending: boolean) => {
        try {
            const [cfg, monthLogs] = await Promise.all([
                fetchMaintenanceConfig(),
                fetchMaintenanceMonth(monthKey),
            ]);
            setConfig(cfg);
            setLogs(monthLogs);
            const pending = getPendingOperatorActivitiesForDate(todayStr, monthLogs, cfg);
            setPendingActivities(pending);
            if (openIfPending && pending.length > 0) {
                setIsModalOpen(true);
            }
            setInitialized(true);
        } catch (err) {
            console.warn('Erro ao verificar manutenções pendentes da Trefila:', err);
        }
    }, [monthKey, todayStr]);

    // Checa ao abrir a tela da Trefila e recobra a cada 30 minutos se ainda houver pendências
    useEffect(() => {
        refreshPending(true);
        const interval = setInterval(() => {
            refreshPending(true);
        }, 30 * 60 * 1000);
        return () => clearInterval(interval);
    }, [refreshPending]);

    const handleMarkItem = async (
        activity: MaintenanceActivity,
        status: 'ok' | 'nok' | 'stopped',
        notes?: string
    ) => {
        setSavingId(activity.id);
        try {
            const entry: MaintenanceLogEntry = {
                activityId: activity.id,
                date: todayStr,
                status,
                performedBy: currentUser?.username || 'Operador Trefila',
                performedAt: new Date().toISOString(),
                notes: notes?.trim() || undefined,
                isRetroactive: false,
            };
            const updated = await upsertMaintenanceEntries([entry], logs);
            setLogs(updated);
            const remaining = getPendingOperatorActivitiesForDate(todayStr, updated, config);
            setPendingActivities(remaining);
            if (remaining.length === 0) {
                setIsModalOpen(false);
            }
        } finally {
            setSavingId(null);
        }
    };

    const handleMarkAllDone = async () => {
        if (pendingActivities.length === 0) return;
        setSavingId('ALL');
        try {
            const nowIso = new Date().toISOString();
            const entries: MaintenanceLogEntry[] = pendingActivities.map(act => ({
                activityId: act.id,
                date: todayStr,
                status: 'ok',
                performedBy: currentUser?.username || 'Operador Trefila',
                performedAt: nowIso,
                isRetroactive: false,
            }));
            const updated = await upsertMaintenanceEntries(entries, logs);
            setLogs(updated);
            setPendingActivities([]);
            setIsModalOpen(false);
        } finally {
            setSavingId(null);
        }
    };

    // Não renderiza nada se não estiver ativo ainda (antes de segunda 14/12/2026) ou se já fez tudo hoje
    if (!initialized || pendingActivities.length === 0) {
        return null;
    }

    return (
        <>
            {/* BANNER FIXO PULSANTE NO TOPO DA TELA DA TREFILA */}
            <div className="mb-3 bg-gradient-to-r from-amber-500 via-orange-500 to-red-500 text-white rounded-2xl shadow-lg p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-2 border-amber-300">
                <div className="flex items-start sm:items-center gap-3">
                    <span className="text-2xl animate-bounce shrink-0">🛠️</span>
                    <div>
                        <div className="font-black text-sm leading-tight">
                            Você tem {pendingActivities.length} manutenção(ões) programada(s) para hoje! Já fez?
                        </div>
                        <div className="text-xs text-amber-100 mt-0.5">
                            Plano Preventivo Trefila Dhalmar • Confirme para encerrar este aviso.
                        </div>
                    </div>
                </div>
                <button
                    onClick={() => setIsModalOpen(true)}
                    className="px-4 py-2 rounded-xl bg-white text-orange-700 font-black text-xs shadow hover:bg-amber-50 transition shrink-0"
                >
                    Responder Agora ({pendingActivities.length})
                </button>
            </div>

            {/* MODAL INSISTENTE DE COBRANÇA NO CELULAR / APP */}
            {isModalOpen && (
                <div className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden border-2 border-orange-500">
                        {/* Cabeçalho */}
                        <div className="bg-gradient-to-r from-[#002060] to-blue-900 text-white px-4 py-3.5 shrink-0">
                            <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <span className="text-2xl">⚠️</span>
                                    <div>
                                        <div className="text-[11px] font-bold text-orange-300 uppercase tracking-wider">
                                            Manutenção Programada — Trefila
                                        </div>
                                        <h3 className="font-black text-base !text-white leading-tight">
                                            Você tem {pendingActivities.length} item(ns) para hoje! Já fez?
                                        </h3>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Lista de tarefas do dia */}
                        <div className="p-3.5 space-y-2.5 overflow-y-auto flex-1 bg-slate-50">
                            {pendingActivities.map(act => (
                                <div
                                    key={act.id}
                                    className="bg-white rounded-xl border border-slate-200 p-3 shadow-xs space-y-2"
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-1.5">
                                            <span className="text-[11px] font-black bg-blue-100 text-blue-900 px-1.5 py-0.5 rounded">
                                                {act.number}
                                            </span>
                                            <span className="text-[10px] font-bold uppercase bg-orange-100 text-orange-800 px-2 py-0.5 rounded-full">
                                                {FREQUENCY_LABELS[act.frequency]}
                                            </span>
                                        </div>
                                    </div>
                                    <div className="text-sm font-bold text-slate-800 leading-snug">{act.title}</div>

                                    {nokDraft?.activity.id === act.id ? (
                                        <div className="space-y-2 pt-1 border-t border-slate-100">
                                            <input
                                                type="text"
                                                value={nokDraft.notes}
                                                onChange={e => setNokDraft({ activity: act, notes: e.target.value })}
                                                placeholder="Descreva o problema encontrado (para abrir OS)..."
                                                className="w-full px-3 py-2 rounded-lg border border-red-300 text-xs"
                                                autoFocus
                                            />
                                            <div className="flex gap-2">
                                                <button
                                                    disabled={savingId !== null}
                                                    onClick={async () => {
                                                        await handleMarkItem(act, 'nok', nokDraft.notes);
                                                        setNokDraft(null);
                                                    }}
                                                    className="flex-1 py-2 rounded-lg bg-red-600 text-white font-bold text-xs"
                                                >
                                                    Confirmar Problema
                                                </button>
                                                <button
                                                    onClick={() => setNokDraft(null)}
                                                    className="px-3 py-2 rounded-lg bg-slate-200 text-slate-700 font-bold text-xs"
                                                >
                                                    Voltar
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="grid grid-cols-3 gap-1.5 pt-1">
                                            <button
                                                disabled={savingId !== null}
                                                onClick={() => handleMarkItem(act, 'ok')}
                                                className="py-2 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs transition"
                                            >
                                                {savingId === act.id ? '...' : '✓ Sim, Fiz'}
                                            </button>
                                            <button
                                                disabled={savingId !== null}
                                                onClick={() => setNokDraft({ activity: act, notes: '' })}
                                                className="py-2 px-2 rounded-lg bg-red-50 hover:bg-red-600 text-red-700 hover:text-white border border-red-200 font-bold text-xs transition"
                                            >
                                                ✗ Problema
                                            </button>
                                            <button
                                                disabled={savingId !== null}
                                                onClick={() => handleMarkItem(act, 'stopped')}
                                                className="py-2 px-2 rounded-lg bg-slate-100 hover:bg-slate-600 text-slate-700 hover:text-white border border-slate-200 font-bold text-xs transition"
                                            >
                                                — Parada
                                            </button>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>

                        {/* Rodapé */}
                        <div className="p-3.5 bg-white border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 shrink-0">
                            <button
                                onClick={() => setIsModalOpen(false)}
                                className="px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold text-xs"
                            >
                                Ainda não fiz (lembrar depois)
                            </button>
                            <button
                                disabled={savingId !== null}
                                onClick={handleMarkAllDone}
                                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow-sm"
                            >
                                {savingId === 'ALL' ? 'Salvando...' : `✓ Sim, já fiz todas (${pendingActivities.length})`}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
};

export default TrefilaMaintenancePrompt;
