import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabaseClient';
import type { User } from '../types';
import {
    CalibrationResult,
    EquipmentLaudoAttachment,
    MeasuringEquipmentItem,
    addMonthsToYmd,
    formatYmdBr,
    getCalibrationAlertsSummary,
    getEquipmentCalibrationStatus,
    loadMeasuringEquipment,
    printDsgq011Report,
    saveMeasuringEquipment,
    uploadEquipmentLaudo,
} from '../services/measuringEquipmentService';

interface MeasuringEquipmentPanelProps {
    currentUser: User | null;
    onItemsChanged?: (items: MeasuringEquipmentItem[]) => void;
    showToast: (type: 'success' | 'error', text: string) => void;
}

const DEFAULT_SECTORS = [
    'Trefila 1',
    'Trefila 2',
    'Treliça 1',
    'Treliça 2',
    'Malha 1',
    'Laboratório (Drako)',
    'Recebimento M.P.',
    'Expedição / Balança',
    'Qualidade / SGQ',
    'Outro',
];

const MeasuringEquipmentPanel: React.FC<MeasuringEquipmentPanelProps> = ({
    currentUser,
    onItemsChanged,
    showToast,
}) => {
    const [items, setItems] = useState<MeasuringEquipmentItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);

    // Filtros
    const [statusFilter, setStatusFilter] = useState<'ALL' | 'VENCIDO' | 'PROXIMO_VENCER' | 'APTO'>('ALL');
    const [searchTerm, setSearchTerm] = useState('');

    // Modal Criar / Editar Equipamento
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [code, setCode] = useState('');
    const [name, setName] = useState('');
    const [brandModel, setBrandModel] = useState('');
    const [serialNumber, setSerialNumber] = useState('');
    const [sector, setSector] = useState('Trefila 1');
    const [measuringRange, setMeasuringRange] = useState('');
    const [resolution, setResolution] = useState('');
    const [lastCalDate, setLastCalDate] = useState(() => new Date().toISOString().slice(0, 10));
    const [validityMonths, setValidityMonths] = useState<number>(12);
    const [nextCalDate, setNextCalDate] = useState(() => addMonthsToYmd(new Date().toISOString().slice(0, 10), 12));
    const [warningDays, setWarningDays] = useState<number>(30);
    const [certNumber, setCertNumber] = useState('');
    const [laboratory, setLaboratory] = useState('');
    const [calResult, setCalResult] = useState<CalibrationResult>('APTO');
    const [notes, setNotes] = useState('');
    const [laudosDraft, setLaudosDraft] = useState<EquipmentLaudoAttachment[]>([]);
    const [uploadingFile, setUploadingFile] = useState(false);

    // Modal Renovação Rápida de Calibração
    const [renewTarget, setRenewTarget] = useState<MeasuringEquipmentItem | null>(null);
    const [renewDate, setRenewDate] = useState(() => new Date().toISOString().slice(0, 10));
    const [renewMonths, setRenewMonths] = useState<number>(12);
    const [renewNextDate, setRenewNextDate] = useState('');
    const [renewCert, setRenewCert] = useState('');
    const [renewLab, setRenewLab] = useState('');
    const [renewResult, setRenewResult] = useState<CalibrationResult>('APTO');
    const [renewFile, setRenewFile] = useState<File | null>(null);
    const [renewSaving, setRenewSaving] = useState(false);

    const userName = currentUser?.username || 'gestor';

    useEffect(() => {
        let mounted = true;
        loadMeasuringEquipment().then((loaded) => {
            if (mounted) {
                setItems(loaded);
                onItemsChanged?.(loaded);
                setLoading(false);
            }
        });

        const channel = supabase
            .channel('sgq-dsgq011-realtime')
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'pcp_shift_config', filter: 'id=eq.sgq_dsgq011_measuring_equipment_v1' },
                async () => {
                    const fresh = await loadMeasuringEquipment();
                    if (mounted) {
                        setItems(fresh);
                        onItemsChanged?.(fresh);
                    }
                }
            )
            .subscribe();

        return () => {
            mounted = false;
            supabase.removeChannel(channel);
        };
    }, []);

    const persistItems = async (next: MeasuringEquipmentItem[]) => {
        setItems(next);
        onItemsChanged?.(next);
        setSaving(true);
        try {
            await saveMeasuringEquipment(next);
        } finally {
            setSaving(false);
        }
    };

    const summary = useMemo(() => getCalibrationAlertsSummary(items), [items]);

    const filteredItems = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        return [...items]
            .filter((it) => {
                const st = getEquipmentCalibrationStatus(it).status;
                if (statusFilter === 'VENCIDO' && st !== 'VENCIDO' && st !== 'INAPTO') return false;
                if (statusFilter === 'PROXIMO_VENCER' && st !== 'PROXIMO_VENCER') return false;
                if (statusFilter === 'APTO' && st !== 'APTO') return false;
                if (q) {
                    const hay = `${it.code} ${it.name} ${it.brandModel || ''} ${it.serialNumber || ''} ${it.sector} ${it.certificateNumber || ''} ${it.laboratory || ''}`.toLowerCase();
                    return hay.includes(q);
                }
                return true;
            })
            .sort((a, b) => {
                // Ordena por urgência: Vencido/Inapto primeiro, depois Próximo a Vencer, depois Apto
                const rank = { INAPTO: 0, VENCIDO: 1, PROXIMO_VENCER: 2, APTO: 3 };
                const sa = getEquipmentCalibrationStatus(a);
                const sb = getEquipmentCalibrationStatus(b);
                if (rank[sa.status] !== rank[sb.status]) return rank[sa.status] - rank[sb.status];
                return (sa.daysRemaining ?? 9999) - (sb.daysRemaining ?? 9999);
            });
    }, [items, statusFilter, searchTerm]);

    const openCreateModal = () => {
        const today = new Date().toISOString().slice(0, 10);
        setEditingId(null);
        setCode(`EQP-${String(items.length + 1).padStart(2, '0')}`);
        setName('');
        setBrandModel('');
        setSerialNumber('');
        setSector('Trefila 1');
        setMeasuringRange('');
        setResolution('');
        setLastCalDate(today);
        setValidityMonths(12);
        setNextCalDate(addMonthsToYmd(today, 12));
        setWarningDays(30);
        setCertNumber('');
        setLaboratory('');
        setCalResult('APTO');
        setNotes('');
        setLaudosDraft([]);
        setIsModalOpen(true);
    };

    const openEditModal = (it: MeasuringEquipmentItem) => {
        setEditingId(it.id);
        setCode(it.code);
        setName(it.name);
        setBrandModel(it.brandModel || '');
        setSerialNumber(it.serialNumber || '');
        setSector(it.sector || 'Trefila 1');
        setMeasuringRange(it.measuringRange || '');
        setResolution(it.resolution || '');
        setLastCalDate(it.lastCalibrationDate || '');
        setValidityMonths(it.validityMonths || 12);
        setNextCalDate(it.nextCalibrationDate || '');
        setWarningDays(it.warningDaysBefore || 30);
        setCertNumber(it.certificateNumber || '');
        setLaboratory(it.laboratory || '');
        setCalResult(it.calibrationResult || 'APTO');
        setNotes(it.notes || '');
        setLaudosDraft([...(it.laudos || [])]);
        setIsModalOpen(true);
    };

    const handleUploadDraftLaudo = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setUploadingFile(true);
        try {
            const att = await uploadEquipmentLaudo(code || 'EQP', file, userName, lastCalDate, certNumber);
            setLaudosDraft((prev) => [att, ...prev]);
            showToast('success', `Laudo "${file.name}" anexado!`);
        } catch (err: any) {
            showToast('error', err?.message || 'Erro ao enviar laudo.');
        } finally {
            setUploadingFile(false);
            e.target.value = '';
        }
    };

    const handleSaveEquipment = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!code.trim() || !name.trim()) {
            showToast('error', 'Informe o Código e o Nome do instrumento.');
            return;
        }
        if (!nextCalDate) {
            showToast('error', 'Informe a data de validade / próxima calibração.');
            return;
        }

        const nowIso = new Date().toISOString();
        const record: MeasuringEquipmentItem = {
            id: editingId || `eqp:${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            code: code.trim().toUpperCase(),
            name: name.trim(),
            brandModel: brandModel.trim() || undefined,
            serialNumber: serialNumber.trim() || undefined,
            sector: sector.trim() || 'Qualidade / SGQ',
            measuringRange: measuringRange.trim() || undefined,
            resolution: resolution.trim() || undefined,
            lastCalibrationDate: lastCalDate,
            validityMonths: Number(validityMonths || 12),
            nextCalibrationDate: nextCalDate,
            warningDaysBefore: Number(warningDays || 30),
            certificateNumber: certNumber.trim() || undefined,
            laboratory: laboratory.trim() || undefined,
            calibrationResult: calResult,
            notes: notes.trim() || undefined,
            laudos: laudosDraft,
            active: true,
            updatedAt: nowIso,
            updatedBy: userName,
        };

        const next = editingId
            ? items.map((x) => (x.id === editingId ? record : x))
            : [record, ...items];

        await persistItems(next);
        setIsModalOpen(false);
        showToast('success', editingId ? `Equipamento ${record.code} atualizado!` : `Equipamento ${record.code} cadastrado!`);
    };

    const openRenewModal = (it: MeasuringEquipmentItem) => {
        const today = new Date().toISOString().slice(0, 10);
        const months = it.validityMonths || 12;
        setRenewTarget(it);
        setRenewDate(today);
        setRenewMonths(months);
        setRenewNextDate(addMonthsToYmd(today, months));
        setRenewCert('');
        setRenewLab(it.laboratory || '');
        setRenewResult('APTO');
        setRenewFile(null);
    };

    const handleConfirmRenew = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!renewTarget) return;
        setRenewSaving(true);
        try {
            const newLaudos = [...(renewTarget.laudos || [])];
            if (renewFile) {
                const att = await uploadEquipmentLaudo(
                    renewTarget.code,
                    renewFile,
                    userName,
                    renewDate,
                    renewCert
                );
                newLaudos.unshift(att);
            }
            const updated: MeasuringEquipmentItem = {
                ...renewTarget,
                lastCalibrationDate: renewDate,
                validityMonths: Number(renewMonths || 12),
                nextCalibrationDate: renewNextDate,
                certificateNumber: renewCert.trim() || renewTarget.certificateNumber,
                laboratory: renewLab.trim() || renewTarget.laboratory,
                calibrationResult: renewResult,
                laudos: newLaudos,
                updatedAt: new Date().toISOString(),
                updatedBy: userName,
            };
            await persistItems(items.map((x) => (x.id === updated.id ? updated : x)));
            setRenewTarget(null);
            showToast('success', `✅ Nova calibração registrada para ${updated.code}!`);
        } catch (err: any) {
            showToast('error', err?.message || 'Erro ao salvar calibração.');
        } finally {
            setRenewSaving(false);
        }
    };

    const handleDelete = async (it: MeasuringEquipmentItem) => {
        if (!window.confirm(`Excluir o equipamento "${it.code} — ${it.name}" do DSGQ 011?`)) return;
        await persistItems(items.filter((x) => x.id !== it.id));
        showToast('success', `Equipamento ${it.code} excluído.`);
    };

    return (
        <div className="space-y-5">
            {/* Faixas de Alerta no Topo (Vencidos / Próximos a Vencer) */}
            {summary.expiredItems.length > 0 && (
                <div className="rounded-2xl border-2 border-rose-500 bg-gradient-to-r from-rose-600 to-red-600 text-white p-4 shadow-lg flex flex-wrap items-center justify-between gap-3 animate-pulse">
                    <div className="flex items-start gap-3">
                        <span className="text-2xl shrink-0">🚨</span>
                        <div>
                            <div className="text-sm font-black uppercase tracking-wide">
                                ALERTA ISO 9001 (DSGQ 011): {summary.expiredItems.length} equipamento(s) VENCIDO(S) ou INAPTO(S)!
                            </div>
                            <div className="text-xs font-bold text-rose-100 mt-0.5">
                                {summary.expiredItems.map((e) => `${e.code} (${e.name})`).join(' • ')}
                            </div>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => setStatusFilter('VENCIDO')}
                        className="px-3.5 py-1.5 rounded-xl bg-white text-rose-700 text-xs font-black hover:bg-rose-50 cursor-pointer shrink-0"
                    >
                        Ver Vencidos
                    </button>
                </div>
            )}

            {summary.expiringItems.length > 0 && (
                <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 text-amber-950 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-3">
                        <span className="text-2xl shrink-0">⚠️</span>
                        <div>
                            <div className="text-sm font-black uppercase tracking-wide text-amber-900">
                                Atenção: {summary.expiringItems.length} equipamento(s) PRÓXIMO(S) A VENCER a calibração!
                            </div>
                            <div className="text-xs font-bold text-amber-800 mt-0.5">
                                {summary.expiringItems
                                    .map((e) => `${e.code} (${e.name} — ${getEquipmentCalibrationStatus(e).label})`)
                                    .join(' • ')}
                            </div>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => setStatusFilter('PROXIMO_VENCER')}
                        className="px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black cursor-pointer shrink-0"
                    >
                        Ver Próximos a Vencer
                    </button>
                </div>
            )}

            {/* KPI Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                    <div className="text-xs font-bold text-slate-500 uppercase">Total Instrumentos</div>
                    <div className="text-2xl font-black text-slate-900 mt-1">{summary.total}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">DSGQ 011 {saving ? '• Salvando...' : ''}</div>
                </div>
                <div className="bg-white rounded-2xl border border-emerald-200 p-4 shadow-sm">
                    <div className="text-xs font-bold text-emerald-700 uppercase">✅ Aptos (Em Dia)</div>
                    <div className="text-2xl font-black text-emerald-600 mt-1">{summary.aptoCount}</div>
                    <div className="text-[11px] text-emerald-600/80 mt-0.5">Calibração válida</div>
                </div>
                <div className="bg-white rounded-2xl border border-amber-200 p-4 shadow-sm">
                    <div className="text-xs font-bold text-amber-700 uppercase">⚠️ Próximos a Vencer</div>
                    <div className="text-2xl font-black text-amber-600 mt-1">{summary.expiringSoonCount}</div>
                    <div className="text-[11px] text-amber-700/80 mt-0.5">Agendar calibração</div>
                </div>
                <div className="bg-white rounded-2xl border border-rose-200 p-4 shadow-sm">
                    <div className="text-xs font-bold text-rose-700 uppercase">🚨 Vencidos / Inaptos</div>
                    <div className="text-2xl font-black text-rose-600 mt-1">{summary.expiredCount + summary.unfitCount}</div>
                    <div className="text-[11px] text-rose-600/80 mt-0.5">Bloquear / recalibrar</div>
                </div>
            </div>

            {/* Barra de Filtros + Ações */}
            <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-sm flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                    {([
                        { id: 'ALL', label: `Todos (${summary.total})` },
                        { id: 'VENCIDO', label: `🚨 Vencidos (${summary.expiredCount + summary.unfitCount})` },
                        { id: 'PROXIMO_VENCER', label: `⚠️ Próx. Vencer (${summary.expiringSoonCount})` },
                        { id: 'APTO', label: `✅ Aptos (${summary.aptoCount})` },
                    ] as const).map((tab) => (
                        <button
                            key={tab.id}
                            type="button"
                            onClick={() => setStatusFilter(tab.id)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-black transition cursor-pointer ${
                                statusFilter === tab.id
                                    ? 'bg-[#0F3F5C] text-white shadow-sm'
                                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                            }`}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 flex-1 sm:flex-initial justify-end">
                    <input
                        type="text"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        placeholder="🔍 Buscar código, instrumento, setor..."
                        className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold w-full sm:w-56"
                    />
                    <button
                        type="button"
                        onClick={() => printDsgq011Report(items)}
                        disabled={items.length === 0}
                        className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-white text-xs font-black cursor-pointer"
                    >
                        🖨️ Imprimir DSGQ 011
                    </button>
                    <button
                        type="button"
                        onClick={openCreateModal}
                        className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black shadow-sm cursor-pointer"
                    >
                        + Novo Equipamento
                    </button>
                </div>
            </div>

            {/* Tabela de Equipamentos de Medição */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                {loading ? (
                    <div className="p-10 text-center text-sm font-bold text-slate-400">
                        Carregando equipamentos de medição (DSGQ 011)...
                    </div>
                ) : filteredItems.length === 0 ? (
                    <div className="p-10 text-center space-y-2">
                        <div className="text-3xl">📏</div>
                        <div className="text-sm font-black text-slate-700">
                            {items.length === 0
                                ? 'Nenhum equipamento de medição cadastrado ainda.'
                                : 'Nenhum equipamento encontrado para este filtro.'}
                        </div>
                        <p className="text-xs text-slate-500">
                            Cadastre seus paquímetros, micrômetros, balanças, trenas e equipamentos do laboratório para controlar validade e laudos.
                        </p>
                        {items.length === 0 && (
                            <button
                                type="button"
                                onClick={openCreateModal}
                                className="mt-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black cursor-pointer"
                            >
                                + Cadastrar 1º Equipamento
                            </button>
                        )}
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                            <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase text-slate-500">
                                <tr>
                                    <th className="p-3 text-left">Código / Instrumento</th>
                                    <th className="p-3 text-left">Setor / Faixa</th>
                                    <th className="p-3 text-center">Últ. Calibração</th>
                                    <th className="p-3 text-center">Validade</th>
                                    <th className="p-3 text-center">Situação</th>
                                    <th className="p-3 text-left">Laudo / Certificado</th>
                                    <th className="p-3 text-right">Ações</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {filteredItems.map((it) => {
                                    const st = getEquipmentCalibrationStatus(it);
                                    const badgeCls =
                                        st.status === 'APTO'
                                            ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                            : st.status === 'PROXIMO_VENCER'
                                                ? 'bg-amber-100 text-amber-900 border-amber-300 animate-pulse'
                                                : 'bg-rose-100 text-rose-800 border-rose-300 animate-pulse';

                                    return (
                                        <tr
                                            key={it.id}
                                            className={
                                                st.status === 'VENCIDO' || st.status === 'INAPTO'
                                                    ? 'bg-rose-50/40'
                                                    : st.status === 'PROXIMO_VENCER'
                                                        ? 'bg-amber-50/40'
                                                        : 'hover:bg-slate-50'
                                            }
                                        >
                                            <td className="p-3">
                                                <div className="flex items-center gap-1.5">
                                                    <span className="px-2 py-0.5 rounded bg-[#0F3F5C] text-white text-[10px] font-black">
                                                        {it.code}
                                                    </span>
                                                    <span className="font-black text-slate-900">{it.name}</span>
                                                </div>
                                                {(it.brandModel || it.serialNumber) && (
                                                    <div className="text-[10.5px] text-slate-500 mt-0.5 font-semibold">
                                                        {it.brandModel}
                                                        {it.serialNumber ? ` • S/N: ${it.serialNumber}` : ''}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="p-3">
                                                <div className="font-bold text-slate-800">{it.sector}</div>
                                                {(it.measuringRange || it.resolution) && (
                                                    <div className="text-[10px] text-slate-500">
                                                        {it.measuringRange}
                                                        {it.resolution ? ` • Res.: ${it.resolution}` : ''}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="p-3 text-center font-bold text-slate-700">
                                                {formatYmdBr(it.lastCalibrationDate)}
                                            </td>
                                            <td className="p-3 text-center font-black text-slate-900">
                                                {formatYmdBr(it.nextCalibrationDate)}
                                            </td>
                                            <td className="p-3 text-center">
                                                <span className={`inline-block px-2.5 py-1 rounded-full border text-[10.5px] font-black ${badgeCls}`}>
                                                    {st.status === 'APTO' ? '✅ ' : st.status === 'PROXIMO_VENCER' ? '⚠️ ' : '🚨 '}
                                                    {st.label}
                                                </span>
                                                {it.calibrationResult === 'APTO_COM_RESTRICAO' && (
                                                    <div className="text-[9.5px] font-bold text-amber-700 mt-0.5">
                                                        Apto c/ restrição
                                                    </div>
                                                )}
                                            </td>
                                            <td className="p-3">
                                                <div className="font-bold text-slate-700">
                                                    {it.certificateNumber ? `Cert. ${it.certificateNumber}` : '—'}
                                                </div>
                                                {it.laboratory && (
                                                    <div className="text-[10px] text-slate-500 truncate max-w-[160px]">
                                                        {it.laboratory}
                                                    </div>
                                                )}
                                                {it.laudos && it.laudos.length > 0 ? (
                                                    <div className="flex flex-wrap gap-1 mt-1">
                                                        {it.laudos.slice(0, 2).map((l) => (
                                                            <a
                                                                key={l.id}
                                                                href={l.url}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-800 text-[10px] font-black hover:bg-sky-100"
                                                                title={`Abrir laudo: ${l.name}`}
                                                            >
                                                                📎 Laudo {l.calibrationDate ? formatYmdBr(l.calibrationDate) : ''}
                                                            </a>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <div className="text-[10px] font-bold text-amber-600 mt-0.5">
                                                        Sem arquivo de laudo
                                                    </div>
                                                )}
                                            </td>
                                            <td className="p-3 text-right">
                                                <div className="inline-flex items-center gap-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => openRenewModal(it)}
                                                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10.5px] font-black cursor-pointer"
                                                        title="Registrar nova calibração / renovar validade"
                                                    >
                                                        🔄 Calibrar
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => openEditModal(it)}
                                                        className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10.5px] font-black cursor-pointer"
                                                        title="Editar equipamento"
                                                    >
                                                        ✏️
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDelete(it)}
                                                        className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 text-[10.5px] font-black cursor-pointer"
                                                        title="Excluir equipamento"
                                                    >
                                                        🗑️
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* MODAL 1: CADASTRAR / EDITAR EQUIPAMENTO */}
            {isModalOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-slate-200">
                        <div className="bg-gradient-to-r from-[#0F3F5C] to-[#1a557a] text-white px-5 py-4 flex items-center justify-between shrink-0">
                            <div>
                                <div className="text-[10px] font-black uppercase tracking-wider text-sky-200">
                                    ISO 9001 • DSGQ 011
                                </div>
                                <h2 className="text-lg font-black !text-white">
                                    📏 {editingId ? 'Editar Equipamento de Medição' : 'Novo Equipamento de Medição'}
                                </h2>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsModalOpen(false)}
                                className="text-white/80 hover:text-white text-2xl font-black px-2 cursor-pointer"
                            >
                                ×
                            </button>
                        </div>

                        <form onSubmit={handleSaveEquipment} className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">Código *</label>
                                    <input
                                        type="text"
                                        required
                                        value={code}
                                        onChange={(e) => setCode(e.target.value)}
                                        placeholder="Ex: PAQ-01"
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 font-black uppercase"
                                    />
                                </div>
                                <div className="sm:col-span-2">
                                    <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">
                                        Nome do Instrumento *
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                        placeholder="Ex: Paquímetro Digital 150mm / Balança Plataforma 3000kg"
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">Setor *</label>
                                    <select
                                        value={sector}
                                        onChange={(e) => setSector(e.target.value)}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold bg-white"
                                    >
                                        {DEFAULT_SECTORS.map((s) => (
                                            <option key={s} value={s}>
                                                {s}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">Marca / Modelo</label>
                                    <input
                                        type="text"
                                        value={brandModel}
                                        onChange={(e) => setBrandModel(e.target.value)}
                                        placeholder="Ex: Mitutoyo"
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">Nº Série / Patrimônio</label>
                                    <input
                                        type="text"
                                        value={serialNumber}
                                        onChange={(e) => setSerialNumber(e.target.value)}
                                        placeholder="Opcional"
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3">
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">Última Calibração *</label>
                                    <input
                                        type="date"
                                        required
                                        value={lastCalDate}
                                        onChange={(e) => {
                                            const v = e.target.value;
                                            setLastCalDate(v);
                                            if (v) setNextCalDate(addMonthsToYmd(v, validityMonths));
                                        }}
                                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-bold bg-white"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">Periodicidade (meses)</label>
                                    <input
                                        type="number"
                                        min={1}
                                        max={60}
                                        value={validityMonths}
                                        onChange={(e) => {
                                            const m = Number(e.target.value || 12);
                                            setValidityMonths(m);
                                            if (lastCalDate) setNextCalDate(addMonthsToYmd(lastCalDate, m));
                                        }}
                                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-bold bg-white"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-emerald-700 mb-1">Validade / Próx. Calibr. *</label>
                                    <input
                                        type="date"
                                        required
                                        value={nextCalDate}
                                        onChange={(e) => setNextCalDate(e.target.value)}
                                        className="w-full px-2.5 py-1.5 rounded-lg border-2 border-emerald-300 font-black bg-white"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-amber-700 mb-1">Alertar antes (dias)</label>
                                    <input
                                        type="number"
                                        min={1}
                                        max={180}
                                        value={warningDays}
                                        onChange={(e) => setWarningDays(Number(e.target.value || 30))}
                                        className="w-full px-2.5 py-1.5 rounded-lg border border-amber-300 font-bold bg-white"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">Nº Certificado / Laudo</label>
                                    <input
                                        type="text"
                                        value={certNumber}
                                        onChange={(e) => setCertNumber(e.target.value)}
                                        placeholder="Ex: CERT-2026-041"
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">Laboratório / Calibrador</label>
                                    <input
                                        type="text"
                                        value={laboratory}
                                        onChange={(e) => setLaboratory(e.target.value)}
                                        placeholder="Ex: RBC / Metrologia..."
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">Resultado do Laudo *</label>
                                    <select
                                        value={calResult}
                                        onChange={(e) => setCalResult(e.target.value as CalibrationResult)}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 font-black bg-white"
                                    >
                                        <option value="APTO">✅ APTO (Aprovado)</option>
                                        <option value="APTO_COM_RESTRICAO">⚠️ APTO COM RESTRIÇÃO</option>
                                        <option value="INAPTO">🚨 INAPTO (Reprovado)</option>
                                    </select>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">Faixa de Medição</label>
                                    <input
                                        type="text"
                                        value={measuringRange}
                                        onChange={(e) => setMeasuringRange(e.target.value)}
                                        placeholder="Ex: 0 a 150 mm"
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">Resolução</label>
                                    <input
                                        type="text"
                                        value={resolution}
                                        onChange={(e) => setResolution(e.target.value)}
                                        placeholder="Ex: 0,01 mm"
                                        className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold"
                                    />
                                </div>
                            </div>

                            {/* Anexar Laudo de Calibração */}
                            <div className="border border-sky-200 bg-sky-50/50 rounded-xl p-3 space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-black text-sky-950">
                                        📎 Laudos / Certificados de Calibração ({laudosDraft.length})
                                    </span>
                                    <label className="px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-600 text-white text-[11px] font-black cursor-pointer">
                                        {uploadingFile ? 'Enviando...' : '+ Anexar Laudo (PDF / Foto)'}
                                        <input
                                            type="file"
                                            accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx"
                                            disabled={uploadingFile}
                                            onChange={handleUploadDraftLaudo}
                                            className="hidden"
                                        />
                                    </label>
                                </div>
                                {laudosDraft.length > 0 && (
                                    <div className="flex flex-wrap gap-2">
                                        {laudosDraft.map((att) => (
                                            <div
                                                key={att.id}
                                                className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white border border-sky-200 font-bold text-sky-900"
                                            >
                                                <a href={att.url} target="_blank" rel="noopener noreferrer" className="hover:underline truncate max-w-[220px]">
                                                    📄 {att.name}
                                                </a>
                                                <button
                                                    type="button"
                                                    onClick={() => setLaudosDraft((prev) => prev.filter((x) => x.id !== att.id))}
                                                    className="text-rose-600 font-black cursor-pointer"
                                                >
                                                    ×
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            <div>
                                <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">Observações</label>
                                <input
                                    type="text"
                                    value={notes}
                                    onChange={(e) => setNotes(e.target.value)}
                                    placeholder="Opcional..."
                                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold"
                                />
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-1">
                                <button
                                    type="button"
                                    onClick={() => setIsModalOpen(false)}
                                    className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-black cursor-pointer"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="submit"
                                    className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black shadow-md cursor-pointer"
                                >
                                    ✅ Salvar Equipamento
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* MODAL 2: REGISTRAR NOVA CALIBRAÇÃO (RENOVAÇÃO RÁPIDA) */}
            {renewTarget && (
                <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200">
                        <div className="bg-gradient-to-r from-emerald-600 to-teal-600 text-white px-5 py-4 flex items-center justify-between">
                            <div>
                                <div className="text-[10px] font-black uppercase text-emerald-100">
                                    Renovar Calibração • {renewTarget.code}
                                </div>
                                <h3 className="text-base font-black !text-white">{renewTarget.name}</h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setRenewTarget(null)}
                                className="text-white/80 hover:text-white text-2xl font-black px-2 cursor-pointer"
                            >
                                ×
                            </button>
                        </div>
                        <form onSubmit={handleConfirmRenew} className="p-5 space-y-3 text-xs">
                            <div className="grid grid-cols-2 gap-2.5">
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">Data Calibração *</label>
                                    <input
                                        type="date"
                                        required
                                        value={renewDate}
                                        onChange={(e) => {
                                            setRenewDate(e.target.value);
                                            setRenewNextDate(addMonthsToYmd(e.target.value, renewMonths));
                                        }}
                                        className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 font-bold"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">Validade (meses)</label>
                                    <input
                                        type="number"
                                        min={1}
                                        value={renewMonths}
                                        onChange={(e) => {
                                            const m = Number(e.target.value || 12);
                                            setRenewMonths(m);
                                            setRenewNextDate(addMonthsToYmd(renewDate, m));
                                        }}
                                        className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 font-bold"
                                    />
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-2.5">
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-emerald-700 mb-1">Nova Validade *</label>
                                    <input
                                        type="date"
                                        required
                                        value={renewNextDate}
                                        onChange={(e) => setRenewNextDate(e.target.value)}
                                        className="w-full px-2.5 py-1.5 rounded-xl border-2 border-emerald-300 font-black"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">Resultado *</label>
                                    <select
                                        value={renewResult}
                                        onChange={(e) => setRenewResult(e.target.value as CalibrationResult)}
                                        className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 font-black bg-white"
                                    >
                                        <option value="APTO">✅ APTO</option>
                                        <option value="APTO_COM_RESTRICAO">⚠️ APTO C/ RESTRIÇÃO</option>
                                        <option value="INAPTO">🚨 INAPTO</option>
                                    </select>
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-2.5">
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">Nº Certificado</label>
                                    <input
                                        type="text"
                                        value={renewCert}
                                        onChange={(e) => setRenewCert(e.target.value)}
                                        placeholder="Ex: CERT-2027-001"
                                        className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 font-bold"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">Laboratório</label>
                                    <input
                                        type="text"
                                        value={renewLab}
                                        onChange={(e) => setRenewLab(e.target.value)}
                                        className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 font-semibold"
                                    />
                                </div>
                            </div>
                            <div>
                                <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">
                                    📎 Anexar Novo Laudo (PDF / Foto)
                                </label>
                                <input
                                    type="file"
                                    accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx"
                                    onChange={(e) => setRenewFile(e.target.files?.[0] || null)}
                                    className="w-full text-xs"
                                />
                            </div>
                            <div className="flex items-center justify-end gap-2 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setRenewTarget(null)}
                                    className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-black cursor-pointer"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="submit"
                                    disabled={renewSaving}
                                    className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black cursor-pointer"
                                >
                                    {renewSaving ? 'Salvando...' : '✅ Salvar Calibração'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default MeasuringEquipmentPanel;
