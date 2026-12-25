import React, { useState, useMemo, useEffect } from 'react';
import type { Page, StockItem, StockGauge } from '../types';

interface LabelGeneratorProps {
    stock?: StockItem[];
    gauges?: StockGauge[];
    setPage?: (page: Page) => void;
}

interface LabelEntry {
    id: string;
    lot: string;
    bitola: string;
    materialType: 'CA-60' | 'Fio Máquina';
    weight: number;
    productCode: string;
    productDescription: string;
    runNumber: string;
    supplier: string;
    steelType: string;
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

const formatBitolaFilterLabel = (raw?: string | null): string => {
    const str = String(raw || '').trim();
    if (!str) return '-';
    const numMatch = str.replace(',', '.').match(/\d+(\.\d+)?/);
    if (numMatch) {
        const num = parseFloat(numMatch[0]);
        if (!isNaN(num)) {
            return `${num.toFixed(2).replace('.', ',')}mm`;
        }
    }
    return str.toLowerCase().endsWith('mm') ? str : `${str}mm`;
};

const formatDiameterValue = (raw?: string | null): string => {
    const str = String(raw || '').trim();
    if (!str) return '-';
    const numMatch = str.replace(',', '.').match(/\d+(\.\d+)?/);
    if (numMatch) {
        const num = parseFloat(numMatch[0]);
        if (!isNaN(num)) {
            return num.toFixed(2).replace('.', ',');
        }
    }
    return str.replace(/mm/i, '').trim();
};

const formatWeightBr = (val?: number | null): string => {
    const n = Number(val || 0);
    if (!n || isNaN(n)) return '0,00';
    return n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const formatLotDisplay = (raw?: string | null): string => {
    const str = String(raw || '').trim();
    return str.replace(/^lote\s*#?/i, '').trim() || '-';
};

const resolveGaugeInfo = (
    item: Pick<StockItem, 'materialType' | 'bitola' | 'productCode' | 'description'>,
    gauges: StockGauge[]
): { productCode: string; description: string } => {
    const matLabel = normalizeMaterialLabel(item.materialType);
    const bitKey = normalizeBitolaKey(item.bitola);
    const itemCode = String(item.productCode || '').trim();
    const itemDesc = String(item.description || '').trim();

    // 1. Buscar cadastro oficial em stock_gauges pelo código ou por material + bitola
    const matchedGauge = (gauges || []).find(g => {
        if (!g) return false;
        const gCode = String(g.productCode || '').trim();
        if (itemCode && gCode && gCode === itemCode) return true;
        if (!isAllowedMaterial(g.materialType)) return false;
        return normalizeMaterialLabel(g.materialType) === matLabel && normalizeBitolaKey(g.gauge) === bitKey;
    });

    const finalCode = itemCode || String(matchedGauge?.productCode || '').trim();
    const fallbackDesc = `${matLabel.toUpperCase()} ROLO ${formatDiameterValue(item.bitola)} MM`;
    const finalDesc = (matchedGauge?.description || itemDesc || fallbackDesc).toUpperCase().trim();

    return {
        productCode: finalCode,
        description: finalDesc,
    };
};

const buildProductLine = (code: string, desc: string): string => {
    const cleanCode = String(code || '').trim();
    // Na etiqueta, exibir "FIO" no lugar de "CA 60" / "CA-60" / "CA60" sem alterar o cadastro no Gestão
    const cleanDesc = String(desc || '')
        .trim()
        .replace(/\bCA[\s-]*60\b/gi, 'FIO');
    if (cleanCode && cleanDesc) {
        if (cleanDesc.toUpperCase().startsWith(cleanCode.toUpperCase())) return cleanDesc;
        return `${cleanCode} - ${cleanDesc}`;
    }
    return cleanDesc || cleanCode || '-';
};

const buildMaterialLine = (item: Pick<LabelEntry, 'materialType' | 'supplier' | 'steelType'>): string => {
    const matLabel = item.materialType.toUpperCase().replace(/\bCA[\s-]*60\b/gi, 'FIO');
    const parts: string[] = [matLabel];
    if (item.supplier) parts.push(item.supplier.toUpperCase());
    if (item.steelType) parts.push(`AÇO ${item.steelType.toUpperCase()}`);
    return parts.join(' - ');
};

const LabelCard: React.FC<{
    item: LabelEntry;
    widthCm: number;
    heightCm: number;
    scale?: number;
}> = ({ item, widthCm, heightCm, scale = 1 }) => {
    const lotLabel = formatLotDisplay(item.lot);
    const weightLabel = formatWeightBr(item.weight);
    const diameterLabel = formatDiameterValue(item.bitola);
    const productLine = buildProductLine(item.productCode, item.productDescription);
    const corridaLabel = String(item.runNumber || '').trim() || '-';
    const materialLine = buildMaterialLine(item);

    return (
        <div
            className="bg-white border-2 border-slate-300 flex flex-col select-none shadow-md overflow-hidden text-black"
            style={{
                width: `${widthCm * scale}cm`,
                height: `${heightCm * scale}cm`,
                boxSizing: 'border-box',
                containerType: 'size',
                fontFamily: 'Arial, Helvetica, sans-serif',
                WebkitPrintColorAdjust: 'exact',
                printColorAdjust: 'exact',
            }}
        >
            {/* 1. CABEÇALHO INSTITUCIONAL GRUPO ITA AÇOS */}
            <div
                className="flex flex-row items-center border-b-[2px] border-black shrink-0"
                style={{ height: '20cqh', padding: '1.5cqh 2.5cqw', gap: '2.5cqw' }}
            >
                <div className="flex items-center justify-center h-full shrink-0" style={{ width: '28cqw' }}>
                    <img
                        src="/ita-acos-logo.png"
                        alt="Logo Grupo Ita Aços"
                        className="object-contain w-full h-full"
                    />
                </div>
                <div className="flex-1 flex flex-col justify-center text-center leading-tight min-w-0">
                    <div className="font-black uppercase tracking-wide text-black" style={{ fontSize: '4.4cqw' }}>
                        GRUPO ITA AÇOS
                    </div>
                    <div className="font-bold text-black truncate" style={{ fontSize: '2.6cqw', marginTop: '0.4cqh' }}>
                        ITA AÇOS INDÚSTRIA E COMÉRCIO DE FERRO E AÇO LTDA
                    </div>
                    <div className="font-semibold text-black" style={{ fontSize: '2.7cqw', marginTop: '0.3cqh' }}>
                        C.N.P.J.: 37.121.200/0001-02
                    </div>
                    <div className="font-semibold text-black truncate" style={{ fontSize: '2.5cqw', marginTop: '0.2cqh' }}>
                        ROD. RAPOSO TAVARES KM 169 • ITAPETININGA - SP
                    </div>
                    <div className="font-semibold text-black" style={{ fontSize: '2.6cqw', marginTop: '0.2cqh' }}>
                        www.grupoitaacos.com.br &nbsp; (15) 3376-9222
                    </div>
                </div>
            </div>

            {/* 2. BLOCO PRINCIPAL: Lote (invertido) + Peso (invertido) + Diametro Ø */}
            <div
                className="flex-1 flex flex-col justify-center"
                style={{ padding: '2cqh 3.5cqw', gap: '2.2cqh' }}
            >
                {/* Lote */}
                <div className="flex items-center" style={{ gap: '2.5cqw' }}>
                    <span className="font-bold text-black leading-none shrink-0" style={{ fontSize: '7.5cqw', width: '24cqw' }}>
                        Lote:
                    </span>
                    <span
                        className="bg-black text-white font-black leading-none tracking-tight inline-flex items-center justify-center"
                        style={{
                            fontSize: lotLabel.length > 7 ? '8.5cqw' : '10.5cqw',
                            padding: '1cqh 2.5cqw',
                            minWidth: '38cqw',
                        }}
                    >
                        {lotLabel}
                    </span>
                </div>

                {/* Peso */}
                <div className="flex items-center" style={{ gap: '2.5cqw' }}>
                    <span className="font-bold text-black leading-none shrink-0" style={{ fontSize: '7.5cqw', width: '24cqw' }}>
                        Peso:
                    </span>
                    <span
                        className="bg-black text-white font-black leading-none tracking-tight inline-flex items-center justify-center"
                        style={{
                            fontSize: '10cqw',
                            padding: '1cqh 2.5cqw',
                            minWidth: '46cqw',
                        }}
                    >
                        {weightLabel}
                    </span>
                </div>

                {/* Diâmetro */}
                <div className="flex items-baseline" style={{ gap: '2cqw', marginTop: '0.5cqh' }}>
                    <span className="font-bold text-black leading-none shrink-0" style={{ fontSize: '7.2cqw' }}>
                        Diametro:
                    </span>
                    <span
                        className="font-black text-black leading-none tracking-tight"
                        style={{ fontSize: '15.5cqw', fontWeight: 900 }}
                    >
                        Ø {diameterLabel}
                    </span>
                </div>
            </div>

            {/* 3. CÓDIGO + DESCRIÇÃO DO PRODUTO (SEM "SERIE MEDIA") */}
            <div
                className="border-t-[2px] border-b-[2px] border-black shrink-0 flex items-center"
                style={{ padding: '1.6cqh 3.5cqw', minHeight: '9cqh' }}
            >
                <div
                    className="font-black text-black uppercase leading-tight tracking-tight"
                    style={{ fontSize: productLine.length > 34 ? '4.2cqw' : '5.2cqw' }}
                >
                    {productLine}
                </div>
            </div>

            {/* 4. RODAPÉ TÉCNICO: NORMA / CORRIDA / MATERIAL / LOTE INT. */}
            <div
                className="shrink-0 flex flex-col justify-center"
                style={{ height: '24cqh', padding: '1.5cqh 3.5cqw', gap: '1.2cqh' }}
            >
                <div className="flex items-baseline" style={{ fontSize: '4.1cqw' }}>
                    <span className="font-bold text-black shrink-0" style={{ width: '27cqw' }}>NORMA</span>
                    <span className="font-bold text-black">ABNT NBR 7480:2024</span>
                </div>
                <div className="flex items-baseline" style={{ fontSize: '4.1cqw' }}>
                    <span className="font-bold text-black shrink-0" style={{ width: '27cqw' }}>CORRIDA</span>
                    <span className="font-black text-black truncate">{corridaLabel}</span>
                </div>
                <div className="flex items-baseline" style={{ fontSize: '3.9cqw' }}>
                    <span className="font-bold text-black shrink-0" style={{ width: '27cqw' }}>MATERIAL</span>
                    <span className="font-bold text-black truncate">{materialLine}</span>
                </div>
                <div className="flex items-baseline" style={{ fontSize: '4.1cqw' }}>
                    <span className="font-bold text-black shrink-0" style={{ width: '27cqw' }}>LOTE INT.</span>
                    <span className="font-black text-black">{lotLabel}</span>
                </div>
            </div>
        </div>
    );
};

const LabelGenerator: React.FC<LabelGeneratorProps> = ({ stock = [], gauges = [], setPage }) => {
    const [labelWidth, setLabelWidth] = useState<number>(10);
    const [labelHeight, setLabelHeight] = useState<number>(15);
    const [autoOpBanner, setAutoOpBanner] = useState<{
        orderNumber: string;
        count: number;
        lotIds: string[];
    } | null>(null);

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
    const [manualWeightInput, setManualWeightInput] = useState<string>('');
    const [manualCorridaInput, setManualCorridaInput] = useState<string>('');

    // Normalizar lista de lotes do estoque (APENAS CA-60 e Fio Máquina)
    const stockLots = useMemo<LabelEntry[]>(() => {
        return (stock || [])
            .filter(item => Boolean(item && item.internalLot && isAllowedMaterial(item.materialType)))
            .map(item => {
                const matLabel = normalizeMaterialLabel(item.materialType);
                const resolved = resolveGaugeInfo(item, gauges);
                return {
                    id: item.id,
                    lot: formatLotDisplay(item.internalLot),
                    bitola: String(item.bitola || '').trim(),
                    materialType: matLabel,
                    weight: Number(item.initialQuantity ?? item.remainingQuantity ?? item.labelWeight ?? item.weight ?? 0),
                    productCode: resolved.productCode,
                    productDescription: resolved.description,
                    runNumber: String(item.runNumber || item.supplierLot || '').trim(),
                    supplier: String(item.supplier || '').trim(),
                    steelType: String(item.steelType || '').trim(),
                    isManual: false,
                };
            });
    }, [stock, gauges]);

    // Auto-seleção quando vem da Conversão de Estoque no Processos ADM ("Deseja imprimir as etiquetas?")
    useEffect(() => {
        try {
            const raw = sessionStorage.getItem('msm_auto_select_label_lots');
            if (!raw || stockLots.length === 0) return;
            const parsed = JSON.parse(raw) as { orderNumber?: string; lotNumbers?: string[] };
            const targetLots = new Set(
                (parsed.lotNumbers || []).map((n) => formatLotDisplay(n).toLowerCase())
            );
            if (targetLots.size === 0) {
                sessionStorage.removeItem('msm_auto_select_label_lots');
                return;
            }

            // Prioriza lotes vinculados exatamente à OP (conferenceNumber === 'OP-<orderNumber>') para não duplicar com lotes antigos
            const opConfTag = parsed.orderNumber ? `OP-${parsed.orderNumber}` : '';
            const exactOpIds = opConfTag
                ? (stock || [])
                      .filter(
                          (item) =>
                              item &&
                              item.conferenceNumber === opConfTag &&
                              targetLots.has(formatLotDisplay(item.internalLot).toLowerCase())
                      )
                      .map((item) => item.id)
                : [];

            const matchedIds =
                exactOpIds.length > 0
                    ? exactOpIds
                    : stockLots
                          .filter((l) => targetLots.has(l.lot.toLowerCase()))
                          .map((l) => l.id);

            if (matchedIds.length > 0) {
                sessionStorage.removeItem('msm_auto_select_label_lots');
                setMaterialFilter('CA-60');
                setBitolaFilter('ALL');
                setSelectedIds(new Set(matchedIds));
                setAutoOpBanner({
                    orderNumber: parsed.orderNumber || '',
                    count: matchedIds.length,
                    lotIds: matchedIds,
                });
            }
        } catch (err) {
            console.error('Erro ao auto-selecionar etiquetas da OP:', err);
        }
    }, [stockLots, stock]);

    const availableBitolas = useMemo(() => {
        const map = new Map<string, string>();
        stockLots.forEach(item => {
            if (materialFilter !== 'ALL' && item.materialType !== materialFilter) return;
            const key = normalizeBitolaKey(item.bitola);
            if (key && !map.has(key)) {
                map.set(key, formatBitolaFilterLabel(item.bitola));
            }
        });
        return Array.from(map.entries())
            .sort((a, b) => (parseFloat(a[0]) || 0) - (parseFloat(b[0]) || 0))
            .map(([key, label]) => ({ key, label }));
    }, [stockLots, materialFilter]);

    const filteredStockLots = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        const opOnlyIds = autoOpBanner?.lotIds ? new Set(autoOpBanner.lotIds) : null;
        return (stock || [])
            .filter(item => {
                if (!item || !item.internalLot) return false;
                if (opOnlyIds) {
                    return opOnlyIds.has(item.id);
                }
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
                    const bitStr = formatBitolaFilterLabel(item.bitola).toLowerCase();
                    const runStr = String(item.runNumber || item.supplierLot || '').toLowerCase();
                    const matStr = matLabel.toLowerCase();
                    return lotStr.includes(q) || bitStr.includes(q) || runStr.includes(q) || matStr.includes(q);
                }
                return true;
            })
            .map(item => {
                const matLabel = normalizeMaterialLabel(item.materialType);
                const resolved = resolveGaugeInfo(item, gauges);
                return {
                    id: item.id,
                    lot: formatLotDisplay(item.internalLot),
                    bitola: String(item.bitola || '').trim(),
                    materialType: matLabel,
                    weight: Number(item.initialQuantity ?? item.remainingQuantity ?? item.labelWeight ?? item.weight ?? 0),
                    productCode: resolved.productCode,
                    productDescription: resolved.description,
                    runNumber: String(item.runNumber || item.supplierLot || '').trim(),
                    supplier: String(item.supplier || '').trim(),
                    steelType: String(item.steelType || '').trim(),
                    isManual: false,
                };
            })
            .sort((a, b) => b.lot.localeCompare(a.lot, undefined, { numeric: true }));
    }, [stock, gauges, searchQuery, materialFilter, bitolaFilter, onlyAvailable, autoOpBanner]);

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
        const matType: 'CA-60' | 'Fio Máquina' = materialFilter === 'Fio Máquina' ? 'Fio Máquina' : 'CA-60';
        const resolved = resolveGaugeInfo({ materialType: matType, bitola }, gauges);
        setManualLabels(prev => [
            ...prev,
            {
                id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                lot,
                bitola,
                materialType: matType,
                weight: parseFloat(manualWeightInput.replace(',', '.')) || 0,
                productCode: resolved.productCode,
                productDescription: resolved.description,
                runNumber: manualCorridaInput.trim(),
                supplier: '',
                steelType: '',
                isManual: true,
            },
        ]);
        setManualLotInput('');
        setManualBitolaInput('');
        setManualWeightInput('');
        setManualCorridaInput('');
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

    // Impressão em lote: 1 página por etiqueta selecionada no layout oficial ITA AÇOS
    const handlePrintSelected = () => {
        if (selectedLabels.length === 0) {
            alert('Selecione pelo menos 1 lote na lista (ou adicione uma etiqueta avulsa) para imprimir.');
            return;
        }

        const logoUrl = `${window.location.origin}/ita-acos-logo.png`;
        const escapeHtml = (str: string) =>
            String(str || '')
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;');

        const labelsHtml = selectedLabels
            .map((item, idx) => {
                const lotLabel = escapeHtml(formatLotDisplay(item.lot));
                const weightLabel = escapeHtml(formatWeightBr(item.weight));
                const diameterLabel = escapeHtml(formatDiameterValue(item.bitola));
                const productLine = escapeHtml(buildProductLine(item.productCode, item.productDescription));
                const corridaLabel = escapeHtml(String(item.runNumber || '').trim() || '-');
                const materialLine = escapeHtml(buildMaterialLine(item));
                const lotSize = lotLabel.length > 7 ? '8.5cqw' : '10.5cqw';
                const prodSize = productLine.length > 34 ? '4.2cqw' : '5.2cqw';
                const breakRule = idx < selectedLabels.length - 1 ? 'page-break-after: always; break-after: page;' : '';

                return `
                    <div class="label-page" style="${breakRule}">
                        <div class="label-box">
                            <div class="label-header">
                                <div class="label-logo">
                                    <img src="${logoUrl}" alt="ITA AÇOS" />
                                </div>
                                <div class="label-company">
                                    <div class="co-title">GRUPO ITA AÇOS</div>
                                    <div class="co-sub">ITA AÇOS INDÚSTRIA E COMÉRCIO DE FERRO E AÇO LTDA</div>
                                    <div class="co-line">C.N.P.J.: 37.121.200/0001-02</div>
                                    <div class="co-line">ROD. RAPOSO TAVARES KM 169 • ITAPETININGA - SP</div>
                                    <div class="co-line">www.grupoitaacos.com.br &nbsp; (15) 3376-9222</div>
                                </div>
                            </div>

                            <div class="label-main">
                                <div class="main-row">
                                    <span class="main-key">Lote:</span>
                                    <span class="main-black-box" style="font-size: ${lotSize}; min-width: 38cqw;">${lotLabel}</span>
                                </div>
                                <div class="main-row">
                                    <span class="main-key">Peso:</span>
                                    <span class="main-black-box" style="font-size: 10cqw; min-width: 46cqw;">${weightLabel}</span>
                                </div>
                                <div class="main-row-diam">
                                    <span class="diam-key">Diametro:</span>
                                    <span class="diam-val">Ø ${diameterLabel}</span>
                                </div>
                            </div>

                            <div class="label-product">
                                <div class="product-text" style="font-size: ${prodSize};">${productLine}</div>
                            </div>

                            <div class="label-tech">
                                <div class="tech-row"><span class="tech-key">NORMA</span><span class="tech-val">ABNT NBR 7480:2024</span></div>
                                <div class="tech-row"><span class="tech-key">CORRIDA</span><span class="tech-val tech-strong">${corridaLabel}</span></div>
                                <div class="tech-row"><span class="tech-key">MATERIAL</span><span class="tech-val">${materialLine}</span></div>
                                <div class="tech-row"><span class="tech-key">LOTE INT.</span><span class="tech-val tech-strong">${lotLabel}</span></div>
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
                <title>Etiquetas de Lotes - GRUPO ITA AÇOS (${selectedLabels.length})</title>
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
                        color: #000000;
                        font-family: Arial, Helvetica, sans-serif;
                    }
                    .label-page {
                        width: ${labelWidth}cm;
                        height: ${labelHeight}cm;
                        padding: 0.2cm;
                        display: flex;
                        align-items: stretch;
                        justify-content: stretch;
                    }
                    .label-box {
                        width: 100%;
                        height: 100%;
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
                        align-items: center;
                        border-bottom: 2px solid #000000;
                        padding: 1.5cqh 2.5cqw;
                        gap: 2.5cqw;
                        flex-shrink: 0;
                    }
                    .label-logo {
                        width: 28cqw;
                        height: 100%;
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        flex-shrink: 0;
                    }
                    .label-logo img {
                        width: 100%;
                        height: 100%;
                        object-fit: contain;
                    }
                    .label-company {
                        flex: 1;
                        text-align: center;
                        line-height: 1.15;
                        min-width: 0;
                    }
                    .co-title {
                        font-size: 4.4cqw;
                        font-weight: 900;
                        letter-spacing: 0.04em;
                    }
                    .co-sub {
                        font-size: 2.5cqw;
                        font-weight: 700;
                        margin-top: 0.3cqh;
                    }
                    .co-line {
                        font-size: 2.6cqw;
                        font-weight: 600;
                        margin-top: 0.2cqh;
                    }
                    .label-main {
                        flex: 1;
                        display: flex;
                        flex-direction: column;
                        justify-content: center;
                        padding: 2cqh 3.5cqw;
                        gap: 2.2cqh;
                    }
                    .main-row {
                        display: flex;
                        align-items: center;
                        gap: 2.5cqw;
                    }
                    .main-key {
                        font-size: 7.5cqw;
                        font-weight: 700;
                        width: 24cqw;
                        line-height: 1;
                        flex-shrink: 0;
                    }
                    .main-black-box {
                        background: #000000;
                        color: #ffffff;
                        font-weight: 900;
                        line-height: 1;
                        padding: 1cqh 2.5cqw;
                        display: inline-flex;
                        align-items: center;
                        justify-content: center;
                        letter-spacing: -0.01em;
                    }
                    .main-row-diam {
                        display: flex;
                        align-items: baseline;
                        gap: 2cqw;
                        margin-top: 0.5cqh;
                    }
                    .diam-key {
                        font-size: 7.2cqw;
                        font-weight: 700;
                        line-height: 1;
                        flex-shrink: 0;
                    }
                    .diam-val {
                        font-size: 15.5cqw;
                        font-weight: 900;
                        line-height: 1;
                        letter-spacing: -0.02em;
                    }
                    .label-product {
                        border-top: 2px solid #000000;
                        border-bottom: 2px solid #000000;
                        padding: 1.6cqh 3.5cqw;
                        min-height: 9cqh;
                        display: flex;
                        align-items: center;
                        flex-shrink: 0;
                    }
                    .product-text {
                        font-weight: 900;
                        text-transform: uppercase;
                        line-height: 1.15;
                    }
                    .label-tech {
                        height: 24cqh;
                        padding: 1.5cqh 3.5cqw;
                        display: flex;
                        flex-direction: column;
                        justify-content: center;
                        gap: 1.2cqh;
                        flex-shrink: 0;
                    }
                    .tech-row {
                        display: flex;
                        align-items: baseline;
                        font-size: 4cqw;
                        line-height: 1.1;
                    }
                    .tech-key {
                        width: 27cqw;
                        font-weight: 700;
                        flex-shrink: 0;
                    }
                    .tech-val {
                        font-weight: 700;
                        overflow: hidden;
                        text-overflow: ellipsis;
                        white-space: nowrap;
                    }
                    .tech-strong {
                        font-weight: 900;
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

    const previewLabel: LabelEntry = selectedLabels[0] || {
        id: 'preview-sample',
        lot: '8912',
        bitola: '5.60',
        materialType: 'CA-60',
        weight: 2005,
        productCode: '8657',
        productDescription: 'CA 60 ROLO 5,60 MM*',
        runNumber: 'A548531003',
        supplier: 'CSN',
        steelType: '1008',
    };

    return (
        <div className="flex flex-col h-full bg-slate-100 overflow-hidden">
            <div className="flex-1 overflow-y-auto p-4 md:p-6 custom-scrollbar">
                <div className="max-w-7xl mx-auto space-y-5">
                    {/* Faixa de confirmação quando vindo da Conversão de Estoque no Processos ADM */}
                    {autoOpBanner && (
                        <div className="bg-emerald-50 border-2 border-emerald-400 rounded-2xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                                <span className="text-2xl">✅</span>
                                <div>
                                    <div className="text-sm font-black text-emerald-950 uppercase">
                                        {autoOpBanner.count}{' '}
                                        {autoOpBanner.count === 1 ? 'etiqueta pronta' : 'etiquetas prontas'} da OP #{autoOpBanner.orderNumber}!
                                    </div>
                                    <div className="text-xs font-semibold text-emerald-800">
                                        Todos os lotes convertidos desta OP já estão marcados. Basta clicar em imprimir!
                                    </div>
                                </div>
                            </div>
                            <div className="flex items-center gap-2 flex-wrap">
                                <button
                                    type="button"
                                    onClick={handlePrintSelected}
                                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black shadow-sm cursor-pointer"
                                >
                                    🖨️ Imprimir Etiquetas ({selectedIds.size})
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setAutoOpBanner(null)}
                                    className="px-3 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold cursor-pointer"
                                    title="Mostrar todos os lotes do estoque"
                                >
                                    Ver todo estoque
                                </button>
                                {setPage && (
                                    <button
                                        type="button"
                                        onClick={() => setPage('adminProcesses')}
                                        className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-emerald-300 text-emerald-900 text-xs font-black cursor-pointer"
                                    >
                                        ↩️ Voltar p/ Processos ADM
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    {/* Cabeçalho Principal */}
                    <div className="bg-[#002060] rounded-2xl shadow-md px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-white">
                        <div>
                            <h2 className="text-xl font-black !text-white flex items-center gap-2">
                                <span>🏷️</span>
                                <span className="!text-white">Gerador de Etiquetas de Lotes</span>
                            </h2>
                            <p className="!text-blue-200 text-xs mt-0.5">
                                Selecione os lotes de CA-60 ou Fio Máquina e imprima uma etiqueta oficial para cada lote.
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
                                        placeholder="🔍 Buscar lote ou corrida..."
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
                                                        <div className="flex items-center flex-wrap gap-1.5">
                                                            <span className="font-black text-slate-900 text-sm font-mono">
                                                                LOTE {item.lot}
                                                            </span>
                                                            <span className="px-2 py-0.5 rounded bg-slate-900 text-white text-[11px] font-black">
                                                                Ø {formatDiameterValue(item.bitola)}
                                                            </span>
                                                            {item.productCode && (
                                                                <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-900 text-[10px] font-black font-mono">
                                                                    Cód {item.productCode}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="text-[11px] text-slate-500 font-medium truncate">
                                                            {item.materialType} • {formatWeightBr(item.weight)} kg {item.runNumber ? `• Corrida: ${item.runNumber}` : ''}
                                                        </div>
                                                    </div>
                                                </div>
                                                <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full shrink-0 ${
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
                                <span className="text-[11px] font-black uppercase text-slate-500">
                                    + Avulsa:
                                </span>
                                <input
                                    type="text"
                                    value={manualLotInput}
                                    onChange={e => setManualLotInput(e.target.value)}
                                    placeholder="Lote (8912)"
                                    className="w-24 px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-800 outline-none"
                                />
                                <input
                                    type="text"
                                    value={manualBitolaInput}
                                    onChange={e => setManualBitolaInput(e.target.value)}
                                    placeholder="Bitola (5.60)"
                                    className="w-24 px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-800 outline-none"
                                />
                                <input
                                    type="text"
                                    value={manualWeightInput}
                                    onChange={e => setManualWeightInput(e.target.value)}
                                    placeholder="Peso (2005)"
                                    className="w-24 px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-800 outline-none"
                                />
                                <input
                                    type="text"
                                    value={manualCorridaInput}
                                    onChange={e => setManualCorridaInput(e.target.value)}
                                    placeholder="Corrida"
                                    className="w-28 px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-800 outline-none"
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
                                            <span>Lote {m.lot} (Ø {formatDiameterValue(m.bitola)})</span>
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

                        {/* COLUNA DIREITA: Pré-visualização do Layout Oficial ITA AÇOS (5 cols) */}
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
                                    item={previewLabel}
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
                                                #{lbl.lot} (Ø {formatDiameterValue(lbl.bitola)})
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
