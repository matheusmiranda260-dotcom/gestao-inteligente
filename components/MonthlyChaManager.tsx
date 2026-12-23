import React, { useEffect, useMemo, useState } from 'react';
import type { Employee, EmployeeAbsence, ShiftReport, User, UserAccessLog } from '../types';
import { fetchTable } from '../services/supabaseService';
import {
    MonthlyChaEvaluation,
    loadMonthlyChaEvaluations,
    upsertMonthlyChaEvaluation,
    acknowledgeMonthlyChaEvaluation,
    deleteMonthlyChaEvaluation,
    getCurrentMonthKey,
    getLastBusinessDayOfMonth,
    formatMonthLabel,
    formatMonthShort,
} from '../services/monthlyChaService';
import {
    EmployeeAttitudeAction,
    loadAttitudeActions,
    reviewAttitudeAction,
    deleteAttitudeAction,
    getCategoryMeta,
} from '../services/attitudeActionService';
import {
    EmployeeDailyFeedback,
    DailyFeedbackType,
    DailyFeedbackCategory,
    FEEDBACK_CATEGORIES,
    loadDailyFeedbacks,
    createDailyFeedback,
    acknowledgeDailyFeedback,
    deleteDailyFeedback,
    getFeedbackCategoryMeta,
} from '../services/dailyFeedbackService';
import {
    MonthlyEngagementSummary,
    PersonalBestRecord,
    computeMonthlyEngagement,
    formatIntervalFriendly,
} from '../utils/engagementCalculator';

const formatDateBR = (iso?: string): string => {
    if (!iso) return '—';
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
};

const formatDateTimeBR = (iso?: string): string => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} às ${String(
        d.getHours()
    ).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const scoreColorClass = (score: number): string => {
    if (score >= 4.0) return 'text-emerald-600';
    if (score >= 3.0) return 'text-amber-600';
    return 'text-rose-600';
};

const scoreBarBgClass = (score: number): string => {
    if (score >= 4.0) return 'bg-emerald-500';
    if (score >= 3.0) return 'bg-amber-500';
    return 'bg-rose-500';
};

const scoreBadgeClass = (score: number): string => {
    if (score >= 4.0) return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    if (score >= 3.0) return 'bg-amber-100 text-amber-800 border-amber-200';
    return 'bg-rose-100 text-rose-800 border-rose-200';
};

// ============================================================================
// 1. PAINEL DO GESTOR — AVALIAÇÃO MENSAL CHA (CONHECIMENTO, HABILIDADE, ATITUDE)
// ============================================================================
interface MonthlyChaManagerProps {
    employees: Employee[];
    currentUser: User | null;
}

export const MonthlyChaManager: React.FC<MonthlyChaManagerProps> = ({ employees, currentUser }) => {
    const [evaluations, setEvaluations] = useState<MonthlyChaEvaluation[]>([]);
    const [attitudeActions, setAttitudeActions] = useState<EmployeeAttitudeAction[]>([]);
    const [dailyFeedbacks, setDailyFeedbacks] = useState<EmployeeDailyFeedback[]>([]);
    const [absences, setAbsences] = useState<EmployeeAbsence[]>([]);
    const [appUsers, setAppUsers] = useState<User[]>([]);
    const [accessLogs, setAccessLogs] = useState<UserAccessLog[]>([]);
    const [shiftReports, setShiftReports] = useState<ShiftReport[]>([]);
    const [loading, setLoading] = useState(true);
    const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthKey());
    const [search, setSearch] = useState('');
    const [sectorFilter, setSectorFilter] = useState('TODOS');
    const [reviewFeedbackMap, setReviewFeedbackMap] = useState<Record<string, string>>({});
    const [showAllActions, setShowAllActions] = useState(false);

    // Modal de Feedback Diário Instantâneo (Elogio / Ponto de Atenção)
    const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState(false);
    const [fbEmployeeId, setFbEmployeeId] = useState<string>('');
    const [fbType, setFbType] = useState<DailyFeedbackType>('elogio');
    const [fbCategory, setFbCategory] = useState<DailyFeedbackCategory>('organizacao');
    const [fbPoints, setFbPoints] = useState<number>(0.5);
    const [fbDescription, setFbDescription] = useState<string>('');
    const [savingFb, setSavingFb] = useState(false);

    // Modal de lançamento / edição CHA + Resultados
    const [editingEmp, setEditingEmp] = useState<Employee | null>(null);
    const [conhecimento, setConhecimento] = useState<number>(3);
    const [habilidade, setHabilidade] = useState<number>(3);
    const [atitude, setAtitude] = useState<number>(3);
    const [resultados, setResultados] = useState<number>(3);
    const [improvementPlan, setImprovementPlan] = useState<string>('');
    const [strengths, setStrengths] = useState<string>('');
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        const init = async () => {
            setLoading(true);
            const [list, acts, fbs, absList, usersList, logsList, shiftsList] = await Promise.all([
                loadMonthlyChaEvaluations(),
                loadAttitudeActions(),
                loadDailyFeedbacks(),
                fetchTable<EmployeeAbsence>('employee_absences').catch(() => []),
                fetchTable<User>('app_users').catch(() => []),
                fetchTable<UserAccessLog>('user_access_logs').catch(() => []),
                fetchTable<ShiftReport>('shift_reports').catch(() => []),
            ]);
            setEvaluations(list);
            setAttitudeActions(acts);
            setDailyFeedbacks(fbs);
            setAbsences(absList);
            setAppUsers(usersList);
            setAccessLogs(logsList);
            setShiftReports(shiftsList);
            setLoading(false);
        };
        init();
    }, []);

    const activeEmployees = useMemo(
        () => employees.filter(e => e.active !== false).sort((a, b) => a.name.localeCompare(b.name)),
        [employees]
    );

    const sectors = useMemo(() => {
        const set = new Set<string>();
        activeEmployees.forEach(e => set.add(e.sector || 'Geral'));
        return ['TODOS', ...Array.from(set).sort((a, b) => a.localeCompare(b))];
    }, [activeEmployees]);

    const filteredEmployees = useMemo(() => {
        const q = search.trim().toLowerCase();
        return activeEmployees.filter(e => {
            if (sectorFilter !== 'TODOS' && (e.sector || 'Geral') !== sectorFilter) return false;
            if (!q) return true;
            return (
                e.name.toLowerCase().includes(q) ||
                (e.sector || '').toLowerCase().includes(q) ||
                (e.assignedMachine || '').toLowerCase().includes(q)
            );
        });
    }, [activeEmployees, search, sectorFilter]);

    const lastBusinessDay = useMemo(() => getLastBusinessDayOfMonth(selectedMonth), [selectedMonth]);

    const getEmpEvalForMonth = (empId: string, month: string): MonthlyChaEvaluation | undefined =>
        evaluations.find(ev => ev.employeeId === empId && ev.month === month);

    const getPrevEval = (empId: string, month: string): MonthlyChaEvaluation | undefined => {
        return evaluations
            .filter(ev => ev.employeeId === empId && ev.month < month)
            .sort((a, b) => b.month.localeCompare(a.month))[0];
    };

    const stats = useMemo(() => {
        const monthEvals = evaluations.filter(ev => ev.month === selectedMonth);
        const evaluatedIds = new Set(monthEvals.map(ev => ev.employeeId));
        const evaluatedCount = activeEmployees.filter(e => evaluatedIds.has(e.id)).length;
        const pendingCount = Math.max(0, activeEmployees.length - evaluatedCount);
        const ackCount = monthEvals.filter(ev => Boolean(ev.acknowledgedAt)).length;
        const teamAvg = monthEvals.length
            ? Number((monthEvals.reduce((acc, ev) => acc + ev.media, 0) / monthEvals.length).toFixed(2))
            : null;
        return { evaluatedCount, pendingCount, ackCount, teamAvg };
    }, [evaluations, selectedMonth, activeEmployees]);

    const getEmployeeMonthlyXray = (emp: Employee) => {
        // 1. Feedbacks Diários do mês
        const empFeedbacks = dailyFeedbacks.filter(
            f => f.employeeId === emp.id && f.month === selectedMonth
        );
        const elogiosCount = empFeedbacks.filter(f => f.type === 'elogio').length;
        const alertasCount = empFeedbacks.filter(f => f.type === 'alerta').length;
        const feedbackNet = Number(
            empFeedbacks.reduce((acc, f) => acc + (Number(f.points) || 0), 0).toFixed(2)
        );

        // 2. Melhorias / 5S aprovadas no mês
        const bonus5s = getEmpApprovedBonus(emp.id);

        // 3. Inconsistências do mês (Faltas Injustificadas, Atrasos, Atestados/Declarações)
        const monthAbs = absences.filter(
            a => a.employeeId === emp.id && String(a.startDate || '').startsWith(selectedMonth)
        );
        const delays = monthAbs.filter(a => String(a.type || '').toLowerCase().includes('atraso')).length;
        const unjustified = monthAbs.filter(a => String(a.type || '').toLowerCase().includes('injustificada')).length;
        const otherAbs = Math.max(0, monthAbs.length - delays - unjustified);

        // Regra sugerida: 0 faltas e 0 atrasos = +0.5; Falta Injustificada = -1.0; Atraso = -0.3
        const inconsistencyImpact =
            unjustified === 0 && delays === 0
                ? 0.5
                : Number((-(unjustified * 1.0) - delays * 0.3).toFixed(2));

        const totalAttitudeDelta = Number((feedbackNet + bonus5s + inconsistencyImpact).toFixed(2));
        const suggestedAtitude = Math.max(
            0,
            Math.min(5, Math.round((3.5 + totalAttitudeDelta) * 2) / 2)
        );

        // 4. Uso do App & Resultados do mês
        const linkedUser = appUsers.find(
            u =>
                u.employeeId === emp.id ||
                (u.username && emp.name && emp.name.toLowerCase().startsWith(u.username.toLowerCase()))
        );
        const empLogs = accessLogs.filter(log => {
            if (!String(log.loginAt || '').startsWith(selectedMonth)) return false;
            if (linkedUser && log.userId === linkedUser.id) return true;
            if (linkedUser && log.username?.toLowerCase() === linkedUser.username.toLowerCase()) return true;
            return false;
        });
        const engagement = computeMonthlyEngagement(empLogs, selectedMonth);
        const appActiveDays = engagement.activeDays;
        const appTotalAccesses = engagement.totalAccesses;
        const avgAccessesPerDay = engagement.avgAccessesPerDay;

        const firstNameLower = emp.name.split(' ')[0]?.toLowerCase() || '';
        const usernameLower = linkedUser?.username?.toLowerCase() || '';
        const empShifts = shiftReports.filter(sr => {
            const srDate = String(sr.date || sr.shiftStartTime || sr.startTime || '');
            if (!srDate.startsWith(selectedMonth)) return false;
            const opName = String(sr.operator || '').toLowerCase();
            if (!opName) return false;
            return (
                opName === emp.name.toLowerCase() ||
                (usernameLower && opName === usernameLower) ||
                (firstNameLower.length >= 3 && opName.includes(firstNameLower))
            );
        });
        const shiftsCount = empShifts.length;
        const autoClosedShifts = empShifts.filter(sr => Boolean(sr.autoClosed)).length;
        const totalKg = Math.round(
            empShifts.reduce((acc, sr) => acc + (Number(sr.totalProducedWeight || sr.totalWeight) || 0), 0)
        );
        const totalPcs = Math.round(
            empShifts.reduce((acc, sr) => acc + (Number(sr.totalProducedQuantity || sr.totalPcs) || 0), 0)
        );

        // Detalhamento Dia a Dia (engajamento com nível Excelente/Bom/Ruim + turnos/produção)
        const shiftsByDay = new Map<string, { shifts: number; kg: number; pcs: number }>();
        empShifts.forEach(sr => {
            const dk = String(sr.date || sr.shiftStartTime || sr.startTime || '').slice(0, 10);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(dk)) return;
            const cur = shiftsByDay.get(dk) || { shifts: 0, kg: 0, pcs: 0 };
            cur.shifts += 1;
            cur.kg += Math.round(Number(sr.totalProducedWeight || sr.totalWeight) || 0);
            cur.pcs += Math.round(Number(sr.totalProducedQuantity || sr.totalPcs) || 0);
            shiftsByDay.set(dk, cur);
        });

        const dailyBreakdown = engagement.daily.map(d => {
            const sh = shiftsByDay.get(d.dateKey) || { shifts: 0, kg: 0, pcs: 0 };
            return {
                ...d,
                shifts: sh.shifts,
                kg: sh.kg,
                pcs: sh.pcs,
            };
        });
        const todayAccesses = engagement.todayAccesses;

        // Nota sugerida para Resultados & Uso do App (0 a 5) usando a régua oficial (<1h Excelente=5, ~1h Bom=4, ~2h Ruim=2, 3h+=1)
        const baseFromEngagement = engagement.totalAccesses > 0 ? engagement.overallTier.score : 1.5;
        const suggestedResults = Math.max(
            0,
            Math.min(5, Math.round((baseFromEngagement - autoClosedShifts * 0.3) * 2) / 2)
        );

        return {
            empFeedbacks,
            elogiosCount,
            alertasCount,
            feedbackNet,
            bonus5s,
            delays,
            unjustified,
            otherAbs,
            inconsistencyImpact,
            totalAttitudeDelta,
            suggestedAtitude,
            appActiveDays,
            appTotalAccesses,
            avgAccessesPerDay,
            shiftsCount,
            autoClosedShifts,
            totalKg,
            totalPcs,
            suggestedResults,
            dailyBreakdown,
            todayAccesses,
            engagement,
        };
    };

    const openQuickFeedbackModal = (emp?: Employee) => {
        setFbEmployeeId(emp?.id || activeEmployees[0]?.id || '');
        setFbType('elogio');
        setFbCategory('organizacao');
        setFbPoints(0.5);
        setFbDescription('');
        setIsFeedbackModalOpen(true);
    };

    const handleSaveQuickFeedback = async (e: React.FormEvent) => {
        e.preventDefault();
        const targetEmp = activeEmployees.find(emp => emp.id === fbEmployeeId);
        if (!targetEmp || !fbDescription.trim()) return;
        setSavingFb(true);
        try {
            const updated = await createDailyFeedback({
                employeeId: targetEmp.id,
                employeeName: targetEmp.name,
                month: selectedMonth,
                type: fbType,
                category: fbCategory,
                pointsMagnitude: fbPoints,
                description: fbDescription,
                createdBy: currentUser?.username || 'Gestor',
            });
            setDailyFeedbacks(updated);
            setIsFeedbackModalOpen(false);
            setFbDescription('');
        } catch (err) {
            console.error(err);
            alert('Erro ao salvar feedback diário.');
        } finally {
            setSavingFb(false);
        }
    };

    const handleDeleteFeedback = async (id: string) => {
        if (!confirm('Excluir este feedback diário?')) return;
        const updated = await deleteDailyFeedback(id);
        setDailyFeedbacks(updated);
    };

    const openEvaluateModal = (emp: Employee) => {
        const existing = getEmpEvalForMonth(emp.id, selectedMonth);
        const xray = getEmployeeMonthlyXray(emp);
        setEditingEmp(emp);
        if (existing) {
            setConhecimento(existing.conhecimento);
            setHabilidade(existing.habilidade);
            setAtitude(existing.atitude);
            setResultados(existing.resultados !== undefined ? existing.resultados : xray.suggestedResults);
            setImprovementPlan(existing.improvementPlan || '');
            setStrengths(existing.strengths || '');
        } else {
            const prev = getPrevEval(emp.id, selectedMonth);
            setConhecimento(prev ? prev.conhecimento : 3);
            setHabilidade(prev ? prev.habilidade : 3);
            setAtitude(xray.suggestedAtitude);
            setResultados(xray.suggestedResults);
            setImprovementPlan('');
            setStrengths('');
        }
    };

    const monthActions = useMemo(
        () => attitudeActions.filter(a => a.month === selectedMonth),
        [attitudeActions, selectedMonth]
    );

    const pendingMonthActions = useMemo(
        () => monthActions.filter(a => a.status === 'pendente'),
        [monthActions]
    );

    const getEmpMonthActions = (empId: string) =>
        monthActions.filter(a => a.employeeId === empId);

    const getEmpApprovedBonus = (empId: string): number =>
        Number(
            monthActions
                .filter(a => a.employeeId === empId && a.status === 'aprovada')
                .reduce((acc, a) => acc + (a.bonusPoints || 0), 0)
                .toFixed(2)
        );

    const handleReviewAction = async (
        action: EmployeeAttitudeAction,
        status: 'aprovada' | 'recusada',
        bonusPoints: number
    ) => {
        const feedback = reviewFeedbackMap[action.id] || '';
        const updated = await reviewAttitudeAction(action.id, {
            status,
            bonusPoints,
            managerFeedback: feedback,
            reviewedBy: currentUser?.username || 'Gestor',
        });
        setAttitudeActions(updated);
    };

    const handleDeleteAction = async (id: string) => {
        if (!confirm('Excluir este registro de melhoria/5S?')) return;
        const updated = await deleteAttitudeAction(id);
        setAttitudeActions(updated);
    };

    const handleSaveEvaluation = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!editingEmp) return;
        setSaving(true);
        try {
            const updated = await upsertMonthlyChaEvaluation({
                employeeId: editingEmp.id,
                employeeName: editingEmp.name,
                month: selectedMonth,
                conhecimento,
                habilidade,
                atitude,
                resultados,
                improvementPlan,
                strengths,
                evaluator: currentUser?.username || 'Gestor',
            });
            setEvaluations(updated);
            setEditingEmp(null);
        } catch (err) {
            console.error(err);
            alert('Erro ao salvar avaliação CHA.');
        } finally {
            setSaving(false);
        }
    };

    const handleDeleteEvaluation = async (ev: MonthlyChaEvaluation) => {
        if (!confirm(`Excluir a avaliação de ${ev.employeeName} (${formatMonthLabel(ev.month)})?`)) return;
        const updated = await deleteMonthlyChaEvaluation(ev.id);
        setEvaluations(updated);
        if (editingEmp?.id === ev.employeeId) {
            setEditingEmp(null);
        }
    };

    const previewMedia = Number(((conhecimento + habilidade + atitude + resultados) / 4).toFixed(2));

    const renderScoreSelector = (
        label: string,
        subtitle: string,
        value: number,
        onChange: (val: number) => void
    ) => (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
                <div>
                    <div className="text-xs font-black uppercase text-slate-800">{label}</div>
                    <div className="text-[11px] text-slate-500">{subtitle}</div>
                </div>
                <span className={`text-xl font-black tabular-nums ${scoreColorClass(value)}`}>
                    {value.toFixed(1)}
                    <span className="text-[10px] text-slate-400 font-bold">/5</span>
                </span>
            </div>
            <div className="grid grid-cols-6 gap-1.5">
                {[0, 1, 2, 3, 4, 5].map(n => {
                    const isSelected = Math.round(value) === n && value === n;
                    return (
                        <button
                            key={n}
                            type="button"
                            onClick={() => onChange(n)}
                            className={`py-2 rounded-lg font-black text-sm transition cursor-pointer border ${
                                isSelected
                                    ? 'bg-[#0F3F5C] text-white border-[#0F3F5C] shadow-sm'
                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                        >
                            {n}
                        </button>
                    );
                })}
            </div>
            <input
                type="range"
                min={0}
                max={5}
                step={0.5}
                value={value}
                onChange={e => onChange(parseFloat(e.target.value))}
                className="w-full accent-[#0F3F5C] cursor-pointer"
            />
        </div>
    );

    return (
        <div className="space-y-5">
            {/* Cabeçalho & Seletor de Mês */}
            <div className="bg-gradient-to-r from-[#0F3F5C] to-[#1a5f8a] rounded-2xl p-4 sm:p-5 text-white shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                    <div className="text-[10px] font-black uppercase tracking-widest text-sky-200">
                        Avaliação Mensal CHA • Último Dia Útil do Mês
                    </div>
                    <h2 className="text-xl sm:text-2xl font-black leading-tight mt-0.5 !text-white">
                        ⭐ Conhecimento • Habilidade • Atitude (0 a 5)
                    </h2>
                    <p className="text-xs text-sky-100 mt-1">
                        Referência de <strong>{formatMonthLabel(selectedMonth)}</strong> — Data oficial:{' '}
                        <span className="font-mono font-black bg-white/15 px-2 py-0.5 rounded">
                            {formatDateBR(lastBusinessDay)}
                        </span>
                    </p>
                </div>

                <div className="flex items-center gap-2 flex-wrap self-start lg:self-auto">
                    <button
                        type="button"
                        onClick={() => openQuickFeedbackModal()}
                        className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs uppercase tracking-wide shadow-md active:scale-95 transition cursor-pointer"
                    >
                        ⚡ Dar Feedback Agora
                    </button>
                    <div className="flex items-center gap-2 bg-white/10 border border-white/20 rounded-xl p-1.5">
                        <label className="text-[11px] font-black uppercase text-sky-100 pl-1">Mês:</label>
                        <input
                            type="month"
                            value={selectedMonth}
                            onChange={e => setSelectedMonth(e.target.value || getCurrentMonthKey())}
                            className="px-2.5 py-1 rounded-lg bg-white text-slate-900 font-black text-sm outline-none"
                        />
                    </div>
                </div>
            </div>

            {/* KPIs do Mês */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-xs">
                    <div className="text-[10px] font-black uppercase text-slate-400">Avaliados</div>
                    <div className="text-2xl font-black text-emerald-600 tabular-nums mt-0.5">
                        {stats.evaluatedCount}
                        <span className="text-xs font-bold text-slate-400">/{activeEmployees.length}</span>
                    </div>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-xs">
                    <div className="text-[10px] font-black uppercase text-slate-400">Pendentes</div>
                    <div className={`text-2xl font-black tabular-nums mt-0.5 ${stats.pendingCount > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                        {stats.pendingCount}
                    </div>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-xs">
                    <div className="text-[10px] font-black uppercase text-slate-400">Lidos / Ciência</div>
                    <div className="text-2xl font-black text-sky-700 tabular-nums mt-0.5">
                        {stats.ackCount}
                        <span className="text-xs font-bold text-slate-400">/{stats.evaluatedCount}</span>
                    </div>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-xs">
                    <div className="text-[10px] font-black uppercase text-slate-400">Média Equipe</div>
                    <div className={`text-2xl font-black tabular-nums mt-0.5 ${stats.teamAvg !== null ? scoreColorClass(stats.teamAvg) : 'text-slate-400'}`}>
                        {stats.teamAvg !== null ? stats.teamAvg.toFixed(1) : '—'}
                    </div>
                </div>
            </div>

            {/* Ações de Melhoria / Limpeza / 5S enviadas pelos colaboradores no mês */}
            {monthActions.length > 0 && (
                <div className="bg-white rounded-2xl border border-amber-300 shadow-xs overflow-hidden">
                    <div className="px-4 py-3 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                            <span className="text-lg">🌟</span>
                            <div>
                                <div className="text-xs font-black uppercase text-amber-950">
                                    Melhorias, Limpeza & 5S de {formatMonthLabel(selectedMonth)}
                                </div>
                                <div className="text-[11px] text-amber-800 font-semibold">
                                    Valide para somar pontos extras na <strong>Atitude</strong> da avaliação mensal
                                </div>
                            </div>
                        </div>
                        <div className="flex items-center gap-2">
                            {pendingMonthActions.length > 0 && (
                                <span className="px-2.5 py-1 rounded-full bg-amber-500 text-white text-[11px] font-black animate-pulse">
                                    {pendingMonthActions.length} pendente(s)
                                </span>
                            )}
                            <button
                                type="button"
                                onClick={() => setShowAllActions(v => !v)}
                                className="px-3 py-1 rounded-lg bg-white border border-amber-300 text-amber-900 text-xs font-black cursor-pointer"
                            >
                                {showAllActions ? 'Ver só pendentes' : `Ver todas (${monthActions.length})`}
                            </button>
                        </div>
                    </div>

                    <div className="divide-y divide-slate-100">
                        {(showAllActions ? monthActions : pendingMonthActions).map(act => {
                            const cat = getCategoryMeta(act.category);
                            const dt = formatDateBR(act.createdAt);
                            return (
                                <div key={act.id} className="p-3.5 sm:px-4 space-y-2.5">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                <span className="px-2 py-0.5 rounded-md bg-sky-50 border border-sky-200 text-[#0F3F5C] text-[10px] font-black uppercase">
                                                    {cat.emoji} {cat.label}
                                                </span>
                                                <span className="font-black text-sm text-slate-900">{act.employeeName}</span>
                                                <span className="text-[11px] text-slate-400 font-semibold">• {dt}</span>
                                            </div>
                                            <p className="text-xs sm:text-sm text-slate-700 font-medium mt-1 whitespace-pre-line">
                                                {act.description}
                                            </p>
                                            {act.managerFeedback && (
                                                <div className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-1 mt-1.5 inline-block">
                                                    💬 Feedback: {act.managerFeedback}
                                                </div>
                                            )}
                                        </div>

                                        {act.photoUrl && (
                                            <a
                                                href={act.photoUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="shrink-0 block w-16 h-16 rounded-xl overflow-hidden border border-slate-200 shadow-xs"
                                                title="Abrir foto"
                                            >
                                                <img src={act.photoUrl} alt="Foto da melhoria" className="w-full h-full object-cover" />
                                            </a>
                                        )}
                                    </div>

                                    {act.status === 'pendente' ? (
                                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                                            <input
                                                type="text"
                                                value={reviewFeedbackMap[act.id] || ''}
                                                onChange={e =>
                                                    setReviewFeedbackMap(prev => ({ ...prev, [act.id]: e.target.value }))
                                                }
                                                placeholder="Comentário / elogio para o colaborador (opcional)..."
                                                className="flex-1 px-3 py-1.5 text-xs border border-slate-200 rounded-lg outline-none focus:border-[#0F3F5C]"
                                            />
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                <button
                                                    type="button"
                                                    onClick={() => handleReviewAction(act, 'aprovada', 0.2)}
                                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-black text-xs cursor-pointer"
                                                >
                                                    ✅ +0.2
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleReviewAction(act, 'aprovada', 0.5)}
                                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs cursor-pointer shadow-xs"
                                                >
                                                    ✅ +0.5 Atitude
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleReviewAction(act, 'aprovada', 1.0)}
                                                    className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs cursor-pointer"
                                                >
                                                    🏆 +1.0
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleReviewAction(act, 'recusada', 0)}
                                                    className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-black text-xs cursor-pointer"
                                                >
                                                    ✕
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="flex items-center justify-between gap-2 text-[11px]">
                                            <span
                                                className={`px-2 py-0.5 rounded-full font-black ${
                                                    act.status === 'aprovada'
                                                        ? 'bg-emerald-100 text-emerald-800'
                                                        : 'bg-rose-100 text-rose-700'
                                                }`}
                                            >
                                                {act.status === 'aprovada'
                                                    ? `✅ Aprovada • +${act.bonusPoints.toFixed(1)} na Atitude`
                                                    : '❌ Não pontuada'}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => handleDeleteAction(act.id)}
                                                className="text-slate-400 hover:text-rose-600 font-bold cursor-pointer"
                                            >
                                                Excluir
                                            </button>
                                        </div>
                                    )}
                                </div>
                            );
                        })}

                        {!showAllActions && pendingMonthActions.length === 0 && (
                            <div className="px-4 py-3 text-xs text-emerald-700 font-bold bg-emerald-50/40">
                                ✅ Todas as ações de {formatMonthLabel(selectedMonth)} já foram avaliadas! Clique em "Ver todas" para consultar.
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Filtros */}
            <div className="flex flex-col sm:flex-row gap-2">
                <input
                    type="text"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    placeholder="Buscar colaborador, setor ou máquina..."
                    className="flex-1 px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl font-medium outline-none focus:border-[#0F3F5C]"
                />
                <select
                    value={sectorFilter}
                    onChange={e => setSectorFilter(e.target.value)}
                    className="px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl font-bold text-slate-700 outline-none focus:border-[#0F3F5C]"
                >
                    {sectors.map(s => (
                        <option key={s} value={s}>
                            {s === 'TODOS' ? 'Todos os Setores' : s}
                        </option>
                    ))}
                </select>
            </div>

            {/* Lista de Colaboradores em Linhas */}
            {loading ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-400 font-bold text-sm">
                    Carregando avaliações CHA...
                </div>
            ) : (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-xs divide-y divide-slate-100 overflow-hidden">
                    {filteredEmployees.map(emp => {
                        const ev = getEmpEvalForMonth(emp.id, selectedMonth);
                        const prev = getPrevEval(emp.id, selectedMonth);
                        const delta = ev && prev ? Number((ev.media - prev.media).toFixed(2)) : null;
                        const empActs = getEmpMonthActions(emp.id);
                        const empPendingActs = empActs.filter(a => a.status === 'pendente').length;
                        const empBonus = getEmpApprovedBonus(emp.id);
                        const xray = getEmployeeMonthlyXray(emp);

                        return (
                            <div
                                key={emp.id}
                                className="p-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition"
                            >
                                <div className="flex items-center gap-3 min-w-0">
                                    <div className="h-10 w-10 rounded-full bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center font-black text-[#0F3F5C]">
                                        {emp.photoUrl ? (
                                            <img src={emp.photoUrl} alt={emp.name} className="h-full w-full object-cover" />
                                        ) : (
                                            emp.name.charAt(0)
                                        )}
                                    </div>
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            <span className="font-black text-sm text-slate-900 truncate">{emp.name}</span>
                                            {xray.feedbackNet !== 0 && (
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                                    xray.feedbackNet > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-700'
                                                }`}>
                                                    ⚡ {xray.feedbackNet > 0 ? `+${xray.feedbackNet.toFixed(1)}` : xray.feedbackNet.toFixed(1)} Feedback
                                                </span>
                                            )}
                                            {empBonus > 0 && (
                                                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">
                                                    🌟 +{empBonus.toFixed(1)} 5S
                                                </span>
                                            )}
                                            {(xray.unjustified > 0 || xray.delays > 0) && (
                                                <span className="px-2 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-[10px] font-black">
                                                    ⚠️ {xray.unjustified > 0 ? `${xray.unjustified}F ` : ''}{xray.delays > 0 ? `${xray.delays}A` : ''}
                                                </span>
                                            )}
                                            {xray.appActiveDays > 0 && (
                                                <span className={`px-2 py-0.5 rounded-full border text-[10px] font-black ${xray.engagement.overallTier.badgeCls}`}>
                                                    {xray.engagement.overallTier.emoji} App: {xray.engagement.overallTier.shortLabel} ({formatIntervalFriendly(xray.engagement.avgIntervalMinutes)})
                                                </span>
                                            )}
                                            {empPendingActs > 0 && (
                                                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-black">
                                                    🔔 {empPendingActs} melhoria(s)
                                                </span>
                                            )}
                                        </div>
                                        <div className="text-[11px] text-slate-500 font-semibold truncate">
                                            {emp.sector || 'Geral'}
                                            {emp.assignedMachine ? ` • ${emp.assignedMachine}` : ''}
                                        </div>
                                        {ev?.improvementPlan && (
                                            <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2 py-0.5 mt-1 truncate max-w-xl">
                                                🎯 Melhorar: {ev.improvementPlan}
                                            </div>
                                        )}
                                        {ev && (
                                            <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                                                {ev.acknowledgedAt ? (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-black">
                                                        ✅ Lido em {formatDateTimeBR(ev.acknowledgedAt)}
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-[10px] font-black animate-pulse">
                                                        🔔 Aguardando leitura do colaborador
                                                    </span>
                                                )}
                                                {ev.employeeReply && (
                                                    <span className="text-[11px] text-sky-900 bg-sky-50 border border-sky-200 rounded-md px-2 py-0.5 font-semibold max-w-xl">
                                                        💬 Resposta: "{ev.employeeReply}"
                                                    </span>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>

                                <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                                    {ev ? (
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-bold tabular-nums">
                                                C:{ev.conhecimento.toFixed(1)}
                                            </span>
                                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-bold tabular-nums">
                                                H:{ev.habilidade.toFixed(1)}
                                            </span>
                                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-bold tabular-nums">
                                                A:{ev.atitude.toFixed(1)}
                                            </span>
                                            <span className={`px-2.5 py-0.5 rounded-full border text-xs font-black tabular-nums ${scoreBadgeClass(ev.media)}`}>
                                                ★ {ev.media.toFixed(1)}
                                            </span>
                                            {delta !== null && (
                                                <span
                                                    className={`px-2 py-0.5 rounded-full text-[10px] font-black tabular-nums ${
                                                        delta > 0
                                                            ? 'bg-emerald-50 text-emerald-700'
                                                            : delta < 0
                                                                ? 'bg-rose-50 text-rose-700'
                                                                : 'bg-slate-100 text-slate-500'
                                                    }`}
                                                >
                                                    {delta > 0 ? `📈 +${delta.toFixed(1)}` : delta < 0 ? `📉 ${delta.toFixed(1)}` : '➡️ 0.0'}
                                                </span>
                                            )}
                                        </div>
                                    ) : (
                                        <span className="px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-black">
                                            ⏳ Pendente
                                        </span>
                                    )}

                                    <button
                                        type="button"
                                        onClick={() => openQuickFeedbackModal(emp)}
                                        className="px-2.5 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 text-xs font-black transition cursor-pointer shrink-0"
                                        title="Dar Elogio ou Ponto de Atenção agora (sem esperar o fim do mês)"
                                    >
                                        ⚡
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => openEvaluateModal(emp)}
                                        className={`px-3.5 py-2 rounded-xl text-xs font-black uppercase transition cursor-pointer shrink-0 ${
                                            ev
                                                ? 'bg-slate-100 hover:bg-slate-200 text-[#0F3F5C]'
                                                : 'bg-[#0F3F5C] hover:bg-[#0A2A3D] text-white shadow-xs'
                                        }`}
                                    >
                                        {ev ? 'Editar' : 'Avaliar'}
                                    </button>
                                </div>
                            </div>
                        );
                    })}

                    {filteredEmployees.length === 0 && (
                        <div className="p-8 text-center text-slate-400 text-sm font-medium">
                            Nenhum colaborador encontrado com esse filtro.
                        </div>
                    )}
                </div>
            )}

            {/* Modal de Avaliação CHA */}
            {editingEmp && (
                <div
                    className="fixed inset-0 z-[160] bg-slate-950/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
                    onClick={() => setEditingEmp(null)}
                >
                    <div
                        className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
                        onClick={e => e.stopPropagation()}
                    >
                        <div className="px-5 py-4 bg-[#0F3F5C] text-white flex items-center justify-between gap-2">
                            <div className="min-w-0">
                                <div className="text-[10px] font-black uppercase tracking-wider text-sky-200">
                                    Avaliação CHA • {formatMonthLabel(selectedMonth)} ({formatDateBR(lastBusinessDay)})
                                </div>
                                <h3 className="text-base font-black truncate !text-white">{editingEmp.name}</h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setEditingEmp(null)}
                                className="w-8 h-8 rounded-full bg-white/15 text-white font-black flex items-center justify-center shrink-0 cursor-pointer"
                            >
                                ✕
                            </button>
                        </div>

                        <form onSubmit={handleSaveEvaluation} className="p-4 space-y-3 overflow-y-auto">
                            {renderScoreSelector(
                                '📘 Conhecimento (0 a 5)',
                                'Domínio técnico, normas, processos e máquinas',
                                conhecimento,
                                setConhecimento
                            )}
                            {renderScoreSelector(
                                '🛠️ Habilidade (0 a 5)',
                                'Execução prática, qualidade, agilidade e segurança',
                                habilidade,
                                setHabilidade
                            )}
                            {renderScoreSelector(
                                '🔥 Atitude (0 a 5)',
                                'Disciplina, 5S, EPI, pontualidade, postura e proatividade',
                                atitude,
                                setAtitude
                            )}

                            {/* RAIO-X AUTOMÁTICO DO MÊS (INCONSISTÊNCIAS + FEEDBACKS + 5S) */}
                            {(() => {
                                const xray = getEmployeeMonthlyXray(editingEmp);
                                return (
                                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                                        <div className="flex items-center justify-between gap-2 flex-wrap">
                                            <span className="text-[10px] font-black uppercase text-slate-700">
                                                🧾 Raio-X de Atitude no Mês ({formatMonthLabel(selectedMonth)})
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => setAtitude(xray.suggestedAtitude)}
                                                className="px-2.5 py-1 rounded-lg bg-[#0F3F5C] hover:bg-[#0A2A3D] text-white text-[10px] font-black uppercase cursor-pointer"
                                            >
                                                Usar sugerida ({xray.suggestedAtitude.toFixed(1)})
                                            </button>
                                        </div>
                                        <div className="grid grid-cols-3 gap-1.5 text-center text-[10px]">
                                            <div className="bg-white border border-slate-200 rounded-lg p-1.5">
                                                <div className="font-bold text-slate-400 uppercase">Inconsistências</div>
                                                <div className={`font-black mt-0.5 ${xray.unjustified > 0 || xray.delays > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                                                    {xray.unjustified}F • {xray.delays}A
                                                </div>
                                                <div className="text-[9px] text-slate-500">
                                                    {xray.inconsistencyImpact > 0 ? `+${xray.inconsistencyImpact} bônus` : `${xray.inconsistencyImpact}`}
                                                </div>
                                            </div>
                                            <div className="bg-white border border-slate-200 rounded-lg p-1.5">
                                                <div className="font-bold text-slate-400 uppercase">Feedbacks Dia</div>
                                                <div className={`font-black mt-0.5 ${xray.feedbackNet >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                                                    {xray.feedbackNet > 0 ? `+${xray.feedbackNet.toFixed(1)}` : xray.feedbackNet.toFixed(1)}
                                                </div>
                                                <div className="text-[9px] text-slate-500">
                                                    {xray.elogiosCount}👍 / {xray.alertasCount}⚠️
                                                </div>
                                            </div>
                                            <div className="bg-white border border-slate-200 rounded-lg p-1.5">
                                                <div className="font-bold text-slate-400 uppercase">Melhorias 5S</div>
                                                <div className="font-black text-emerald-600 mt-0.5">
                                                    +{xray.bonus5s.toFixed(1)}
                                                </div>
                                                <div className="text-[9px] text-slate-500">aprovadas</div>
                                            </div>
                                        </div>

                                        {xray.empFeedbacks.length > 0 && (
                                            <div className="space-y-1 pt-1">
                                                {xray.empFeedbacks.slice(0, 5).map(fb => {
                                                    const cat = getFeedbackCategoryMeta(fb.category);
                                                    return (
                                                        <div key={fb.id} className="text-[11px] bg-white border border-slate-200 rounded-lg px-2 py-1 flex items-center justify-between gap-2">
                                                            <span className="truncate text-slate-700 font-semibold">
                                                                {fb.type === 'elogio' ? '🌟' : '⚠️'} {cat.emoji} {fb.description}
                                                            </span>
                                                            <div className="flex items-center gap-1.5 shrink-0">
                                                                <span className={`font-black text-[10px] ${fb.points >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                                                                    {fb.points > 0 ? `+${fb.points.toFixed(1)}` : fb.points.toFixed(1)}
                                                                </span>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleDeleteFeedback(fb.id)}
                                                                    className="text-slate-300 hover:text-rose-600 font-black"
                                                                    title="Excluir"
                                                                >
                                                                    ✕
                                                                </button>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                );
                            })()}

                            {/* 4º PILAR: RESULTADOS & USO DO APP (0 a 5) */}
                            {renderScoreSelector(
                                '📈 Resultados & Uso do App (0 a 5)',
                                'Frequência no app, apontamentos corretos e entrega de produção',
                                resultados,
                                setResultados
                            )}

                            {(() => {
                                const xray = getEmployeeMonthlyXray(editingEmp);
                                return (
                                    <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-3 space-y-1.5">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-[10px] font-black uppercase text-[#0F3F5C]">
                                                📱 Engajamento no App & Produção ({formatMonthLabel(selectedMonth)})
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => setResultados(xray.suggestedResults)}
                                                className="px-2 py-0.5 rounded bg-[#0F3F5C] text-white text-[10px] font-black cursor-pointer"
                                            >
                                                Sugerida: {xray.suggestedResults.toFixed(1)}
                                            </button>
                                        </div>
                                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                                            <div className="bg-white border border-sky-200 rounded-lg px-2.5 py-1.5">
                                                <div className="text-[9px] font-black uppercase text-slate-400">Acessos no App</div>
                                                <div className="font-black text-slate-800">
                                                    {xray.appActiveDays} dia(s) • {xray.appTotalAccesses} acesso(s)
                                                </div>
                                                <div className="text-[10px] text-slate-500">
                                                    Média: {xray.avgAccessesPerDay}x por dia ativo
                                                </div>
                                            </div>
                                            <div className="bg-white border border-sky-200 rounded-lg px-2.5 py-1.5">
                                                <div className="text-[9px] font-black uppercase text-slate-400">Turnos / Produção</div>
                                                <div className="font-black text-slate-800">
                                                    {xray.shiftsCount} turno(s){xray.autoClosedShifts > 0 ? ` (${xray.autoClosedShifts} esquecido)` : ''}
                                                </div>
                                                <div className="text-[10px] text-slate-500">
                                                    {xray.totalKg > 0 ? `${xray.totalKg.toLocaleString('pt-BR')} kg ` : ''}
                                                    {xray.totalPcs > 0 ? `${xray.totalPcs.toLocaleString('pt-BR')} pçs` : ''}
                                                    {xray.totalKg === 0 && xray.totalPcs === 0 ? 'Sem apontamentos no mês' : ''}
                                                </div>
                                            </div>
                                        </div>

                                        {/* Detalhamento Dia a Dia de Engajamento no App */}
                                        {xray.dailyBreakdown.length > 0 && (
                                            <div className="pt-1.5 border-t border-sky-200/80 space-y-1">
                                                <div className="text-[9px] font-black uppercase text-[#0F3F5C]">
                                                    📅 Engajamento Dia a Dia ({xray.dailyBreakdown.length} dia(s))
                                                </div>
                                                <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5">
                                                    {xray.dailyBreakdown.map(day => (
                                                        <div
                                                            key={day.dateKey}
                                                            className="bg-white border border-sky-100 rounded-lg px-2 py-1 flex items-center justify-between gap-2 text-[10px]"
                                                        >
                                                            <div className="flex items-center gap-1.5 min-w-0">
                                                                <span className="font-mono font-black text-[#0F3F5C] shrink-0">
                                                                    {day.dateLabel}
                                                                </span>
                                                                <span className={`px-1.5 py-0.2 rounded border font-black shrink-0 ${day.tier.badgeCls}`}>
                                                                    {day.tier.emoji} {day.tier.shortLabel}
                                                                </span>
                                                                <span className="text-slate-500 font-bold shrink-0">
                                                                    {day.accesses}x ({formatIntervalFriendly(day.avgIntervalMinutes)})
                                                                </span>
                                                            </div>
                                                            <div className="font-bold text-emerald-700 shrink-0">
                                                                {day.shifts > 0
                                                                    ? `${day.shifts}t${day.kg > 0 ? ` • ${day.kg}kg` : ''}${day.pcs > 0 ? ` • ${day.pcs}pçs` : ''}`
                                                                    : day.firstTime ? `${day.firstTime}${day.lastTime && day.lastTime !== day.firstTime ? `–${day.lastTime}` : ''}` : '—'}
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })()}

                            {(() => {
                                const empMonthActs = getEmpMonthActions(editingEmp.id);
                                const approvedBonus = getEmpApprovedBonus(editingEmp.id);
                                if (empMonthActs.length === 0) return null;
                                return (
                                    <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 space-y-2">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-[10px] font-black uppercase text-emerald-900">
                                                🌟 Ações de Melhoria / 5S no Mês ({empMonthActs.length})
                                            </span>
                                            {approvedBonus > 0 && (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setAtitude(prev => Math.min(5, Number((prev + approvedBonus).toFixed(1))))
                                                    }
                                                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black uppercase cursor-pointer"
                                                >
                                                    + Somar +{approvedBonus.toFixed(1)} na Atitude
                                                </button>
                                            )}
                                        </div>
                                        <div className="space-y-1">
                                            {empMonthActs.map(act => {
                                                const cat = getCategoryMeta(act.category);
                                                return (
                                                    <div key={act.id} className="text-[11px] bg-white border border-emerald-200 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2">
                                                        <span className="text-slate-700 font-semibold truncate">
                                                            {cat.emoji} <strong>{cat.label}:</strong> {act.description}
                                                        </span>
                                                        <span className="shrink-0 font-black text-[10px] text-emerald-700">
                                                            {act.status === 'aprovada'
                                                                ? `+${act.bonusPoints.toFixed(1)}`
                                                                : act.status === 'pendente'
                                                                    ? '⏳'
                                                                    : '✕'}
                                                        </span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                );
                            })()}

                            <div className="flex items-center justify-between bg-sky-50 border border-sky-200 rounded-xl px-4 py-2.5">
                                <span className="text-xs font-black uppercase text-[#0F3F5C]">Média do Mês</span>
                                <span className={`text-2xl font-black tabular-nums ${scoreColorClass(previewMedia)}`}>
                                    {previewMedia.toFixed(1)} <span className="text-xs text-slate-400">/ 5.0</span>
                                </span>
                            </div>

                            <div>
                                <label className="block text-[11px] font-black uppercase text-amber-800 mb-1">
                                    🎯 O que deve melhorar para o próximo mês *
                                </label>
                                <textarea
                                    required
                                    rows={3}
                                    value={improvementPlan}
                                    onChange={e => setImprovementPlan(e.target.value)}
                                    placeholder="Ex: Manter área de trabalho mais organizada (5S), usar óculos de proteção em 100% do turno, agilizar troca de rolo..."
                                    className="w-full p-3 text-sm border border-slate-300 rounded-xl outline-none focus:border-[#0F3F5C]"
                                />
                            </div>

                            <div>
                                <label className="block text-[11px] font-black uppercase text-emerald-700 mb-1">
                                    ✅ Pontos positivos do mês (opcional)
                                </label>
                                <input
                                    type="text"
                                    value={strengths}
                                    onChange={e => setStrengths(e.target.value)}
                                    placeholder="Ex: Zero faltas, ajudou colegas, bateu meta..."
                                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl outline-none focus:border-[#0F3F5C]"
                                />
                            </div>

                            <div className="flex items-center gap-2 pt-1">
                                {getEmpEvalForMonth(editingEmp.id, selectedMonth) && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const existing = getEmpEvalForMonth(editingEmp.id, selectedMonth);
                                            if (existing) handleDeleteEvaluation(existing);
                                        }}
                                        className="px-3.5 py-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-black text-xs uppercase cursor-pointer"
                                    >
                                        Excluir
                                    </button>
                                )}
                                <button
                                    type="submit"
                                    disabled={saving}
                                    className="flex-1 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-sm uppercase tracking-wide shadow-md active:scale-95 transition disabled:opacity-50 cursor-pointer"
                                >
                                    {saving ? 'Salvando...' : '✅ Salvar Avaliação CHA'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
            {/* Modal de Feedback Diário Instantâneo (Elogio / Ponto de Atenção) */}
            {isFeedbackModalOpen && (
                <div
                    className="fixed inset-0 z-[170] bg-slate-950/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
                    onClick={() => setIsFeedbackModalOpen(false)}
                >
                    <div
                        className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
                        onClick={e => e.stopPropagation()}
                    >
                        <div className={`px-4 py-3.5 text-white flex items-center justify-between gap-2 ${
                            fbType === 'elogio' ? 'bg-emerald-700' : 'bg-rose-700'
                        }`}>
                            <div>
                                <h3 className="text-base font-black uppercase !text-white">
                                    {fbType === 'elogio' ? '🌟 Registrar Elogio (+ Pontos)' : '⚠️ Registrar Ponto de Atenção (- Pontos)'}
                                </h3>
                                <p className="text-[11px] text-white/85">
                                    Aparece na hora no celular dele e acumula para o mês!
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsFeedbackModalOpen(false)}
                                className="w-8 h-8 rounded-full bg-white/15 text-white font-black flex items-center justify-center cursor-pointer"
                            >
                                ✕
                            </button>
                        </div>

                        <form onSubmit={handleSaveQuickFeedback} className="p-4 space-y-3.5 overflow-y-auto">
                            <div className="grid grid-cols-2 gap-2">
                                <button
                                    type="button"
                                    onClick={() => setFbType('elogio')}
                                    className={`py-2.5 rounded-xl font-black text-xs uppercase border-2 transition cursor-pointer ${
                                        fbType === 'elogio'
                                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                                            : 'bg-slate-50 text-slate-600 border-slate-200'
                                    }`}
                                >
                                    🌟 Elogio (+)
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setFbType('alerta')}
                                    className={`py-2.5 rounded-xl font-black text-xs uppercase border-2 transition cursor-pointer ${
                                        fbType === 'alerta'
                                            ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                                            : 'bg-slate-50 text-slate-600 border-slate-200'
                                    }`}
                                >
                                    ⚠️ Atenção (-)
                                </button>
                            </div>

                            <div>
                                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                                    Colaborador *
                                </label>
                                <select
                                    required
                                    value={fbEmployeeId}
                                    onChange={e => setFbEmployeeId(e.target.value)}
                                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-bold outline-none focus:border-[#0F3F5C]"
                                >
                                    {activeEmployees.map(emp => (
                                        <option key={emp.id} value={emp.id}>
                                            {emp.name} ({emp.sector || 'Geral'})
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1.5">
                                    Categoria
                                </label>
                                <div className="grid grid-cols-3 gap-1.5">
                                    {FEEDBACK_CATEGORIES.map(cat => (
                                        <button
                                            key={cat.id}
                                            type="button"
                                            onClick={() => setFbCategory(cat.id)}
                                            className={`p-2 rounded-xl border text-center transition cursor-pointer ${
                                                fbCategory === cat.id
                                                    ? 'bg-[#0F3F5C] text-white border-[#0F3F5C]'
                                                    : 'bg-slate-50 text-slate-700 border-slate-200'
                                            }`}
                                        >
                                            <div className="text-base leading-none">{cat.emoji}</div>
                                            <div className="text-[10px] font-black mt-1 truncate">{cat.label}</div>
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div>
                                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1.5">
                                    Peso na Pontuação de Atitude
                                </label>
                                <div className="grid grid-cols-3 gap-2">
                                    {[0.2, 0.5, 1.0].map(pts => (
                                        <button
                                            key={pts}
                                            type="button"
                                            onClick={() => setFbPoints(pts)}
                                            className={`py-2 rounded-xl font-black text-sm border-2 cursor-pointer ${
                                                fbPoints === pts
                                                    ? fbType === 'elogio'
                                                        ? 'bg-emerald-600 text-white border-emerald-600'
                                                        : 'bg-rose-600 text-white border-rose-600'
                                                    : 'bg-white text-slate-700 border-slate-200'
                                            }`}
                                        >
                                            {fbType === 'elogio' ? `+${pts.toFixed(1)}` : `-${pts.toFixed(1)}`}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div>
                                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                                    O que aconteceu? *
                                </label>
                                <textarea
                                    required
                                    rows={3}
                                    value={fbDescription}
                                    onChange={e => setFbDescription(e.target.value)}
                                    placeholder={
                                        fbType === 'elogio'
                                            ? 'Ex: Deixou a máquina impecável e ajudou na organização dos rolos!'
                                            : 'Ex: Estava operando sem óculos de proteção. Atenção redobrada com EPI!'
                                    }
                                    className="w-full p-3 text-sm border border-slate-300 rounded-xl outline-none focus:border-[#0F3F5C]"
                                />
                            </div>

                            <button
                                type="submit"
                                disabled={savingFb}
                                className={`w-full py-3.5 rounded-xl text-white font-black text-sm uppercase tracking-wide shadow-md active:scale-95 transition disabled:opacity-50 cursor-pointer ${
                                    fbType === 'elogio'
                                        ? 'bg-emerald-600 hover:bg-emerald-500'
                                        : 'bg-rose-600 hover:bg-rose-500'
                                }`}
                            >
                                {savingFb
                                    ? 'Enviando...'
                                    : fbType === 'elogio'
                                        ? '🌟 Enviar Elogio Agora'
                                        : '⚠️ Enviar Ponto de Atenção'}
                            </button>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

// ============================================================================
// 2. MODAL DE EVOLUÇÃO CHA DO COLABORADOR (MOBILE-FIRST)
// ============================================================================
interface EmployeeChaEvolutionModalProps {
    employee: Employee;
    evaluations: MonthlyChaEvaluation[];
    dailyFeedbacks?: EmployeeDailyFeedback[];
    engagement?: MonthlyEngagementSummary | null;
    bestRecords?: PersonalBestRecord[];
    onAcknowledgeFeedback?: (id: string) => Promise<void>;
    onClose: () => void;
    onAcknowledged?: (updatedForEmployee: MonthlyChaEvaluation[]) => void;
}

export const EmployeeChaEvolutionModal: React.FC<EmployeeChaEvolutionModalProps> = ({
    employee,
    evaluations,
    dailyFeedbacks = [],
    engagement = null,
    bestRecords = [],
    onAcknowledgeFeedback,
    onClose,
    onAcknowledged,
}) => {
    const [replyText, setReplyText] = useState('');
    const [submittingAck, setSubmittingAck] = useState(false);

    const sortedAsc = useMemo(
        () => [...evaluations].sort((a, b) => a.month.localeCompare(b.month)),
        [evaluations]
    );
    const sortedDesc = useMemo(() => [...sortedAsc].reverse(), [sortedAsc]);

    const latest = sortedDesc[0] || null;
    const previous = sortedDesc[1] || null;
    const delta = latest && previous ? Number((latest.media - previous.media).toFixed(2)) : null;

    const handleConfirmAndReply = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!latest) return;
        setSubmittingAck(true);
        try {
            const allUpdated = await acknowledgeMonthlyChaEvaluation(
                latest.id,
                replyText,
                employee.name
            );
            const mine = allUpdated
                .filter(ev => ev.employeeId === employee.id)
                .sort((a, b) => b.month.localeCompare(a.month));
            setReplyText('');
            if (onAcknowledged) onAcknowledged(mine);
        } catch (err) {
            console.error(err);
            alert('Erro ao confirmar leitura da avaliação.');
        } finally {
            setSubmittingAck(false);
        }
    };

    const chartItems = sortedAsc.slice(-6); // últimos 6 meses no gráfico

    const renderMeter = (label: string, val: number, prevVal?: number) => {
        const diff = prevVal !== undefined ? Number((val - prevVal).toFixed(1)) : null;
        const pct = Math.max(0, Math.min(100, (val / 5) * 100));
        return (
            <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                    <span className="font-black text-slate-700">{label}</span>
                    <div className="flex items-center gap-1.5">
                        {diff !== null && diff !== 0 && (
                            <span
                                className={`text-[10px] font-black ${
                                    diff > 0 ? 'text-emerald-600' : 'text-rose-600'
                                }`}
                            >
                                {diff > 0 ? `▲ +${diff.toFixed(1)}` : `▼ ${diff.toFixed(1)}`}
                            </span>
                        )}
                        <span className={`font-black tabular-nums ${scoreColorClass(val)}`}>
                            {val.toFixed(1)}/5
                        </span>
                    </div>
                </div>
                <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                        className={`h-full rounded-full transition-all duration-500 ${scoreBarBgClass(val)}`}
                        style={{ width: `${pct}%` }}
                    />
                </div>
            </div>
        );
    };

    return (
        <div
            className="fixed inset-0 z-[160] bg-slate-950/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={onClose}
        >
            <div
                className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
                onClick={e => e.stopPropagation()}
            >
                <div className="px-4 py-3.5 bg-[#0F3F5C] text-white flex items-center justify-between gap-2 shrink-0">
                    <div className="min-w-0">
                        <h3 className="text-base font-black uppercase truncate !text-white">⭐ Minhas Avaliações (CHA)</h3>
                        <p className="text-[11px] text-sky-200 truncate">
                            {employee.name} • Evolução mensal (0 a 5)
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="w-8 h-8 rounded-full bg-white/15 text-white font-black flex items-center justify-center shrink-0 cursor-pointer"
                    >
                        ✕
                    </button>
                </div>

                <div className="p-4 space-y-3.5 overflow-y-auto">
                    {/* 🏆 Meu Melhor Recorde (Trefila kg • Treliça pçs • Malha pçs) */}
                    {bestRecords.length > 0 && (
                        <div className="bg-gradient-to-br from-amber-50 to-yellow-50 border border-amber-300 rounded-2xl p-3 space-y-2 shadow-2xs">
                            <div className="text-[10px] font-black uppercase tracking-wider text-amber-900">
                                🏆 Meu Melhor Recorde em 1 Dia
                            </div>
                            <div className="space-y-1.5">
                                {bestRecords.map(rec => (
                                    <div
                                        key={rec.category}
                                        className="bg-white rounded-xl border border-amber-200 px-3 py-2.5 space-y-1.5"
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-1.5 min-w-0">
                                                <span className="text-base shrink-0">{rec.emoji}</span>
                                                <span className="text-xs font-black uppercase text-slate-900">
                                                    {rec.category}
                                                </span>
                                                <span className="text-[10px] text-slate-400 font-bold">
                                                    • {rec.dateLabel}
                                                </span>
                                            </div>
                                            <span className="text-base font-black text-amber-700 tabular-nums shrink-0">
                                                {rec.value.toLocaleString('pt-BR')} <span className="text-[11px] font-bold">{rec.unit}</span>
                                            </span>
                                        </div>
                                        {(rec.modelLabel || rec.sizeLabel) && (
                                            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                                                {rec.modelLabel && (
                                                    <span className="px-2 py-0.5 rounded-md bg-amber-100 border border-amber-300 text-amber-950 text-[11px] font-black leading-snug whitespace-normal break-words">
                                                        {rec.modelLabel}
                                                    </span>
                                                )}
                                                {rec.sizeLabel && (
                                                    <span className="px-2 py-0.5 rounded-md bg-[#0F3F5C] text-white text-[11px] font-black shrink-0">
                                                        📏 {rec.sizeLabel}
                                                    </span>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Meu Engajamento no App (Mês Atual + Histórico Dia a Dia) */}
                    {engagement && (
                        <div className={`rounded-2xl border p-3 space-y-2 ${engagement.overallTier.bgCls}`}>
                            <div className="flex items-center justify-between gap-2">
                                <div>
                                    <div className="text-[10px] font-black uppercase tracking-wider text-slate-600">
                                        📱 Meu Engajamento no App ({formatMonthShort(engagement.month)})
                                    </div>
                                    <div className="text-[11px] font-bold text-slate-700 mt-0.5">
                                        {engagement.totalAccesses > 0
                                            ? `${engagement.activeDays} dia(s) • ${engagement.totalAccesses} acesso(s) • ${formatIntervalFriendly(engagement.avgIntervalMinutes)}`
                                            : 'Nenhum acesso registrado ainda este mês'}
                                    </div>
                                </div>
                                <span className={`px-2.5 py-1 rounded-full border text-xs font-black shrink-0 ${engagement.overallTier.badgeCls}`}>
                                    {engagement.overallTier.emoji} {engagement.overallTier.shortLabel}
                                </span>
                            </div>

                            <div className="text-[10px] font-bold text-slate-500 bg-white/80 rounded-lg px-2 py-1 border border-black/5">
                                🎯 Meta: <strong>&lt; 1h</strong> Excelente • <strong>~1h</strong> Bom • <strong>2h+</strong> Ruim
                            </div>

                            {engagement.daily.length > 0 && (
                                <div className="max-h-32 overflow-y-auto space-y-1">
                                    {[...engagement.daily].reverse().map(d => (
                                        <div
                                            key={d.dateKey}
                                            className="bg-white rounded-lg border border-black/5 px-2.5 py-1 flex items-center justify-between gap-2 text-[11px]"
                                        >
                                            <div className="flex items-center gap-1.5 min-w-0">
                                                <span className="font-mono font-black text-slate-700">{d.dateLabel}</span>
                                                <span className="text-slate-500 font-semibold">
                                                    {d.accesses}x ({formatIntervalFriendly(d.avgIntervalMinutes)})
                                                </span>
                                            </div>
                                            <span className={`px-2 py-0.5 rounded-full border text-[9px] font-black shrink-0 ${d.tier.badgeCls}`}>
                                                {d.tier.emoji} {d.tier.shortLabel}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {/* Feedbacks Diários do Gestor (Elogios & Pontos de Atenção) */}
                    {dailyFeedbacks.length > 0 && (() => {
                        const curMonth = getCurrentMonthKey();
                        const monthFbs = dailyFeedbacks.filter(f => f.month === curMonth);
                        const monthBalance = Number(
                            monthFbs.reduce((acc, f) => acc + (Number(f.points) || 0), 0).toFixed(1)
                        );
                        return (
                            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-700">
                                        ⚡ Feedbacks do Gestor ({dailyFeedbacks.length})
                                    </span>
                                    <span
                                        className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                            monthBalance > 0
                                                ? 'bg-emerald-100 text-emerald-800'
                                                : monthBalance < 0
                                                    ? 'bg-rose-100 text-rose-700'
                                                    : 'bg-slate-200 text-slate-600'
                                        }`}
                                    >
                                        Mês: {monthBalance > 0 ? `+${monthBalance.toFixed(1)}` : monthBalance.toFixed(1)} pts
                                    </span>
                                </div>
                                <div className="space-y-1.5">
                                    {dailyFeedbacks.slice(0, 8).map(fb => {
                                        const cat = getFeedbackCategoryMeta(fb.category);
                                        const isElogio = fb.type === 'elogio';
                                        return (
                                            <div
                                                key={fb.id}
                                                className={`p-2.5 rounded-xl border text-xs space-y-1.5 ${
                                                    isElogio
                                                        ? 'bg-emerald-50/90 border-emerald-200'
                                                        : 'bg-rose-50/90 border-rose-200'
                                                }`}
                                            >
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className={`font-black ${isElogio ? 'text-emerald-900' : 'text-rose-900'}`}>
                                                        {isElogio ? '🌟 Elogio' : '⚠️ Atenção'} • {cat.emoji} {cat.label}
                                                    </span>
                                                    <span
                                                        className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                                                            isElogio ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                                                        }`}
                                                    >
                                                        {fb.points > 0 ? `+${fb.points.toFixed(1)}` : fb.points.toFixed(1)}
                                                    </span>
                                                </div>
                                                <p className="text-[11px] text-slate-700 font-semibold leading-snug whitespace-normal break-words">
                                                    {fb.description}
                                                </p>
                                                <div className="flex items-center justify-between gap-2 pt-0.5">
                                                    <span className="text-[10px] text-slate-400 font-semibold">
                                                        {formatDateTimeBR(fb.createdAt)}
                                                    </span>
                                                    {!fb.acknowledgedAt && onAcknowledgeFeedback ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => onAcknowledgeFeedback(fb.id)}
                                                            className="px-2.5 py-1 rounded-lg bg-[#0F3F5C] text-white text-[10px] font-black uppercase active:scale-95 cursor-pointer"
                                                        >
                                                            👍 OK, Ciente
                                                        </button>
                                                    ) : (
                                                        <span className="text-[10px] font-black text-emerald-700">✅ Ciente</span>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })()}

                    {!latest ? (
                        <div className="text-center py-10 px-4 bg-slate-50 rounded-2xl border border-dashed border-slate-200 space-y-2">
                            <div className="text-3xl">⭐</div>
                            <div className="font-black text-slate-800 text-sm">
                                Nenhuma avaliação mensal lançada ainda
                            </div>
                            <p className="text-xs text-slate-500">
                                Todo último dia útil do mês sua nota de <strong>Conhecimento, Habilidade e Atitude (0 a 5)</strong> e as metas de melhoria aparecerão aqui.
                            </p>
                        </div>
                    ) : (
                        <>
                            {/* Card da Última Avaliação + Tendência */}
                            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-3">
                                <div className="flex items-center justify-between gap-2">
                                    <div>
                                        <div className="text-[10px] font-black uppercase text-slate-400">
                                            Última Avaliação • {formatMonthLabel(latest.month)}
                                        </div>
                                        <div className="text-[11px] text-slate-500 font-semibold">
                                            Fechamento: {formatDateBR(latest.evaluationDate)}
                                        </div>
                                    </div>
                                    <div className="text-right">
                                        <div className={`text-2xl font-black tabular-nums leading-none ${scoreColorClass(latest.media)}`}>
                                            {latest.media.toFixed(1)}
                                            <span className="text-xs text-slate-400 font-bold">/5</span>
                                        </div>
                                        {delta !== null && (
                                            <div
                                                className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-black ${
                                                    delta > 0
                                                        ? 'bg-emerald-100 text-emerald-800'
                                                        : delta < 0
                                                            ? 'bg-rose-100 text-rose-800'
                                                            : 'bg-slate-200 text-slate-600'
                                                }`}
                                            >
                                                {delta > 0
                                                    ? `📈 +${delta.toFixed(1)} Melhorou!`
                                                    : delta < 0
                                                        ? `📉 ${delta.toFixed(1)} Caiu — Atenção!`
                                                        : '➡️ Manteve a nota'}
                                            </div>
                                        )}
                                    </div>
                                </div>

                                <div className="space-y-2.5 pt-1">
                                    {renderMeter('📘 Conhecimento', latest.conhecimento, previous?.conhecimento)}
                                    {renderMeter('🛠️ Habilidade', latest.habilidade, previous?.habilidade)}
                                    {renderMeter('🔥 Atitude', latest.atitude, previous?.atitude)}
                                    {latest.resultados !== undefined &&
                                        renderMeter('📈 Resultados & App', latest.resultados, previous?.resultados)}
                                </div>
                            </div>

                            {/* O que melhorar para o próximo mês */}
                            {latest.improvementPlan && (
                                <div className="bg-amber-50 border border-amber-300 rounded-2xl p-3.5 space-y-1">
                                    <div className="text-[10px] font-black uppercase tracking-wider text-amber-800">
                                        🎯 O que melhorar para o próximo mês
                                    </div>
                                    <p className="text-xs sm:text-sm font-bold text-slate-800 leading-relaxed whitespace-pre-line">
                                        {latest.improvementPlan}
                                    </p>
                                </div>
                            )}

                            {latest.strengths && (
                                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3 space-y-1">
                                    <div className="text-[10px] font-black uppercase tracking-wider text-emerald-700">
                                        ✅ Pontos Positivos
                                    </div>
                                    <p className="text-xs font-bold text-emerald-950">{latest.strengths}</p>
                                </div>
                            )}

                            {/* CIÊNCIA & RESPOSTA DO COLABORADOR */}
                            {!latest.acknowledgedAt ? (
                                <form
                                    onSubmit={handleConfirmAndReply}
                                    className="bg-sky-50 border-2 border-[#0F3F5C] rounded-2xl p-3.5 space-y-2.5 shadow-sm"
                                >
                                    <div className="flex items-center gap-2">
                                        <span className="text-lg">✍️</span>
                                        <div>
                                            <div className="text-xs font-black uppercase text-[#0F3F5C]">
                                                Confirmar Leitura e Responder ao Gestor
                                            </div>
                                            <div className="text-[11px] text-slate-600 font-semibold">
                                                Deixe seu comentário sobre essa avaliação e o que vai focar no próximo mês:
                                            </div>
                                        </div>
                                    </div>
                                    <textarea
                                        required
                                        rows={2}
                                        value={replyText}
                                        onChange={e => setReplyText(e.target.value)}
                                        placeholder="Ex: Li e concordo! Vou caprichar mais na organização 5S e no ritmo..."
                                        className="w-full p-2.5 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl outline-none focus:border-[#0F3F5C]"
                                    />
                                    <button
                                        type="submit"
                                        disabled={submittingAck}
                                        className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs sm:text-sm uppercase tracking-wide shadow-md active:scale-95 transition disabled:opacity-50 cursor-pointer"
                                    >
                                        {submittingAck ? 'Enviando...' : '✅ Li, Entendi e Enviar Resposta'}
                                    </button>
                                </form>
                            ) : (
                                <div className="bg-emerald-50/80 border border-emerald-200 rounded-2xl p-3 space-y-1">
                                    <div className="text-[10px] font-black uppercase text-emerald-700">
                                        ✅ Leitura confirmada em {formatDateTimeBR(latest.acknowledgedAt)}
                                    </div>
                                    {latest.employeeReply && (
                                        <p className="text-xs font-bold text-slate-800">
                                            💬 Sua resposta: "{latest.employeeReply}"
                                        </p>
                                    )}
                                </div>
                            )}

                            {/* Gráfico Visual de Evolução Mês a Mês */}
                            {chartItems.length >= 2 && (
                                <div className="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-2.5">
                                    <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                                        📊 Sua Evolução Mês a Mês (Média CHA)
                                    </div>
                                    <div className="flex items-end justify-between gap-2 h-28 pt-4 px-1">
                                        {chartItems.map(item => {
                                            const hPct = Math.max(12, Math.round((item.media / 5) * 100));
                                            return (
                                                <div key={item.id} className="flex-1 flex flex-col items-center justify-end h-full min-w-0">
                                                    <span className={`text-[10px] font-black tabular-nums mb-1 ${scoreColorClass(item.media)}`}>
                                                        {item.media.toFixed(1)}
                                                    </span>
                                                    <div className="w-full max-w-[34px] flex-1 flex items-end">
                                                        <div
                                                            className={`w-full rounded-t-lg transition-all ${scoreBarBgClass(item.media)}`}
                                                            style={{ height: `${hPct}%` }}
                                                        />
                                                    </div>
                                                    <span className="text-[9px] font-bold text-slate-500 mt-1 truncate w-full text-center">
                                                        {formatMonthShort(item.month)}
                                                    </span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {/* Histórico Completo em Linhas */}
                            <div className="space-y-2">
                                <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                                    📅 Histórico de Avaliações ({sortedDesc.length})
                                </div>
                                <div className="space-y-1.5">
                                    {sortedDesc.map((ev, idx) => {
                                        const prevItem = sortedDesc[idx + 1];
                                        const diff = prevItem ? Number((ev.media - prevItem.media).toFixed(1)) : null;
                                        return (
                                            <div
                                                key={ev.id}
                                                className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 space-y-1"
                                            >
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-xs font-black text-slate-800">
                                                        {formatMonthLabel(ev.month)}
                                                    </span>
                                                    <div className="flex items-center gap-1.5">
                                                        {diff !== null && (
                                                            <span
                                                                className={`text-[10px] font-black ${
                                                                    diff > 0
                                                                        ? 'text-emerald-600'
                                                                        : diff < 0
                                                                            ? 'text-rose-600'
                                                                            : 'text-slate-400'
                                                                }`}
                                                            >
                                                                {diff > 0 ? `📈 +${diff.toFixed(1)}` : diff < 0 ? `📉 ${diff.toFixed(1)}` : '➡️'}
                                                            </span>
                                                        )}
                                                        <span className={`px-2 py-0.5 rounded-full border text-[11px] font-black tabular-nums ${scoreBadgeClass(ev.media)}`}>
                                                            ★ {ev.media.toFixed(1)}
                                                        </span>
                                                    </div>
                                                </div>
                                                <div className="flex items-center gap-2 text-[10px] font-bold text-slate-500">
                                                    <span>C: {ev.conhecimento.toFixed(1)}</span>
                                                    <span>•</span>
                                                    <span>H: {ev.habilidade.toFixed(1)}</span>
                                                    <span>•</span>
                                                    <span>A: {ev.atitude.toFixed(1)}</span>
                                                </div>
                                                {ev.improvementPlan && (
                                                    <div className="text-[11px] text-slate-700 bg-white border border-amber-200 rounded-lg px-2 py-1">
                                                        <strong className="text-amber-800">Melhorar:</strong> {ev.improvementPlan}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
};
