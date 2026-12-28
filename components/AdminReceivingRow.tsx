import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabaseClient';
import type { ConferenceData, StockGauge, StockItem, User } from '../types';
import type { AdminProcessPhase } from '../services/adminProcessService';
import { getSgqFileUrl, loadSgqDocuments } from '../services/sgqService';
import {
    MeasuringEquipmentItem,
    formatYmdBr,
    getEquipmentCalibrationStatus,
    loadMeasuringEquipment,
} from '../services/measuringEquipmentService';
import {
    ISGQ_STEEL_CHEMICAL_TABLE,
    IsgqChemicalCheck,
    IsgqDiameterSample,
    IsgqInspectionData,
    ReceivingControlStore,
    ReceivingLotLine,
    ReceivingMaterialCategory,
    ReceivingProcessRecord,
    ReceivingStageId,
    SURFACE_DEFECTS_NBR6330,
    buildDefaultIsgqData,
    computeIsgqRecommendedSamples,
    evaluateChemicalCheck,
    evaluateDiameterMeasurement,
    formatDurationCompact,
    formatReceivingCode,
    getDefaultReceivingStore,
    getDiameterLimitsForBitola,
    loadReceivingControlStore,
    printIsgq001ControlPlan,
    printRawMaterialEntryConference,
    saveReceivingControlStore,
    uploadReceivingLaudo,
} from '../services/rawMaterialReceivingService';

interface AdminReceivingRowProps {
    gauges: StockGauge[];
    stock?: StockItem[];
    conferences?: ConferenceData[];
    users: User[];
    currentUser: User | null;
    activePhases: AdminProcessPhase[];
    gridColsStyle: React.CSSProperties;
    searchTerm: string;
    onFinalizeReceivingToStock?: (data: ConferenceData) => Promise<void>;
    showNotification: (message: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

const STAGE_TO_PHASE: Record<ReceivingStageId, AdminProcessPhase> = {
    rascunho: 'abertura',
    fiscal: 'producao',
    merco: 'producao',
    etiquetar: 'producao',
    isgq001: 'fechamento',
    concluido: 'concluido',
};

const PHASE_CELL_BG: Record<AdminProcessPhase, string> = {
    abertura: 'bg-sky-50/45',
    producao: 'bg-violet-50/45',
    fechamento: 'bg-amber-50/50',
    concluido: 'bg-emerald-50/40',
};

const PHASE_CARD_ACCENT: Record<AdminProcessPhase, string> = {
    abertura: 'border-l-4 border-l-sky-500',
    producao: 'border-l-4 border-l-violet-500',
    fechamento: 'border-l-4 border-l-amber-500',
    concluido: 'border-l-4 border-l-emerald-500',
};

const TIMER_STAGE_META: Record<
    'fiscal' | 'merco' | 'etiquetar',
    {
        title: string;
        shortLabel: string;
        emoji: string;
        nextStage: ReceivingStageId;
        nextLabel: string;
        description: string;
    }
> = {
    fiscal: {
        title: 'Levar para Fiscal (Logística)',
        shortLabel: 'Fiscal',
        emoji: '🧾',
        nextStage: 'merco',
        nextLabel: '3. Gerar Lote (MERCO)',
        description: 'Controle de tempo do envio da NFe / conferência para o Fiscal (Logística).',
    },
    merco: {
        title: 'Gerar Lote Interno (MERCO)',
        shortLabel: 'Lote Merco',
        emoji: '🏷️',
        nextStage: 'etiquetar',
        nextLabel: '4. Etiquetar Rolos',
        description: 'Controle de tempo da geração dos lotes internos no Merco. Se quiser, já preencha ou confira os números de lote abaixo.',
    },
    etiquetar: {
        title: 'Etiquetar os Rolos',
        shortLabel: 'Etiquetar',
        emoji: '📌',
        nextStage: 'isgq001',
        nextLabel: '5. Inspeção ISGQ-001',
        description: 'Controle de tempo da etiquetagem física dos rolos no pátio antes da inspeção de qualidade ISGQ-001.',
    },
};

const AdminReceivingRow: React.FC<AdminReceivingRowProps> = ({
    gauges,
    stock = [],
    conferences = [],
    users,
    currentUser,
    activePhases,
    gridColsStyle,
    searchTerm,
    onFinalizeReceivingToStock,
    showNotification,
}) => {
    const [store, setStore] = useState<ReceivingControlStore>(getDefaultReceivingStore);
    const [queueIdxByPhase, setQueueIdxByPhase] = useState<Record<string, number>>({});

    // Modal 1: Criar / Editar Conferência (Rascunho)
    const [editorModalOpen, setEditorModalOpen] = useState(false);
    const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
    const [editorStep, setEditorStep] = useState<'material' | 'form'>('material');
    const [matCategory, setMatCategory] = useState<ReceivingMaterialCategory>('Fio Máquina');
    const [entryDate, setEntryDate] = useState(() => new Date().toISOString().slice(0, 10));
    const [supplier, setSupplier] = useState('');
    const [nfe, setNfe] = useState('');
    const [confNumber, setConfNumber] = useState('');
    const [editorNotes, setEditorNotes] = useState('');
    const [lotRows, setLotRows] = useState<ReceivingLotLine[]>([]);
    const [createdConferenceModal, setCreatedConferenceModal] = useState<ReceivingProcessRecord | null>(null);

    // Modal 2: Cronômetro das etapas Fiscal / Merco / Etiquetar
    const [timerModal, setTimerModal] = useState<{
        record: ReceivingProcessRecord;
        stage: 'fiscal' | 'merco' | 'etiquetar';
        startedAtMs: number;
        mercoLotsDraft: ReceivingLotLine[];
    } | null>(null);
    const [nowTick, setNowTick] = useState(Date.now());

    // Modal 3: Inspeção ISGQ-001 + Laudo + Entrada Final no Estoque
    const [isgqModalRecord, setIsgqModalRecord] = useState<ReceivingProcessRecord | null>(null);
    const [isgqDraft, setIsgqDraft] = useState<IsgqInspectionData | null>(null);
    const [measuringEquipments, setMeasuringEquipments] = useState<MeasuringEquipmentItem[]>([]);
    const [isgqStartedAtMs, setIsgqStartedAtMs] = useState<number>(Date.now());
    const [uploadingLaudo, setUploadingLaudo] = useState(false);
    const [confirmPassword, setConfirmPassword] = useState('');
    const [passwordError, setPasswordError] = useState('');
    const [isSubmittingStock, setIsSubmittingStock] = useState(false);

    // Modal 4: Detalhes / Histórico / Reimpressão
    const [detailRecord, setDetailRecord] = useState<ReceivingProcessRecord | null>(null);

    // Modal Central de Alerta de Duplicidade (exige clicar OK para corrigir)
    const [duplicateAlert, setDuplicateAlert] = useState<{
        fieldLabel: string;
        value: string;
        sourceInfo: string;
    } | null>(null);

    const userName = currentUser?.username || 'gestor';

    useEffect(() => {
        let mounted = true;
        loadReceivingControlStore().then((loaded) => {
            if (mounted) setStore(loaded);
        });

        const channel = supabase
            .channel('admin-receiving-control-realtime')
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'pcp_shift_config', filter: 'id=eq.admin_receiving_control_v1' },
                async () => {
                    const fresh = await loadReceivingControlStore();
                    if (mounted) setStore(fresh);
                }
            )
            .subscribe();

        return () => {
            mounted = false;
            supabase.removeChannel(channel);
        };
    }, []);

    useEffect(() => {
        if (!timerModal) return;
        const iv = window.setInterval(() => setNowTick(Date.now()), 1000);
        return () => window.clearInterval(iv);
    }, [timerModal]);

    const persistStore = async (next: ReceivingControlStore) => {
        setStore(next);
        await saveReceivingControlStore(next);
    };

    const bitolaOptionsForCategory = useMemo(() => {
        const filtered = gauges.filter((g) => {
            if (matCategory === 'Fio Máquina') return g.materialType === 'Fio Máquina';
            if (matCategory === 'CA-60') return g.materialType === 'CA-60';
            return true;
        });
        return filtered.length > 0 ? filtered : gauges;
    }, [gauges, matCategory]);

    const allRecords = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        return Object.values(store.records)
            .filter((r) => !r.archived)
            .filter((r) => {
                if (!q) return true;
                const hay = `${r.code} ${r.conferenceNumber} ${r.supplier} ${r.nfe} ${r.materialCategory} ${r.lots.map((l) => l.internalLot).join(' ')}`.toLowerCase();
                return hay.includes(q);
            })
            .sort((a, b) => b.sequenceNumber - a.sequenceNumber);
    }, [store.records, searchTerm]);

    const activeCount = allRecords.filter((r) => r.stage !== 'concluido').length;

    const createBlankLotRow = (cat: ReceivingMaterialCategory, prev?: ReceivingLotLine): ReceivingLotLine => {
        const defaultGauge = bitolaOptionsForCategory[0];
        const nextLotNum = (() => {
            if (!prev?.internalLot) return '';
            const m = prev.internalLot.match(/^(\D*)(\d+)$/);
            if (m) return `${m[1]}${Number(m[2]) + 1}`;
            return '';
        })();
        return {
            id: `lot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            internalLot: '',
            supplierLot: '',
            steelType: prev?.steelType || '1006',
            runNumber: '',
            materialType: prev?.materialType || (cat === 'Outros' ? 'Fio Máquina' : cat),
            bitola: prev?.bitola || defaultGauge?.gauge || '5.50',
            productCode: prev?.productCode || defaultGauge?.productCode || '',
            description: prev?.description || defaultGauge?.description || '',
            labelWeight: 0,
            scaleWeight: 0,
        };
    };

    const openNewReceivingModal = () => {
        setEditingRecordId(null);
        setEditorStep('material');
        setMatCategory('Fio Máquina');
        setEntryDate(new Date().toISOString().slice(0, 10));
        setSupplier('');
        setNfe('');
        setConfNumber('');
        setEditorNotes('');
        setLotRows([createBlankLotRow('Fio Máquina')]);
        setEditorModalOpen(true);
    };

    const openEditDraftModal = (rec: ReceivingProcessRecord) => {
        setEditingRecordId(rec.id);
        setEditorStep('form');
        setMatCategory(rec.materialCategory);
        setEntryDate(rec.entryDate || new Date().toISOString().slice(0, 10));
        setSupplier(rec.supplier || '');
        setNfe(rec.nfe || '');
        setConfNumber(rec.conferenceNumber || '');
        setEditorNotes(rec.notes || '');
        setLotRows(rec.lots.length > 0 ? rec.lots.map((l) => ({ ...l })) : [createBlankLotRow(rec.materialCategory)]);
        setEditorModalOpen(true);
    };

    const handleSaveConferenceDraft = async (advanceToFiscal: boolean) => {
        const validLots = lotRows.filter(
            (l) =>
                Number(l.labelWeight || 0) > 0 ||
                Number(l.scaleWeight || 0) > 0 ||
                l.internalLot.trim() ||
                (l.supplierLot || '').trim() ||
                l.runNumber.trim()
        );

        const norm = (v?: string) => String(v || '').trim().toLowerCase();
        const otherRecords = Object.values(store.records).filter((r) => r.id !== editingRecordId);

        // Validação de unicidade: Nº Conferência, Nº NF, Lote Fornecedor e Corrida não podem se repetir
        if (confNumber.trim()) {
            const confNorm = norm(confNumber);
            const dupRec = otherRecords.find((r) => norm(r.conferenceNumber) === confNorm);
            const dupConf = conferences.find((c) => norm(c.conferenceNumber) === confNorm);
            if (dupRec || dupConf) {
                setDuplicateAlert({
                    fieldLabel: 'Nº Conferência',
                    value: confNumber.trim(),
                    sourceInfo: dupRec
                        ? `já está registrado na entrada ${dupRec.code} (NF ${dupRec.nfe || '-'} • ${dupRec.supplier || '-'})`
                        : `já está registrado na Gestão de Lotes (NF ${dupConf?.nfe || '-'} • ${dupConf?.supplier || '-'})`,
                });
                return;
            }
        }
        if (nfe.trim()) {
            const nfeNorm = norm(nfe);
            const dupRec = otherRecords.find((r) => norm(r.nfe) === nfeNorm);
            const dupConf = conferences.find((c) => norm(c.nfe) === nfeNorm);
            if (dupRec || dupConf) {
                setDuplicateAlert({
                    fieldLabel: 'Nº NF (NFe)',
                    value: nfe.trim(),
                    sourceInfo: dupRec
                        ? `já está cadastrado na Conferência ${dupRec.conferenceNumber || dupRec.code} (${dupRec.supplier || '-'})`
                        : `já está cadastrado na Conferência ${dupConf?.conferenceNumber || '-'} (${dupConf?.supplier || '-'})`,
                });
                return;
            }
        }

        const existingSupplierLots = new Map<string, string>();
        const existingRunNumbers = new Map<string, string>();
        stock.forEach((s) => {
            const origin = `Conferência ${s.conferenceNumber || '-'} (Lote ${s.internalLot || '-'} • NF ${s.nfe || '-'})`;
            if (s.supplierLot) existingSupplierLots.set(norm(s.supplierLot), origin);
            if (s.runNumber) existingRunNumbers.set(norm(s.runNumber), origin);
        });
        otherRecords.forEach((r) => {
            const origin = `Conferência ${r.conferenceNumber || r.code} (NF ${r.nfe || '-'} • ${r.supplier || '-'})`;
            r.lots.forEach((l) => {
                if (l.supplierLot) existingSupplierLots.set(norm(l.supplierLot), origin);
                if (l.runNumber) existingRunNumbers.set(norm(l.runNumber), origin);
            });
        });

        const seenSupLotInThis = new Set<string>();
        const seenRunInThis = new Set<string>();
        for (const l of validLots) {
            const sup = norm(l.supplierLot);
            if (sup) {
                if (seenSupLotInThis.has(sup)) {
                    setDuplicateAlert({
                        fieldLabel: 'Lote Fornecedor',
                        value: l.supplierLot || '',
                        sourceInfo: 'está repetido em mais de uma linha desta mesma conferência',
                    });
                    return;
                }
                if (existingSupplierLots.has(sup)) {
                    setDuplicateAlert({
                        fieldLabel: 'Lote Fornecedor',
                        value: l.supplierLot || '',
                        sourceInfo: `já existe na ${existingSupplierLots.get(sup)}`,
                    });
                    return;
                }
                seenSupLotInThis.add(sup);
            }
            const run = norm(l.runNumber);
            if (run) {
                if (seenRunInThis.has(run)) {
                    setDuplicateAlert({
                        fieldLabel: 'Corrida',
                        value: l.runNumber,
                        sourceInfo: 'está repetida em mais de uma linha desta mesma conferência',
                    });
                    return;
                }
                if (existingRunNumbers.has(run)) {
                    setDuplicateAlert({
                        fieldLabel: 'Corrida',
                        value: l.runNumber,
                        sourceInfo: `já existe na ${existingRunNumbers.get(run)}`,
                    });
                    return;
                }
                seenRunInThis.add(run);
            }
        }

        if (advanceToFiscal) {
            if (!supplier.trim() || !nfe.trim() || !confNumber.trim()) {
                showNotification('Para avançar ao Fiscal, preencha Fornecedor, NFe e Nº Conferência.', 'warning');
                return;
            }
            if (validLots.length === 0) {
                showNotification('Adicione pelo menos 1 lote com peso para avançar ao Fiscal.', 'warning');
                return;
            }
            const missingSupplierLotCount = validLots.filter((l) => !(l.supplierLot || '').trim()).length;
            if (missingSupplierLotCount > 0) {
                const ok = window.confirm(
                    `⚠️ Atenção: ${missingSupplierLotCount} de ${validLots.length} lote(s) estão sem "Lote Fornecedor" preenchido.\n\nSe o material realmente veio sem lote do fornecedor, clique em OK para continuar e gerar a Conferência de Entrada.`
                );
                if (!ok) return;
            }
        }

        const nowIso = new Date().toISOString();
        const totalLabelWeightKg = validLots.reduce((sum, l) => sum + Number(l.labelWeight || 0), 0);
        const totalScaleWeightKg = validLots.reduce((sum, l) => sum + Number(l.scaleWeight || 0), 0);
        const existing = editingRecordId ? store.records[editingRecordId] : undefined;

        const seq = existing ? existing.sequenceNumber : store.nextSequence || 1;
        const code = existing ? existing.code : formatReceivingCode(seq);
        const targetStage: ReceivingStageId = advanceToFiscal ? 'fiscal' : 'rascunho';

        const isgqData = existing?.isgq
            ? {
                  ...existing.isgq,
                  recommendedSamples: computeIsgqRecommendedSamples(validLots.length),
              }
            : buildDefaultIsgqData(validLots.length, userName);

        const record: ReceivingProcessRecord = {
            id: existing ? existing.id : `ent:${Date.now()}`,
            code,
            sequenceNumber: seq,
            materialCategory: matCategory,
            entryDate,
            supplier: supplier.trim(),
            nfe: nfe.trim(),
            conferenceNumber: confNumber.trim(),
            scaleWeightKg: totalScaleWeightKg > 0 ? totalScaleWeightKg : undefined,
            notes: editorNotes.trim() || undefined,
            lots: validLots,
            totalLabelWeightKg,
            stage: targetStage,
            stageEnteredAt: nowIso,
            stageTimersMs: existing?.stageTimersMs || {},
            isgq: isgqData,
            stockEntered: existing?.stockEntered || false,
            createdAt: existing?.createdAt || nowIso,
            createdBy: existing?.createdBy || userName,
            history: [
                ...(existing?.history || []),
                {
                    at: nowIso,
                    by: userName,
                    action: advanceToFiscal
                        ? `Conferência ${confNumber || code} enviada para Fiscal (Logística)`
                        : `Rascunho ${confNumber || code} salvo sem finalizar`,
                    note: `${validLots.length} lote(s) • Etiqueta: ${Math.round(totalLabelWeightKg).toLocaleString('pt-BR')} kg${totalScaleWeightKg > 0 ? ` • Balança: ${Math.round(totalScaleWeightKg).toLocaleString('pt-BR')} kg` : ''}`,
                },
            ],
        };

        await persistStore({
            nextSequence: existing ? store.nextSequence : seq + 1,
            records: {
                ...store.records,
                [record.id]: record,
            },
        });

        setEditorModalOpen(false);
        if (advanceToFiscal) {
            setCreatedConferenceModal(record);
        }
        showNotification(
            advanceToFiscal
                ? `✅ Conferência ${confNumber || code} gerada e enviada para Fiscal (Logística)!`
                : `💾 Rascunho ${code} salvo! Você pode continuar depois.`,
            'success'
        );
    };

    const openTimerStageModal = (rec: ReceivingProcessRecord, stage: 'fiscal' | 'merco' | 'etiquetar') => {
        setNowTick(Date.now());
        setTimerModal({
            record: rec,
            stage,
            startedAtMs: Date.now(),
            mercoLotsDraft: rec.lots.map((l) => ({ ...l })),
        });
    };

    const handleCloseTimerStage = async (advance: boolean) => {
        if (!timerModal) return;
        const { record, stage, startedAtMs, mercoLotsDraft } = timerModal;

        // Validação de unicidade de Lote Interno na etapa MERCO
        if (stage === 'merco') {
            const norm = (v?: string) => String(v || '').trim().toLowerCase();
            if (advance) {
                const missingInternal = mercoLotsDraft.filter((l) => !l.internalLot.trim()).length;
                if (missingInternal > 0) {
                    showNotification(`Preencha o Nº Lote Interno (MERCO) de todos os ${mercoLotsDraft.length} rolos antes de concluir!`, 'warning');
                    return;
                }
            }
            const existingInternal = new Map<string, string>();
            stock.forEach((s) => {
                if (s.internalLot) {
                    existingInternal.set(
                        norm(s.internalLot),
                        `Conferência ${s.conferenceNumber || '-'} (NF ${s.nfe || '-'} • ${s.materialType || ''})`
                    );
                }
            });
            Object.values(store.records)
                .filter((r) => r.id !== record.id)
                .forEach((r) => {
                    r.lots.forEach((l) => {
                        if (l.internalLot) {
                            existingInternal.set(
                                norm(l.internalLot),
                                `Conferência ${r.conferenceNumber || r.code} (NF ${r.nfe || '-'})`
                            );
                        }
                    });
                });
            const seenInThis = new Set<string>();
            for (const l of mercoLotsDraft) {
                const il = norm(l.internalLot);
                if (!il) continue;
                if (seenInThis.has(il)) {
                    setDuplicateAlert({
                        fieldLabel: 'Lote Interno (MERCO)',
                        value: l.internalLot,
                        sourceInfo: 'está repetido em mais de um rolo desta mesma conferência',
                    });
                    return;
                }
                if (existingInternal.has(il)) {
                    setDuplicateAlert({
                        fieldLabel: 'Lote Interno (MERCO)',
                        value: l.internalLot,
                        sourceInfo: `já existe na ${existingInternal.get(il)}`,
                    });
                    return;
                }
                seenInThis.add(il);
            }
        }

        const elapsed = Math.max(1000, Date.now() - startedAtMs);
        const prevMs = record.stageTimersMs?.[stage] || 0;
        const nextTimers = { ...record.stageTimersMs, [stage]: prevMs + elapsed };
        const meta = TIMER_STAGE_META[stage];
        const nowIso = new Date().toISOString();

        const updatedLots = stage === 'merco' ? mercoLotsDraft : record.lots;
        const nextStage: ReceivingStageId = advance ? meta.nextStage : record.stage;

        const updated: ReceivingProcessRecord = {
            ...record,
            lots: updatedLots,
            stage: nextStage,
            stageEnteredAt: advance ? nowIso : record.stageEnteredAt,
            stageTimersMs: nextTimers,
            history: [
                ...record.history,
                {
                    at: nowIso,
                    by: userName,
                    action: advance
                        ? `${meta.title} concluído → ${meta.nextLabel}`
                        : `Tempo registrado em ${meta.title} (sem finalizar)`,
                    note: `Tempo da etapa: ${formatDurationCompact(prevMs + elapsed)}`,
                },
            ],
        };

        await persistStore({
            ...store,
            records: {
                ...store.records,
                [updated.id]: updated,
            },
        });

        setTimerModal(null);
        showNotification(
            advance
                ? `✅ ${meta.shortLabel} concluído (${formatDurationCompact(prevMs + elapsed)})!`
                : `⏸️ Tempo salvo em ${meta.shortLabel} (${formatDurationCompact(prevMs + elapsed)}).`,
            'success'
        );
    };

    const recomputeIsgqDraft = (draft: IsgqInspectionData, lots: ReceivingLotLine[]): IsgqInspectionData => {
        const defaultBitola = lots[0]?.bitola || '5.50';
        const evaluatedSamples = draft.samples.map((s) => {
            const matchedLot = lots.find(
                (l) => l.internalLot === s.lotNumber || l.supplierLot === s.lotNumber
            );
            const bitola = matchedLot?.bitola || defaultBitola;
            const { result } = evaluateDiameterMeasurement(s.measuredMm, bitola);
            return { ...s, result };
        });

        const evaluatedChem = draft.chemical ? evaluateChemicalCheck(draft.chemical) : undefined;
        const defects = draft.surfaceDefects || [];
        let visualResult: '' | 'APROVADO' | 'REPROVADO' = '';
        if (draft.oxidationLevel === 'Total' || defects.length > 0) {
            visualResult = 'REPROVADO';
        } else if (draft.oxidationLevel === 'Leve' || draft.oxidationLevel === 'Parcial') {
            visualResult = 'APROVADO';
        }

        const anyDiaReprov = evaluatedSamples.some((s) => s.result === 'REPROVADO');
        const allDiaAprov =
            evaluatedSamples.length > 0 &&
            evaluatedSamples.every((s) => Boolean(s.lotNumber.trim()) && s.result === 'APROVADO');
        const chemReprov = evaluatedChem?.result === 'REPROVADO';
        const chemAprov = evaluatedChem ? evaluatedChem.result === 'APROVADO' : true;
        const visReprov = visualResult === 'REPROVADO';
        const visAprov = visualResult === 'APROVADO';

        let finalVerdict: '' | 'APROVADO' | 'REPROVADO' | 'CONDICIONAL' = '';
        if (anyDiaReprov || chemReprov || visReprov) {
            finalVerdict = 'REPROVADO';
        } else if (allDiaAprov && chemAprov && visAprov) {
            finalVerdict = 'APROVADO';
        }

        return {
            ...draft,
            samples: evaluatedSamples,
            chemical: evaluatedChem,
            visualResult,
            finalVerdict,
        };
    };

    const openIsgqModal = (rec: ReceivingProcessRecord) => {
        const reqCount = computeIsgqRecommendedSamples(rec.lots.length);
        const defaultGrade = (rec.lots[0]?.steelType || '1006').replace(/\D/g, '') || '1006';
        const todayBr = new Date().toLocaleDateString('pt-BR');
        const existingSamples = rec.isgq?.samples || [];

        // Trava exatamente na quantidade obrigatória da Tabela 2
        const lockedSamples: IsgqDiameterSample[] = Array.from({ length: reqCount }, (_, idx) => {
            const prev = existingSamples[idx];
            const autoLot =
                prev?.lotNumber ||
                (rec.lots.length === 1 ? rec.lots[0]?.internalLot || rec.lots[0]?.supplierLot || '' : '');
            return {
                id: prev?.id || `smp-${Date.now()}-${idx}`,
                lotNumber: autoLot,
                measuredMm: prev?.measuredMm || '',
                result: prev?.result || '',
                responsible: prev?.responsible || userName,
                date: prev?.date || todayBr,
            };
        });

        const baseChem: IsgqChemicalCheck = rec.isgq?.chemical
            ? { ...rec.isgq.chemical }
            : {
                  steelGrade: ISGQ_STEEL_CHEMICAL_TABLE[defaultGrade] ? defaultGrade : '1006',
                  cValue: '',
                  mnValue: '',
                  pValue: '',
                  sValue: '',
                  result: '',
              };

        const rawIsgq: IsgqInspectionData = {
            ...(rec.isgq || buildDefaultIsgqData(rec.lots.length, userName, defaultGrade)),
            norma: rec.isgq?.norma || 'ISGQ 001 / NBR 6354 / NBR 6330',
            recommendedSamples: reqCount,
            samples: lockedSamples,
            surfaceDefects: [...(rec.isgq?.surfaceDefects || [])],
            chemical: baseChem,
            attachments: [...(rec.isgq?.attachments || [])],
        };

        setIsgqModalRecord(rec);
        setIsgqDraft(recomputeIsgqDraft(rawIsgq, rec.lots));
        setIsgqStartedAtMs(Date.now());
        setConfirmPassword('');
        setPasswordError('');
        loadMeasuringEquipment().then((eqps) => {
            setMeasuringEquipments(eqps);
            // Se ainda não tem equipamento selecionado, pré-seleciona o 1º Paquímetro/Micrômetro APTO
            if (!rawIsgq.equipmentId && eqps.length > 0) {
                const firstApto = eqps.find((e) => {
                    const st = getEquipmentCalibrationStatus(e).status;
                    return st === 'APTO' || st === 'PROXIMO_VENCER';
                });
                if (firstApto) {
                    setIsgqDraft((prev) =>
                        prev && !prev.equipmentId
                            ? {
                                  ...prev,
                                  equipmentId: firstApto.id,
                                  equipmentCode: firstApto.code,
                                  equipmentName: firstApto.name,
                                  equipmentCertificate: firstApto.certificateNumber,
                              }
                            : prev
                    );
                }
            }
        });
    };

    const handleOpenOfficialIsgq001Doc = async () => {
        try {
            const docs = await loadSgqDocuments();
            const isgqDoc = docs.find((d) => d.id === 'isgq-1' || d.code?.toUpperCase().includes('ISGQ 001'));
            const att = isgqDoc?.attachments?.[0];
            if (!att) {
                showNotification('Nenhum arquivo anexado na ISGQ 001 do SGQ.', 'warning');
                return;
            }
            const url = getSgqFileUrl(att);
            if (url) {
                window.open(url, '_blank', 'noopener,noreferrer');
            }
        } catch {
            showNotification('Não foi possível abrir o documento ISGQ 001.', 'error');
        }
    };

    const handleUploadLaudoFile = async (
        e: React.ChangeEvent<HTMLInputElement>,
        docKind: 'nf' | 'certificado' | 'outro' = 'certificado'
    ) => {
        const file = e.target.files?.[0];
        if (!file || !isgqModalRecord || !isgqDraft) return;
        setUploadingLaudo(true);
        try {
            const att = await uploadReceivingLaudo(isgqModalRecord.code, file, userName);
            const taggedAtt = { ...att, docKind };
            setIsgqDraft((prev) =>
                prev ? { ...prev, attachments: [...prev.attachments, taggedAtt] } : prev
            );
            const label = docKind === 'nf' ? 'Nota Fiscal (NF)' : docKind === 'certificado' ? 'Certificado da Usina' : 'Anexo';
            showNotification(`📎 ${label} "${file.name}" anexado com sucesso!`, 'success');
        } catch (err: any) {
            showNotification(err?.message || 'Erro ao enviar documento.', 'error');
        } finally {
            setUploadingLaudo(false);
            e.target.value = '';
        }
    };

    const handleSaveIsgqDraftOnly = async () => {
        if (!isgqModalRecord || !isgqDraft) return;
        const elapsed = Math.max(1000, Date.now() - isgqStartedAtMs);
        const nextTimers = {
            ...isgqModalRecord.stageTimersMs,
            isgq001: (isgqModalRecord.stageTimersMs?.isgq001 || 0) + elapsed,
        };
        const updated: ReceivingProcessRecord = {
            ...isgqModalRecord,
            isgq: isgqDraft,
            stageTimersMs: nextTimers,
            history: [
                ...isgqModalRecord.history,
                {
                    at: new Date().toISOString(),
                    by: userName,
                    action: 'Rascunho da inspeção ISGQ-001 salvo',
                },
            ],
        };
        await persistStore({
            ...store,
            records: { ...store.records, [updated.id]: updated },
        });
        setIsgqModalRecord(null);
        setIsgqDraft(null);
        showNotification('💾 Inspeção ISGQ-001 salva sem finalizar!', 'info');
    };

    const handleFinalizeReceivingAll = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!isgqModalRecord || !isgqDraft) return;
        setPasswordError('');

        if (!isgqDraft.certificateNumber || !isgqDraft.certificateNumber.trim()) {
            showNotification('❌ Informe o Nº do Certificado da Usina antes de finalizar!', 'warning');
            return;
        }
        const certNorm = isgqDraft.certificateNumber.trim().toLowerCase();
        const dupCertRec = Object.values(store.records).find(
            (r) => r.id !== isgqModalRecord.id && (r.isgq?.certificateNumber || '').trim().toLowerCase() === certNorm
        );
        if (dupCertRec) {
            setDuplicateAlert({
                fieldLabel: 'Nº Certificado',
                value: isgqDraft.certificateNumber.trim(),
                sourceInfo: `já está cadastrado na Conferência ${dupCertRec.conferenceNumber || dupCertRec.code} (NF ${dupCertRec.nfe || '-'})`,
            });
            return;
        }

        const hasNfAttached = isgqDraft.attachments.some((a) => a.docKind === 'nf');
        const hasCertAttached = isgqDraft.attachments.some((a) => a.docKind === 'certificado' || !a.docKind);
        if (!hasNfAttached || !hasCertAttached) {
            const missing: string[] = [];
            if (!hasNfAttached) missing.push('Nota Fiscal (NF)');
            if (!hasCertAttached) missing.push('Certificado da Usina');
            showNotification(`❌ Anexe os documentos obrigatórios antes de finalizar: ${missing.join(' e ')}.`, 'warning');
            return;
        }

        if (measuringEquipments.length > 0 && !isgqDraft.equipmentId) {
            showNotification('Selecione o Equipamento de Medição (DSGQ 011) usado na conferência!', 'warning');
            return;
        }
        const missingSamples = isgqDraft.samples.filter((s) => !s.lotNumber.trim() || !s.measuredMm.trim());
        if (missingSamples.length > 0) {
            showNotification(
                `Preencha o Lote e a Medida (mm) de todas as ${isgqDraft.samples.length} amostra(s) obrigatórias pela Tabela 2 da ISGQ-001!`,
                'warning'
            );
            return;
        }
        if (!isgqDraft.oxidationLevel) {
            showNotification('Selecione o nível de Oxidação (Leve, Parcial ou Total) na inspeção visual.', 'warning');
            return;
        }
        if (
            isgqDraft.chemical &&
            ISGQ_STEEL_CHEMICAL_TABLE[isgqDraft.chemical.steelGrade] &&
            !isgqDraft.chemical.result
        ) {
            showNotification('Preencha todos os 4 componentes químicos (C, Mn, P, S) do Certificado da Usina.', 'warning');
            return;
        }
        if (!isgqDraft.finalVerdict) {
            showNotification('Complete todos os campos da inspeção ISGQ-001 para gerar o Laudo Final.', 'warning');
            return;
        }
        if (isgqModalRecord.lots.length === 0) {
            showNotification('Esta conferência não possui lotes para dar entrada no estoque.', 'warning');
            return;
        }

        const matchedUser =
            users.find((u) => u.id === currentUser?.id) ||
            users.find((u) => u.username?.toLowerCase() === currentUser?.username?.toLowerCase()) ||
            currentUser;
        const expectedPassword = matchedUser?.password || currentUser?.password || '';
        if (!confirmPassword.trim()) {
            setPasswordError('Digite sua senha de login para confirmar a entrada oficial no estoque.');
            return;
        }
        if (expectedPassword && confirmPassword !== expectedPassword) {
            setPasswordError('Senha incorreta! Digite a mesma senha do seu login.');
            return;
        }

        setIsSubmittingStock(true);
        try {
            const nowIso = new Date().toISOString();
            const elapsed = Math.max(1000, Date.now() - isgqStartedAtMs);
            const nextTimers = {
                ...isgqModalRecord.stageTimersMs,
                isgq001: (isgqModalRecord.stageTimersMs?.isgq001 || 0) + elapsed,
            };

            // Somente dá entrada no estoque se ainda não entrou e se não foi REPROVADO
            let enteredStock = isgqModalRecord.stockEntered;
            if (!enteredStock && isgqDraft.finalVerdict !== 'REPROVADO' && onFinalizeReceivingToStock) {
                const confPayload: ConferenceData = {
                    entryDate: isgqModalRecord.entryDate,
                    supplier: isgqModalRecord.supplier || 'Não informado',
                    nfe: isgqModalRecord.nfe || isgqModalRecord.code,
                    conferenceNumber: isgqModalRecord.conferenceNumber || isgqModalRecord.code,
                    lots: isgqModalRecord.lots.map((l, idx) => ({
                        internalLot: l.internalLot.trim() || `${isgqModalRecord.code}-${idx + 1}`,
                        supplierLot: l.supplierLot || '',
                        steelType: l.steelType || '1006',
                        runNumber: l.runNumber || '',
                        materialType: (l.materialType || isgqModalRecord.materialCategory) as any,
                        bitola: l.bitola as any,
                        productCode: l.productCode || '',
                        description: l.description || `${l.materialType} ${l.bitola}`,
                        labelWeight: Number(l.labelWeight || 0),
                        quantity: l.quantity,
                        supplier: isgqModalRecord.supplier || 'Não informado',
                    })),
                };
                await onFinalizeReceivingToStock(confPayload);
                enteredStock = true;
            }

            const updated: ReceivingProcessRecord = {
                ...isgqModalRecord,
                isgq: isgqDraft,
                stage: 'concluido',
                stageEnteredAt: nowIso,
                stageTimersMs: nextTimers,
                stockEntered: enteredStock,
                history: [
                    ...isgqModalRecord.history,
                    {
                        at: nowIso,
                        by: userName,
                        action:
                            isgqDraft.finalVerdict === 'REPROVADO'
                                ? `ISGQ-001 REPROVADO — Encerrado sem entrada no estoque`
                                : `ISGQ-001 ${isgqDraft.finalVerdict} — ${isgqModalRecord.lots.length} lote(s) lançados na Gestão de Lotes`,
                        note: `Certif.: ${isgqDraft.certificateNumber || '-'} • Laudos anexados: ${isgqDraft.attachments.length}`,
                    },
                ],
            };

            await persistStore({
                ...store,
                records: { ...store.records, [updated.id]: updated },
            });

            setIsgqModalRecord(null);
            setIsgqDraft(null);
            setConfirmPassword('');
            showNotification(
                isgqDraft.finalVerdict === 'REPROVADO'
                    ? `⚠️ ${updated.code} encerrado como REPROVADO (não entrou no estoque).`
                    : `✅ ${updated.code} finalizado! ${updated.lots.length} lote(s) entraram como Disponível na Gestão de Lotes!`,
                'success'
            );
        } catch (err: any) {
            showNotification(err?.message || 'Erro ao lançar conferência no estoque.', 'error');
        } finally {
            setIsSubmittingStock(false);
        }
    };

    const handleDeleteDraft = async (rec: ReceivingProcessRecord) => {
        if (rec.stockEntered) {
            showNotification('Esta conferência já deu entrada no estoque e não pode ser excluída por aqui.', 'warning');
            return;
        }
        if (!window.confirm(`Excluir a conferência ${rec.code} (${rec.conferenceNumber || 'Rascunho'})?`)) return;
        const nextRecords = { ...store.records };
        delete nextRecords[rec.id];
        await persistStore({ ...store, records: nextRecords });
        setDetailRecord(null);
        showNotification(`Conferência ${rec.code} removida.`, 'info');
    };

    const editorTotalWeight = lotRows.reduce((sum, l) => sum + Number(l.labelWeight || 0), 0);
    const editorTotalScaleWeight = lotRows.reduce((sum, l) => sum + Number(l.scaleWeight || 0), 0);
    const scaleDiff = editorTotalScaleWeight > 0 ? editorTotalScaleWeight - editorTotalWeight : null;

    return (
        <>
            {/* Linha Fixa: 📥 ENTRADA MATÉRIA-PRIMA alinhada com as 4 colunas do Processos ADM */}
            <div className="grid items-stretch" style={gridColsStyle}>
                {/* Bloco Colorido Fixo à Esquerda */}
                <div className="bg-gradient-to-br from-amber-600 via-orange-600 to-amber-700 text-white p-2 flex flex-col justify-between gap-1 border-r border-slate-200">
                    <div className="flex items-start justify-between gap-1">
                        <div className="min-w-0">
                            <div className="text-xs font-black tracking-tight uppercase leading-tight">
                                ENTRADA M.P.
                            </div>
                            <div className="text-[9.5px] font-semibold text-white/90 mt-0.5">
                                {activeCount} {activeCount === 1 ? 'em andamento' : 'em andamento'}
                            </div>
                        </div>
                        <span className="text-sm opacity-90 shrink-0">📥</span>
                    </div>
                    <button
                        type="button"
                        onClick={openNewReceivingModal}
                        className="w-full py-0.5 px-1.5 rounded bg-white/15 hover:bg-white/25 border border-white/25 text-white text-[9px] font-black uppercase tracking-wide transition cursor-pointer text-center"
                    >
                        + Nova Entrada
                    </button>
                </div>

                {/* Células das 4 Fases */}
                {activePhases.map((phase) => {
                    const cellRecords = allRecords.filter((r) => STAGE_TO_PHASE[r.stage] === phase);
                    const totalInCell = cellRecords.length;
                    const rawIdx = queueIdxByPhase[phase] || 0;
                    const safeIdx = totalInCell > 0 ? Math.min(rawIdx, totalInCell - 1) : 0;
                    const rec = cellRecords[safeIdx];

                    if (!rec) {
                        return (
                            <div
                                key={phase}
                                className={`${PHASE_CELL_BG[phase]} p-1.5 border-r border-slate-200/80 flex items-center justify-center min-h-[82px]`}
                            >
                                <span className="text-[10px] font-semibold text-slate-300 select-none">
                                    — {phase === 'abertura' ? 'Sem entrada' : phase === 'producao' ? 'Sem conferência ativa' : phase === 'fechamento' ? 'Sem ISGQ-001 pendente' : 'Nenhuma concluída'} —
                                </span>
                            </div>
                        );
                    }

                    const totalTimeMs =
                        (rec.stageTimersMs?.fiscal || 0) +
                        (rec.stageTimersMs?.merco || 0) +
                        (rec.stageTimersMs?.etiquetar || 0) +
                        (rec.stageTimersMs?.isgq001 || 0);

                    return (
                        <div
                            key={phase}
                            className={`${PHASE_CELL_BG[phase]} p-1.5 border-r border-slate-200/80 flex flex-col justify-between gap-1 min-h-[82px]`}
                        >
                            <div
                                className={`bg-white rounded-lg border border-slate-200 ${PHASE_CARD_ACCENT[phase]} p-2 shadow-sm hover:shadow transition flex flex-col justify-between gap-1 flex-1`}
                            >
                                <div>
                                    {/* Topo: Código + Material + Tempo */}
                                    <div className="flex items-center justify-between gap-1 mb-0.5">
                                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[9px] font-black uppercase">
                                            📥 {rec.code} • {rec.materialCategory}
                                        </span>
                                        <span className="text-[9px] font-black text-slate-500 shrink-0">
                                            {totalTimeMs > 0 ? `⏱️ ${formatDurationCompact(totalTimeMs)}` : `${rec.lots.length} lotes`}
                                        </span>
                                    </div>

                                    {/* Título: Conf / Fornecedor + Peso */}
                                    <button
                                        type="button"
                                        onClick={() => setDetailRecord(rec)}
                                        className="w-full text-left group cursor-pointer"
                                    >
                                        <div className="flex items-center justify-between gap-1">
                                            <span className="text-xs font-black text-slate-900 group-hover:text-amber-700 truncate">
                                                {rec.conferenceNumber ? `Conf. ${rec.conferenceNumber}` : rec.code}
                                                {rec.nfe ? ` • NF ${rec.nfe}` : ''}
                                            </span>
                                            <span className="text-[10px] font-extrabold text-slate-600 shrink-0">
                                                {Math.round(rec.totalLabelWeightKg).toLocaleString('pt-BR')} kg
                                            </span>
                                        </div>
                                        <div className="text-[10px] font-bold text-slate-600 truncate mt-0.5">
                                            {rec.supplier || 'Fornecedor não informado'} • {rec.lots.length} rolo(s)
                                        </div>

                                        {/* Mini pills de progresso nas etapas intermediárias */}
                                        {phase === 'producao' && (
                                            <div className="flex flex-wrap gap-1 mt-1">
                                                {(['fiscal', 'merco', 'etiquetar'] as const).map((st) => {
                                                    const orderIdx = { fiscal: 0, merco: 1, etiquetar: 2 };
                                                    const curIdx = orderIdx[rec.stage as 'fiscal' | 'merco' | 'etiquetar'] ?? 0;
                                                    const isDone = orderIdx[st] < curIdx;
                                                    const isCur = rec.stage === st;
                                                    return (
                                                        <span
                                                            key={st}
                                                            className={`px-1.5 py-0.2 rounded text-[8.5px] font-black ${
                                                                isCur
                                                                    ? 'bg-violet-600 text-white'
                                                                    : isDone
                                                                        ? 'bg-emerald-100 text-emerald-800 line-through'
                                                                        : 'bg-slate-100 text-slate-400'
                                                            }`}
                                                        >
                                                            {isDone ? '✓ ' : ''}
                                                            {TIMER_STAGE_META[st].shortLabel}
                                                        </span>
                                                    );
                                                })}
                                            </div>
                                        )}

                                        {phase === 'fechamento' && (
                                            <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[9px] font-black animate-pulse">
                                                🧪 Aguardando Inspeção ISGQ-001 + Laudo
                                            </div>
                                        )}

                                        {phase === 'concluido' && (
                                            <div className="mt-1 flex items-center gap-1.5 text-[9px] font-black">
                                                <span
                                                    className={`px-1.5 py-0.2 rounded ${
                                                        rec.isgq.finalVerdict === 'REPROVADO'
                                                            ? 'bg-rose-100 text-rose-800'
                                                            : 'bg-emerald-100 text-emerald-800'
                                                    }`}
                                                >
                                                    {rec.isgq.finalVerdict || 'APROVADO'}
                                                </span>
                                                {rec.isgq.attachments.length > 0 && (
                                                    <span className="text-sky-700">📎 {rec.isgq.attachments.length} laudo(s)</span>
                                                )}
                                            </div>
                                        )}
                                    </button>
                                </div>

                                {/* Botões de Ação */}
                                <div className="flex items-center gap-1 pt-1 border-t border-slate-100">
                                    <button
                                        type="button"
                                        onClick={() => setDetailRecord(rec)}
                                        className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 text-[10px] font-bold cursor-pointer"
                                        title="Ver detalhes, tempos e histórico"
                                    >
                                        📜
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            rec.stage === 'isgq001' || rec.stage === 'concluido'
                                                ? printIsgq001ControlPlan(rec)
                                                : printRawMaterialEntryConference(rec)
                                        }
                                        className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold cursor-pointer"
                                        title={
                                            rec.stage === 'isgq001' || rec.stage === 'concluido'
                                                ? 'Imprimir Plano de Controle ISGQ-001'
                                                : 'Imprimir Conferência de Entrada de Matéria-Prima'
                                        }
                                    >
                                        🖨️
                                    </button>

                                    {rec.stage === 'rascunho' && (
                                        <button
                                            type="button"
                                            onClick={() => openEditDraftModal(rec)}
                                            className="flex-1 py-1 px-2 rounded bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-black transition cursor-pointer truncate"
                                        >
                                            ✏️ Editar Conferência ›
                                        </button>
                                    )}

                                    {(rec.stage === 'fiscal' || rec.stage === 'merco' || rec.stage === 'etiquetar') && (
                                        <button
                                            type="button"
                                            onClick={() => openTimerStageModal(rec, rec.stage as 'fiscal' | 'merco' | 'etiquetar')}
                                            className="flex-1 py-1 px-2 rounded bg-violet-600 hover:bg-violet-500 text-white text-[10px] font-black transition cursor-pointer truncate"
                                        >
                                            ⏱️ {TIMER_STAGE_META[rec.stage].shortLabel} ›
                                        </button>
                                    )}

                                    {rec.stage === 'isgq001' && (
                                        <button
                                            type="button"
                                            onClick={() => openIsgqModal(rec)}
                                            className="flex-1 py-1 px-2 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 text-[10px] font-black transition cursor-pointer truncate"
                                        >
                                            🧪 ISGQ-001 + Laudo ›
                                        </button>
                                    )}

                                    {rec.stage === 'concluido' && (
                                        <button
                                            type="button"
                                            onClick={() => setDetailRecord(rec)}
                                            className="flex-1 py-1 px-2 rounded bg-emerald-100 hover:bg-emerald-200 text-emerald-900 text-[10px] font-black transition cursor-pointer truncate"
                                        >
                                            ✅ Ver Ficha / Laudos
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Fila quando houver mais de 1 entrada na mesma coluna */}
                            {totalInCell > 1 && (
                                <div className="flex items-center justify-between gap-1 bg-slate-900 text-white rounded-md px-1.5 py-0.5 text-[9.5px] font-black">
                                    <span>
                                        📚 Fila: +{totalInCell - 1} ({safeIdx + 1}/{totalInCell})
                                    </span>
                                    <div className="flex items-center gap-0.5">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setQueueIdxByPhase((p) => ({
                                                    ...p,
                                                    [phase]: (safeIdx - 1 + totalInCell) % totalInCell,
                                                }))
                                            }
                                            className="px-1.5 py-0.5 rounded bg-white/15 hover:bg-white/30 cursor-pointer"
                                        >
                                            ◀
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setQueueIdxByPhase((p) => ({
                                                    ...p,
                                                    [phase]: (safeIdx + 1) % totalInCell,
                                                }))
                                            }
                                            className="px-1.5 py-0.5 rounded bg-white/15 hover:bg-white/30 cursor-pointer"
                                        >
                                            ▶
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>

            {/* MODAL 1: CRIAR / EDITAR CONFERÊNCIA DE ENTRADA (COM SALVAR SEM FINALIZAR) */}
            {editorModalOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-slate-200">
                        <div className="bg-gradient-to-r from-[#0A2A3D] via-amber-700 to-orange-600 text-white px-5 py-3.5 flex items-center justify-between shrink-0">
                            <div>
                                <div className="text-[10px] font-black uppercase tracking-wider text-amber-100">
                                    Recebimento de Matéria-Prima •{' '}
                                    {editingRecordId ? store.records[editingRecordId]?.code : formatReceivingCode(store.nextSequence)}
                                </div>
                                <h2 className="text-lg font-black !text-white">
                                    📥 {editingRecordId ? 'Editar Conferência (Rascunho)' : 'Nova Entrada de Matéria-Prima'}
                                </h2>
                            </div>
                            <button
                                type="button"
                                onClick={() => setEditorModalOpen(false)}
                                className="text-white/80 hover:text-white text-2xl font-black px-2 cursor-pointer"
                            >
                                ×
                            </button>
                        </div>

                        <div className="p-5 overflow-y-auto space-y-4 flex-1">
                            {editorStep === 'material' ? (
                                <div className="space-y-4 py-2">
                                    <div>
                                        <div className="text-xs font-black uppercase text-amber-700">
                                            Passo 1 • Tipo de Material
                                        </div>
                                        <h3 className="text-base font-black text-slate-900 mt-0.5">
                                            Qual material está entrando nesta conferência?
                                        </h3>
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                        {([
                                            { id: 'Fio Máquina', emoji: '🧵', desc: 'Fio Máquina (5,50 / 6,35 / 6,50mm...)' },
                                            { id: 'CA-60', emoji: '🔩', desc: 'CA-60 comprado / semi-acabado' },
                                            { id: 'Outros', emoji: '📦', desc: 'Outros insumos / materiais' },
                                        ] as const).map((opt) => (
                                            <button
                                                key={opt.id}
                                                type="button"
                                                onClick={() => {
                                                    setMatCategory(opt.id);
                                                    setLotRows([createBlankLotRow(opt.id)]);
                                                    setEditorStep('form');
                                                }}
                                                className="p-5 rounded-2xl border-2 border-slate-200 hover:border-amber-500 hover:bg-amber-50/50 text-left transition cursor-pointer flex flex-col gap-1.5"
                                            >
                                                <span className="text-3xl">{opt.emoji}</span>
                                                <span className="text-base font-black text-slate-900">{opt.id}</span>
                                                <span className="text-xs font-semibold text-slate-500">{opt.desc}</span>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            ) : (
                                <>
                                    {/* Cabeçalho da Conferência */}
                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-slate-50 p-3 rounded-xl border border-slate-200">
                                        <div>
                                            <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Data</label>
                                            <input
                                                type="date"
                                                value={entryDate}
                                                onChange={(e) => setEntryDate(e.target.value)}
                                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold bg-white"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Fornecedor</label>
                                            <input
                                                type="text"
                                                value={supplier}
                                                onChange={(e) => setSupplier(e.target.value)}
                                                placeholder="Ex: CSN / Ita Aços RJ"
                                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold bg-white"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">NFe</label>
                                            <input
                                                type="text"
                                                value={nfe}
                                                onChange={(e) => setNfe(e.target.value)}
                                                placeholder="Nº Nota"
                                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold bg-white"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">Nº Conf.</label>
                                            <input
                                                type="text"
                                                value={confNumber}
                                                onChange={(e) => setConfNumber(e.target.value)}
                                                placeholder="Ex: 001425"
                                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold bg-white"
                                            />
                                        </div>
                                    </div>

                                    {/* Tabela de Lotes / Rolos */}
                                    <div className="border border-slate-200 rounded-xl overflow-hidden">
                                        <div className="bg-slate-100 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-black text-slate-700">
                                            <span>
                                                Lotes / Rolos ({matCategory}) — {lotRows.length} linha(s) • Etiqueta:{' '}
                                                <strong className="text-slate-950">{Math.round(editorTotalWeight).toLocaleString('pt-BR')} kg</strong>
                                                {editorTotalScaleWeight > 0 && (
                                                    <>
                                                        {' '}• ⚖️ Balança:{' '}
                                                        <strong className="text-amber-900">{Math.round(editorTotalScaleWeight).toLocaleString('pt-BR')} kg</strong>
                                                    </>
                                                )}
                                                {scaleDiff !== null && (
                                                    <span className={`ml-2 px-1.5 py-0.5 rounded text-[10px] ${Math.abs(scaleDiff) > 50 ? 'bg-amber-200 text-amber-950' : 'bg-emerald-100 text-emerald-800'}`}>
                                                        Dif.: {scaleDiff > 0 ? `+${Math.round(scaleDiff)}` : Math.round(scaleDiff)} kg
                                                    </span>
                                                )}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => setEditorStep('material')}
                                                className="text-amber-700 hover:underline cursor-pointer"
                                            >
                                                Trocar material
                                            </button>
                                        </div>

                                        <div className="overflow-x-auto">
                                            <table className="w-full text-xs">
                                                <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase text-slate-500">
                                                    <tr>
                                                        <th className="p-2 text-left">Lote Fornecedor <span className="font-normal opacity-75">(Opc.)</span></th>
                                                        <th className="p-2 text-left">Tipo Aço</th>
                                                        <th className="p-2 text-left">Corrida</th>
                                                        <th className="p-2 text-left">Bitola / Produto</th>
                                                        <th className="p-2 text-right">Peso Etiqueta (kg)</th>
                                                        <th className="p-2 text-right text-amber-700">⚖️ Peso Balança (kg)</th>
                                                        <th className="p-2 w-8"></th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100">
                                                    {lotRows.map((row, idx) => (
                                                        <tr key={row.id}>
                                                            <td className="p-1.5 min-w-[130px]">
                                                                <input
                                                                    type="text"
                                                                    value={row.supplierLot || ''}
                                                                    onChange={(e) => {
                                                                        const val = e.target.value;
                                                                        setLotRows((prev) =>
                                                                            prev.map((r, i) => (i === idx ? { ...r, supplierLot: val } : r))
                                                                        );
                                                                    }}
                                                                    placeholder="Ex: Ita Aços RJ"
                                                                    className="w-full px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-bold"
                                                                />
                                                            </td>
                                                            <td className="p-1.5 w-20">
                                                                <select
                                                                    value={row.steelType}
                                                                    onChange={(e) => {
                                                                        const val = e.target.value;
                                                                        setLotRows((prev) =>
                                                                            prev.map((r, i) => (i === idx ? { ...r, steelType: val } : r))
                                                                        );
                                                                    }}
                                                                    className="w-full px-1.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold bg-white"
                                                                >
                                                                    <option value="1006">1006</option>
                                                                    <option value="1008">1008</option>
                                                                    <option value="1010">1010</option>
                                                                    <option value="1020">1020</option>
                                                                    <option value="CA-60">CA-60</option>
                                                                </select>
                                                            </td>
                                                            <td className="p-1.5 min-w-[110px]">
                                                                <input
                                                                    type="text"
                                                                    value={row.runNumber}
                                                                    onChange={(e) => {
                                                                        const val = e.target.value;
                                                                        setLotRows((prev) =>
                                                                            prev.map((r, i) => (i === idx ? { ...r, runNumber: val } : r))
                                                                        );
                                                                    }}
                                                                    placeholder="Nº Corrida"
                                                                    className="w-full px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold"
                                                                />
                                                            </td>
                                                            <td className="p-1.5 min-w-[170px]">
                                                                <select
                                                                    value={`${row.bitola}||${row.productCode || ''}`}
                                                                    onChange={(e) => {
                                                                        const [bit, pCode] = e.target.value.split('||');
                                                                        const g = bitolaOptionsForCategory.find(
                                                                            (x) => x.gauge === bit && (x.productCode || '') === (pCode || '')
                                                                        );
                                                                        setLotRows((prev) =>
                                                                            prev.map((r, i) =>
                                                                                i === idx
                                                                                    ? {
                                                                                          ...r,
                                                                                          bitola: bit,
                                                                                          productCode: g?.productCode || '',
                                                                                          description: g?.description || `${r.materialType} ${bit}`,
                                                                                      }
                                                                                    : r
                                                                            )
                                                                        );
                                                                    }}
                                                                    className="w-full px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-bold bg-white"
                                                                >
                                                                    {bitolaOptionsForCategory.map((g) => (
                                                                        <option key={g.id} value={`${g.gauge}||${g.productCode || ''}`}>
                                                                            {g.gauge} mm {g.productCode ? `[${g.productCode}]` : ''} — {g.description || g.materialType}
                                                                        </option>
                                                                    ))}
                                                                </select>
                                                            </td>
                                                            <td className="p-1.5 w-28">
                                                                <input
                                                                    type="number"
                                                                    value={row.labelWeight || ''}
                                                                    onChange={(e) => {
                                                                        const val = Number(e.target.value || 0);
                                                                        setLotRows((prev) =>
                                                                            prev.map((r, i) => (i === idx ? { ...r, labelWeight: val } : r))
                                                                        );
                                                                    }}
                                                                    placeholder="kg"
                                                                    className="w-full px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-black text-right"
                                                                />
                                                            </td>
                                                            <td className="p-1.5 w-28">
                                                                <input
                                                                    type="number"
                                                                    value={row.scaleWeight || ''}
                                                                    onChange={(e) => {
                                                                        const val = Number(e.target.value || 0);
                                                                        setLotRows((prev) =>
                                                                            prev.map((r, i) => (i === idx ? { ...r, scaleWeight: val } : r))
                                                                        );
                                                                    }}
                                                                    placeholder="Balança kg"
                                                                    className="w-full px-2 py-1.5 rounded-lg border-2 border-amber-300 text-xs font-black text-right bg-amber-50/40"
                                                                />
                                                            </td>
                                                            <td className="p-1.5 text-center">
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        setLotRows((prev) =>
                                                                            prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev
                                                                        )
                                                                    }
                                                                    className="text-rose-500 hover:text-rose-700 font-black cursor-pointer"
                                                                    title="Remover linha"
                                                                >
                                                                    🗑️
                                                                </button>
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>

                                        <div className="bg-slate-50 border-t border-slate-200 p-2 text-center">
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setLotRows((prev) => [...prev, createBlankLotRow(matCategory, prev[prev.length - 1])])
                                                }
                                                className="px-4 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-xs font-black cursor-pointer"
                                            >
                                                + Adicionar Rolo / Peça
                                            </button>
                                        </div>
                                    </div>

                                    <div>
                                        <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                                            Observação (Opcional)
                                        </label>
                                        <input
                                            type="text"
                                            value={editorNotes}
                                            onChange={(e) => setEditorNotes(e.target.value)}
                                            placeholder="Ex: Descarregando no pátio 2, aguardando restante dos rolos..."
                                            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                                        />
                                    </div>

                                    <div className="bg-sky-50 border border-sky-200 rounded-xl p-2.5 text-[11px] font-semibold text-sky-900">
                                        ℹ️ O <strong>Lote Interno</strong> será preenchido na etapa <strong>3. Gerar Lote (MERCO)</strong>. Ao avançar agora, o sistema gera a <strong>Conferência de Entrada</strong> para impressão e os lotes só entram na Gestão de Lotes após a <strong>Inspeção ISGQ-001 aprovada</strong>.
                                    </div>

                                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                                        <button
                                            type="button"
                                            onClick={() => setEditorModalOpen(false)}
                                            className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-black cursor-pointer"
                                        >
                                            Cancelar
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleSaveConferenceDraft(false)}
                                            className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-black cursor-pointer"
                                        >
                                            💾 Salvar sem Finalizar (Rascunho)
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleSaveConferenceDraft(true)}
                                            className="px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-black shadow-md cursor-pointer"
                                        >
                                            ✅ Avançar p/ 2. Fiscal (Logística) ›
                                        </button>
                                    </div>
                                </>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL 2: CONTROLE DE TEMPO DAS ETAPAS (FISCAL / MERCO / ETIQUETAR) */}
            {timerModal && (() => {
                const meta = TIMER_STAGE_META[timerModal.stage];
                const isMerco = timerModal.stage === 'merco';
                const sessionMs = Math.max(0, nowTick - timerModal.startedAtMs);
                const accumulatedMs = (timerModal.record.stageTimersMs?.[timerModal.stage] || 0) + sessionMs;
                const formatClock = (ms: number) => {
                    const tot = Math.floor(ms / 1000);
                    const h = String(Math.floor(tot / 3600)).padStart(2, '0');
                    const m = String(Math.floor((tot % 3600) / 60)).padStart(2, '0');
                    const s = String(tot % 60).padStart(2, '0');
                    return `${h}:${m}:${s}`;
                };
                const filledMercoCount = timerModal.mercoLotsDraft.filter((l) => l.internalLot.trim().length > 0).length;
                const totalMercoCount = timerModal.mercoLotsDraft.length;
                const allMercoFilled = totalMercoCount > 0 && filledMercoCount === totalMercoCount;
                const mercoTotalLabel = timerModal.mercoLotsDraft.reduce((s, l) => s + Number(l.labelWeight || 0), 0);
                const mercoTotalScale = timerModal.mercoLotsDraft.reduce((s, l) => s + Number(l.scaleWeight || 0), 0);

                return (
                    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
                        <div
                            className={`bg-white rounded-2xl shadow-2xl ${
                                isMerco ? 'max-w-5xl' : 'max-w-xl'
                            } w-full max-h-[92vh] flex flex-col overflow-hidden border border-slate-200`}
                        >
                            <div className="bg-gradient-to-r from-violet-700 to-indigo-700 text-white px-5 py-3.5 flex items-center justify-between gap-3 shrink-0">
                                <div>
                                    <div className="text-[10px] font-black uppercase tracking-wider text-violet-200">
                                        {timerModal.record.code} • Conf. {timerModal.record.conferenceNumber || '-'} • NF {timerModal.record.nfe || '-'}
                                    </div>
                                    <h2 className="text-lg font-black !text-white">
                                        {meta.emoji} {meta.title}
                                    </h2>
                                </div>
                                <div className="flex items-center gap-2.5">
                                    {isMerco && (
                                        <div className="px-3 py-1 rounded-xl bg-slate-950/60 border border-white/20 text-right">
                                            <div className="text-[8.5px] font-black uppercase text-violet-200 leading-none">
                                                ⏱️ Tempo MERCO
                                            </div>
                                            <div className="text-sm font-black font-mono text-emerald-400 leading-tight mt-0.5">
                                                {formatClock(accumulatedMs)}
                                            </div>
                                        </div>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => handleCloseTimerStage(false)}
                                        className="text-white/80 hover:text-white text-2xl font-black px-2 cursor-pointer"
                                    >
                                        ×
                                    </button>
                                </div>
                            </div>

                            <div className="p-5 overflow-y-auto space-y-4 flex-1">
                                {!isMerco ? (
                                    <>
                                        <p className="text-xs font-semibold text-slate-600">{meta.description}</p>
                                        {/* Cronômetro Ao Vivo Grande (Fiscal / Etiquetar) */}
                                        <div className="bg-slate-900 text-white rounded-2xl p-5 text-center space-y-1">
                                            <div className="text-[10px] font-black uppercase tracking-widest text-violet-300">
                                                ⏱️ Tempo Registrado Nesta Etapa
                                            </div>
                                            <div className="text-4xl font-black font-mono tracking-wider text-emerald-400">
                                                {formatClock(accumulatedMs)}
                                            </div>
                                            <div className="text-[11px] font-semibold text-slate-400">
                                                Sessão atual: {formatClock(sessionMs)}
                                            </div>
                                        </div>
                                    </>
                                ) : (
                                    <>
                                        {/* Cabeçalho Somente Leitura da Conferência */}
                                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs">
                                            <div>
                                                <div className="text-[9.5px] font-black uppercase text-slate-500">Data</div>
                                                <div className="font-black text-slate-900">
                                                    {timerModal.record.entryDate
                                                        ? timerModal.record.entryDate.split('-').reverse().join('/')
                                                        : '-'}
                                                </div>
                                            </div>
                                            <div>
                                                <div className="text-[9.5px] font-black uppercase text-slate-500">Fornecedor</div>
                                                <div className="font-black text-slate-900 truncate">{timerModal.record.supplier || '-'}</div>
                                            </div>
                                            <div>
                                                <div className="text-[9.5px] font-black uppercase text-slate-500">NFe</div>
                                                <div className="font-black text-slate-900">{timerModal.record.nfe || '-'}</div>
                                            </div>
                                            <div>
                                                <div className="text-[9.5px] font-black uppercase text-slate-500">Nº Conferência</div>
                                                <div className="font-black text-violet-800">{timerModal.record.conferenceNumber || '-'}</div>
                                            </div>
                                            <div>
                                                <div className="text-[9.5px] font-black uppercase text-slate-500">Peso Total</div>
                                                <div className="font-black text-slate-900">
                                                    {Math.round(mercoTotalLabel).toLocaleString('pt-BR')} kg
                                                    {mercoTotalScale > 0 && (
                                                        <span className="text-[10px] text-amber-700 ml-1">
                                                            (Bal: {Math.round(mercoTotalScale).toLocaleString('pt-BR')})
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>

                                        {/* Tabela da Conferência Somente Leitura + Campo Editável de Lote Interno (MERCO) */}
                                        <div className="border border-slate-200 rounded-xl overflow-hidden">
                                            <div className="bg-slate-100 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                                                <span className="font-black text-slate-800">
                                                    🔒 Conferência (Somente Leitura) — Digite apenas o <strong>Nº Lote Interno (MERCO)</strong> de cada rolo:
                                                </span>
                                                <span
                                                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-black ${
                                                        allMercoFilled
                                                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                                            : 'bg-amber-100 text-amber-900 border border-amber-300'
                                                    }`}
                                                >
                                                    {allMercoFilled ? '✅ ' : '⏳ '}
                                                    Preenchidos: {filledMercoCount}/{totalMercoCount} rolos
                                                </span>
                                            </div>
                                            <div className="overflow-x-auto max-h-[46vh]">
                                                <table className="w-full text-xs">
                                                    <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase text-slate-500 sticky top-0">
                                                        <tr>
                                                            <th className="p-2 text-center w-8">#</th>
                                                            <th className="p-2 text-left">Lote Fornecedor</th>
                                                            <th className="p-2 text-center">Aço</th>
                                                            <th className="p-2 text-left">Corrida</th>
                                                            <th className="p-2 text-left">Bitola / Produto</th>
                                                            <th className="p-2 text-right">Peso Etiq.</th>
                                                            <th className="p-2 text-right">⚖️ Balança</th>
                                                            <th className="p-2 text-left bg-violet-50 text-violet-900 min-w-[165px]">
                                                                🏷️ Nº Lote Interno (MERCO) *
                                                            </th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-slate-100 bg-white">
                                                        {timerModal.mercoLotsDraft.map((lot, idx) => (
                                                            <tr key={lot.id} className={lot.internalLot.trim() ? 'bg-emerald-50/30' : ''}>
                                                                <td className="p-2 text-center font-black text-slate-400">{idx + 1}</td>
                                                                <td className="p-2 font-bold text-slate-700">{lot.supplierLot || '—'}</td>
                                                                <td className="p-2 text-center font-bold text-slate-600">{lot.steelType || '-'}</td>
                                                                <td className="p-2 font-bold text-slate-700">{lot.runNumber || '—'}</td>
                                                                <td className="p-2 font-semibold text-slate-700">
                                                                    {lot.bitola} mm {lot.productCode ? `[${lot.productCode}]` : ''}
                                                                </td>
                                                                <td className="p-2 text-right font-black text-slate-900">
                                                                    {Math.round(lot.labelWeight || 0).toLocaleString('pt-BR')} kg
                                                                </td>
                                                                <td className="p-2 text-right font-bold text-amber-800">
                                                                    {lot.scaleWeight ? `${Math.round(lot.scaleWeight).toLocaleString('pt-BR')} kg` : '—'}
                                                                </td>
                                                                <td className="p-1.5 bg-violet-50/60">
                                                                    <input
                                                                        type="text"
                                                                        value={lot.internalLot}
                                                                        onChange={(e) => {
                                                                            const val = e.target.value;
                                                                            setTimerModal((prev) =>
                                                                                prev
                                                                                    ? {
                                                                                          ...prev,
                                                                                          mercoLotsDraft: prev.mercoLotsDraft.map((l, i) =>
                                                                                              i === idx ? { ...l, internalLot: val } : l
                                                                                          ),
                                                                                      }
                                                                                    : null
                                                                            );
                                                                        }}
                                                                        placeholder={`Lote Merco #${idx + 1}`}
                                                                        className={`w-full px-2.5 py-1.5 rounded-lg border-2 font-black text-slate-950 bg-white focus:outline-none focus:ring-2 focus:ring-violet-500 ${
                                                                            lot.internalLot.trim()
                                                                                ? 'border-emerald-400'
                                                                                : 'border-violet-300'
                                                                        }`}
                                                                    />
                                                                </td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </div>
                                    </>
                                )}

                                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                                    <button
                                        type="button"
                                        onClick={() => handleCloseTimerStage(false)}
                                        className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-black cursor-pointer"
                                    >
                                        ⏸️ Voltar sem Finalizar
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleCloseTimerStage(true)}
                                        className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black shadow-md cursor-pointer"
                                    >
                                        ✅ Concluir → {meta.nextLabel} ›
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                );
            })()}

            {/* MODAL 3: PLANO DE CONTROLE ISGQ-001 + ANEXAR LAUDO + ENTRADA FINAL NO ESTOQUE */}
            {isgqModalRecord && isgqDraft && (
                <div className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full max-h-[93vh] flex flex-col overflow-hidden border border-slate-200">
                        <div className="bg-gradient-to-r from-[#002060] via-blue-900 to-indigo-800 text-white px-5 py-3.5 flex items-center justify-between gap-2 shrink-0">
                            <div>
                                <div className="text-[10px] font-black uppercase tracking-wider text-blue-200">
                                    ISGQ 001 • {isgqModalRecord.code} • Conf. {isgqModalRecord.conferenceNumber || '-'} • NF {isgqModalRecord.nfe || '-'}
                                </div>
                                <h2 className="text-lg font-black !text-white">
                                    🧪 Plano de Controle — Recebimento de Matéria-Prima
                                </h2>
                            </div>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={handleOpenOfficialIsgq001Doc}
                                    className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white text-[11px] font-black cursor-pointer"
                                    title="Abrir documento oficial ISGQ 001 cadastrado no SGQ"
                                >
                                    📄 Abrir ISGQ 001 (SGQ)
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setIsgqModalRecord(null);
                                        setIsgqDraft(null);
                                    }}
                                    className="text-white/80 hover:text-white text-2xl font-black px-2 cursor-pointer"
                                >
                                    ×
                                </button>
                            </div>
                        </div>

                        <form onSubmit={handleFinalizeReceivingAll} className="p-5 overflow-y-auto space-y-4 flex-1">
                            {/* Dados da Ficha Oficial */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs">
                                <div>
                                    <div className="text-[10px] font-black uppercase text-slate-500">Material / Fornecedor</div>
                                    <div className="font-black text-slate-900 truncate">
                                        {isgqModalRecord.materialCategory} • {isgqModalRecord.supplier}
                                    </div>
                                </div>
                                <div>
                                    <div className="text-[10px] font-black uppercase text-slate-500">Peso Total / Balança</div>
                                    <div className="font-black text-slate-900">
                                        {Math.round(isgqModalRecord.totalLabelWeightKg).toLocaleString('pt-BR')} kg
                                        {isgqModalRecord.scaleWeightKg
                                            ? ` (Bal.: ${Math.round(isgqModalRecord.scaleWeightKg).toLocaleString('pt-BR')} kg)`
                                            : ''}
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-rose-700 mb-0.5">
                                        Nº Certificado *
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={isgqDraft.certificateNumber}
                                        onChange={(e) => setIsgqDraft({ ...isgqDraft, certificateNumber: e.target.value })}
                                        placeholder="Obrigatório (Nº Certif. Usina)"
                                        className={`w-full px-2 py-1 rounded-lg border-2 text-xs font-black bg-white ${
                                            isgqDraft.certificateNumber.trim()
                                                ? 'border-emerald-400'
                                                : 'border-rose-300'
                                        }`}
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-0.5">Norma</label>
                                    <input
                                        type="text"
                                        value={isgqDraft.norma}
                                        onChange={(e) => setIsgqDraft({ ...isgqDraft, norma: e.target.value })}
                                        className="w-full px-2 py-1 rounded-lg border border-slate-300 text-xs font-bold bg-white"
                                    />
                                </div>
                            </div>

                            {/* 1. DIÂMETRO NOMINAL (PAQUÍMETRO) — QUANTIDADE TRAVADA PELA TABELA 2 + EQUIPAMENTO DSGQ 011 + APROVAÇÃO AUTOMÁTICA NBR 6354 */}
                            <div className="border border-slate-200 rounded-xl overflow-hidden">
                                <div className="bg-[#002060] text-white px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <span className="font-black uppercase">
                                        📏 Diâmetro Nominal (NBR 6354) — 🔒 Travado em {isgqDraft.samples.length}{' '}
                                        {isgqDraft.samples.length === 1 ? 'amostra obrigatória' : 'amostras obrigatórias'} ({isgqModalRecord.lots.length} rolo(s))
                                    </span>
                                    <div className="flex items-center gap-2">
                                        <span className="text-[10px] font-black uppercase text-blue-200">
                                            Equipamento (DSGQ 011):
                                        </span>
                                        <select
                                            value={isgqDraft.equipmentId || ''}
                                            onChange={(e) => {
                                                const eq = measuringEquipments.find((x) => x.id === e.target.value);
                                                setIsgqDraft({
                                                    ...isgqDraft,
                                                    equipmentId: eq?.id || '',
                                                    equipmentCode: eq?.code || '',
                                                    equipmentName: eq?.name || '',
                                                    equipmentCertificate: eq?.certificateNumber || '',
                                                });
                                            }}
                                            className="px-2.5 py-1 rounded-lg bg-white text-slate-900 text-[11px] font-black max-w-[270px]"
                                        >
                                            <option value="">— Selecione o instrumento —</option>
                                            {measuringEquipments.map((eq) => {
                                                const st = getEquipmentCalibrationStatus(eq);
                                                const blocked = st.status === 'VENCIDO' || st.status === 'INAPTO';
                                                return (
                                                    <option key={eq.id} value={eq.id} disabled={blocked}>
                                                        {eq.code} — {eq.name} ({blocked ? `🚨 ${st.label}` : `✅ Val. ${formatYmdBr(eq.nextCalibrationDate)}`})
                                                    </option>
                                                );
                                            })}
                                        </select>
                                    </div>
                                </div>

                                <div className="divide-y divide-slate-100 bg-white">
                                    {isgqDraft.samples.map((smp, idx) => {
                                        const matchedLot = isgqModalRecord.lots.find(
                                            (l) => l.internalLot === smp.lotNumber || l.supplierLot === smp.lotNumber
                                        );
                                        const bitolaRef = matchedLot?.bitola || isgqModalRecord.lots[0]?.bitola || '5.50';
                                        const limits = getDiameterLimitsForBitola(bitolaRef);
                                        const chosenElsewhere = new Set(
                                            isgqDraft.samples
                                                .filter((_, i) => i !== idx)
                                                .map((x) => x.lotNumber)
                                                .filter(Boolean)
                                        );

                                        return (
                                            <div key={smp.id} className="px-3 py-2 grid grid-cols-12 gap-2 items-center text-xs">
                                                <div className="col-span-1 font-black text-slate-500">#{idx + 1}</div>
                                                <div className="col-span-4">
                                                    <select
                                                        value={smp.lotNumber}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            const next = {
                                                                ...isgqDraft,
                                                                samples: isgqDraft.samples.map((s, i) =>
                                                                    i === idx ? { ...s, lotNumber: val } : s
                                                                ),
                                                            };
                                                            setIsgqDraft(recomputeIsgqDraft(next, isgqModalRecord.lots));
                                                        }}
                                                        className="w-full px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-bold bg-white"
                                                    >
                                                        <option value="">— Selecione o Lote —</option>
                                                        {isgqModalRecord.lots.map((l) => {
                                                            const lotVal = l.internalLot || l.supplierLot || l.id;
                                                            const disabled =
                                                                isgqModalRecord.lots.length >= isgqDraft.samples.length &&
                                                                chosenElsewhere.has(lotVal);
                                                            return (
                                                                <option key={l.id} value={lotVal} disabled={disabled}>
                                                                    Lote {lotVal} (Ø {l.bitola} mm • {Math.round(l.labelWeight)} kg)
                                                                    {disabled ? ' [já escolhido]' : ''}
                                                                </option>
                                                            );
                                                        })}
                                                    </select>
                                                </div>
                                                <div className="col-span-4">
                                                    <input
                                                        type="text"
                                                        inputMode="decimal"
                                                        value={smp.measuredMm}
                                                        onChange={(e) => {
                                                            const val = e.target.value;
                                                            const next = {
                                                                ...isgqDraft,
                                                                samples: isgqDraft.samples.map((s, i) =>
                                                                    i === idx ? { ...s, measuredMm: val } : s
                                                                ),
                                                            };
                                                            setIsgqDraft(recomputeIsgqDraft(next, isgqModalRecord.lots));
                                                        }}
                                                        placeholder={
                                                            limits
                                                                ? `Medida mm (${limits.min.toFixed(1).replace('.', ',')} a ${limits.max.toFixed(1).replace('.', ',')})`
                                                                : 'Medida (mm)'
                                                        }
                                                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-black"
                                                    />
                                                    {limits && (
                                                        <div className="text-[9.5px] font-bold text-slate-500 mt-0.5">
                                                            NBR 6354 (Ø {limits.nominal}mm): Mín {limits.min.toFixed(1).replace('.', ',')} • Máx {limits.max.toFixed(1).replace('.', ',')} mm
                                                        </div>
                                                    )}
                                                </div>
                                                <div className="col-span-3 text-right">
                                                    {smp.result === 'APROVADO' ? (
                                                        <span className="inline-block px-2.5 py-1 rounded-lg bg-emerald-100 border border-emerald-300 text-emerald-800 text-[11px] font-black">
                                                            ✅ APROVADO
                                                        </span>
                                                    ) : smp.result === 'REPROVADO' ? (
                                                        <span className="inline-block px-2.5 py-1 rounded-lg bg-rose-100 border border-rose-300 text-rose-800 text-[11px] font-black animate-pulse">
                                                            ❌ FORA DA NORMA
                                                        </span>
                                                    ) : (
                                                        <span className="inline-block px-2.5 py-1 rounded-lg bg-slate-100 text-slate-400 text-[10px] font-bold">
                                                            Aguardando medida
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* 2. COMPOSIÇÃO QUÍMICA (CERTIFICADO USINA × TABELA ISGQ-001) */}
                            {isgqDraft.chemical && (() => {
                                const chem = isgqDraft.chemical;
                                const spec = ISGQ_STEEL_CHEMICAL_TABLE[chem.steelGrade];
                                const updateChem = (patch: Partial<IsgqChemicalCheck>) => {
                                    const next = {
                                        ...isgqDraft,
                                        chemical: { ...chem, ...patch },
                                    };
                                    setIsgqDraft(recomputeIsgqDraft(next, isgqModalRecord.lots));
                                };
                                return (
                                    <div className="border border-slate-200 rounded-xl overflow-hidden">
                                        <div className="bg-indigo-900 text-white px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                                            <div className="flex items-center gap-2">
                                                <span className="font-black uppercase">
                                                    ⚗️ Composição Química (Certificado Usina × ISGQ-001)
                                                </span>
                                                <select
                                                    value={chem.steelGrade}
                                                    onChange={(e) => updateChem({ steelGrade: e.target.value })}
                                                    className="px-2 py-0.5 rounded bg-white text-slate-900 text-[11px] font-black"
                                                >
                                                    {Object.keys(ISGQ_STEEL_CHEMICAL_TABLE).map((g) => (
                                                        <option key={g} value={g}>
                                                            Aço {g}
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>
                                            <span
                                                className={`px-2 py-0.5 rounded text-[10px] font-black ${
                                                    chem.result === 'APROVADO'
                                                        ? 'bg-emerald-400 text-slate-950'
                                                        : chem.result === 'REPROVADO'
                                                            ? 'bg-rose-500 text-white'
                                                            : 'bg-white/15 text-indigo-100'
                                                }`}
                                            >
                                                {chem.result || 'Preencha C, Mn, P, S'}
                                            </span>
                                        </div>

                                        <div className="p-3 bg-white grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                                            {[
                                                {
                                                    key: 'cValue' as const,
                                                    ok: chem.cOk,
                                                    label: 'Carbono (C %)',
                                                    limit: spec
                                                        ? spec.cMin !== undefined
                                                            ? `${spec.cMin.toFixed(2).replace('.', ',')} – ${spec.cMax.toFixed(2).replace('.', ',')}`
                                                            : `máx. ${spec.cMax.toFixed(2).replace('.', ',')}`
                                                        : '-',
                                                },
                                                {
                                                    key: 'mnValue' as const,
                                                    ok: chem.mnOk,
                                                    label: 'Manganês (Mn %)',
                                                    limit: spec
                                                        ? spec.mnMin !== undefined
                                                            ? `${spec.mnMin.toFixed(2).replace('.', ',')} – ${spec.mnMax.toFixed(2).replace('.', ',')}`
                                                            : `máx. ${spec.mnMax.toFixed(2).replace('.', ',')}`
                                                        : '-',
                                                },
                                                {
                                                    key: 'pValue' as const,
                                                    ok: chem.pOk,
                                                    label: 'Fósforo (P %)',
                                                    limit: spec ? `máx. ${spec.pMax.toFixed(3).replace('.', ',')}` : '-',
                                                },
                                                {
                                                    key: 'sValue' as const,
                                                    ok: chem.sOk,
                                                    label: 'Enxofre (S %)',
                                                    limit: spec ? `máx. ${spec.sMax.toFixed(3).replace('.', ',')}` : '-',
                                                },
                                            ].map((el) => (
                                                <div key={el.key} className="space-y-1">
                                                    <div className="flex items-center justify-between">
                                                        <label className="text-[10px] font-black uppercase text-slate-600">
                                                            {el.label}
                                                        </label>
                                                        {el.ok === true && (
                                                            <span className="text-[10px] font-black text-emerald-700">✅ OK</span>
                                                        )}
                                                        {el.ok === false && (
                                                            <span className="text-[10px] font-black text-rose-600">❌ FORA</span>
                                                        )}
                                                    </div>
                                                    <input
                                                        type="text"
                                                        inputMode="decimal"
                                                        value={chem[el.key]}
                                                        onChange={(e) => updateChem({ [el.key]: e.target.value })}
                                                        placeholder="Ex: 0,06"
                                                        className={`w-full px-2.5 py-1.5 rounded-lg border-2 text-xs font-black ${
                                                            el.ok === true
                                                                ? 'border-emerald-400 bg-emerald-50/40'
                                                                : el.ok === false
                                                                    ? 'border-rose-400 bg-rose-50/50 text-rose-800'
                                                                    : 'border-slate-300 bg-white'
                                                        }`}
                                                    />
                                                    <div className="text-[9.5px] font-bold text-slate-500">
                                                        ISGQ ({chem.steelGrade}): {el.limit}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                );
                            })()}

                            {/* 3. ACABAMENTO VISUAL (OXIDAÇÃO + NBR 6330) + LAUDO FINAL AUTOMÁTICO */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="border border-slate-200 rounded-xl p-3 space-y-2.5">
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-black uppercase text-slate-700">
                                            👁️ Oxidação & Superfície (NBR 6330)
                                        </span>
                                        {isgqDraft.visualResult && (
                                            <span
                                                className={`px-2 py-0.5 rounded text-[10px] font-black ${
                                                    isgqDraft.visualResult === 'APROVADO'
                                                        ? 'bg-emerald-100 text-emerald-800'
                                                        : 'bg-rose-100 text-rose-800'
                                                }`}
                                            >
                                                {isgqDraft.visualResult}
                                            </span>
                                        )}
                                    </div>
                                    <div className="grid grid-cols-3 gap-1.5">
                                        {([
                                            { id: 'Leve', sub: 'Aprovado' },
                                            { id: 'Parcial', sub: 'Aprovado' },
                                            { id: 'Total', sub: 'Reprovado' },
                                        ] as const).map((ox) => (
                                            <button
                                                key={ox.id}
                                                type="button"
                                                onClick={() =>
                                                    setIsgqDraft(
                                                        recomputeIsgqDraft(
                                                            { ...isgqDraft, oxidationLevel: ox.id },
                                                            isgqModalRecord.lots
                                                        )
                                                    )
                                                }
                                                className={`py-1.5 px-2 rounded-lg text-xs font-black border cursor-pointer flex flex-col items-center ${
                                                    isgqDraft.oxidationLevel === ox.id
                                                        ? ox.id === 'Total'
                                                            ? 'bg-rose-600 text-white border-rose-600'
                                                            : 'bg-emerald-600 text-white border-emerald-600'
                                                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                                                }`}
                                            >
                                                <span>{ox.id}</span>
                                                <span className="text-[9px] opacity-80 font-bold">{ox.sub}</span>
                                            </button>
                                        ))}
                                    </div>
                                    <div className="pt-1 border-t border-slate-100">
                                        <div className="text-[9.5px] font-black uppercase text-slate-500 mb-1">
                                            Defeitos superficiais (marque apenas se houver):
                                        </div>
                                        <div className="flex flex-wrap gap-1.5">
                                            {SURFACE_DEFECTS_NBR6330.map((def) => {
                                                const active = (isgqDraft.surfaceDefects || []).includes(def);
                                                return (
                                                    <button
                                                        key={def}
                                                        type="button"
                                                        onClick={() => {
                                                            const cur = isgqDraft.surfaceDefects || [];
                                                            const nextDefs = active
                                                                ? cur.filter((x) => x !== def)
                                                                : [...cur, def];
                                                            setIsgqDraft(
                                                                recomputeIsgqDraft(
                                                                    { ...isgqDraft, surfaceDefects: nextDefs },
                                                                    isgqModalRecord.lots
                                                                )
                                                            );
                                                        }}
                                                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer ${
                                                            active
                                                                ? 'bg-rose-600 text-white border-rose-600'
                                                                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                                        }`}
                                                    >
                                                        {active ? '✕ ' : ''}
                                                        {def}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                </div>

                                {/* LAUDO FINAL AUTOMÁTICO */}
                                <div className="border border-slate-200 rounded-xl p-3 flex flex-col justify-between gap-2">
                                    <div>
                                        <div className="text-[11px] font-black uppercase text-slate-700 mb-2">
                                            🔒 Laudo Final Automático (ISGQ-001)
                                        </div>
                                        {isgqDraft.finalVerdict === 'APROVADO' ? (
                                            <div className="p-3 rounded-xl bg-emerald-100 border-2 border-emerald-400 text-emerald-950 text-center">
                                                <div className="text-base font-black">✅ APROVADO PELA NORMA</div>
                                                <div className="text-[10.5px] font-bold text-emerald-800 mt-0.5">
                                                    Diâmetro, Composição Química e Acabamento conformes.
                                                </div>
                                            </div>
                                        ) : isgqDraft.finalVerdict === 'REPROVADO' ? (
                                            <div className="p-3 rounded-xl bg-rose-100 border-2 border-rose-400 text-rose-950 text-center">
                                                <div className="text-base font-black">❌ REPROVADO PELA NORMA</div>
                                                <div className="text-[10.5px] font-bold text-rose-800 mt-0.5">
                                                    Um ou mais critérios estão fora da especificação ISGQ-001.
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="p-3 rounded-xl bg-slate-100 border border-dashed border-slate-300 text-slate-600 text-center text-xs font-bold">
                                                ⏳ Preencha Diâmetro, Química (C, Mn, P, S) e Oxidação para calcular o Laudo automaticamente.
                                            </div>
                                        )}
                                    </div>
                                    <input
                                        type="text"
                                        value={isgqDraft.notes || ''}
                                        onChange={(e) => setIsgqDraft({ ...isgqDraft, notes: e.target.value })}
                                        placeholder="Observações da inspeção / laudo..."
                                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold"
                                    />
                                </div>
                            </div>

                            {/* Anexos Obrigatórios: NF + Certificado da Usina */}
                            {(() => {
                                const nfAtts = isgqDraft.attachments.filter((a) => a.docKind === 'nf');
                                const certAtts = isgqDraft.attachments.filter((a) => a.docKind === 'certificado' || !a.docKind);
                                return (
                                    <div className="border-2 border-sky-200 bg-sky-50/50 rounded-xl p-3 space-y-2.5">
                                        <div className="text-xs font-black text-sky-950 uppercase">
                                            📎 Documentos Obrigatórios para Finalizar (NF + Certificado) *
                                        </div>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                            {/* Slot 1: Nota Fiscal (NF) */}
                                            <div
                                                className={`p-2.5 rounded-xl border-2 bg-white space-y-1.5 ${
                                                    nfAtts.length > 0 ? 'border-emerald-300' : 'border-rose-300'
                                                }`}
                                            >
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-[11px] font-black text-slate-800">
                                                        {nfAtts.length > 0 ? '✅' : '⚠️'} Nota Fiscal (NF) *
                                                    </span>
                                                    <label className="px-2.5 py-1 rounded-lg bg-sky-700 hover:bg-sky-600 text-white text-[10.5px] font-black cursor-pointer">
                                                        {uploadingLaudo ? 'Enviando...' : '+ Anexar NF'}
                                                        <input
                                                            type="file"
                                                            accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx"
                                                            disabled={uploadingLaudo}
                                                            onChange={(e) => handleUploadLaudoFile(e, 'nf')}
                                                            className="hidden"
                                                        />
                                                    </label>
                                                </div>
                                                {nfAtts.length > 0 ? (
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {nfAtts.map((att) => (
                                                            <span
                                                                key={att.id}
                                                                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-900"
                                                            >
                                                                <a href={att.url} target="_blank" rel="noopener noreferrer" className="hover:underline truncate max-w-[180px]">
                                                                    📄 {att.name}
                                                                </a>
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        setIsgqDraft({
                                                                            ...isgqDraft,
                                                                            attachments: isgqDraft.attachments.filter((x) => x.id !== att.id),
                                                                        })
                                                                    }
                                                                    className="text-rose-600 font-black cursor-pointer"
                                                                >
                                                                    ×
                                                                </button>
                                                            </span>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <div className="text-[10px] font-bold text-rose-600">
                                                        Obrigatório anexar PDF ou foto da NF
                                                    </div>
                                                )}
                                            </div>

                                            {/* Slot 2: Certificado da Usina */}
                                            <div
                                                className={`p-2.5 rounded-xl border-2 bg-white space-y-1.5 ${
                                                    certAtts.length > 0 ? 'border-emerald-300' : 'border-rose-300'
                                                }`}
                                            >
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-[11px] font-black text-slate-800">
                                                        {certAtts.length > 0 ? '✅' : '⚠️'} Certificado da Usina *
                                                    </span>
                                                    <label className="px-2.5 py-1 rounded-lg bg-indigo-700 hover:bg-indigo-600 text-white text-[10.5px] font-black cursor-pointer">
                                                        {uploadingLaudo ? 'Enviando...' : '+ Anexar Certif.'}
                                                        <input
                                                            type="file"
                                                            accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx"
                                                            disabled={uploadingLaudo}
                                                            onChange={(e) => handleUploadLaudoFile(e, 'certificado')}
                                                            className="hidden"
                                                        />
                                                    </label>
                                                </div>
                                                {certAtts.length > 0 ? (
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {certAtts.map((att) => (
                                                            <span
                                                                key={att.id}
                                                                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-900"
                                                            >
                                                                <a href={att.url} target="_blank" rel="noopener noreferrer" className="hover:underline truncate max-w-[180px]">
                                                                    📜 {att.name}
                                                                </a>
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        setIsgqDraft({
                                                                            ...isgqDraft,
                                                                            attachments: isgqDraft.attachments.filter((x) => x.id !== att.id),
                                                                        })
                                                                    }
                                                                    className="text-rose-600 font-black cursor-pointer"
                                                                >
                                                                    ×
                                                                </button>
                                                            </span>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <div className="text-[10px] font-bold text-rose-600">
                                                        Obrigatório anexar PDF ou foto do Certificado
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })()}

                            {/* Confirmação com Senha para Entrada Oficial no Estoque */}
                            <div className="bg-emerald-50 border-2 border-emerald-300 rounded-xl p-3 grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                                <div className="text-xs text-emerald-950">
                                    <div className="font-black uppercase">
                                        {isgqDraft.finalVerdict === 'REPROVADO'
                                            ? '⚠️ Laudo REPROVADO (não dará entrada no estoque)'
                                            : `✅ Entrada Oficial de ${isgqModalRecord.lots.length} Lote(s) no Estoque`}
                                    </div>
                                    <p className="font-semibold text-emerald-800 mt-0.5">
                                        Ao confirmar, o processo será encerrado e os lotes aprovados entrarão como <strong>Disponível</strong> na Gestão de Lotes.
                                    </p>
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-700 mb-1">
                                        🔐 Senha do usuário ({userName}) *
                                    </label>
                                    <input
                                        type="password"
                                        required
                                        value={confirmPassword}
                                        onChange={(e) => {
                                            setConfirmPassword(e.target.value);
                                            if (passwordError) setPasswordError('');
                                        }}
                                        placeholder="Digite sua senha de login..."
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
                                    />
                                    {passwordError && (
                                        <div className="text-[11px] font-black text-rose-600 mt-1">❌ {passwordError}</div>
                                    )}
                                </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={handleSaveIsgqDraftOnly}
                                        className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-black cursor-pointer"
                                    >
                                        💾 Salvar sem Finalizar
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => printIsgq001ControlPlan({ ...isgqModalRecord, isgq: isgqDraft })}
                                        className="px-3.5 py-2 rounded-xl bg-[#002060] hover:bg-blue-900 text-white text-xs font-black cursor-pointer"
                                    >
                                        🖨️ Imprimir ISGQ-001
                                    </button>
                                </div>
                                <button
                                    type="submit"
                                    disabled={isSubmittingStock}
                                    className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-black shadow-md cursor-pointer"
                                >
                                    {isSubmittingStock
                                        ? 'Finalizando...'
                                        : isgqDraft.finalVerdict === 'REPROVADO'
                                            ? 'Encerrar como REPROVADO'
                                            : '✅ Finalizar e Dar Entrada no Estoque ›'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* MODAL 4: DETALHES / TEMPOS / LAUDOS / REIMPRESSÃO */}
            {detailRecord && (
                <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200">
                        <div className="bg-[#0A2A3D] text-white px-5 py-4 flex items-center justify-between shrink-0">
                            <div>
                                <div className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                                    {detailRecord.code} • {detailRecord.materialCategory} • Conf. {detailRecord.conferenceNumber || '-'}
                                </div>
                                <h2 className="text-lg font-black !text-white">
                                    {detailRecord.supplier || 'Entrada de Matéria-Prima'} —{' '}
                                    {Math.round(detailRecord.totalLabelWeightKg).toLocaleString('pt-BR')} kg
                                </h2>
                            </div>
                            <button
                                type="button"
                                onClick={() => setDetailRecord(null)}
                                className="text-white/80 hover:text-white text-2xl font-black px-2 cursor-pointer"
                            >
                                ×
                            </button>
                        </div>

                        <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
                            {/* Resumo de Tempos por Etapa */}
                            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                                <div className="text-[10px] font-black uppercase text-slate-500 mb-2">
                                    ⏱️ Tempo Gasto em Cada Etapa
                                </div>
                                <div className="flex flex-wrap gap-2">
                                    <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-black text-slate-700">
                                        🧾 Fiscal: {formatDurationCompact(detailRecord.stageTimersMs?.fiscal)}
                                    </span>
                                    <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-black text-slate-700">
                                        🏷️ Merco: {formatDurationCompact(detailRecord.stageTimersMs?.merco)}
                                    </span>
                                    <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-black text-slate-700">
                                        📌 Etiquetar: {formatDurationCompact(detailRecord.stageTimersMs?.etiquetar)}
                                    </span>
                                    <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-black text-slate-700">
                                        🧪 ISGQ-001: {formatDurationCompact(detailRecord.stageTimersMs?.isgq001)}
                                    </span>
                                </div>
                            </div>

                            {/* Laudos Anexados */}
                            {detailRecord.isgq?.attachments?.length > 0 && (
                                <div className="bg-sky-50 border border-sky-200 rounded-xl p-3 space-y-1.5">
                                    <div className="text-[10px] font-black uppercase text-sky-900">
                                        📎 Laudos / Certificados Anexados
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                        {detailRecord.isgq.attachments.map((att) => (
                                            <a
                                                key={att.id}
                                                href={att.url}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="px-2.5 py-1 rounded-lg bg-white border border-sky-300 text-sky-900 font-black hover:underline"
                                            >
                                                📄 {att.name}
                                            </a>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Histórico */}
                            <div className="space-y-1.5">
                                <div className="text-[10px] font-black uppercase text-slate-500">
                                    Histórico ({detailRecord.history.length})
                                </div>
                                {[...detailRecord.history].reverse().map((h, i) => (
                                    <div key={i} className="p-2 rounded-lg bg-slate-50 border border-slate-200">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="font-black text-slate-800">{h.action}</span>
                                            <span className="text-[10px] text-slate-400">
                                                {new Date(h.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
                                            </span>
                                        </div>
                                        {h.note && <div className="text-slate-600 mt-0.5">{h.note}</div>}
                                    </div>
                                ))}
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                                {!detailRecord.stockEntered ? (
                                    <button
                                        type="button"
                                        onClick={() => handleDeleteDraft(detailRecord)}
                                        className="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-black cursor-pointer"
                                    >
                                        🗑️ Excluir Conferência
                                    </button>
                                ) : (
                                    <span className="text-[11px] font-black text-emerald-700">
                                        ✅ Estoque lançado na Gestão de Lotes
                                    </span>
                                )}
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => printRawMaterialEntryConference(detailRecord)}
                                        className="px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-black cursor-pointer"
                                    >
                                        🖨️ Conf. Entrada
                                    </button>
                                    {(detailRecord.stage === 'isgq001' || detailRecord.stage === 'concluido') && (
                                        <button
                                            type="button"
                                            onClick={() => printIsgq001ControlPlan(detailRecord)}
                                            className="px-3 py-2 rounded-xl bg-[#002060] hover:bg-blue-900 text-white font-black cursor-pointer"
                                        >
                                            🖨️ ISGQ-001
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => setDetailRecord(null)}
                                        className="px-4 py-2 rounded-xl bg-slate-900 text-white font-black cursor-pointer"
                                    >
                                        Fechar
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL PÓS-ETAPA 1: CONFERÊNCIA DE ENTRADA GERADA — IMPRIMIR NA HORA */}
            {createdConferenceModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200">
                        <div className="bg-gradient-to-r from-amber-600 to-orange-600 text-white px-5 py-4">
                            <div className="text-[10px] font-black uppercase tracking-wider text-amber-100">
                                1ª Etapa Concluída • Enviado p/ Fiscal
                            </div>
                            <h2 className="text-lg font-black !text-white mt-0.5">
                                ✅ Conferência {createdConferenceModal.conferenceNumber || createdConferenceModal.code} Gerada!
                            </h2>
                        </div>
                        <div className="p-5 space-y-4">
                            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs space-y-1">
                                <div className="font-black text-amber-950">
                                    {createdConferenceModal.supplier} • NF {createdConferenceModal.nfe}
                                </div>
                                <div className="font-semibold text-amber-900">
                                    {createdConferenceModal.lots.length} rolo(s) • Etiqueta:{' '}
                                    {Math.round(createdConferenceModal.totalLabelWeightKg).toLocaleString('pt-BR')} kg
                                    {createdConferenceModal.scaleWeightKg
                                        ? ` • Balança: ${Math.round(createdConferenceModal.scaleWeightKg).toLocaleString('pt-BR')} kg`
                                        : ''}
                                </div>
                            </div>
                            <div className="flex flex-col gap-2">
                                <button
                                    type="button"
                                    onClick={() => {
                                        printRawMaterialEntryConference(createdConferenceModal);
                                        setCreatedConferenceModal(null);
                                    }}
                                    className="w-full py-2.5 px-4 rounded-xl bg-[#002060] hover:bg-blue-900 text-white font-black text-xs shadow-md cursor-pointer"
                                >
                                    🖨️ Imprimir Conferência de Entrada ({createdConferenceModal.conferenceNumber || createdConferenceModal.code})
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        const rec = createdConferenceModal;
                                        setCreatedConferenceModal(null);
                                        openTimerStageModal(rec, 'fiscal');
                                    }}
                                    className="w-full py-2.5 px-4 rounded-xl bg-violet-100 hover:bg-violet-200 border border-violet-300 text-violet-950 font-black text-xs cursor-pointer"
                                >
                                    🧾 Já Abrir Etapa 2: Fiscal (Logística) ›
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setCreatedConferenceModal(null)}
                                    className="w-full py-2 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold text-xs cursor-pointer"
                                >
                                    Voltar para Processos ADM
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
            {/* MODAL CENTRAL DE ALERTA DE DUPLICIDADE (BLOQUEIA ATÉ CLICAR OK) */}
            {duplicateAlert && (
                <div className="fixed inset-0 z-[70] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border-2 border-rose-500 animate-in fade-in zoom-in-95 duration-150">
                        <div className="bg-gradient-to-r from-rose-600 to-red-600 text-white px-5 py-4 flex items-center gap-3">
                            <span className="text-3xl shrink-0">🚫</span>
                            <div>
                                <div className="text-[10px] font-black uppercase tracking-wider text-rose-100">
                                    Número Duplicado Detectado
                                </div>
                                <h3 className="text-base font-black !text-white leading-tight">
                                    Não é possível prosseguir!
                                </h3>
                            </div>
                        </div>
                        <div className="p-5 space-y-4">
                            <div className="bg-rose-50 border border-rose-200 rounded-xl p-3.5 text-sm text-rose-950 space-y-1.5">
                                <div className="font-black text-rose-700 text-xs uppercase">
                                    {duplicateAlert.fieldLabel} duplicado:
                                </div>
                                <div className="text-lg font-black text-slate-950">
                                    "{duplicateAlert.value}"
                                </div>
                                <p className="text-xs font-bold text-rose-900 leading-relaxed">
                                    Este número <strong>{duplicateAlert.sourceInfo}</strong>. Por segurança e rastreabilidade, nenhum número pode se repetir no sistema.
                                </p>
                            </div>
                            <p className="text-xs font-semibold text-slate-600 text-center">
                                Clique em <strong>OK</strong> abaixo para voltar e corrigir o número duplicado.
                            </p>
                            <button
                                type="button"
                                autoFocus
                                onClick={() => setDuplicateAlert(null)}
                                className="w-full py-3 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black text-sm shadow-md cursor-pointer"
                            >
                                OK, vou corrigir
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
};

export default AdminReceivingRow;
