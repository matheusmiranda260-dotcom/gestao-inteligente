import React, { useEffect, useMemo, useState } from 'react';
import type { User } from '../types';
import {
    CardPurchaseItem,
    EXPENSE_CATEGORIES,
    ExpenseCategoryId,
    FinanceColumn,
    FinanceColumnType,
    FinanceExtraItem,
    PersonalFinanceStore,
    ReceiptLineItem,
    formatBRL,
    getDefaultPersonalFinanceStore,
    loadPersonalFinanceStore,
    savePersonalFinanceStore,
    scanReceiptPhotoWithAI,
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

const CARD_GRADIENT_PRESETS = [
    'from-red-700 via-red-600 to-rose-800',
    'from-sky-600 via-blue-600 to-indigo-800',
    'from-purple-700 via-violet-700 to-fuchsia-900',
    'from-slate-800 via-slate-900 to-black',
    'from-emerald-700 via-teal-700 to-cyan-900',
    'from-amber-600 via-orange-600 to-red-700',
];

const PersonalFinanceVaultModal: React.FC<PersonalFinanceVaultModalProps> = ({
    isOpen,
    onClose,
    currentUser,
}) => {
    const isExactGestor = (currentUser?.username || '').trim().toLowerCase() === 'gestor';

    const [store, setStore] = useState<PersonalFinanceStore>(getDefaultPersonalFinanceStore);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);

    // Trava de senha/PIN
    const [unlocked, setUnlocked] = useState(false);
    const [pinInput, setPinInput] = useState('');
    const [pinError, setPinError] = useState('');

    // Navegação & privacidade
    const [activeTab, setActiveTab] = useState<'monthly' | 'cards' | 'insights' | 'annual' | 'config'>('monthly');
    const [selectedMonthKey, setSelectedMonthKey] = useState<string>('m01_jan');
    const [hideValues, setHideValues] = useState(false);

    // Edição rápida de célula
    const [editingCell, setEditingCell] = useState<{ monthKey: string; colId: string; raw: string } | null>(null);

    // Modal rápido: Nova Conta/Entrada Fixa (acessível direto na tela Mês a Mês!)
    const [quickColModal, setQuickColModal] = useState<FinanceColumnType | null>(null);
    const [newColName, setNewColName] = useState('');
    const [newColDue, setNewColDue] = useState('');
    const [newColDefaultVal, setNewColDefaultVal] = useState('');
    const [newColIsCard, setNewColIsCard] = useState(false);

    // Modal rápido: Lançamento Avulso no Mês
    const [addingExtra, setAddingExtra] = useState<FinanceColumnType | null>(null);
    const [extraDesc, setExtraDesc] = useState('');
    const [extraAmount, setExtraAmount] = useState('');
    const [extraCat, setExtraCat] = useState<ExpenseCategoryId>('outros');

    // Scanner IA & Cartões
    const [selectedCardFilter, setSelectedCardFilter] = useState<string>('ALL');
    const [expandedPurchaseId, setExpandedPurchaseId] = useState<string | null>(null);
    const [scanningAI, setScanningAI] = useState(false);
    const [scanError, setScanError] = useState('');
    const [purchaseDraft, setPurchaseDraft] = useState<{
        modality: 'card' | 'fixed' | 'entrada'; // Cartão de Crédito vs Conta Fixa vs Entrada/Receita
        startMonthKey: string;
        cardColId: string;
        merchant: string;
        category: ExpenseCategoryId;
        date: string;
        totalRaw: string;
        installments: number;
        addToBill: boolean;
        items: ReceiptLineItem[];
        aiSummary?: string;
    } | null>(null);
    const [newItemName, setNewItemName] = useState('');
    const [newItemPrice, setNewItemPrice] = useState('');

    // PIN config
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
    const cardCols = useMemo(() => saidaCols.filter((c) => c.isCard), [saidaCols]);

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

    // Insights do mês selecionado (categorias + itens mais comprados)
    const monthInsights = useMemo(() => {
        const purchases = (store.purchases || []).filter((p) => p.monthKey === selectedMonthKey);
        const extrasSaida = (store.extras || []).filter((e) => e.monthKey === selectedMonthKey && e.type === 'saida');

        const byCategory: Record<ExpenseCategoryId, number> = {
            mercado: 0, padaria: 0, combustivel: 0, restaurante: 0, farmacia: 0,
            casa: 0, compras: 0, transporte: 0, lazer: 0, outros: 0,
        };
        const productTotals: Record<string, { name: string; total: number; count: number }> = {};

        purchases.forEach((p) => {
            byCategory[p.category] = (byCategory[p.category] || 0) + p.total;
            (p.items || []).forEach((it) => {
                const key = it.name.trim().toLowerCase();
                if (!key) return;
                if (!productTotals[key]) {
                    productTotals[key] = { name: it.name.trim(), total: 0, count: 0 };
                }
                productTotals[key].total += it.price || 0;
                productTotals[key].count += it.qty || 1;
            });
        });

        extrasSaida.forEach((ex) => {
            const cat = ex.category || 'outros';
            byCategory[cat] = (byCategory[cat] || 0) + ex.amount;
        });

        const categoryList = (Object.keys(byCategory) as ExpenseCategoryId[])
            .map((id) => ({ id, amount: byCategory[id], meta: EXPENSE_CATEGORIES[id] }))
            .filter((c) => c.amount > 0)
            .sort((a, b) => b.amount - a.amount);

        const totalCategorized = categoryList.reduce((s, c) => s + c.amount, 0);
        const topProducts = Object.values(productTotals)
            .sort((a, b) => b.total - a.total)
            .slice(0, 12);

        return { purchases, categoryList, totalCategorized, topProducts };
    }, [store.purchases, store.extras, selectedMonthKey]);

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
        setPurchaseDraft(null);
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
            category: addingExtra === 'saida' ? extraCat : undefined,
        };
        await persist({ ...store, extras: [...(store.extras || []), item] });
        setAddingExtra(null);
        setExtraDesc('');
        setExtraAmount('');
        setExtraCat('outros');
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

    const handleCreateFixedColumn = async (e: React.FormEvent, type: FinanceColumnType) => {
        e.preventDefault();
        if (!newColName.trim()) return;
        const id = `${type === 'saida' ? 's' : 'e'}_${Date.now()}`;
        const created: FinanceColumn = {
            id,
            name: newColName.trim(),
            dueLabel: newColDue.trim() || undefined,
            type,
            isCard: type === 'saida' ? newColIsCard : false,
            cardColor:
                type === 'saida' && newColIsCard
                    ? CARD_GRADIENT_PRESETS[cardCols.length % CARD_GRADIENT_PRESETS.length]
                    : undefined,
        };
        const defVal = parseMoney(newColDefaultVal);
        const nextMonths =
            defVal > 0
                ? store.months.map((m) => ({ ...m, values: { ...m.values, [id]: defVal } }))
                : store.months;
        await persist({ ...store, columns: [...store.columns, created], months: nextMonths });
        setNewColName('');
        setNewColDue('');
        setNewColDefaultVal('');
        setNewColIsCard(false);
        setQuickColModal(null);
    };

    const handleDeleteColumn = async (col: FinanceColumn) => {
        if (!window.confirm(`Remover "${col.name}" de todos os meses?`)) return;
        await persist({ ...store, columns: store.columns.filter((c) => c.id !== col.id) });
    };

    const handleSavePin = async (e: React.FormEvent) => {
        e.preventDefault();
        await persist({ ...store, customPin: pinConfigInput.trim() || undefined });
        setPinSavedMsg(pinConfigInput.trim() ? '✅ PIN rápido salvo!' : '✅ PIN removido (usando senha do gestor).');
        setTimeout(() => setPinSavedMsg(''), 3000);
    };

    // === SCANNER DE CUPOM COM IA ===
    const handleScanReceiptFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;

        setScanError('');
        setScanningAI(true);
        try {
            const result = await scanReceiptPhotoWithAI(file);
            setPurchaseDraft((prev) => {
                const defaultCardId =
                    prev?.cardColId ||
                    (selectedCardFilter !== 'ALL' ? selectedCardFilter : cardCols[0]?.id || 'pix_debito');
                const isCardTarget = cardCols.some((c) => c.id === defaultCardId);
                return {
                    modality: prev?.modality || (isCardTarget ? 'card' : 'fixed'),
                    startMonthKey: prev?.startMonthKey || selectedMonthKey,
                    cardColId: defaultCardId,
                    merchant: result.merchant,
                    category: result.category,
                    date: result.date,
                    totalRaw: result.total > 0 ? result.total.toFixed(2).replace('.', ',') : '',
                    installments: result.installments || 1,
                    addToBill: prev ? prev.addToBill : true,
                    items: result.items || [],
                    aiSummary: result.summary,
                };
            });
        } catch (err: any) {
            setScanError(err?.message || 'Erro ao ler cupom.');
        } finally {
            setScanningAI(false);
        }
    };

    const openManualPurchaseDraft = (presetModality: 'card' | 'fixed' | 'entrada' = 'card', presetColId?: string) => {
        const defaultCardId =
            presetColId ||
            (presetModality === 'card'
                ? (selectedCardFilter !== 'ALL' && cardCols.some(c => c.id === selectedCardFilter) ? selectedCardFilter : cardCols[0]?.id || 'pix_debito')
                : presetModality === 'entrada'
                    ? (entradaCols[0]?.id || 'entrada_avulsa')
                    : (saidaCols.find(c => !c.isCard)?.id || 'pix_debito'));
        setScanError('');
        setPurchaseDraft({
            modality: presetModality,
            startMonthKey: selectedMonthKey,
            cardColId: defaultCardId,
            merchant: '',
            category: 'mercado',
            date: new Date().toISOString().slice(0, 10),
            totalRaw: '',
            installments: 1,
            addToBill: true,
            items: [],
        });
    };

    const handleSavePurchaseDraft = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!purchaseDraft || !purchaseDraft.merchant.trim()) return;
        const total = parseMoney(purchaseDraft.totalRaw);
        if (total <= 0) return;

        const installments = Math.max(1, Math.min(24, Number(purchaseDraft.installments) || 1));
        const parcelValue = Math.round((total / installments) * 100) / 100;
        const startIdx = Math.max(0, store.months.findIndex((m) => m.key === (purchaseDraft.startMonthKey || selectedMonthKey)));
        const targetCol = store.columns.find((c) => c.id === purchaseDraft.cardColId);
        const isEntrada = purchaseDraft.modality === 'entrada';

        let nextMonths = [...store.months];
        let nextExtras = [...(store.extras || [])];

        if (isEntrada) {
            for (let i = 0; i < installments; i++) {
                const targetMonth = nextMonths[startIdx + i];
                if (!targetMonth) break;
                const instLabel = installments > 1 ? ` (${i + 1}/${installments})` : '';
                if (targetCol && purchaseDraft.addToBill) {
                    nextMonths = nextMonths.map((m) =>
                        m.key === targetMonth.key
                            ? {
                                  ...m,
                                  values: {
                                      ...m.values,
                                      [targetCol.id]: Math.round((Number(m.values[targetCol.id] || 0) + parcelValue) * 100) / 100,
                                  },
                              }
                            : m
                    );
                } else {
                    nextExtras.push({
                        id: `ext-in-${Date.now()}-${i}`,
                        monthKey: targetMonth.key,
                        type: 'entrada',
                        description: `${purchaseDraft.merchant.trim()}${instLabel}`,
                        amount: parcelValue,
                        paid: false,
                        date: purchaseDraft.date,
                    });
                }
            }
            await persist({
                ...store,
                months: nextMonths,
                extras: nextExtras,
            });
            setPurchaseDraft(null);
            return;
        }

        const cardCol = targetCol;
        const cardName = cardCol ? cardCol.name : 'PIX / Débito';
        const createdPurchases: CardPurchaseItem[] = [];

        for (let i = 0; i < installments; i++) {
            const targetMonth = nextMonths[startIdx + i];
            if (!targetMonth) break;
            const instLabel = installments > 1 ? `${i + 1}/${installments}` : undefined;
            const pItem: CardPurchaseItem = {
                id: `pur-${Date.now()}-${i}`,
                monthKey: targetMonth.key,
                cardColId: purchaseDraft.cardColId,
                cardName,
                merchant: purchaseDraft.merchant.trim(),
                category: purchaseDraft.category,
                date: purchaseDraft.date,
                total: parcelValue,
                installmentLabel: instLabel,
                addedToBill: purchaseDraft.addToBill && Boolean(cardCol),
                items: i === 0 ? purchaseDraft.items : [{ name: `Parcela ${instLabel} — ${purchaseDraft.merchant.trim()}`, qty: 1, price: parcelValue }],
                createdAt: new Date().toISOString(),
            };
            createdPurchases.push(pItem);

            // Soma automaticamente na coluna do cartão/conta escolhida (ex: Mercado Pago, Santander, Água...)
            if (purchaseDraft.addToBill) {
                if (cardCol) {
                    nextMonths = nextMonths.map((m) =>
                        m.key === targetMonth.key
                            ? {
                                  ...m,
                                  values: {
                                      ...m.values,
                                      [cardCol.id]: Math.round((Number(m.values[cardCol.id] || 0) + parcelValue) * 100) / 100,
                                  },
                              }
                            : m
                    );
                } else {
                    nextExtras.push({
                        id: `ext-pur-${Date.now()}-${i}`,
                        monthKey: targetMonth.key,
                        type: 'saida',
                        description: `${purchaseDraft.merchant.trim()}${instLabel ? ` (${instLabel})` : ''} [PIX/Déb]`,
                        amount: parcelValue,
                        paid: true,
                        date: purchaseDraft.date,
                        category: purchaseDraft.category,
                    });
                }
            }
        }

        await persist({
            ...store,
            months: nextMonths,
            extras: nextExtras,
            purchases: [...createdPurchases, ...(store.purchases || [])],
        });
        setPurchaseDraft(null);
    };

    const handleDeletePurchase = async (p: CardPurchaseItem) => {
        if (!window.confirm(`Excluir "${p.merchant}" (${formatBRL(p.total)})${p.addedToBill ? ` e estornar da fatura ${p.cardName}?` : '?'}`)) return;
        let nextMonths = store.months;
        if (p.addedToBill && p.cardColId && p.cardColId !== 'pix_debito') {
            nextMonths = store.months.map((m) =>
                m.key === p.monthKey
                    ? {
                          ...m,
                          values: {
                              ...m.values,
                              [p.cardColId]: Math.max(0, Math.round((Number(m.values[p.cardColId] || 0) - p.total) * 100) / 100),
                          },
                      }
                    : m
            );
        }
        await persist({
            ...store,
            months: nextMonths,
            purchases: (store.purchases || []).filter((x) => x.id !== p.id),
        });
    };

    // === TELA DE BLOQUEIO ===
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
                        <button type="button" onClick={handleCloseAndLock} className="text-slate-400 hover:text-white font-black text-lg cursor-pointer">
                            ✕
                        </button>
                    </div>
                    <form onSubmit={handleUnlock} className="p-5 space-y-3">
                        <p className="text-xs text-slate-300">
                            Digite {store.customPin ? 'seu PIN rápido ou ' : ''}a senha do usuário <b>gestor</b>:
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
    const filteredPurchases = monthInsights.purchases.filter(
        (p) => selectedCardFilter === 'ALL' || p.cardColId === selectedCardFilter
    );

    const maxAnnualBar = Math.max(
        1,
        ...store.months.map((m) => {
            const t = getMonthTotals(m.key);
            return Math.max(t.totalEntradas, t.totalSaidas);
        })
    );

    return (
        <div className="fixed inset-0 z-[80] bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-0 sm:p-4">
            <div className="bg-slate-100 rounded-none sm:rounded-2xl shadow-2xl w-full max-w-[1380px] h-[100dvh] sm:h-[94vh] flex flex-col overflow-hidden border-0 sm:border border-slate-300">
                {/* Cabeçalho */}
                <div className="bg-gradient-to-r from-[#091930] via-[#13325c] to-[#1d4b82] text-white px-3 sm:px-5 py-2.5 flex items-center justify-between gap-2 shrink-0">
                    <div className="min-w-0">
                        <div className="text-[10px] font-black uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                            <span>🔒 Cofre Financeiro IA</span>
                            {saving && <span className="text-emerald-300 animate-pulse">• Salvando...</span>}
                        </div>
                        <h2 className="text-sm sm:text-base font-black !text-white truncate">
                            Controle Pessoal — {activeMonth.label} • Saldo Anual: {formatBRL(annualSummary.saldo, hideValues)}
                        </h2>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                        <button
                            type="button"
                            onClick={() => openManualPurchaseDraft('card')}
                            className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black cursor-pointer shadow-sm"
                        >
                            ➕ <span className="hidden sm:inline">Lançar Entrada / Saída</span><span className="sm:hidden">Lançar</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setHideValues((v) => !v)}
                            className="px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-black cursor-pointer"
                        >
                            {hideValues ? '👁️‍🗨️' : '👁️'} <span className="hidden sm:inline">{hideValues ? 'Mostrar' : 'Ocultar'}</span>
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

                {/* Abas de Navegação (Mobile-first) */}
                <div className="bg-white border-b border-slate-200 px-2 sm:px-4 py-1.5 flex items-center justify-between gap-2 shrink-0 overflow-x-auto">
                    <div className="flex items-center gap-1 sm:gap-1.5 w-full sm:w-auto">
                        {([
                            { id: 'monthly', label: '📱 Mês' },
                            { id: 'cards', label: `💳 Cartões IA${monthInsights.purchases.length ? ` (${monthInsights.purchases.length})` : ''}` },
                            { id: 'insights', label: '🧠 Gráficos' },
                            { id: 'annual', label: '📊 Anual' },
                            { id: 'config', label: '⚙️ Contas' },
                        ] as const).map((tab) => (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setActiveTab(tab.id)}
                                className={`px-2.5 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-black cursor-pointer transition shrink-0 ${
                                    activeTab === tab.id
                                        ? 'bg-[#13325c] text-white shadow-sm'
                                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                }`}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Banner Global de Leitura IA em Andamento */}
                {scanningAI && (
                    <div className="bg-gradient-to-r from-indigo-600 via-violet-600 to-sky-600 text-white px-4 py-2.5 text-xs font-black flex items-center justify-center gap-2 animate-pulse shrink-0">
                        <span>🤖</span>
                        <span>IA analisando a foto do cupom, identificando estabelecimento, categoria e itens (pão, leite...)...</span>
                    </div>
                )}
                {scanError && (
                    <div className="bg-rose-100 border-b border-rose-300 text-rose-900 px-4 py-2 text-xs font-bold flex items-center justify-between gap-2 shrink-0">
                        <span>⚠️ {scanError}</span>
                        <button type="button" onClick={() => setScanError('')} className="font-black cursor-pointer">✕</button>
                    </div>
                )}

                {loading ? (
                    <div className="flex-1 flex items-center justify-center text-slate-500 font-bold text-sm">
                        Carregando seus dados...
                    </div>
                ) : activeTab === 'monthly' ? (
                    /* ============================================================
                       ABA 1: MÊS A MÊS (MOBILE-FIRST + BOTÕES RÁPIDOS DE TUDO)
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
                                                ? 'bg-[#13325c] text-white border-[#13325c] shadow-md'
                                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                        }`}
                                    >
                                        <div className="text-xs font-black leading-none">{m.label}</div>
                                        {m.subLabel && (
                                            <div className={`text-[9px] font-bold mt-0.5 ${active ? 'text-amber-300' : 'text-slate-400'}`}>
                                                {m.subLabel}
                                            </div>
                                        )}
                                        <div className={`text-[9.5px] font-black mt-1 ${active ? 'text-emerald-300' : t.saldo >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                                            {hideValues ? '•••' : t.saldo === 0 ? '—' : `${t.saldo > 0 ? '+' : ''}${Math.round(t.saldo)}`}
                                        </div>
                                    </button>
                                );
                            })}
                        </div>

                        {/* 3 Cards de Resumo */}
                        <div className="grid grid-cols-3 gap-2">
                            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5 sm:p-3">
                                <div className="text-[10px] font-black uppercase text-emerald-800">🟢 Entradas</div>
                                <div className="text-sm sm:text-lg font-black text-emerald-700 mt-0.5">
                                    {formatBRL(activeTotals.totalEntradas, hideValues)}
                                </div>
                                <div className="text-[10px] font-bold text-emerald-700/80 mt-0.5">
                                    Receb.: {formatBRL(activeTotals.totalEntradasRecebidas, hideValues)}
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
                            <div className={`rounded-xl p-2.5 sm:p-3 border ${activeTotals.saldo >= 0 ? 'bg-[#13325c] border-[#091930] text-white' : 'bg-rose-700 border-rose-900 text-white'}`}>
                                <div className="text-[10px] font-black uppercase text-sky-200">💰 Saldo {activeMonth.label}</div>
                                <div className="text-sm sm:text-lg font-black mt-0.5">
                                    {formatBRL(activeTotals.saldo, hideValues)}
                                </div>
                                <div className="text-[10px] font-bold text-sky-200/80 mt-0.5">
                                    {activeTotals.totalEntradas > 0 ? `${Math.round((activeTotals.saldo / activeTotals.totalEntradas) * 100)}% livre` : '—'}
                                </div>
                            </div>
                        </div>

                        {/* Barra de Ação Inteligente 1-Toque (Foto de Cupom com IA!) */}
                        <div className="bg-gradient-to-r from-indigo-600 via-violet-600 to-sky-600 rounded-2xl p-3 text-white shadow-md flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                                <div className="text-xs font-black flex items-center gap-1.5">
                                    <span>🤖 Scanner Inteligente de Compras (Cartão / Mercado)</span>
                                </div>
                                <div className="text-[10.5px] text-indigo-100">
                                    Tire foto da nota/cupom — a IA lê estabelecimento, categoria e cada item (pão, leite...) automaticamente!
                                </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                                <label className="px-3 py-2 rounded-xl bg-white text-indigo-900 hover:bg-indigo-50 text-xs font-black cursor-pointer shadow-sm active:scale-95 transition">
                                    📷 Foto do Cupom
                                    <input type="file" accept="image/*" capture="environment" onChange={handleScanReceiptFile} className="hidden" />
                                </label>
                                <label className="px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-black cursor-pointer transition">
                                    🖼️ Galeria
                                    <input type="file" accept="image/*" onChange={handleScanReceiptFile} className="hidden" />
                                </label>
                            </div>
                        </div>

                        {/* SAÍDAS & ENTRADAS DO MÊS */}
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                            {/* SAÍDAS */}
                            <div className="bg-white rounded-2xl border border-rose-200 shadow-xs overflow-hidden">
                                <div className="bg-[#7f1d1d] text-white px-3 py-2.5 flex flex-wrap items-center justify-between gap-1.5">
                                    <span className="text-xs font-black uppercase">🔴 Saídas ({activeMonth.label})</span>
                                    <div className="flex items-center gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() => { setQuickColModal('saida'); setNewColIsCard(false); }}
                                            className="px-2 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-[10.5px] font-black cursor-pointer"
                                        >
                                            + Nova Conta Fixa
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setAddingExtra('saida')}
                                            className="px-2 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[10.5px] font-black cursor-pointer"
                                        >
                                            + Gasto Avulso
                                        </button>
                                    </div>
                                </div>
                                <div className="divide-y divide-slate-100">
                                    {saidaCols.map((col) => {
                                        const val = Number(activeMonth.values[col.id] || 0);
                                        const isPaid = Boolean(activeMonth.paid[col.id]);
                                        const isEditing = editingCell?.monthKey === activeMonth.key && editingCell?.colId === col.id;
                                        const cardPurchaseCount = monthInsights.purchases.filter((p) => p.cardColId === col.id).length;
                                        return (
                                            <div key={col.id} className={`px-3 py-2.5 flex items-center justify-between gap-2 ${isPaid ? 'bg-emerald-50/50' : ''}`}>
                                                <button
                                                    type="button"
                                                    onClick={() => handleTogglePaid(activeMonth.key, col.id)}
                                                    className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                                                >
                                                    <span className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center text-xs font-black shrink-0 ${isPaid ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-slate-300 text-transparent'}`}>
                                                        ✓
                                                    </span>
                                                    <div className="min-w-0">
                                                        <div className={`text-sm font-black truncate flex items-center gap-1.5 ${isPaid ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                                                            <span>{col.isCard ? '💳' : '📄'} {col.name}</span>
                                                            {cardPurchaseCount > 0 && (
                                                                <span
                                                                    onClick={(ev) => {
                                                                        ev.stopPropagation();
                                                                        setSelectedCardFilter(col.id);
                                                                        setActiveTab('cards');
                                                                    }}
                                                                    className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[9.5px] font-black"
                                                                >
                                                                    {cardPurchaseCount} compra(s)
                                                                </span>
                                                            )}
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
                                                        onChange={(e) => setEditingCell({ ...editingCell, raw: e.target.value })}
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
                                                        onClick={() => setEditingCell({ monthKey: activeMonth.key, colId: col.id, raw: val > 0 ? String(val).replace('.', ',') : '' })}
                                                        className={`px-2.5 py-1 rounded-lg text-sm font-black cursor-pointer transition ${val > 0 ? 'bg-rose-50 text-rose-800 hover:bg-rose-100' : 'bg-slate-100 text-slate-400 hover:bg-slate-200'}`}
                                                    >
                                                        {val > 0 ? formatBRL(val, hideValues) : 'R$ 0,00'}
                                                    </button>
                                                )}
                                            </div>
                                        );
                                    })}

                                    {activeMonthExtras.filter((e) => e.type === 'saida').map((ex) => {
                                        const catMeta = EXPENSE_CATEGORIES[ex.category || 'outros'];
                                        return (
                                            <div key={ex.id} className="px-3 py-2.5 flex items-center justify-between gap-2 bg-amber-50/40">
                                                <button type="button" onClick={() => handleToggleExtraPaid(ex.id)} className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer">
                                                    <span className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center text-xs font-black shrink-0 ${ex.paid ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-amber-400 text-transparent'}`}>
                                                        ✓
                                                    </span>
                                                    <div className="min-w-0">
                                                        <div className={`text-sm font-black truncate ${ex.paid ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                                                            {catMeta.icon} {ex.description}
                                                        </div>
                                                        <div className="text-[10px] font-bold text-amber-700">{catMeta.label} • Avulso</div>
                                                    </div>
                                                </button>
                                                <div className="flex items-center gap-1.5">
                                                    <span className="text-sm font-black text-rose-800">{formatBRL(ex.amount, hideValues)}</span>
                                                    <button type="button" onClick={() => handleDeleteExtra(ex.id)} className="text-slate-400 hover:text-rose-600 font-black px-1 cursor-pointer">×</button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* ENTRADAS */}
                            <div className="bg-white rounded-2xl border border-emerald-200 shadow-xs overflow-hidden">
                                <div className="bg-[#14532d] text-white px-3 py-2.5 flex flex-wrap items-center justify-between gap-1.5">
                                    <span className="text-xs font-black uppercase">🟢 Entradas ({activeMonth.label})</span>
                                    <div className="flex items-center gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() => setQuickColModal('entrada')}
                                            className="px-2 py-1 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-[10.5px] font-black cursor-pointer"
                                        >
                                            + Nova Entrada Fixa
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setAddingExtra('entrada')}
                                            className="px-2 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[10.5px] font-black cursor-pointer"
                                        >
                                            + Receita / Bico
                                        </button>
                                    </div>
                                </div>
                                <div className="divide-y divide-slate-100">
                                    {entradaCols.map((col) => {
                                        const val = Number(activeMonth.values[col.id] || 0);
                                        const isReceived = Boolean(activeMonth.paid[col.id]);
                                        const isEditing = editingCell?.monthKey === activeMonth.key && editingCell?.colId === col.id;
                                        return (
                                            <div key={col.id} className={`px-3 py-2.5 flex items-center justify-between gap-2 ${isReceived ? 'bg-emerald-50/60' : ''}`}>
                                                <button type="button" onClick={() => handleTogglePaid(activeMonth.key, col.id)} className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer">
                                                    <span className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center text-xs font-black shrink-0 ${isReceived ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-slate-300 text-transparent'}`}>
                                                        ✓
                                                    </span>
                                                    <div className="min-w-0">
                                                        <div className="text-sm font-black text-slate-900 truncate">{col.name}</div>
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
                                                        onChange={(e) => setEditingCell({ ...editingCell, raw: e.target.value })}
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
                                                        onClick={() => setEditingCell({ monthKey: activeMonth.key, colId: col.id, raw: val > 0 ? String(val).replace('.', ',') : '' })}
                                                        className={`px-2.5 py-1 rounded-lg text-sm font-black cursor-pointer transition ${val > 0 ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100' : 'bg-slate-100 text-slate-400 hover:bg-slate-200'}`}
                                                    >
                                                        {val > 0 ? formatBRL(val, hideValues) : '—'}
                                                    </button>
                                                )}
                                            </div>
                                        );
                                    })}

                                    {activeMonthExtras.filter((e) => e.type === 'entrada').map((ex) => (
                                        <div key={ex.id} className="px-3 py-2.5 flex items-center justify-between gap-2 bg-emerald-50/40">
                                            <button type="button" onClick={() => handleToggleExtraPaid(ex.id)} className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer">
                                                <span className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center text-xs font-black shrink-0 ${ex.paid ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-emerald-400 text-transparent'}`}>
                                                    ✓
                                                </span>
                                                <div className="min-w-0">
                                                    <div className="text-sm font-black text-slate-900 truncate">{ex.description}</div>
                                                    <div className="text-[10px] font-bold text-emerald-700">Receita / Bico Avulso</div>
                                                </div>
                                            </button>
                                            <div className="flex items-center gap-1.5">
                                                <span className="text-sm font-black text-emerald-800">{formatBRL(ex.amount, hideValues)}</span>
                                                <button type="button" onClick={() => handleDeleteExtra(ex.id)} className="text-slate-400 hover:text-rose-600 font-black px-1 cursor-pointer">×</button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </div>
                ) : activeTab === 'cards' ? (
                    /* ============================================================
                       ABA 2: CARTÕES DE CRÉDITO & SCANNER DE CUPONS COM IA
                       ============================================================ */
                    <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-4">
                        {/* Cartões Visuais (Santander, Mercado Pago, etc.) */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                            {cardCols.map((card, idx) => {
                                const billVal = Number(activeMonth.values[card.id] || 0);
                                const cardPurs = monthInsights.purchases.filter((p) => p.cardColId === card.id);
                                const scannedSum = cardPurs.reduce((s, p) => s + p.total, 0);
                                const active = selectedCardFilter === card.id;
                                return (
                                    <button
                                        key={card.id}
                                        type="button"
                                        onClick={() => setSelectedCardFilter(active ? 'ALL' : card.id)}
                                        className={`relative rounded-2xl p-4 text-left text-white bg-gradient-to-br ${
                                            card.cardColor || CARD_GRADIENT_PRESETS[idx % CARD_GRADIENT_PRESETS.length]
                                        } shadow-lg transition cursor-pointer ${active ? 'ring-4 ring-amber-400 scale-[1.01]' : 'opacity-95 hover:opacity-100'}`}
                                    >
                                        <div className="flex items-center justify-between">
                                            <span className="text-[10px] font-black uppercase tracking-widest opacity-80">Cartão de Crédito</span>
                                            <span className="text-xs font-black bg-white/20 px-2 py-0.5 rounded-full">{activeMonth.label}</span>
                                        </div>
                                        <div className="text-lg font-black mt-2">{card.name}</div>
                                        <div className="text-[10.5px] opacity-80">{card.dueLabel || 'Mensal'}</div>
                                        <div className="mt-3 pt-2.5 border-t border-white/20 flex items-end justify-between">
                                            <div>
                                                <div className="text-[9.5px] uppercase opacity-75">Fatura {activeMonth.label}</div>
                                                <div className="text-lg font-black">{formatBRL(billVal, hideValues)}</div>
                                            </div>
                                            <div className="text-right">
                                                <div className="text-[9.5px] opacity-80">{cardPurs.length} cupom(ns)</div>
                                                <div className="text-[11px] font-black text-amber-200">{formatBRL(scannedSum, hideValues)}</div>
                                            </div>
                                        </div>
                                    </button>
                                );
                            })}

                            {/* Card PIX / Débito */}
                            <button
                                type="button"
                                onClick={() => setSelectedCardFilter(selectedCardFilter === 'pix_debito' ? 'ALL' : 'pix_debito')}
                                className={`rounded-2xl p-4 text-left text-white bg-gradient-to-br from-emerald-700 via-teal-700 to-cyan-900 shadow-lg transition cursor-pointer ${
                                    selectedCardFilter === 'pix_debito' ? 'ring-4 ring-amber-400' : 'opacity-95 hover:opacity-100'
                                }`}
                            >
                                <div className="flex items-center justify-between">
                                    <span className="text-[10px] font-black uppercase tracking-widest opacity-80">À Vista</span>
                                    <span className="text-xs font-black bg-white/20 px-2 py-0.5 rounded-full">{activeMonth.label}</span>
                                </div>
                                <div className="text-lg font-black mt-2">💵 PIX / Débito</div>
                                <div className="text-[10.5px] opacity-80">Compras fora do cartão</div>
                                <div className="mt-3 pt-2.5 border-t border-white/20">
                                    <div className="text-[9.5px] uppercase opacity-75">Total rastreado</div>
                                    <div className="text-lg font-black">
                                        {formatBRL(
                                            monthInsights.purchases.filter((p) => p.cardColId === 'pix_debito').reduce((s, p) => s + p.total, 0),
                                            hideValues
                                        )}
                                    </div>
                                </div>
                            </button>

                            {/* Botão Novo Cartão */}
                            <button
                                type="button"
                                onClick={() => { setQuickColModal('saida'); setNewColIsCard(true); }}
                                className="rounded-2xl p-4 border-2 border-dashed border-slate-300 bg-white hover:bg-slate-50 text-slate-600 flex flex-col items-center justify-center gap-1 cursor-pointer min-h-[130px]"
                            >
                                <span className="text-2xl">➕</span>
                                <span className="text-xs font-black">Adicionar Novo Cartão</span>
                                <span className="text-[10px] text-slate-400">Nubank, Inter, Itaú...</span>
                            </button>
                        </div>

                        {/* Painel de Ação: Escanear Foto do Cupom com IA */}
                        <div className="bg-white rounded-2xl border-2 border-indigo-200 p-3.5 shadow-sm flex flex-wrap items-center justify-between gap-3">
                            <div>
                                <div className="text-sm font-black text-indigo-950">📸 Registrar Compra (Foto do Cupom com IA)</div>
                                <div className="text-xs text-slate-600">
                                    Mês ativo: <b>{activeMonth.label}</b> • Filtro: <b>{selectedCardFilter === 'ALL' ? 'Todos os Cartões' : (store.columns.find(c => c.id === selectedCardFilter)?.name || 'PIX / Débito')}</b>
                                </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <label className="px-3.5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black cursor-pointer shadow-sm">
                                    📷 Tirar Foto do Cupom
                                    <input type="file" accept="image/*" capture="environment" onChange={handleScanReceiptFile} className="hidden" />
                                </label>
                                <label className="px-3.5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-black cursor-pointer shadow-sm">
                                    🖼️ Print / Galeria
                                    <input type="file" accept="image/*" onChange={handleScanReceiptFile} className="hidden" />
                                </label>
                                <button
                                    type="button"
                                    onClick={() => openManualPurchaseDraft('card')}
                                    className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-black cursor-pointer"
                                >
                                    ✍️ Manual
                                </button>
                            </div>
                        </div>

                        {/* Lista de Compras Detalhadas (com itens: pão, leite, etc.) */}
                        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
                            <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
                                <span className="text-xs font-black uppercase text-slate-700">
                                    🧾 Compras Detalhadas em {activeMonth.label} ({filteredPurchases.length})
                                </span>
                                {selectedCardFilter !== 'ALL' && (
                                    <button type="button" onClick={() => setSelectedCardFilter('ALL')} className="text-xs font-black text-indigo-700 cursor-pointer">
                                        Mostrar todos
                                    </button>
                                )}
                            </div>

                            {filteredPurchases.length === 0 ? (
                                <div className="p-8 text-center text-slate-500 text-xs space-y-1">
                                    <div className="text-2xl">🧾</div>
                                    <div className="font-bold">Nenhuma compra/cupom registrado ainda em {activeMonth.label}.</div>
                                    <div>Toque em <b>📷 Tirar Foto do Cupom</b> para a IA ler automaticamente seus gastos!</div>
                                </div>
                            ) : (
                                <div className="divide-y divide-slate-100">
                                    {filteredPurchases.map((p) => {
                                        const catMeta = EXPENSE_CATEGORIES[p.category] || EXPENSE_CATEGORIES.outros;
                                        const expanded = expandedPurchaseId === p.id;
                                        return (
                                            <div key={p.id} className="p-3 hover:bg-slate-50 transition">
                                                <div
                                                    onClick={() => setExpandedPurchaseId(expanded ? null : p.id)}
                                                    className="flex items-center justify-between gap-2 cursor-pointer"
                                                >
                                                    <div className="flex items-center gap-2.5 min-w-0">
                                                        <span className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center text-lg shrink-0">
                                                            {catMeta.icon}
                                                        </span>
                                                        <div className="min-w-0">
                                                            <div className="text-sm font-black text-slate-900 truncate">
                                                                {p.merchant}
                                                                {p.installmentLabel && (
                                                                    <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-black">
                                                                        {p.installmentLabel}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-bold text-slate-500 mt-0.5">
                                                                <span className={`px-1.5 py-0.2 rounded border ${catMeta.badgeClass}`}>{catMeta.label}</span>
                                                                <span>• 💳 {p.cardName}</span>
                                                                <span>• {p.date?.split('-').reverse().join('/')}</span>
                                                                {p.items?.length > 0 && <span className="text-indigo-700">• {p.items.length} item(ns) {expanded ? '▲' : '▼'}</span>}
                                                            </div>
                                                        </div>
                                                    </div>
                                                    <div className="flex items-center gap-2 shrink-0">
                                                        <span className="text-sm font-black text-rose-800">{formatBRL(p.total, hideValues)}</span>
                                                        <button
                                                            type="button"
                                                            onClick={(ev) => {
                                                                ev.stopPropagation();
                                                                handleDeletePurchase(p);
                                                            }}
                                                            className="text-slate-300 hover:text-rose-600 font-black px-1 cursor-pointer"
                                                        >
                                                            ×
                                                        </button>
                                                    </div>
                                                </div>

                                                {expanded && p.items && p.items.length > 0 && (
                                                    <div className="mt-2.5 ml-11 bg-slate-50 rounded-xl border border-slate-200 p-2.5 space-y-1 text-xs">
                                                        <div className="text-[10px] font-black uppercase text-slate-500 mb-1">
                                                            Itens identificados no cupom:
                                                        </div>
                                                        {p.items.map((it, i) => (
                                                            <div key={i} className="flex items-center justify-between gap-2 py-0.5 border-b border-slate-200/60 last:border-0">
                                                                <span className="font-semibold text-slate-800">
                                                                    {it.qty && it.qty !== 1 ? `${it.qty}x ` : ''}{it.name}
                                                                </span>
                                                                <span className="font-black text-slate-900 shrink-0">{formatBRL(it.price, hideValues)}</span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>
                ) : activeTab === 'insights' ? (
                    /* ============================================================
                       ABA 3: GRÁFICOS & INTELIGÊNCIA FINANCEIRA
                       ============================================================ */
                    <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-4">
                        {/* Gráfico Anual: Entradas vs Saídas por Mês */}
                        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                                <div>
                                    <h3 className="text-sm font-black text-slate-900">📈 Evolução Anual (Entradas vs. Saídas)</h3>
                                    <p className="text-[11px] text-slate-500">Toque em qualquer mês para ver o detalhe</p>
                                </div>
                                <div className="flex items-center gap-3 text-[11px] font-black">
                                    <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-emerald-500 inline-block" /> Entradas</span>
                                    <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-rose-500 inline-block" /> Saídas</span>
                                </div>
                            </div>
                            <div className="grid grid-cols-13 gap-1.5 items-end h-44 pt-4 overflow-x-auto min-w-[540px]">
                                {store.months.map((m) => {
                                    const t = getMonthTotals(m.key);
                                    const hIn = Math.round((t.totalEntradas / maxAnnualBar) * 100);
                                    const hOut = Math.round((t.totalSaidas / maxAnnualBar) * 100);
                                    const isSel = m.key === selectedMonthKey;
                                    return (
                                        <button
                                            key={m.key}
                                            type="button"
                                            onClick={() => setSelectedMonthKey(m.key)}
                                            className={`flex flex-col items-center h-full justify-end gap-1 rounded-lg p-1 cursor-pointer transition ${isSel ? 'bg-sky-50 ring-2 ring-[#13325c]' : 'hover:bg-slate-50'}`}
                                        >
                                            <div className="flex items-end gap-0.5 h-32 w-full justify-center">
                                                <div className="w-2.5 sm:w-3 rounded-t bg-emerald-500 transition-all" style={{ height: `${Math.max(2, hIn)}%` }} title={`Entradas: ${formatBRL(t.totalEntradas, hideValues)}`} />
                                                <div className="w-2.5 sm:w-3 rounded-t bg-rose-500 transition-all" style={{ height: `${Math.max(2, hOut)}%` }} title={`Saídas: ${formatBRL(t.totalSaidas, hideValues)}`} />
                                            </div>
                                            <span className="text-[10px] font-black text-slate-700">{m.label}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        {/* Onde Foi o Dinheiro em {activeMonth.label} */}
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
                                <h3 className="text-sm font-black text-slate-900">🏷️ Gastos por Categoria ({activeMonth.label})</h3>
                                {monthInsights.categoryList.length === 0 ? (
                                    <div className="text-xs text-slate-500 py-6 text-center">
                                        Escaneie fotos de cupons na aba <b>💳 Cartões IA</b> para ver o gráfico automático por categoria (Mercado, Padaria, Combustível...)!
                                    </div>
                                ) : (
                                    <div className="space-y-2.5">
                                        {monthInsights.categoryList.map((c) => {
                                            const pct = monthInsights.totalCategorized > 0 ? Math.round((c.amount / monthInsights.totalCategorized) * 100) : 0;
                                            return (
                                                <div key={c.id} className="space-y-1">
                                                    <div className="flex items-center justify-between text-xs font-black">
                                                        <span>{c.meta.icon} {c.meta.label}</span>
                                                        <span className="text-slate-800">{formatBRL(c.amount, hideValues)} <span className="text-slate-400">({pct}%)</span></span>
                                                    </div>
                                                    <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                                                        <div className={`h-full ${c.meta.barClass} rounded-full`} style={{ width: `${Math.max(4, pct)}%` }} />
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
                                <h3 className="text-sm font-black text-slate-900">🛒 Itens Mais Comprados ({activeMonth.label})</h3>
                                {monthInsights.topProducts.length === 0 ? (
                                    <div className="text-xs text-slate-500 py-6 text-center">
                                        Quando você fotografar notas de mercado/padaria, aqui aparecerá quanto você gastou em <b>pão, leite, carne, combustível</b> etc.!
                                    </div>
                                ) : (
                                    <div className="divide-y divide-slate-100 text-xs">
                                        {monthInsights.topProducts.map((prod, idx) => (
                                            <div key={idx} className="py-2 flex items-center justify-between gap-2">
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <span className="w-5 h-5 rounded-full bg-indigo-100 text-indigo-800 font-black text-[10px] flex items-center justify-center shrink-0">
                                                        {idx + 1}
                                                    </span>
                                                    <span className="font-bold text-slate-800 truncate">{prod.name}</span>
                                                    <span className="text-[10px] text-slate-400 shrink-0">({prod.count}x)</span>
                                                </div>
                                                <span className="font-black text-rose-800 shrink-0">{formatBRL(prod.total, hideValues)}</span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                ) : activeTab === 'annual' ? (
                    /* ============================================================
                       ABA 4: PLANILHA ANUAL COMPLETA (IGUAL À SUA FOTO DO EXCEL!)
                       ============================================================ */
                    <div className="flex-1 overflow-auto p-3">
                        <div className="bg-white rounded-xl border border-slate-300 shadow-sm overflow-x-auto">
                            <table className="w-full text-[11px] border-collapse whitespace-nowrap">
                                <thead>
                                    <tr>
                                        <th rowSpan={2} className="bg-[#17365d] text-white font-black px-3 py-2 border border-slate-400 sticky left-0 z-10">MÊS</th>
                                        <th colSpan={saidaCols.length + 1} className="bg-[#7f1d1d] text-white font-black px-2 py-1.5 border border-slate-400 text-center uppercase">SAÍDAS (CUSTOS DO MÊS)</th>
                                        <th colSpan={entradaCols.length + 1} className="bg-[#14532d] text-white font-black px-2 py-1.5 border border-slate-400 text-center uppercase">ENTRADAS (RECEITAS)</th>
                                        <th className="bg-[#0d2240] text-white font-black px-3 py-1.5 border border-slate-400 text-center uppercase">SALDO FINAL</th>
                                    </tr>
                                    <tr>
                                        {saidaCols.map((c) => (
                                            <th key={c.id} className="bg-rose-50 text-rose-900 font-black px-2 py-1.5 border border-slate-300 text-center">
                                                <div>{c.name}</div>
                                                {c.dueLabel && <div className="text-[9px] font-bold opacity-80">({c.dueLabel})</div>}
                                            </th>
                                        ))}
                                        <th className="bg-rose-200 text-rose-950 font-black px-2.5 py-1.5 border border-slate-300 text-center">TOTAL SAÍDAS</th>
                                        {entradaCols.map((c) => (
                                            <th key={c.id} className="bg-emerald-50 text-emerald-900 font-black px-2 py-1.5 border border-slate-300 text-center">
                                                <div>{c.name}</div>
                                                {c.dueLabel && <div className="text-[9px] font-bold opacity-80">({c.dueLabel})</div>}
                                            </th>
                                        ))}
                                        <th className="bg-emerald-200 text-emerald-950 font-black px-2.5 py-1.5 border border-slate-300 text-center">TOTAL ENTRADAS</th>
                                        <th className="bg-slate-200 text-slate-900 font-black px-2.5 py-1.5 border border-slate-300 text-center">Entradas – Saídas</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {store.months.map((m) => {
                                        const t = getMonthTotals(m.key);
                                        return (
                                            <tr key={m.key} className="hover:bg-sky-50/40">
                                                <td className="bg-slate-100 font-black text-[#17365d] px-3 py-1.5 border border-slate-300 text-center sticky left-0 z-10">{m.label}</td>
                                                {saidaCols.map((c) => {
                                                    const v = Number(m.values[c.id] || 0);
                                                    const isEd = editingCell?.monthKey === m.key && editingCell?.colId === c.id;
                                                    return (
                                                        <td key={c.id} onClick={() => !isEd && setEditingCell({ monthKey: m.key, colId: c.id, raw: v > 0 ? String(v).replace('.', ',') : '' })} className="px-2 py-1.5 border border-slate-200 text-right cursor-pointer hover:bg-rose-50">
                                                            {isEd ? (
                                                                <input type="text" inputMode="decimal" autoFocus value={editingCell.raw} onChange={(e) => setEditingCell({ ...editingCell, raw: e.target.value })} onBlur={handleCommitCellEdit} onKeyDown={(e) => { if (e.key === 'Enter') handleCommitCellEdit(); if (e.key === 'Escape') setEditingCell(null); }} className="w-20 px-1 py-0.5 text-right border border-rose-500 rounded font-bold bg-white" />
                                                            ) : v > 0 ? formatBRL(v, hideValues) : <span className="text-slate-300">-</span>}
                                                        </td>
                                                    );
                                                })}
                                                <td className="bg-rose-50 text-rose-800 font-black px-2.5 py-1.5 border border-slate-300 text-right">{t.totalSaidas > 0 ? formatBRL(t.totalSaidas, hideValues) : ''}</td>
                                                {entradaCols.map((c) => {
                                                    const v = Number(m.values[c.id] || 0);
                                                    const isEd = editingCell?.monthKey === m.key && editingCell?.colId === c.id;
                                                    return (
                                                        <td key={c.id} onClick={() => !isEd && setEditingCell({ monthKey: m.key, colId: c.id, raw: v > 0 ? String(v).replace('.', ',') : '' })} className="px-2 py-1.5 border border-slate-200 text-right cursor-pointer hover:bg-emerald-50">
                                                            {isEd ? (
                                                                <input type="text" inputMode="decimal" autoFocus value={editingCell.raw} onChange={(e) => setEditingCell({ ...editingCell, raw: e.target.value })} onBlur={handleCommitCellEdit} onKeyDown={(e) => { if (e.key === 'Enter') handleCommitCellEdit(); if (e.key === 'Escape') setEditingCell(null); }} className="w-20 px-1 py-0.5 text-right border border-emerald-500 rounded font-bold bg-white" />
                                                            ) : v > 0 ? formatBRL(v, hideValues) : <span className="text-slate-300">-</span>}
                                                        </td>
                                                    );
                                                })}
                                                <td className="bg-emerald-50 text-emerald-800 font-black px-2.5 py-1.5 border border-slate-300 text-right">{t.totalEntradas > 0 ? formatBRL(t.totalEntradas, hideValues) : ''}</td>
                                                <td className={`font-black px-2.5 py-1.5 border border-slate-300 text-right ${t.saldo > 0 ? 'bg-emerald-50/70 text-emerald-800' : t.saldo < 0 ? 'bg-rose-100 text-rose-800' : 'bg-slate-50 text-slate-400'}`}>
                                                    {t.totalEntradas > 0 || t.totalSaidas > 0 ? formatBRL(t.saldo, hideValues) : ''}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                                <tfoot>
                                    <tr className="bg-[#0d2240] text-white font-black">
                                        <td className="px-3 py-2 border border-slate-500 text-center sticky left-0 z-10 bg-[#0d2240]">TOTAL</td>
                                        {saidaCols.map((c) => <td key={c.id} className="px-2 py-2 border border-slate-500 text-right">{formatBRL(annualSummary.colTotals[c.id] || 0, hideValues)}</td>)}
                                        <td className="px-2.5 py-2 border border-slate-500 text-right bg-[#7f1d1d]">{formatBRL(annualSummary.saidas, hideValues)}</td>
                                        {entradaCols.map((c) => <td key={c.id} className="px-2 py-2 border border-slate-500 text-right">{formatBRL(annualSummary.colTotals[c.id] || 0, hideValues)}</td>)}
                                        <td className="px-2.5 py-2 border border-slate-500 text-right bg-[#14532d]">{formatBRL(annualSummary.entradas, hideValues)}</td>
                                        <td className="px-2.5 py-2 border border-slate-500 text-right bg-[#17365d] text-emerald-300">{formatBRL(annualSummary.saldo, hideValues)}</td>
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                    </div>
                ) : (
                    /* ============================================================
                       ABA 5: GERENCIAR CONTAS, CARTÕES & PIN RÁPIDO
                       ============================================================ */
                    <div className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-4 max-w-3xl mx-auto w-full text-xs">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="bg-white rounded-2xl border border-rose-200 p-3 space-y-2">
                                <div className="flex items-center justify-between">
                                    <span className="font-black text-rose-900 uppercase text-[11px]">🔴 Contas & Cartões ({saidaCols.length})</span>
                                    <button type="button" onClick={() => { setQuickColModal('saida'); setNewColIsCard(false); }} className="px-2 py-1 rounded-lg bg-[#7f1d1d] text-white font-black text-[10px] cursor-pointer">+ Nova</button>
                                </div>
                                {saidaCols.map((c) => (
                                    <div key={c.id} className="flex items-center justify-between py-1.5 px-2 rounded-lg bg-rose-50/60">
                                        <div>
                                            <span className="font-black text-slate-900">{c.isCard ? '💳 ' : '📄 '}{c.name}</span>
                                            {c.dueLabel && <span className="text-slate-500 ml-1.5">({c.dueLabel})</span>}
                                        </div>
                                        <button type="button" onClick={() => handleDeleteColumn(c)} className="text-rose-600 hover:bg-rose-100 px-2 py-0.5 rounded font-black cursor-pointer">Excluir</button>
                                    </div>
                                ))}
                            </div>
                            <div className="bg-white rounded-2xl border border-emerald-200 p-3 space-y-2">
                                <div className="flex items-center justify-between">
                                    <span className="font-black text-emerald-900 uppercase text-[11px]">🟢 Entradas Fixas ({entradaCols.length})</span>
                                    <button type="button" onClick={() => setQuickColModal('entrada')} className="px-2 py-1 rounded-lg bg-[#14532d] text-white font-black text-[10px] cursor-pointer">+ Nova</button>
                                </div>
                                {entradaCols.map((c) => (
                                    <div key={c.id} className="flex items-center justify-between py-1.5 px-2 rounded-lg bg-emerald-50/60">
                                        <div>
                                            <span className="font-black text-slate-900">{c.name}</span>
                                            {c.dueLabel && <span className="text-slate-500 ml-1.5">({c.dueLabel})</span>}
                                        </div>
                                        <button type="button" onClick={() => handleDeleteColumn(c)} className="text-rose-600 hover:bg-rose-100 px-2 py-0.5 rounded font-black cursor-pointer">Excluir</button>
                                    </div>
                                ))}
                            </div>
                        </div>

                        <form onSubmit={handleSavePin} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-2">
                            <h3 className="text-sm font-black text-slate-900">🔐 PIN Rápido (Opcional para Celular)</h3>
                            <p className="text-[11px] text-slate-500">Defina um PIN numérico curto (ex.: 4 dígitos) para desbloquear mais rápido no celular.</p>
                            <div className="flex items-center gap-2">
                                <input type="password" inputMode="numeric" maxLength={8} value={pinConfigInput} onChange={(e) => setPinConfigInput(e.target.value)} placeholder="Ex: 1234" className="w-40 px-3 py-2 rounded-xl border border-slate-300 font-black tracking-widest" />
                                <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black cursor-pointer">Salvar PIN</button>
                                {pinSavedMsg && <span className="font-bold text-emerald-700">{pinSavedMsg}</span>}
                            </div>
                        </form>
                    </div>
                )}

                {/* SUB-MODAL 1: LANÇAR CONTA / COMPRA UNIFICADO (CARTÃO OU FIXA + FOTO DO CANHOTO IA + PARCELAS + RECÁLCULO) */}
                {purchaseDraft && (() => {
                    const draftTotal = parseMoney(purchaseDraft.totalRaw);
                    const draftInst = Math.max(1, Math.min(24, Number(purchaseDraft.installments) || 1));
                    const draftParcel = draftTotal > 0 ? Math.round((draftTotal / draftInst) * 100) / 100 : 0;
                    const startIdx = Math.max(0, store.months.findIndex((m) => m.key === purchaseDraft.startMonthKey));
                    const targetMonthSlice = store.months.slice(startIdx, startIdx + draftInst);
                    const targetCol = store.columns.find((c) => c.id === purchaseDraft.cardColId);
                    const firstMonthCurrentVal = targetCol ? Number(targetMonthSlice[0]?.values[targetCol.id] || 0) : 0;
                    const fixedOnlyCols = saidaCols.filter((c) => !c.isCard);

                    return (
                    <div className="fixed inset-0 z-[95] bg-slate-950/75 flex items-center justify-center p-2.5 sm:p-3">
                        <form onSubmit={handleSavePurchaseDraft} className="bg-white rounded-2xl shadow-2xl max-w-lg w-full max-h-[92vh] flex flex-col overflow-hidden border border-indigo-300">
                            <div className="bg-gradient-to-r from-[#091930] via-[#13325c] to-indigo-700 text-white px-4 py-3 flex items-center justify-between shrink-0">
                                <div>
                                    <div className="text-[10px] font-black uppercase text-amber-300">🤖 Lançamento Inteligente • Recálculo Automático</div>
                                    <h3 className="text-sm font-black !text-white">Lançar Conta / Compra (Cartão ou Fixa)</h3>
                                </div>
                                <button type="button" onClick={() => setPurchaseDraft(null)} className="font-black text-lg cursor-pointer">✕</button>
                            </div>
                            <div className="p-3.5 sm:p-4 overflow-y-auto space-y-3 text-xs">
                                {/* 1. Botão Foto do Canhoto / Cupom com IA direto aqui dentro! */}
                                <div className="bg-gradient-to-r from-indigo-50 to-sky-50 border border-indigo-200 rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2">
                                    <div className="min-w-0">
                                        <div className="font-black text-indigo-950">📸 Tem foto do canhoto ou cupom?</div>
                                        <div className="text-[10.5px] text-indigo-700">A IA lê o valor, categoria, parcelas e cada item automaticamente!</div>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                        <label className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-black cursor-pointer">
                                            {scanningAI ? '🤖 Lendo...' : '📷 Câmera'}
                                            <input type="file" accept="image/*" capture="environment" onChange={handleScanReceiptFile} className="hidden" />
                                        </label>
                                        <label className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-black cursor-pointer">
                                            🖼️ Foto
                                            <input type="file" accept="image/*" onChange={handleScanReceiptFile} className="hidden" />
                                        </label>
                                    </div>
                                </div>

                                {purchaseDraft.aiSummary && (
                                    <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 text-emerald-900 font-bold">
                                        ✨ IA leu: {purchaseDraft.aiSummary}
                                    </div>
                                )}

                                {/* 2. Modalidade: Cartão de Crédito vs Conta Fixa vs Entrada / Receita */}
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">1. Escolha a Modalidade *</label>
                                    <div className="grid grid-cols-3 gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setPurchaseDraft({
                                                    ...purchaseDraft,
                                                    modality: 'card',
                                                    cardColId: cardCols[0]?.id || 'pix_debito',
                                                    addToBill: true,
                                                })
                                            }
                                            className={`py-2 px-2 rounded-xl border text-[11px] font-black cursor-pointer transition ${
                                                purchaseDraft.modality === 'card'
                                                    ? 'bg-[#13325c] text-white border-[#13325c] shadow-sm'
                                                    : 'bg-slate-50 text-slate-700 border-slate-200'
                                            }`}
                                        >
                                            💳 Cartão
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setPurchaseDraft({
                                                    ...purchaseDraft,
                                                    modality: 'fixed',
                                                    cardColId: fixedOnlyCols[0]?.id || 'pix_debito',
                                                    addToBill: true,
                                                })
                                            }
                                            className={`py-2 px-2 rounded-xl border text-[11px] font-black cursor-pointer transition ${
                                                purchaseDraft.modality === 'fixed'
                                                    ? 'bg-[#7f1d1d] text-white border-[#7f1d1d] shadow-sm'
                                                    : 'bg-slate-50 text-slate-700 border-slate-200'
                                            }`}
                                        >
                                            📄 Conta Fixa
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setPurchaseDraft({
                                                    ...purchaseDraft,
                                                    modality: 'entrada',
                                                    cardColId: entradaCols[0]?.id || 'entrada_avulsa',
                                                    addToBill: true,
                                                })
                                            }
                                            className={`py-2 px-2 rounded-xl border text-[11px] font-black cursor-pointer transition ${
                                                purchaseDraft.modality === 'entrada'
                                                    ? 'bg-[#14532d] text-white border-[#14532d] shadow-sm'
                                                    : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                            }`}
                                        >
                                            🟢 Entrada
                                        </button>
                                    </div>
                                </div>

                                {/* 3. Qual Cartão / Conta / Entrada + Mês de Início */}
                                <div className="grid grid-cols-2 gap-2.5">
                                    <div>
                                        <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">
                                            {purchaseDraft.modality === 'card'
                                                ? '2. Qual Cartão? *'
                                                : purchaseDraft.modality === 'entrada'
                                                    ? '2. Qual Entrada / Origem? *'
                                                    : '2. Qual Conta? *'}
                                        </label>
                                        <select
                                            value={purchaseDraft.cardColId}
                                            onChange={(e) => setPurchaseDraft({ ...purchaseDraft, cardColId: e.target.value })}
                                            className="w-full px-2.5 py-2 rounded-xl border border-slate-300 font-black bg-white"
                                        >
                                            {purchaseDraft.modality === 'card' ? (
                                                <>
                                                    {cardCols.map((c) => <option key={c.id} value={c.id}>💳 {c.name} {c.dueLabel ? `(${c.dueLabel})` : ''}</option>)}
                                                    <option value="pix_debito">💵 PIX / Débito</option>
                                                </>
                                            ) : purchaseDraft.modality === 'entrada' ? (
                                                <>
                                                    {entradaCols.map((c) => <option key={c.id} value={c.id}>🟢 {c.name} {c.dueLabel ? `(${c.dueLabel})` : ''}</option>)}
                                                    <option value="entrada_avulsa">💵 Receita Avulsa no Mês</option>
                                                </>
                                            ) : (
                                                <>
                                                    {fixedOnlyCols.map((c) => <option key={c.id} value={c.id}>📄 {c.name} {c.dueLabel ? `(${c.dueLabel})` : ''}</option>)}
                                                    <option value="pix_debito">💵 Gasto Avulso (PIX / Dinheiro)</option>
                                                </>
                                            )}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">3. A partir de qual mês? *</label>
                                        <select
                                            value={purchaseDraft.startMonthKey}
                                            onChange={(e) => setPurchaseDraft({ ...purchaseDraft, startMonthKey: e.target.value })}
                                            className="w-full px-2.5 py-2 rounded-xl border border-slate-300 font-black bg-white"
                                        >
                                            {store.months.map((m) => (
                                                <option key={m.key} value={m.key}>
                                                    {m.label}{m.subLabel ? ` (${m.subLabel})` : ''}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                </div>

                                {/* 4. Motivo da Conta + Categoria */}
                                <div className="grid grid-cols-3 gap-2">
                                    <div className="col-span-2">
                                        <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">4. Motivo / Onde foi gasto *</label>
                                        <input
                                            type="text"
                                            required
                                            value={purchaseDraft.merchant}
                                            onChange={(e) => setPurchaseDraft({ ...purchaseDraft, merchant: e.target.value })}
                                            placeholder="Ex: Compra Mercado, Peça carro, Padaria..."
                                            className="w-full px-2.5 py-2 rounded-xl border border-slate-300 font-bold"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">Valor Total (R$) *</label>
                                        <input
                                            type="text"
                                            inputMode="decimal"
                                            required
                                            value={purchaseDraft.totalRaw}
                                            onChange={(e) => setPurchaseDraft({ ...purchaseDraft, totalRaw: e.target.value })}
                                            placeholder="0,00"
                                            className="w-full px-2.5 py-2 rounded-xl border border-slate-300 font-black text-rose-800"
                                        />
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 gap-2">
                                    <div>
                                        <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">🏷️ Categoria</label>
                                        <select
                                            value={purchaseDraft.category}
                                            onChange={(e) => setPurchaseDraft({ ...purchaseDraft, category: e.target.value as ExpenseCategoryId })}
                                            className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 font-black bg-white"
                                        >
                                            {(Object.keys(EXPENSE_CATEGORIES) as ExpenseCategoryId[]).map((cid) => (
                                                <option key={cid} value={cid}>{EXPENSE_CATEGORIES[cid].icon} {EXPENSE_CATEGORIES[cid].label}</option>
                                            ))}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">5. Parcelamento *</label>
                                        <select value={purchaseDraft.installments} onChange={(e) => setPurchaseDraft({ ...purchaseDraft, installments: Number(e.target.value) })} className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 font-black bg-white">
                                            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => (
                                                <option key={n} value={n}>
                                                    {n === 1 ? '1x (À vista no mês)' : `${n}x (Divide nos próx. ${n} meses)`}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                </div>

                                {/* Prévia inteligente do recálculo automático! */}
                                {draftTotal > 0 && (
                                    <div className="bg-amber-50 border border-amber-300 rounded-xl p-2.5 text-[11px] space-y-1">
                                        <div className="font-black text-amber-950">
                                            ⚡ Prévia do Recálculo Automático:
                                        </div>
                                        <div className="font-bold text-amber-900">
                                            {draftInst === 1
                                                ? `+${formatBRL(draftParcel)} em ${targetCol ? targetCol.name : 'PIX/Avulso'} (${targetMonthSlice[0]?.label || ''})`
                                                : `${draftInst}x de ${formatBRL(draftParcel)} em ${targetCol ? targetCol.name : 'PIX/Avulso'} nos meses: ${targetMonthSlice.map(m => m.label).join(', ')}`}
                                        </div>
                                        {targetCol && purchaseDraft.addToBill && (
                                            <div className="text-[10.5px] font-black text-emerald-800">
                                                Fatura {targetCol.name} ({targetMonthSlice[0]?.label}): {formatBRL(firstMonthCurrentVal)} → {formatBRL(firstMonthCurrentVal + draftParcel)}
                                            </div>
                                        )}
                                    </div>
                                )}

                                <label className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 rounded-xl p-2 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={purchaseDraft.addToBill}
                                        onChange={(e) => setPurchaseDraft({ ...purchaseDraft, addToBill: e.target.checked })}
                                        className="w-4 h-4 accent-emerald-600"
                                    />
                                    <span className="font-bold text-emerald-900 text-[11px]">
                                        Somar automaticamente na planilha e recalcular totais/saldo
                                    </span>
                                </label>

                                {/* Itens Detalhados do Cupom */}
                                <div className="bg-slate-50 rounded-xl border border-slate-200 p-2.5 space-y-2">
                                    <div className="text-[10px] font-black uppercase text-slate-600">
                                        🛒 Itens Detalhados ({purchaseDraft.items.length})
                                    </div>
                                    {purchaseDraft.items.length > 0 && (
                                        <div className="max-h-32 overflow-y-auto divide-y divide-slate-200/70">
                                            {purchaseDraft.items.map((it, idx) => (
                                                <div key={idx} className="py-1 flex items-center justify-between gap-2">
                                                    <span className="font-semibold text-slate-800 truncate">{it.qty && it.qty !== 1 ? `${it.qty}x ` : ''}{it.name}</span>
                                                    <div className="flex items-center gap-1.5 shrink-0">
                                                        <span className="font-black text-slate-900">{formatBRL(it.price)}</span>
                                                        <button
                                                            type="button"
                                                            onClick={() => setPurchaseDraft({ ...purchaseDraft, items: purchaseDraft.items.filter((_, i) => i !== idx) })}
                                                            className="text-rose-500 font-black cursor-pointer"
                                                        >
                                                            ×
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                    <div className="flex items-center gap-1.5 pt-1">
                                        <input type="text" value={newItemName} onChange={(e) => setNewItemName(e.target.value)} placeholder="Add item (ex: Pão, Leite)" className="flex-1 px-2 py-1 rounded-lg border border-slate-300 bg-white" />
                                        <input type="text" inputMode="decimal" value={newItemPrice} onChange={(e) => setNewItemPrice(e.target.value)} placeholder="R$" className="w-20 px-2 py-1 rounded-lg border border-slate-300 bg-white font-bold" />
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (!newItemName.trim()) return;
                                                const pr = parseMoney(newItemPrice);
                                                setPurchaseDraft({
                                                    ...purchaseDraft,
                                                    items: [...purchaseDraft.items, { name: newItemName.trim(), qty: 1, price: pr }],
                                                });
                                                setNewItemName('');
                                                setNewItemPrice('');
                                            }}
                                            className="px-2.5 py-1 rounded-lg bg-slate-800 text-white font-black cursor-pointer"
                                        >
                                            +
                                        </button>
                                    </div>
                                </div>
                            </div>
                            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2 shrink-0">
                                <button type="button" onClick={() => setPurchaseDraft(null)} className="px-3 py-2 rounded-xl bg-slate-200 text-slate-700 font-black cursor-pointer">Cancelar</button>
                                <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black cursor-pointer">✅ Salvar e Recalcular</button>
                            </div>
                        </form>
                    </div>
                    );
                })()}

                {/* SUB-MODAL 2: NOVA CONTA FIXA / NOVA ENTRADA FIXA */}
                {quickColModal && (
                    <div className="fixed inset-0 z-[95] bg-slate-950/70 flex items-center justify-center p-4">
                        <form onSubmit={(e) => handleCreateFixedColumn(e, quickColModal)} className="bg-white rounded-2xl shadow-2xl max-w-sm w-full overflow-hidden border border-slate-200">
                            <div className={`px-4 py-3 text-white flex items-center justify-between ${quickColModal === 'saida' ? 'bg-[#7f1d1d]' : 'bg-[#14532d]'}`}>
                                <h3 className="text-sm font-black !text-white">
                                    {quickColModal === 'saida' ? '🔴 Nova Conta / Cartão Fixo' : '🟢 Nova Entrada / Receita Fixa'}
                                </h3>
                                <button type="button" onClick={() => setQuickColModal(null)} className="font-black text-lg cursor-pointer">✕</button>
                            </div>
                            <div className="p-4 space-y-3 text-xs">
                                <div>
                                    <label className="block font-black text-slate-600 uppercase mb-1">Nome *</label>
                                    <input type="text" required autoFocus value={newColName} onChange={(e) => setNewColName(e.target.value)} placeholder={quickColModal === 'saida' ? 'Ex: Cartão Nubank, Academia, Seguro...' : 'Ex: Aluguel recebido, Comissão...'} className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold" />
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                    <div>
                                        <label className="block font-black text-slate-600 uppercase mb-1">Dia / Vencimento</label>
                                        <input type="text" value={newColDue} onChange={(e) => setNewColDue(e.target.value)} placeholder="Ex: Venc. dia 15" className="w-full px-3 py-2 rounded-xl border border-slate-300" />
                                    </div>
                                    <div>
                                        <label className="block font-black text-slate-600 uppercase mb-1">Valor Mensal (opc.)</label>
                                        <input type="text" inputMode="decimal" value={newColDefaultVal} onChange={(e) => setNewColDefaultVal(e.target.value)} placeholder="Ex: 250,00" className="w-full px-3 py-2 rounded-xl border border-slate-300 font-black" />
                                    </div>
                                </div>
                                {quickColModal === 'saida' && (
                                    <label className="flex items-center gap-2 bg-indigo-50 border border-indigo-200 rounded-xl p-2.5 cursor-pointer">
                                        <input type="checkbox" checked={newColIsCard} onChange={(e) => setNewColIsCard(e.target.checked)} className="w-4 h-4 accent-indigo-600" />
                                        <span className="font-black text-indigo-900">💳 É um Cartão de Crédito (aparece na aba Cartões IA)</span>
                                    </label>
                                )}
                                <div className="flex justify-end gap-2 pt-2">
                                    <button type="button" onClick={() => setQuickColModal(null)} className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 font-black cursor-pointer">Cancelar</button>
                                    <button type="submit" className={`px-4 py-2 rounded-xl text-white font-black cursor-pointer ${quickColModal === 'saida' ? 'bg-[#7f1d1d]' : 'bg-[#14532d]'}`}>✅ Criar</button>
                                </div>
                            </div>
                        </form>
                    </div>
                )}

                {/* SUB-MODAL 3: NOVO LANÇAMENTO AVULSO NO MÊS */}
                {addingExtra && (
                    <div className="fixed inset-0 z-[95] bg-slate-950/70 flex items-center justify-center p-4">
                        <form onSubmit={handleAddExtra} className="bg-white rounded-2xl shadow-2xl max-w-sm w-full overflow-hidden border border-slate-200">
                            <div className={`px-4 py-3 text-white flex items-center justify-between ${addingExtra === 'saida' ? 'bg-[#7f1d1d]' : 'bg-[#14532d]'}`}>
                                <h3 className="text-sm font-black !text-white">
                                    {addingExtra === 'saida' ? `🔴 Novo Gasto Avulso (${activeMonth.label})` : `🟢 Nova Receita / Bico (${activeMonth.label})`}
                                </h3>
                                <button type="button" onClick={() => setAddingExtra(null)} className="font-black text-lg cursor-pointer">✕</button>
                            </div>
                            <div className="p-4 space-y-3 text-xs">
                                <div>
                                    <label className="block font-black text-slate-600 uppercase mb-1">Descrição *</label>
                                    <input type="text" required autoFocus value={extraDesc} onChange={(e) => setExtraDesc(e.target.value)} placeholder={addingExtra === 'saida' ? 'Ex: Oficina, Mercado...' : 'Ex: Bico fim de semana...'} className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold" />
                                </div>
                                {addingExtra === 'saida' && (
                                    <div>
                                        <label className="block font-black text-slate-600 uppercase mb-1">Categoria</label>
                                        <select value={extraCat} onChange={(e) => setExtraCat(e.target.value as ExpenseCategoryId)} className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold bg-white">
                                            {(Object.keys(EXPENSE_CATEGORIES) as ExpenseCategoryId[]).map((cid) => (
                                                <option key={cid} value={cid}>{EXPENSE_CATEGORIES[cid].icon} {EXPENSE_CATEGORIES[cid].label}</option>
                                            ))}
                                        </select>
                                    </div>
                                )}
                                <div>
                                    <label className="block font-black text-slate-600 uppercase mb-1">Valor (R$) *</label>
                                    <input type="text" inputMode="decimal" required value={extraAmount} onChange={(e) => setExtraAmount(e.target.value)} placeholder="Ex: 350,00" className="w-full px-3 py-2 rounded-xl border border-slate-300 font-black text-base" />
                                </div>
                                <div className="flex justify-end gap-2 pt-2">
                                    <button type="button" onClick={() => setAddingExtra(null)} className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 font-black cursor-pointer">Cancelar</button>
                                    <button type="submit" className={`px-4 py-2 rounded-xl text-white font-black cursor-pointer ${addingExtra === 'saida' ? 'bg-[#7f1d1d]' : 'bg-[#14532d]'}`}>✅ Salvar</button>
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
