import React, { useEffect, useMemo, useState } from 'react';
import type { User } from '../types';
import {
    FinanceColumn,
    FinanceColumnType,
    FinanceExtraItem,
    PersonalFinanceStore,
    formatBRL,
    getDefaultPersonalFinanceStore,
    loadPersonalFinanceStore,
    savePersonalFinanceStore,
} from '../services/personalFinanceService';

interface PersonalFinanceVaultModalProps {
    isOpen: boolean;
    onClose: () => void;
    currentUser: User | null;
}

const parseMoney = (raw: string): number => {
    const cleaned = raw.replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.');
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};

const PersonalFinanceVaultModal: React.FC<PersonalFinanceVaultModalProps> = ({
    isOpen,
    onClose,
    currentUser,
}) => {
    // Segurança estrita: só o usuário 'gestor' pode renderizar/abrir este módulo
    const isExactGestor = (currentUser?.username || '').trim().toLowerCase() === 'gestor';

    const [store, setStore] = useState<PersonalFinanceStore>(getDefaultPersonalFinanceStore);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);

    // Trava de senha/PIN
    const [unlocked, setUnlocked] = useState(false);
    const [pinInput, setPinInput] = useState('');
    const [pinError, setPinError] = useState('');

    // UI
    const [activeTab, setActiveTab] = useState<'monthly' | 'annual' | 'config'>('monthly');
    const [selectedMonthKey, setSelectedMonthKey] = useState<string>('m01_jan');
    const [hideValues, setHideValues] = useState(false);

    // Edição rápida de valor em célula (mensal ou anual)
    const [editingCell, setEditingCell] = useState<{ monthKey: string; colId: string; raw: string } | null>(null);

    // Novo lançamento avulso no mês
    const [addingExtra, setAddingExtra] = useState<FinanceColumnType | null>(null);
    const [extraDesc, setExtraDesc] = useState('');
    const [extraAmount, setExtraAmount] = useState('');

    // Nova coluna fixa (Configurações)
    const [newColType, setNewColType] = useState<FinanceColumnType>('saida');
    const [newColName, setNewColName] = useState('');
    const [newColDue, setNewColDue] = useState('');
    const [newColDefaultVal, setNewColDefaultVal] = useState('');
    const [pinConfigInput, setPinConfigInput] = useState('');
    const [pinSavedMsg, setPinSavedMsg] = useState('');

    useEffect(() => {
        if (!isOpen || !isExactGestor) return;
        let mounted = true;
        setLoading(true);
        loadPersonalFinanceStore().then((loaded) => {
            if (mounted) {
                setStore(loaded);
                setPinConfigInput(loaded.customPin || '');
                setLoading(false);
            }
        });
        return () => {
            mounted = false;
        };
    }, [isOpen, isExactGestor]);

    const persist = async (next: PersonalFinanceStore) => {
        setStore(next);
        setSaving(true);
        try {
            await savePersonalFinanceStore(next);
        } finally {
            setSaving(false);
        }
    };

    const saidaCols = useMemo(() => store.columns.filter((c) => c.type === 'saida'), [store.columns]);
    const entradaCols = useMemo(() => store.columns.filter((c) => c.type === 'entrada'), [store.columns]);

    const getMonthTotals = (monthKey: string) => {
        const m = store.months.find((x) => x.key === monthKey);
        const extras = (store.extras || []).filter((e) => e.monthKey === monthKey);
        let totalSaidas = 0;
        let totalSaidasPagas = 0;
        let totalEntradas = 0;
        let totalEntradasRecebidas = 0;

        if (m) {
            saidaCols.forEach((c) => {
                const v = Number(m.values[c.id] || 0);
                totalSaidas += v;
                if (m.paid[c.id]) totalSaidasPagas += v;
            });
            entradaCols.forEach((c) => {
                const v = Number(m.values[c.id] || 0);
                totalEntradas += v;
                if (m.paid[c.id]) totalEntradasRecebidas += v;
            });
        }

        extras.forEach((ex) => {
            if (ex.type === 'saida') {
                totalSaidas += ex.amount;
                if (ex.paid) totalSaidasPagas += ex.amount;
            } else {
                totalEntradas += ex.amount;
                if (ex.paid) totalEntradasRecebidas += ex.amount;
            }
        });

        return {
            totalSaidas,
            totalSaidasPagas,
            totalEntradas,
            totalEntradasRecebidas,
            saldo: totalEntradas - totalSaidas,
        };
    };

    const annualSummary = useMemo(() => {
        let saidas = 0;
        let entradas = 0;
        const colTotals: Record<string, number> = {};
        store.columns.forEach((c) => {
            colTotals[c.id] = 0;
        });
        store.months.forEach((m) => {
            store.columns.forEach((c) => {
                const v = Number(m.values[c.id] || 0);
                colTotals[c.id] += v;
                if (c.type === 'saida') saidas += v;
                else entradas += v;
            });
        });
        (store.extras || []).forEach((ex) => {
            if (ex.type === 'saida') saidas += ex.amount;
            else entradas += ex.amount;
        });
        return { saidas, entradas, saldo: entradas - saidas, colTotals };
    }, [store]);

    if (!isOpen || !isExactGestor) return null;

    const handleUnlock = (e: React.FormEvent) => {
        e.preventDefault();
        const typed = pinInput.trim();
        const expectedPin = store.customPin?.trim();
        const userPass = (currentUser?.password || '').trim();

        const valid =
            (expectedPin && typed === expectedPin) ||
            (userPass && typed === userPass) ||
            (!expectedPin && !userPass && typed.length > 0);

        if (valid) {
            setUnlocked(true);
            setPinInput('');
            setPinError('');
        } else {
            setPinError(expectedPin ? 'PIN ou senha incorretos.' : 'Senha do gestor incorreta.');
        }
    };

    const handleCloseAndLock = () => {
        setUnlocked(false);
        setPinInput('');
        setPinError('');
        setEditingCell(null);
        onClose();
    };

    const handleTogglePaid = async (monthKey: string, colId: string) => {
        const next: PersonalFinanceStore = {
            ...store,
            months: store.months.map((m) =>
                m.key === monthKey ? { ...m, paid: { ...m.paid, [colId]: !m.paid[colId] } } : m
            ),
        };
        await persist(next);
    };

    const handleCommitCellEdit = async () => {
        if (!editingCell) return;
        const val = parseMoney(editingCell.raw);
        const next: PersonalFinanceStore = {
            ...store,
            months: store.months.map((m) =>
                m.key === editingCell.monthKey
                    ? { ...m, values: { ...m.values, [editingCell.colId]: val } }
                    : m
            ),
        };
        setEditingCell(null);
        await persist(next);
    };

    const handleAddExtra = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!addingExtra || !extraDesc.trim()) return;
        const amount = parseMoney(extraAmount);
        if (amount <= 0) return;
        const item: FinanceExtraItem = {
            id: `ext-${Date.now()}`,
            monthKey: selectedMonthKey,
            type: addingExtra,
            description: extraDesc.trim(),
            amount,
            paid: false,
            date: new Date().toISOString().slice(0, 10),
        };
        await persist({ ...store, extras: [...(store.extras || []), item] });
        setAddingExtra(null);
        setExtraDesc('');
        setExtraAmount('');
    };

    const handleToggleExtraPaid = async (id: string) => {
        await persist({
            ...store,
            extras: (store.extras || []).map((ex) => (ex.id === id ? { ...ex, paid: !ex.paid } : ex)),
        });
    };

    const handleDeleteExtra = async (id: string) => {
        await persist({
            ...store,
            extras: (store.extras || []).filter((ex) => ex.id !== id),
        });
    };

    const handleAddColumn = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newColName.trim()) return;
        const id = `${newColType === 'saida' ? 's' : 'e'}_${Date.now()}`;
        const created: FinanceColumn = {
            id,
            name: newColName.trim(),
            dueLabel: newColDue.trim() || undefined,
            type: newColType,
        };
        const defVal = parseMoney(newColDefaultVal);
        const nextMonths =
            defVal > 0
                ? store.months.map((m) => ({
                      ...m,
                      values: { ...m.values, [id]: defVal },
                  }))
                : store.months;
        await persist({
            ...store,
            columns: [...store.columns, created],
            months: nextMonths,
        });
        setNewColName('');
        setNewColDue('');
        setNewColDefaultVal('');
    };

    const handleDeleteColumn = async (col: FinanceColumn) => {
        if (!window.confirm(`Remover a coluna "${col.name}" de todos os meses?`)) return;
        await persist({
            ...store,
            columns: store.columns.filter((c) => c.id !== col.id),
        });
    };

    const handleSavePin = async (e: React.FormEvent) => {
        e.preventDefault();
        await persist({ ...store, customPin: pinConfigInput.trim() || undefined });
        setPinSavedMsg(pinConfigInput.trim() ? '✅ PIN rápido salvo!' : '✅ PIN removido (usando senha do gestor).');
        setTimeout(() => setPinSavedMsg(''), 3000);
    };

    // TELA DE BLOQUEIO (PIN / SENHA DO GESTOR)
    if (!unlocked) {
        return (
            <div className="fixed inset-0 z-[80] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4">
                <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl max-w-xs w-full overflow-hidden text-white">
                    <div className="px-5 py-4 bg-gradient-to-r from-[#091c32] to-[#163459] border-b border-slate-700 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            <span className="text-xl">🔒</span>
                            <div>
                                <div className="text-[10px] font-black uppercase tracking-widest text-sky-300">
                                    Área Privada • Gestor
                                </div>
                                <h3 className="text-sm font-black !text-white">Acesso Restrito</h3>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={handleCloseAndLock}
                            className="text-slate-400 hover:text-white font-black text-lg cursor-pointer"
                        >
                            ✕
                        </button>
                    </div>
                    <form onSubmit={handleUnlock} className="p-5 space-y-3">
                        <p className="text-xs text-slate-300">
                            Digite {store.customPin ? 'seu PIN rápido ou ' : ''}a senha do usuário <b>gestor</b> para abrir seu controle pessoal:
                        </p>
                        <input
                            type="password"
                            autoFocus
                            inputMode={store.customPin ? 'numeric' : 'text'}
                            value={pinInput}
                            onChange={(e) => {
                                setPinInput(e.target.value);
                                setPinError('');
                            }}
                            placeholder={store.customPin ? 'PIN ou Senha...' : 'Senha do gestor...'}
                            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-600 text-white text-center text-base font-black tracking-widest focus:outline-none focus:border-sky-400"
                        />
                        {pinError && <div className="text-xs font-bold text-rose-400 text-center">{pinError}</div>}
                        <button
                            type="submit"
                            className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-sm cursor-pointer transition"
                        >
                            🔓 Desbloquear
                        </button>
                    </form>
                </div>
            </div>
        );
    }

    const activeMonth = store.months.find((m) => m.key === selectedMonthKey) || store.months[0];
    const activeTotals = getMonthTotals(activeMonth.key);
    const activeMonthExtras = (store.extras || []).filter((e) => e.monthKey === activeMonth.key);

    return (
        <div className="fixed inset-0 z-[80] bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-0 sm:p-4">
            <div className="bg-slate-100 rounded-none sm:rounded-2xl shadow-2xl w-full max-w-[1380px] h-[100dvh] sm:h-[94vh] flex flex-col overflow-hidden border-0 sm:border border-slate-300">
                {/* Cabeçalho */}
                <div className="bg-gradient-to-r from-[#0d2240] via-[#17365d] to-[#1e4675] text-white px-3 sm:px-5 py-2.5 flex items-center justify-between gap-2 shrink-0">
                    <div className="min-w-0">
                        <div className="text-[10px] font-black uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                            <span>🔒 Cofre Pessoal</span>
                            {saving && <span className="text-emerald-300 animate-pulse">• Salvando...</span>}
                        </div>
                        <h2 className="text-sm sm:text-base font-black !text-white truncate">
                            Controle Financeiro Anual — Entradas vs. Saídas
                        </h2>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                        <button
                            type="button"
                            onClick={() => setHideValues((v) => !v)}
                            className="px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-black cursor-pointer"
                            title="Ocultar / Mostrar valores (Modo Privacidade)"
                        >
                            {hideValues ? '👁️‍🗨️ Mostrar' : '👁️ Ocultar'}
                        </button>
                        <button
                            type="button"
                            onClick={handleCloseAndLock}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-black cursor-pointer"
                        >
                            🔒 Sair
                        </button>
                    </div>
                </div>

                {/* Abas de Navegação */}
                <div className="bg-white border-b border-slate-200 px-2 sm:px-4 py-1.5 flex items-center justify-between gap-2 shrink-0">
                    <div className="grid grid-cols-3 sm:flex gap-1.5 w-full sm:w-auto">
                        <button
                            type="button"
                            onClick={() => setActiveTab('monthly')}
                            className={`px-3 py-2 rounded-xl text-xs font-black cursor-pointer transition ${
                                activeTab === 'monthly'
                                    ? 'bg-[#17365d] text-white shadow-sm'
                                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            }`}
                        >
                            📱 Mês a Mês
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab('annual')}
                            className={`px-3 py-2 rounded-xl text-xs font-black cursor-pointer transition ${
                                activeTab === 'annual'
                                    ? 'bg-[#17365d] text-white shadow-sm'
                                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            }`}
                        >
                            📊 Planilha Anual
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab('config')}
                            className={`px-3 py-2 rounded-xl text-xs font-black cursor-pointer transition ${
                                activeTab === 'config'
                                    ? 'bg-[#17365d] text-white shadow-sm'
                                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            }`}
                        >
                            ⚙️ Contas & PIN
                        </button>
                    </div>
                    <div className="hidden md:flex items-center gap-3 text-xs font-black">
                        <span className="text-emerald-700">Ano Entradas: {formatBRL(annualSummary.entradas, hideValues)}</span>
                        <span className="text-rose-700">Saídas: {formatBRL(annualSummary.saidas, hideValues)}</span>
                        <span className="px-2.5 py-1 rounded-lg bg-[#17365d] text-white">
                            Saldo Anual: {formatBRL(annualSummary.saldo, hideValues)}
                        </span>
                    </div>
                </div>

                {loading ? (
                    <div className="flex-1 flex items-center justify-center text-slate-500 font-bold text-sm">
                        Carregando seus dados...
                    </div>
                ) : activeTab === 'monthly' ? (
                    /* ============================================================
                       ABA 1: VISÃO MENSAL MOBILE-FIRST (CHECKLIST PAGO / RECEBIDO)
                       ============================================================ */
                    <div className="flex-1 overflow-y-auto p-2.5 sm:p-4 space-y-3">
                        {/* Seletor Horizontal de Meses */}
                        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                            {store.months.map((m) => {
                                const t = getMonthTotals(m.key);
                                const active = m.key === activeMonth.key;
                                return (
                                    <button
                                        key={m.key}
                                        type="button"
                                        onClick={() => setSelectedMonthKey(m.key)}
                                        className={`px-3 py-2 rounded-xl border text-center shrink-0 transition cursor-pointer min-w-[66px] ${
                                            active
                                                ? 'bg-[#17365d] text-white border-[#17365d] shadow-md'
                                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                        }`}
                                    >
                                        <div className="text-xs font-black leading-none">{m.label}</div>
                                        {m.subLabel && (
                                            <div className={`text-[9px] font-bold mt-0.5 ${active ? 'text-amber-300' : 'text-slate-400'}`}>
                                                {m.subLabel}
                                            </div>
                                        )}
                                        <div
                                            className={`text-[9.5px] font-black mt-1 ${
                                                active
                                                    ? 'text-emerald-300'
                                                    : t.saldo >= 0
                                                        ? 'text-emerald-700'
                                                        : 'text-rose-600'
                                            }`}
                                        >
                                            {hideValues ? '•••' : t.saldo === 0 ? '—' : `${t.saldo > 0 ? '+' : ''}${Math.round(t.saldo)}`}
                                        </div>
                                    </button>
                                );
                            })}
                        </div>

                        {/* 3 Cards de Resumo do Mês */}
                        <div className="grid grid-cols-3 gap-2">
                            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5 sm:p-3">
                                <div className="text-[10px] font-black uppercase text-emerald-800">🟢 Entradas</div>
                                <div className="text-sm sm:text-lg font-black text-emerald-700 mt-0.5">
                                    {formatBRL(activeTotals.totalEntradas, hideValues)}
                                </div>
                                <div className="text-[10px] font-bold text-emerald-700/80 mt-0.5">
                                    Recebido: {formatBRL(activeTotals.totalEntradasRecebidas, hideValues)}
                                </div>
                            </div>
                            <div className="bg-rose-50 border border-rose-200 rounded-xl p-2.5 sm:p-3">
                                <div className="text-[10px] font-black uppercase text-rose-800">🔴 Saídas</div>
                                <div className="text-sm sm:text-lg font-black text-rose-700 mt-0.5">
                                    {formatBRL(activeTotals.totalSaidas, hideValues)}
                                </div>
                                <div className="text-[10px] font-bold text-rose-700/80 mt-0.5">
                                    Pago: {formatBRL(activeTotals.totalSaidasPagas, hideValues)}
                                </div>
                            </div>
                            <div
                                className={`rounded-xl p-2.5 sm:p-3 border ${
                                    activeTotals.saldo >= 0
                                        ? 'bg-[#17365d] border-[#0d2240] text-white'
                                        : 'bg-rose-700 border-rose-900 text-white'
                                }`}
                            >
                                <div className="text-[10px] font-black uppercase text-sky-200">💰 Saldo {activeMonth.label}</div>
                                <div className="text-sm sm:text-lg font-black mt-0.5">
                                    {formatBRL(activeTotals.saldo, hideValues)}
                                </div>
                                <div className="text-[10px] font-bold text-sky-200/80 mt-0.5">
                                    Anual: {formatBRL(annualSummary.saldo, hideValues)}
                                </div>
                            </div>
                        </div>

                        {/* Duas Colunas no PC / Empilhadas no Celular: SAÍDAS & ENTRADAS */}
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                            {/* SAÍDAS DO MÊS */}
                            <div className="bg-white rounded-2xl border border-rose-200 shadow-xs overflow-hidden">
                                <div className="bg-[#7f1d1d] text-white px-3.5 py-2.5 flex items-center justify-between">
                                    <span className="text-xs font-black uppercase">
                                        🔴 Saídas (Contas de {activeMonth.label})
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => setAddingExtra('saida')}
                                        className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-black cursor-pointer"
                                    >
                                        + Gasto Avulso
                                    </button>
                                </div>
                                <div className="divide-y divide-slate-100">
                                    {saidaCols.map((col) => {
                                        const val = Number(activeMonth.values[col.id] || 0);
                                        const isPaid = Boolean(activeMonth.paid[col.id]);
                                        const isEditing =
                                            editingCell?.monthKey === activeMonth.key && editingCell?.colId === col.id;
                                        return (
                                            <div
                                                key={col.id}
                                                className={`px-3 py-2.5 flex items-center justify-between gap-2 ${
                                                    isPaid ? 'bg-emerald-50/50' : ''
                                                }`}
                                            >
                                                <button
                                                    type="button"
                                                    onClick={() => handleTogglePaid(activeMonth.key, col.id)}
                                                    className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                                                >
                                                    <span
                                                        className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center text-xs font-black shrink-0 ${
                                                            isPaid
                                                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                                                : 'bg-white border-slate-300 text-transparent'
                                                        }`}
                                                    >
                                                        ✓
                                                    </span>
                                                    <div className="min-w-0">
                                                        <div
                                                            className={`text-sm font-black truncate ${
                                                                isPaid ? 'line-through text-slate-400' : 'text-slate-900'
                                                            }`}
                                                        >
                                                            {col.name}
                                                        </div>
                                                        {col.dueLabel && (
                                                            <div className="text-[10.5px] font-bold text-rose-700/80">
                                                                {col.dueLabel} {isPaid ? '• PAGO' : ''}
                                                            </div>
                                                        )}
                                                    </div>
                                                </button>

                                                {isEditing ? (
                                                    <input
                                                        type="text"
                                                        inputMode="decimal"
                                                        autoFocus
                                                        value={editingCell.raw}
                                                        onChange={(e) =>
                                                            setEditingCell({ ...editingCell, raw: e.target.value })
                                                        }
                                                        onBlur={handleCommitCellEdit}
                                                        onKeyDown={(e) => {
                                                            if (e.key === 'Enter') handleCommitCellEdit();
                                                            if (e.key === 'Escape') setEditingCell(null);
                                                        }}
                                                        className="w-28 px-2 py-1 rounded-lg border-2 border-rose-500 text-right text-sm font-black text-slate-900 bg-white focus:outline-none"
                                                    />
                                                ) : (
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            setEditingCell({
                                                                monthKey: activeMonth.key,
                                                                colId: col.id,
                                                                raw: val > 0 ? String(val).replace('.', ',') : '',
                                                            })
                                                        }
                                                        className={`px-2.5 py-1 rounded-lg text-sm font-black cursor-pointer transition ${
                                                            val > 0
                                                                ? 'bg-rose-50 text-rose-800 hover:bg-rose-100'
                                                                : 'bg-slate-100 text-slate-400 hover:bg-slate-200'
                                                        }`}
                                                        title="Toque para editar o valor"
                                                    >
                                                        {val > 0 ? formatBRL(val, hideValues) : 'R$ 0,00'}
                                                    </button>
                                                )}
                                            </div>
                                        );
                                    })}

                                    {/* Gastos avulsos deste mês */}
                                    {activeMonthExtras
                                        .filter((e) => e.type === 'saida')
                                        .map((ex) => (
                                            <div key={ex.id} className="px-3 py-2.5 flex items-center justify-between gap-2 bg-amber-50/40">
                                                <button
                                                    type="button"
                                                    onClick={() => handleToggleExtraPaid(ex.id)}
                                                    className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                                                >
                                                    <span
                                                        className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center text-xs font-black shrink-0 ${
                                                            ex.paid
                                                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                                                : 'bg-white border-amber-400 text-transparent'
                                                        }`}
                                                    >
                                                        ✓
                                                    </span>
                                                    <div className="min-w-0">
                                                        <div className={`text-sm font-black truncate ${ex.paid ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                                                            {ex.description}
                                                        </div>
                                                        <div className="text-[10px] font-bold text-amber-700">Gasto Avulso</div>
                                                    </div>
                                                </button>
                                                <div className="flex items-center gap-1.5">
                                                    <span className="text-sm font-black text-rose-800">
                                                        {formatBRL(ex.amount, hideValues)}
                                                    </span>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDeleteExtra(ex.id)}
                                                        className="text-slate-400 hover:text-rose-600 font-black px-1 cursor-pointer"
                                                    >
                                                        ×
                                                    </button>
                                                </div>
                                            </div>
                                        ))}
                                </div>
                            </div>

                            {/* ENTRADAS DO MÊS */}
                            <div className="bg-white rounded-2xl border border-emerald-200 shadow-xs overflow-hidden">
                                <div className="bg-[#14532d] text-white px-3.5 py-2.5 flex items-center justify-between">
                                    <span className="text-xs font-black uppercase">
                                        🟢 Entradas (A Receber em {activeMonth.label})
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => setAddingExtra('entrada')}
                                        className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-black cursor-pointer"
                                    >
                                        + Receita / Bico
                                    </button>
                                </div>
                                <div className="divide-y divide-slate-100">
                                    {entradaCols.map((col) => {
                                        const val = Number(activeMonth.values[col.id] || 0);
                                        const isReceived = Boolean(activeMonth.paid[col.id]);
                                        const isEditing =
                                            editingCell?.monthKey === activeMonth.key && editingCell?.colId === col.id;
                                        return (
                                            <div
                                                key={col.id}
                                                className={`px-3 py-2.5 flex items-center justify-between gap-2 ${
                                                    isReceived ? 'bg-emerald-50/60' : ''
                                                }`}
                                            >
                                                <button
                                                    type="button"
                                                    onClick={() => handleTogglePaid(activeMonth.key, col.id)}
                                                    className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                                                >
                                                    <span
                                                        className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center text-xs font-black shrink-0 ${
                                                            isReceived
                                                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                                                : 'bg-white border-slate-300 text-transparent'
                                                        }`}
                                                    >
                                                        ✓
                                                    </span>
                                                    <div className="min-w-0">
                                                        <div className="text-sm font-black text-slate-900 truncate">
                                                            {col.name}
                                                        </div>
                                                        {col.dueLabel && (
                                                            <div className="text-[10.5px] font-bold text-emerald-700/80">
                                                                {col.dueLabel} {isReceived ? '• RECEBIDO' : ''}
                                                            </div>
                                                        )}
                                                    </div>
                                                </button>

                                                {isEditing ? (
                                                    <input
                                                        type="text"
                                                        inputMode="decimal"
                                                        autoFocus
                                                        value={editingCell.raw}
                                                        onChange={(e) =>
                                                            setEditingCell({ ...editingCell, raw: e.target.value })
                                                        }
                                                        onBlur={handleCommitCellEdit}
                                                        onKeyDown={(e) => {
                                                            if (e.key === 'Enter') handleCommitCellEdit();
                                                            if (e.key === 'Escape') setEditingCell(null);
                                                        }}
                                                        className="w-28 px-2 py-1 rounded-lg border-2 border-emerald-500 text-right text-sm font-black text-slate-900 bg-white focus:outline-none"
                                                    />
                                                ) : (
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            setEditingCell({
                                                                monthKey: activeMonth.key,
                                                                colId: col.id,
                                                                raw: val > 0 ? String(val).replace('.', ',') : '',
                                                            })
                                                        }
                                                        className={`px-2.5 py-1 rounded-lg text-sm font-black cursor-pointer transition ${
                                                            val > 0
                                                                ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                                                : 'bg-slate-100 text-slate-400 hover:bg-slate-200'
                                                        }`}
                                                        title="Toque para editar o valor"
                                                    >
                                                        {val > 0 ? formatBRL(val, hideValues) : '—'}
                                                    </button>
                                                )}
                                            </div>
                                        );
                                    })}

                                    {/* Receitas avulsas deste mês */}
                                    {activeMonthExtras
                                        .filter((e) => e.type === 'entrada')
                                        .map((ex) => (
                                            <div key={ex.id} className="px-3 py-2.5 flex items-center justify-between gap-2 bg-emerald-50/40">
                                                <button
                                                    type="button"
                                                    onClick={() => handleToggleExtraPaid(ex.id)}
                                                    className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                                                >
                                                    <span
                                                        className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center text-xs font-black shrink-0 ${
                                                            ex.paid
                                                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                                                : 'bg-white border-emerald-400 text-transparent'
                                                        }`}
                                                    >
                                                        ✓
                                                    </span>
                                                    <div className="min-w-0">
                                                        <div className="text-sm font-black text-slate-900 truncate">
                                                            {ex.description}
                                                        </div>
                                                        <div className="text-[10px] font-bold text-emerald-700">Receita / Bico Avulso</div>
                                                    </div>
                                                </button>
                                                <div className="flex items-center gap-1.5">
                                                    <span className="text-sm font-black text-emerald-800">
                                                        {formatBRL(ex.amount, hideValues)}
                                                    </span>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDeleteExtra(ex.id)}
                                                        className="text-slate-400 hover:text-rose-600 font-black px-1 cursor-pointer"
                                                    >
                                                        ×
                                                    </button>
                                                </div>
                                            </div>
                                        ))}
                                </div>
                            </div>
                        </div>
                    </div>
                ) : activeTab === 'annual' ? (
                    /* ============================================================
                       ABA 2: PLANILHA ANUAL COMPLETA (IGUAL À SUA FOTO DO EXCEL!)
                       ============================================================ */
                    <div className="flex-1 overflow-auto p-3">
                        <div className="bg-white rounded-xl border border-slate-300 shadow-sm overflow-x-auto">
                            <table className="w-full text-[11px] border-collapse whitespace-nowrap">
                                <thead>
                                    <tr>
                                        <th rowSpan={2} className="bg-[#17365d] text-white font-black px-3 py-2 border border-slate-400 sticky left-0 z-10">
                                            MÊS
                                        </th>
                                        <th colSpan={saidaCols.length + 1} className="bg-[#7f1d1d] text-white font-black px-2 py-1.5 border border-slate-400 text-center uppercase">
                                            SAÍDAS (CUSTOS DO MÊS)
                                        </th>
                                        <th colSpan={entradaCols.length + 1} className="bg-[#14532d] text-white font-black px-2 py-1.5 border border-slate-400 text-center uppercase">
                                            ENTRADAS (RECEITAS)
                                        </th>
                                        <th className="bg-[#0d2240] text-white font-black px-3 py-1.5 border border-slate-400 text-center uppercase">
                                            SALDO FINAL
                                        </th>
                                    </tr>
                                    <tr>
                                        {saidaCols.map((c) => (
                                            <th key={c.id} className="bg-rose-50 text-rose-900 font-black px-2 py-1.5 border border-slate-300 text-center">
                                                <div>{c.name}</div>
                                                {c.dueLabel && <div className="text-[9px] font-bold opacity-80">({c.dueLabel})</div>}
                                            </th>
                                        ))}
                                        <th className="bg-rose-200 text-rose-950 font-black px-2.5 py-1.5 border border-slate-300 text-center">
                                            TOTAL SAÍDAS
                                        </th>
                                        {entradaCols.map((c) => (
                                            <th key={c.id} className="bg-emerald-50 text-emerald-900 font-black px-2 py-1.5 border border-slate-300 text-center">
                                                <div>{c.name}</div>
                                                {c.dueLabel && <div className="text-[9px] font-bold opacity-80">({c.dueLabel})</div>}
                                            </th>
                                        ))}
                                        <th className="bg-emerald-200 text-emerald-950 font-black px-2.5 py-1.5 border border-slate-300 text-center">
                                            TOTAL ENTRADAS
                                        </th>
                                        <th className="bg-slate-200 text-slate-900 font-black px-2.5 py-1.5 border border-slate-300 text-center">
                                            Entradas – Saídas
                                        </th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {store.months.map((m) => {
                                        const t = getMonthTotals(m.key);
                                        return (
                                            <tr key={m.key} className="hover:bg-sky-50/40">
                                                <td className="bg-slate-100 font-black text-[#17365d] px-3 py-1.5 border border-slate-300 text-center sticky left-0 z-10">
                                                    {m.label}
                                                </td>
                                                {saidaCols.map((c) => {
                                                    const v = Number(m.values[c.id] || 0);
                                                    const isEd = editingCell?.monthKey === m.key && editingCell?.colId === c.id;
                                                    return (
                                                        <td
                                                            key={c.id}
                                                            onClick={() =>
                                                                !isEd &&
                                                                setEditingCell({
                                                                    monthKey: m.key,
                                                                    colId: c.id,
                                                                    raw: v > 0 ? String(v).replace('.', ',') : '',
                                                                })
                                                            }
                                                            className="px-2 py-1.5 border border-slate-200 text-right cursor-pointer hover:bg-rose-50"
                                                        >
                                                            {isEd ? (
                                                                <input
                                                                    type="text"
                                                                    inputMode="decimal"
                                                                    autoFocus
                                                                    value={editingCell.raw}
                                                                    onChange={(e) => setEditingCell({ ...editingCell, raw: e.target.value })}
                                                                    onBlur={handleCommitCellEdit}
                                                                    onKeyDown={(e) => {
                                                                        if (e.key === 'Enter') handleCommitCellEdit();
                                                                        if (e.key === 'Escape') setEditingCell(null);
                                                                    }}
                                                                    className="w-20 px-1 py-0.5 text-right border border-rose-500 rounded font-bold bg-white"
                                                                />
                                                            ) : v > 0 ? (
                                                                formatBRL(v, hideValues)
                                                            ) : (
                                                                <span className="text-slate-300">-</span>
                                                            )}
                                                        </td>
                                                    );
                                                })}
                                                <td className="bg-rose-50 text-rose-800 font-black px-2.5 py-1.5 border border-slate-300 text-right">
                                                    {t.totalSaidas > 0 ? formatBRL(t.totalSaidas, hideValues) : ''}
                                                </td>
                                                {entradaCols.map((c) => {
                                                    const v = Number(m.values[c.id] || 0);
                                                    const isEd = editingCell?.monthKey === m.key && editingCell?.colId === c.id;
                                                    return (
                                                        <td
                                                            key={c.id}
                                                            onClick={() =>
                                                                !isEd &&
                                                                setEditingCell({
                                                                    monthKey: m.key,
                                                                    colId: c.id,
                                                                    raw: v > 0 ? String(v).replace('.', ',') : '',
                                                                })
                                                            }
                                                            className="px-2 py-1.5 border border-slate-200 text-right cursor-pointer hover:bg-emerald-50"
                                                        >
                                                            {isEd ? (
                                                                <input
                                                                    type="text"
                                                                    inputMode="decimal"
                                                                    autoFocus
                                                                    value={editingCell.raw}
                                                                    onChange={(e) => setEditingCell({ ...editingCell, raw: e.target.value })}
                                                                    onBlur={handleCommitCellEdit}
                                                                    onKeyDown={(e) => {
                                                                        if (e.key === 'Enter') handleCommitCellEdit();
                                                                        if (e.key === 'Escape') setEditingCell(null);
                                                                    }}
                                                                    className="w-20 px-1 py-0.5 text-right border border-emerald-500 rounded font-bold bg-white"
                                                                />
                                                            ) : v > 0 ? (
                                                                formatBRL(v, hideValues)
                                                            ) : (
                                                                <span className="text-slate-300">-</span>
                                                            )}
                                                        </td>
                                                    );
                                                })}
                                                <td className="bg-emerald-50 text-emerald-800 font-black px-2.5 py-1.5 border border-slate-300 text-right">
                                                    {t.totalEntradas > 0 ? formatBRL(t.totalEntradas, hideValues) : ''}
                                                </td>
                                                <td
                                                    className={`font-black px-2.5 py-1.5 border border-slate-300 text-right ${
                                                        t.saldo > 0
                                                            ? 'bg-emerald-50/70 text-emerald-800'
                                                            : t.saldo < 0
                                                                ? 'bg-rose-100 text-rose-800'
                                                                : 'bg-slate-50 text-slate-400'
                                                    }`}
                                                >
                                                    {t.totalEntradas > 0 || t.totalSaidas > 0 ? formatBRL(t.saldo, hideValues) : ''}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                                <tfoot>
                                    <tr className="bg-[#0d2240] text-white font-black">
                                        <td className="px-3 py-2 border border-slate-500 text-center sticky left-0 z-10 bg-[#0d2240]">
                                            TOTAL
                                        </td>
                                        {saidaCols.map((c) => (
                                            <td key={c.id} className="px-2 py-2 border border-slate-500 text-right">
                                                {formatBRL(annualSummary.colTotals[c.id] || 0, hideValues)}
                                            </td>
                                        ))}
                                        <td className="px-2.5 py-2 border border-slate-500 text-right bg-[#7f1d1d]">
                                            {formatBRL(annualSummary.saidas, hideValues)}
                                        </td>
                                        {entradaCols.map((c) => (
                                            <td key={c.id} className="px-2 py-2 border border-slate-500 text-right">
                                                {formatBRL(annualSummary.colTotals[c.id] || 0, hideValues)}
                                            </td>
                                        ))}
                                        <td className="px-2.5 py-2 border border-slate-500 text-right bg-[#14532d]">
                                            {formatBRL(annualSummary.entradas, hideValues)}
                                        </td>
                                        <td className="px-2.5 py-2 border border-slate-500 text-right bg-[#17365d] text-emerald-300">
                                            {formatBRL(annualSummary.saldo, hideValues)}
                                        </td>
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                    </div>
                ) : (
                    /* ============================================================
                       ABA 3: GERENCIAR CONTAS/COLUNAS FIXAS & PIN RÁPIDO
                       ============================================================ */
                    <div className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-4 max-w-3xl mx-auto w-full text-xs">
                        {/* Adicionar Nova Conta ou Receita Fixa */}
                        <form onSubmit={handleAddColumn} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
                            <h3 className="text-sm font-black text-slate-900">➕ Adicionar Nova Conta (Saída) ou Receita (Entrada)</h3>
                            <div className="grid grid-cols-2 gap-2">
                                <button
                                    type="button"
                                    onClick={() => setNewColType('saida')}
                                    className={`py-2 rounded-xl font-black border cursor-pointer ${
                                        newColType === 'saida' ? 'bg-[#7f1d1d] text-white border-[#7f1d1d]' : 'bg-slate-50 text-slate-700 border-slate-200'
                                    }`}
                                >
                                    🔴 Saída (Conta a Pagar)
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setNewColType('entrada')}
                                    className={`py-2 rounded-xl font-black border cursor-pointer ${
                                        newColType === 'entrada' ? 'bg-[#14532d] text-white border-[#14532d]' : 'bg-slate-50 text-slate-700 border-slate-200'
                                    }`}
                                >
                                    🟢 Entrada (A Receber)
                                </button>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                <input
                                    type="text"
                                    required
                                    value={newColName}
                                    onChange={(e) => setNewColName(e.target.value)}
                                    placeholder="Nome (ex: Cartão Nubank, Aluguel...)"
                                    className="px-3 py-2 rounded-xl border border-slate-300 font-bold"
                                />
                                <input
                                    type="text"
                                    value={newColDue}
                                    onChange={(e) => setNewColDue(e.target.value)}
                                    placeholder="Vencimento (ex: Venc. dia 15)"
                                    className="px-3 py-2 rounded-xl border border-slate-300"
                                />
                                <input
                                    type="text"
                                    inputMode="decimal"
                                    value={newColDefaultVal}
                                    onChange={(e) => setNewColDefaultVal(e.target.value)}
                                    placeholder="Valor fixo mensal (opcional)"
                                    className="px-3 py-2 rounded-xl border border-slate-300 font-bold"
                                />
                            </div>
                            <button
                                type="submit"
                                className="px-4 py-2 rounded-xl bg-[#17365d] hover:bg-[#0d2240] text-white font-black cursor-pointer"
                            >
                                ✅ Adicionar à Planilha
                            </button>
                        </form>

                        {/* Lista de Colunas Atuais */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="bg-white rounded-2xl border border-rose-200 p-3 space-y-1.5">
                                <div className="font-black text-rose-900 uppercase text-[11px]">🔴 Colunas de Saída ({saidaCols.length})</div>
                                {saidaCols.map((c) => (
                                    <div key={c.id} className="flex items-center justify-between py-1.5 px-2 rounded-lg bg-rose-50/60">
                                        <div>
                                            <span className="font-black text-slate-900">{c.name}</span>
                                            {c.dueLabel && <span className="text-slate-500 ml-1.5">({c.dueLabel})</span>}
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => handleDeleteColumn(c)}
                                            className="text-rose-600 hover:bg-rose-100 px-2 py-0.5 rounded font-black cursor-pointer"
                                        >
                                            Excluir
                                        </button>
                                    </div>
                                ))}
                            </div>
                            <div className="bg-white rounded-2xl border border-emerald-200 p-3 space-y-1.5">
                                <div className="font-black text-emerald-900 uppercase text-[11px]">🟢 Colunas de Entrada ({entradaCols.length})</div>
                                {entradaCols.map((c) => (
                                    <div key={c.id} className="flex items-center justify-between py-1.5 px-2 rounded-lg bg-emerald-50/60">
                                        <div>
                                            <span className="font-black text-slate-900">{c.name}</span>
                                            {c.dueLabel && <span className="text-slate-500 ml-1.5">({c.dueLabel})</span>}
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => handleDeleteColumn(c)}
                                            className="text-rose-600 hover:bg-rose-100 px-2 py-0.5 rounded font-black cursor-pointer"
                                        >
                                            Excluir
                                        </button>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Configurar PIN Rápido para Celular */}
                        <form onSubmit={handleSavePin} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-2">
                            <h3 className="text-sm font-black text-slate-900">🔐 PIN Rápido (Opcional para Celular)</h3>
                            <p className="text-[11px] text-slate-500">
                                Defina um PIN numérico curto (ex.: 4 dígitos) para abrir mais rápido no celular. Sua senha do gestor também continua funcionando.
                            </p>
                            <div className="flex items-center gap-2">
                                <input
                                    type="password"
                                    inputMode="numeric"
                                    maxLength={8}
                                    value={pinConfigInput}
                                    onChange={(e) => setPinConfigInput(e.target.value)}
                                    placeholder="Ex: 1234"
                                    className="w-40 px-3 py-2 rounded-xl border border-slate-300 font-black tracking-widest"
                                />
                                <button
                                    type="submit"
                                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black cursor-pointer"
                                >
                                    Salvar PIN
                                </button>
                                {pinSavedMsg && <span className="font-bold text-emerald-700">{pinSavedMsg}</span>}
                            </div>
                        </form>
                    </div>
                )}

                {/* Sub-modal: Novo Lançamento Avulso no Mês */}
                {addingExtra && (
                    <div className="fixed inset-0 z-[90] bg-slate-950/70 flex items-center justify-center p-4">
                        <form
                            onSubmit={handleAddExtra}
                            className="bg-white rounded-2xl shadow-2xl max-w-sm w-full overflow-hidden border border-slate-200"
                        >
                            <div className={`px-4 py-3 text-white flex items-center justify-between ${addingExtra === 'saida' ? 'bg-[#7f1d1d]' : 'bg-[#14532d]'}`}>
                                <h3 className="text-sm font-black !text-white">
                                    {addingExtra === 'saida' ? `🔴 Novo Gasto Avulso (${activeMonth.label})` : `🟢 Nova Receita / Bico (${activeMonth.label})`}
                                </h3>
                                <button type="button" onClick={() => setAddingExtra(null)} className="font-black text-lg cursor-pointer">
                                    ✕
                                </button>
                            </div>
                            <div className="p-4 space-y-3 text-xs">
                                <div>
                                    <label className="block font-black text-slate-600 uppercase mb-1">Descrição *</label>
                                    <input
                                        type="text"
                                        required
                                        autoFocus
                                        value={extraDesc}
                                        onChange={(e) => setExtraDesc(e.target.value)}
                                        placeholder={addingExtra === 'saida' ? 'Ex: Oficina, Mercado...' : 'Ex: Bico fim de semana...'}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                                    />
                                </div>
                                <div>
                                    <label className="block font-black text-slate-600 uppercase mb-1">Valor (R$) *</label>
                                    <input
                                        type="text"
                                        inputMode="decimal"
                                        required
                                        value={extraAmount}
                                        onChange={(e) => setExtraAmount(e.target.value)}
                                        placeholder="Ex: 350,00"
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 font-black text-base"
                                    />
                                </div>
                                <div className="flex justify-end gap-2 pt-2">
                                    <button
                                        type="button"
                                        onClick={() => setAddingExtra(null)}
                                        className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 font-black cursor-pointer"
                                    >
                                        Cancelar
                                    </button>
                                    <button
                                        type="submit"
                                        className={`px-4 py-2 rounded-xl text-white font-black cursor-pointer ${
                                            addingExtra === 'saida' ? 'bg-[#7f1d1d]' : 'bg-[#14532d]'
                                        }`}
                                    >
                                        ✅ Salvar
                                    </button>
                                </div>
                            </div>
                        </form>
                    </div>
                )}
            </div>
        </div>
    );
};

export default PersonalFinanceVaultModal;
