import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabaseClient';
import type { User } from '../types';
import { createEpiRequest } from '../services/epiRequestService';
import TrefilaK7Viewer3D from './TrefilaK7Viewer3D';
import {
    ASIC_M_SPECS,
    K7CassetteUnit,
    K7ControlStore,
    K7MeshGroupId,
    K7PartItem,
    K7PartMedia,
    K7UnitStatus,
    deleteK7PartMedia,
    getDefaultK7Store,
    loadK7Store,
    saveK7Store,
    uploadK7PartMedia,
} from '../services/trefilaK7Service';

interface TrefilaK7ManagerModalProps {
    isOpen: boolean;
    onClose: () => void;
    currentUser: User | null;
    showNotification: (message: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

const STATUS_META: Record<K7UnitStatus, { label: string; badge: string; dot: string }> = {
    na_maquina: { label: 'Na Máquina', badge: 'bg-emerald-100 text-emerald-800 border-emerald-300', dot: '🟢' },
    setup_pronto: { label: 'Setup Pronto', badge: 'bg-amber-100 text-amber-900 border-amber-300', dot: '🟡' },
    em_limpeza: { label: 'Em Limpeza', badge: 'bg-sky-100 text-sky-900 border-sky-300', dot: '🔵' },
    guardado: { label: 'Guardado', badge: 'bg-slate-100 text-slate-700 border-slate-300', dot: '⚪' },
};

const MESH_GROUP_LABELS: Record<K7MeshGroupId, string> = {
    aneis: 'Anéis de Laminação Metal Duro (6x)',
    rolamentos_rolo: 'Rolamentos do Rolo / Mancal (6x)',
    garfos: 'Garfos Porta-Rolo (Item 2 • 6x)',
    pinos_refrig: 'Pinos de Refrigeração (Item 3 • 6x)',
    pinos_14_25: 'Pinos Ø14mm e Ø25mm (Itens 5 e 6)',
    flanges: 'Flanges Laterais Porta-Garfo (Item 1 • 2x)',
    redutores: 'Redutores Atomat 10:1 (Item 9 • 2x)',
    eixo_porca: 'Eixo Árvore & Porca M80×2 (Itens 4 e 8)',
    rolamentos_axk: 'Rolamentos AXK 120155 / 51116 (Itens 18–20)',
    base: 'Base Soldada 150mm & Tirantes (Item 7)',
    mangueiras: 'Mangueiras Refrig. / Lubrif. (Itens 10–12)',
    conexoes_bicos: 'Conexões & 6 Bicos de Engraxar (Itens 13–17)',
    outro: 'Geral / Outro',
};

const TrefilaK7ManagerModal: React.FC<TrefilaK7ManagerModalProps> = ({
    isOpen,
    onClose,
    currentUser,
    showNotification,
}) => {
    const [store, setStore] = useState<K7ControlStore>(getDefaultK7Store);
    const [explodePct, setExplodePct] = useState<number>(0);
    const [rollClosurePct, setRollClosurePct] = useState<number>(50);
    const [isolateSelected, setIsolateSelected] = useState<boolean>(false);
    const [selectedGroup, setSelectedGroup] = useState<K7MeshGroupId | null>('aneis');
    const [selectedPartId, setSelectedPartId] = useState<string>('asic-21');
    const [camTrigger, setCamTrigger] = useState<{ view: 'iso' | 'front' | 'side' | 'top'; seq: number }>({ view: 'iso', seq: 0 });
    const [partFilter, setPartFilter] = useState<'all' | 'buy'>('all');
    const [partSearch, setPartSearch] = useState('');
    const [showSpecs, setShowSpecs] = useState(false);
    // Aba ativa no celular (em telas menores que lg)
    const [mobileTab, setMobileTab] = useState<'parts' | '3d' | 'cassettes'>('parts');
    const [showMobileCounters, setShowMobileCounters] = useState(false);
    const partsScrollRef = React.useRef<HTMLDivElement>(null);

    // Dossiê da peça: fotos, vídeos, encaixe, parafusos e medidas detalhadas
    const [mediaModalOpen, setMediaModalOpen] = useState(false);
    const [mediaCaption, setMediaCaption] = useState('');
    const [uploadingMedia, setUploadingMedia] = useState(false);
    const [uploadProgressText, setUploadProgressText] = useState('');
    const [uploadProgressPct, setUploadProgressPct] = useState(0);
    const [uploadFeedback, setUploadFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    // Modal rápido de editar K7
    const [editingK7, setEditingK7] = useState<K7CassetteUnit | null>(null);
    // Adicionar nova peça
    const [addingPart, setAddingPart] = useState(false);
    const [newPartName, setNewPartName] = useState('');
    const [newPartCode, setNewPartCode] = useState('');
    const [newPartDims, setNewPartDims] = useState('');
    const [newPartGroup, setNewPartGroup] = useState<K7MeshGroupId>('outro');
    const [newPartQtyPerK7, setNewPartQtyPerK7] = useState(1);
    const [newPartMin, setNewPartMin] = useState(2);

    const userName = currentUser?.username || 'gestor';

    useEffect(() => {
        if (!isOpen) return;
        let mounted = true;
        loadK7Store().then((loaded) => {
            if (mounted) {
                setStore(loaded);
                if (loaded.parts.length > 0 && !loaded.parts.some((p) => p.id === selectedPartId)) {
                    const preferred = loaded.parts.find((p) => p.meshGroup === 'aneis') || loaded.parts[0];
                    setSelectedPartId(preferred.id);
                    setSelectedGroup(preferred.meshGroup);
                }
            }
        });

        const channel = supabase
            .channel('trefila-k7-atomat-realtime')
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'pcp_shift_config', filter: 'id=eq.trefila_k7_atomat_v1' },
                async () => {
                    const fresh = await loadK7Store();
                    if (mounted) setStore(fresh);
                }
            )
            .subscribe();

        return () => {
            mounted = false;
            supabase.removeChannel(channel);
        };
    }, [isOpen]);

    const persistStore = async (next: K7ControlStore) => {
        setStore(next);
        await saveK7Store(next);
    };

    const lowStockGroups = useMemo(() => {
        const s = new Set<K7MeshGroupId>();
        store.parts.forEach((p) => {
            if (p.qtyStored < p.minStock) s.add(p.meshGroup);
        });
        return s;
    }, [store.parts]);

    const partsToBuyCount = useMemo(
        () => store.parts.filter((p) => p.qtyStored < p.minStock).length,
        [store.parts]
    );

    const selectedPart = useMemo(
        () => store.parts.find((p) => p.id === selectedPartId) || store.parts[0] || null,
        [store.parts, selectedPartId]
    );

    const visibleParts = useMemo(() => {
        const base = partFilter === 'buy' ? store.parts.filter((p) => p.qtyStored < p.minStock) : store.parts;
        const q = partSearch.trim().toLowerCase();
        if (!q) return base;
        return base.filter(
            (p) =>
                p.name.toLowerCase().includes(q) ||
                p.code.toLowerCase().includes(q) ||
                p.dimensions.toLowerCase().includes(q) ||
                (p.manualItem && String(p.manualItem) === q)
        );
    }, [store.parts, partFilter, partSearch]);

    if (!isOpen) return null;

    const handleSelect3DGroup = (group: K7MeshGroupId) => {
        setSelectedGroup(group);
        const matches = store.parts.filter((p) => p.meshGroup === group);
        if (matches.length > 0) {
            // Se já estiver selecionado um item desse grupo e houver outros (ex: Itens 13-17), alterna entre eles
            const currentIdx = matches.findIndex((m) => m.id === selectedPartId);
            const nextMatch = currentIdx >= 0 ? matches[(currentIdx + 1) % matches.length] : matches[0];
            setSelectedPartId(nextMatch.id);
        }
    };

    const handleUpdatePart = async (partId: string, patch: Partial<K7PartItem>) => {
        const next: K7ControlStore = {
            ...store,
            parts: store.parts.map((p) =>
                p.id === partId ? { ...p, ...patch, updatedAt: new Date().toISOString() } : p
            ),
        };
        await persistStore(next);
    };

    const handleAddCustomPart = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newPartName.trim()) return;
        const created: K7PartItem = {
            id: `k7p-${Date.now()}`,
            meshGroup: newPartGroup,
            code: newPartCode.trim() || `K7-${store.parts.length + 1}`,
            name: newPartName.trim(),
            dimensions: newPartDims.trim() || 'A definir',
            qtyPerCassette: Math.max(1, Number(newPartQtyPerK7) || 1),
            qtyInMachine: 0,
            qtyCleaning: 0,
            qtyStored: 0,
            minStock: Math.max(0, Number(newPartMin) || 0),
            updatedAt: new Date().toISOString(),
        };
        await persistStore({ ...store, parts: [...store.parts, created] });
        setSelectedPartId(created.id);
        setSelectedGroup(created.meshGroup);
        setAddingPart(false);
        setNewPartName('');
        setNewPartCode('');
        setNewPartDims('');
        showNotification(`✅ Peça "${created.name}" adicionada ao catálogo ASIC-M!`, 'success');
    };

    const handleDeletePart = async (part: K7PartItem) => {
        if (!window.confirm(`Remover "${part.name}" da lista de peças do K7?`)) return;
        const nextParts = store.parts.filter((p) => p.id !== part.id);
        await persistStore({ ...store, parts: nextParts });
        if (selectedPartId === part.id && nextParts[0]) setSelectedPartId(nextParts[0].id);
    };

    const handleSaveK7Unit = async (unit: K7CassetteUnit) => {
        const nextCassettes = store.cassettes.map((c) => {
            if (c.id === unit.id) {
                return {
                    ...unit,
                    machinePosition: unit.status === 'na_maquina' ? unit.machinePosition || 1 : null,
                    updatedAt: new Date().toISOString(),
                    updatedBy: userName,
                };
            }
            if (
                unit.status === 'na_maquina' &&
                unit.machinePosition &&
                c.status === 'na_maquina' &&
                c.machinePosition === unit.machinePosition
            ) {
                return { ...c, status: 'setup_pronto' as K7UnitStatus, machinePosition: null };
            }
            return c;
        });
        await persistStore({ ...store, cassettes: nextCassettes });
        setEditingK7(null);
        showNotification(`✅ ${unit.id} atualizado!`, 'success');
    };

    const handleSendPartToCompras = async (part: K7PartItem) => {
        const deficit = Math.max(1, part.minStock - part.qtyStored);
        await createEpiRequest({
            requestType: 'peca_ferramenta',
            employeeId: currentUser?.id || 'gestor',
            employeeName: userName,
            sector: 'Trefila',
            machine: 'Trefila 1 (Cassete ASIC-M / Atomat)',
            priority: part.qtyStored === 0 ? 'Urgente' : 'Normal',
            item: `[ASIC-M ${part.code}] ${part.name}`,
            quantity: deficit,
            size: part.dimensions,
            notes: `Reposição Cassete K7 MCL Masiero ASIC-M • Estoque atual: ${part.qtyStored} (Mín: ${part.minStock})`,
        });
        showNotification(`🛒 Solicitação de ${deficit}x "${part.name}" enviada para Compras (Processos ADM)!`, 'success');
    };

    const handleUploadPartMedia = async (e: React.ChangeEvent<HTMLInputElement>, targetPart?: K7PartItem) => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        const part = targetPart || selectedPart;
        if (files.length === 0 || !part) return;

        const validFiles = files.filter((f) => f.size <= 45 * 1024 * 1024);
        if (validFiles.length < files.length) {
            showNotification('⚠️ Algum arquivo passou de 45 MB e foi ignorado. Grave vídeos curtos (5–20s).', 'warning');
        }
        if (validFiles.length === 0) return;

        setUploadingMedia(true);
        setUploadProgressPct(0);
        setUploadFeedback(null);
        try {
            const addedList: K7PartMedia[] = [];
            for (let i = 0; i < validFiles.length; i++) {
                const fileLabel = validFiles.length > 1 ? `(${i + 1}/${validFiles.length}) ` : '';
                setUploadProgressText(`Enviando ${fileLabel}...`);
                const added = await uploadK7PartMedia(
                    part.id,
                    validFiles[i],
                    userName,
                    mediaCaption,
                    (pct, sizeMb) => {
                        setUploadProgressPct(pct);
                        setUploadProgressText(`${fileLabel}${pct}% (${sizeMb} MB)`);
                    }
                );
                addedList.push(added);
            }
            const nextMedia = [...(part.media || []), ...addedList];
            await handleUpdatePart(part.id, { media: nextMedia });
            setMediaCaption('');
            const okMsg =
                addedList.length > 1
                    ? `✅ ${addedList.length} arquivos salvos em "${part.code}"!`
                    : addedList[0].type === 'video'
                        ? `✅ Vídeo salvo em "${part.code}"! (${nextMedia.length} anexo(s))`
                        : `✅ Foto salva em "${part.code}"! (${nextMedia.length} anexo(s))`;
            setUploadFeedback({ type: 'success', text: okMsg });
            showNotification(okMsg, 'success');
        } catch (err: any) {
            const errMsg = `❌ ${err?.message || 'Erro ao enviar, verifique a conexão'}`;
            setUploadFeedback({ type: 'error', text: errMsg });
            showNotification(errMsg, 'error');
        } finally {
            setUploadingMedia(false);
            setUploadProgressText('');
            setUploadProgressPct(0);
        }
    };

    const handleRemovePartMedia = async (mediaItem: K7PartMedia) => {
        if (!selectedPart) return;
        if (!window.confirm(`Remover "${mediaItem.name}" desta peça?`)) return;
        await deleteK7PartMedia(mediaItem.storagePath);
        const nextMedia = (selectedPart.media || []).filter((m) => m.id !== mediaItem.id);
        await handleUpdatePart(selectedPart.id, { media: nextMedia });
        showNotification('🗑️ Mídia removida.', 'info');
    };

    const handleCopyDossierForAI = async (part: K7PartItem) => {
        const lines = [
            `=== PEÇA ASIC-M (${part.code}) ===`,
            `Nome: ${part.name}`,
            `Qtd por Cassete: ${part.qtyPerCassette}`,
            `Medidas Resumo: ${part.dimensions}`,
            part.mountLocation ? `Onde encaixa: ${part.mountLocation}` : '',
            part.fasteners ? `Parafusos / Roscas / Travas: ${part.fasteners}` : '',
            part.detailedSpecs ? `Medidas Detalhadas: ${part.detailedSpecs}` : '',
            ...(part.media || []).map(
                (m, i) => `Mídia ${i + 1} (${m.type === 'video' ? 'VÍDEO' : 'FOTO'}${m.caption ? ' - ' + m.caption : ''}): ${m.url}`
            ),
        ].filter(Boolean);
        try {
            await navigator.clipboard.writeText(lines.join('\n'));
            showNotification('📋 Ficha completa copiada! Agora é só colar no chat.', 'success');
        } catch (_) {
            showNotification('Não foi possível copiar automaticamente.', 'warning');
        }
    };

    const inMachineCount = store.cassettes.filter((c) => c.status === 'na_maquina').length;

    return (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-0 sm:p-4">
            <div className="bg-slate-100 rounded-none sm:rounded-2xl shadow-2xl w-full max-w-[1400px] h-[100dvh] sm:h-[94vh] flex flex-col overflow-hidden border-0 sm:border border-slate-300">
                {/* Cabeçalho */}
                <div className="bg-gradient-to-r from-[#092334] via-[#0F3F5C] to-[#0369A1] text-white px-3 sm:px-4 py-2 sm:py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2">
                        <span className="text-lg sm:text-xl">🧊</span>
                        <div className="min-w-0">
                            <div className="hidden sm:block text-[10px] font-black uppercase tracking-wider text-cyan-200">
                                Trefila 1 • Gêmeo Digital 3D & Estoque Oficial (Manual MCL Masiero)
                            </div>
                            <h2 className="text-sm sm:text-base font-black !text-white leading-tight truncate">
                                K7 ASIC-M — {inMachineCount}/4 na Máquina
                            </h2>
                        </div>
                    </div>
                    <div className="flex items-center gap-1.5 sm:gap-2">
                        <button
                            type="button"
                            onClick={() => setShowSpecs((v) => !v)}
                            className={`px-2.5 sm:px-3 py-1 rounded-lg text-[10.5px] sm:text-[11px] font-black cursor-pointer transition border ${
                                showSpecs
                                    ? 'bg-cyan-400 text-slate-950 border-cyan-300'
                                    : 'bg-white/15 hover:bg-white/25 text-white border-white/20'
                            }`}
                        >
                            📘 <span className="hidden sm:inline">Ficha Técnica ASIC-M</span><span className="sm:hidden">Ficha</span>
                        </button>
                        {partsToBuyCount > 0 && (
                            <button
                                type="button"
                                onClick={() => {
                                    setMobileTab('parts');
                                    setPartFilter(partFilter === 'buy' ? 'all' : 'buy');
                                }}
                                className="px-2.5 sm:px-3 py-1 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-[10.5px] sm:text-[11px] font-black animate-pulse cursor-pointer"
                            >
                                🚨 {partsToBuyCount}
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-2.5 sm:px-3 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white font-black text-xs sm:text-sm cursor-pointer"
                        >
                            ✕ <span className="hidden sm:inline">Fechar</span>
                        </button>
                    </div>
                </div>

                {/* Navegação Rápida no Celular (somente < lg) */}
                <div className="lg:hidden bg-white border-b border-slate-200 px-2 py-1.5 grid grid-cols-3 gap-1.5 shrink-0">
                    <button
                        type="button"
                        onClick={() => setMobileTab('parts')}
                        className={`py-2 rounded-xl text-xs font-black transition cursor-pointer ${
                            mobileTab === 'parts'
                                ? 'bg-[#0F3F5C] text-white shadow-sm'
                                : 'bg-slate-100 text-slate-700'
                        }`}
                    >
                        📸 Peças & Vídeos
                    </button>
                    <button
                        type="button"
                        onClick={() => setMobileTab('3d')}
                        className={`py-2 rounded-xl text-xs font-black transition cursor-pointer ${
                            mobileTab === '3d'
                                ? 'bg-[#0F3F5C] text-white shadow-sm'
                                : 'bg-slate-100 text-slate-700'
                        }`}
                    >
                        🧊 Ver 3D
                    </button>
                    <button
                        type="button"
                        onClick={() => setMobileTab('cassettes')}
                        className={`py-2 rounded-xl text-xs font-black transition cursor-pointer ${
                            mobileTab === 'cassettes'
                                ? 'bg-[#0F3F5C] text-white shadow-sm'
                                : 'bg-slate-100 text-slate-700'
                        }`}
                    >
                        ⚙️ 6 K7s ({inMachineCount}/4)
                    </button>
                </div>

                {/* Painel Recolhível: Ficha Técnica Oficial ASIC-M (Seções 4.2, 4.4, 4.5 e 4.6) */}
                {showSpecs && (
                    <div className="bg-slate-900 text-slate-100 border-b border-cyan-800 px-4 py-3 text-xs shrink-0">
                        <div className="flex items-center justify-between mb-2">
                            <span className="font-black text-cyan-300 uppercase tracking-wide">
                                📘 {ASIC_M_SPECS.model} — {ASIC_M_SPECS.manufacturer}
                            </span>
                            <button
                                type="button"
                                onClick={() => setShowSpecs(false)}
                                className="text-slate-400 hover:text-white font-black text-xs cursor-pointer"
                            >
                                Ocultar ▲
                            </button>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5 text-[11px]">
                            <div className="bg-slate-800/80 rounded-lg p-2 border border-slate-700">
                                <div className="text-[10px] font-black text-cyan-300 uppercase">📐 Dimensões & Peso (4.2)</div>
                                <div className="mt-1 space-y-0.5">
                                    <div>Comp × Larg × Alt: <b>{ASIC_M_SPECS.length} × {ASIC_M_SPECS.width} × {ASIC_M_SPECS.height}</b></div>
                                    <div>Peso s/ mancais e rolos: <b>{ASIC_M_SPECS.totalWeight}</b></div>
                                    <div>Base: <b>{ASIC_M_SPECS.baseCenterHeight}</b></div>
                                    <div>Içamento: <b>{ASIC_M_SPECS.liftingBolt}</b></div>
                                </div>
                            </div>
                            <div className="bg-slate-800/80 rounded-lg p-2 border border-slate-700">
                                <div className="text-[10px] font-black text-amber-300 uppercase">⚙️ Rolos & Mancais (4.2)</div>
                                <div className="mt-1 space-y-0.5">
                                    <div>Anel Metal Duro: <b>{ASIC_M_SPECS.ringType}</b></div>
                                    <div>Rolamento (Mancal): <b>{ASIC_M_SPECS.bearingType}</b></div>
                                    <div className="text-[10px] text-amber-200/90 mt-1">{ASIC_M_SPECS.ringThicknessNote}</div>
                                </div>
                            </div>
                            <div className="bg-slate-800/80 rounded-lg p-2 border border-slate-700">
                                <div className="text-[10px] font-black text-sky-300 uppercase">💧 Refrigeração (4.4)</div>
                                <div className="mt-1 space-y-0.5">
                                    <div>Vazão / Pressão: <b>{ASIC_M_SPECS.coolingFlow}</b></div>
                                    <div className="text-rose-300 font-bold">Limite térmico: {ASIC_M_SPECS.maxTemp}</div>
                                    <div className="text-[10px] text-slate-300 mt-1">Arquitetura: {ASIC_M_SPECS.modulesArchitecture}</div>
                                </div>
                            </div>
                            <div className="bg-slate-800/80 rounded-lg p-2 border border-slate-700">
                                <div className="text-[10px] font-black text-emerald-300 uppercase">🛢️ Lubrificação (4.5) & Regulagem</div>
                                <div className="mt-1 space-y-0.5">
                                    <div><b>{ASIC_M_SPECS.lubrication}</b></div>
                                    <div className="text-cyan-200 mt-1">{ASIC_M_SPECS.adjustment}</div>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* Faixa dos 6 Cassetes K7 (sempre visível no PC; no celular aparece na aba '6 K7s') */}
                <div className={`${mobileTab === 'cassettes' ? 'block flex-1 overflow-y-auto' : 'hidden'} lg:block bg-white border-b border-slate-200 px-3 py-2 shrink-0`}>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                        {store.cassettes.map((k7) => {
                            const meta = STATUS_META[k7.status];
                            return (
                                <button
                                    key={k7.id}
                                    type="button"
                                    onClick={() => setEditingK7({ ...k7 })}
                                    className={`p-2 rounded-xl border text-left transition cursor-pointer hover:shadow-sm ${meta.badge}`}
                                    title="Clique para alterar posição na máquina, status ou bitola"
                                >
                                    <div className="flex items-center justify-between gap-1">
                                        <span className="text-xs font-black">{k7.id}</span>
                                        <span className="text-[10px] font-black">
                                            {k7.status === 'na_maquina' && k7.machinePosition
                                                ? `🟢 Pos. ${k7.machinePosition}`
                                                : `${meta.dot} ${meta.label}`}
                                        </span>
                                    </div>
                                    <div className="text-[10px] font-bold opacity-80 truncate mt-0.5">
                                        {k7.currentBitola || 'Clique p/ configurar'}
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* Corpo Principal: 3D à Esquerda + Controle de Peças à Direita */}
                <div className={`${mobileTab === 'cassettes' ? 'hidden lg:grid' : 'flex-1 grid'} grid-cols-1 lg:grid-cols-12 gap-2.5 sm:gap-3 p-2 sm:p-3 overflow-hidden`}>
                    {/* Esquerda: Visualizador 3D Interativo + Controles Montado / Explodido + Regulagem */}
                    <div className={`${mobileTab === '3d' ? 'flex' : 'hidden'} lg:flex lg:col-span-7 flex-col gap-2 min-h-[340px]`}>
                        <div className="bg-white rounded-xl border border-slate-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 shadow-xs shrink-0">
                            <div className="flex items-center gap-2 flex-1 min-w-[180px]">
                                <span className="text-[10.5px] font-black uppercase text-slate-700 shrink-0">
                                    Montado
                                </span>
                                <input
                                    type="range"
                                    min={0}
                                    max={100}
                                    value={explodePct}
                                    onChange={(e) => setExplodePct(Number(e.target.value))}
                                    className="flex-1 accent-sky-600 cursor-pointer"
                                />
                                <span className="text-[10.5px] font-black uppercase text-sky-700 shrink-0">
                                    Explodido ({explodePct}%)
                                </span>
                            </div>

                            <div className="flex items-center gap-1.5 border-l border-slate-200 pl-2">
                                <span className="text-[10px] font-black text-amber-800 shrink-0" title="Simulação Fig. 13/14: 0,10mm por volta">
                                    Rolos:
                                </span>
                                <input
                                    type="range"
                                    min={0}
                                    max={100}
                                    value={rollClosurePct}
                                    onChange={(e) => setRollClosurePct(Number(e.target.value))}
                                    className="w-16 accent-amber-600 cursor-pointer"
                                    title="Abrir ↔ Fechar rolos (Fig. 13/14)"
                                />
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                                <button
                                    type="button"
                                    onClick={() => setExplodePct(0)}
                                    className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-black cursor-pointer"
                                >
                                    Montar
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setExplodePct(100)}
                                    className="px-2 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-black cursor-pointer"
                                >
                                    Fig. 10
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setIsolateSelected((v) => !v)}
                                    className={`px-2 py-1 rounded-lg text-[10px] font-black cursor-pointer transition ${
                                        isolateSelected
                                            ? 'bg-amber-500 text-slate-950 shadow-sm'
                                            : 'bg-slate-200 hover:bg-slate-300 text-slate-800'
                                    }`}
                                    title="Oculta as outras peças para inspecionar somente a peça selecionada em 360°"
                                >
                                    {isolateSelected ? '👁️ Ver Tudo' : '🔍 Isolar Peça'}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setCamTrigger((c) => ({ view: 'iso', seq: c.seq + 1 }))}
                                    className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-[10px] font-black cursor-pointer"
                                >
                                    3/4
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setCamTrigger((c) => ({ view: 'front', seq: c.seq + 1 }))}
                                    className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-[10px] font-black cursor-pointer"
                                >
                                    Frente
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setCamTrigger((c) => ({ view: 'side', seq: c.seq + 1 }))}
                                    className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-[10px] font-black cursor-pointer"
                                >
                                    Lado
                                </button>
                            </div>
                        </div>

                        <div className="flex-1 min-h-0">
                            <TrefilaK7Viewer3D
                                explodeFactor={explodePct / 100}
                                rollClosure={rollClosurePct / 100}
                                isolateSelected={isolateSelected}
                                selectedGroup={selectedGroup}
                                lowStockGroups={lowStockGroups}
                                onSelectGroup={handleSelect3DGroup}
                                cameraPresetTrigger={camTrigger}
                            />
                        </div>
                    </div>

                    {/* Direita: Ficha da Peça Selecionada + Lista Oficial das 22 Peças */}
                    <div
                        ref={partsScrollRef}
                        className={`${mobileTab === 'parts' ? 'flex' : 'hidden'} lg:flex lg:col-span-5 flex-col gap-2 sm:gap-2.5 overflow-y-auto lg:overflow-hidden min-h-0`}
                    >
                        {/* Seletor Rápido Nativo no Celular (1 toque para trocar entre os 22 itens!) */}
                        <div className="lg:hidden bg-[#0F3F5C] rounded-xl p-2.5 shadow-sm shrink-0 space-y-1">
                            <label className="block text-[10px] font-black uppercase tracking-wider text-cyan-200">
                                👆 Escolher Peça da Lista ({store.parts.length} itens):
                            </label>
                            <select
                                value={selectedPart?.id || ''}
                                onChange={(e) => {
                                    const found = store.parts.find((p) => p.id === e.target.value);
                                    if (found) {
                                        setSelectedPartId(found.id);
                                        setSelectedGroup(found.meshGroup);
                                    }
                                }}
                                className="w-full px-3 py-2.5 rounded-lg bg-white text-slate-900 font-black text-sm border-2 border-cyan-300 focus:outline-none"
                            >
                                {store.parts.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {p.code} — {p.name} ({p.qtyPerCassette}x){(p.media?.length || 0) > 0 ? ` [🎬 ${p.media!.length}]` : ''}
                                    </option>
                                ))}
                            </select>
                        </div>

                        {/* Ficha da Peça Selecionada */}
                        {selectedPart && (
                            <div className="bg-white rounded-xl border-2 border-sky-300 p-2.5 sm:p-3 shadow-sm space-y-2 shrink-0">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="px-2 py-0.5 rounded bg-[#0F3F5C] text-white text-[10px] font-black">
                                                {selectedPart.code}
                                            </span>
                                            <span className="text-[10px] font-bold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded">
                                                {selectedPart.qtyPerCassette}x por K7
                                            </span>
                                            {selectedPart.qtyStored < selectedPart.minStock && (
                                                <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-[9.5px] font-black animate-pulse">
                                                    🚨 COMPRAR
                                                </span>
                                            )}
                                        </div>
                                        <input
                                            type="text"
                                            value={selectedPart.name}
                                            onChange={(e) => handleUpdatePart(selectedPart.id, { name: e.target.value })}
                                            className="w-full mt-1 text-sm font-black text-slate-900 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-sky-500 focus:outline-none"
                                        />
                                        <input
                                            type="text"
                                            value={selectedPart.dimensions}
                                            onChange={(e) => handleUpdatePart(selectedPart.id, { dimensions: e.target.value })}
                                            placeholder="Medidas / especificação..."
                                            className="w-full mt-0.5 text-[11px] font-semibold text-slate-600 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-sky-500 focus:outline-none"
                                        />
                                    </div>
                                    <div className="flex flex-col gap-1 shrink-0">
                                        <button
                                            type="button"
                                            onClick={() => setMediaModalOpen(true)}
                                            className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[10.5px] font-black cursor-pointer"
                                            title="Abrir galeria, onde encaixa, parafusos e medidas detalhadas"
                                        >
                                            📂 Dossiê ({selectedPart.media?.length || 0})
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleSendPartToCompras(selectedPart)}
                                            className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10.5px] font-black cursor-pointer"
                                            title="Enviar pedido de reposição direto para Compras no Processos ADM"
                                        >
                                            🛒 Compras
                                        </button>
                                    </div>
                                </div>

                                {/* Captura Rápida 1-Toque (Celular / Câmera Direta / Galeria) */}
                                <div className="grid grid-cols-3 gap-1.5">
                                    <label
                                        className={`py-2 px-2 rounded-xl text-center text-[11px] font-black text-white cursor-pointer transition shadow-xs flex items-center justify-center gap-1 ${
                                            uploadingMedia ? 'bg-slate-400 pointer-events-none' : 'bg-indigo-600 hover:bg-indigo-500 active:scale-95'
                                        }`}
                                    >
                                        <span>📹</span>
                                        <span>{uploadingMedia ? uploadProgressText || '...' : 'Gravar Vídeo'}</span>
                                        <input
                                            type="file"
                                            accept="video/*"
                                            capture="environment"
                                            onChange={handleUploadPartMedia}
                                            className="hidden"
                                        />
                                    </label>
                                    <label
                                        className={`py-2 px-2 rounded-xl text-center text-[11px] font-black text-white cursor-pointer transition shadow-xs flex items-center justify-center gap-1 ${
                                            uploadingMedia ? 'bg-slate-400 pointer-events-none' : 'bg-sky-600 hover:bg-sky-500 active:scale-95'
                                        }`}
                                    >
                                        <span>📷</span>
                                        <span>Tirar Foto</span>
                                        <input
                                            type="file"
                                            accept="image/*"
                                            capture="environment"
                                            onChange={handleUploadPartMedia}
                                            className="hidden"
                                        />
                                    </label>
                                    <label
                                        className={`py-2 px-2 rounded-xl text-center text-[11px] font-black text-sky-900 cursor-pointer transition border border-sky-300 flex items-center justify-center gap-1 ${
                                            uploadingMedia ? 'bg-slate-200 pointer-events-none' : 'bg-sky-50 hover:bg-sky-100 active:scale-95'
                                        }`}
                                    >
                                        <span>🖼️</span>
                                        <span>Galeria</span>
                                        <input
                                            type="file"
                                            accept="image/*,video/*"
                                            multiple
                                            onChange={handleUploadPartMedia}
                                            className="hidden"
                                        />
                                    </label>
                                </div>

                                {/* Barra de Progresso Real do Upload (%) */}
                                {uploadingMedia && (
                                    <div className="bg-sky-50 border border-sky-200 rounded-lg p-2 space-y-1">
                                        <div className="flex items-center justify-between text-[11px] font-black text-sky-900">
                                            <span>⏳ Enviando arquivo...</span>
                                            <span>{uploadProgressText || `${uploadProgressPct}%`}</span>
                                        </div>
                                        <div className="w-full h-2 bg-sky-200 rounded-full overflow-hidden">
                                            <div
                                                className="h-full bg-gradient-to-r from-indigo-600 to-sky-500 transition-all duration-200"
                                                style={{ width: `${Math.max(5, uploadProgressPct)}%` }}
                                            />
                                        </div>
                                    </div>
                                )}

                                {/* Feedback visível direto dentro do card (nunca fica escondido atrás do modal) */}
                                {uploadFeedback && (
                                    <div
                                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-black flex items-center justify-between gap-2 ${
                                            uploadFeedback.type === 'success'
                                                ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                                                : 'bg-rose-100 text-rose-900 border border-rose-300'
                                        }`}
                                    >
                                        <span>{uploadFeedback.text}</span>
                                        <button
                                            type="button"
                                            onClick={() => setUploadFeedback(null)}
                                            className="font-black opacity-70 hover:opacity-100 cursor-pointer"
                                        >
                                            ×
                                        </button>
                                    </div>
                                )}

                                {/* Miniaturas imediatas dos vídeos/fotos já salvos nesta peça */}
                                {selectedPart.media && selectedPart.media.length > 0 && (
                                    <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                                        {selectedPart.media.map((m) => (
                                            <button
                                                key={m.id}
                                                type="button"
                                                onClick={() => setMediaModalOpen(true)}
                                                className="relative w-14 h-14 rounded-lg overflow-hidden border-2 border-sky-300 bg-slate-900 shrink-0 cursor-pointer hover:border-sky-500"
                                                title={m.caption || m.name}
                                            >
                                                {m.type === 'video' ? (
                                                    <div className="w-full h-full flex flex-col items-center justify-center bg-indigo-950 text-white text-[9px] font-black">
                                                        <span className="text-base leading-none">🎬</span>
                                                        <span>VÍDEO</span>
                                                    </div>
                                                ) : (
                                                    <img
                                                        src={m.url}
                                                        alt={m.caption || m.name}
                                                        className="w-full h-full object-cover"
                                                    />
                                                )}
                                            </button>
                                        ))}
                                        <button
                                            type="button"
                                            onClick={() => setMediaModalOpen(true)}
                                            className="px-2.5 h-14 rounded-lg border border-dashed border-sky-300 bg-sky-50 text-sky-900 text-[10px] font-black shrink-0 cursor-pointer"
                                        >
                                            Ver todos ({selectedPart.media.length})
                                        </button>
                                    </div>
                                )}

                                {/* Toggle compacto de estoque no celular */}
                                <div className="lg:hidden flex items-center justify-between pt-1 border-t border-slate-100">
                                    <span className="text-[10.5px] font-bold text-slate-600">
                                        Estoque: 🟢{selectedPart.qtyInMachine} • 🔵{selectedPart.qtyCleaning} • ⚪{selectedPart.qtyStored} (Mín {selectedPart.minStock})
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => setShowMobileCounters((v) => !v)}
                                        className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-black cursor-pointer"
                                    >
                                        {showMobileCounters ? 'Ocultar ▲' : 'Ajustar Qtd ▼'}
                                    </button>
                                </div>

                                {/* 4 Contadores Rápidos: Na Máquina / Limpando / Guardado / Mínimo */}
                                <div className={`${showMobileCounters ? 'grid' : 'hidden'} lg:grid grid-cols-4 gap-1.5 text-center`}>
                                    {[
                                        { key: 'qtyInMachine' as const, label: '🟢 Máquina', cls: 'bg-emerald-50 border-emerald-200 text-emerald-900' },
                                        { key: 'qtyCleaning' as const, label: '🔵 Limpando', cls: 'bg-sky-50 border-sky-200 text-sky-900' },
                                        { key: 'qtyStored' as const, label: '⚪ Guardado', cls: 'bg-slate-50 border-slate-200 text-slate-900' },
                                        { key: 'minStock' as const, label: '🎯 Mínimo', cls: 'bg-amber-50 border-amber-200 text-amber-900' },
                                    ].map((box) => (
                                        <div key={box.key} className={`rounded-lg border p-1.5 ${box.cls}`}>
                                            <div className="text-[9px] font-black uppercase">{box.label}</div>
                                            <div className="flex items-center justify-center gap-1 mt-1">
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        handleUpdatePart(selectedPart.id, {
                                                            [box.key]: Math.max(0, (selectedPart[box.key] || 0) - 1),
                                                        })
                                                    }
                                                    className="w-5 h-5 rounded bg-white border border-slate-300 font-black text-xs cursor-pointer"
                                                >
                                                    -
                                                </button>
                                                <span className="text-sm font-black w-6 text-center">
                                                    {selectedPart[box.key]}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        handleUpdatePart(selectedPart.id, {
                                                            [box.key]: (selectedPart[box.key] || 0) + 1,
                                                        })
                                                    }
                                                    className="w-5 h-5 rounded bg-white border border-slate-300 font-black text-xs cursor-pointer"
                                                >
                                                    +
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Lista Completa de Peças do Manual ASIC-M */}
                        <div className="bg-white rounded-xl border border-slate-200 lg:flex-1 flex flex-col lg:overflow-hidden shadow-xs">
                            <div className="bg-slate-50 border-b border-slate-200 px-3 py-2 flex flex-wrap items-center justify-between gap-1.5 shrink-0">
                                <div className="flex items-center gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => setPartFilter('all')}
                                        className={`px-2 py-0.5 rounded-lg text-[10.5px] font-black cursor-pointer ${
                                            partFilter === 'all' ? 'bg-[#0F3F5C] text-white' : 'bg-slate-200 text-slate-700'
                                        }`}
                                    >
                                        Manual ASIC-M ({store.parts.length})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setPartFilter('buy')}
                                        className={`px-2 py-0.5 rounded-lg text-[10.5px] font-black cursor-pointer ${
                                            partFilter === 'buy' ? 'bg-rose-600 text-white' : 'bg-rose-100 text-rose-800'
                                        }`}
                                    >
                                        🚨 Comprar ({partsToBuyCount})
                                    </button>
                                </div>
                                <div className="flex items-center gap-1.5">
                                    <input
                                        type="text"
                                        value={partSearch}
                                        onChange={(e) => setPartSearch(e.target.value)}
                                        placeholder="🔍 Buscar peça/item..."
                                        className="w-36 px-2 py-1 rounded-lg border border-slate-300 bg-white text-[11px] font-semibold focus:outline-none focus:border-sky-500"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setAddingPart((v) => !v)}
                                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10.5px] font-black cursor-pointer"
                                    >
                                        + Peça
                                    </button>
                                </div>
                            </div>

                            {addingPart && (
                                <form onSubmit={handleAddCustomPart} className="p-2.5 bg-emerald-50 border-b border-emerald-200 space-y-2 text-xs shrink-0">
                                    <div className="grid grid-cols-3 gap-1.5">
                                        <input
                                            type="text"
                                            value={newPartCode}
                                            onChange={(e) => setNewPartCode(e.target.value)}
                                            placeholder="Item / Cód."
                                            className="px-2 py-1 rounded border border-slate-300 bg-white font-bold"
                                        />
                                        <input
                                            type="text"
                                            required
                                            value={newPartName}
                                            onChange={(e) => setNewPartName(e.target.value)}
                                            placeholder="Nome da peça *"
                                            className="col-span-2 px-2 py-1 rounded border border-slate-300 bg-white font-bold"
                                        />
                                    </div>
                                    <div className="grid grid-cols-4 gap-1.5">
                                        <input
                                            type="text"
                                            value={newPartDims}
                                            onChange={(e) => setNewPartDims(e.target.value)}
                                            placeholder="Medidas (mm)"
                                            className="col-span-2 px-2 py-1 rounded border border-slate-300 bg-white"
                                        />
                                        <input
                                            type="number"
                                            min={1}
                                            value={newPartQtyPerK7}
                                            onChange={(e) => setNewPartQtyPerK7(Number(e.target.value))}
                                            placeholder="Qtd/K7"
                                            className="px-2 py-1 rounded border border-slate-300 bg-white font-bold"
                                        />
                                        <input
                                            type="number"
                                            min={0}
                                            value={newPartMin}
                                            onChange={(e) => setNewPartMin(Number(e.target.value))}
                                            placeholder="Mín."
                                            className="px-2 py-1 rounded border border-slate-300 bg-white font-bold"
                                        />
                                    </div>
                                    <div className="flex items-center justify-between gap-2">
                                        <select
                                            value={newPartGroup}
                                            onChange={(e) => setNewPartGroup(e.target.value as K7MeshGroupId)}
                                            className="flex-1 px-2 py-1 rounded border border-slate-300 bg-white text-[11px] font-bold"
                                        >
                                            {(Object.keys(MESH_GROUP_LABELS) as K7MeshGroupId[]).map((gid) => (
                                                <option key={gid} value={gid}>
                                                    3D: {MESH_GROUP_LABELS[gid]}
                                                </option>
                                            ))}
                                        </select>
                                        <button
                                            type="submit"
                                            className="px-3 py-1 rounded-lg bg-emerald-700 text-white font-black cursor-pointer"
                                        >
                                            Salvar
                                        </button>
                                    </div>
                                </form>
                            )}

                            <div className="lg:flex-1 lg:overflow-y-auto divide-y divide-slate-100">
                                {visibleParts.map((p) => {
                                    const active = p.id === selectedPart?.id;
                                    const needBuy = p.qtyStored < p.minStock;
                                    return (
                                        <div
                                            key={p.id}
                                            onClick={() => {
                                                setSelectedPartId(p.id);
                                                setSelectedGroup(p.meshGroup);
                                                if (partsScrollRef.current && window.innerWidth < 1024) {
                                                    partsScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
                                                }
                                            }}
                                            className={`px-3 py-2.5 lg:py-2 flex items-center justify-between gap-2 text-xs cursor-pointer transition ${
                                                active
                                                    ? 'bg-sky-50 border-l-4 border-l-sky-600'
                                                    : needBuy
                                                        ? 'bg-rose-50/40 hover:bg-rose-50'
                                                        : 'hover:bg-slate-50'
                                            }`}
                                        >
                                            <div className="min-w-0 flex-1">
                                                <div className="font-black text-slate-900 leading-snug lg:truncate">
                                                    <span className="inline-block px-1.5 py-0.2 rounded bg-slate-200 text-sky-900 text-[9.5px] font-black mr-1.5">
                                                        {p.code}
                                                    </span>
                                                    {p.name}
                                                    {(p.media?.length || 0) > 0 && (
                                                        <span className="ml-1.5 inline-block px-1.5 py-0.2 rounded bg-sky-100 text-sky-800 text-[9px] font-black">
                                                            🎬 {p.media!.length}
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="text-[10px] text-slate-500 truncate mt-0.5">
                                                    <b>{p.qtyPerCassette}x/K7</b> • {p.dimensions}
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-1 shrink-0">
                                                <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-black" title="Na máquina">
                                                    🟢{p.qtyInMachine}
                                                </span>
                                                <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px] font-black" title="Limpando">
                                                    🔵{p.qtyCleaning}
                                                </span>
                                                <span
                                                    className={`px-1.5 py-0.5 rounded text-[10px] font-black ${
                                                        needBuy
                                                            ? 'bg-rose-600 text-white animate-pulse'
                                                            : 'bg-slate-200 text-slate-800'
                                                    }`}
                                                    title={`Guardado (Mín: ${p.minStock})`}
                                                >
                                                    ⚪{p.qtyStored}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        handleDeletePart(p);
                                                    }}
                                                    className="text-slate-300 hover:text-rose-600 font-black px-0.5 cursor-pointer"
                                                    title="Excluir peça"
                                                >
                                                    ×
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Sub-modal: Dossiê Real da Peça (Vídeos, Fotos, Onde Encaixa, Parafusos e Medidas) */}
            {mediaModalOpen && selectedPart && (
                <div className="fixed inset-0 z-[65] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-300">
                        <div className="bg-gradient-to-r from-[#092334] to-[#0369A1] text-white px-4 py-3 flex items-center justify-between gap-2 shrink-0">
                            <div className="min-w-0">
                                <div className="text-[10px] font-black uppercase text-cyan-200">
                                    Dossiê Técnico & Mídia Real • {selectedPart.code}
                                </div>
                                <h3 className="text-sm font-black !text-white truncate">{selectedPart.name}</h3>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                                <button
                                    type="button"
                                    onClick={() => handleCopyDossierForAI(selectedPart)}
                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-black cursor-pointer"
                                    title="Copia medidas, encaixe, parafusos e links de vídeos/fotos para enviar no chat"
                                >
                                    📋 Copiar p/ IA
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setMediaModalOpen(false)}
                                    className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white font-black text-sm cursor-pointer"
                                >
                                    ✕
                                </button>
                            </div>
                        </div>

                        <div className="p-4 overflow-y-auto space-y-4 text-xs">
                            {/* Campos estruturados: Onde encaixa / Parafusos / Medidas detalhadas */}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                                    <label className="block text-[10px] font-black uppercase text-sky-900 mb-1">
                                        📍 Onde Encaixa no Cassete K7
                                    </label>
                                    <textarea
                                        rows={2}
                                        value={selectedPart.mountLocation || ''}
                                        onChange={(e) => handleUpdatePart(selectedPart.id, { mountLocation: e.target.value })}
                                        placeholder="Ex: Encaixa na face externa da flange lateral, centralizado no eixo árvore..."
                                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium focus:outline-none focus:border-sky-500"
                                    />
                                </div>
                                <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                                    <label className="block text-[10px] font-black uppercase text-amber-900 mb-1">
                                        🔩 Parafusos, Roscas e Travas
                                    </label>
                                    <textarea
                                        rows={2}
                                        value={selectedPart.fasteners || ''}
                                        onChange={(e) => handleUpdatePart(selectedPart.id, { fasteners: e.target.value })}
                                        placeholder="Ex: 6x Parafuso Allen M10×35 cabeça cilíndrica + arruela pressão..."
                                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium focus:outline-none focus:border-amber-500"
                                    />
                                </div>
                                <div className="md:col-span-2 bg-slate-50 rounded-xl p-3 border border-slate-200">
                                    <label className="block text-[10px] font-black uppercase text-slate-800 mb-1">
                                        📐 Medidas Detalhadas (Paquímetro / Micrômetro / Material)
                                    </label>
                                    <textarea
                                        rows={2}
                                        value={selectedPart.detailedSpecs || ''}
                                        onChange={(e) => handleUpdatePart(selectedPart.id, { detailedSpecs: e.target.value })}
                                        placeholder="Ex: Ø externo 125mm • Ø interno 82mm • Espessura 15mm • Chanfro 45° • Aço temperado / Metal duro..."
                                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium focus:outline-none focus:border-sky-500"
                                    />
                                </div>
                            </div>

                            {/* Upload de Foto ou Vídeo da Peça (Câmera Direta + Galeria Múltipla) */}
                            <div className="bg-sky-50 rounded-xl p-3 border-2 border-dashed border-sky-300 space-y-2.5">
                                <div>
                                    <div className="text-xs font-black text-sky-950">
                                        🎥 Enviar Vídeo ou Foto Real desta Peça (máx. 45 MB por arquivo)
                                    </div>
                                    <div className="text-[10.5px] text-sky-800">
                                        No celular, use os botões diretos da câmera ou escolha vários arquivos da galeria de uma vez!
                                    </div>
                                </div>
                                <input
                                    type="text"
                                    value={mediaCaption}
                                    onChange={(e) => setMediaCaption(e.target.value)}
                                    placeholder="Legenda opcional antes de enviar (ex: 'Mostrando os 6 parafusos Allen e o encaixe da mangueira')"
                                    className="w-full px-2.5 py-1.5 rounded-lg border border-sky-200 bg-white text-xs font-medium focus:outline-none focus:border-sky-500"
                                />
                                <div className="grid grid-cols-3 gap-2">
                                    <label
                                        className={`py-2.5 px-2 rounded-xl font-black text-xs text-white text-center cursor-pointer transition ${
                                            uploadingMedia ? 'bg-slate-400 pointer-events-none' : 'bg-indigo-600 hover:bg-indigo-500'
                                        }`}
                                    >
                                        {uploadingMedia ? uploadProgressText || '⏳...' : '📹 Gravar Vídeo'}
                                        <input
                                            type="file"
                                            accept="video/*"
                                            capture="environment"
                                            onChange={handleUploadPartMedia}
                                            className="hidden"
                                        />
                                    </label>
                                    <label
                                        className={`py-2.5 px-2 rounded-xl font-black text-xs text-white text-center cursor-pointer transition ${
                                            uploadingMedia ? 'bg-slate-400 pointer-events-none' : 'bg-sky-600 hover:bg-sky-500'
                                        }`}
                                    >
                                        📷 Tirar Foto
                                        <input
                                            type="file"
                                            accept="image/*"
                                            capture="environment"
                                            onChange={handleUploadPartMedia}
                                            className="hidden"
                                        />
                                    </label>
                                    <label
                                        className={`py-2.5 px-2 rounded-xl font-black text-xs text-sky-950 text-center cursor-pointer transition border border-sky-300 ${
                                            uploadingMedia ? 'bg-slate-200 pointer-events-none' : 'bg-white hover:bg-sky-100'
                                        }`}
                                    >
                                        🖼️ Galeria (Vários)
                                        <input
                                            type="file"
                                            accept="image/*,video/*"
                                            multiple
                                            onChange={handleUploadPartMedia}
                                            className="hidden"
                                        />
                                    </label>
                                </div>
                            </div>

                            {/* Galeria de Vídeos & Fotos da Peça */}
                            <div>
                                <div className="text-[11px] font-black uppercase text-slate-600 mb-2">
                                    Galeria Salva ({selectedPart.media?.length || 0})
                                </div>
                                {!selectedPart.media || selectedPart.media.length === 0 ? (
                                    <div className="text-center py-6 bg-slate-50 rounded-xl border border-slate-200 text-slate-500 font-semibold">
                                        Nenhum vídeo ou foto anexado ainda para {selectedPart.code}.
                                    </div>
                                ) : (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        {selectedPart.media.map((m) => (
                                            <div key={m.id} className="rounded-xl border border-slate-200 overflow-hidden bg-slate-950 flex flex-col">
                                                {m.type === 'video' ? (
                                                    <video
                                                        src={m.url}
                                                        controls
                                                        playsInline
                                                        className="w-full max-h-56 bg-black object-contain"
                                                    />
                                                ) : (
                                                    <a href={m.url} target="_blank" rel="noreferrer" className="block bg-slate-900">
                                                        <img
                                                            src={m.url}
                                                            alt={m.caption || m.name}
                                                            className="w-full max-h-56 object-contain"
                                                        />
                                                    </a>
                                                )}
                                                <div className="bg-white px-2.5 py-2 flex items-center justify-between gap-2 text-[11px]">
                                                    <div className="min-w-0">
                                                        <div className="font-black text-slate-800 truncate">
                                                            {m.type === 'video' ? '🎬' : '📸'} {m.caption || m.name}
                                                        </div>
                                                        <div className="text-[9.5px] text-slate-500">
                                                            {new Date(m.uploadedAt).toLocaleDateString('pt-BR')} • {m.uploadedBy || 'gestor'}
                                                        </div>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleRemovePartMedia(m)}
                                                        className="px-2 py-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 font-black cursor-pointer shrink-0"
                                                    >
                                                        Excluir
                                                    </button>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Sub-modal: Editar Status/Posição de um dos 6 Cassetes K7 */}
            {editingK7 && (
                <div className="fixed inset-0 z-[60] bg-slate-950/70 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full overflow-hidden border border-slate-200">
                        <div className="bg-[#0F3F5C] text-white px-4 py-3 flex items-center justify-between">
                            <h3 className="text-sm font-black !text-white">⚙️ Configurar {editingK7.id}</h3>
                            <button type="button" onClick={() => setEditingK7(null)} className="text-white/80 font-black text-xl cursor-pointer">
                                ×
                            </button>
                        </div>
                        <div className="p-4 space-y-3 text-xs">
                            <div>
                                <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">Situação Atual</label>
                                <div className="grid grid-cols-2 gap-1.5">
                                    {(['na_maquina', 'setup_pronto', 'em_limpeza', 'guardado'] as const).map((st) => (
                                        <button
                                            key={st}
                                            type="button"
                                            onClick={() =>
                                                setEditingK7({
                                                    ...editingK7,
                                                    status: st,
                                                    machinePosition: st === 'na_maquina' ? editingK7.machinePosition || 1 : null,
                                                })
                                            }
                                            className={`py-2 px-2 rounded-xl border font-black cursor-pointer ${
                                                editingK7.status === st
                                                    ? 'bg-[#0F3F5C] text-white border-[#0F3F5C]'
                                                    : 'bg-slate-50 text-slate-700 border-slate-200'
                                            }`}
                                        >
                                            {STATUS_META[st].dot} {STATUS_META[st].label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {editingK7.status === 'na_maquina' && (
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-emerald-700 mb-1">
                                        Posição na Trefila 1 (1 a 4)
                                    </label>
                                    <div className="grid grid-cols-4 gap-1.5">
                                        {([1, 2, 3, 4] as const).map((pos) => (
                                            <button
                                                key={pos}
                                                type="button"
                                                onClick={() => setEditingK7({ ...editingK7, machinePosition: pos })}
                                                className={`py-2 rounded-xl border font-black cursor-pointer ${
                                                    editingK7.machinePosition === pos
                                                        ? 'bg-emerald-600 text-white border-emerald-600'
                                                        : 'bg-white text-slate-700 border-slate-300'
                                                }`}
                                            >
                                                Pos. {pos}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            <div>
                                <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">
                                    Bitola / Setup Montado
                                </label>
                                <input
                                    type="text"
                                    value={editingK7.currentBitola || ''}
                                    onChange={(e) => setEditingK7({ ...editingK7, currentBitola: e.target.value })}
                                    placeholder="Ex: 5,50 → 4,20 mm"
                                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                                />
                            </div>

                            <div className="flex justify-end gap-2 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setEditingK7(null)}
                                    className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 font-black cursor-pointer"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleSaveK7Unit(editingK7)}
                                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black cursor-pointer"
                                >
                                    ✅ Salvar {editingK7.id}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default TrefilaK7ManagerModal;
