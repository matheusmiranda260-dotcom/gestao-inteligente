import React, { useEffect, useMemo, useState } from 'react';
import type { Employee, User } from '../types';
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
    const [loading, setLoading] = useState(true);
    const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthKey());
    const [search, setSearch] = useState('');
    const [sectorFilter, setSectorFilter] = useState('TODOS');
    const [reviewFeedbackMap, setReviewFeedbackMap] = useState<Record<string, string>>({});
    const [showAllActions, setShowAllActions] = useState(false);

    // Modal de lançamento / edição
    const [editingEmp, setEditingEmp] = useState<Employee | null>(null);
    const [conhecimento, setConhecimento] = useState<number>(3);
    const [habilidade, setHabilidade] = useState<number>(3);
    const [atitude, setAtitude] = useState<number>(3);
    const [improvementPlan, setImprovementPlan] = useState<string>('');
    const [strengths, setStrengths] = useState<string>('');
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        const init = async () => {
            setLoading(true);
            const [list, acts] = await Promise.all([
                loadMonthlyChaEvaluations(),
                loadAttitudeActions(),
            ]);
            setEvaluations(list);
            setAttitudeActions(acts);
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

    const openEvaluateModal = (emp: Employee) => {
        const existing = getEmpEvalForMonth(emp.id, selectedMonth);
        setEditingEmp(emp);
        if (existing) {
            setConhecimento(existing.conhecimento);
            setHabilidade(existing.habilidade);
            setAtitude(existing.atitude);
            setImprovementPlan(existing.improvementPlan || '');
            setStrengths(existing.strengths || '');
        } else {
            const prev = getPrevEval(emp.id, selectedMonth);
            setConhecimento(prev ? prev.conhecimento : 3);
            setHabilidade(prev ? prev.habilidade : 3);
            setAtitude(prev ? prev.atitude : 3);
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

    const previewMedia = Number(((conhecimento + habilidade + atitude) / 3).toFixed(2));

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

                <div className="flex items-center gap-2 bg-white/10 border border-white/20 rounded-xl p-2 self-start lg:self-auto">
                    <label className="text-[11px] font-black uppercase text-sky-100 pl-1">Mês:</label>
                    <input
                        type="month"
                        value={selectedMonth}
                        onChange={e => setSelectedMonth(e.target.value || getCurrentMonthKey())}
                        className="px-3 py-1.5 rounded-lg bg-white text-slate-900 font-black text-sm outline-none"
                    />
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
                                            {empBonus > 0 && (
                                                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">
                                                    🌟 +{empBonus.toFixed(1)} Atitude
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
        </div>
    );
};

// ============================================================================
// 2. MODAL DE EVOLUÇÃO CHA DO COLABORADOR (MOBILE-FIRST)
// ============================================================================
interface EmployeeChaEvolutionModalProps {
    employee: Employee;
    evaluations: MonthlyChaEvaluation[];
    onClose: () => void;
    onAcknowledged?: (updatedForEmployee: MonthlyChaEvaluation[]) => void;
}

export const EmployeeChaEvolutionModal: React.FC<EmployeeChaEvolutionModalProps> = ({
    employee,
    evaluations,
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
