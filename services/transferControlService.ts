import { supabase } from '../supabaseClient';

export type TransferMaterialCategory = 'CA-60' | 'Fio Máquina' | 'Treliça' | 'Malha';
export type TransferStageId = 'abertura' | 'em_transporte' | 'fechamento' | 'concluido';

export interface TransferItemLine {
    id: string; // stockItem.id ou manual:<ts>
    stockItemId?: string;
    lotNumber: string;
    materialType: TransferMaterialCategory;
    bitolaOrModel: string;
    productCode?: string;
    weightKg: number;
    quantityPcs?: number;
    runNumber?: string;
    /** Código da viagem parcial em que este item foi carregado (ex.: 'TRF-001-01'), ou undefined se ainda pendente */
    shippedInTripCode?: string;
}

export interface TransferPartialTrip {
    code: string; // ex.: TRF-001-01
    tripNumber: number;
    date: string; // YYYY-MM-DD
    time: string; // HH:MM
    truckPlate: string;
    driverName: string;
    invoiceNumber?: string;
    notes?: string;
    itemIds: string[];
    totalWeightKg: number;
    createdAt: string; // ISO
    createdBy: string;
}

export interface TransferHistoryEntry {
    at: string;
    by: string;
    action: string;
    note?: string;
}

export interface TransferMotherOrder {
    id: string;
    code: string; // ex.: TRF-001
    sequenceNumber: number;
    destination: string;
    materialCategory: TransferMaterialCategory | 'Misto';
    notes?: string;
    items: TransferItemLine[];
    totalWeightKg: number;
    trips: TransferPartialTrip[];
    stage: TransferStageId;
    stageEnteredAt: string; // ISO
    createdAt: string; // ISO
    createdBy: string;
    stockDeducted: boolean;
    history: TransferHistoryEntry[];
    archived?: boolean;
}

export interface TransferControlStore {
    nextSequence: number;
    orders: Record<string, TransferMotherOrder>;
}

const LOCAL_KEY = 'msm_admin_transfers_control_v1';
const DB_ID = 'admin_transfers_control_v1';

export const getDefaultTransferStore = (): TransferControlStore => ({
    nextSequence: 1,
    orders: {},
});

export const formatMotherCode = (seq: number): string =>
    `TRF-${String(seq).padStart(3, '0')}`;

export const formatPartialCode = (motherCode: string, tripNumber: number): string =>
    `${motherCode}-${String(tripNumber).padStart(2, '0')}`;

export const loadTransferControlStore = async (): Promise<TransferControlStore> => {
    let localStore: TransferControlStore = getDefaultTransferStore();
    try {
        const raw = localStorage.getItem(LOCAL_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
                localStore = {
                    nextSequence: Number(parsed.nextSequence || 1),
                    orders: parsed.orders || {},
                };
            }
        }
    } catch (_) {}

    try {
        const { data, error } = await supabase
            .from('pcp_shift_config')
            .select('work_days')
            .eq('id', DB_ID)
            .maybeSingle();

        if (!error && data && data.work_days && typeof data.work_days === 'object' && !Array.isArray(data.work_days)) {
            const remote = data.work_days as Partial<TransferControlStore>;
            const merged: TransferControlStore = {
                nextSequence: Number(remote.nextSequence || localStore.nextSequence || 1),
                orders: remote.orders || {},
            };
            try {
                localStorage.setItem(LOCAL_KEY, JSON.stringify(merged));
            } catch (_) {}
            return merged;
        }
    } catch (_) {}

    return localStore;
};

export const saveTransferControlStore = async (store: TransferControlStore): Promise<boolean> => {
    try {
        localStorage.setItem(LOCAL_KEY, JSON.stringify(store));
    } catch (_) {}

    try {
        const { error } = await supabase
            .from('pcp_shift_config')
            .upsert(
                {
                    id: DB_ID,
                    work_start: String(store.nextSequence),
                    work_end: 'transfers_v1',
                    lunch_start: '00:00',
                    lunch_end: '00:00',
                    work_days: store,
                    updated_at: new Date().toISOString(),
                },
                { onConflict: 'id' }
            );
        return !error;
    } catch (_) {
        return false;
    }
};

/**
 * Abre janela de impressão A4 no padrão oficial "REQUISIÇÃO INTERNA — TRANSFERÊNCIA DE MATERIAL"
 * (Grupo Ita Aços) + lista completa dos lotes selecionados para Mãe (TRF-001) ou Parcial (TRF-001-01).
 */
export const printTransferRomaneio = (
    order: TransferMotherOrder,
    trip?: TransferPartialTrip,
    stockLookup?: { id: string; internalLot?: string; quantity?: number }[]
): void => {
    const isPartial = Boolean(trip);
    const docCode = trip ? trip.code : order.code;
    const itemsToPrint = trip
        ? order.items.filter((it) => trip.itemIds.includes(it.id))
        : order.items;

    const getItemPcs = (it: TransferItemLine): number => {
        if (it.quantityPcs && Number(it.quantityPcs) > 0) return Number(it.quantityPcs);
        if (stockLookup && stockLookup.length > 0) {
            const found =
                (it.stockItemId && stockLookup.find((s) => s.id === it.stockItemId)) ||
                stockLookup.find((s) => s.internalLot && s.internalLot === it.lotNumber);
            if (found && Number(found.quantity || 0) > 0) return Number(found.quantity);
        }
        return 0;
    };

    const totalWeight = itemsToPrint.reduce((sum, it) => sum + Number(it.weightKg || 0), 0);
    const totalPcs = itemsToPrint.reduce((sum, it) => sum + getItemPcs(it), 0);
    const hasAnyPcs = totalPcs > 0;

    const remainingItems = order.items.filter((it) => !it.shippedInTripCode);
    const remainingCount = remainingItems.length;
    const remainingWeight = remainingItems.reduce((sum, it) => sum + Number(it.weightKg || 0), 0);
    const remainingPcs = remainingItems.reduce((sum, it) => sum + getItemPcs(it), 0);

    // Agrupa materiais por Código + Descrição para exibir no campo MATERIAL da ficha oficial e agrupar lotes
    const groupedMap = new Map<string, { label: string; materialType: string; items: TransferItemLine[]; weight: number; pcs: number }>();
    itemsToPrint.forEach((it) => {
        const key = `${it.materialType}|${it.productCode || ''}|${it.bitolaOrModel}`;
        const label = `${it.productCode ? `[${it.productCode}] ` : ''}${it.bitolaOrModel || it.materialType}`;
        const cur = groupedMap.get(key) || { label, materialType: it.materialType, items: [], weight: 0, pcs: 0 };
        cur.items.push(it);
        cur.weight += Number(it.weightKg || 0);
        cur.pcs += getItemPcs(it);
        groupedMap.set(key, cur);
    });
    const groupedList = Array.from(groupedMap.values()).map((g) => ({
        ...g,
        items: [...g.items].sort((a, b) =>
            String(a.lotNumber || '').localeCompare(String(b.lotNumber || ''), undefined, { numeric: true })
        ),
    }));
    const materialSummaryHtml = groupedList
        .map(
            (g) =>
                `<div>${g.label} <span style="font-size:10.5px;color:#475569;font-weight:700;">(${g.items.length} ${g.items.length === 1 ? 'lote' : 'lotes'}${g.pcs > 0 ? ` • ${g.pcs.toLocaleString('pt-BR')} pçs` : ''} • ${Math.round(g.weight).toLocaleString('pt-BR')} kg)</span></div>`
        )
        .join('');

    const formatShortBrDate = (isoOrYmd: string) => {
        if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrYmd)) {
            const [y, m, d] = isoOrYmd.split('-');
            return `${d}/${m}/${y.slice(-2)}`;
        }
        const dt = new Date(isoOrYmd);
        if (isNaN(dt.getTime())) return isoOrYmd;
        const dd = String(dt.getDate()).padStart(2, '0');
        const mm = String(dt.getMonth() + 1).padStart(2, '0');
        const yy = String(dt.getFullYear()).slice(-2);
        return `${dd}/${mm}/${yy}`;
    };

    const dateDisplay = trip
        ? `${formatShortBrDate(trip.date)} às ${trip.time}`
        : formatShortBrDate(order.createdAt);

    // Renderiza lista enxuta em 3 colunas lado a lado (# | Lote | Qtd? | Peso), agrupada por modelo quando houver mais de 1
    let globalIdx = 0;
    const compactGroupsHtml = groupedList
        .map((g) => {
            const cols = 3;
            const totalRows = Math.ceil(g.items.length / cols);
            const tableRows: string[] = [];
            for (let r = 0; r < totalRows; r++) {
                let cells = '';
                for (let c = 0; c < cols; c++) {
                    const itemIdx = r + c * totalRows;
                    const it = g.items[itemIdx];
                    if (it) {
                        const num = globalIdx + itemIdx + 1;
                        const pcs = getItemPcs(it);
                        cells += `
                            <td class="c-num">${num}</td>
                            <td class="c-lot">${it.lotNumber || '-'}</td>
                            ${hasAnyPcs ? `<td class="c-qty">${pcs > 0 ? `${pcs} pçs` : '-'}</td>` : ''}
                            <td class="c-kg">${Math.round(it.weightKg || 0).toLocaleString('pt-BR')} kg</td>
                        `;
                    } else {
                        cells += `<td class="c-num"></td><td class="c-lot"></td>${hasAnyPcs ? '<td class="c-qty"></td>' : ''}<td class="c-kg"></td>`;
                    }
                }
                tableRows.push(`<tr>${cells}</tr>`);
            }
            globalIdx += g.items.length;

            const groupHeader =
                groupedList.length > 1
                    ? `<div class="group-bar">${g.materialType.toUpperCase()} — ${g.label} (${g.items.length} lotes${g.pcs > 0 ? ` • ${g.pcs.toLocaleString('pt-BR')} pçs` : ''} • ${Math.round(g.weight).toLocaleString('pt-BR')} kg)</div>`
                    : '';

            const singleColHead = hasAnyPcs
                ? `<th class="c-num">#</th><th class="c-lot">Lote</th><th class="c-qty">Qtd</th><th class="c-kg">Peso</th>`
                : `<th class="c-num">#</th><th class="c-lot">Lote</th><th class="c-kg">Peso</th>`;

            return `
                ${groupHeader}
                <table class="lots-table">
                    <thead>
                        <tr>
                            ${singleColHead}
                            ${singleColHead}
                            ${singleColHead}
                        </tr>
                    </thead>
                    <tbody>
                        ${tableRows.join('')}
                    </tbody>
                </table>
            `;
        })
        .join('');

    const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8" />
<title>Requisição Interna ${docCode} — Grupo Ita Aços</title>
<style>
  @page { size: A4 portrait; margin: 7mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #002060; margin: 0; padding: 0; }
  .sheet { border: 1.8px solid #002060; border-radius: 8px; padding: 10px; background: #fff; }
  .header { display: flex; align-items: center; justify-content: space-between; border: 1.8px solid #002060; margin-bottom: 8px; }
  .logo-box { padding: 5px 12px; background: #fff; border-right: 1.8px solid #002060; display: flex; align-items: center; }
  .logo-box img { height: 40px; object-fit: contain; display: block; }
  .title-box { flex: 1; text-align: center; padding: 5px 8px; }
  .title-box h1 { margin: 0; font-size: 17px; color: #002060; font-weight: 900; letter-spacing: 0.4px; }
  .title-box p { margin: 2px 0 0; font-size: 11px; color: #002060; font-weight: 800; letter-spacing: 0.3px; }
  .code-box { background: #002060; color: #fff; padding: 6px 12px; text-align: center; min-width: 120px; align-self: stretch; display: flex; flex-direction: column; justify-content: center; }
  .code-box .lbl { font-size: 8.5px; text-transform: uppercase; opacity: 0.85; font-weight: 700; }
  .code-box .val { font-size: 16px; font-weight: 900; margin-top: 1px; }

  .ficha-table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
  .ficha-table td { border: 1.2px solid #002060; padding: 4.5px 8px; vertical-align: middle; }
  .ficha-table .lbl-col { width: 34%; text-align: center; font-weight: 900; font-size: 10.5px; color: #002060; text-transform: uppercase; background: #f8fafc; line-height: 1.2; }
  .ficha-table .val-col { width: 66%; text-align: center; font-weight: 900; font-size: 12px; color: #0f172a; }
  .ficha-table .val-col.sign-space { height: 28px; color: #e2e8f0; font-weight: 400; font-size: 9px; vertical-align: bottom; padding-bottom: 3px; }

  .section-title { background: #002060; color: #fff; padding: 4px 8px; font-size: 10px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.4px; display: flex; justify-content: space-between; align-items: center; }
  .group-bar { background: #e2e8f0; color: #002060; padding: 3px 8px; font-size: 9.5px; font-weight: 900; border: 1px solid #94a3b8; border-top: none; }
  .lots-table { width: 100%; border-collapse: collapse; margin-bottom: 8px; font-size: 9.2px; color: #0f172a; }
  .lots-table th { background: #f1f5f9; color: #002060; padding: 2.5px 3px; text-transform: uppercase; font-size: 8px; font-weight: 900; border: 1px solid #94a3b8; }
  .lots-table td { padding: 1.8px 3px; border: 1px solid #cbd5e1; line-height: 1.15; white-space: nowrap; }
  .lots-table tr:nth-child(even) td { background: #f8fafc; }
  .c-num { width: 3.5%; text-align: center; color: #64748b; font-weight: 700; }
  .c-lot { width: ${hasAnyPcs ? '11%' : '16%'}; text-align: left; font-weight: 900; color: #002060; padding-left: 5px !important; }
  .c-qty { width: 8.5%; text-align: center; font-weight: 800; color: #334155; }
  .c-kg  { width: ${hasAnyPcs ? '10.3%' : '13.3%'}; text-align: right; font-weight: 800; padding-right: 5px !important; border-right: 1.5px solid #64748b !important; }

  .footer-bar { display: flex; justify-content: space-between; gap: 8px; margin-top: 6px; }
  .foot-box { flex: 1; border: 1.2px solid #002060; border-radius: 5px; padding: 5px 8px; background: #eff6ff; }
  .foot-box .k { font-size: 8.5px; font-weight: 900; text-transform: uppercase; color: #1e3a8a; }
  .foot-box .v { font-size: 12px; font-weight: 900; color: #002060; margin-top: 1px; }
  .notes { border: 1px dashed #64748b; border-radius: 5px; padding: 5px 8px; font-size: 10px; color: #0f172a; margin-top: 6px; background: #fffbeb; }
</style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div class="logo-box"><img src="${window.location.origin}/ita-acos-logo.png" alt="Grupo Ita Aços" /></div>
      <div class="title-box">
        <h1>REQUISIÇÃO INTERNA</h1>
        <p>${isPartial ? `TRANSFERÊNCIA DE MATERIAL • PARCIAL #${trip?.tripNumber}` : 'TRANSFERÊNCIA DE MATERIAL'}</p>
      </div>
      <div class="code-box">
        <div class="lbl">${isPartial ? 'Viagem Parcial' : 'Nº Transferência'}</div>
        <div class="val">${docCode}</div>
      </div>
    </div>

    <table class="ficha-table">
      <tr>
        <td class="lbl-col">MATERIAL:</td>
        <td class="val-col" style="font-size:11.5px;line-height:1.25;">${materialSummaryHtml}</td>
      </tr>
      <tr>
        <td class="lbl-col">QUANTIDADE / PESO:</td>
        <td class="val-col" style="font-size:13.5px;color:#002060;">
          ${itemsToPrint.length} ${itemsToPrint.length === 1 ? 'lote' : 'lotes'}${hasAnyPcs ? ` &nbsp;•&nbsp; ${totalPcs.toLocaleString('pt-BR')} peças` : ''} &nbsp;•&nbsp; ${Math.round(totalWeight).toLocaleString('pt-BR')} kg
        </td>
      </tr>
      <tr>
        <td class="lbl-col">SETOR SAÍDA → SETOR ENTRADA:</td>
        <td class="val-col" style="color:#002060;">LAMINAÇÃO E TREFILAÇÃO &nbsp;→&nbsp; ${order.destination}</td>
      </tr>
      ${
          trip
              ? `<tr>
                   <td class="lbl-col">TRANSPORTE / VIAGEM:</td>
                   <td class="val-col" style="font-size:11px;">
                     Caminhão: ${trip.truckPlate || '-'} &nbsp;•&nbsp; Motorista: ${trip.driverName || '-'}${trip.invoiceNumber ? ` &nbsp;•&nbsp; NF: ${trip.invoiceNumber}` : ''}
                   </td>
                 </tr>`
              : ''
      }
      <tr>
        <td class="lbl-col">ASSINATURA LAMINAÇÃO E TREFILAÇÃO:</td>
        <td class="val-col sign-space">&nbsp;</td>
      </tr>
      <tr>
        <td class="lbl-col">ASSINATURA SETOR ${order.destination.toUpperCase()}:</td>
        <td class="val-col sign-space">&nbsp;</td>
      </tr>
      <tr>
        <td class="lbl-col">DATA DA TRANSFERÊNCIA:</td>
        <td class="val-col" style="font-size:13px;color:#002060;">${dateDisplay}</td>
      </tr>
    </table>

    <div class="section-title">
      <span>LISTA DE LOTES (${docCode} • ${itemsToPrint.length} LOTES${hasAnyPcs ? ` • ${totalPcs.toLocaleString('pt-BR')} PEÇAS` : ''})</span>
      <span>RESPONSÁVEL ADM: ${(trip ? trip.createdBy : order.createdBy).toUpperCase()}</span>
    </div>
    ${compactGroupsHtml}

    <div class="footer-bar">
      <div class="foot-box">
        <div class="k">${isPartial ? 'Total Nesta Viagem' : 'Total Geral da Transferência'}</div>
        <div class="v">${itemsToPrint.length} lote(s)${hasAnyPcs ? ` • ${totalPcs.toLocaleString('pt-BR')} pçs` : ''} • ${Math.round(totalWeight).toLocaleString('pt-BR')} kg</div>
      </div>
      <div class="foot-box" style="background:#f8fafc;border-color:#475569;">
        <div class="k" style="color:#475569;">Saldo Restante da Mãe (${order.code})</div>
        <div class="v" style="color:#0f172a;">${remainingCount} lote(s)${remainingPcs > 0 ? ` • ${remainingPcs.toLocaleString('pt-BR')} pçs` : ''} • ${Math.round(remainingWeight).toLocaleString('pt-BR')} kg</div>
      </div>
    </div>

    ${
        (trip?.notes || order.notes)
            ? `<div class="notes"><strong>Observações:</strong> ${trip?.notes || order.notes}</div>`
            : ''
    }
  </div>

  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=900,height=800');
    if (win) {
        win.document.open();
        win.document.write(html);
        win.document.close();
    }
};
