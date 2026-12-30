import React, { useState, useEffect, useMemo, useRef } from 'react';
import type { Page, ProductionOrderData, StockItem, User } from '../types';
import { FioMaquinaBitolaOptions, CA60BitolaOptions } from '../types';
import { loadAdminProcessStore, saveAdminProcessStore } from '../services/adminProcessService';
import { supabase } from '../supabaseClient';
import html2canvas from 'html2canvas';

interface SavedManualFechamentoSheet {
    id: string;
    ordemProducao: string;
    responsavel: string;
    fioMaquinaEntrada: string;
    bitolaProduzir: string;
    modoLancamento: 'simples' | 'sublote';
    selectedDate: string;
    rows: FechamentoOPRow[];
    savedAt: string;
    savedBy: string;
}

const MANUAL_SHEETS_DB_ID = 'trefila_manual_fechamento_sheets_v1';
const MANUAL_SHEETS_LOCAL_KEY = 'ita_trefila_manual_fechamento_sheets_v1';

interface ReportsFechamentoOPProps {
    stock: StockItem[];
    productionOrders?: ProductionOrderData[];
    currentUser?: User | null;
    setPage: (page: Page) => void;
}

interface SubLote {
    id: string;
    nome: string;
    pesoSaida: number | '';
}

interface FechamentoOPRow {
    id: string;
    data: string;
    lote: string; // copex
    pesoEtiqueta: number | '';
    pesoSaida?: number | ''; // Apenas usado no modo "simples"
    subLotes: SubLote[];     // Apenas usado no modo "sublote"
    bitola: string;
    isSeparator?: boolean;
}

interface Toast {
    message: string;
    type: 'success' | 'error' | 'info' | 'warning';
    id: string;
}

const ReportsFechamentoOP: React.FC<ReportsFechamentoOPProps> = ({ stock = [], productionOrders = [], currentUser = null, setPage }) => {
    // 1. Control States
    const [loading, setLoading] = useState<boolean>(false);
    const [toasts, setToasts] = useState<Toast[]>([]);
    const [selectedDate, setSelectedDate] = useState<string>(() => new Date().toLocaleDateString('sv'));
    const dateInputRef = useRef<HTMLInputElement>(null);

    // Vínculo com Processos ADM (quando aberta a partir da Etapa 5 - Planilha de Fechamento)
    const [adminContext, setAdminContext] = useState<{
        adminCardId: string;
        linkedOrderId?: string;
        orderNumber: string;
        hasDraft?: boolean;
    } | null>(null);
    const [isExitConfirmOpen, setIsExitConfirmOpen] = useState<boolean>(false);
    const [isSavingAdmin, setIsSavingAdmin] = useState<boolean>(false);
    const sheetOpenedAtRef = useRef<number>(Date.now());

    // Planilhas Manuais Avulsas (salvas no Supabase sem precisar criar OP)
    const [manualSheets, setManualSheets] = useState<SavedManualFechamentoSheet[]>([]);
    const [activeManualSheetId, setActiveManualSheetId] = useState<string | null>(null);
    const [showManualHistory, setShowManualHistory] = useState<boolean>(false);
    const [savingManual, setSavingManual] = useState<boolean>(false);

    // 2. Report States
    const [ordemProducao, setOrdemProducao] = useState<string>('');
    const [responsavel, setResponsavel] = useState<string>('');
    const [fioMaquinaEntrada, setFioMaquinaEntrada] = useState<string>('');
    const [bitolaProduzir, setBitolaProduzir] = useState<string>('');
    const [modoLancamento, setModoLancamento] = useState<'simples' | 'sublote'>('sublote');

    // Table Rows
    const createEmptyRow = (): FechamentoOPRow => ({
        id: Math.random().toString(36).substring(2, 9),
        data: '',
        lote: '',
        pesoEtiqueta: '',
        pesoSaida: '',
        subLotes: [{ id: Math.random().toString(36).substring(2, 9), nome: '', pesoSaida: '' }],
        bitola: ''
    });

    const [rows, setRows] = useState<FechamentoOPRow[]>(() => Array.from({ length: 8 }, createEmptyRow));

    // Autocomplete State
    const [activeSuggestionRowId, setActiveSuggestionRowId] = useState<string | null>(null);
    const [filterText, setFilterText] = useState<string>('');
    const suggestionsRef = useRef<HTMLDivElement>(null);

    // Toast System
    const showToast = (message: string, type: 'success' | 'error' | 'info' | 'warning' = 'info') => {
        const id = Math.random().toString(36).substring(2, 9);
        setToasts(prev => [...prev, { message, type, id }]);
        setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 5000);
    };

    // Carregar planilhas manuais salvas
    useEffect(() => {
        let mounted = true;
        (async () => {
            try {
                const { data, error } = await supabase
                    .from('pcp_shift_config')
                    .select('work_days')
                    .eq('id', MANUAL_SHEETS_DB_ID)
                    .maybeSingle();
                if (!error && data?.work_days && Array.isArray(data.work_days.sheets)) {
                    if (mounted) setManualSheets(data.work_days.sheets);
                    try { localStorage.setItem(MANUAL_SHEETS_LOCAL_KEY, JSON.stringify(data.work_days.sheets)); } catch {}
                    return;
                }
            } catch {}
            try {
                const raw = localStorage.getItem(MANUAL_SHEETS_LOCAL_KEY);
                if (raw && mounted) {
                    const parsed = JSON.parse(raw);
                    if (Array.isArray(parsed)) setManualSheets(parsed);
                }
            } catch {}
        })();
        return () => { mounted = false; };
    }, []);

    const persistManualSheets = async (next: SavedManualFechamentoSheet[]) => {
        setManualSheets(next);
        try { localStorage.setItem(MANUAL_SHEETS_LOCAL_KEY, JSON.stringify(next)); } catch {}
        try {
            await supabase.from('pcp_shift_config').upsert(
                {
                    id: MANUAL_SHEETS_DB_ID,
                    work_start: String(next.length),
                    work_end: 'manual_v1',
                    lunch_start: '00:00',
                    lunch_end: '00:00',
                    work_days: { sheets: next, updatedAt: new Date().toISOString() },
                    updated_at: new Date().toISOString(),
                },
                { onConflict: 'id' }
            );
        } catch {}
    };

    const handleSaveManualSheet = async () => {
        setSavingManual(true);
        try {
            const nowIso = new Date().toISOString();
            const id = activeManualSheetId || `man-${Date.now()}`;
            const entry: SavedManualFechamentoSheet = {
                id,
                ordemProducao: ordemProducao.trim() || `AVULSA-${selectedDate}`,
                responsavel: responsavel.trim() || currentUser?.username || '',
                fioMaquinaEntrada,
                bitolaProduzir,
                modoLancamento,
                selectedDate,
                rows,
                savedAt: nowIso,
                savedBy: currentUser?.username || 'gestor',
            };
            const exists = manualSheets.some(s => s.id === id);
            const next = exists
                ? manualSheets.map(s => (s.id === id ? entry : s))
                : [entry, ...manualSheets];
            await persistManualSheets(next);
            setActiveManualSheetId(id);
            showToast(`💾 Planilha Manual "${entry.ordemProducao}" salva com sucesso!`, 'success');
        } finally {
            setSavingManual(false);
        }
    };

    const handleLoadManualSheet = (sheet: SavedManualFechamentoSheet) => {
        setActiveManualSheetId(sheet.id);
        setOrdemProducao(sheet.ordemProducao || '');
        setResponsavel(sheet.responsavel || '');
        setFioMaquinaEntrada(sheet.fioMaquinaEntrada || '');
        setBitolaProduzir(sheet.bitolaProduzir || '');
        setModoLancamento(sheet.modoLancamento === 'simples' ? 'simples' : 'sublote');
        if (sheet.selectedDate) setSelectedDate(sheet.selectedDate);
        if (Array.isArray(sheet.rows) && sheet.rows.length > 0) setRows(sheet.rows);
        setShowManualHistory(false);
        showToast(`📂 Planilha "${sheet.ordemProducao}" carregada!`, 'info');
    };

    const handleDeleteManualSheet = async (sheet: SavedManualFechamentoSheet) => {
        if (!window.confirm(`Excluir a planilha manual "${sheet.ordemProducao}"?`)) return;
        const next = manualSheets.filter(s => s.id !== sheet.id);
        await persistManualSheets(next);
        if (activeManualSheetId === sheet.id) setActiveManualSheetId(null);
        showToast('🗑️ Planilha manual excluída.', 'info');
    };

    const handleNewBlankManualSheet = () => {
        setActiveManualSheetId(null);
        setOrdemProducao('');
        setResponsavel(currentUser?.username || '');
        setFioMaquinaEntrada('');
        setBitolaProduzir('');
        setSelectedDate(new Date().toLocaleDateString('sv'));
        setRows(Array.from({ length: 8 }, createEmptyRow));
        setShowManualHistory(false);
        showToast('📄 Nova planilha manual em branco pronta para preencher!', 'info');
    };

    // Preenchimento automático (ou restauração de rascunho) quando aberta pelo Processos ADM
    useEffect(() => {
        let active = true;
        const initFromAdminContext = async () => {
            try {
                const raw = sessionStorage.getItem('msm_fechamento_op_context');
                if (!raw) return;
                sessionStorage.removeItem('msm_fechamento_op_context');
                const ctx = JSON.parse(raw) as {
                    adminCardId: string;
                    linkedOrderId?: string;
                    orderNumber: string;
                    inputProductLabel?: string;
                    productLabel?: string;
                };
                if (!ctx || !ctx.adminCardId) return;

                const adminStore = await loadAdminProcessStore();
                if (!active) return;

                const card = adminStore.cards[ctx.adminCardId];
                const draft = card?.closingSheetDraft;

                if (draft && Array.isArray(draft.rows) && draft.rows.length > 0) {
                    setOrdemProducao(draft.ordemProducao || ctx.orderNumber || '');
                    setResponsavel(draft.responsavel || currentUser?.username || '');
                    setFioMaquinaEntrada(draft.fioMaquinaEntrada || '');
                    setBitolaProduzir(draft.bitolaProduzir || '');
                    setModoLancamento(draft.modoLancamento === 'simples' ? 'simples' : 'sublote');
                    if (draft.selectedDate) setSelectedDate(draft.selectedDate);
                    setRows(draft.rows);
                    setAdminContext({
                        adminCardId: ctx.adminCardId,
                        linkedOrderId: ctx.linkedOrderId,
                        orderNumber: draft.ordemProducao || ctx.orderNumber,
                        hasDraft: true,
                    });
                    showToast(`📝 Rascunho da OP #${ctx.orderNumber} restaurado!`, 'info');
                    return;
                }

                // Primeira abertura: preenche automaticamente com os dados reais da OP + Lotes!
                const normNum = (ctx.orderNumber || '').replace(/[#\s]/g, '').toUpperCase();
                const linkedOrder = productionOrders.find(
                    (o) =>
                        (ctx.linkedOrderId && o.id === ctx.linkedOrderId) ||
                        (normNum && (o.orderNumber || '').replace(/[#\s]/g, '').toUpperCase() === normNum)
                );

                setOrdemProducao(linkedOrder?.orderNumber || ctx.orderNumber || '');
                setResponsavel(currentUser?.username || '');

                const matchOption = (val: string | undefined, options: readonly string[]) => {
                    if (!val) return '';
                    const cleaned = String(val).replace(/CA[-\s]?\d+/gi, '');
                    const match = cleaned.match(/(\d+[.,]\d+|\d+)/);
                    if (!match) return '';
                    const num = parseFloat(match[1].replace(',', '.'));
                    if (isNaN(num)) return '';
                    const found = options.find((opt) => parseFloat(opt.replace(',', '.')) === num);
                    return found || '';
                };

                const outBitola =
                    matchOption(linkedOrder?.targetBitola, CA60BitolaOptions) ||
                    matchOption(ctx.productLabel, CA60BitolaOptions);
                if (outBitola) setBitolaProduzir(outBitola);

                const formatShortBr = (iso?: string) => {
                    const dt = iso ? new Date(iso) : new Date();
                    if (isNaN(dt.getTime())) return '';
                    const dd = String(dt.getDate()).padStart(2, '0');
                    const mm = String(dt.getMonth() + 1).padStart(2, '0');
                    const yy = String(dt.getFullYear()).slice(-2);
                    return `${dd}/${mm}/${yy}`;
                };

                const autoRows: FechamentoOPRow[] = [];
                let detectedInBitola = '';

                if (linkedOrder) {
                    const procLots = linkedOrder.processedLots || [];
                    if (procLots.length > 0) {
                        procLots.forEach((pl: any) => {
                            const stItem = stock.find((s) => s.id === pl.lotId);
                            if (!detectedInBitola && stItem?.bitola) {
                                detectedInBitola = matchOption(stItem.bitola, FioMaquinaBitolaOptions);
                            }
                            const entrada = Number(stItem?.initialQuantity || pl.initialWeight || 0);
                            const saida = Number(pl.finalWeight || 0);
                            const measuredG = pl.measuredGauge ?? pl.measured_gauge;
                            const rowMeasuredBitola =
                                measuredG !== null && measuredG !== undefined && Number(measuredG) > 0
                                    ? Number(measuredG).toFixed(2)
                                    : (outBitola || linkedOrder.targetBitola || '');
                            const loteNum = stItem?.internalLot || pl.internalLot || pl.lotId || '';
                            autoRows.push({
                                id: Math.random().toString(36).substring(2, 9),
                                data: formatShortBr(pl.endTime || pl.startTime || linkedOrder.endTime),
                                lote: loteNum,
                                pesoEtiqueta: entrada > 0 ? Math.round(entrada) : '',
                                pesoSaida: saida > 0 ? Math.round(saida) : '',
                                subLotes: [
                                    {
                                        id: Math.random().toString(36).substring(2, 9),
                                        nome: loteNum ? `${loteNum}-1` : 'Sub-1',
                                        pesoSaida: saida > 0 ? Math.round(saida) : '',
                                    },
                                ],
                                bitola: rowMeasuredBitola,
                            });
                        });
                    } else if (Array.isArray(linkedOrder.selectedLotIds) && linkedOrder.selectedLotIds.length > 0) {
                        linkedOrder.selectedLotIds.forEach((lotId: string) => {
                            const stItem = stock.find((s) => s.id === lotId);
                            if (!stItem) return;
                            if (!detectedInBitola && stItem.bitola) {
                                detectedInBitola = matchOption(stItem.bitola, FioMaquinaBitolaOptions);
                            }
                            const entrada = Number(stItem.initialQuantity || 0);
                            autoRows.push({
                                id: Math.random().toString(36).substring(2, 9),
                                data: formatShortBr(linkedOrder.endTime || linkedOrder.startTime),
                                lote: stItem.internalLot || '',
                                pesoEtiqueta: entrada > 0 ? Math.round(entrada) : '',
                                pesoSaida: '',
                                subLotes: [
                                    {
                                        id: Math.random().toString(36).substring(2, 9),
                                        nome: stItem.internalLot ? `${stItem.internalLot}-1` : 'Sub-1',
                                        pesoSaida: '',
                                    },
                                ],
                                bitola: outBitola || linkedOrder.targetBitola || '',
                            });
                        });
                    }
                }

                const inBitola = detectedInBitola || matchOption(ctx.inputProductLabel, FioMaquinaBitolaOptions);
                if (inBitola) setFioMaquinaEntrada(inBitola);

                if (autoRows.length > 0) {
                    setRows(autoRows);
                }

                setAdminContext({
                    adminCardId: ctx.adminCardId,
                    linkedOrderId: ctx.linkedOrderId,
                    orderNumber: linkedOrder?.orderNumber || ctx.orderNumber,
                    hasDraft: false,
                });
                showToast(
                    autoRows.length > 0
                        ? `✨ Planilha da OP #${ctx.orderNumber} preenchida automaticamente com ${autoRows.length} lote(s)!`
                        : `📋 OP #${ctx.orderNumber} carregada para fechamento!`,
                    'success'
                );
            } catch (err) {
                console.error('Erro ao carregar contexto do Processos ADM:', err);
            }
        };

        initFromAdminContext();
        return () => {
            active = false;
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const saveClosingSheetToAdmin = async (finalize: boolean, goBackToAdmin: boolean) => {
        if (!adminContext) return;
        setIsSavingAdmin(true);
        try {
            const adminStore = await loadAdminProcessStore();
            const card = adminStore.cards[adminContext.adminCardId];
            if (card) {
                const nowIso = new Date().toISOString();
                const nextStage = finalize ? 'etiqueta_merco' : 'planilha_fechamento';
                const elapsedSec = Math.max(1, Math.round((Date.now() - sheetOpenedAtRef.current) / 1000));
                const prevWorkSec = Number(card.closingSheetDraft?.workSeconds || 0);
                sheetOpenedAtRef.current = Date.now();
                adminStore.cards[adminContext.adminCardId] = {
                    ...card,
                    stage: nextStage,
                    stageEnteredAt: finalize ? nowIso : card.stageEnteredAt,
                    closingSheetDraft: {
                        ordemProducao,
                        responsavel,
                        fioMaquinaEntrada,
                        bitolaProduzir,
                        modoLancamento,
                        selectedDate,
                        rows,
                        updatedAt: nowIso,
                        updatedBy: currentUser?.username || 'gestor',
                        finalized: finalize,
                        workSeconds: prevWorkSec + elapsedSec,
                    },
                    history: [
                        ...card.history,
                        {
                            stage: nextStage,
                            at: nowIso,
                            by: currentUser?.username || 'gestor',
                            note: finalize
                                ? `Planilha de Fechamento finalizada (OP #${ordemProducao || card.orderNumber})`
                                : `Alterações salvas sem finalizar (Planilha de Fechamento)`,
                        },
                    ],
                };
                await saveAdminProcessStore(adminStore);
                setAdminContext((prev) => (prev ? { ...prev, hasDraft: true } : prev));
            }

            showToast(
                finalize
                    ? '✅ Planilha finalizada! OP avançou para 6. Etiqueta Merco.'
                    : '💾 Alterações salvas sem finalizar! Voltando para Processos ADM...',
                'success'
            );

            if (goBackToAdmin) {
                setIsExitConfirmOpen(false);
                setPage('adminProcesses');
            }
        } catch (err) {
            console.error('Erro ao salvar planilha no Processos ADM:', err);
            showToast('Erro ao salvar alterações da planilha.', 'error');
        } finally {
            setIsSavingAdmin(false);
        }
    };

    // Close suggestions on outside click
    useEffect(() => {
        const handleOutsideClick = (e: MouseEvent) => {
            if (suggestionsRef.current && !suggestionsRef.current.contains(e.target as Node)) {
                setActiveSuggestionRowId(null);
            }
        };
        document.addEventListener('mousedown', handleOutsideClick);
        return () => document.removeEventListener('mousedown', handleOutsideClick);
    }, []);

    // Autocomplete logic
    const suggestions = useMemo(() => {
        const lower = filterText ? filterText.toLowerCase().trim() : '';
        return stock
            .filter(item => {
                // Filtra apenas os lotes disponíveis (ignora case e acentos)
                const statusStr = item.status ? item.status.toLowerCase() : '';
                const isDisponivel = statusStr.includes('disponível') || statusStr.includes('disponivel');
                if (!isDisponivel) return false;

                // Filtra pela bitola do fio de entrada selecionado (parse float para evitar bugs com "7" vs "7.00")
                if (fioMaquinaEntrada) {
                    const itemBitolaStr = String(item.bitola || '').replace(',', '.').replace(/[^\d.]/g, '');
                    const fioStr = String(fioMaquinaEntrada || '').replace(',', '.').replace(/[^\d.]/g, '');
                    const numItem = parseFloat(itemBitolaStr);
                    const numFio = parseFloat(fioStr);

                    if (isNaN(numItem) || numItem !== numFio) {
                        return false;
                    }
                }

                // Se não tiver digitado nada no filtro, já retorna true para mostrar a lista de opções!
                if (!lower) return true;

                // Verifica se o texto digitado bate com o nome do lote interno ou fornecedor
                return (item.internalLot && item.internalLot.toLowerCase().includes(lower)) || 
                       (item.supplierLot && item.supplierLot.toLowerCase().includes(lower));
            })
            .slice(0, 15); // Aumentado para 15 opções para facilitar a visualização sem digitar
    }, [stock, filterText, fioMaquinaEntrada]);

    const handleLoteChange = (rowId: string, value: string) => {
        setRows(prev => prev.map(r => r.id === rowId ? { ...r, lote: value } : r));
        setFilterText(value);
        setActiveSuggestionRowId(rowId);
    };

    const handleSelectSuggestion = (rowId: string, item: StockItem) => {
        const selectedLot = item.internalLot || item.supplierLot || '';
        const defaultDateFormatted = selectedDate ? `${selectedDate.split('-')[2]}/${selectedDate.split('-')[1]}` : '';

        setRows(prev => prev.map(r => r.id === rowId ? {
            ...r,
            lote: selectedLot,
            data: r.data || defaultDateFormatted,
            pesoEtiqueta: item.labelWeight || item.weight || '',
            bitola: r.bitola || item.bitola || ''
        } : r));
        setActiveSuggestionRowId(null);
        showToast(`Lote ${selectedLot} importado com sucesso!`, 'success');
    };

    // Date calculations
    const formattedDateNumbers = useMemo(() => {
        if (!selectedDate) return '';
        const parts = selectedDate.split('-');
        return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }, [selectedDate]);

    const formattedDayOfWeek = useMemo(() => {
        if (!selectedDate) return '';
        const parts = selectedDate.split('-');
        const dateObj = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
        const weekdays = ['DOMINGO', 'SEGUNDA-FEIRA', 'TERÇA-FEIRA', 'QUARTA-FEIRA', 'QUINTA-FEIRA', 'SEXTA-FEIRA', 'SÁBADO'];
        return weekdays[dateObj.getDay()];
    }, [selectedDate]);

    // Totals calculations
    const totals = useMemo(() => {
        let totalInput = 0;
        let totalOutput = 0;

        rows.forEach(r => {
            if (r.isSeparator) return;
            if (typeof r.pesoEtiqueta === 'number') {
                totalInput += r.pesoEtiqueta;
            }
            if (modoLancamento === 'simples') {
                if (typeof r.pesoSaida === 'number') {
                    totalOutput += r.pesoSaida;
                }
            } else {
                if (r.subLotes) {
                    r.subLotes.forEach(sl => {
                        if (typeof sl.pesoSaida === 'number') {
                            totalOutput += sl.pesoSaida;
                        }
                    });
                }
            }
        });

        const scrap = totalInput - totalOutput;
        const scrapPercentage = totalInput > 0 ? (scrap / totalInput) * 100 : 0;

        return {
            totalInput,
            totalOutput,
            scrap,
            scrapPercentage
        };
    }, [rows, modoLancamento]);

    // Local Storage Draft
    const DRAFT_KEY = 'fechamento_op_report_draft';

    const loadDraft = () => {
        setLoading(true);
        try {
            const saved = localStorage.getItem(DRAFT_KEY);
            if (saved) {
                const data = JSON.parse(saved);
                if (data.selectedDate) setSelectedDate(data.selectedDate);
                setOrdemProducao(data.ordemProducao || '');
                setResponsavel(data.responsavel || '');
                setFioMaquinaEntrada(data.fioMaquinaEntrada || '');
                setBitolaProduzir(data.bitolaProduzir || '');
                if (data.rows) setRows(data.rows);
                showToast('Rascunho do Fechamento de OP carregado.', 'info');
            }
        } catch (e) {
            console.error('Erro ao carregar rascunho de Fechamento de OP', e);
        } finally {
            setLoading(false);
        }
    };

    const saveDraft = () => {
        const payload = {
            selectedDate,
            ordemProducao,
            responsavel,
            fioMaquinaEntrada,
            bitolaProduzir,
            rows
        };
        try {
            localStorage.setItem(DRAFT_KEY, JSON.stringify(payload));
        } catch (e) {
            console.error('Erro ao salvar rascunho:', e);
        }
    };

    useEffect(() => {
        loadDraft();
    }, []);

    // Autosave with small delay
    useEffect(() => {
        if (loading) return;
        const timer = setTimeout(() => {
            saveDraft();
        }, 800);
        return () => clearTimeout(timer);
    }, [selectedDate, ordemProducao, responsavel, fioMaquinaEntrada, bitolaProduzir, rows, loading]);

    // Table Operations
    const updateRowField = (rowId: string, field: keyof FechamentoOPRow, value: any) => {
        setRows(prev => prev.map(r => r.id === rowId ? { ...r, [field]: value } : r));
    };

    const addSubLote = (rowId: string) => {
        setRows(prev => prev.map(r => {
            if (r.id === rowId) {
                let nextName = '';
                if (r.lote) {
                    nextName = `${r.lote}-${(r.subLotes?.length || 0) + 1}`;
                }
                return {
                    ...r,
                    subLotes: [...(r.subLotes || []), { id: Math.random().toString(36).substring(2, 9), nome: nextName, pesoSaida: '' }]
                };
            }
            return r;
        }));
    };

    const updateSubLote = (rowId: string, subLoteId: string, field: keyof SubLote, value: any) => {
        setRows(prev => prev.map(r => {
            if (r.id === rowId) {
                return {
                    ...r,
                    subLotes: r.subLotes?.map(sl => sl.id === subLoteId ? { ...sl, [field]: value } : sl) || []
                };
            }
            return r;
        }));
    };

    const removeSubLote = (rowId: string, subLoteId: string) => {
        setRows(prev => prev.map(r => {
            if (r.id === rowId) {
                return {
                    ...r,
                    subLotes: r.subLotes?.filter(sl => sl.id !== subLoteId) || []
                };
            }
            return r;
        }));
    };

    const addRow = () => {
        setRows(prev => [...prev, createEmptyRow()]);
    };

    const addSeparatorRow = () => {
        setRows(prev => [...prev, {
            id: Math.random().toString(36).substring(2, 9),
            data: '',
            lote: '',
            pesoEtiqueta: '',
            subLotes: [],
            bitola: '',
            isSeparator: true
        }]);
    };

    const removeRow = (rowId: string) => {
        setRows(prev => prev.filter(r => r.id !== rowId));
    };

    const sortRows = () => {
        // 1. Coleta os dados de todos os lotes preenchidos (lote, pesoEtiqueta, subLotes, bitola)
        const filledLotsData = rows
            .filter(r => !r.isSeparator && (r.lote || '').trim() !== '')
            .map(r => ({
                lote: r.lote,
                pesoEtiqueta: r.pesoEtiqueta,
                subLotes: r.subLotes,
                bitola: r.bitola
            }));

        // Se não houver lotes para ordenar, encerra
        if (filledLotsData.length === 0) return;

        // 2. Ordena esses dados de lotes em ordem crescente
        filledLotsData.sort((a, b) => {
            const aVal = (a.lote || '').trim();
            const bVal = (b.lote || '').trim();

            const aNum = Number(aVal);
            const bNum = Number(bVal);

            if (!isNaN(aNum) && !isNaN(bNum)) {
                return aNum - bNum;
            }
            return aVal.localeCompare(bVal, undefined, { numeric: true, sensitivity: 'base' });
        });

        // 3. Distribui os lotes ordenados de volta nos mesmos slots que estavam preenchidos,
        // preservando os IDs das linhas, datas, separadores e posições originais.
        let lotIndex = 0;
        const newRows = rows.map(row => {
            if (!row.isSeparator && (row.lote || '').trim() !== '') {
                const sortedData = filledLotsData[lotIndex];
                lotIndex++;
                return {
                    ...row,
                    lote: sortedData.lote,
                    pesoEtiqueta: sortedData.pesoEtiqueta,
                    subLotes: sortedData.subLotes,
                    bitola: sortedData.bitola
                };
            }
            return row;
        });

        setRows(newRows);
        showToast('Lotes ordenados mantendo a estrutura dos dias.', 'success');
    };

    const getRowSpanForData = (rowIndex: number) => {
        if (rows[rowIndex].isSeparator) return 1;
        let isFirstInBlock = true;
        if (rowIndex > 0 && !rows[rowIndex - 1].isSeparator) {
            isFirstInBlock = false;
        }
        if (!isFirstInBlock) return 0;

        let count = 1;
        for (let i = rowIndex + 1; i < rows.length; i++) {
            if (rows[i].isSeparator) break;
            count++;
        }
        return count;
    };

    const clearForm = () => {
        const confirm = window.confirm("Deseja realmente limpar toda a planilha de Fechamento de OP?");
        if (!confirm) return;

        setOrdemProducao('');
        setResponsavel('');
        setFioMaquinaEntrada('');
        setBitolaProduzir('');
        setRows(Array.from({ length: 8 }, createEmptyRow));
        localStorage.removeItem(DRAFT_KEY);
        showToast('Formulário redefinido com sucesso.', 'success');
    };

    const loadSampleData = () => {
        setOrdemProducao('84536');
        setResponsavel('Matheus Miranda');
        setFioMaquinaEntrada('6.50');
        setBitolaProduzir('6.00');

        // Try using some real items from stock if available
        const sampleLots = stock.slice(0, 6);
        const newRows = Array.from({ length: 8 }, (_, idx) => {
            const empty = createEmptyRow();
            if (idx < 6) {
                const item = idx < sampleLots.length ? sampleLots[idx] : null;
                const sampleLotsLabels = [7652, 7653, 7654, 7655, 7656, 7658];
                const sampleLabelWeights = [2092, 2089, 2084, 2085, 2073, 2038];
                const sampleScaleWeights = [2080, 2079, 2078, 2076, 2069, 2031];
                const sampleGauges = ['6,02 mm', '6 mm', '5,99 mm', '5,98 mm', '5,99 mm', '5,99 mm'];

                return {
                    ...empty,
                    data: '22/05',
                    lote: item?.internalLot || String(sampleLotsLabels[idx]),
                    pesoEtiqueta: item?.labelWeight || item?.weight || sampleLabelWeights[idx],
                    subLotes: [
                        { id: Math.random().toString(36).substring(2, 9), nome: `${item?.internalLot || sampleLotsLabels[idx]}-1`, pesoSaida: sampleScaleWeights[idx] }
                    ],
                    bitola: item?.bitola || sampleGauges[idx]
                };
            }
            return empty;
        });

        setRows(newRows);
        showToast('Modelo de teste carregado com sucesso!', 'success');
    };

    const copyToClipboard = async () => {
        try {
            const element = document.getElementById('fechamento-op-sheet');
            if (!element) return;

            showToast('Gerando imagem de alta resolução...', 'info');

            const inputsToSync = element.querySelectorAll('input');
            inputsToSync.forEach((input: any) => {
                input.setAttribute('value', input.value);
            });

            element.classList.add('is-capturing');
            await new Promise(resolve => setTimeout(resolve, 80));

            const canvas = await html2canvas(element, {
                scale: 2,
                useCORS: true,
                logging: false,
                backgroundColor: '#ffffff',
                onclone: (clonedDoc) => {
                    const clonedElement = clonedDoc.getElementById('fechamento-op-sheet');
                    if (!clonedElement) return;

                    const clonedInputs = clonedElement.querySelectorAll('input');
                    clonedInputs.forEach((input: any) => {
                        const div = clonedDoc.createElement('div');
                        div.className = input.className;
                        div.textContent = input.getAttribute('value') || '';

                        div.style.display = 'inline-block';
                        div.style.minHeight = '1.5em';
                        div.style.lineHeight = '1.4';
                        div.style.paddingTop = '1px';
                        div.style.paddingBottom = '1px';
                        div.style.whiteSpace = 'nowrap';
                        div.style.overflow = 'visible';

                        input.parentNode?.replaceChild(div, input);
                    });
                }
            });

            element.classList.remove('is-capturing');

            canvas.toBlob(async (blob) => {
                if (blob) {
                    try {
                        await navigator.clipboard.write([
                            new ClipboardItem({ [blob.type]: blob })
                        ]);
                        showToast('Imagem copiada! Cole (Ctrl+V) no WhatsApp.', 'success');
                    } catch (err) {
                        const link = document.createElement('a');
                        link.download = `Fechamento_OP_${ordemProducao || 'SemNum'}_${selectedDate}.png`;
                        link.href = canvas.toDataURL();
                        link.click();
                        showToast('Imagem baixada! Envie o arquivo no WhatsApp.', 'info');
                    }
                }
            }, 'image/png');
        } catch (e) {
            console.error(e);
            const element = document.getElementById('fechamento-op-sheet');
            if (element) element.classList.remove('is-capturing');
            showToast('Erro ao gerar imagem.', 'error');
        }
    };

    return (
        <div id="fechamento-op-wrapper" className="p-4 sm:p-6 md:p-8 bg-slate-50 min-h-screen font-mono text-slate-800 relative select-none">
            {/* CSS de Ajustes de Impressão A4 */}
            <style dangerouslySetInnerHTML={{ __html: `
                input::-webkit-outer-spin-button,
                input::-webkit-inner-spin-button {
                    -webkit-appearance: none;
                    margin: 0;
                }
                input[type=number] {
                    -moz-appearance: textfield;
                }

                .op-sheet-container {
                    font-family: 'Inter', 'Segoe UI', 'Arial', sans-serif;
                }
                
                .op-editable-input {
                    border: none !important;
                    background: transparent !important;
                    font-weight: 800 !important;
                    color: #002060 !important;
                    padding: 2px !important;
                    margin: 0 !important;
                    outline: none !important;
                    box-shadow: none !important;
                    transition: all 0.2s;
                    border-bottom: 1.5px dashed transparent !important;
                    border-radius: 0 !important;
                    height: auto !important;
                    line-height: normal !important;
                    min-width: 0 !important;
                }
                .op-editable-input:hover {
                    border-bottom: 1.5px dashed #3b82f6 !important;
                    background-color: rgba(59, 130, 246, 0.04) !important;
                }
                .op-editable-input:focus {
                    border-bottom: 1.8px solid #002060 !important;
                    background-color: rgba(59, 130, 246, 0.08) !important;
                    outline: none !important;
                }
                .op-editable-input::placeholder {
                    color: #94a3b8;
                    font-weight: 400;
                    opacity: 0.5;
                }
                .op-number-input {
                    color: white !important;
                    background: transparent !important;
                    border: none !important;
                    outline: none !important;
                    box-shadow: none !important;
                }

                @media print {
                    @page {
                        size: A4 portrait;
                        margin: 6mm 5mm 6mm 5mm;
                    }
                    /* Force color printing */
                    * {
                        -webkit-print-color-adjust: exact !important;
                        print-color-adjust: exact !important;
                    }
                    /* Basic body/html reset */
                    html, body {
                        margin: 0 !important;
                        padding: 0 !important;
                        background: white !important;
                        overflow: visible !important;
                        height: auto !important;
                    }
                    /* HIDE EVERYTHING EXCEPT THE SHEET — high specificity no-print rule.
                       Must come before the sheet-specific rules so the sheet's children
                       are still shown. */
                    html body .no-print,
                    html body .sidebar,
                    .no-print,
                    .sidebar {
                        display: none !important;
                        visibility: hidden !important;
                    }
                    /* Reset the root and main wrappers WITHOUT touching display of
                       elements that have .no-print — use only ID/class for the
                       actual OP sheet wrapper */
                    #root,
                    #fechamento-op-wrapper {
                        display: block !important;
                        width: 100% !important;
                        max-width: 100% !important;
                        height: auto !important;
                        max-height: none !important;
                        padding: 0 !important;
                        margin: 0 !important;
                        overflow: visible !important;
                        position: static !important;
                        border: none !important;
                        box-shadow: none !important;
                    }
                    /* Sheet itself */
                    .print-sheet-a4 {
                        padding: 10px !important;
                        margin: 0 !important;
                        border: 2px solid #002060 !important;
                        box-shadow: none !important;
                        max-width: 100% !important;
                        width: 100% !important;
                        border-radius: 4px !important;
                        overflow: visible !important;
                        height: auto !important;
                        max-height: none !important;
                    }
                    /* Force ALL children of the sheet to be overflow visible */
                    #fechamento-op-sheet,
                    #fechamento-op-sheet * {
                        overflow: visible !important;
                        max-height: none !important;
                    }
                    #fechamento-op-sheet {
                        height: auto !important;
                    }
                    /* Logo */
                    #fechamento-op-sheet img {
                        max-height: 60px !important;
                        height: auto !important;
                        object-fit: contain !important;
                        display: block !important;
                    }
                    /* Table */
                    #fechamento-op-sheet table {
                        width: 100% !important;
                        table-layout: fixed !important;
                        border-collapse: collapse !important;
                        overflow: visible !important;
                    }
                    /* Prevent rows from being cut mid-page */
                    #fechamento-op-sheet table,
                    #fechamento-op-sheet thead,
                    #fechamento-op-sheet tbody,
                    #fechamento-op-sheet tr,
                    #fechamento-op-sheet td,
                    #fechamento-op-sheet th {
                        page-break-inside: avoid !important;
                        break-inside: avoid !important;
                        overflow: visible !important;
                    }
                    #fechamento-op-sheet thead {
                        display: table-header-group !important;
                    }
                    #fechamento-op-sheet tbody {
                        display: table-row-group !important;
                    }
                    #fechamento-op-sheet tbody tr {
                        height: auto !important;
                        min-height: 22px !important;
                    }
                    #fechamento-op-sheet td,
                    #fechamento-op-sheet th {
                        padding: 4px 3px !important;
                        height: auto !important;
                        min-height: 20px !important;
                        line-height: 1.3 !important;
                        white-space: normal !important;
                        word-wrap: break-word !important;
                    }
                    /* Inputs in print */
                    .op-editable-input {
                        border-bottom: none !important;
                        background: transparent !important;
                        pointer-events: none !important;
                        line-height: 1.3 !important;
                        height: auto !important;
                        min-height: 18px !important;
                        overflow: visible !important;
                        display: block !important;
                        padding: 1px 2px !important;
                    }
                    /* Hide ALL placeholder text in print */
                    input::placeholder,
                    .op-editable-input::placeholder {
                        color: transparent !important;
                        opacity: 0 !important;
                    }
                    /* Hide empty rows */
                    .print-empty-row {
                        display: none !important;
                    }
                    /* Hide separator rows in print (just show spacing) */
                    .print-separator-row {
                        background: white !important;
                        border-top: 1px solid #002060 !important;
                        border-bottom: 1px solid #002060 !important;
                    }
                    .suggestions-dropdown {
                        display: none !important;
                    }
                    /* Light header for print */
                    .print-bg-light {
                        background-color: #eff6ff !important;
                        color: #002060 !important;
                    }
                    thead tr.print-bg-light th {
                        background-color: #eff6ff !important;
                        color: #002060 !important;
                        border-bottom: 2px solid #002060 !important;
                    }
                    .op-number-input {
                        color: #002060 !important;
                        background: transparent !important;
                    }
                    .op-number-input::placeholder {
                        color: transparent !important;
                        opacity: 0 !important;
                    }
                    .op-label-print {
                        color: #475569 !important;
                    }
                }

                .is-capturing .no-print {
                    display: none !important;
                }
                .is-capturing {
                    padding: 0 !important;
                    margin: 0 auto !important;
                    box-shadow: none !important;
                    border: none !important;
                    width: 1180px !important;
                    max-width: 1180px !important;
                    border-radius: 0 !important;
                }
                .is-capturing .op-editable-input {
                    border-bottom: none !important;
                    background: transparent !important;
                    pointer-events: none !important;
                    line-height: 1.2 !important;
                }

                .select-print-hide {
                    display: inline-block;
                }
                .text-print-show {
                    display: none;
                }
                @media print {
                    .select-print-hide {
                        display: none !important;
                    }
                    .text-print-show {
                        display: inline-block !important;
                    }
                }
                .is-capturing .select-print-hide {
                    display: none !important;
                }
                .is-capturing .text-print-show {
                    display: inline-block !important;
                }
            `}} />

            {/* Toasts */}
            <div className="fixed top-4 right-4 z-50 flex flex-col gap-2 pointer-events-none no-print">
                {toasts.map(t => (
                    <div key={t.id} className={`p-3 rounded shadow border text-white font-bold text-xs flex items-center gap-2 pointer-events-auto max-w-sm ${t.type === 'success' ? 'bg-emerald-600 border-emerald-500' : t.type === 'error' ? 'bg-rose-600 border-rose-500' : 'bg-slate-800 border-slate-700'}`}>
                        <span>{t.message}</span>
                    </div>
                ))}
            </div>

            {/* Faixa de Modo Manual / Avulso (quando aberta sem vínculo com OP do ADM) */}
            {!adminContext && (
                <div className="mb-4 rounded-2xl bg-gradient-to-r from-[#0F3F5C] via-[#134E6F] to-[#1D5F82] text-white p-3.5 shadow-md border border-sky-400/30 no-print space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="min-w-0">
                            <div className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                                ✍️ Planilha Avulsa / Manual (Sem precisar criar OP)
                            </div>
                            <div className="text-xs sm:text-sm font-bold text-sky-100">
                                {activeManualSheetId
                                    ? `Editando planilha salva: OP #${ordemProducao || 'Avulsa'} — preencha, salve, imprima ou envie no WhatsApp.`
                                    : 'Preencha manualmente os lotes, pesos e bitolas abaixo — os totais e rendimentos calculam na hora.'}
                            </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                                type="button"
                                disabled={savingManual}
                                onClick={handleSaveManualSheet}
                                className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black shadow-sm transition cursor-pointer"
                            >
                                {savingManual ? 'Salvando...' : '💾 Salvar Planilha'}
                            </button>
                            <button
                                type="button"
                                onClick={() => setShowManualHistory(v => !v)}
                                className={`px-3 py-1.5 rounded-xl text-xs font-black transition cursor-pointer border ${
                                    showManualHistory
                                        ? 'bg-amber-400 text-slate-950 border-amber-300'
                                        : 'bg-white/15 hover:bg-white/25 text-white border-white/20'
                                }`}
                            >
                                📂 Salvas ({manualSheets.length})
                            </button>
                            <button
                                type="button"
                                onClick={handleNewBlankManualSheet}
                                className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white text-xs font-black transition cursor-pointer"
                            >
                                ➕ Nova em Branco
                            </button>
                            <button
                                type="button"
                                onClick={() => setPage('adminProcesses')}
                                className="px-2.5 py-1.5 rounded-xl bg-slate-900/40 hover:bg-slate-900/60 border border-white/15 text-sky-100 text-xs font-bold transition cursor-pointer"
                            >
                                ↩️ ADM
                            </button>
                        </div>
                    </div>

                    {showManualHistory && (
                        <div className="bg-slate-950/40 rounded-xl p-2.5 border border-white/15">
                            {manualSheets.length === 0 ? (
                                <div className="text-xs text-sky-200/80 text-center py-2">
                                    Nenhuma planilha manual salva ainda. Preencha abaixo e clique em <strong>💾 Salvar Planilha</strong>.
                                </div>
                            ) : (
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-52 overflow-y-auto">
                                    {manualSheets.map((s) => {
                                        const filledCount = (s.rows || []).filter(r => !r.isSeparator && (r.lote || r.pesoEtiqueta)).length;
                                        return (
                                            <div
                                                key={s.id}
                                                className={`p-2 rounded-lg border flex items-center justify-between gap-2 text-xs ${
                                                    activeManualSheetId === s.id
                                                        ? 'bg-amber-400/20 border-amber-300 text-white'
                                                        : 'bg-white/10 border-white/15 text-sky-50'
                                                }`}
                                            >
                                                <button
                                                    type="button"
                                                    onClick={() => handleLoadManualSheet(s)}
                                                    className="text-left min-w-0 flex-1 cursor-pointer"
                                                >
                                                    <div className="font-black truncate">OP #{s.ordemProducao}</div>
                                                    <div className="text-[10px] text-sky-200 truncate">
                                                        {s.selectedDate?.split('-').reverse().join('/')} • {filledCount} lote(s) • {s.bitolaProduzir || 's/ bitola'}
                                                    </div>
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleDeleteManualSheet(s)}
                                                    className="px-1.5 py-0.5 rounded bg-rose-500/30 hover:bg-rose-500 text-white text-[10px] font-black cursor-pointer shrink-0"
                                                    title="Excluir"
                                                >
                                                    ✕
                                                </button>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* Faixa de Integração com Processos ADM */}
            {adminContext && (
                <div className="mb-4 rounded-2xl bg-gradient-to-r from-[#0A2A3D] via-[#0F3F5C] to-[#145374] text-white p-3.5 shadow-lg border border-sky-400/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
                    <div className="min-w-0">
                        <div className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                            📋 Processos ADM • Etapa 5/10 — Planilha de Fechamento
                        </div>
                        <div className="text-sm font-black truncate">
                            OP #{ordemProducao || adminContext.orderNumber}{' '}
                            {adminContext.hasDraft && (
                                <span className="ml-1.5 px-2 py-0.5 rounded-full bg-emerald-400/20 border border-emerald-300/40 text-emerald-200 text-[10px] font-black">
                                    📝 Rascunho salvo
                                </span>
                            )}
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                            type="button"
                            disabled={isSavingAdmin}
                            onClick={() => saveClosingSheetToAdmin(false, true)}
                            className="px-3 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black shadow-sm transition cursor-pointer"
                        >
                            💾 Salvar sem Finalizar e Voltar p/ ADM
                        </button>
                        <button
                            type="button"
                            disabled={isSavingAdmin}
                            onClick={() => saveClosingSheetToAdmin(true, true)}
                            className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black shadow-md transition cursor-pointer"
                        >
                            ✅ Finalizar Planilha → Etiqueta Merco ›
                        </button>
                        <button
                            type="button"
                            disabled={isSavingAdmin}
                            onClick={() => setIsExitConfirmOpen(true)}
                            className="px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-black transition cursor-pointer"
                        >
                            ↩️ Fechar
                        </button>
                    </div>
                </div>
            )}

            {/* Modal de Confirmação ao Fechar/Sair da Planilha */}
            {isExitConfirmOpen && adminContext && (
                <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-4 no-print">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200">
                        <div className="bg-[#0F3F5C] text-white px-5 py-4">
                            <div className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                                Processos ADM • OP #{ordemProducao || adminContext.orderNumber}
                            </div>
                            <h2 className="text-base font-black !text-white mt-0.5">
                                A Planilha de Fechamento está finalizada?
                            </h2>
                        </div>
                        <div className="p-5 space-y-3 text-xs text-slate-600">
                            <p className="font-semibold">
                                Se já conferiu todos os lotes e pesos, escolha <strong>Finalizada</strong> para avançar automaticamente para a etapa <strong>6. Gerar Etiqueta (Merco)</strong>.
                            </p>
                            <p className="text-[11px] text-slate-500">
                                Caso ainda falte revisar algo, salve como rascunho — suas alterações ficarão guardadas e a OP continuará em <strong>5. Planilha de Fechamento</strong>.
                            </p>
                            <div className="flex flex-col gap-2 pt-2">
                                <button
                                    type="button"
                                    disabled={isSavingAdmin}
                                    onClick={() => saveClosingSheetToAdmin(true, true)}
                                    className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs shadow-sm cursor-pointer"
                                >
                                    ✅ Sim, Finalizada → Avançar p/ 6. Etiqueta Merco
                                </button>
                                <button
                                    type="button"
                                    disabled={isSavingAdmin}
                                    onClick={() => saveClosingSheetToAdmin(false, true)}
                                    className="w-full py-2.5 px-4 rounded-xl bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-950 font-black text-xs cursor-pointer"
                                >
                                    💾 Salvar sem Finalizar e Voltar p/ ADM
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setIsExitConfirmOpen(false)}
                                    className="w-full py-2 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold text-xs cursor-pointer"
                                >
                                    Continuar Editando
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Menu Admin */}
            <header className="flex flex-col md:flex-row items-start md:items-center justify-between mb-4 pb-4 border-b border-slate-200 no-print gap-4">
                <div>
                    <h1 className="text-xl font-black text-slate-800 flex items-center gap-2 uppercase">
                        📊 Fechamento de OP (Rendimento)
                    </h1>
                </div>
                
                <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
                    <button onClick={loadSampleData} className="bg-amber-500 hover:bg-amber-600 text-white font-bold py-1.5 px-3 rounded text-xs shadow">
                        ⭐ Carregar Modelo de Teste
                    </button>
                    <button onClick={sortRows} className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-1.5 px-3 rounded text-xs shadow flex items-center gap-1">
                        ⇅ Classificar Lotes
                    </button>
                    <button onClick={copyToClipboard} className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-1.5 px-3 rounded text-xs shadow flex items-center gap-1">
                        🟢 Copiar Imagem (Zap)
                    </button>
                    <button onClick={() => window.print()} className="bg-slate-700 hover:bg-slate-800 text-white font-bold py-1.5 px-3 rounded text-xs shadow">
                        🖨️ Imprimir Ficha A4
                    </button>
                    <button onClick={clearForm} className="bg-slate-200 hover:bg-rose-600 hover:text-white text-slate-700 font-bold py-1.5 px-2 rounded text-xs transition-colors">
                        Limpar
                    </button>
                </div>
            </header>

            {/* Filtros - No Print */}
            <section className="bg-white p-4 rounded border border-slate-200 shadow-sm mb-4 flex flex-col sm:flex-row items-center justify-between gap-4 no-print">
                <div>
                    <span className="text-xs font-bold text-slate-500 uppercase">Configurações de Relatório</span>
                </div>
                <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                    <span className="font-bold text-slate-700 text-xs">Data de Produção:</span>
                    <input
                        type="date"
                        value={selectedDate}
                        onChange={e => setSelectedDate(e.target.value)}
                        className="p-1 border border-slate-300 rounded text-xs font-bold text-slate-800 cursor-pointer"
                    />
                </div>
            </section>

            {/* Ficha OP - FORMATADA PARA A4 */}
            {loading ? (
                <div className="bg-white p-16 border border-slate-200 rounded-xl shadow-sm text-center font-bold text-slate-500 animate-pulse">
                    Carregando dados...
                </div>
            ) : (
                <div id="fechamento-op-sheet" className="bg-white max-w-[1240px] mx-auto op-sheet-container print-sheet-a4 border-2 border-[#002060] rounded-lg overflow-hidden shadow-lg p-4 bg-white relative">
                    
                    {/* CABEÇALHO */}
                    <div className="grid grid-cols-12 border border-[#002060] mb-4">
                        <div className="col-span-3 bg-white p-2 flex items-center justify-center border-r border-[#002060]">
                            <img src="/ita-acos-logo.png" alt="Logo Grupo Ita Aços" className="h-16 md:h-20 object-contain w-full" style={{ maxHeight: '80px' }} />
                        </div>

                        <div className="col-span-6 bg-white p-2 flex flex-col justify-center text-center gap-1">
                            <h2 className="text-xl md:text-2xl font-black uppercase tracking-wider text-[#002060] leading-none">
                                Fechamento de Ordem de Produção
                            </h2>
                            <p className="text-[14px] font-extrabold text-slate-500 uppercase mt-0.5 mb-1">
                                Setor Laminação e Trefilação
                            </p>
                        </div>

                        {/* Bloco OP */}
                        <div className="col-span-3 bg-[#002060] text-white p-2 flex flex-col justify-center text-center print-bg-light">
                            <div className="text-xs md:text-[14px] font-black text-slate-300 uppercase op-label-print">Ordem de Produção</div>
                            <input 
                                type="text" 
                                value={ordemProducao} 
                                onChange={e => setOrdemProducao(e.target.value)} 
                                className="op-number-input text-center text-3xl md:text-4xl font-black w-full bg-transparent text-white outline-none border-none placeholder:text-white mt-1 focus:ring-0 focus:border-0"
                                placeholder="84536" 
                            />
                        </div>
                    </div>

                    {/* Controles do Relatório (Classificar + Seletores de Bitola) */}
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
                        {/* Botão de Classificar (no-print) */}
                        <div className="no-print">
                            <button 
                                onClick={sortRows} 
                                className="bg-indigo-50 hover:bg-indigo-600 border border-indigo-300 hover:border-indigo-600 text-indigo-700 hover:text-white font-black text-[10px] px-3.5 py-1.5 rounded transition-all uppercase flex items-center gap-1 shadow-sm"
                            >
                                ⇅ Classificar Lotes
                            </button>
                        </div>

                        {/* Seletores Fio Máquina de Entrada e Bitola a Produzir (visíveis na tela como select, no print/captura como texto) */}
                        <div className="flex flex-wrap items-center gap-6">
                            {/* Toggle Modo de Lançamento (apenas tela) */}
                            <div className="flex items-center bg-slate-200 rounded p-1 no-print">
                                <button
                                    onClick={() => setModoLancamento('simples')}
                                    className={`px-3 py-1 text-[10px] font-black uppercase rounded transition-all ${modoLancamento === 'simples' ? 'bg-[#002060] text-white shadow' : 'text-slate-500 hover:text-[#002060]'}`}
                                >
                                    Sem Sub-lote
                                </button>
                                <button
                                    onClick={() => setModoLancamento('sublote')}
                                    className={`px-3 py-1 text-[10px] font-black uppercase rounded transition-all ${modoLancamento === 'sublote' ? 'bg-[#002060] text-white shadow' : 'text-slate-500 hover:text-[#002060]'}`}
                                >
                                    Com Sub-lote
                                </button>
                            </div>
                            <div className="flex items-center gap-2">
                                <span className="text-[11px] font-black text-[#002060] uppercase tracking-wider op-label-print">
                                    Fio Máquina de Entrada:{adminContext ? ' 🔒' : ''}
                                </span>
                                <select 
                                    value={fioMaquinaEntrada}
                                    disabled={Boolean(adminContext && fioMaquinaEntrada)}
                                    onChange={e => setFioMaquinaEntrada(e.target.value)}
                                    title={adminContext ? 'Travado conforme a Ordem de Produção cadastrada' : ''}
                                    className={`border-2 border-[#002060] rounded px-2 py-1 text-[11px] font-extrabold text-[#002060] outline-none select-print-hide transition-colors ${
                                        adminContext && fioMaquinaEntrada
                                            ? 'bg-slate-100 cursor-not-allowed opacity-90'
                                            : 'bg-white cursor-pointer hover:bg-slate-50'
                                    }`}
                                >
                                    <option value="">Selecione...</option>
                                    {FioMaquinaBitolaOptions.map(option => (
                                        <option key={option} value={option}>{option} mm</option>
                                    ))}
                                </select>
                                <span className="text-print-show font-black text-[#002060] text-[13px] border-b border-[#002060] pb-0.5 min-w-[60px] text-center">
                                    {fioMaquinaEntrada ? `${fioMaquinaEntrada} mm` : '---'}
                                </span>
                            </div>

                            <div className="flex items-center gap-2">
                                <span className="text-[11px] font-black text-[#002060] uppercase tracking-wider op-label-print">
                                    Bitola a Produzir:{adminContext ? ' 🔒' : ''}
                                </span>
                                <select 
                                    value={bitolaProduzir}
                                    disabled={Boolean(adminContext && bitolaProduzir)}
                                    onChange={e => setBitolaProduzir(e.target.value)}
                                    title={adminContext ? 'Travado conforme a Ordem de Produção cadastrada' : ''}
                                    className={`border-2 border-[#002060] rounded px-2 py-1 text-[11px] font-extrabold text-[#002060] outline-none select-print-hide transition-colors ${
                                        adminContext && bitolaProduzir
                                            ? 'bg-slate-100 cursor-not-allowed opacity-90'
                                            : 'bg-white cursor-pointer hover:bg-slate-50'
                                    }`}
                                >
                                    <option value="">Selecione...</option>
                                    {CA60BitolaOptions.map(option => (
                                        <option key={option} value={option}>{option} mm</option>
                                    ))}
                                </select>
                                <span className="text-print-show font-black text-[#002060] text-[13px] border-b border-[#002060] pb-0.5 min-w-[60px] text-center">
                                    {bitolaProduzir ? `${bitolaProduzir} mm` : '---'}
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* TABELA PRINCIPAL DA FICHA */}
                    <div className="border border-[#002060] rounded overflow-hidden relative mb-4">
                        <table className="w-full border-collapse text-left text-[11px] table-fixed">
                            <colgroup>
                                <col style={{ width: '13%' }} />
                                <col style={{ width: '20%' }} />
                                <col style={{ width: '19%' }} />
                                <col style={{ width: '33%' }} />
                                <col style={{ width: '15%' }} />
                            </colgroup>
                            <thead>
                                <tr className="bg-[#002060] text-white text-[12px] font-black uppercase text-center border-b border-[#002060] tracking-wider leading-tight print-bg-light">
                                    <th className="border-r border-slate-300 py-2.5 align-middle text-center">Data</th>
                                    <th className="border-r border-slate-300 py-2.5 align-middle text-center">Lote Principal (copex)</th>
                                    <th className="border-r border-slate-300 py-2.5 align-middle text-center">Peso Entrada Total (kg)</th>
                                    {modoLancamento === 'simples' ? (
                                        <th className="border-r border-slate-300 py-2.5 align-middle text-center">Peso Saída (kg)</th>
                                    ) : (
                                        <th className="border-r border-slate-300 py-0 align-middle text-center p-0">
                                            <div className="grid grid-cols-2 w-full h-full">
                                                <div className="py-2.5 border-r border-slate-300">Sub-Lote</div>
                                                <div className="py-2.5">Peso Saída Sub</div>
                                            </div>
                                        </th>
                                    )}
                                    <th className="py-2.5 align-middle text-center">Bitola</th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((row, index) => {
                                    const dataRowSpan = getRowSpanForData(index);
                                    // Row is empty if no lote, peso or bitola filled
                                const isEmptyRow = !row.isSeparator && !row.lote && row.pesoEtiqueta === '' && (row.subLotes?.length === 0 || (!row.subLotes[0].nome && row.subLotes[0].pesoSaida === '')) && !row.bitola;
                                return row.isSeparator ? (
                                        <tr key={row.id} className="print-separator-row bg-slate-200 border-y-2 border-[#002060]">
                                            <td colSpan={5} className="py-3 text-center text-[13px] font-black text-[#002060] uppercase tracking-widest relative group">
                                                <span className="no-print">--- NOVO DIA DE PRODUÇÃO ---</span>
                                                <button 
                                                    onClick={() => removeRow(row.id)} 
                                                    className="absolute right-1 top-1/2 -translate-y-1/2 text-rose-500 hover:text-rose-700 font-bold no-print opacity-0 group-hover:opacity-100 transition-opacity p-1" 
                                                    title="Remover separador"
                                                >
                                                    ✕
                                                </button>
                                            </td>
                                        </tr>
                                    ) : (
                                    <tr key={row.id} className={`border-b border-slate-300 hover:bg-slate-50/50 text-center font-bold${isEmptyRow ? ' print-empty-row' : ''}`}>
                                        {/* Data */}
                                        {dataRowSpan > 0 && (
                                            <td className="border-r border-slate-300 p-1 bg-white align-middle" rowSpan={dataRowSpan}>
                                                <input 
                                                    type="text" 
                                                    value={row.data} 
                                                    onChange={e => updateRowField(row.id, 'data', e.target.value)} 
                                                    className="op-editable-input text-center w-full font-black text-[13px]" 
                                                    placeholder="dd/mm/aa" 
                                                />
                                            </td>
                                        )}
                                        
                                        {/* Lote autocomplete */}
                                        <td className="border-r border-slate-300 p-1 align-middle">
                                            <div className="relative w-full">
                                                <input 
                                                    type="text" 
                                                    value={row.lote} 
                                                    onChange={e => handleLoteChange(row.id, e.target.value)} 
                                                    onFocus={() => {
                                                        setFilterText(row.lote);
                                                        setActiveSuggestionRowId(row.id);
                                                    }}
                                                    className="op-editable-input text-center w-full font-black text-[16px] uppercase text-[#002060]" 
                                                    placeholder="Lote..." 
                                                />
                                                {/* Popover suggestions */}
                                                {(activeSuggestionRowId === row.id && suggestions.length > 0) && (
                                                    <div ref={suggestionsRef} className="absolute left-0 right-0 top-full mt-1 bg-white border-2 border-[#002060] rounded shadow-xl z-50 text-left text-[8.5px] suggestions-dropdown max-h-[160px] overflow-y-auto font-sans">
                                                        {suggestions.map(item => (
                                                            <div 
                                                                key={item.id}
                                                                onClick={() => handleSelectSuggestion(row.id, item)}
                                                                className="p-1.5 hover:bg-slate-100 cursor-pointer border-b border-slate-100 last:border-b-0"
                                                            >
                                                                <div className="font-bold text-[#002060]">{item.internalLot} {item.supplierLot ? `(${item.supplierLot})` : ''}</div>
                                                                <div className="text-slate-500 font-medium">Forn: {item.supplier || '-'} | Peso: {item.labelWeight || item.weight || '-'} kg | Bitola: {item.bitola || '-'}</div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        </td>

                                        {/* Peso Etiqueta */}
                                        <td className="border-r border-slate-300 p-1 bg-slate-50/40 align-middle">
                                            <input 
                                                type="number" 
                                                value={row.pesoEtiqueta} 
                                                onChange={e => updateRowField(row.id, 'pesoEtiqueta', e.target.value === '' ? '' : Number(e.target.value))} 
                                                className="op-editable-input text-center w-full font-black text-[16px] text-[#002060]" 
                                                placeholder="0" 
                                            />
                                        </td>

                                        {/* Peso Saída ou Sub-lotes */}
                                        {modoLancamento === 'simples' ? (
                                            <td className="border-r border-slate-300 p-1 align-middle">
                                                <div className="flex items-center justify-center gap-1.5 px-1">
                                                    <input 
                                                        type="number" 
                                                        value={row.pesoSaida} 
                                                        onChange={e => updateRowField(row.id, 'pesoSaida', e.target.value === '' ? '' : Number(e.target.value))} 
                                                        className="op-editable-input text-center flex-1 min-w-[56px] font-black text-[16px] text-[#002060]" 
                                                        placeholder="0" 
                                                    />
                                                    {(typeof row.pesoEtiqueta === 'number' && typeof row.pesoSaida === 'number' && row.pesoEtiqueta > 0 && row.pesoSaida > 0) && (
                                                        <span className="shrink-0 text-[10px] font-bold text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded no-print border border-rose-200">
                                                            {(((row.pesoEtiqueta - row.pesoSaida) / row.pesoEtiqueta) * 100).toFixed(2).replace('.', ',')}%
                                                        </span>
                                                    )}
                                                </div>
                                            </td>
                                        ) : (
                                            <td className="border-r border-slate-300 p-0 relative align-top">
                                                <div className="flex flex-col h-full w-full">
                                                    {row.subLotes?.map((sl, slIndex) => (
                                                        <div key={sl.id} className="grid grid-cols-2 border-b border-slate-300 last:border-b-0 w-full relative group/sl hover:bg-slate-100">
                                                            <div className="border-r border-slate-300 p-1.5 bg-slate-50/50 flex items-center justify-center min-w-0">
                                                                <input 
                                                                    type="text" 
                                                                    value={row.lote ? `${row.lote}-${slIndex + 1}` : sl.nome} 
                                                                    readOnly
                                                                    className="op-editable-input text-center w-full font-black text-[13px] text-slate-600 cursor-default focus:bg-transparent hover:bg-transparent" 
                                                                    placeholder="Lote-X" 
                                                                    title="Nome automático do Sub-Lote"
                                                                />
                                                            </div>
                                                            <div className="p-1.5 bg-white flex flex-col items-center justify-center relative min-w-0">
                                                                <input 
                                                                    type="number" 
                                                                    value={sl.pesoSaida} 
                                                                    onChange={e => updateSubLote(row.id, sl.id, 'pesoSaida', e.target.value === '' ? '' : Number(e.target.value))} 
                                                                    className="op-editable-input text-center w-full font-black text-[14px] text-[#002060]" 
                                                                    placeholder="0" 
                                                                />
                                                                {(() => {
                                                                    const pesoIn = typeof row.pesoEtiqueta === 'number' ? row.pesoEtiqueta : 0;
                                                                    const pesoOut = typeof sl.pesoSaida === 'number' ? sl.pesoSaida : 0;
                                                                    if (pesoIn > 0 && pesoOut > 0 && row.subLotes?.length === 1) {
                                                                        const perc = (((pesoIn - pesoOut) / pesoIn) * 100).toFixed(2).replace('.', ',');
                                                                        return (
                                                                            <span className="mt-0.5 text-[9.5px] font-bold text-rose-600 bg-rose-50 px-1.5 py-0.2 rounded no-print border border-rose-200 leading-tight">
                                                                                Sucata: {perc}%
                                                                            </span>
                                                                        );
                                                                    }
                                                                    return null;
                                                                })()}
                                                                <button 
                                                                    onClick={() => removeSubLote(row.id, sl.id)} 
                                                                    className="absolute right-1 top-1 text-rose-500 hover:text-rose-700 font-bold no-print opacity-0 group-hover/sl:opacity-100 transition-opacity p-0.5 text-[10px]" 
                                                                    title="Remover sub-lote"
                                                                >
                                                                    ✕
                                                                </button>
                                                            </div>
                                                        </div>
                                                    ))}
                                                    <div className="p-1 border-t border-[#002060] bg-slate-100 flex items-center justify-center no-print">
                                                        <button onClick={() => addSubLote(row.id)} className="text-[10px] text-indigo-600 font-black hover:underline uppercase">+ Adicionar Sub-lote</button>
                                                    </div>
                                                    {(row.subLotes && row.subLotes.length > 1) && (
                                                        <div className="grid grid-cols-2 border-t border-[#002060] bg-slate-200 font-black text-[12px] text-[#002060]">
                                                            <div className="p-1.5 text-right pr-2 border-r border-[#002060] flex items-center justify-end">TOTAL:</div>
                                                            <div className="p-1.5 flex flex-col items-center justify-center">
                                                                <span>
                                                                    {row.subLotes?.reduce((acc, curr) => acc + (typeof curr.pesoSaida === 'number' ? curr.pesoSaida : 0), 0)} kg
                                                                </span>
                                                                {(() => {
                                                                    const pesoIn = typeof row.pesoEtiqueta === 'number' ? row.pesoEtiqueta : 0;
                                                                    const pesoOut = row.subLotes?.reduce((acc, curr) => acc + (typeof curr.pesoSaida === 'number' ? curr.pesoSaida : 0), 0) || 0;
                                                                    if (pesoIn > 0 && pesoOut > 0) {
                                                                        const perc = (((pesoIn - pesoOut) / pesoIn) * 100).toFixed(2).replace('.', ',');
                                                                        return (
                                                                            <span className="mt-0.5 text-[9.5px] font-bold text-rose-600 bg-rose-50 px-1.5 rounded no-print border border-rose-200 leading-tight">
                                                                                Sucata: {perc}%
                                                                            </span>
                                                                        );
                                                                    }
                                                                    return null;
                                                                })()}
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            </td>
                                        )}

                                        {/* Bitola (Medida real lançada pelo operador — editável pelo ADM) */}
                                        <td className="p-1 relative group">
                                            <input 
                                                type="text" 
                                                value={row.bitola} 
                                                onChange={e => updateRowField(row.id, 'bitola', e.target.value)} 
                                                className="op-editable-input text-center w-full font-black text-[13px]" 
                                                title="Bitola real medida pelo operador (ex.: 3.19, 3.21) — editável pelo ADM"
                                                placeholder="..." 
                                            />
                                            <button 
                                                onClick={() => removeRow(row.id)} 
                                                className="absolute right-1 top-1/2 -translate-y-1/2 text-rose-500 hover:text-rose-700 font-bold no-print opacity-0 group-hover:opacity-100 transition-opacity p-1" 
                                                title="Remover linha"
                                            >
                                                ✕
                                            </button>
                                        </td>
                                    </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>

                    {/* Botões sob a tabela (Apenas na tela) */}
                    <div className="flex justify-start mb-4 no-print gap-2">
                        <button onClick={addRow} className="border-2 border-[#002060] text-[#002060] font-black text-[10px] px-3.5 py-1.5 rounded hover:bg-[#002060] hover:text-white transition-all uppercase">
                            + Adicionar Linha
                        </button>
                        <button onClick={addSeparatorRow} className="border-2 border-slate-400 text-slate-500 font-black text-[10px] px-3.5 py-1.5 rounded hover:bg-slate-400 hover:text-white transition-all uppercase">
                            Pular Linha (Novo Dia)
                        </button>
                        <button onClick={sortRows} className="border-2 border-indigo-600 text-indigo-600 font-black text-[10px] px-3.5 py-1.5 rounded hover:bg-indigo-600 hover:text-white transition-all uppercase flex items-center gap-1">
                            ⇅ Classificar Lotes
                        </button>
                    </div>

                    {/* TABELA DE TOTAIS E ASSINATURA */}
                    <div className="grid grid-cols-12 gap-6 mt-4 pt-2 border-t border-slate-200">
                        {/* Box de Resumo (Calculado) */}
                        <div className="col-span-12 md:col-span-5">
                            <table className="border-2 border-[#002060] font-black text-[13px] text-[#002060] w-full border-collapse">
                                <tbody>
                                    <tr className="border-b border-[#002060]">
                                        <td className="bg-slate-50 p-2 border-r border-[#002060] uppercase w-[45%] font-extrabold">Peso Entrada</td>
                                        <td className="p-2 text-right text-sm font-black">{totals.totalInput.toLocaleString('pt-BR')} kg</td>
                                    </tr>
                                    <tr className="border-b border-[#002060]">
                                        <td className="bg-slate-50 p-2 border-r border-[#002060] uppercase font-extrabold">Peso Saída</td>
                                        <td className="p-2 text-right text-sm font-black">{totals.totalOutput.toLocaleString('pt-BR')} kg</td>
                                    </tr>
                                    <tr>
                                        <td className="bg-slate-50 p-2 border-r border-[#002060] uppercase font-extrabold">Sucata</td>
                                        <td className="p-2 text-right text-sm font-black flex justify-between items-center">
                                            <span>{totals.scrap.toLocaleString('pt-BR')} kg</span>
                                            <span className="text-[13px] text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded font-extrabold ml-2 border border-rose-200">
                                                {totals.scrapPercentage.toFixed(2).replace('.', ',')}%
                                            </span>
                                        </td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>

                        {/* Box de Assinatura */}
                        <div className="col-span-12 md:col-span-7 flex flex-col justify-end">
                            <div className="flex items-center p-2 border border-[#002060] rounded bg-slate-50">
                                <span className="text-[11px] font-black text-[#002060] uppercase tracking-tight shrink-0 mr-1.5">Responsável:</span>
                                <input 
                                    type="text" 
                                    value={responsavel} 
                                    onChange={e => setResponsavel(e.target.value)} 
                                    className="op-editable-input text-center font-black text-sm w-full" 
                                    placeholder="Assinatura ou nome do responsável..." 
                                />
                            </div>
                        </div>
                    </div>

                    {/* Rodapé decorativo */}
                    <div className="text-center text-[7px] text-slate-400 font-extrabold uppercase mt-6 tracking-widest no-print">
                        Fechamento de OP e Controle de Rendimento v1.0
                    </div>
                </div>
            )}
        </div>
    );
};

export default ReportsFechamentoOP;
