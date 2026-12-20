import React, { useState, useMemo, useEffect, useRef } from 'react';
import type { Page, User, LabAnalysisEntry, StockGauge } from '../types';
import { ArrowLeftIcon, PlusIcon, TrashIcon, ChartBarIcon, SaveIcon, SearchIcon, FilterIcon, CheckCircleIcon, DocumentReportIcon, PrinterIcon } from './icons';
import { insertItem, deleteItem, fetchTable } from '../services/supabaseService';
import LabReportModal from './LabReportModal';
import LabKanbanBoard from './LabKanbanBoard';

interface LaboratoryProps {
    setPage: (page: Page) => void;
    currentUser: User | null;
    gauges?: StockGauge[];
}

const generateId = () => `lab_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

const FORNECEDORES_PADRAO = ['Arcelor 1008', 'Gerdau 1008', 'Belgo 1008', 'Votorantim 1008'];

const parseLocalNum = (val: any): number | null => {
    if (val === null || val === undefined) return null;
    if (typeof val === 'number') return val;
    if (typeof val !== 'string') return null;
    if (val.trim() === '') return null;
    const num = parseFloat(val.replace(',', '.'));
    return isNaN(num) ? null : num;
};

export const Laboratory: React.FC<LaboratoryProps> = ({ setPage, currentUser, gauges = [] }) => {
    const [entries, setEntries] = useState<LabAnalysisEntry[]>([]);
    const [printingEntry, setPrintingEntry] = useState<LabAnalysisEntry | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [activeOps, setActiveOps] = useState<any[]>([]);
    const [opFilter, setOpFilter] = useState('');
    const [chartType, setChartType] = useState<'resistencia' | 'alongamento' | 'relacao' | 'bitola'>('resistencia');
    const chartCanvasRef = useRef<HTMLCanvasElement>(null);
    const summaryChartRef = useRef<HTMLCanvasElement>(null);
    const step2FlowChartRef = useRef<HTMLCanvasElement>(null);
    const idealSetupChartRef = useRef<HTMLCanvasElement>(null);

    // Obtém bitolas ativas de "Fio Máquina" ou pega as pedidas pelo usuário caso não tenha na base
    const dbBitolas = useMemo(() => {
        const bd = gauges.filter(g => g.materialType === 'Fio Máquina' && g.gauge).map(g => String(g.gauge).replace('.', ',')); // format in comma
        // Garantir que 8, 5, 6.5, 6.35 estejam se ele pedir
        const padroes = ['8', '6,5', '6,35', '5'];
        const combo = Array.from(new Set([...padroes, ...bd]));
        return combo.sort((a, b) => parseFloat(b.replace(',', '.')) - parseFloat(a.replace(',', '.'))); // sort desc
    }, [gauges]);

    // Fornecedores Historicos + Padrões
    const comboFornecedores = useMemo(() => {
        const historicos = entries.map(e => e.fornecedor).filter(Boolean);
        return Array.from(new Set([...FORNECEDORES_PADRAO, ...historicos])).sort();
    }, [entries]);


    // Modo principal: Kanban de Ensaios (OP -> Lab -> QLP) vs Assistente Setup K7
    const [labMode, setLabMode] = useState<'kanban' | 'setup'>('kanban');

    // Wizard State
    const [step, setStep] = useState<0 | 1 | 2 | 3 | 4 | 5>(0);

    const initialForm = {
        lote: '', fornecedor: '', bitola_mp: '',
        bitola_saida_ideal: '', qtd_k7_ideal: '',
        k7_1_ideal: '', k7_2_ideal: '', k7_3_ideal: '', k7_4_ideal: '',
        k7_1_entrada: '', k7_1_saida: '',
        k7_2_entrada: '', k7_2_saida: '',
        k7_3_entrada: '', k7_3_saida: '',
        k7_4_entrada: '', k7_4_saida: '',
        velocidade: '',
        comprimento: '', massa: '',
        escoamento: '', resistencia: '', alongamento: '',
        setupProfile: 'descrescente' as 'descrescente' | 'linear',
        productionOrderId: '',
        productionOrderNumber: '',
        actionTaken: '',
        actionResult: '',
    };

    const [form, setForm] = useState(initialForm);
    const [opMode, setOpMode] = useState<'new' | 'existing' | null>(null);
    const [selectedExistingOp, setSelectedExistingOp] = useState<string>('');
    const [aiDiagnosisMsg, setAiDiagnosisMsg] = useState<string>('');

    useEffect(() => {
        const load = async () => {
            try {
                const data = await fetchTable<LabAnalysisEntry>('lab_analysis');
                setEntries(data.sort((a, b) => {
                    const d1 = new Date(b.date || 0).getTime();
                    const d2 = new Date(a.date || 0).getTime();
                    return (isNaN(d1) ? 0 : d1) - (isNaN(d2) ? 0 : d2);
                }));
                const ops = await fetchTable<any>('production_orders');
                setActiveOps(ops.filter((o: any) => o.status === 'Ativa' || o.status === 'pending' || o.status === 'Em Andamento'));
            } catch (e) {
                console.error('Erro ao carregar análises:', e);
            } finally {
                setIsLoading(false);
            }
        };
        load();
    }, []);

    // --- CALCULOS AUTOMATICOS --- //
    const calcBitola = (m: number | null, c: number | null) => (m && c && c > 0) ? Math.sqrt(m / c) * 12.744 : null;
    const calcRelacao = (r: number | null, e: number | null) => (r && e && e > 0) ? (r / e) : null;
    const calcK7Media = (ent: number | null, sai: number | null) => {
        if (ent === null && sai === null) return null;
        if (ent === null) return sai;
        if (sai === null) return ent;
        return (ent + sai) / 2;
    };
    const calcReducaoArea = (ent: number | null, sai: number | null) => {
        if (!ent || !sai || ent <= 0) return null;
        return (1 - Math.pow(sai / ent, 2)) * 100;
    };

    const m = parseLocalNum(form.massa);
    const c = parseLocalNum(form.comprimento);
    const r = parseLocalNum(form.resistencia);
    const a = parseLocalNum(form.alongamento);
    const esc = parseLocalNum(form.escoamento);

    const formBitola = calcBitola(m, c);
    const formRelacao = calcRelacao(r, esc);
    const formK7Medias = [1, 2, 3, 4].map(i => {
        const ent = parseLocalNum((form as any)[`k7_${i}_entrada`]);
        const sai = parseLocalNum((form as any)[`k7_${i}_saida`]);
        return calcK7Media(ent, sai);
    });
    // Calcula redução de área entre estágios: K7-1 usa bitola MP, K7-2+ usa média do K7 anterior
    const bitolaMP = parseLocalNum(form.bitola_mp);
    const formK7Reducoes = [0, 1, 2, 3].map(i => {
        const currentMedia = formK7Medias[i];
        if (currentMedia === null) return null;
        // Para o 1º K7, o diâmetro de referência é a bitola da matéria prima
        // Para os demais, é a média do K7 anterior
        const prevDiameter = i === 0 ? bitolaMP : formK7Medias[i - 1];
        if (prevDiameter === null || prevDiameter <= 0) return null;
        return (1 - Math.pow(currentMedia / prevDiameter, 2)) * 100;
    });

    // Validations per step
    const canGoToStep2 = form.lote.trim() !== '' && form.fornecedor !== '' && form.bitola_mp !== '';
    const canGoToStep3 = true; // K7 is optional strictly, but visually guided
    const canGoToStep4 = (r !== null || a !== null || esc !== null); // Some traction data

    const handleAISuggestion = () => {
        if (!form.bitola_mp || !form.bitola_saida_ideal || !form.qtd_k7_ideal) {
            alert('A IA precisa saber a Bitola MP, a Bitola de Saída Esperada e a Qtd de Laminadores (K7) para calcular o setup metalúrgico.');
            return;
        }

        const mp = parseLocalNum(form.bitola_mp);
        const saidaEsperada = parseLocalNum(form.bitola_saida_ideal);
        const qtdK7 = parseInt(form.qtd_k7_ideal);

        if (!mp || !saidaEsperada || qtdK7 <= 0) {
            alert('Valores inválidos para cálculo.');
            return;
        }

        if (saidaEsperada >= mp) {
            alert('A bitola de saída deve ser menor que a bitola da matéria-prima.');
            return;
        }

        // Cálculo Baseado em Redução de Área (RA = 1 - (D_out / D_in)^2)
        // Regra Metalúrgica Estipulada:
        // Passes intermediários (1 a N-1): ~18-22% de redução
        // Passe final (N): ~10-15% (refino/acabamento)

        const totalAreaRatio = Math.pow(saidaEsperada / mp, 2);

        const ideals = [];
        const pctReducoes = [];
        let currentD = mp;

        if (form.setupProfile === 'linear') {
            const ratioPerPass = Math.pow(totalAreaRatio, 1 / qtdK7);
            for (let i = 1; i <= qtdK7; i++) {
                currentD = currentD * Math.sqrt(ratioPerPass);
                ideals.push(currentD);
                pctReducoes.push((1 - ratioPerPass) * 100);
            }
        } else {
            let finalReductionRatio = 0.875;
            if (qtdK7 === 1) {
                finalReductionRatio = totalAreaRatio; 
            }

            let interReductionRatioTarget = 1;
            if (qtdK7 > 1) {
                interReductionRatioTarget = totalAreaRatio / finalReductionRatio;
            }

            if (qtdK7 > 1) {
                const L_total = -Math.log(interReductionRatioTarget);

                let totalWeight = 0;
                for (let i = 1; i <= qtdK7 - 1; i++) {
                    totalWeight += (qtdK7 - i) + 1.5;
                }

                for (let i = 1; i <= qtdK7 - 1; i++) {
                    const w = (qtdK7 - i) + 1.5;
                    const L_i = L_total * (w / totalWeight);
                    const ratio_i = Math.exp(-L_i);

                    currentD = currentD * Math.sqrt(ratio_i);
                    ideals.push(currentD);
                    pctReducoes.push((1 - ratio_i) * 100);
                }

                currentD = saidaEsperada;
                ideals.push(currentD);
                pctReducoes.push((1 - finalReductionRatio) * 100);
            } else {
                currentD = saidaEsperada;
                ideals.push(currentD);
                pctReducoes.push((1 - finalReductionRatio) * 100);
            }
        }

        setForm(prev => ({
            ...prev,
            k7_1_ideal: ideals[0] ? ideals[0].toFixed(2).replace('.', ',') : '',
            k7_2_ideal: ideals[1] ? ideals[1].toFixed(2).replace('.', ',') : '',
            k7_3_ideal: ideals[2] ? ideals[2].toFixed(2).replace('.', ',') : '',
            k7_4_ideal: ideals[3] ? ideals[3].toFixed(2).replace('.', ',') : '',
        }));

        let msg = `✨ A IA calculou uma curva ${form.setupProfile === 'linear' ? 'CONSTANTE/LINEAR' : 'DESCENDENTE'} para o Setup Ideal!\n\n`;
        if (qtdK7 > 1) {
            msg += form.setupProfile === 'linear' ? `A redução de área foi distribuída igualmente entre os passes.\n` : `Em um processo correto, os estiramentos caem em formato de rampa. Veja sua curva detalhada:\n`;
            for (let i = 0; i < pctReducoes.length; i++) {
                if (i === pctReducoes.length - 1 && form.setupProfile !== 'linear') {
                    msg += `K7-${i + 1} (Final/Refino): ${pctReducoes[i].toFixed(1)}%\n`;
                } else {
                    msg += `K7-${i + 1} (Intermediário): ${pctReducoes[i].toFixed(1)}%\n`;
                }
            }
            if (form.setupProfile !== 'linear') {
                msg += `\nA rampa evita rompimento na última fieira/disco e otimiza Alongamento/Escoamento na saída!`;
            }
        } else {
            msg += `Alerta: Um único passe violento esmagando ${pctReducoes[0].toFixed(1)}% do aço (Encruamento altíssimo!).`;
        }

        setAiDiagnosisMsg(msg);
    };

    const handleSave = async () => {
        const newEntry: LabAnalysisEntry = {
            id: generateId(),
            lote: form.lote,
            fornecedor: form.fornecedor,
            bitola_mp: form.bitola_mp,
            bitola_saida_ideal: form.bitola_saida_ideal,
            qtd_k7_ideal: form.qtd_k7_ideal,
            k7_1_ideal: parseLocalNum(form.k7_1_ideal),
            k7_2_ideal: parseLocalNum(form.k7_2_ideal),
            k7_3_ideal: parseLocalNum(form.k7_3_ideal),
            k7_4_ideal: parseLocalNum(form.k7_4_ideal),
            k7_1_entrada: parseLocalNum(form.k7_1_entrada),
            k7_1_saida: parseLocalNum(form.k7_1_saida),
            k7_2_entrada: parseLocalNum(form.k7_2_entrada),
            k7_2_saida: parseLocalNum(form.k7_2_saida),
            k7_3_entrada: parseLocalNum(form.k7_3_entrada),
            k7_3_saida: parseLocalNum(form.k7_3_saida),
            k7_4_entrada: parseLocalNum(form.k7_4_entrada),
            k7_4_saida: parseLocalNum(form.k7_4_saida),
            velocidade: parseLocalNum(form.velocidade),
            comprimento: c,
            massa: m,
            escoamento: esc,
            resistencia: r,
            alongamento: a,
            date: new Date().toISOString(),
            operator: currentUser?.username || 'N/A',
            productionOrderId: form.productionOrderId,
            productionOrderNumber: form.productionOrderNumber,
            setupProfile: form.setupProfile,
            actionTaken: form.actionTaken,
            actionResult: form.actionResult,
        };

        try {
            await insertItem('lab_analysis', newEntry);
            setEntries(prev => [newEntry, ...prev]);
            setForm(initialForm);
            setAiDiagnosisMsg('');
            setOpMode(null);
            setSelectedExistingOp('');
            setStep(0);
            alert('Relatório de análise salvo e gerado com sucesso!');
        } catch (err) {
            console.error('Erro ao salvar:', err);
            alert('Erro ao salvar nova análise.');
        }
    };

    const handleDelete = async (id: string) => {
        if (!confirm('Excluir esta análise definitivamente?')) return;
        try {
            await deleteItem('lab_analysis', id);
            setEntries(prev => prev.filter(e => e.id !== id));
        } catch (err) {
            console.error('Erro ao excluir:', err);
        }
    };

    const filteredEntries = useMemo(() => {
        let f = entries;
        if (opFilter) f = f.filter(e => e.productionOrderNumber === opFilter);
        if (searchTerm.trim()) {
            const t = searchTerm.toLowerCase();
            f = f.filter(e => (e.lote || '').toLowerCase().includes(t) || (e.fornecedor || '').toLowerCase().includes(t) || (e.productionOrderNumber || '').toLowerCase().includes(t));
        }
        return f;
    }, [entries, searchTerm, opFilter]);

    const groupedEntries = useMemo(() => {
        const groups: Record<string, LabAnalysisEntry[]> = {};
        const isolated: LabAnalysisEntry[] = [];

        filteredEntries.forEach(entry => {
            const op = entry.productionOrderNumber?.trim();
            if (op) {
                if (!groups[op]) groups[op] = [];
                groups[op].push(entry);
            } else {
                isolated.push(entry);
            }
        });

        // Ordena cada grupo cronologicamente (do mais antigo para o mais recente)
        // para podermos ver a evolução (#1, #2, #3...)
        Object.keys(groups).forEach(op => {
            groups[op].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
        });

        // Ordena as OPs pela data do teste mais recente (decrescente)
        const sortedOps = Object.entries(groups).sort((a, b) => {
            const latestA = Math.max(...a[1].map(e => new Date(e.date).getTime()));
            const latestB = Math.max(...b[1].map(e => new Date(e.date).getTime()));
            return latestB - latestA;
        });

        // Ordena os isolados do mais recente para o mais antigo
        isolated.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

        return { sortedOps, isolated };
    }, [filteredEntries]);

    const renderAnalysisTable = (list: LabAnalysisEntry[]) => {
        return (
            <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                    <thead>
                        <tr className="bg-slate-800 text-white">
                            <th colSpan={2} className="p-2 text-center text-[10px] font-bold uppercase tracking-widest border-r border-slate-700">Identificação</th>
                            <th colSpan={9} className="p-2 text-center text-[10px] font-bold uppercase tracking-widest border-r border-slate-700">Setup — Cassetes (K7)</th>
                            <th colSpan={7} className="p-2 text-center text-[10px] font-bold uppercase tracking-widest border-r border-slate-700">Análise Físico / Tração</th>
                            <th className="p-2 text-center text-[10px] font-bold uppercase tracking-widest" rowSpan={2}>Ações</th>
                        </tr>
                        <tr className="bg-slate-700 text-slate-200 text-[10px] uppercase tracking-wider">
                            <th className="p-2 font-semibold text-left">Lote</th>
                            <th className="p-2 font-semibold border-r border-slate-600">Fornecedor / MP</th>
                            <th className="p-2 font-semibold text-center border-l border-slate-600" colSpan={2}>1°K7</th>
                            <th className="p-2 font-semibold text-center" colSpan={2}>2°K7</th>
                            <th className="p-2 font-semibold text-center" colSpan={2}>3°K7</th>
                            <th className="p-2 font-semibold text-center" colSpan={2}>4°K7</th>
                            <th className="p-2 font-semibold text-center border-r border-slate-600">Média</th>
                            <th className="p-2 font-semibold text-center mt-1 text-slate-300"><span className="text-[8px] block">Massa</span><span className="text-[8px] block">Comp.</span></th>
                            <th className="p-2 font-semibold text-center bg-amber-900/40 text-amber-300">Bitola Final</th>
                            <th className="p-2 font-semibold text-center">Esc.</th>
                            <th className="p-2 font-semibold text-center">Resist.</th>
                            <th className="p-2 font-semibold text-center">Along.</th>
                            <th className="p-2 font-semibold text-center bg-indigo-900/40 text-indigo-300 border-r border-slate-600">Relação</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                        {list.slice().reverse().map((entry, index) => {
                            const rel = calcRelacao(Number(entry.resistencia), Number(entry.escoamento));
                            const bit = calcBitola(Number(entry.massa), Number(entry.comprimento));
                            const getE = (v: any, k: string) => {
                                const camel = k.replace(/_([a-z])/g, (_, g) => g.toUpperCase());
                                return v[k] ?? v[camel];
                            };

                            const k7AvgArr = [
                                calcK7Media(getE(entry, 'k7_1_entrada') != null ? Number(getE(entry, 'k7_1_entrada')) : null, getE(entry, 'k7_1_saida') != null ? Number(getE(entry, 'k7_1_saida')) : null),
                                calcK7Media(getE(entry, 'k7_2_entrada') != null ? Number(getE(entry, 'k7_2_entrada')) : null, getE(entry, 'k7_2_saida') != null ? Number(getE(entry, 'k7_2_saida')) : null),
                                calcK7Media(getE(entry, 'k7_3_entrada') != null ? Number(getE(entry, 'k7_3_entrada')) : null, getE(entry, 'k7_3_saida') != null ? Number(getE(entry, 'k7_3_saida')) : null),
                                calcK7Media(getE(entry, 'k7_4_entrada') != null ? Number(getE(entry, 'k7_4_entrada')) : null, getE(entry, 'k7_4_saida') != null ? Number(getE(entry, 'k7_4_saida')) : null),
                            ].filter(v => v !== null) as number[];
                            const k7Avg = k7AvgArr.length > 0 ? k7AvgArr.reduce((a, b) => a + b, 0) / k7AvgArr.length : null;

                            const n = (v: any) => (v !== null && v !== undefined && !isNaN(Number(v))) ? Number(v).toFixed(2) : <span className="opacity-30">—</span>;

                            return (
                                <tr key={entry.id} className="hover:bg-slate-50">
                                    <td className="p-3 font-bold text-slate-800 text-left">
                                        <div className="flex items-center gap-2">
                                            <span className="text-xs text-slate-400 font-bold">#{list.length - index}</span>
                                            <span className="text-sm font-black">{entry.lote}</span>
                                        </div>
                                        {entry.productionOrderNumber && <div className="text-[10px] text-indigo-500 font-semibold bg-indigo-50 rounded px-1 mt-0.5 inline-block">OP: {entry.productionOrderNumber}</div>}
                                        {(entry.actionTaken || entry.actionResult) && (
                                            <div className="mt-2 text-[10px] bg-slate-50 border border-slate-200/60 p-2 rounded-lg text-slate-600 font-normal leading-tight max-w-xs">
                                                {entry.actionTaken && <div><span className="font-bold text-indigo-600">Ajuste:</span> {entry.actionTaken}</div>}
                                                {entry.actionResult && <div className="mt-1"><span className="font-bold text-emerald-600">Efeito:</span> {entry.actionResult}</div>}
                                            </div>
                                        )}
                                    </td>
                                    <td className="p-3 text-xs text-slate-500 border-r border-slate-100 text-left">
                                        <div className="font-bold text-slate-800">{entry.fornecedor}</div>
                                        <div className="text-[10px] text-emerald-600 font-black mt-0.5">MP: {entry.bitola_mp} mm</div>
                                    </td>

                                    <td className="p-1 px-2 text-[11px] text-center text-slate-500 border-l border-slate-100 bg-slate-50/50">{n(getE(entry, 'k7_1_entrada'))}</td>
                                    <td className="p-1 px-2 text-[11px] text-center text-slate-500 bg-slate-50/50">{n(getE(entry, 'k7_1_saida'))}</td>
                                    <td className="p-1 px-2 text-[11px] text-center text-slate-500">{n(getE(entry, 'k7_2_entrada'))}</td>
                                    <td className="p-1 px-2 text-[11px] text-center text-slate-500">{n(getE(entry, 'k7_2_saida'))}</td>
                                    <td className="p-1 px-2 text-[11px] text-center text-slate-500 bg-slate-50/50">{n(getE(entry, 'k7_3_entrada'))}</td>
                                    <td className="p-1 px-2 text-[11px] text-center text-slate-500 bg-slate-50/50">{n(getE(entry, 'k7_3_saida'))}</td>
                                    <td className="p-1 px-2 text-[11px] text-center text-slate-500">{n(getE(entry, 'k7_4_entrada'))}</td>
                                    <td className="p-1 px-2 text-[11px] text-center text-slate-500">{n(getE(entry, 'k7_4_saida'))}</td>
                                    <td className="p-2 text-center font-bold text-indigo-500 text-xs border-r border-slate-100">{n(k7Avg)}</td>

                                    <td className="p-1 px-2 text-[10px] text-center text-slate-400 font-medium">
                                        <div className="border-b border-slate-100 pb-0.5 mb-0.5 text-center">{entry.massa ? Number(entry.massa).toFixed(2) : '-'}</div>
                                        <div className="text-center">{entry.comprimento || '-'}</div>
                                    </td>
                                    <td className="p-2 text-center font-black text-amber-700 bg-amber-50">{n(bit)}</td>

                                    <td className={`p-2 text-center text-[11px] font-bold ${checkAnalysisValue(entry.escoamento, 600).color} ${checkAnalysisValue(entry.escoamento, 600).bg}`}>
                                        {n(entry.escoamento)} <span className="opacity-70 text-[10px] ml-0.5">{checkAnalysisValue(entry.escoamento, 600).icon}</span>
                                    </td>
                                    <td className={`p-2 text-center text-[11px] font-bold border-x border-slate-100 ${checkAnalysisValue(entry.resistencia, 660).color} ${checkAnalysisValue(entry.resistencia, 660).bg}`}>
                                        {n(entry.resistencia)} <span className="opacity-70 text-[10px] ml-0.5">{checkAnalysisValue(entry.resistencia, 660).icon}</span>
                                    </td>
                                    <td className={`p-2 text-center text-[11px] font-bold ${checkAnalysisValue(entry.alongamento, 5).color} ${checkAnalysisValue(entry.alongamento, 5).bg}`}>
                                        {n(entry.alongamento)} <span className="opacity-70 text-[10px] ml-0.5">{checkAnalysisValue(entry.alongamento, 5).icon}</span>
                                    </td>

                                    <td className={`p-2 text-center font-black border-r border-slate-100 ${checkAnalysisValue(rel, 1.05).color} ${checkAnalysisValue(rel, 1.05).bg}`}>
                                        {n(rel)} <span className="text-[12px] opacity-80 ml-0.5">{checkAnalysisValue(rel, 1.05).icon}</span>
                                    </td>

                                    <td className="p-2 text-center">
                                        <div className="flex items-center justify-center gap-1">
                                            <button onClick={() => setPrintingEntry(entry)} className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition" title="Imprimir Relatório"><PrinterIcon className="h-4 w-4" /></button>
                                            <button onClick={() => handleDelete(entry.id)} className="p-1.5 text-slate-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition" title="Excluir"><TrashIcon className="h-4 w-4" /></button>
                                        </div>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        );
    };

    const checkAnalysisValue = (val: any, min: number) => {
        if (!val || isNaN(Number(val))) return { color: 'text-slate-600', icon: '', bg: 'bg-slate-50' };
        return Number(val) >= min
            ? { color: 'text-emerald-600', icon: '✓', bg: 'bg-emerald-50/50' }
            : { color: 'text-red-600', icon: '⚠️', bg: 'bg-red-50' };
    };

    // MAIN CHART RENDER
    const drawDynamicChart = (canvasRef: React.RefObject<HTMLCanvasElement>, points: { label: string, value: number }[], metricKey: string, chartTitle: string) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        canvas.width = rect.width * dpr;
        canvas.height = rect.height * dpr;
        ctx.scale(dpr, dpr);
        const W = rect.width;
        const H = rect.height;

        ctx.clearRect(0, 0, W, H);

        if (points.length === 0) {
            ctx.fillStyle = '#94a3b8';
            ctx.font = '14px Inter, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('Sem dados suficientes', W / 2, H / 2);
            return;
        }

        const maxVal = Math.max(...points.map(d => d.value)) * 1.15 || 10;
        const minVal = Math.max(0, Math.min(...points.map(d => d.value)) * 0.85);
        const range = maxVal - minVal || 1;

        const padL = 40, padR = 20, padT = 30, padB = 40;
        const chartW = W - padL - padR;
        const chartH = H - padT - padB;

        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 1;
        for (let i = 0; i <= 4; i++) {
            const y = padT + (chartH / 4) * i;
            ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
            const val = maxVal - (range / 4) * i;
            ctx.fillStyle = '#94a3b8'; ctx.font = '10px sans-serif'; ctx.textAlign = 'right';
            ctx.fillText(val.toFixed(1), padL - 8, y + 4);
        }

        const colorsMap: any = {
            resistencia: '#6366f1', alongamento: '#10b981', relacao: '#f59e0b', bitola: '#ef4444', default: '#3b82f6'
        };
        const color = colorsMap[metricKey] || colorsMap.default;

        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.lineJoin = 'round';

        points.forEach((d, i) => {
            const x = padL + (points.length > 1 ? (chartW / (points.length - 1)) * i : chartW / 2);
            const y = padT + chartH - ((d.value - minVal) / range) * chartH;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        });
        ctx.stroke();

        points.forEach((d, i) => {
            const x = padL + (points.length > 1 ? (chartW / (points.length - 1)) * i : chartW / 2);
            const y = padT + chartH - ((d.value - minVal) / range) * chartH;

            ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2);
            ctx.fillStyle = '#fff'; ctx.fill();
            ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.stroke();

            ctx.fillStyle = '#334155'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
            ctx.fillText(d.value.toFixed(2), x, y - 10);

            ctx.fillStyle = '#64748b'; ctx.font = '10px sans-serif';
            ctx.fillText(d.label, x, padT + chartH + 15);
        });

        // Title
        ctx.fillStyle = '#1e293b'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'left';
        ctx.fillText(chartTitle, padL, 15);
    };

    // Draw the reduction flow chart for Step 2
    const drawReductionFlowChart = (canvasRef: React.RefObject<HTMLCanvasElement>) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        canvas.width = rect.width * dpr;
        canvas.height = rect.height * dpr;
        ctx.scale(dpr, dpr);
        const W = rect.width;
        const H = rect.height;
        ctx.clearRect(0, 0, W, H);

        const mpVal = bitolaMP;
        const stages: { label: string; value: number | null; reduction: number | null; refLabel: string }[] = [
            { label: 'MP', value: mpVal, reduction: null, refLabel: '' },
            ...formK7Medias.map((avg, i) => ({
                label: `K7-${i + 1}`,
                value: avg,
                reduction: formK7Reducoes[i],
                refLabel: i === 0 ? 'MP \u2192 K7-1' : `K7-${i} \u2192 K7-${i + 1}`
            }))
        ];

        const activeStages = stages.filter(s => s.value !== null && s.value > 0);
        const activeReductions = activeStages.filter(s => s.reduction !== null);

        if (activeStages.length < 2) {
            ctx.fillStyle = '#94a3b8'; ctx.font = '14px Inter, sans-serif'; ctx.textAlign = 'center';
            ctx.fillText('Preencha os valores dos K7 para visualizar a precis\u00e3o do fluxo', W / 2, H / 2);
            return;
        }

        const splitY = H * 0.45; // 45% top, 55% bottom

        // ================== TOP PANEL: DIAMETER LINE ==================
        const tPadL = 50, tPadR = 25, tPadT = 30, tPadB = 25;
        const tChartW = W - tPadL - tPadR;
        const tChartH = splitY - tPadT - tPadB;

        ctx.fillStyle = '#1e293b'; ctx.font = 'bold 12px Inter, sans-serif'; ctx.textAlign = 'left';
        ctx.fillText('\ud83d\udcc9 Di\u00e2metro (mm)', tPadL, 16);

        const values = activeStages.map(s => s.value as number);
        const dataMax = Math.max(...values);
        const dataMin = Math.min(...values);
        const dataRange = dataMax - dataMin || 0.3;
        const tMaxVal = dataMax + dataRange * 0.08;
        const tMinVal = Math.max(0, dataMin - dataRange * 0.08);
        const tRange = tMaxVal - tMinVal || 1;

        const tGridLines = 4;
        ctx.strokeStyle = '#f1f5f9'; ctx.lineWidth = 1;
        for (let i = 0; i <= tGridLines; i++) {
            const y = tPadT + (tChartH / tGridLines) * i;
            ctx.beginPath(); ctx.moveTo(tPadL, y); ctx.lineTo(W - tPadR, y); ctx.stroke();
            const val = tMaxVal - (tRange / tGridLines) * i;
            ctx.fillStyle = '#94a3b8'; ctx.font = '10px sans-serif'; ctx.textAlign = 'right';
            ctx.fillText(val.toFixed(2), tPadL - 6, y + 4);
        }

        const positions = activeStages.map((s, i) => {
            const x = tPadL + (activeStages.length > 1 ? (tChartW / (activeStages.length - 1)) * i : tChartW / 2);
            const y = tPadT + tChartH - (((s.value as number) - tMinVal) / tRange) * tChartH;
            return { x, y, ...s };
        });

        const gradient = ctx.createLinearGradient(0, tPadT, 0, tPadT + tChartH);
        gradient.addColorStop(0, 'rgba(99, 102, 241, 0.1)');
        gradient.addColorStop(1, 'rgba(99, 102, 241, 0)');
        ctx.beginPath();
        positions.forEach((p, i) => { if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
        ctx.lineTo(positions[positions.length - 1].x, tPadT + tChartH);
        ctx.lineTo(positions[0].x, tPadT + tChartH);
        ctx.closePath();
        ctx.fillStyle = gradient; ctx.fill();

        for (let i = 1; i < positions.length; i++) {
            const prev = positions[i - 1], curr = positions[i];
            const isAnomaly = (curr.value as number) > (prev.value as number);
            ctx.beginPath();
            ctx.strokeStyle = isAnomaly ? '#ef4444' : '#6366f1';
            ctx.lineWidth = isAnomaly ? 3 : 2.5;
            ctx.setLineDash(isAnomaly ? [4, 4] : []);
            ctx.moveTo(prev.x, prev.y); ctx.lineTo(curr.x, curr.y); ctx.stroke();
            ctx.setLineDash([]);
        }

        positions.forEach((p) => {
            const isMP = p.label === 'MP';
            const nr = isMP ? 7 : 6;
            ctx.beginPath(); ctx.arc(p.x, p.y, nr + 2, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
            ctx.beginPath(); ctx.arc(p.x, p.y, nr, 0, Math.PI * 2);
            ctx.fillStyle = isMP ? '#f59e0b' : '#6366f1'; ctx.fill();
            ctx.strokeStyle = isMP ? '#fbbf24' : '#818cf8'; ctx.lineWidth = 1.5; ctx.stroke();

            ctx.fillStyle = '#0f172a'; ctx.font = 'bold 12px Inter, sans-serif'; ctx.textAlign = 'center';
            ctx.fillText((p.value as number).toFixed(2), p.x, p.y - 14);
            ctx.fillStyle = isMP ? '#92400e' : '#3730a3'; ctx.font = 'bold 10px Inter, sans-serif';
            ctx.fillText(p.label, p.x, tPadT + tChartH + 12);
        });

        // DIVIDER
        ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(20, splitY); ctx.lineTo(W - 20, splitY); ctx.stroke();

        // ================== BOTTOM PANEL: REDUCTION % BARS ==================
        const bPadL = 50, bPadR = 25, bPadT = 25, bPadB = 30;
        const bChartH = H - splitY - bPadT - bPadB;
        const bChartW = W - bPadL - bPadR;
        const bTop = splitY + bPadT;

        ctx.fillStyle = '#1e293b'; ctx.font = 'bold 12px Inter, sans-serif'; ctx.textAlign = 'left';
        ctx.fillText('\ud83d\udcca Taxa de Redu\u00e7\u00e3o (%)', bPadL, splitY + 14);

        if (activeReductions.length === 0) return;

        const reds = activeReductions.map(s => s.reduction as number);
        const rMax = Math.max(...reds, 5);
        const rMin = Math.min(...reds, 0);
        const rRange = (rMax - rMin) || 10;
        const barMaxVal = rMax + rRange * 0.2;
        const barMinVal = Math.min(0, rMin - rRange * 0.1);
        const barRange = barMaxVal - barMinVal || 10;

        const bGridLines = 4;
        for (let i = 0; i <= bGridLines; i++) {
            const y = bTop + (bChartH / bGridLines) * i;
            const val = barMaxVal - (barRange / bGridLines) * i;
            ctx.strokeStyle = '#f1f5f9'; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(bPadL, y); ctx.lineTo(W - bPadR, y); ctx.stroke();
            ctx.fillStyle = '#94a3b8'; ctx.font = '10px sans-serif'; ctx.textAlign = 'right';
            ctx.fillText(val.toFixed(1) + '%', bPadL - 6, y + 4);
        }

        const baseY = bTop + bChartH - ((0 - barMinVal) / barRange) * bChartH;
        if (barMinVal < 0) {
            ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
            ctx.beginPath(); ctx.moveTo(bPadL, baseY); ctx.lineTo(W - bPadR, baseY); ctx.stroke(); ctx.setLineDash([]);
            ctx.fillStyle = '#ef4444'; ctx.font = 'bold 9px sans-serif'; ctx.textAlign = 'left';
            ctx.fillText('0%', bPadL + 2, baseY - 4);
        }

        const avgR = reds.reduce((a, b) => a + b, 0) / reds.length;
        const avgY = bTop + bChartH - ((avgR - barMinVal) / barRange) * bChartH;
        ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.moveTo(bPadL, avgY); ctx.lineTo(W - bPadR, avgY); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = '#b45309'; ctx.font = 'bold 9px sans-serif'; ctx.textAlign = 'right';
        ctx.fillText('\u00d8 ' + avgR.toFixed(1) + '%', W - bPadR, avgY - 4);

        const barCount = activeReductions.length;
        const totalBarSpace = bChartW * 0.7;
        const barW = Math.min(50, totalBarSpace / barCount);
        const barSpacing = (bChartW - barW * barCount) / (barCount + 1);

        activeReductions.forEach((s, i) => {
            const red = s.reduction as number;
            const bx = bPadL + barSpacing * (i + 1) + barW * i;
            const barTopY = bTop + bChartH - ((red - barMinVal) / barRange) * bChartH;
            const bH = Math.abs(baseY - barTopY);

            const isAnomaly = red <= 0;
            const isLow = red > 0 && red < avgR * 0.6;
            const barColor = isAnomaly ? '#fecaca' : isLow ? '#fef3c7' : '#dcfce7';
            const barBorder = isAnomaly ? '#ef4444' : isLow ? '#f59e0b' : '#22c55e';

            const bY = red >= 0 ? barTopY : baseY;
            ctx.fillStyle = barColor; ctx.strokeStyle = barBorder; ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.roundRect(bx, bY, barW, bH || 2, [3, 3, 0, 0]); ctx.fill(); ctx.stroke();

            ctx.fillStyle = isAnomaly ? '#dc2626' : '#15803d';
            ctx.font = 'bold 12px Inter, sans-serif'; ctx.textAlign = 'center';
            ctx.fillText(red.toFixed(1) + '%', bx + barW / 2, (red >= 0 ? barTopY - 6 : baseY + bH + 14));

            if (isAnomaly) {
                ctx.fillStyle = '#ef4444'; ctx.font = '14px sans-serif';
                ctx.fillText('\u26a0', bx + barW / 2, barTopY - 18);
            }

            ctx.fillStyle = '#64748b'; ctx.font = '9px Inter, sans-serif';
            ctx.fillText(s.refLabel, bx + barW / 2, bTop + bChartH + 12);
            ctx.fillStyle = '#334155'; ctx.font = 'bold 10px Inter, sans-serif';
            ctx.fillText(s.label, bx + barW / 2, bTop + bChartH + 24);
        });
    };

    useEffect(() => {
        if (step === 5 && filteredEntries.length > 0) {
            const points = filteredEntries.slice().reverse().map(e => {
                let v = 0;
                switch (chartType) {
                    case 'resistencia': v = Number(e.resistencia) || 0; break;
                    case 'alongamento': v = Number(e.alongamento) || 0; break;
                    case 'relacao': v = calcRelacao(Number(e.resistencia), Number(e.escoamento)) || 0; break;
                    case 'bitola': v = calcBitola(Number(e.massa), Number(e.comprimento)) || 0; break;
                }
                return { label: e.lote || 'Sem Lote', value: v };
            }).filter(d => d.value > 0);
            drawDynamicChart(chartCanvasRef, points, chartType, 'Histórico Geral');
        } else if (step === 2) {
            // Live reduction flow chart
            drawReductionFlowChart(step2FlowChartRef);
        } else if (step === 4) {
            // Summary K7 Chart
            const pt = [1, 2, 3, 4].map(i => ({ label: `K7 ${i}`, value: formK7Medias[i - 1] || 0 })).filter(k => k.value > 0);
            drawDynamicChart(summaryChartRef, pt, 'default', 'Médias de Cassetes (Setup)');
        }

        if (step === 1 && form.qtd_k7_ideal && parseLocalNum((form as any)['k7_1_ideal'])) {
            const points = [];
            if (bitolaMP) points.push({ label: 'MP', value: bitolaMP });
            for (let i = 1; i <= parseInt(form.qtd_k7_ideal); i++) {
                const v = parseLocalNum((form as any)[`k7_${i}_ideal`]);
                if (v) points.push({ label: `K7-${i}`, value: v });
            }
            if (points.length > 1) {
                setTimeout(() => drawDynamicChart(idealSetupChartRef, points, 'bitola', `Curva do Setup Ideal - ${form.setupProfile === 'linear' ? 'Linear' : 'Rampa'}`), 50);
            }
        }
    }, [step, filteredEntries, chartType, formK7Medias, bitolaMP, formK7Reducoes, form]);


    if (isLoading) return <div className="p-10 text-center text-slate-500 font-bold">Carregando...</div>;


    /* =============== RENDER: WIZARD =============== */

    if (step > 0 && step < 5) {
        return (
            <div className="max-w-4xl mx-auto py-8">
                {/* WIZARD HEADER */}
                <div className="mb-8">
                    <button onClick={() => { setStep(0); setAiDiagnosisMsg(''); setForm(initialForm); setOpMode(null); setSelectedExistingOp(''); }} className="text-slate-400 font-bold text-sm flex items-center gap-2 hover:text-indigo-600 mb-6 transition">
                        <ArrowLeftIcon className="h-4 w-4" /> Cancelar e Voltar
                    </button>
                    <div className="flex justify-between relative">
                        <div className="absolute top-1/2 left-0 w-full h-1 bg-slate-200 -z-10 -translate-y-1/2 rounded"></div>
                        <div className="absolute top-1/2 left-0 h-1 bg-indigo-500 -z-10 -translate-y-1/2 transition-all duration-500 rounded" style={{ width: `${((step - 1) / 3) * 100}%` }}></div>
                        {[1, 2, 3, 4].map(s => (
                            <div key={s} className={`w-10 h-10 rounded-full flex items-center justify-center font-black text-sm border-4 transition-all ${step >= s ? 'bg-indigo-600 text-white border-indigo-100 shadow-lg shadow-indigo-200' : 'bg-slate-100 text-slate-400 border-white'}`}>
                                {s}
                            </div>
                        ))}
                    </div>
                </div>

                <div className="bg-white rounded-3xl shadow-xl border border-slate-100 p-8 md:p-12 animate-fade-in-up">
                    {/* STEP 1 */}
                    {step === 1 && (
                        <div>
                            {opMode === null ? (
                                <div className="text-center animate-fade-in-up py-8">
                                    <h2 className="text-3xl md:text-4xl font-black text-slate-800 mb-4">Iniciar Nova Análise</h2>
                                    <p className="text-slate-500 text-lg mb-12">Como você deseja iniciar este teste de laboratório?</p>
                                    
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-2xl mx-auto">
                                        <button 
                                            onClick={() => setOpMode('new')}
                                            className="bg-white border-2 border-indigo-100 hover:border-indigo-500 hover:bg-indigo-50 p-8 rounded-3xl flex flex-col items-center justify-center transition-all group shadow-sm hover:shadow-xl hover:shadow-indigo-100 relative overflow-hidden"
                                        >
                                            <div className="w-20 h-20 bg-indigo-600 text-white rounded-2xl flex items-center justify-center text-4xl mb-6 group-hover:scale-110 transition-transform shadow-lg shadow-indigo-200">
                                                🆕
                                            </div>
                                            <h3 className="text-2xl font-black text-slate-800 mb-2 group-hover:text-indigo-700 transition-colors">Nova Produção</h3>
                                            <p className="text-sm font-semibold text-slate-500 text-center">Criar um teste do zero para uma OP que ainda não foi analisada.</p>
                                        </button>
                                        
                                        <button 
                                            onClick={() => setOpMode('existing')}
                                            className="bg-white border-2 border-emerald-100 hover:border-emerald-500 hover:bg-emerald-50 p-8 rounded-3xl flex flex-col items-center justify-center transition-all group shadow-sm hover:shadow-xl hover:shadow-emerald-100 relative overflow-hidden"
                                        >
                                            <div className="w-20 h-20 bg-emerald-500 text-white rounded-2xl flex items-center justify-center text-4xl mb-6 group-hover:scale-110 transition-transform shadow-lg shadow-emerald-200">
                                                🔄
                                            </div>
                                            <h3 className="text-2xl font-black text-slate-800 mb-2 group-hover:text-emerald-700 transition-colors">OP Já Iniciada</h3>
                                            <p className="text-sm font-semibold text-slate-500 text-center">Puxar dados do último teste de uma OP para evolução de aprendizado.</p>
                                        </button>
                                    </div>
                                </div>
                            ) : opMode === 'existing' ? (
                                <div className="animate-fade-in-up py-4">
                                    <div className="flex items-center gap-4 mb-8">
                                        <button onClick={() => { setOpMode(null); setSelectedExistingOp(''); }} className="w-12 h-12 bg-white border border-slate-200 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-indigo-600 transition shadow-sm">
                                            <ArrowLeftIcon className="w-5 h-5" />
                                        </button>
                                        <div>
                                            <h2 className="text-2xl md:text-3xl font-black text-slate-800">Continuar OP Existente</h2>
                                            <p className="text-slate-500 text-sm mt-1 font-medium">Selecione a Ordem de Produção para buscar os parâmetros do último teste.</p>
                                        </div>
                                    </div>

                                    <div className="max-w-xl mx-auto space-y-6">
                                        <div className="bg-slate-50 p-6 rounded-2xl border border-slate-100">
                                            <label className="block text-sm font-bold text-slate-600 mb-3 uppercase tracking-widest flex items-center gap-2">
                                                <span className="text-indigo-500">🔍</span> Selecione a Ordem de Produção (OP)
                                            </label>
                                            <select 
                                                value={selectedExistingOp}
                                                onChange={e => setSelectedExistingOp(e.target.value)}
                                                className="w-full p-4 border-2 border-slate-200 rounded-xl text-lg font-bold focus:border-indigo-500 focus:ring-0 transition shadow-sm appearance-none bg-white"
                                            >
                                                <option value="">-- Selecione uma OP Ativa --</option>
                                                {Array.from(new Set(entries.filter(e => e.productionOrderNumber).map(e => e.productionOrderNumber))).map(opNum => (
                                                    <option key={opNum} value={opNum}>OP: {opNum}</option>
                                                ))}
                                            </select>
                                        </div>

                                        {selectedExistingOp && (() => {
                                            const opEntries = entries.filter(e => e.productionOrderNumber === selectedExistingOp).sort((a,b) => new Date(b.date).getTime() - new Date(a.date).getTime());
                                            const lastEntry = opEntries[0];
                                            
                                            return (
                                                <div className="bg-white border-2 border-emerald-100 rounded-2xl p-6 shadow-sm animate-fade-in-up">
                                                    <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-4">
                                                        <h3 className="text-lg font-black text-emerald-800 flex items-center gap-2">
                                                            <span className="bg-emerald-100 text-emerald-600 w-8 h-8 rounded-lg flex items-center justify-center text-sm">📊</span> 
                                                            Último Teste: Lote {lastEntry.lote}
                                                        </h3>
                                                        <span className="text-[10px] font-bold uppercase tracking-widest bg-emerald-50 text-emerald-600 px-3 py-1 rounded-full border border-emerald-100/50">Dados Importados</span>
                                                    </div>

                                                    <div className="grid grid-cols-2 gap-6 mb-6">
                                                        <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
                                                            <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Bitola MP</span> 
                                                            <span className="font-black text-slate-800 text-lg">{lastEntry.bitola_mp} mm</span>
                                                        </div>
                                                        <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
                                                            <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Fornecedor</span> 
                                                            <span className="font-black text-slate-800 text-lg">{lastEntry.fornecedor}</span>
                                                        </div>
                                                        <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
                                                            <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Última Resistência</span> 
                                                            <span className="font-black text-slate-800 text-lg">{lastEntry.resistencia || '—'}</span>
                                                        </div>
                                                        <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
                                                            <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Última Relação</span> 
                                                            <span className="font-black text-slate-800 text-lg">{calcRelacao(Number(lastEntry.resistencia), Number(lastEntry.escoamento))?.toFixed(2) || '—'}</span>
                                                        </div>
                                                    </div>

                                                    {(lastEntry.actionTaken || lastEntry.actionResult) && (
                                                        <div className="bg-indigo-50 border border-indigo-100 rounded-xl p-5 mb-6 shadow-inner">
                                                            <div className="font-black text-indigo-900 mb-3 flex items-center gap-2">
                                                                <span>🧠</span> Aprendizado do Último Lote:
                                                            </div>
                                                            {lastEntry.actionResult && <div className="mb-2 text-sm"><span className="font-bold text-indigo-600 uppercase tracking-wide text-xs">Efeito Observado:</span> <span className="font-medium text-slate-700">{lastEntry.actionResult}</span></div>}
                                                            {lastEntry.actionTaken && <div className="text-sm"><span className="font-bold text-emerald-600 uppercase tracking-wide text-xs">Ajuste Realizado:</span> <span className="font-medium text-slate-700">{lastEntry.actionTaken}</span></div>}
                                                        </div>
                                                    )}

                                                    <button 
                                                        onClick={() => {
                                                            const newLoteNumber = !isNaN(Number(lastEntry.lote)) ? String(Number(lastEntry.lote) + 1) : '';
                                                            setForm({
                                                                ...initialForm,
                                                                lote: newLoteNumber,
                                                                fornecedor: lastEntry.fornecedor || '',
                                                                bitola_mp: lastEntry.bitola_mp || '',
                                                                bitola_saida_ideal: lastEntry.bitola_saida_ideal || '',
                                                                qtd_k7_ideal: lastEntry.qtd_k7_ideal || '',
                                                                k7_1_ideal: lastEntry.k7_1_ideal?.toString().replace('.',',') || '',
                                                                k7_2_ideal: lastEntry.k7_2_ideal?.toString().replace('.',',') || '',
                                                                k7_3_ideal: lastEntry.k7_3_ideal?.toString().replace('.',',') || '',
                                                                k7_4_ideal: lastEntry.k7_4_ideal?.toString().replace('.',',') || '',
                                                                k7_1_entrada: lastEntry.k7_1_entrada?.toString().replace('.',',') || '',
                                                                k7_1_saida: lastEntry.k7_1_saida?.toString().replace('.',',') || '',
                                                                k7_2_entrada: lastEntry.k7_2_entrada?.toString().replace('.',',') || '',
                                                                k7_2_saida: lastEntry.k7_2_saida?.toString().replace('.',',') || '',
                                                                k7_3_entrada: lastEntry.k7_3_entrada?.toString().replace('.',',') || '',
                                                                k7_3_saida: lastEntry.k7_3_saida?.toString().replace('.',',') || '',
                                                                k7_4_entrada: lastEntry.k7_4_entrada?.toString().replace('.',',') || '',
                                                                k7_4_saida: lastEntry.k7_4_saida?.toString().replace('.',',') || '',
                                                                productionOrderId: selectedExistingOp,
                                                                productionOrderNumber: selectedExistingOp,
                                                                setupProfile: lastEntry.setupProfile || 'descrescente'
                                                            });
                                                            setSelectedExistingOp('');
                                                            
                                                            if (lastEntry.actionTaken || lastEntry.actionResult) {
                                                                setAiDiagnosisMsg(`⚠️ MODO DE APRENDIZADO DE SETUP ATIVADO\n\nNo último lote (${lastEntry.lote}), você reportou que o efeito foi "${lastEntry.actionResult}" após ajustar "${lastEntry.actionTaken}".\n\nO que você fará diferente neste novo lote para melhorar os resultados?\nContinue para registrar as novas reduções (K7) feitas no Setup Real.`);
                                                            } else {
                                                                setAiDiagnosisMsg(`ℹ️ Os parâmetros de Setup Ideal e as medidas reais dos laminadores (K7) do último lote (${lastEntry.lote}) foram importados com sucesso.\n\nAltere APENAS as medidas dos discos K7 que você precisou ajustar neste novo teste.`);
                                                            }
                                                            setStep(2);
                                                        }}
                                                        className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-4 rounded-xl transition shadow-lg shadow-emerald-200 flex items-center justify-center gap-2 active:scale-95"
                                                    >
                                                        Continuar (Puxar Parâmetros e Avançar) <ArrowLeftIcon className="w-4 h-4 rotate-180" />
                                                    </button>
                                                </div>
                                            );
                                        })()}
                                    </div>
                                </div>
                            ) : (
                                <div className="animate-fade-in-up">
                                    <div className="flex items-center gap-4 mb-6">
                                        <button onClick={() => setOpMode(null)} className="w-10 h-10 bg-slate-100 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-200 transition">
                                            <ArrowLeftIcon className="w-4 h-4" />
                                        </button>
                                        <h2 className="text-3xl font-black text-slate-800 flex items-center gap-2">
                                            <span className="bg-indigo-100 text-indigo-600 w-8 h-8 rounded-lg flex items-center justify-center text-sm">1</span> Identificação & Setup Ideal
                                        </h2>
                                    </div>
                                    <p className="text-slate-500 text-lg mb-8 md:ml-14 font-medium">Qual a bitola da matéria prima e seu fornecedor para essa nova OP?</p>

                            <div className="space-y-6">
                                <div>
                                    <label className="block text-sm font-bold text-slate-600 mb-2 uppercase tracking-wide">Lote / Identificador *</label>
                                    <input autoFocus type="text" value={form.lote} onChange={e => setForm({ ...form, lote: e.target.value })} className="w-full p-4 border-2 border-slate-200 rounded-xl text-xl font-bold focus:border-indigo-500 focus:ring-0 transition" placeholder="Ex: 7555" />
                                </div>
                                <div>
                                    <label className="block text-sm font-bold text-slate-600 mb-2 uppercase tracking-wide">Fornecedor (SAE)</label>
                                    <input
                                        type="text"
                                        list="fornecedores-lista"
                                        value={form.fornecedor}
                                        onChange={e => setForm({ ...form, fornecedor: e.target.value })}
                                        className="w-full p-4 border-2 border-slate-200 rounded-xl text-xl font-bold focus:border-indigo-500 focus:ring-0 transition bg-white"
                                        placeholder="Selecione ou digite um novo fornecedor..."
                                    />
                                    <datalist id="fornecedores-lista">
                                        {comboFornecedores.map(f => <option key={f} value={f} />)}
                                    </datalist>
                                </div>
                                <div>
                                    <label className="block text-sm font-bold text-slate-600 mb-2 uppercase tracking-wide">Bitola MP (Matéria Prima)</label>
                                    <div className="flex flex-wrap gap-4">
                                        {dbBitolas.map(b => (
                                            <button key={b} type="button" onClick={() => setForm({ ...form, bitola_mp: b })} className={`flex-1 min-w-[100px] py-4 text-xl font-bold rounded-xl border-2 transition ${form.bitola_mp === b ? 'border-indigo-600 bg-indigo-50 text-indigo-700' : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'}`}>
                                                {b} mm
                                            </button>
                                        ))}
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-sm font-bold text-slate-600 mb-2 uppercase tracking-wide">Ordem de Produção / OP (Opcional)</label>
                                    <input 
                                        type="text" 
                                        value={form.productionOrderNumber} 
                                        onChange={e => setForm({ ...form, productionOrderNumber: e.target.value, productionOrderId: e.target.value })} 
                                        className="w-full p-4 border-2 border-slate-200 rounded-xl text-lg font-bold focus:border-indigo-500 focus:ring-0 transition" 
                                        placeholder="Ex: 10542" 
                                    />
                                    <p className="text-xs text-slate-400 mt-1">Digite o número da OP para vincular e criar um histórico de aprendizado da máquina.</p>
                                </div>
                                <div className="grid grid-cols-2 gap-6 pt-4 border-t-2 border-slate-100">
                                    <div>
                                        <label className="block text-sm font-bold text-slate-600 mb-2 uppercase tracking-wide">Bitola de Saída Esperada (ex: CA60)</label>
                                        <input type="text" value={form.bitola_saida_ideal} onChange={e => setForm({ ...form, bitola_saida_ideal: e.target.value })} className="w-full p-4 border-2 border-slate-200 rounded-xl text-xl font-bold focus:border-indigo-500 focus:ring-0 transition" placeholder="Ex: 3,40" />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-bold text-slate-600 mb-2 uppercase tracking-wide">Qtd. de Laminadores (K7)</label>
                                        <div className="flex gap-2">
                                            <select value={form.qtd_k7_ideal} onChange={e => setForm({ ...form, qtd_k7_ideal: e.target.value })} className="flex-1 p-4 border-2 border-slate-200 rounded-xl text-xl font-bold focus:border-indigo-500 focus:ring-0 transition bg-white">
                                                <option value="">Selecione...</option>
                                                <option value="1">1 K7</option>
                                                <option value="2">2 K7s</option>
                                                <option value="3">3 K7s</option>
                                                <option value="4">4 K7s</option>
                                            </select>
                                        </div>
                                    </div>
                                </div>
                                <div className="bg-slate-50 p-6 rounded-2xl border-2 border-slate-100 mt-4 animate-fade-in-up">
                                    <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-4 border-b border-slate-200 pb-4">
                                        <label className="block text-sm font-black text-slate-700 uppercase tracking-widest">
                                            Setup Ideal (Cálculo IA)
                                        </label>
                                        <div className="flex items-center gap-4">
                                            <div className="flex items-center gap-2 bg-white p-1 rounded-xl border border-slate-200 shadow-sm">
                                                <button
                                                    type="button"
                                                    onClick={() => setForm({ ...form, setupProfile: 'descrescente' })}
                                                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${form.setupProfile === 'descrescente' ? 'bg-indigo-600 text-white shadow-md' : 'text-slate-500 hover:bg-slate-100'}`}
                                                >
                                                    Descrescente (Rampa)
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setForm({ ...form, setupProfile: 'linear' })}
                                                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${form.setupProfile === 'linear' ? 'bg-indigo-600 text-white shadow-md' : 'text-slate-500 hover:bg-slate-100'}`}
                                                >
                                                    Linear (Constante)
                                                </button>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={handleAISuggestion}
                                                className="bg-indigo-100 hover:bg-indigo-200 text-indigo-700 font-bold px-4 py-2 rounded-xl transition flex items-center gap-2 border-2 border-indigo-200 shadow-sm"
                                                title="Calcular/Sugerir baseado no perfil"
                                            >
                                                <span className="text-xl">💡</span>
                                                <span className="text-xs uppercase tracking-widest mt-0.5">Calcular IA</span>
                                            </button>
                                        </div>
                                    </div>
                                    
                                    {form.qtd_k7_ideal ? (
                                        <>
                                            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                                                {Array.from({ length: parseInt(form.qtd_k7_ideal) || 0 }).map((_, i) => (
                                                    <div key={i}>
                                                        <label className="block text-xs font-bold text-slate-500 mb-1">Média K7-{i + 1}</label>
                                                        <input type="text" inputMode="decimal" value={(form as any)[`k7_${i + 1}_ideal`]} onChange={e => setForm({ ...form, [`k7_${i + 1}_ideal`]: e.target.value })} className="w-full p-3 border-2 border-slate-200 rounded-xl text-center font-bold focus:border-indigo-500 transition" placeholder="mm" />
                                                    </div>
                                                ))}
                                            </div>
                                            <div className="mt-6 bg-white border border-slate-200 rounded-xl p-4 shadow-sm" style={{ height: 250 }}>
                                                <canvas ref={idealSetupChartRef} className="w-full h-full" style={{ width: '100%', height: '100%' }}></canvas>
                                            </div>
                                        </>
                                    ) : (
                                        <p className="text-sm text-slate-400 italic text-center py-2">Preencha a bitola de saída e quantidade de K7 para calcular o setup ideal.</p>
                                    )}
                                </div>

                                {aiDiagnosisMsg && (
                                    <div className="bg-emerald-50 border-2 border-emerald-200 p-6 rounded-2xl mt-6 animate-fade-in-up">
                                        <h4 className="font-black text-emerald-800 flex items-center gap-2 mb-3">
                                            <span className="text-xl">🤖</span>
                                            DIAGNÓSTICO METALÚRGICO DA IA
                                        </h4>
                                        <div className="text-emerald-900 font-medium text-sm leading-relaxed whitespace-pre-line">
                                            {aiDiagnosisMsg}
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div className="mt-12 flex justify-end">
                                <button disabled={!canGoToStep2} onClick={() => { setStep(2); setAiDiagnosisMsg(''); }} className="bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-bold py-4 px-10 rounded-xl text-lg transition shadow-lg shadow-indigo-200">
                                    Avançar
                                </button>
                            </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* STEP 2 */}
                    {step === 2 && (
                        <div>
                            <h2 className="text-3xl font-black text-slate-800 mb-2">2º Passo: Setup (Laminador)</h2>
                            <p className="text-slate-500 text-lg mb-8">Quais os valores de entrada e saída dos Cassetes (K7)?</p>

                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
                                {[1, 2, 3, 4].map(i => (
                                    <div key={i} className="bg-slate-50 p-4 rounded-2xl border-2 border-slate-100">
                                        <div className="text-center font-black text-slate-700 mb-4">{i}º K7</div>
                                        <div className="space-y-3">
                                            <div>
                                                <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-widest mb-1">Entrada</label>
                                                <input type="text" inputMode="decimal" value={(form as any)[`k7_${i}_entrada`]} onChange={e => setForm({ ...form, [`k7_${i}_entrada`]: e.target.value })} className="w-full p-3 border-2 border-slate-200 rounded-xl text-center font-bold focus:border-indigo-500 focus:ring-0 transition" placeholder="—" />
                                            </div>
                                            <div>
                                                <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-widest mb-1">Saída</label>
                                                <input type="text" inputMode="decimal" value={(form as any)[`k7_${i}_saida`]} onChange={e => setForm({ ...form, [`k7_${i}_saida`]: e.target.value })} className="w-full p-3 border-2 border-slate-200 rounded-xl text-center font-bold focus:border-indigo-500 focus:ring-0 transition" placeholder="—" />
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-2 gap-2 mt-4">
                                            {formK7Medias[i - 1] !== null && (
                                                <div className="bg-indigo-100 rounded-xl py-2 px-1 text-center border border-indigo-200 relative group">
                                                    <span className="text-[10px] uppercase font-black tracking-widest text-indigo-500 block">Média Real</span>
                                                    <span className="text-lg font-black text-indigo-700">{formK7Medias[i - 1]!.toFixed(2)}</span>

                                                    {/* Desvio do ideal */}
                                                    {(form as any)[`k7_${i}_ideal`] && (
                                                        <div className={`mt-1 text-[10px] font-bold ${Math.abs(formK7Medias[i - 1]! - parseLocalNum((form as any)[`k7_${i}_ideal`])!) <= 0.05 ? 'text-emerald-600' : 'text-red-500'}`}>
                                                            Ideal: {Number((form as any)[`k7_${i}_ideal`].replace(',', '.')).toFixed(2)}
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                            {formK7Reducoes[i - 1] !== null && (
                                                <div className="bg-emerald-100 rounded-xl py-2 px-1 text-center border border-emerald-200">
                                                    <span className="text-[10px] uppercase font-black tracking-widest text-emerald-600 block">% Redução</span>
                                                    <span className="text-lg font-black text-emerald-700">{formK7Reducoes[i - 1]!.toFixed(1)}%</span>
                                                    <span className="text-[8px] text-emerald-500 block font-bold">{i === 1 ? `vs MP ${form.bitola_mp}` : `vs K7-${i - 1}`}</span>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>

                            {/* Live Reduction Flow Chart */}
                            <div className="bg-white rounded-2xl border-2 border-slate-100 p-4 shadow-sm mb-6">
                                <div className="relative w-full" style={{ height: 320 }}>
                                    <canvas ref={step2FlowChartRef} className="w-full h-full" style={{ width: '100%', height: '100%' }} />
                                </div>
                            </div>

                            <div className="w-1/3 mb-4">
                                <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-widest mb-1">Velocidade (Opcional)</label>
                                <input type="text" inputMode="decimal" value={form.velocidade} onChange={e => setForm({ ...form, velocidade: e.target.value })} className="w-full p-4 border-2 border-slate-200 rounded-xl font-bold focus:border-indigo-500 focus:ring-0 transition" placeholder="m/min" />
                            </div>

                            <div className="mt-12 flex justify-between">
                                <button onClick={() => setStep(1)} className="bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold py-4 px-8 rounded-xl transition">Voltar</button>
                                <button onClick={() => setStep(3)} className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-4 px-10 rounded-xl text-lg transition shadow-lg shadow-indigo-200">Avançar para Ensaios</button>
                            </div>
                        </div>
                    )}

                    {/* STEP 3 */}
                    {step === 3 && (
                        <div>
                            <h2 className="text-3xl font-black text-slate-800 mb-2">3º Passo: Ensaios Físicos</h2>
                            <p className="text-slate-500 text-lg mb-8">Insira os resultados de laboratório (massa, comprimento e resistência).</p>

                            <div className="bg-amber-50/50 rounded-2xl p-6 border-2 border-amber-100 mb-6">
                                <h3 className="uppercase text-xs font-black tracking-widest text-amber-600 mb-4">Massa & Comprimento</h3>
                                <div className="grid grid-cols-2 md:grid-cols-3 gap-6">
                                    <div>
                                        <label className="block text-sm font-bold text-slate-600 mb-2">Comprimento (mm)</label>
                                        <input type="text" inputMode="decimal" value={form.comprimento} onChange={e => setForm({ ...form, comprimento: e.target.value })} className="w-full p-4 text-center border-2 border-slate-200 rounded-xl text-xl font-bold focus:border-amber-500 focus:ring-0 transition" placeholder="199" />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-bold text-slate-600 mb-2">Massa (g)</label>
                                        <input type="text" inputMode="decimal" value={form.massa} onChange={e => setForm({ ...form, massa: e.target.value })} className="w-full p-4 text-center border-2 border-slate-200 rounded-xl text-xl font-bold focus:border-amber-500 focus:ring-0 transition" placeholder="14,101" />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-black text-amber-600 mb-2">⚡ Bitola Final</label>
                                        <div className="w-full h-[64px] bg-white border-2 border-amber-300 rounded-xl flex items-center justify-center shadow-inner">
                                            <span className="text-2xl font-black text-amber-800">{formBitola !== null ? `${formBitola.toFixed(2)} mm` : '—'}</span>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div className="bg-indigo-50/50 rounded-2xl p-6 border-2 border-indigo-100">
                                <h3 className="uppercase text-xs font-black tracking-widest text-indigo-600 mb-4">Tração</h3>
                                <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
                                    <div>
                                        <label className="block text-sm font-bold text-slate-600 mb-2">Escoamento</label>
                                        <input type="text" inputMode="decimal" value={form.escoamento} onChange={e => setForm({ ...form, escoamento: e.target.value })} className="w-full p-4 text-center border-2 border-slate-200 rounded-xl text-xl font-bold focus:border-indigo-500 focus:ring-0 transition" placeholder="MPa" />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-bold text-emerald-600 mb-2">Resistência *</label>
                                        <input autoFocus type="text" inputMode="decimal" value={form.resistencia} onChange={e => setForm({ ...form, resistencia: e.target.value })} className="w-full p-4 text-center border-2 border-emerald-200 bg-white rounded-xl text-xl font-bold focus:border-emerald-500 focus:ring-0 transition shadow-inner" placeholder="MPa" />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-bold text-slate-600 mb-2">Alongamento</label>
                                        <input type="text" inputMode="decimal" value={form.alongamento} onChange={e => setForm({ ...form, alongamento: e.target.value })} className="w-full p-4 text-center border-2 border-slate-200 rounded-xl text-xl font-bold focus:border-indigo-500 focus:ring-0 transition" placeholder="%" />
                                    </div>
                                    <div>
                                        <label className="block text-sm font-black text-indigo-600 mb-2">⚡ Relação (R/E)</label>
                                        <div className="w-full h-[64px] bg-white border-2 border-indigo-300 rounded-xl flex items-center justify-center shadow-inner">
                                            <span className={`text-2xl font-black transition-colors ${formRelacao === null ? 'text-slate-300' : 'text-indigo-800'}`}>
                                                {formRelacao !== null ? formRelacao.toFixed(4) : '—'}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div className="mt-12 flex justify-between">
                                <button onClick={() => setStep(2)} className="bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold py-4 px-8 rounded-xl transition">Voltar</button>
                                <button onClick={() => setStep(4)} className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-4 px-10 rounded-xl text-lg transition flex items-center gap-2 shadow-lg shadow-indigo-200">
                                    <DocumentReportIcon className="w-5 h-5" /> Gerar Relatório Final
                                </button>
                            </div>
                        </div>
                    )}

                    {/* STEP 4 - RELATÓRIO E SALVAR */}
                    {step === 4 && (
                        <div className="animate-fade-in">
                            <h2 className="text-3xl font-black text-slate-800 mb-2 flex items-center gap-3">
                                <CheckCircleIcon className="w-8 h-8 text-emerald-500" /> Relatório da Análise
                            </h2>
                            <p className="text-slate-500 text-lg mb-8">Revise os dados calculados e os gráficos antes de salvar definitivamente.</p>

                            <div className="bg-slate-50 rounded-2xl p-6 border-2 border-slate-200 mb-6 flex justify-between items-center">
                                <div>
                                    <p className="text-xs uppercase font-black text-slate-400">Lote Oficial</p>
                                    <p className="text-2xl font-black text-slate-800">{form.lote}</p>
                                </div>
                                <div className="text-right">
                                    <p className="text-xs uppercase font-black text-slate-400">MP / Fornecedor</p>
                                    <p className="text-lg font-bold text-slate-600">{form.bitola_mp}mm / {form.fornecedor}</p>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-8">
                                {[
                                    { label: 'Escoamento', val: form.escoamento, min: 600, limit: 'Mín: 600' },
                                    { label: 'Resistência', val: form.resistencia, min: 660, limit: 'Mín: 660' },
                                    { label: 'Alongamento', val: form.alongamento, min: 5, limit: 'Mín: 5%' },
                                    { label: 'Relação Auto', val: formRelacao, min: 1.05, limit: 'Mín: 1.05' }
                                ].map((item, idx) => {
                                    const st = checkAnalysisValue(item.val, item.min);
                                    return (
                                        <div key={idx} className={`${st.bg} border ${st.color.replace('text', 'border')} border-opacity-30 rounded-xl p-4 flex flex-col justify-between`}>
                                            <p className={`text-[10px] font-black uppercase tracking-widest mb-1 ${st.color} opacity-80`}>{item.label}</p>
                                            <div className="flex items-center gap-2">
                                                <p className={`text-2xl lg:text-3xl font-black ${st.color}`}>
                                                    {item.val !== null && item.val !== '' ? Number(item.val).toFixed(2) : '--'}
                                                </p>
                                                <span className={`text-lg ${st.color}`}>{st.icon}</span>
                                            </div>
                                            <p className="text-[10px] text-slate-500 mt-1 font-medium bg-white/50 px-2 py-0.5 rounded-md inline-block self-start">{item.limit}</p>
                                        </div>
                                    )
                                })}
                                <div className="bg-slate-100 border border-slate-200 rounded-xl p-4 flex flex-col justify-between">
                                    <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1">Bitola Final Auto</p>
                                    <p className="text-2xl lg:text-3xl font-black text-slate-700">{formBitola !== null ? formBitola.toFixed(2) : '--'}<span className="text-sm">mm</span></p>
                                    <p className="text-[10px] text-slate-400 mt-1 font-medium">Massa: {form.massa} / L: {form.comprimento}</p>
                                </div>
                            </div>

                            <div className="bg-white border rounded-xl p-4 shadow-sm mb-8">
                                <div className="relative w-full h-48 mb-6">
                                    <canvas ref={summaryChartRef}></canvas>
                                </div>
                                <div className="grid grid-cols-4 gap-4 mt-6 border-t border-slate-100 pt-6">
                                    {[1, 2, 3, 4].map(i => {
                                        const refLabel = i === 1 ? `MP ${form.bitola_mp}mm → K7-${i}` : `K7-${i - 1} → K7-${i}`;
                                        return (
                                            <div key={i} className="bg-emerald-50 border border-emerald-100 rounded-xl p-3 text-center">
                                                <p className="text-[10px] font-bold text-emerald-600 uppercase tracking-widest mb-1">% Redução K7-{i}</p>
                                                <p className="text-xl font-black text-emerald-700">{formK7Reducoes[i - 1] !== null ? `${formK7Reducoes[i - 1]!.toFixed(1)}%` : '--'}</p>
                                                <p className="text-[9px] text-emerald-500 mt-1 font-medium">{refLabel}</p>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            <div className="bg-indigo-50 border border-indigo-100 rounded-2xl p-6 mb-8">
                                <h3 className="font-black text-indigo-800 uppercase tracking-widest text-xs mb-4">Registro de Aprendizado (Opcional)</h3>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div>
                                        <label className="block text-sm font-bold text-indigo-700 mb-2">Ajuste Realizado (O que foi feito?)</label>
                                        <textarea 
                                            value={form.actionTaken}
                                            onChange={e => setForm({...form, actionTaken: e.target.value})}
                                            className="w-full p-3 border border-indigo-200 rounded-xl text-sm focus:border-indigo-500 focus:ring-0"
                                            rows={3}
                                            placeholder="Ex: Apertei o K7-2 em 0.10mm para tentar melhorar a relação."
                                        ></textarea>
                                    </div>
                                    <div>
                                        <label className="block text-sm font-bold text-indigo-700 mb-2">Resultado Esperado/Observado (Efeito)</label>
                                        <textarea 
                                            value={form.actionResult}
                                            onChange={e => setForm({...form, actionResult: e.target.value})}
                                            className="w-full p-3 border border-indigo-200 rounded-xl text-sm focus:border-indigo-500 focus:ring-0"
                                            rows={3}
                                            placeholder="Ex: A relação subiu para 1.08, mas o escoamento ainda está no limite."
                                        ></textarea>
                                    </div>
                                </div>
                            </div>

                            <div className="mt-12 flex justify-between pt-6 border-t border-slate-100">
                                <button onClick={() => setStep(3)} className="bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold py-4 px-8 rounded-xl transition">Revisar Dados</button>
                                <button onClick={handleSave} className="bg-emerald-500 hover:bg-emerald-600 text-white font-bold py-4 px-10 rounded-xl text-lg transition shadow-lg shadow-emerald-200 flex items-center gap-2">
                                    <SaveIcon className="h-5 w-5" /> Salvar e Finalizar
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </div >
        );
    }

    /* =============== RENDER: MAIN LIST (STEP 5) =============== */
    if (step === 5) {
        return (
            <div className="max-w-[1920px] mx-auto space-y-6 animate-fade-in-up">
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                    <div className="flex items-center gap-4">
                        <button onClick={() => setStep(0)} className="w-12 h-12 bg-white rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-indigo-600 transition shadow-sm border border-slate-200">
                            <ArrowLeftIcon className="w-5 h-5" />
                        </button>
                        <div>
                            <h1 className="text-2xl md:text-3xl font-black text-slate-800 tracking-tight flex items-center gap-3">
                                <div className="w-10 h-10 bg-indigo-100 rounded-xl flex items-center justify-center">🔬</div>
                                Histórico de Laboratório
                            </h1>
                            <p className="text-slate-500 text-sm mt-1">Histórico de setup de laminadores e ensaios de tração</p>
                        </div>
                    </div>
                    <button
                        onClick={() => setStep(1)}
                        className="bg-indigo-600 text-white hover:bg-indigo-700 font-bold py-3 px-6 rounded-xl transition-all active:scale-95 flex items-center gap-2 shadow-lg shadow-indigo-200"
                    >
                        <PlusIcon className="h-5 w-5" /> Iniciar Nova Análise
                    </button>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    {[
                        { label: 'Análises de Lote', value: entries.length, color: 'indigo' },
                        {
                            label: 'Média Relação',
                            value: entries.filter(e => calcRelacao(Number(e.resistencia), Number(e.escoamento))).length > 0
                                ? (entries.reduce((s, e) => s + (calcRelacao(Number(e.resistencia), Number(e.escoamento)) || 0), 0) /
                                    entries.filter(e => calcRelacao(Number(e.resistencia), Number(e.escoamento))).length).toFixed(3)
                                : '—',
                            color: 'blue'
                        },
                        {
                            label: 'Média Bitola MP 5.5',
                            value: entries.filter(e => (e.massa || Number(e.massa) > 0) && e.bitola_mp === '5.5').length > 0
                                ? (entries.reduce((s, e) => s + (calcBitola(Number(e.massa), Number(e.comprimento)) || 0), 0) /
                                    entries.filter(e => (e.massa || Number(e.massa) > 0) && e.bitola_mp === '5.5').length).toFixed(2)
                                : '—',
                            color: 'emerald'
                        },
                        {
                            label: 'Média Bitola MP 6.5',
                            value: entries.filter(e => (e.massa || Number(e.massa) > 0) && e.bitola_mp === '6.5').length > 0
                                ? (entries.reduce((s, e) => s + (calcBitola(Number(e.massa), Number(e.comprimento)) || 0), 0) /
                                    entries.filter(e => (e.massa || Number(e.massa) > 0) && e.bitola_mp === '6.5').length).toFixed(2)
                                : '—',
                            color: 'amber'
                        },
                    ].map((stat, i) => (
                        <div key={i} className="bg-white rounded-2xl p-4 shadow-sm border border-slate-50">
                            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">{stat.label}</p>
                            <p className={`text-2xl font-black text-${stat.color}-600 tracking-tighter`}>{stat.value}</p>
                        </div>
                    ))}
                </div>

                <div className="flex flex-col md:flex-row items-center gap-4">
                    <div className="relative flex-1 max-w-md w-full">
                        <SearchIcon className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input type="text" placeholder="Buscar lote ou OP..." value={searchTerm} onChange={e => setSearchTerm(e.target.value)} className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:border-indigo-500 focus:ring-0 shadow-sm font-medium" />
                    </div>
                    
                    <div className="flex-1 w-full md:max-w-xs relative">
                        <FilterIcon className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 z-10" />
                        <select 
                            value={opFilter} 
                            onChange={e => setOpFilter(e.target.value)}
                            className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:border-indigo-500 focus:ring-0 shadow-sm appearance-none font-semibold text-slate-600"
                        >
                            <option value="">Todas as Produções (OP)</option>
                            {Array.from(new Set(entries.filter(e => e.productionOrderNumber).map(e => e.productionOrderNumber))).map(opNum => (
                                <option key={opNum} value={opNum}>OP: {opNum}</option>
                            ))}
                        </select>
                    </div>
                </div>

                {/* HISTÓRICO AGRUPADO POR ORDEM DE PRODUÇÃO (OP) */}
                <div className="space-y-8">
                    {groupedEntries.sortedOps.length === 0 && groupedEntries.isolated.length === 0 && (
                        <div className="bg-white border border-slate-100 rounded-2xl p-12 text-center text-slate-400 shadow-sm">
                            <span className="text-4xl block mb-3">🔍</span>
                            <p className="font-bold text-slate-500">Nenhuma análise encontrada com os filtros aplicados.</p>
                            <p className="text-xs text-slate-400 mt-1">Experimente limpar a busca ou selecionar outra OP.</p>
                        </div>
                    )}

                    {groupedEntries.sortedOps.map(([opNum, list]) => {
                        const latestDate = new Date(list[list.length - 1].date).toLocaleDateString('pt-BR');
                        return (
                            <div key={opNum} className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden animate-fade-in-up">
                                <div className="bg-slate-50 px-6 py-4 border-b border-slate-100 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                                    <div className="flex items-center gap-3">
                                        <div className="w-10 h-10 bg-indigo-600 rounded-xl flex items-center justify-center text-white font-bold text-lg">
                                            ⚙️
                                        </div>
                                        <div>
                                            <div className="flex items-center gap-2">
                                                <h3 className="text-lg font-black text-slate-800">Ordem de Produção: {opNum}</h3>
                                                <span className="bg-indigo-100 text-indigo-700 text-xs font-bold px-2.5 py-0.5 rounded-full">
                                                    {list.length} {list.length === 1 ? 'teste' : 'testes'}
                                                </span>
                                            </div>
                                            <p className="text-xs text-slate-500 mt-0.5 font-medium">Última alteração: {latestDate}</p>
                                        </div>
                                    </div>
                                    <div className="text-right">
                                        <span className="text-[10px] font-black uppercase tracking-widest text-indigo-600 bg-indigo-50 border border-indigo-100/60 px-2.5 py-1 rounded-md">
                                            Evolução da Produção
                                        </span>
                                    </div>
                                </div>
                                <div className="p-2 md:p-4">
                                    {renderAnalysisTable(list)}
                                </div>
                            </div>
                        );
                    })}

                    {groupedEntries.isolated.length > 0 && (
                        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden animate-fade-in-up">
                            <div className="bg-slate-50 px-6 py-4 border-b border-slate-100 flex justify-between items-center">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 bg-amber-500 rounded-xl flex items-center justify-center text-white font-bold text-lg">
                                        🔬
                                    </div>
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <h3 className="text-lg font-black text-slate-800">Testes Avulsos / Sem Vínculo</h3>
                                            <span className="bg-amber-100 text-amber-800 text-xs font-bold px-2.5 py-0.5 rounded-full">
                                                {groupedEntries.isolated.length} {groupedEntries.isolated.length === 1 ? 'teste' : 'testes'}
                                            </span>
                                        </div>
                                        <p className="text-xs text-slate-500 mt-0.5 font-medium">Análises de laboratório rápidas ou sem OP vinculada</p>
                                    </div>
                                </div>
                            </div>
                            <div className="p-2 md:p-4">
                                {renderAnalysisTable(groupedEntries.isolated)}
                            </div>
                        </div>
                    )}
                </div>
                {printingEntry && <LabReportModal reportData={printingEntry} onClose={() => setPrintingEntry(null)} />}
            </div>
        );
    }

    /* =============== RENDER: HOME MENU (STEP 0) =============== */
    if (labMode === 'kanban') {
        return (
            <div className="max-w-[1600px] mx-auto px-3 sm:px-6 py-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-2 rounded-2xl border border-slate-200 shadow-xs">
                    <div className="flex items-center gap-1.5">
                        <button
                            onClick={() => setLabMode('kanban')}
                            className="px-4 py-2 rounded-xl text-xs sm:text-sm font-extrabold bg-[#0F3F5C] text-white shadow-xs cursor-pointer"
                        >
                            📋 Kanban de Ensaios (OP → Lab → QLP)
                        </button>
                        <button
                            onClick={() => { setLabMode('setup'); setStep(0); }}
                            className="px-4 py-2 rounded-xl text-xs sm:text-sm font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                        >
                            ⚙️ Setup K7 & Análises Físicas
                        </button>
                    </div>
                </div>
                <LabKanbanBoard currentUser={currentUser} />
            </div>
        );
    }

    return (
        <div className="max-w-4xl mx-auto py-8 flex flex-col items-center justify-center min-h-[70vh] animate-fade-in-up">
            <div className="w-full flex justify-start mb-6">
                <button
                    onClick={() => setLabMode('kanban')}
                    className="px-4 py-2 rounded-xl text-xs sm:text-sm font-extrabold bg-[#0F3F5C] hover:bg-[#1a557a] text-white shadow-xs flex items-center gap-2 cursor-pointer transition"
                >
                    ← Voltar ao Kanban de Ensaios (OP → Lab → QLP)
                </button>
            </div>
            <div className="w-24 h-24 bg-indigo-50 rounded-3xl flex items-center justify-center mb-6 shadow-inner border-4 border-white">
                <span className="text-5xl">🔬</span>
            </div>
            <h1 className="text-3xl md:text-5xl font-black text-slate-800 tracking-tight text-center mb-4">
                Laboratório & Qualidade
            </h1>
            <p className="text-slate-500 text-lg text-center mb-16 max-w-lg font-medium">
                Escolha uma ação abaixo para gerenciar os setups e análises físicas.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8 w-full">
                <button
                    onClick={() => setStep(1)}
                    className="group bg-white hover:bg-indigo-50 border-2 border-indigo-100 hover:border-indigo-500 rounded-[2rem] p-10 transition-all flex flex-col items-center text-center shadow-sm hover:shadow-xl hover:shadow-indigo-100 relative overflow-hidden"
                >
                    <div className="absolute -top-10 -right-10 w-40 h-40 bg-indigo-50 rounded-full blur-3xl opacity-50 group-hover:bg-indigo-200 transition-colors pointer-events-none"></div>
                    <div className="w-20 h-20 bg-indigo-600 rounded-2xl flex items-center justify-center text-white mb-6 group-hover:scale-110 transition-transform shadow-lg shadow-indigo-200 relative z-10">
                        <PlusIcon className="w-10 h-10" />
                    </div>
                    <h3 className="text-2xl font-black text-slate-800 mb-3 group-hover:text-indigo-700 relative z-10 transition-colors">Nova Análise</h3>
                    <p className="text-sm font-semibold text-slate-500 relative z-10">Inserir parâmetros, calcular médias e validar tolerâncias</p>
                </button>

                <button
                    onClick={() => setStep(5)}
                    className="group bg-white hover:bg-emerald-50 border-2 border-emerald-100 hover:border-emerald-500 rounded-[2rem] p-10 transition-all flex flex-col items-center text-center shadow-sm hover:shadow-xl hover:shadow-emerald-100 relative overflow-hidden"
                >
                    <div className="absolute -top-10 -right-10 w-40 h-40 bg-emerald-50 rounded-full blur-3xl opacity-50 group-hover:bg-emerald-200 transition-colors pointer-events-none"></div>
                    <div className="w-20 h-20 bg-emerald-500 rounded-2xl flex items-center justify-center text-white mb-6 group-hover:scale-110 transition-transform shadow-lg shadow-emerald-200 relative z-10">
                        <DocumentReportIcon className="w-10 h-10" />
                    </div>
                    <h3 className="text-2xl font-black text-slate-800 mb-3 group-hover:text-emerald-700 relative z-10 transition-colors">Análises Feitas</h3>
                    <p className="text-sm font-semibold text-slate-500 relative z-10">Consultar histórico, imprimir relatórios em PDF e excluir registros</p>
                </button>
            </div>
        </div>
    );
};

export default Laboratory;
