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
    trip?: TransferPartialTrip
): void => {
    const isPartial = Boolean(trip);
    const docCode = trip ? trip.code : order.code;
    const itemsToPrint = trip
        ? order.items.filter((it) => trip.itemIds.includes(it.id))
        : order.items;

    const totalWeight = itemsToPrint.reduce((sum, it) => sum + Number(it.weightKg || 0), 0);
    const shippedTotalCount = order.items.filter((it) => Boolean(it.shippedInTripCode)).length;
    const remainingCount = order.items.length - shippedTotalCount;
    const remainingWeight = order.items
        .filter((it) => !it.shippedInTripCode)
        .reduce((sum, it) => sum + Number(it.weightKg || 0), 0);

    // Agrupa materiais por Código + Descrição para exibir no campo MATERIAL da ficha oficial
    const groupedMap = new Map<string, { label: string; count: number; weight: number }>();
    itemsToPrint.forEach((it) => {
        const key = `${it.materialType}|${it.productCode || ''}|${it.bitolaOrModel}`;
        const label = `${it.productCode ? `[${it.productCode}] ` : ''}${it.bitolaOrModel || it.materialType}`;
        const cur = groupedMap.get(key) || { label, count: 0, weight: 0 };
        cur.count += 1;
        cur.weight += Number(it.weightKg || 0);
        groupedMap.set(key, cur);
    });
    const materialSummaryHtml = Array.from(groupedMap.values())
        .map((g) => `<div>${g.label} <span style="font-size:11px;color:#475569;font-weight:700;">(${g.count} ${g.count === 1 ? 'lote' : 'lotes'} • ${Math.round(g.weight).toLocaleString('pt-BR')} kg)</span></div>`)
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

    const rowsHtml = itemsToPrint
        .map(
            (it, idx) => `
            <tr>
                <td style="text-align:center;font-weight:700;">${idx + 1}</td>
                <td style="font-weight:900;color:#002060;">${it.lotNumber || '-'}</td>
                <td style="font-weight:700;">${it.materialType}</td>
                <td>${it.productCode ? `<strong>[${it.productCode}]</strong> ` : ''}${it.bitolaOrModel}</td>
                <td style="text-align:right;font-weight:900;">${Math.round(it.weightKg || 0).toLocaleString('pt-BR')} kg</td>
                <td style="text-align:center;font-size:11px;font-weight:700;">${it.shippedInTripCode || (isPartial ? docCode : 'Aguardando')}</td>
            </tr>
        `
        )
        .join('');

    const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8" />
<title>Requisição Interna ${docCode} — Grupo Ita Aços</title>
<style>
  @page { size: A4 portrait; margin: 10mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #002060; margin: 0; padding: 8px; }
  .sheet { border: 2px solid #002060; border-radius: 10px; padding: 14px; background: #fff; }
  .header { display: flex; align-items: center; justify-content: space-between; border: 2px solid #002060; margin-bottom: 12px; }
  .logo-box { padding: 8px 16px; background: #fff; border-right: 2px solid #002060; display: flex; align-items: center; }
  .logo-box img { height: 50px; object-fit: contain; display: block; }
  .title-box { flex: 1; text-align: center; padding: 8px 10px; }
  .title-box h1 { margin: 0; font-size: 20px; color: #002060; font-weight: 900; letter-spacing: 0.4px; }
  .title-box p { margin: 3px 0 0; font-size: 13px; color: #002060; font-weight: 800; letter-spacing: 0.3px; }
  .code-box { background: #002060; color: #fff; padding: 10px 14px; text-align: center; min-width: 138px; align-self: stretch; display: flex; flex-direction: column; justify-content: center; }
  .code-box .lbl { font-size: 9px; text-transform: uppercase; opacity: 0.85; font-weight: 700; }
  .code-box .val { font-size: 19px; font-weight: 900; margin-top: 2px; }

  .ficha-table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
  .ficha-table td { border: 1.5px solid #002060; padding: 9px 12px; vertical-align: middle; }
  .ficha-table .lbl-col { width: 36%; text-align: center; font-weight: 900; font-size: 12px; color: #002060; text-transform: uppercase; background: #f8fafc; }
  .ficha-table .val-col { width: 64%; text-align: center; font-weight: 900; font-size: 14px; color: #0f172a; }
  .sign-space { height: 34px; color: #94a3b8; font-style: italic; font-weight: 600; font-size: 12px; }

  .section-title { background: #002060; color: #fff; padding: 6px 10px; font-size: 11px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.5px; display: flex; justify-content: space-between; align-items: center; }
  .lots-table { width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 11.5px; color: #0f172a; }
  .lots-table th { background: #e2e8f0; color: #002060; padding: 6px 8px; text-transform: uppercase; font-size: 10px; font-weight: 900; border: 1px solid #94a3b8; text-align: left; }
  .lots-table td { padding: 5px 8px; border: 1px solid #cbd5e1; }
  .lots-table tr:nth-child(even) td { background: #f8fafc; }

  .footer-bar { display: flex; justify-content: space-between; gap: 10px; margin-top: 8px; }
  .foot-box { flex: 1; border: 1.5px solid #002060; border-radius: 6px; padding: 7px 10px; background: #eff6ff; }
  .foot-box .k { font-size: 9px; font-weight: 900; text-transform: uppercase; color: #1e3a8a; }
  .foot-box .v { font-size: 14px; font-weight: 900; color: #002060; margin-top: 2px; }
  .notes { border: 1px dashed #64748b; border-radius: 6px; padding: 7px 10px; font-size: 11px; color: #0f172a; margin-top: 10px; background: #fffbeb; }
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
        <td class="val-col" style="font-size:13px;line-height:1.35;">${materialSummaryHtml}</td>
      </tr>
      <tr>
        <td class="lbl-col">QUANTIDADE:</td>
        <td class="val-col">${itemsToPrint.length} ${itemsToPrint.length === 1 ? 'lote' : 'lotes'}</td>
      </tr>
      <tr>
        <td class="lbl-col">PESO:</td>
        <td class="val-col" style="font-size:16px;color:#002060;">${Math.round(totalWeight).toLocaleString('pt-BR')} kg</td>
      </tr>
      <tr>
        <td class="lbl-col">SETOR SAÍDA:</td>
        <td class="val-col">LAMINAÇÃO E TREFILAÇÃO</td>
      </tr>
      <tr>
        <td class="lbl-col">SETOR ENTRADA:</td>
        <td class="val-col" style="color:#002060;font-size:15px;">${order.destination}</td>
      </tr>
      ${
          trip
              ? `<tr>
                   <td class="lbl-col">TRANSPORTE / VIAGEM:</td>
                   <td class="val-col" style="font-size:12px;">
                     Caminhão: ${trip.truckPlate || '-'} &nbsp;•&nbsp; Motorista: ${trip.driverName || '-'}${trip.invoiceNumber ? ` &nbsp;•&nbsp; NF: ${trip.invoiceNumber}` : ''}
                   </td>
                 </tr>`
              : ''
      }
      <tr>
        <td class="lbl-col">ASSINATURA RESPONSÁVEL:<br/>SETOR LAMINAÇÃO E TREFILAÇÃO:</td>
        <td class="val-col sign-space">Assinatura...</td>
      </tr>
      <tr>
        <td class="lbl-col">ASSINATURA RESPONSÁVEL:<br/>SETOR ${order.destination.toUpperCase()}:</td>
        <td class="val-col sign-space">Assinatura...</td>
      </tr>
      <tr>
        <td class="lbl-col">DATA DA<br/>TRANSFERÊNCIA DE MATERIAL</td>
        <td class="val-col" style="font-size:16px;color:#002060;">${dateDisplay}</td>
      </tr>
    </table>

    <div class="section-title">
      <span>LISTA DE LOTES SELECIONADOS (${docCode})</span>
      <span>RESPONSÁVEL ADM: ${(trip ? trip.createdBy : order.createdBy).toUpperCase()}</span>
    </div>
    <table class="lots-table">
      <thead>
        <tr>
          <th style="width:32px;text-align:center;">#</th>
          <th style="width:110px;">Nº do Lote</th>
          <th style="width:100px;">Material</th>
          <th>Código / Descrição / Modelo</th>
          <th style="width:95px;text-align:right;">Peso (kg)</th>
          <th style="width:95px;text-align:center;">Viagem</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <div class="footer-bar">
      <div class="foot-box">
        <div class="k">${isPartial ? 'Total Carregado Nesta Viagem' : 'Total Geral da Transferência'}</div>
        <div class="v">${itemsToPrint.length} lote(s) • ${Math.round(totalWeight).toLocaleString('pt-BR')} kg</div>
      </div>
      <div class="foot-box" style="background:#f8fafc;border-color:#475569;">
        <div class="k" style="color:#475569;">Saldo Restante da Ordem Mãe (${order.code})</div>
        <div class="v" style="color:#0f172a;">${remainingCount} lote(s) • ${Math.round(remainingWeight).toLocaleString('pt-BR')} kg</div>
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
