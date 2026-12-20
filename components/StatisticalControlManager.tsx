import React, { useState, useEffect, useMemo } from 'react';
import type { Page, User } from '../types';
import {
    QlpState,
    QlpSample,
    QlpGaugeSpec,
    QlpStatus,
    QlpMetricResult,
    DEFAULT_QLP_STATE,
    loadQlpState,
    saveQlpState,
    evaluateSample,
    computeGaugeSummaries,
    getAbntFactorK,
    dateToQuarter,
    formatQuarterLabel,
    getCurrentQuarter,
    parsePtNumber,
    resolveGaugeCode,
    parseFlexibleDate,
    formatDateBR,
    formatNumBR,
} from '../services/statisticalControlService';
import { syncAllLabTestsToQlp } from '../services/labKanbanService';
import {
    PlusIcon,
    SearchIcon,
    TrashIcon,
    PrinterIcon,
    PencilIcon,
    XIcon,
    CheckCircleIcon,
    ExclamationIcon,
    ChartBarIcon,
} from './icons';

interface StatisticalControlManagerProps {
    setPage: (page: Page) => void;
    currentUser: User | null;
}

type ActiveTab = 'qlp' | 'samples' | 'nc' | 'report' | 'settings';

const StatusPill: React.FC<{ status: QlpStatus; large?: boolean }> = ({ status, large }) => {
    const base = large ? 'px-3 py-1 text-xs' : 'px-2 py-0.5 text-[11px]';
    if (status === 'C') {
        return (
            <span className={`inline-flex items-center font-extrabold rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 ${base}`}>
                CONFORME
            </span>
        );
    }
    if (status === 'NC') {
        return (
            <span className={`inline-flex items-center font-extrabold rounded-full bg-red-100 text-red-800 border border-red-300 ${base}`}>
                NC
            </span>
        );
    }
    return (
        <span className={`inline-flex items-center font-bold rounded-full bg-slate-100 text-slate-600 border border-slate-300 ${base}`}>
            NA (&lt;30)
        </span>
    );
};

const StatisticalControlManager: React.FC<StatisticalControlManagerProps> = ({ currentUser }) => {
    const [state, setState] = useState<QlpState>(DEFAULT_QLP_STATE);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [activeTab, setActiveTab] = useState<ActiveTab>('qlp');

    // Period filter
    const [selectedQuarter, setSelectedQuarter] = useState<string>(getCurrentQuarter());

    // Samples tab filters
    const [sampleGaugeFilter, setSampleGaugeFilter] = useState<string>('ALL');
    const [sampleStatusFilter, setSampleStatusFilter] = useState<'ALL' | 'APPROVED' | 'REJECTED'>('ALL');
    const [sampleSearch, setSampleSearch] = useState('');

    // Add / Edit Sample Modal
    const [isSampleModalOpen, setIsSampleModalOpen] = useState(false);
    const [editingSample, setEditingSample] = useState<QlpSample | null>(null);
    const [fDate, setFDate] = useState(new Date().toISOString().slice(0, 10));
    const [fGaugeCode, setFGaugeCode] = useState('34000000');
    const [fCorrida, setFCorrida] = useState('');
    const [fLote, setFLote] = useState('');
    const [fMassa, setFMassa] = useState('');
    const [fLE, setFLE] = useState('');
    const [fLR, setFLR] = useState('');
    const [fRelacao, setFRelacao] = useState('');
    const [fAlongamento, setFAlongamento] = useState('');
    const [fDobramento, setFDobramento] = useState<'C' | 'NC'>('C');
    const [fNotes, setFNotes] = useState('');

    // Import Modal (Paste from Excel / CSV)
    const [isImportModalOpen, setIsImportModalOpen] = useState(false);
    const [importText, setImportText] = useState('');
    const [importTargetQuarter, setImportTargetQuarter] = useState<string>('AUTO');

    // Add Gauge Modal (in settings)
    const [newGaugeCode, setNewGaugeCode] = useState('');
    const [newGaugeDiam, setNewGaugeDiam] = useState('');
    const [newGaugeMin, setNewGaugeMin] = useState('');
    const [newGaugeMax, setNewGaugeMax] = useState('');

    // Toast
    const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const showToast = (type: 'success' | 'error', text: string) => {
        setToast({ type, text });
        setTimeout(() => setToast(null), 3500);
    };

    useEffect(() => {
        let mounted = true;
        (async () => {
            setLoading(true);
            const loaded = await loadQlpState();
            if (mounted) {
                setState(loaded);
                if (loaded.samples.length > 0) {
                    const quarters = Array.from(new Set(loaded.samples.map(s => s.quarter))).sort().reverse();
                    if (!quarters.includes(getCurrentQuarter()) && quarters.length > 0) {
                        setSelectedQuarter(quarters[0]);
                    }
                }
                setLoading(false);
            }
        })();
        return () => {
            mounted = false;
        };
    }, []);

    const persistState = async (next: QlpState) => {
        setState(next);
        setSaving(true);
        try {
            await saveQlpState(next);
        } finally {
            setSaving(false);
        }
    };

    // Available quarters for dropdown
    const availableQuarters = useMemo(() => {
        const set = new Set<string>();
        const year = new Date().getFullYear();
        for (const y of [year - 1, year, year + 1]) {
            for (const q of [1, 2, 3, 4]) {
                set.add(`${y}-Q${q}`);
            }
        }
        state.samples.forEach(s => {
            if (s.quarter) set.add(s.quarter);
        });
        return Array.from(set).sort().reverse();
    }, [state.samples]);

    // Samples in selected quarter
    const periodSamples = useMemo(() => {
        if (selectedQuarter === 'ALL') return state.samples;
        return state.samples.filter(s => s.quarter === selectedQuarter);
    }, [state.samples, selectedQuarter]);

    // Summaries per gauge (Etapa 2 + Etapa 4)
    const summaries = useMemo(() => {
        return computeGaugeSummaries(periodSamples, state.gaugeSpecs, state.normLimits);
    }, [periodSamples, state.gaugeSpecs, state.normLimits]);

    // Overall KPIs
    const kpis = useMemo(() => {
        const total = periodSamples.length;
        const approved = summaries.reduce((acc, g) => acc + g.approvedCount, 0);
        const rejected = total - approved;
        const evaluatedGauges = summaries.filter(g => g.overallStatus !== 'NA');
        const conformGauges = evaluatedGauges.filter(g => g.overallStatus === 'C').length;
        const ncGauges = evaluatedGauges.filter(g => g.overallStatus === 'NC').length;
        return { total, approved, rejected, evaluatedCount: evaluatedGauges.length, conformGauges, ncGauges };
    }, [periodSamples, summaries]);

    // Filtered samples for Etapa 1 tab
    const filteredSamples = useMemo(() => {
        const q = sampleSearch.trim().toLowerCase();
        return periodSamples
            .map(sample => ({
                sample,
                eval: evaluateSample(sample, state.gaugeSpecs, state.normLimits),
            }))
            .filter(({ sample, eval: ev }) => {
                if (sampleGaugeFilter !== 'ALL' && sample.gaugeCode !== sampleGaugeFilter) return false;
                if (sampleStatusFilter === 'APPROVED' && !ev.approved) return false;
                if (sampleStatusFilter === 'REJECTED' && ev.approved) return false;
                if (q) {
                    const hit =
                        sample.corrida.toLowerCase().includes(q) ||
                        sample.lote.toLowerCase().includes(q) ||
                        sample.gaugeCode.toLowerCase().includes(q);
                    if (!hit) return false;
                }
                return true;
            })
            .sort((a, b) => b.sample.date.localeCompare(a.sample.date));
    }, [periodSamples, state.gaugeSpecs, state.normLimits, sampleGaugeFilter, sampleStatusFilter, sampleSearch]);

    // Live evaluation inside Sample Modal
    const modalPreviewEval = useMemo(() => {
        const massa = parsePtNumber(fMassa);
        const le = parsePtNumber(fLE);
        const lr = parsePtNumber(fLR);
        const rel = fRelacao.trim() ? parsePtNumber(fRelacao) : (le > 0 && lr > 0 ? lr / le : NaN);
        const along = parsePtNumber(fAlongamento);
        if ([massa, le, lr, rel, along].some(n => Number.isNaN(n))) return null;
        return evaluateSample(
            {
                id: 'preview',
                date: fDate,
                quarter: dateToQuarter(fDate),
                gaugeCode: fGaugeCode,
                corrida: fCorrida,
                lote: fLote,
                massa,
                le,
                lr,
                relacao: rel,
                alongamento: along,
                dobramento: fDobramento,
            },
            state.gaugeSpecs,
            state.normLimits
        );
    }, [fDate, fGaugeCode, fCorrida, fLote, fMassa, fLE, fLR, fRelacao, fAlongamento, fDobramento, state.gaugeSpecs, state.normLimits]);

    const openNewSampleModal = () => {
        setEditingSample(null);
        setFDate(new Date().toISOString().slice(0, 10));
        setFGaugeCode(state.gaugeSpecs[0]?.code || '34000000');
        setFCorrida('');
        setFLote('');
        setFMassa('');
        setFLE('');
        setFLR('');
        setFRelacao('');
        setFAlongamento('');
        setFDobramento('C');
        setFNotes('');
        setIsSampleModalOpen(true);
    };

    const openEditSampleModal = (s: QlpSample) => {
        setEditingSample(s);
        setFDate(s.date);
        setFGaugeCode(s.gaugeCode);
        setFCorrida(s.corrida);
        setFLote(s.lote);
        setFMassa(String(s.massa).replace('.', ','));
        setFLE(String(s.le).replace('.', ','));
        setFLR(String(s.lr).replace('.', ','));
        setFRelacao(s.relacao.toFixed(4).replace('.', ','));
        setFAlongamento(String(s.alongamento).replace('.', ','));
        setFDobramento(s.dobramento);
        setFNotes(s.notes || '');
        setIsSampleModalOpen(true);
    };

    const handleSaveSample = async (e: React.FormEvent) => {
        e.preventDefault();
        const massa = parsePtNumber(fMassa);
        const le = parsePtNumber(fLE);
        const lr = parsePtNumber(fLR);
        const relacao = fRelacao.trim() ? parsePtNumber(fRelacao) : (le > 0 ? lr / le : NaN);
        const alongamento = parsePtNumber(fAlongamento);

        if ([massa, le, lr, relacao, alongamento].some(n => Number.isNaN(n) || n <= 0)) {
            showToast('error', 'Preencha valores numéricos válidos para Massa, LE, LR e Alongamento.');
            return;
        }

        const quarter = selectedQuarter !== 'ALL' && !editingSample
            ? dateToQuarter(fDate)
            : dateToQuarter(fDate);

        if (editingSample) {
            const updated: QlpSample = {
                ...editingSample,
                date: fDate,
                quarter,
                gaugeCode: fGaugeCode,
                corrida: fCorrida.trim(),
                lote: fLote.trim(),
                massa,
                le,
                lr,
                relacao,
                alongamento,
                dobramento: fDobramento,
                notes: fNotes.trim() || undefined,
            };
            await persistState({
                ...state,
                samples: state.samples.map(s => (s.id === editingSample.id ? updated : s)),
            });
            showToast('success', 'Ensaio atualizado.');
        } else {
            const created: QlpSample = {
                id: `qlp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                date: fDate,
                quarter,
                gaugeCode: fGaugeCode,
                corrida: fCorrida.trim(),
                lote: fLote.trim(),
                massa,
                le,
                lr,
                relacao,
                alongamento,
                dobramento: fDobramento,
                notes: fNotes.trim() || undefined,
                createdBy: currentUser?.username || 'Usuário',
            };
            await persistState({
                ...state,
                samples: [created, ...state.samples],
            });
            if (selectedQuarter !== 'ALL' && selectedQuarter !== quarter) {
                setSelectedQuarter(quarter);
            }
            showToast('success', 'Ensaio lançado com sucesso.');
        }

        setIsSampleModalOpen(false);
    };

    const handleDeleteSample = async (id: string) => {
        if (!window.confirm('Excluir este ensaio do controle estatístico?')) return;
        await persistState({
            ...state,
            samples: state.samples.filter(s => s.id !== id),
        });
        showToast('success', 'Ensaio excluído.');
    };

    // Parse pasted Excel (TSV) or CSV rows
    const parsedImportRows = useMemo(() => {
        const lines = importText
            .split(/\r?\n/)
            .map(l => l.trim())
            .filter(Boolean);

        const valid: QlpSample[] = [];
        let skipped = 0;

        for (const line of lines) {
            const sep = line.includes('\t') ? '\t' : line.includes(';') ? ';' : ',';
            const cols = line.split(sep).map(c => c.trim().replace(/^"|"$/g, ''));
            if (cols.length < 8) {
                skipped++;
                continue;
            }
            // Skip header row
            if (cols[0].toLowerCase().includes('data') || cols[1].toLowerCase().includes('cod')) {
                continue;
            }

            const date = parseFlexibleDate(cols[0]);
            const gaugeCode = resolveGaugeCode(cols[1], state.gaugeSpecs);
            const corrida = cols[2] || '';
            const lote = cols[3] || '';
            const massa = parsePtNumber(cols[4]);
            const le = parsePtNumber(cols[5]);
            const lr = parsePtNumber(cols[6]);
            const rawRel = parsePtNumber(cols[7]);
            const relacao = !Number.isNaN(rawRel) && rawRel > 0 ? rawRel : (le > 0 ? lr / le : NaN);
            const alongamento = parsePtNumber(cols[8] ?? '');
            const rawDobr = (cols[9] || 'C').trim().toUpperCase();
            const dobramento: 'C' | 'NC' = rawDobr.startsWith('N') ? 'NC' : 'C';

            if ([massa, le, lr, relacao, alongamento].some(n => Number.isNaN(n) || n <= 0)) {
                skipped++;
                continue;
            }

            const quarter = importTargetQuarter === 'AUTO' ? dateToQuarter(date) : importTargetQuarter;

            valid.push({
                id: `imp-${Date.now()}-${valid.length}-${Math.random().toString(36).slice(2, 5)}`,
                date,
                quarter,
                gaugeCode,
                corrida,
                lote,
                massa,
                le,
                lr,
                relacao,
                alongamento,
                dobramento,
                createdBy: currentUser?.username || 'Importação',
            });
        }

        return { valid, skipped };
    }, [importText, importTargetQuarter, state.gaugeSpecs, currentUser]);

    const handleConfirmImport = async () => {
        if (parsedImportRows.valid.length === 0) {
            showToast('error', 'Nenhuma linha válida encontrada para importar.');
            return;
        }
        await persistState({
            ...state,
            samples: [...parsedImportRows.valid, ...state.samples],
        });
        if (importTargetQuarter !== 'AUTO') {
            setSelectedQuarter(importTargetQuarter);
        } else if (parsedImportRows.valid[0]?.quarter) {
            setSelectedQuarter(parsedImportRows.valid[0].quarter);
        }
        setIsImportModalOpen(false);
        setImportText('');
        showToast('success', `${parsedImportRows.valid.length} ensaio(s) importado(s) com sucesso!`);
    };

    const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = ev => {
            setImportText(String(ev.target?.result || ''));
        };
        reader.readAsText(file, 'utf-8');
    };

    // Settings updates
    const handleUpdateGaugeSpec = async (id: string, field: keyof QlpGaugeSpec, value: string) => {
        const nextSpecs = state.gaugeSpecs.map(g => {
            if (g.id !== id) return g;
            if (field === 'code' || field === 'label') return { ...g, [field]: value };
            const num = parsePtNumber(value);
            return Number.isNaN(num) ? g : { ...g, [field]: num };
        });
        await persistState({ ...state, gaugeSpecs: nextSpecs });
    };

    const handleAddGaugeSpec = async (e: React.FormEvent) => {
        e.preventDefault();
        const diam = parsePtNumber(newGaugeDiam);
        const minM = parsePtNumber(newGaugeMin);
        const maxM = parsePtNumber(newGaugeMax);
        if (!newGaugeCode.trim() || [diam, minM, maxM].some(n => Number.isNaN(n) || n <= 0)) {
            showToast('error', 'Informe código, diâmetro, massa mínima e máxima válidos.');
            return;
        }
        const spec: QlpGaugeSpec = {
            id: `g-${Date.now()}`,
            code: newGaugeCode.trim(),
            label: `${formatNumBR(diam, 1)} mm`,
            diameterMm: diam,
            minMass: minM,
            maxMass: maxM,
        };
        const nextSpecs = [...state.gaugeSpecs, spec].sort((a, b) => a.diameterMm - b.diameterMm);
        await persistState({ ...state, gaugeSpecs: nextSpecs });
        setNewGaugeCode('');
        setNewGaugeDiam('');
        setNewGaugeMin('');
        setNewGaugeMax('');
        showToast('success', `Bitola ${spec.label} adicionada.`);
    };

    const handleDeleteGaugeSpec = async (spec: QlpGaugeSpec) => {
        if (!window.confirm(`Remover a bitola ${spec.label} (${spec.code}) das especificações?`)) return;
        await persistState({
            ...state,
            gaugeSpecs: state.gaugeSpecs.filter(g => g.id !== spec.id),
        });
        showToast('success', `Bitola ${spec.label} removida.`);
    };

    // Copy Etapa 5 text report
    const buildPlainTextReport = () => {
        const lines: string[] = [
            `PROCESSO DE AUTOCONTROLE CA-60 — QUALIDADE A LONGO PRAZO (QLP)`,
            `Período: ${formatQuarterLabel(selectedQuarter)}`,
            `Responsável: ${state.responsible || currentUser?.username || '—'}`,
            `Emissão: ${new Date().toLocaleDateString('pt-BR')}`,
            `Norma: ABNT NBR 7480 / PE-005.17 (M ≥ f + k·σ)`,
            '',
        ];
        summaries.forEach(g => {
            lines.push(`Bitola: ${g.spec.label} (${g.spec.code}) — Quantidade de Amostras Aprovadas: ${g.approvedCount}`);
            if (g.usedForQlpCount < state.normLimits.minSamples) {
                lines.push(`  Não foi possível avaliar QLP (n = ${g.usedForQlpCount} < ${state.normLimits.minSamples}).`);
                lines.push(`  Em função da insuficiência de produção neste período, os resultados devem ser acumulados para o próximo trimestre.`);
            } else {
                lines.push(`  > Massa Linear (kg/m): Média (M): ${formatNumBR(g.massa.mean, 4)} | σ: ${formatNumBR(g.massa.stdDev, 4)} | QLP: ${formatNumBR(g.massa.qlp, 4)} [${g.massa.status}]`);
                lines.push(`  > LE (MPa): Média (M): ${formatNumBR(g.le.mean, 1)} | σ: ${formatNumBR(g.le.stdDev, 2)} | QLP: ${formatNumBR(g.le.qlp, 1)} [${g.le.status}]`);
                lines.push(`  > LR (MPa): Média (M): ${formatNumBR(g.lr.mean, 1)} | σ: ${formatNumBR(g.lr.stdDev, 2)} | QLP: ${formatNumBR(g.lr.qlp, 1)} [${g.lr.status}]`);
                lines.push(`  > Relação (LR/LE): Média (M): ${formatNumBR(g.relacao.mean, 3)} | σ: ${formatNumBR(g.relacao.stdDev, 3)} | QLP: ${formatNumBR(g.relacao.qlp, 3)} [${g.relacao.status}]`);
                lines.push(`  > Alongamento (%): Média (M): ${formatNumBR(g.alongamento.mean, 2)} | σ: ${formatNumBR(g.alongamento.stdDev, 2)} | QLP: ${formatNumBR(g.alongamento.qlp, 2)} [${g.alongamento.status}]`);
                lines.push(`  > Dobramento: ${g.dobramentoOk ? 'OK (100% Conforme)' : `${g.ncCounts.dobramento} NC(s)`}`);
                lines.push(`  > Parecer Geral QLP: ${g.overallStatus === 'C' ? 'CONFORME' : 'NÃO CONFORME (Requer Análise de Causa e Ação Corretiva)'}`);
            }
            lines.push('');
        });
        return lines.join('\n');
    };

    const handleCopyReport = async () => {
        try {
            await navigator.clipboard.writeText(buildPlainTextReport());
            showToast('success', 'Relatório copiado para a área de transferência!');
        } catch {
            showToast('error', 'Não foi possível copiar automaticamente.');
        }
    };

    const handlePrintReport = () => {
        const win = window.open('', '_blank', 'width=1100,height=850');
        if (!win) return;

        const nowStr = new Date().toLocaleDateString('pt-BR');
        const periodLabel = formatQuarterLabel(selectedQuarter);

        const metricRow = (
            title: string,
            getter: (g: typeof summaries[number]) => QlpMetricResult,
            dec: number
        ) => {
            const cells = summaries.map(g => {
                const m = getter(g);
                const bg = m.status === 'C' ? '#dcfce7' : m.status === 'NC' ? '#fee2e2' : '#f1f5f9';
                const color = m.status === 'C' ? '#166534' : m.status === 'NC' ? '#991b1b' : '#475569';
                return `
                    <td style="text-align:center;font-size:10px;line-height:1.4;">
                        <div><strong>f:</strong> ${formatNumBR(m.fNorma, dec)}</div>
                        <div><strong>M:</strong> ${g.usedForQlpCount > 0 ? formatNumBR(m.mean, dec) : '—'}</div>
                        <div><strong>σ:</strong> ${g.usedForQlpCount > 0 ? formatNumBR(m.stdDev, dec) : '—'}</div>
                        <div><strong>QLP:</strong> ${g.usedForQlpCount >= state.normLimits.minSamples ? formatNumBR(m.qlp, dec) : '—'}</div>
                        <div style="margin-top:2px;font-weight:800;background:${bg};color:${color};border-radius:3px;padding:1px 4px;">${m.status}</div>
                    </td>
                `;
            }).join('');
            return `<tr><td style="font-weight:700;background:#f8fafc;">${title}</td>${cells}</tr>`;
        };

        const gaugeHeaders = summaries.map(g => `<th style="text-align:center;">${g.spec.label}<br/><span style="font-weight:400;font-size:10px;">n=${g.usedForQlpCount} | k=${g.k || '—'}</span></th>`).join('');

        const parecerBlocks = summaries.map(g => {
            if (g.usedForQlpCount < state.normLimits.minSamples) {
                return `
                    <div class="card">
                        <div class="card-title">Bitola ${g.spec.label} — Amostras Aprovadas: ${g.approvedCount} <span class="badge na">NA</span></div>
                        <p style="margin:4px 0 0;color:#475569;">Não foi possível avaliar QLP (mínimo de ${state.normLimits.minSamples} amostras). Em função da insuficiência de produção neste período, os resultados devem ser acumulados para o próximo trimestre.</p>
                    </div>
                `;
            }
            return `
                <div class="card">
                    <div class="card-title">Bitola ${g.spec.label} — Amostras Avaliadas: ${g.usedForQlpCount} (k = ${formatNumBR(g.k, 3)}) <span class="badge ${g.overallStatus === 'C' ? 'ok' : 'nc'}">${g.overallStatus === 'C' ? 'CONFORME' : 'NÃO CONFORME'}</span></div>
                    <ul>
                        <li><strong>Massa Linear:</strong> M = ${formatNumBR(g.massa.mean, 4)} kg/m | σ = ${formatNumBR(g.massa.stdDev, 4)} | QLP = ${formatNumBR(g.massa.qlp, 4)} (${g.massa.status})</li>
                        <li><strong>LE:</strong> M = ${formatNumBR(g.le.mean, 1)} MPa | σ = ${formatNumBR(g.le.stdDev, 2)} | QLP = ${formatNumBR(g.le.qlp, 1)} (${g.le.status})</li>
                        <li><strong>LR:</strong> M = ${formatNumBR(g.lr.mean, 1)} MPa | σ = ${formatNumBR(g.lr.stdDev, 2)} | QLP = ${formatNumBR(g.lr.qlp, 1)} (${g.lr.status})</li>
                        <li><strong>Relação LR/LE:</strong> M = ${formatNumBR(g.relacao.mean, 3)} | σ = ${formatNumBR(g.relacao.stdDev, 3)} | QLP = ${formatNumBR(g.relacao.qlp, 3)} (${g.relacao.status})</li>
                        <li><strong>Alongamento:</strong> M = ${formatNumBR(g.alongamento.mean, 2)}% | σ = ${formatNumBR(g.alongamento.stdDev, 2)} | QLP = ${formatNumBR(g.alongamento.qlp, 2)}% (${g.alongamento.status})</li>
                        <li><strong>Dobramento:</strong> ${g.dobramentoOk ? 'OK (Conforme)' : `${g.ncCounts.dobramento} ocorrência(s) de NC`}</li>
                    </ul>
                </div>
            `;
        }).join('');

        win.document.write(`
            <!DOCTYPE html>
            <html lang="pt-BR">
            <head>
                <meta charset="UTF-8" />
                <title>Controle Estatístico QLP — ${periodLabel}</title>
                <style>
                    body { font-family: Arial, sans-serif; color: #1e293b; margin: 18px; font-size: 11px; }
                    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #0F3F5C; padding-bottom: 8px; margin-bottom: 12px; }
                    .header h1 { margin: 0; font-size: 16px; color: #0F3F5C; }
                    .header p { margin: 2px 0 0; color: #475569; font-size: 11px; }
                    table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
                    th, td { border: 1px solid #cbd5e1; padding: 5px; }
                    th { background: #0F3F5C; color: #fff; font-size: 11px; }
                    .card { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; margin-bottom: 8px; page-break-inside: avoid; }
                    .card-title { font-weight: 700; font-size: 12px; color: #0F3F5C; display: flex; justify-content: space-between; align-items: center; }
                    .card ul { margin: 5px 0 0; padding-left: 16px; line-height: 1.5; }
                    .badge { padding: 2px 8px; border-radius: 99px; font-size: 10px; font-weight: 800; }
                    .badge.ok { background: #dcfce7; color: #166534; }
                    .badge.nc { background: #fee2e2; color: #991b1b; }
                    .badge.na { background: #f1f5f9; color: #475569; }
                    .footer-sign { display: flex; justify-content: space-around; margin-top: 28px; text-align: center; }
                    .sign-line { border-top: 1px solid #334155; width: 220px; padding-top: 4px; font-size: 10px; }
                    @media print { body { margin: 10mm; } }
                </style>
            </head>
            <body>
                <div class="header">
                    <div>
                        <h1>GRUPO ITA AÇOS — CONTROLE ESTATÍSTICO CA-60 (QLP)</h1>
                        <p>ABNT NBR 7480 / PE-005.17 (Anexo C) • Critério: M ≥ f + k·σ (p = 95%, confiança 90%)</p>
                    </div>
                    <div style="text-align:right;">
                        <div><strong>Período:</strong> ${periodLabel}</div>
                        <div><strong>Responsável:</strong> ${state.responsible || currentUser?.username || '—'}</div>
                        <div><strong>Emissão:</strong> ${nowStr}</div>
                    </div>
                </div>

                <table>
                    <thead>
                        <tr>
                            <th style="text-align:left;width:120px;">Propriedade</th>
                            ${gaugeHeaders}
                        </tr>
                    </thead>
                    <tbody>
                        ${metricRow('Massa Linear (kg/m)', g => g.massa, 4)}
                        ${metricRow('LE (MPa)', g => g.le, 1)}
                        ${metricRow('LR (MPa)', g => g.lr, 1)}
                        ${metricRow('Relação (LR/LE)', g => g.relacao, 3)}
                        ${metricRow('Alongamento (%)', g => g.alongamento, 2)}
                    </tbody>
                </table>

                <h2 style="font-size:13px;color:#0F3F5C;margin:12px 0 6px;">Parecer Estatístico por Bitola (Envio ABNT / RAT)</h2>
                ${parecerBlocks}

                <div class="footer-sign">
                    <div class="sign-line">Responsável Laboratório / Qualidade<br/>${state.responsible || ''}</div>
                    <div class="sign-line">Gerência Industrial / Aprovação</div>
                </div>
                <script>window.onload = () => { window.print(); };</script>
            </body>
            </html>
        `);
        win.document.close();
    };

    // Helper to render one property block in Etapa 4 matrix
    const renderMetricSection = (
        title: string,
        unit: string,
        getter: (g: typeof summaries[number]) => QlpMetricResult,
        decimals: number,
        showMaxMass?: boolean
    ) => (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-[#0F3F5C]">
                    {title} <span className="font-normal text-slate-500">({unit})</span>
                </h3>
                <span className="text-[11px] font-semibold text-slate-500">
                    Critério ABNT: M ≥ QLP (onde QLP = f + k·σ)
                </span>
            </div>
            <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                    <thead>
                        <tr className="bg-slate-100/70 text-slate-600 border-b border-slate-200">
                            <th className="text-left px-3 py-2 font-bold w-36">Parâmetro</th>
                            {summaries.map(g => (
                                <th key={g.spec.id} className="text-center px-3 py-2 font-extrabold text-[#0F3F5C] min-w-[96px]">
                                    {g.spec.label}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                        <tr>
                            <td className="px-3 py-1.5 font-semibold text-slate-600">f (Norma Mín.)</td>
                            {summaries.map(g => (
                                <td key={g.spec.id} className="px-3 py-1.5 text-center font-semibold text-slate-700">
                                    {formatNumBR(getter(g).fNorma, decimals)}
                                </td>
                            ))}
                        </tr>
                        {showMaxMass && (
                            <tr>
                                <td className="px-3 py-1.5 font-semibold text-slate-600">Máx. Norma</td>
                                {summaries.map(g => (
                                    <td key={g.spec.id} className="px-3 py-1.5 text-center text-slate-600">
                                        {formatNumBR(g.spec.maxMass, decimals)}
                                    </td>
                                ))}
                            </tr>
                        )}
                        <tr className="bg-sky-50/40">
                            <td className="px-3 py-1.5 font-bold text-slate-800">M (Média)</td>
                            {summaries.map(g => (
                                <td key={g.spec.id} className="px-3 py-1.5 text-center font-extrabold text-slate-900">
                                    {g.usedForQlpCount > 0 ? formatNumBR(getter(g).mean, decimals) : '—'}
                                </td>
                            ))}
                        </tr>
                        <tr>
                            <td className="px-3 py-1.5 font-semibold text-slate-600">k (Tabela ABNT)</td>
                            {summaries.map(g => (
                                <td key={g.spec.id} className="px-3 py-1.5 text-center text-slate-600">
                                    {g.k > 0 ? formatNumBR(g.k, 3) : '—'}
                                </td>
                            ))}
                        </tr>
                        <tr>
                            <td className="px-3 py-1.5 font-semibold text-slate-600">σ (Desvio Padrão)</td>
                            {summaries.map(g => (
                                <td key={g.spec.id} className="px-3 py-1.5 text-center text-slate-600">
                                    {g.usedForQlpCount > 0 ? formatNumBR(getter(g).stdDev, decimals) : '—'}
                                </td>
                            ))}
                        </tr>
                        <tr className="bg-amber-50/40">
                            <td className="px-3 py-1.5 font-bold text-amber-900">QLP (f + k·σ)</td>
                            {summaries.map(g => (
                                <td key={g.spec.id} className="px-3 py-1.5 text-center font-extrabold text-amber-900">
                                    {g.usedForQlpCount >= state.normLimits.minSamples ? formatNumBR(getter(g).qlp, decimals) : '—'}
                                </td>
                            ))}
                        </tr>
                        <tr>
                            <td className="px-3 py-2 font-bold text-slate-700">Conformidade</td>
                            {summaries.map(g => (
                                <td key={g.spec.id} className="px-3 py-2 text-center">
                                    <StatusPill status={getter(g).status} />
                                </td>
                            ))}
                        </tr>
                    </tbody>
                </table>
            </div>
        </div>
    );

    return (
        <div className="min-h-screen bg-[#F8FAFC] pb-16">
            {/* Toast */}
            {toast && (
                <div
                    className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl shadow-lg text-sm font-semibold flex items-center gap-2 border ${
                        toast.type === 'success'
                            ? 'bg-emerald-600 text-white border-emerald-700'
                            : 'bg-red-600 text-white border-red-700'
                    }`}
                >
                    {toast.type === 'success' ? <CheckCircleIcon className="h-5 w-5" /> : <ExclamationIcon className="h-5 w-5" />}
                    <span>{toast.text}</span>
                </div>
            )}

            {/* Header */}
            <header className="bg-gradient-to-r from-[#0F3F5C] to-[#1a557a] text-white px-4 sm:px-6 py-5 shadow-md">
                <div className="max-w-7xl mx-auto flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                    <div>
                        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sky-200 mb-1">
                            <span>ABNT NBR 7480</span>
                            <span>•</span>
                            <span>MTO 005 / PE-005.17</span>
                            {saving && <span className="ml-2 bg-white/20 px-2 py-0.5 rounded-full text-[10px]">Salvando...</span>}
                        </div>
                        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight flex items-center gap-2">
                            <ChartBarIcon className="h-6 w-6 text-sky-300" />
                            <span>Controle Estatístico — QLP (CA-60)</span>
                        </h1>
                        <p className="text-xs sm:text-sm text-sky-100/90 mt-0.5">
                            Avaliação de Qualidade a Longo Prazo • Critério Oficial: M ≥ f + k·σ (30 a 200 amostras)
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <select
                            value={selectedQuarter}
                            onChange={e => setSelectedQuarter(e.target.value)}
                            className="px-3 py-2 rounded-xl bg-white/15 hover:bg-white/20 text-white text-xs sm:text-sm font-bold border border-white/25 outline-none cursor-pointer"
                        >
                            <option value="ALL" className="text-slate-900">Todos os Períodos (Acumulado)</option>
                            {availableQuarters.map(q => (
                                <option key={q} value={q} className="text-slate-900">
                                    {formatQuarterLabel(q)}
                                </option>
                            ))}
                        </select>

                        <button
                            onClick={async () => {
                                const count = await syncAllLabTestsToQlp();
                                const reloaded = await loadQlpState();
                                setState(reloaded);
                                showToast('success', `${count} ensaio(s) do Laboratório sincronizado(s) no QLP!`);
                            }}
                            className="px-3.5 py-2 rounded-xl bg-sky-500/30 hover:bg-sky-500/45 border border-sky-300/40 text-white text-xs sm:text-sm font-bold transition cursor-pointer"
                        >
                            🔄 Sincronizar Lab
                        </button>

                        <button
                            onClick={() => {
                                setImportTargetQuarter(selectedQuarter === 'ALL' ? 'AUTO' : selectedQuarter);
                                setIsImportModalOpen(true);
                            }}
                            className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs sm:text-sm font-semibold transition"
                        >
                            📋 Importar Excel / CSV
                        </button>

                        <button
                            onClick={handlePrintReport}
                            className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition"
                        >
                            <PrinterIcon className="h-4 w-4" />
                            <span>Imprimir ABNT</span>
                        </button>

                        <button
                            onClick={openNewSampleModal}
                            className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white text-xs sm:text-sm font-bold shadow-md flex items-center gap-1.5 transition"
                        >
                            <PlusIcon className="h-4 w-4" />
                            <span>Lançar Ensaio</span>
                        </button>
                    </div>
                </div>
            </header>

            <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 space-y-5">
                {/* KPI Cards */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                    <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                        <div className="text-xs font-semibold text-slate-500 uppercase">Ensaios no Período</div>
                        <div className="text-2xl font-extrabold text-slate-800 mt-1">{kpis.total}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">{formatQuarterLabel(selectedQuarter)}</div>
                    </div>
                    <div className="bg-white rounded-2xl border border-emerald-200 p-4 shadow-sm">
                        <div className="text-xs font-semibold text-emerald-700 uppercase">Aprovados (Etapa 1)</div>
                        <div className="text-2xl font-extrabold text-emerald-600 mt-1">{kpis.approved}</div>
                        <div className="text-[11px] text-emerald-600/80 mt-0.5">
                            {kpis.total > 0 ? `${Math.round((kpis.approved / kpis.total) * 100)}% de aprovação individual` : 'Sem lançamentos'}
                        </div>
                    </div>
                    <div className="bg-white rounded-2xl border border-red-200 p-4 shadow-sm">
                        <div className="text-xs font-semibold text-red-700 uppercase">Reprovados (NC)</div>
                        <div className="text-2xl font-extrabold text-red-600 mt-1">{kpis.rejected}</div>
                        <div className="text-[11px] text-red-600/80 mt-0.5">Excluídos do cálculo QLP</div>
                    </div>
                    <div className="bg-white rounded-2xl border border-sky-200 p-4 shadow-sm">
                        <div className="text-xs font-semibold text-[#0F3F5C] uppercase">Bitolas Avaliadas (QLP)</div>
                        <div className="text-2xl font-extrabold text-[#0F3F5C] mt-1">
                            {kpis.conformGauges} / {kpis.evaluatedCount}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                            {kpis.ncGauges > 0 ? `${kpis.ncGauges} bitola(s) com NC no QLP` : 'Conformes com M ≥ QLP'}
                        </div>
                    </div>
                </div>

                {/* Navigation Tabs */}
                <div className="bg-white rounded-2xl border border-slate-200 p-1.5 shadow-sm flex flex-wrap gap-1">
                    {([
                        { id: 'qlp', label: '📊 Painel QLP (Etapa 4)' },
                        { id: 'samples', label: `🧪 Lançamentos (${periodSamples.length})` },
                        { id: 'nc', label: '⚠️ Validação / NCs (Etapa 2)' },
                        { id: 'report', label: '📄 Relatório ABNT (Etapa 5)' },
                        { id: 'settings', label: '⚙️ Limites & Tabela K' },
                    ] as const).map(tab => (
                        <button
                            key={tab.id}
                            onClick={() => setActiveTab(tab.id)}
                            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition ${
                                activeTab === tab.id
                                    ? 'bg-[#0F3F5C] text-white shadow-sm'
                                    : 'text-slate-600 hover:bg-slate-100'
                            }`}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>

                {loading ? (
                    <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500">
                        Carregando dados do Controle Estatístico...
                    </div>
                ) : (
                    <>
                        {/* TAB 1: PAINEL QLP (ETAPA 4) */}
                        {activeTab === 'qlp' && (
                            <div className="space-y-5">
                                {/* Sample Count Overview Strip */}
                                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                                    <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                                        <h2 className="text-sm font-extrabold text-slate-800">
                                            Resumo de Amostras por Bitola (Mín. {state.normLimits.minSamples} / Máx. {state.normLimits.maxSamples})
                                        </h2>
                                        <span className="text-xs text-slate-500">
                                            Fórmula ABNT NBR 7480: <strong>M ≥ f + k·σ</strong> (Desvio Padrão Populacional σ)
                                        </span>
                                    </div>
                                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
                                        {summaries.map(g => {
                                            const pct = Math.min(100, Math.round((g.usedForQlpCount / state.normLimits.minSamples) * 100));
                                            return (
                                                <div key={g.spec.id} className="p-3.5 text-center space-y-1.5">
                                                    <div className="text-sm font-extrabold text-[#0F3F5C]">{g.spec.label}</div>
                                                    <div className="text-xl font-black text-slate-800">
                                                        {g.approvedCount}
                                                        <span className="text-[11px] font-normal text-slate-400">/{state.normLimits.minSamples}</span>
                                                    </div>
                                                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                                        <div
                                                            className={`h-full transition-all ${
                                                                g.overallStatus === 'C'
                                                                    ? 'bg-emerald-500'
                                                                    : g.overallStatus === 'NC'
                                                                        ? 'bg-red-500'
                                                                        : 'bg-amber-400'
                                                            }`}
                                                            style={{ width: `${pct}%` }}
                                                        />
                                                    </div>
                                                    <div className="pt-0.5">
                                                        <StatusPill status={g.overallStatus} />
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>

                                {renderMetricSection('MASSA LINEAR', 'kg/m', g => g.massa, 4, true)}
                                {renderMetricSection('LIMITE DE ESCOAMENTO — LE', 'MPa', g => g.le, 2)}
                                {renderMetricSection('LIMITE DE RESISTÊNCIA — LR', 'MPa', g => g.lr, 2)}
                                {renderMetricSection('RELAÇÃO LR / LE', 'adimensional', g => g.relacao, 3)}
                                {renderMetricSection('ALONGAMENTO', '%', g => g.alongamento, 2)}
                            </div>
                        )}

                        {/* TAB 2: LANÇAMENTOS (ETAPA 1) */}
                        {activeTab === 'samples' && (
                            <div className="space-y-4">
                                <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-sm flex flex-col md:flex-row gap-3 md:items-center md:justify-between">
                                    <div className="flex flex-wrap items-center gap-2 flex-1">
                                        <div className="relative flex-1 min-w-[200px] max-w-xs">
                                            <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                                            <input
                                                type="text"
                                                value={sampleSearch}
                                                onChange={e => setSampleSearch(e.target.value)}
                                                placeholder="Buscar corrida ou lote..."
                                                className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-[#0F3F5C]"
                                            />
                                        </div>
                                        <select
                                            value={sampleGaugeFilter}
                                            onChange={e => setSampleGaugeFilter(e.target.value)}
                                            className="px-3 py-1.5 text-sm border border-slate-200 rounded-xl bg-white font-semibold"
                                        >
                                            <option value="ALL">Todas Bitolas</option>
                                            {state.gaugeSpecs.map(g => (
                                                <option key={g.id} value={g.code}>
                                                    {g.label} ({g.code})
                                                </option>
                                            ))}
                                        </select>
                                        <select
                                            value={sampleStatusFilter}
                                            onChange={e => setSampleStatusFilter(e.target.value as any)}
                                            className="px-3 py-1.5 text-sm border border-slate-200 rounded-xl bg-white font-semibold"
                                        >
                                            <option value="ALL">Todos Status</option>
                                            <option value="APPROVED">Somente Aprovados</option>
                                            <option value="REJECTED">Somente Reprovados</option>
                                        </select>
                                    </div>
                                    <div className="text-xs font-bold text-slate-500">
                                        Exibindo {filteredSamples.length} de {periodSamples.length} ensaio(s)
                                    </div>
                                </div>

                                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                                    {filteredSamples.length === 0 ? (
                                        <div className="p-10 text-center space-y-3">
                                            <p className="text-slate-500 font-semibold">Nenhum ensaio lançado neste período.</p>
                                            <div className="flex justify-center gap-2">
                                                <button
                                                    onClick={openNewSampleModal}
                                                    className="px-4 py-2 rounded-xl bg-[#0F3F5C] text-white text-xs font-bold"
                                                >
                                                    + Lançar Primeiro Ensaio
                                                </button>
                                                <button
                                                    onClick={() => setIsImportModalOpen(true)}
                                                    className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold"
                                                >
                                                    📋 Importar do Excel
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="overflow-x-auto">
                                            <table className="w-full text-xs border-collapse">
                                                <thead>
                                                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
                                                        <th className="px-3 py-2.5 text-left">Data</th>
                                                        <th className="px-3 py-2.5 text-left">Bitola</th>
                                                        <th className="px-3 py-2.5 text-left">Corrida / Lote</th>
                                                        <th className="px-3 py-2.5 text-right">Massa</th>
                                                        <th className="px-3 py-2.5 text-right">LE (MPa)</th>
                                                        <th className="px-3 py-2.5 text-right">LR (MPa)</th>
                                                        <th className="px-3 py-2.5 text-right">Relação</th>
                                                        <th className="px-3 py-2.5 text-right">Along. %</th>
                                                        <th className="px-3 py-2.5 text-center">Dobr.</th>
                                                        <th className="px-3 py-2.5 text-center">Status</th>
                                                        <th className="px-3 py-2.5 text-center">Ações</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100">
                                                    {filteredSamples.map(({ sample: s, eval: ev }) => {
                                                        const spec = state.gaugeSpecs.find(g => g.code === s.gaugeCode);
                                                        return (
                                                            <tr key={s.id} className={ev.approved ? 'hover:bg-slate-50' : 'bg-red-50/50 hover:bg-red-50'}>
                                                                <td className="px-3 py-2 whitespace-nowrap font-medium text-slate-700">
                                                                    {formatDateBR(s.date)}
                                                                </td>
                                                                <td className="px-3 py-2 whitespace-nowrap">
                                                                    <span className="font-extrabold text-[#0F3F5C]">
                                                                        {spec ? spec.label : s.gaugeCode}
                                                                    </span>
                                                                </td>
                                                                <td className="px-3 py-2 whitespace-nowrap text-slate-600">
                                                                    <div className="font-semibold text-slate-800">{s.corrida || '—'}</div>
                                                                    {s.lote && <div className="text-[10px] text-slate-400">Lote: {s.lote}</div>}
                                                                </td>
                                                                <td className={`px-3 py-2 text-right font-semibold ${!ev.massMinOk || !ev.massMaxOk ? 'text-red-600 font-extrabold' : 'text-slate-700'}`}>
                                                                    {formatNumBR(s.massa, 4)}
                                                                </td>
                                                                <td className={`px-3 py-2 text-right font-semibold ${!ev.leOk ? 'text-red-600 font-extrabold' : 'text-slate-700'}`}>
                                                                    {formatNumBR(s.le, 1)}
                                                                </td>
                                                                <td className={`px-3 py-2 text-right font-semibold ${!ev.lrOk ? 'text-red-600 font-extrabold' : 'text-slate-700'}`}>
                                                                    {formatNumBR(s.lr, 1)}
                                                                </td>
                                                                <td className={`px-3 py-2 text-right font-semibold ${!ev.relacaoOk ? 'text-red-600 font-extrabold' : 'text-slate-700'}`}>
                                                                    {formatNumBR(s.relacao, 3)}
                                                                </td>
                                                                <td className={`px-3 py-2 text-right font-semibold ${!ev.alongamentoOk ? 'text-red-600 font-extrabold' : 'text-slate-700'}`}>
                                                                    {formatNumBR(s.alongamento, 2)}%
                                                                </td>
                                                                <td className="px-3 py-2 text-center">
                                                                    <span className={`px-1.5 py-0.5 rounded font-bold ${ev.dobramentoOk ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                                                                        {s.dobramento}
                                                                    </span>
                                                                </td>
                                                                <td className="px-3 py-2 text-center">
                                                                    {ev.approved ? (
                                                                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[11px]">
                                                                            Aprovado
                                                                        </span>
                                                                    ) : (
                                                                        <span
                                                                            title={ev.failedReasons.join(' | ')}
                                                                            className="px-2 py-0.5 rounded-full bg-red-100 text-red-800 font-bold text-[11px] cursor-help"
                                                                        >
                                                                            Reprovado
                                                                        </span>
                                                                    )}
                                                                </td>
                                                                <td className="px-3 py-2 text-center whitespace-nowrap">
                                                                    <button
                                                                        onClick={() => openEditSampleModal(s)}
                                                                        className="p-1 text-slate-500 hover:text-[#0F3F5C] rounded"
                                                                        title="Editar"
                                                                    >
                                                                        <PencilIcon className="h-3.5 w-3.5" />
                                                                    </button>
                                                                    <button
                                                                        onClick={() => handleDeleteSample(s.id)}
                                                                        className="p-1 text-slate-400 hover:text-red-600 rounded ml-1"
                                                                        title="Excluir"
                                                                    >
                                                                        <TrashIcon className="h-3.5 w-3.5" />
                                                                    </button>
                                                                </td>
                                                            </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* TAB 3: VALIDAÇÃO / NCs (ETAPA 2) */}
                        {activeTab === 'nc' && (
                            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                                <div className="px-4 py-3 bg-slate-50 border-b border-slate-200">
                                    <h2 className="text-sm font-extrabold text-slate-800">
                                        Mapa de Validação e Não Conformidades por Bitola (Etapa 2)
                                    </h2>
                                    <p className="text-xs text-slate-500">
                                        Contagem exata de desvios em cada requisito individual da ABNT NBR 7480.
                                    </p>
                                </div>
                                <div className="overflow-x-auto">
                                    <table className="w-full text-xs border-collapse">
                                        <thead>
                                            <tr className="bg-slate-100/70 border-b border-slate-200 text-slate-600 uppercase">
                                                <th className="px-3 py-2.5 text-left">Bitola</th>
                                                <th className="px-3 py-2.5 text-center">(&lt;) Massa</th>
                                                <th className="px-3 py-2.5 text-center">(&gt;) Massa</th>
                                                <th className="px-3 py-2.5 text-center">(&lt;) LE</th>
                                                <th className="px-3 py-2.5 text-center">(&lt;) LR</th>
                                                <th className="px-3 py-2.5 text-center">(&lt;) Relação</th>
                                                <th className="px-3 py-2.5 text-center">(&lt;) Along.</th>
                                                <th className="px-3 py-2.5 text-center">Dobram.</th>
                                                <th className="px-3 py-2.5 text-center bg-slate-200/50">Total</th>
                                                <th className="px-3 py-2.5 text-center bg-emerald-50 text-emerald-800">Aprovados</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                            {summaries.map(g => {
                                                const ncCell = (n: number) => (
                                                    <td className={`px-3 py-2 text-center font-bold ${n > 0 ? 'bg-red-50 text-red-700' : 'text-slate-400'}`}>
                                                        {n}
                                                    </td>
                                                );
                                                return (
                                                    <tr key={g.spec.id} className="hover:bg-slate-50">
                                                        <td className="px-3 py-2 font-extrabold text-[#0F3F5C]">
                                                            {g.spec.label} <span className="text-[10px] font-normal text-slate-400">({g.spec.code})</span>
                                                        </td>
                                                        {ncCell(g.ncCounts.massMin)}
                                                        {ncCell(g.ncCounts.massMax)}
                                                        {ncCell(g.ncCounts.le)}
                                                        {ncCell(g.ncCounts.lr)}
                                                        {ncCell(g.ncCounts.relacao)}
                                                        {ncCell(g.ncCounts.alongamento)}
                                                        {ncCell(g.ncCounts.dobramento)}
                                                        <td className="px-3 py-2 text-center font-extrabold text-slate-800 bg-slate-50">
                                                            {g.totalSamples}
                                                        </td>
                                                        <td className="px-3 py-2 text-center font-extrabold text-emerald-700 bg-emerald-50/40">
                                                            {g.approvedCount}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}

                        {/* TAB 4: RELATÓRIO ABNT (ETAPA 5) */}
                        {activeTab === 'report' && (
                            <div className="space-y-4">
                                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
                                    <div>
                                        <h2 className="text-base font-extrabold text-[#0F3F5C]">
                                            Relatório Trimestral de Autocontrole — {formatQuarterLabel(selectedQuarter)}
                                        </h2>
                                        <p className="text-xs text-slate-500">
                                            Resumo pronto para envio eletrônico à ABNT juntamente com o RAT (MTO 005 item 1.6).
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <button
                                            onClick={handleCopyReport}
                                            className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition"
                                        >
                                            📋 Copiar Texto
                                        </button>
                                        <button
                                            onClick={handlePrintReport}
                                            className="px-4 py-2 rounded-xl bg-[#0F3F5C] hover:bg-[#1a557a] text-white text-xs font-bold flex items-center gap-1.5 transition"
                                        >
                                            <PrinterIcon className="h-4 w-4" />
                                            <span>Imprimir / Salvar PDF</span>
                                        </button>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    {summaries.map(g => (
                                        <div key={g.spec.id} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-2.5">
                                            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                                                <div>
                                                    <h3 className="text-sm font-extrabold text-[#0F3F5C]">
                                                        Bitola: {g.spec.label}
                                                    </h3>
                                                    <p className="text-xs text-slate-500">
                                                        Amostras aprovadas: <strong>{g.approvedCount}</strong>
                                                        {g.k > 0 ? ` • Índice k = ${formatNumBR(g.k, 3)}` : ''}
                                                    </p>
                                                </div>
                                                <StatusPill status={g.overallStatus} large />
                                            </div>

                                            {g.usedForQlpCount < state.normLimits.minSamples ? (
                                                <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3 leading-relaxed">
                                                    <strong>Não foi possível avaliar QLP.</strong><br />
                                                    Em função da insuficiência de produção para esta bitola ({g.usedForQlpCount} de {state.normLimits.minSamples} amostras mínimas), os resultados devem ser acumulados para o próximo trimestre.
                                                </div>
                                            ) : (
                                                <ul className="text-xs space-y-1.5 text-slate-700">
                                                    <li className="flex justify-between gap-2">
                                                        <span><strong>Massa Linear:</strong> M = {formatNumBR(g.massa.mean, 4)} | σ = {formatNumBR(g.massa.stdDev, 4)} | QLP = {formatNumBR(g.massa.qlp, 4)}</span>
                                                        <StatusPill status={g.massa.status} />
                                                    </li>
                                                    <li className="flex justify-between gap-2">
                                                        <span><strong>LE (MPa):</strong> M = {formatNumBR(g.le.mean, 1)} | σ = {formatNumBR(g.le.stdDev, 2)} | QLP = {formatNumBR(g.le.qlp, 1)}</span>
                                                        <StatusPill status={g.le.status} />
                                                    </li>
                                                    <li className="flex justify-between gap-2">
                                                        <span><strong>LR (MPa):</strong> M = {formatNumBR(g.lr.mean, 1)} | σ = {formatNumBR(g.lr.stdDev, 2)} | QLP = {formatNumBR(g.lr.qlp, 1)}</span>
                                                        <StatusPill status={g.lr.status} />
                                                    </li>
                                                    <li className="flex justify-between gap-2">
                                                        <span><strong>Relação:</strong> M = {formatNumBR(g.relacao.mean, 3)} | σ = {formatNumBR(g.relacao.stdDev, 3)} | QLP = {formatNumBR(g.relacao.qlp, 3)}</span>
                                                        <StatusPill status={g.relacao.status} />
                                                    </li>
                                                    <li className="flex justify-between gap-2">
                                                        <span><strong>Alongamento:</strong> M = {formatNumBR(g.alongamento.mean, 2)}% | σ = {formatNumBR(g.alongamento.stdDev, 2)} | QLP = {formatNumBR(g.alongamento.qlp, 2)}%</span>
                                                        <StatusPill status={g.alongamento.status} />
                                                    </li>
                                                    <li className="flex justify-between gap-2 pt-1 border-t border-slate-100">
                                                        <span><strong>Dobramento:</strong> {g.dobramentoOk ? 'OK (100% Conforme)' : `${g.ncCounts.dobramento} NC(s)`}</span>
                                                    </li>
                                                </ul>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* TAB 5: LIMITES & TABELA K */}
                        {activeTab === 'settings' && (
                            <div className="space-y-5">
                                {/* Norm Limits + Responsible */}
                                <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-4">
                                    <h2 className="text-sm font-extrabold text-[#0F3F5C]">
                                        Parâmetros da Norma ABNT NBR 7480 (CA-60)
                                    </h2>
                                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                                        <div>
                                            <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Responsável Técnico</label>
                                            <input
                                                type="text"
                                                value={state.responsible}
                                                onChange={e => persistState({ ...state, responsible: e.target.value })}
                                                placeholder="Ex: Matheus / Laboratório"
                                                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-xl"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">LE Mín. (MPa)</label>
                                            <input
                                                type="number"
                                                value={state.normLimits.minLE}
                                                onChange={e => persistState({ ...state, normLimits: { ...state.normLimits, minLE: Number(e.target.value) || 600 } })}
                                                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-xl font-bold"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">LR Mín. (MPa)</label>
                                            <input
                                                type="number"
                                                value={state.normLimits.minLR}
                                                onChange={e => persistState({ ...state, normLimits: { ...state.normLimits, minLR: Number(e.target.value) || 660 } })}
                                                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-xl font-bold"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Relação Mín.</label>
                                            <input
                                                type="number"
                                                step="0.01"
                                                value={state.normLimits.minRelacao}
                                                onChange={e => persistState({ ...state, normLimits: { ...state.normLimits, minRelacao: Number(e.target.value) || 1.05 } })}
                                                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-xl font-bold"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Alongamento Mín. (%)</label>
                                            <input
                                                type="number"
                                                step="0.1"
                                                value={state.normLimits.minAlongamento}
                                                onChange={e => persistState({ ...state, normLimits: { ...state.normLimits, minAlongamento: Number(e.target.value) || 5 } })}
                                                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-xl font-bold"
                                            />
                                        </div>
                                    </div>
                                </div>

                                {/* Gauge Specs */}
                                <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-4">
                                    <h2 className="text-sm font-extrabold text-[#0F3F5C]">
                                        Cadastro de Bitolas e Faixa de Massa Linear (kg/m)
                                    </h2>
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-xs border-collapse">
                                            <thead>
                                                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
                                                    <th className="px-3 py-2 text-left">Bitola</th>
                                                    <th className="px-3 py-2 text-left">Código Produto</th>
                                                    <th className="px-3 py-2 text-center">Massa Mínima (kg/m)</th>
                                                    <th className="px-3 py-2 text-center">Massa Máxima (kg/m)</th>
                                                    <th className="px-3 py-2 text-center">Remover</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {state.gaugeSpecs.map(g => (
                                                    <tr key={g.id}>
                                                        <td className="px-3 py-2 font-extrabold text-[#0F3F5C]">{g.label}</td>
                                                        <td className="px-3 py-2">
                                                            <input
                                                                type="text"
                                                                value={g.code}
                                                                onChange={e => handleUpdateGaugeSpec(g.id, 'code', e.target.value)}
                                                                className="px-2 py-1 border border-slate-200 rounded-lg w-32 font-mono"
                                                            />
                                                        </td>
                                                        <td className="px-3 py-2 text-center">
                                                            <input
                                                                type="number"
                                                                step="0.001"
                                                                value={g.minMass}
                                                                onChange={e => handleUpdateGaugeSpec(g.id, 'minMass', e.target.value)}
                                                                className="px-2 py-1 border border-slate-200 rounded-lg w-24 text-center font-semibold"
                                                            />
                                                        </td>
                                                        <td className="px-3 py-2 text-center">
                                                            <input
                                                                type="number"
                                                                step="0.001"
                                                                value={g.maxMass}
                                                                onChange={e => handleUpdateGaugeSpec(g.id, 'maxMass', e.target.value)}
                                                                className="px-2 py-1 border border-slate-200 rounded-lg w-24 text-center font-semibold"
                                                            />
                                                        </td>
                                                        <td className="px-3 py-2 text-center">
                                                            <button
                                                                onClick={() => handleDeleteGaugeSpec(g)}
                                                                className="p-1 text-slate-400 hover:text-red-600 rounded"
                                                            >
                                                                <TrashIcon className="h-4 w-4" />
                                                            </button>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>

                                    <form onSubmit={handleAddGaugeSpec} className="pt-3 border-t border-slate-100 flex flex-wrap items-end gap-2">
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-500 uppercase">Diâmetro (mm)</label>
                                            <input
                                                type="text"
                                                value={newGaugeDiam}
                                                onChange={e => setNewGaugeDiam(e.target.value)}
                                                placeholder="Ex: 5,6"
                                                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg w-24"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-500 uppercase">Código</label>
                                            <input
                                                type="text"
                                                value={newGaugeCode}
                                                onChange={e => setNewGaugeCode(e.target.value)}
                                                placeholder="Ex: 56000000"
                                                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg w-32"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-500 uppercase">Massa Mín.</label>
                                            <input
                                                type="text"
                                                value={newGaugeMin}
                                                onChange={e => setNewGaugeMin(e.target.value)}
                                                placeholder="Ex: 0,182"
                                                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg w-24"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-500 uppercase">Massa Máx.</label>
                                            <input
                                                type="text"
                                                value={newGaugeMax}
                                                onChange={e => setNewGaugeMax(e.target.value)}
                                                placeholder="Ex: 0,205"
                                                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg w-24"
                                            />
                                        </div>
                                        <button
                                            type="submit"
                                            className="px-3.5 py-1.5 rounded-lg bg-[#0F3F5C] hover:bg-[#1a557a] text-white text-xs font-bold"
                                        >
                                            + Adicionar Bitola
                                        </button>
                                    </form>
                                </div>

                                {/* Reference Table K */}
                                <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-3">
                                    <div>
                                        <h2 className="text-sm font-extrabold text-[#0F3F5C]">
                                            Tabela Oficial do Índice de Aceitabilidade (k) — ABNT NBR 7480
                                        </h2>
                                        <p className="text-xs text-slate-500">
                                            Nível de aceitação de 95% (p = 0,95) e intervalo de confiança de 90% (1 − α = 0,90). Aplicada automaticamente para qualquer n entre 30 e 200.
                                        </p>
                                    </div>
                                    <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-9 gap-1.5 text-xs">
                                        {[30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100, 120, 150, 200].map(n => (
                                            <div key={n} className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 text-center">
                                                <div className="text-[10px] text-slate-500 font-semibold">n = {n}</div>
                                                <div className="font-extrabold text-[#0F3F5C]">{formatNumBR(getAbntFactorK(n), 3)}</div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        )}
                    </>
                )}
            </div>

            {/* MODAL: LANÇAR / EDITAR ENSAIO */}
            {isSampleModalOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl max-h-[92vh] overflow-y-auto border border-slate-200">
                        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white z-10">
                            <h3 className="text-base font-extrabold text-[#0F3F5C]">
                                {editingSample ? 'Editar Ensaio' : 'Lançar Novo Ensaio (Etapa 1)'}
                            </h3>
                            <button
                                onClick={() => setIsSampleModalOpen(false)}
                                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
                            >
                                <XIcon className="h-5 w-5" />
                            </button>
                        </div>

                        <form onSubmit={handleSaveSample} className="p-5 space-y-4">
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Data *</label>
                                    <input
                                        type="date"
                                        required
                                        value={fDate}
                                        onChange={e => setFDate(e.target.value)}
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Bitola / Código *</label>
                                    <select
                                        value={fGaugeCode}
                                        onChange={e => setFGaugeCode(e.target.value)}
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white font-bold"
                                    >
                                        {state.gaugeSpecs.map(g => (
                                            <option key={g.id} value={g.code}>
                                                {g.label} — {g.code} ({formatNumBR(g.minMass, 3)} a {formatNumBR(g.maxMass, 3)})
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Corrida</label>
                                    <input
                                        type="text"
                                        value={fCorrida}
                                        onChange={e => setFCorrida(e.target.value)}
                                        placeholder="Ex: L004172"
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Lote</label>
                                    <input
                                        type="text"
                                        value={fLote}
                                        onChange={e => setFLote(e.target.value)}
                                        placeholder="Ex: 757"
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Massa (kg/m) *</label>
                                    <input
                                        type="text"
                                        required
                                        value={fMassa}
                                        onChange={e => setFMassa(e.target.value)}
                                        placeholder="Ex: 0,0685"
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-semibold"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">LE (MPa) *</label>
                                    <input
                                        type="text"
                                        required
                                        value={fLE}
                                        onChange={e => {
                                            setFLE(e.target.value);
                                            const leV = parsePtNumber(e.target.value);
                                            const lrV = parsePtNumber(fLR);
                                            if (leV > 0 && lrV > 0) {
                                                setFRelacao((lrV / leV).toFixed(4).replace('.', ','));
                                            }
                                        }}
                                        placeholder="Ex: 682,5"
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-semibold"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">LR (MPa) *</label>
                                    <input
                                        type="text"
                                        required
                                        value={fLR}
                                        onChange={e => {
                                            setFLR(e.target.value);
                                            const leV = parsePtNumber(fLE);
                                            const lrV = parsePtNumber(e.target.value);
                                            if (leV > 0 && lrV > 0) {
                                                setFRelacao((lrV / leV).toFixed(4).replace('.', ','));
                                            }
                                        }}
                                        placeholder="Ex: 735,0"
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-semibold"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Relação (LR/LE)</label>
                                    <input
                                        type="text"
                                        value={fRelacao}
                                        onChange={e => setFRelacao(e.target.value)}
                                        placeholder="Auto (LR ÷ LE)"
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-slate-50 font-semibold"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Alongamento (%) *</label>
                                    <input
                                        type="text"
                                        required
                                        value={fAlongamento}
                                        onChange={e => setFAlongamento(e.target.value)}
                                        placeholder="Ex: 8,5"
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-semibold"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Dobramento *</label>
                                    <select
                                        value={fDobramento}
                                        onChange={e => setFDobramento(e.target.value as 'C' | 'NC')}
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white font-bold"
                                    >
                                        <option value="C">C — Conforme</option>
                                        <option value="NC">NC — Não Conforme</option>
                                    </select>
                                </div>
                            </div>

                            {/* Live validation feedback */}
                            {modalPreviewEval && (
                                <div
                                    className={`p-3 rounded-xl text-xs font-semibold border ${
                                        modalPreviewEval.approved
                                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                            : 'bg-red-50 border-red-200 text-red-800'
                                    }`}
                                >
                                    {modalPreviewEval.approved ? (
                                        <span>✓ Ensaio APROVADO nos 7 critérios individuais da ABNT NBR 7480.</span>
                                    ) : (
                                        <span>✕ Ensaio REPROVADO: {modalPreviewEval.failedReasons.join(' • ')}</span>
                                    )}
                                </div>
                            )}

                            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setIsSampleModalOpen(false)}
                                    className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="submit"
                                    className="px-5 py-2 rounded-xl bg-[#0F3F5C] hover:bg-[#1a557a] text-white text-sm font-bold shadow-md"
                                >
                                    {editingSample ? 'Salvar Alterações' : 'Salvar Ensaio'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* MODAL: IMPORTAR DO EXCEL / CSV */}
            {isImportModalOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto border border-slate-200">
                        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white z-10">
                            <h3 className="text-base font-extrabold text-[#0F3F5C]">
                                Importar Ensaios do Excel ou CSV
                            </h3>
                            <button
                                onClick={() => setIsImportModalOpen(false)}
                                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
                            >
                                <XIcon className="h-5 w-5" />
                            </button>
                        </div>

                        <div className="p-5 space-y-4">
                            <div className="bg-sky-50 border border-sky-200 rounded-xl p-3 text-xs text-slate-700 space-y-1">
                                <p className="font-bold text-[#0F3F5C]">Como importar rápido da sua planilha Excel (ETAPA 1):</p>
                                <p>1. Selecione as colunas <strong>A até J</strong> no Excel (<code>Data | Código | Corrida | Lote | Massa | LE | LR | Relação | Alongamento | Dobramento</code>).</p>
                                <p>2. Copie (<code>Ctrl+C</code>) e cole no campo abaixo (<code>Ctrl+V</code>), ou selecione um arquivo <code>.csv</code>.</p>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <label className="text-xs font-bold text-slate-600">Trimestre destino:</label>
                                    <select
                                        value={importTargetQuarter}
                                        onChange={e => setImportTargetQuarter(e.target.value)}
                                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-semibold"
                                    >
                                        <option value="AUTO">Automático pela Data de cada linha</option>
                                        {availableQuarters.map(q => (
                                            <option key={q} value={q}>
                                                Forçar {formatQuarterLabel(q)}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <label className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer">
                                    📁 Carregar CSV
                                    <input type="file" accept=".csv,.txt" className="hidden" onChange={handleCsvFileUpload} />
                                </label>
                            </div>

                            <textarea
                                rows={8}
                                value={importText}
                                onChange={e => setImportText(e.target.value)}
                                placeholder={'20/10/2026\t34000000\t05729/00\t113\t0,0685\t747,18\t787,23\t1,0536\t9,35\tC'}
                                className="w-full p-3 text-xs font-mono border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#0F3F5C] outline-none"
                            />

                            {importText.trim() && (
                                <div className="text-xs font-semibold flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                                    <span className="text-emerald-700">
                                        ✓ {parsedImportRows.valid.length} ensaio(s) válido(s) pronto(s) para importar
                                    </span>
                                    {parsedImportRows.skipped > 0 && (
                                        <span className="text-amber-700">
                                            ({parsedImportRows.skipped} linha(s) ignorada(s))
                                        </span>
                                    )}
                                </div>
                            )}

                            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setIsImportModalOpen(false)}
                                    className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="button"
                                    disabled={parsedImportRows.valid.length === 0}
                                    onClick={handleConfirmImport}
                                    className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold shadow-md disabled:opacity-50"
                                >
                                    Importar {parsedImportRows.valid.length} Ensaio(s)
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default StatisticalControlManager;
