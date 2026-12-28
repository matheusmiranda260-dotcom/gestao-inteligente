import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabaseClient';
import type { User } from '../types';
import { createEpiRequest } from '../services/epiRequestService';
import TrefilaK7Viewer3D from './TrefilaK7Viewer3D';
import {
    K7CassetteUnit,
    K7ControlStore,
    K7MeshGroupId,
    K7PartItem,
    K7UnitStatus,
    getDefaultK7Store,
    loadK7Store,
    saveK7Store,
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

const TrefilaK7ManagerModal: React.FC<TrefilaK7ManagerModalProps> = ({
    isOpen,
    onClose,
    currentUser,
    showNotification,
}) => {
    const [store, setStore] = useState<K7ControlStore>(getDefaultK7Store);
    const [explodePct, setExplodePct] = useState<number>(0);
    const [selectedGroup, setSelectedGroup] = useState<K7MeshGroupId | null>('aneis');
    const [selectedPartId, setSelectedPartId] = useState<string>('k7p-aneis');
    const [camTrigger, setCamTrigger] = useState<{ view: 'iso' | 'front' | 'side' | 'top'; seq: number }>({ view: 'iso', seq: 0 });
    const [partFilter, setPartFilter] = useState<'all' | 'buy'>('all');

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
            if (mounted) setStore(loaded);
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

    const visibleParts = useMemo(
        () => (partFilter === 'buy' ? store.parts.filter((p) => p.qtyStored < p.minStock) : store.parts),
        [store.parts, partFilter]
    );

    if (!isOpen) return null;

    const handleSelect3DGroup = (group: K7MeshGroupId) => {
        setSelectedGroup(group);
        const match = store.parts.find((p) => p.meshGroup === group);
        if (match) setSelectedPartId(match.id);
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
        showNotification(`✅ Peça "${created.name}" adicionada ao catálogo do K7!`, 'success');
    };

    const handleDeletePart = async (part: K7PartItem) => {
        if (!window.confirm(`Remover "${part.name}" da lista de peças do K7?`)) return;
        const nextParts = store.parts.filter((p) => p.id !== part.id);
        await persistStore({ ...store, parts: nextParts });
        if (selectedPartId === part.id && nextParts[0]) setSelectedPartId(nextParts[0].id);
    };

    const handleSaveK7Unit = async (unit: K7CassetteUnit) => {
        // Se colocou na máquina em uma posição (1..4), limpa essa posição de outro K7 se houver conflito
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
            machine: 'Trefila 1 (Cassete K7 Atomat)',
            priority: part.qtyStored === 0 ? 'Urgente' : 'Normal',
            item: `[K7 ${part.code}] ${part.name}`,
            quantity: deficit,
            size: part.dimensions,
            notes: `Reposição Cassete K7 Atomat • Estoque atual: ${part.qtyStored} (Mín: ${part.minStock})`,
        });
        showNotification(`🛒 Solicitação de ${deficit}x "${part.name}" enviada para Compras (Processos ADM)!`, 'success');
    };

    const inMachineCount = store.cassettes.filter((c) => c.status === 'na_maquina').length;

    return (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
            <div className="bg-slate-100 rounded-2xl shadow-2xl w-full max-w-[1380px] h-[94vh] flex flex-col overflow-hidden border border-slate-300">
                {/* Cabeçalho */}
                <div className="bg-gradient-to-r from-[#092334] via-[#0F3F5C] to-[#0369A1] text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2.5">
                        <span className="text-xl">🧊</span>
                        <div>
                            <div className="text-[10px] font-black uppercase tracking-wider text-cyan-200">
                                Trefila 1 • Gêmeo Digital 3D & Estoque de Peças
                            </div>
                            <h2 className="text-base font-black !text-white leading-tight">
                                Cassetes Atomat Modelo M (K7) — {inMachineCount}/4 Posições na Máquina • 6 Cassetes no Total
                            </h2>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        {partsToBuyCount > 0 && (
                            <button
                                type="button"
                                onClick={() => setPartFilter(partFilter === 'buy' ? 'all' : 'buy')}
                                className="px-3 py-1 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-black animate-pulse cursor-pointer"
                            >
                                🚨 {partsToBuyCount} peça(s) p/ Comprar
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-3 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white font-black text-sm cursor-pointer"
                        >
                            ✕ Fechar
                        </button>
                    </div>
                </div>

                {/* Faixa dos 6 Cassetes K7 (4 posições na máquina + reservas/limpeza) */}
                <div className="bg-white border-b border-slate-200 px-3 py-2 shrink-0">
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
                <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-3 p-3 overflow-hidden">
                    {/* Esquerda: Visualizador 3D Interativo + Controles Montado / Explodido */}
                    <div className="lg:col-span-7 flex flex-col gap-2 min-h-[340px]">
                        <div className="bg-white rounded-xl border border-slate-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 shadow-xs shrink-0">
                            <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                                <span className="text-[11px] font-black uppercase text-slate-700 shrink-0">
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
                                <span className="text-[11px] font-black uppercase text-sky-700 shrink-0">
                                    Explodido ({explodePct}%)
                                </span>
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
                                    Desmontar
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
                                selectedGroup={selectedGroup}
                                lowStockGroups={lowStockGroups}
                                onSelectGroup={handleSelect3DGroup}
                                cameraPresetTrigger={camTrigger}
                            />
                        </div>
                    </div>

                    {/* Direita: Ficha da Peça Selecionada + Lista de Todas as Peças */}
                    <div className="lg:col-span-5 flex flex-col gap-2.5 overflow-hidden">
                        {/* Ficha da Peça Selecionada */}
                        {selectedPart && (
                            <div className="bg-white rounded-xl border-2 border-sky-300 p-3 shadow-sm space-y-2.5 shrink-0">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5">
                                            <span className="px-2 py-0.5 rounded bg-[#0F3F5C] text-white text-[10px] font-black">
                                                {selectedPart.code}
                                            </span>
                                            <span className="text-[10px] font-bold text-slate-500">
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
                                            placeholder="Medidas exatas (mm)..."
                                            className="w-full mt-0.5 text-[11px] font-semibold text-slate-600 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-sky-500 focus:outline-none"
                                        />
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => handleSendPartToCompras(selectedPart)}
                                        className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10.5px] font-black shrink-0 cursor-pointer"
                                        title="Enviar pedido de reposição direto para Compras no Processos ADM"
                                    >
                                        🛒 Pedir Compras
                                    </button>
                                </div>

                                {/* 4 Contadores Rápidos: Na Máquina / Limpando / Guardado / Mínimo */}
                                <div className="grid grid-cols-4 gap-1.5 text-center">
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

                        {/* Lista Completa de Peças do K7 */}
                        <div className="bg-white rounded-xl border border-slate-200 flex-1 flex flex-col overflow-hidden shadow-xs">
                            <div className="bg-slate-50 border-b border-slate-200 px-3 py-2 flex items-center justify-between gap-2 shrink-0">
                                <div className="flex items-center gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => setPartFilter('all')}
                                        className={`px-2 py-0.5 rounded-lg text-[10.5px] font-black cursor-pointer ${
                                            partFilter === 'all' ? 'bg-[#0F3F5C] text-white' : 'bg-slate-200 text-slate-700'
                                        }`}
                                    >
                                        Todas ({store.parts.length})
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
                                <button
                                    type="button"
                                    onClick={() => setAddingPart((v) => !v)}
                                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10.5px] font-black cursor-pointer"
                                >
                                    + Nova Peça
                                </button>
                            </div>

                            {addingPart && (
                                <form onSubmit={handleAddCustomPart} className="p-2.5 bg-emerald-50 border-b border-emerald-200 space-y-2 text-xs shrink-0">
                                    <div className="grid grid-cols-3 gap-1.5">
                                        <input
                                            type="text"
                                            value={newPartCode}
                                            onChange={(e) => setNewPartCode(e.target.value)}
                                            placeholder="Código"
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
                                    <div className="grid grid-cols-3 gap-1.5">
                                        <input
                                            type="text"
                                            value={newPartDims}
                                            onChange={(e) => setNewPartDims(e.target.value)}
                                            placeholder="Medidas (mm)"
                                            className="col-span-2 px-2 py-1 rounded border border-slate-300 bg-white"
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
                                            className="px-2 py-1 rounded border border-slate-300 bg-white text-[11px] font-bold"
                                        >
                                            <option value="aneis">Posição 3D: Anéis/Rolos</option>
                                            <option value="eixos">Posição 3D: Eixos</option>
                                            <option value="rolamentos">Posição 3D: Rolamentos</option>
                                            <option value="espacadores">Posição 3D: Espaçadores</option>
                                            <option value="vedacoes">Posição 3D: Vedações</option>
                                            <option value="blocos">Posição 3D: Blocos</option>
                                            <option value="mangueiras">Posição 3D: Mangueiras</option>
                                            <option value="parafusos">Posição 3D: Parafusos</option>
                                            <option value="outro">Posição 3D: Geral</option>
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

                            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                                {visibleParts.map((p) => {
                                    const active = p.id === selectedPart?.id;
                                    const needBuy = p.qtyStored < p.minStock;
                                    return (
                                        <div
                                            key={p.id}
                                            onClick={() => {
                                                setSelectedPartId(p.id);
                                                setSelectedGroup(p.meshGroup);
                                            }}
                                            className={`px-3 py-2 flex items-center justify-between gap-2 text-xs cursor-pointer transition ${
                                                active
                                                    ? 'bg-sky-50 border-l-4 border-l-sky-600'
                                                    : needBuy
                                                        ? 'bg-rose-50/40 hover:bg-rose-50'
                                                        : 'hover:bg-slate-50'
                                            }`}
                                        >
                                            <div className="min-w-0">
                                                <div className="font-black text-slate-900 truncate">
                                                    <span className="text-sky-800 mr-1">{p.code}</span>
                                                    {p.name}
                                                </div>
                                                <div className="text-[10px] text-slate-500 truncate">{p.dimensions}</div>
                                            </div>
                                            <div className="flex items-center gap-1.5 shrink-0">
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
