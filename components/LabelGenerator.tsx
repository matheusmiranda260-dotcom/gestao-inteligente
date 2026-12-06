import React, { useState, useMemo } from 'react';
import type { StockItem } from '../types';

interface LabelGeneratorProps {
    stock?: StockItem[];
}

interface LabelEntry {
    id: string;
    lot: string;
    bitola: string;
    materialType?: string;
    weight?: number;
    isManual?: boolean;
}

const normalizeBitolaKey = (raw?: string | null): string => {
    const str = String(raw || '').trim().replace(',', '.');
    const numMatch = str.match(/\d+(\.\d+)?/);
    if (numMatch) {
        const num = parseFloat(numMatch[0]);
        if (!isNaN(num)) return num.toFixed(2);
    }
    return str.toLowerCase();
};

const isAllowedMaterial = (raw?: string | null): boolean => {
    const m = String(raw || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return m.includes('CA-60') || m.includes('CA60') || m.includes('FIO MAQUINA');
};

const normalizeMaterialLabel = (raw?: string | null): 'CA-60' | 'Fio Máquina' => {
    const m = String(raw || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return m.includes('FIO MAQUINA') ? 'Fio Máquina' : 'CA-60';
};

const formatBitolaDisplay = (raw?: string | null): string => {
    const str = String(raw || '').trim();
    if (!str) return '-';
    // Extrair número para formatar bonito (ex: "5.00" -> "5mm", "4.20" -> "4,2mm", "3,20mm" -> "3,2mm")
    const numMatch = str.replace(',', '.').match(/\d+(\.\d+)?/);
    if (numMatch) {
        const num = parseFloat(numMatch[0]);
        if (!isNaN(num)) {
            const formatted = Number.isInteger(num)
                ? String(num)
                : String(num).replace('.', ',');
            return `${formatted}mm`;
        }
    }
    return str.toLowerCase().endsWith('mm') ? str : `${str}mm`;
};

const formatLotDisplay = (raw?: string | null): string => {
    const str = String(raw || '').trim();
    return str.replace(/^lote\s*#?/i, '').trim() || '-';
};

const LabelCard: React.FC<{
    lot: string;
    bitola: string;
    widthCm: number;
    heightCm: number;
    scale?: number;
}> = ({ lot, bitola, widthCm, heightCm, scale = 1 }) => {
    const bitolaLabel = formatBitolaDisplay(bitola);
    const lotLabel = formatLotDisplay(lot);

    return (
        <div
            className="bg-white border-[4px] border-black flex flex-col select-none shadow-md overflow-hidden"
            style={{
                width: `${widthCm * scale}cm`,
                height: `${heightCm * scale}cm`,
                boxSizing: 'border-box',
                containerType: 'size',
                WebkitPrintColorAdjust: 'exact',
                printColorAdjust: 'exact',
            }}
        >
            {/* CABEÇALHO: Logo ITA AÇOS + Bitola em destaque preto */}
            <div
                className="flex flex-row border-b-[4px] border-black items-center shrink-0"
                style={{ height: '20cqh' }}
            >
                <div
                    className="flex items-center justify-center border-r-[4px] border-black h-full bg-white"
                    style={{ width: '38cqw', padding: '2cqmin' }}
                >
                    <img
                        src="/ita-acos-logo.png"
                        alt="Logo Grupo Ita Aços"
                        className="object-contain w-full h-full"
                    />
                </div>
                <div className="flex-1 flex items-center justify-center h-full bg-[#111111] px-2">
                    <span
                        className="block font-black text-white leading-none tracking-tight text-center"
                        style={{ fontSize: bitolaLabel.length > 5 ? '13cqw' : '16cqw' }}
                    >
                        {bitolaLabel}
                    </span>
                </div>
            </div>

            {/* CORPO CENTRAL: Rótulos menores (LOTE / BITOLA) + Valores GIGANTES em negrito */}
            <div className="flex-1 flex flex-col items-center justify-center bg-[#f8fafc] px-3 text-center" style={{ gap: '7cqh' }}>
                <div className="flex flex-col items-center justify-center">
                    <span
                        className="font-bold text-slate-700 uppercase tracking-widest leading-none"
                        style={{ fontSize: '6cqw', marginBottom: '1.5cqh' }}
                    >
                        LOTE
                    </span>
                    <span
                        className="font-black text-black leading-none tracking-tight whitespace-nowrap"
                        style={{
                            fontSize: lotLabel.length > 6 ? '18cqw' : lotLabel.length > 4 ? '23cqw' : '27cqw',
                            fontWeight: 900
                        }}
                    >
                        {lotLabel}
                    </span>
                </div>
                <div className="flex flex-col items-center justify-center">
                    <span
                        className="font-bold text-slate-700 uppercase tracking-widest leading-none"
                        style={{ fontSize: '6cqw', marginBottom: '1.5cqh' }}
                    >
                        BITOLA
                    </span>
                    <span
                        className="font-black text-black leading-none tracking-tight whitespace-nowrap"
                        style={{
                            fontSize: bitolaLabel.length > 6 ? '16cqw' : '22cqw',
                            fontWeight: 900
                        }}
                    >
                        {bitolaLabel}
                    </span>
                </div>
            </div>

            {/* RODAPÉ PRETO */}
            <div
                className="flex items-center justify-center border-t-[4px] border-black bg-[#0a0a0a] shrink-0"
                style={{ height: '7cqh' }}
            >
                <span
                    className="font-bold text-white tracking-widest uppercase leading-none"
                    style={{ fontSize: '3.2cqw' }}
                >
                    ITA AÇOS - GESTÃO INTELIGENTE
                </span>
            </div>
        </div>
    );
};

const LabelGenerator: React.FC<LabelGeneratorProps> = ({ stock = [] }) => {
    const [labelWidth, setLabelWidth] = useState<number>(10);
    const [labelHeight, setLabelHeight] = useState<number>(15);

    // Filtros de busca no estoque
    const [searchQuery, setSearchQuery] = useState<string>('');
    const [materialFilter, setMaterialFilter] = useState<string>('ALL');
    const [bitolaFilter, setBitolaFilter] = useState<string>('ALL');
    const [onlyAvailable, setOnlyAvailable] = useState<boolean>(true);

    // IDs dos lotes selecionados do estoque + etiquetas manuais avulsas
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [manualLabels, setManualLabels] = useState<LabelEntry[]>([]);
    const [manualLotInput, setManualLotInput] = useState<string>('');
    const [manualBitolaInput, setManualBitolaInput] = useState<string>('');

    // Normalizar lista de lotes do estoque (APENAS CA-60 e Fio Máquina)
    const stockLots = useMemo<LabelEntry[]>(() => {
        return (stock || [])
            .filter(item => Boolean(item && item.internalLot && isAllowedMaterial(item.materialType)))
            .map(item => ({
                id: item.id,
                lot: formatLotDisplay(item.internalLot),
                bitola: String(item.bitola || '').trim(),
                materialType: normalizeMaterialLabel(item.materialType),
                weight: Number(item.remainingQuantity ?? item.initialQuantity ?? 0),
                isManual: false,
            }));
    }, [stock]);

    const availableBitolas = useMemo(() => {
        const map = new Map<string, string>(); // key (ex: "3.40") -> label (ex: "3,4mm")
        stockLots.forEach(item => {
            if (materialFilter !== 'ALL' && item.materialType !== materialFilter) return;
            const key = normalizeBitolaKey(item.bitola);
            if (key && !map.has(key)) {
                map.set(key, formatBitolaDisplay(item.bitola));
            }
        });
        return Array.from(map.entries())
            .sort((a, b) => (parseFloat(a[0]) || 0) - (parseFloat(b[0]) || 0))
            .map(([key, label]) => ({ key, label }));
    }, [stockLots, materialFilter]);

    const filteredStockLots = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return (stock || [])
            .filter(item => {
                if (!item || !item.internalLot) return false;
                if (!isAllowedMaterial(item.materialType)) return false;
                const matLabel = normalizeMaterialLabel(item.materialType);
                if (onlyAvailable) {
                    const st = String(item.status || '').toLowerCase();
                    if (st.includes('consumido') || st.includes('finalizado') || st.includes('sucata')) {
                        return false;
                    }
                    const rem = Number(item.remainingQuantity ?? item.initialQuantity ?? 0);
                    if (rem <= 0) return false;
                }
                if (materialFilter !== 'ALL' && matLabel !== materialFilter) {
                    return false;
                }
                if (bitolaFilter !== 'ALL' && normalizeBitolaKey(item.bitola) !== bitolaFilter) {
                    return false;
                }
                if (q) {
                    const lotStr = formatLotDisplay(item.internalLot).toLowerCase();
                    const bitStr = formatBitolaDisplay(item.bitola).toLowerCase();
                    const matStr = matLabel.toLowerCase();
                    return lotStr.includes(q) || bitStr.includes(q) || matStr.includes(q);
                }
                return true;
            })
            .map(item => ({
                id: item.id,
                lot: formatLotDisplay(item.internalLot),
                bitola: String(item.bitola || '').trim(),
                materialType: normalizeMaterialLabel(item.materialType),
                weight: Number(item.remainingQuantity ?? item.initialQuantity ?? 0),
                isManual: false,
            }))
            .sort((a, b) => b.lot.localeCompare(a.lot, undefined, { numeric: true }));
    }, [stock, searchQuery, materialFilter, bitolaFilter, onlyAvailable]);

    const toggleSelectId = (id: string) => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const handleSelectAllFiltered = () => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            filteredStockLots.forEach(item => next.add(item.id));
            return next;
        });
    };

    const handleClearSelection = () => {
        setSelectedIds(new Set());
        setManualLabels([]);
    };

    const handleAddManualLabel = (e: React.FormEvent) => {
        e.preventDefault();
        const lot = formatLotDisplay(manualLotInput);
        const bitola = manualBitolaInput.trim();
        if (!lot || lot === '-' || !bitola) return;
        setManualLabels(prev => [
            ...prev,
            {
                id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                lot,
                bitola,
                materialType: 'Avulsa',
                isManual: true,
            },
        ]);
        setManualLotInput('');
        setManualBitolaInput('');
    };

    const handleRemoveManualLabel = (id: string) => {
        setManualLabels(prev => prev.filter(m => m.id !== id));
    };

    // Lista final de etiquetas selecionadas para imprimir (estoque + manuais)
    const selectedLabels = useMemo<LabelEntry[]>(() => {
        const fromStock = stockLots
            .filter(item => selectedIds.has(item.id))
            .sort((a, b) => a.lot.localeCompare(b.lot, undefined, { numeric: true }));
        return [...fromStock, ...manualLabels];
    }, [stockLots, selectedIds, manualLabels]);

    // Impressão em lote: 1 página por etiqueta selecionada, preservando cores e dimensões exatas
    const handlePrintSelected = () => {
        if (selectedLabels.length === 0) {
            alert('Selecione pelo menos 1 lote na lista (ou adicione uma etiqueta avulsa) para imprimir.');
            return;
        }

        const logoUrl = `${window.location.origin}/ita-acos-logo.png`;
        const labelsHtml = selectedLabels
            .map((item, idx) => {
                const bitolaLabel = formatBitolaDisplay(item.bitola);
                const lotLabel = formatLotDisplay(item.lot);
                const bitolaHeaderSize = bitolaLabel.length > 5 ? '13cqw' : '16cqw';
                const lotBodySize = lotLabel.length > 6 ? '18cqw' : lotLabel.length > 4 ? '23cqw' : '27cqw';
                const bitolaBodySize = bitolaLabel.length > 6 ? '16cqw' : '22cqw';
                const breakRule = idx < selectedLabels.length - 1 ? 'page-break-after: always; break-after: page;' : '';

                return `
                    <div class="label-page" style="${breakRule}">
                        <div class="label-box">
                            <div class="label-header">
                                <div class="label-logo">
                                    <img src="${logoUrl}" alt="ITA AÇOS" />
                                </div>
                                <div class="label-top-bitola" style="font-size: ${bitolaHeaderSize};">
                                    ${bitolaLabel}
                                </div>
                            </div>
                            <div class="label-body">
                                <div class="label-field">
                                    <div class="label-caption">LOTE</div>
                                    <div class="label-value" style="font-size: ${lotBodySize};">${lotLabel}</div>
                                </div>
                                <div class="label-field">
                                    <div class="label-caption">BITOLA</div>
                                    <div class="label-value" style="font-size: ${bitolaBodySize};">${bitolaLabel}</div>
                                </div>
                            </div>
                            <div class="label-footer">
                                ITA AÇOS - GESTÃO INTELIGENTE
                            </div>
                        </div>
                    </div>
                `;
            })
            .join('\n');

        const printWindow = window.open('', '_blank', 'width=900,height=700');
        if (!printWindow) {
            alert('Permita pop-ups no navegador para abrir a tela de impressão.');
            return;
        }

        printWindow.document.write(`
            <!DOCTYPE html>
            <html lang="pt-BR">
            <head>
                <meta charset="UTF-8" />
                <title>Etiquetas de Lotes - ITA AÇOS (${selectedLabels.length})</title>
                <style>
                    @page {
                        size: ${labelWidth}cm ${labelHeight}cm;
                        margin: 0mm;
                    }
                    * {
                        box-sizing: border-box;
                        -webkit-print-color-adjust: exact !important;
                        print-color-adjust: exact !important;
                    }
                    html, body {
                        margin: 0;
                        padding: 0;
                        background: #ffffff;
                        font-family: Arial, Helvetica, sans-serif;
                    }
                    .label-page {
                        width: ${labelWidth}cm;
                        height: ${labelHeight}cm;
                        padding: 0.25cm;
                        display: flex;
                        align-items: stretch;
                        justify-content: stretch;
                    }
                    .label-box {
                        width: 100%;
                        height: 100%;
                        border: 4px solid #000000;
                        display: flex;
                        flex-direction: column;
                        background: #ffffff;
                        container-type: size;
                        overflow: hidden;
                    }
                    .label-header {
                        height: 20cqh;
                        display: flex;
                        flex-direction: row;
                        border-bottom: 4px solid #000000;
                        flex-shrink: 0;
                    }
                    .label-logo {
                        width: 38cqw;
                        height: 100%;
                        border-right: 4px solid #000000;
                        background: #ffffff;
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        padding: 2cqmin;
                    }
                    .label-logo img {
                        width: 100%;
                        height: 100%;
                        object-fit: contain;
                    }
                    .label-top-bitola {
                        flex: 1;
                        height: 100%;
                        background: #111111;
                        color: #ffffff;
                        font-weight: 900;
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        line-height: 1;
                        letter-spacing: -0.02em;
                    }
                    .label-body {
                        flex: 1;
                        background: #f8fafc;
                        display: flex;
                        flex-direction: column;
                        align-items: center;
                        justify-content: center;
                        gap: 7cqh;
                        padding: 0 3cqw;
                        text-align: center;
                    }
                    .label-field {
                        display: flex;
                        flex-direction: column;
                        align-items: center;
                        justify-content: center;
                    }
                    .label-caption {
                        font-weight: 700;
                        font-size: 6cqw;
                        color: #334155;
                        text-transform: uppercase;
                        letter-spacing: 0.12em;
                        line-height: 1;
                        margin-bottom: 1.5cqh;
                    }
                    .label-value {
                        font-weight: 900;
                        color: #000000;
                        line-height: 1;
                        letter-spacing: -0.02em;
                        white-space: nowrap;
                    }
                    .label-footer {
                        height: 7cqh;
                        background: #0a0a0a;
                        color: #ffffff;
                        border-top: 4px solid #000000;
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        font-weight: 700;
                        font-size: 3.2cqw;
                        letter-spacing: 0.1em;
                        text-transform: uppercase;
                        flex-shrink: 0;
                    }
                </style>
            </head>
            <body>
                ${labelsHtml}
                <script>
                    window.onload = function() {
                        setTimeout(function() {
                            window.focus();
                            window.print();
                        }, 300);
                    };
                </script>
            </body>
            </html>
        `);
        printWindow.document.close();
    };

    const previewLabel = selectedLabels[0] || {
        id: 'preview-sample',
        lot: '8089',
        bitola: '5mm',
    };

    return (
        <div className="flex flex-col h-full bg-slate-100 overflow-hidden">
            <div className="flex-1 overflow-y-auto p-4 md:p-6 custom-scrollbar">
                <div className="max-w-7xl mx-auto space-y-5">
                    {/* Cabeçalho Principal */}
                    <div className="bg-[#002060] rounded-2xl shadow-md px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-white">
                        <div>
                            <h2 className="text-xl font-black !text-white flex items-center gap-2">
                                <span>🏷️</span>
                                <span className="!text-white">Gerador de Etiquetas de Lotes</span>
                            </h2>
                            <p className="!text-blue-200 text-xs mt-0.5">
                                Selecione os lotes de CA-60 ou Fio Máquina e imprima uma etiqueta para cada lote.
                            </p>
                        </div>

                        <div className="flex items-center flex-wrap gap-3">
                            {/* Dimensões da etiqueta */}
                            <div className="flex items-center gap-2 bg-white/10 border border-white/20 rounded-xl px-3 py-1.5 text-xs">
                                <span className="font-bold text-blue-200">Tam (cm):</span>
                                <input
                                    type="number"
                                    min={5}
                                    max={30}
                                    value={labelWidth}
                                    onChange={e => setLabelWidth(Math.max(5, Number(e.target.value) || 10))}
                                    className="w-12 bg-white text-slate-900 font-black text-center rounded px-1 py-0.5 outline-none"
                                    title="Largura em cm"
                                />
                                <span className="font-bold">×</span>
                                <input
                                    type="number"
                                    min={5}
                                    max={30}
                                    value={labelHeight}
                                    onChange={e => setLabelHeight(Math.max(5, Number(e.target.value) || 15))}
                                    className="w-12 bg-white text-slate-900 font-black text-center rounded px-1 py-0.5 outline-none"
                                    title="Altura em cm"
                                />
                            </div>

                            <button
                                type="button"
                                onClick={handlePrintSelected}
                                disabled={selectedLabels.length === 0}
                                className="px-5 py-2.5 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-black text-sm rounded-xl shadow-lg transition flex items-center gap-2 cursor-pointer"
                            >
                                <span>🖨️</span>
                                <span>
                                    Imprimir {selectedLabels.length > 0 ? `${selectedLabels.length} Etiqueta${selectedLabels.length > 1 ? 's' : ''}` : 'Etiquetas'}
                                </span>
                            </button>
                        </div>
                    </div>

                    {/* Corpo em 2 colunas: Esquerda = Seleção de Lotes do Estoque | Direita = Pré-visualização */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                        {/* COLUNA ESQUERDA: Lista de Lotes do Estoque (7 cols) */}
                        <div className="lg:col-span-7 bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden flex flex-col">
                            {/* Filtros */}
                            <div className="p-4 bg-slate-50 border-b border-slate-200 space-y-3">
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                    <input
                                        type="text"
                                        value={searchQuery}
                                        onChange={e => setSearchQuery(e.target.value)}
                                        placeholder="🔍 Buscar nº do lote..."
                                        className="px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-bold text-slate-800 outline-none focus:border-[#002060]"
                                    />
                                    <select
                                        value={materialFilter}
                                        onChange={e => {
                                            setMaterialFilter(e.target.value);
                                            setBitolaFilter('ALL');
                                        }}
                                        className="px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-bold text-slate-700 outline-none"
                                    >
                                        <option value="ALL">CA-60 e Fio Máquina</option>
                                        <option value="CA-60">CA-60</option>
                                        <option value="Fio Máquina">Fio Máquina</option>
                                    </select>
                                    <select
                                        value={bitolaFilter}
                                        onChange={e => setBitolaFilter(e.target.value)}
                                        className="px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-bold text-slate-700 outline-none"
                                    >
                                        <option value="ALL">Todas Bitolas</option>
                                        {availableBitolas.map(bit => (
                                            <option key={bit.key} value={bit.key}>{bit.label}</option>
                                        ))}
                                    </select>
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <label className="flex items-center gap-2 text-xs font-bold text-slate-600 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={onlyAvailable}
                                            onChange={e => setOnlyAvailable(e.target.checked)}
                                            className="w-4 h-4 accent-[#002060]"
                                        />
                                        <span>Apenas lotes disponíveis em estoque ({filteredStockLots.length})</span>
                                    </label>

                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={handleSelectAllFiltered}
                                            className="px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#002060] border border-blue-200 text-xs font-black transition cursor-pointer"
                                        >
                                            ✓ Selecionar Todos ({filteredStockLots.length})
                                        </button>
                                        {selectedLabels.length > 0 && (
                                            <button
                                                type="button"
                                                onClick={handleClearSelection}
                                                className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-black transition cursor-pointer"
                                            >
                                                ✕ Limpar ({selectedLabels.length})
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* Tabela de Seleção de Lotes */}
                            <div className="max-h-[430px] overflow-y-auto divide-y divide-slate-100">
                                {filteredStockLots.length === 0 ? (
                                    <div className="p-8 text-center text-sm text-slate-400 font-semibold">
                                        Nenhum lote encontrado com os filtros atuais.
                                    </div>
                                ) : (
                                    filteredStockLots.map(item => {
                                        const isChecked = selectedIds.has(item.id);
                                        return (
                                            <label
                                                key={item.id}
                                                className={`flex items-center justify-between gap-3 px-4 py-2.5 cursor-pointer transition ${
                                                    isChecked ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                                                }`}
                                            >
                                                <div className="flex items-center gap-3 min-w-0">
                                                    <input
                                                        type="checkbox"
                                                        checked={isChecked}
                                                        onChange={() => toggleSelectId(item.id)}
                                                        className="w-4 h-4 accent-[#002060] shrink-0"
                                                    />
                                                    <div className="min-w-0">
                                                        <div className="flex items-center gap-2">
                                                            <span className="font-black text-slate-900 text-sm font-mono">
                                                                LOTE: {item.lot}
                                                            </span>
                                                            <span className="px-2 py-0.5 rounded bg-slate-900 text-white text-[11px] font-black">
                                                                {formatBitolaDisplay(item.bitola)}
                                                            </span>
                                                        </div>
                                                        <div className="text-[11px] text-slate-500 font-medium truncate">
                                                            {item.materialType || 'Material'} {item.weight && item.weight > 0 ? `• ${Math.round(item.weight).toLocaleString('pt-BR')} kg` : ''}
                                                        </div>
                                                    </div>
                                                </div>
                                                <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                                                    isChecked ? 'bg-[#002060] text-white' : 'bg-slate-100 text-slate-400'
                                                }`}>
                                                    {isChecked ? 'Selecionado' : 'Marcar'}
                                                </span>
                                            </label>
                                        );
                                    })
                                )}
                            </div>

                            {/* Etiqueta Avulsa / Manual (Opcional) */}
                            <form
                                onSubmit={handleAddManualLabel}
                                className="p-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center gap-2"
                            >
                                <span className="text-[11px] font-black uppercase text-slate-500 mr-1">
                                    + Avulsa:
                                </span>
                                <input
                                    type="text"
                                    value={manualLotInput}
                                    onChange={e => setManualLotInput(e.target.value)}
                                    placeholder="Lote (ex: 8089)"
                                    className="w-32 px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-800 outline-none"
                                />
                                <input
                                    type="text"
                                    value={manualBitolaInput}
                                    onChange={e => setManualBitolaInput(e.target.value)}
                                    placeholder="Bitola (ex: 5mm)"
                                    className="w-32 px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-800 outline-none"
                                />
                                <button
                                    type="submit"
                                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-black transition cursor-pointer"
                                >
                                    Adicionar
                                </button>
                            </form>

                            {manualLabels.length > 0 && (
                                <div className="px-4 py-2.5 bg-amber-50 border-t border-amber-200 flex flex-wrap gap-2">
                                    {manualLabels.map(m => (
                                        <span
                                            key={m.id}
                                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-amber-300 text-xs font-black text-slate-800"
                                        >
                                            <span>Lote {m.lot} ({formatBitolaDisplay(m.bitola)})</span>
                                            <button
                                                type="button"
                                                onClick={() => handleRemoveManualLabel(m.id)}
                                                className="text-rose-500 hover:text-rose-700 font-black cursor-pointer"
                                            >
                                                ✕
                                            </button>
                                        </span>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* COLUNA DIREITA: Pré-visualização do Novo Layout (5 cols) */}
                        <div className="lg:col-span-5 bg-white rounded-2xl shadow-sm border border-slate-200 p-5 flex flex-col items-center">
                            <div className="w-full flex items-center justify-between mb-3 pb-2 border-b border-slate-100">
                                <span className="text-xs font-black uppercase tracking-wider text-slate-600">
                                    Pré-visualização da Etiqueta
                                </span>
                                <span className="text-[11px] font-bold text-slate-400">
                                    {selectedLabels.length > 0
                                        ? `1 de ${selectedLabels.length} selecionada(s)`
                                        : 'Exemplo ilustrativo'}
                                </span>
                            </div>

                            <div className="py-2 flex justify-center w-full overflow-x-auto">
                                <LabelCard
                                    lot={previewLabel.lot}
                                    bitola={previewLabel.bitola}
                                    widthCm={labelWidth}
                                    heightCm={labelHeight}
                                    scale={0.85}
                                />
                            </div>

                            {selectedLabels.length > 1 && (
                                <div className="w-full mt-4 pt-3 border-t border-slate-100">
                                    <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 mb-2">
                                        Fila de Impressão ({selectedLabels.length} etiquetas — 1 por página):
                                    </div>
                                    <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                                        {selectedLabels.map(lbl => (
                                            <span
                                                key={lbl.id}
                                                className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-mono font-bold text-slate-700"
                                            >
                                                #{lbl.lot} ({formatBitolaDisplay(lbl.bitola)})
                                            </span>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default LabelGenerator;
