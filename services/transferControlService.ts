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
 * Abre janela de impressão A4 profissional para Transferência Mãe (TRF-001) ou Viagem Parcial (TRF-001-01).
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

    const dateBr = trip
        ? `${trip.date.split('-').reverse().join('/')} às ${trip.time}`
        : new Date(order.createdAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

    const rowsHtml = itemsToPrint
        .map(
            (it, idx) => `
            <tr>
                <td style="text-align:center;font-weight:700;">${idx + 1}</td>
                <td style="font-weight:800;">${it.lotNumber || '-'}</td>
                <td>${it.materialType}</td>
                <td>${it.productCode ? `[${it.productCode}] ` : ''}${it.bitolaOrModel}</td>
                <td style="text-align:right;font-weight:800;">${Math.round(it.weightKg || 0).toLocaleString('pt-BR')} kg</td>
                <td style="text-align:center;font-size:11px;">${it.shippedInTripCode || 'Aguardando'}</td>
            </tr>
        `
        )
        .join('');

    const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8" />
<title>Romaneio ${docCode} — Grupo Ita Aços</title>
<style>
  @page { size: A4 portrait; margin: 10mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 0; padding: 12px; }
  .header { display: flex; align-items: center; justify-content: space-between; border: 2px solid #002060; border-radius: 8px; overflow: hidden; margin-bottom: 14px; }
  .logo-box { padding: 10px 14px; background: #fff; border-right: 2px solid #002060; }
  .logo-box img { height: 48px; object-fit: contain; display: block; }
  .title-box { flex: 1; text-align: center; padding: 8px 12px; }
  .title-box h1 { margin: 0; font-size: 18px; color: #002060; text-transform: uppercase; letter-spacing: 0.5px; }
  .title-box p { margin: 3px 0 0; font-size: 11px; color: #475569; font-weight: 700; }
  .code-box { background: #002060; color: #fff; padding: 10px 16px; text-align: center; min-width: 150px; }
  .code-box .lbl { font-size: 9px; text-transform: uppercase; opacity: 0.85; font-weight: 700; }
  .code-box .val { font-size: 20px; font-weight: 900; margin-top: 2px; }
  .meta-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 14px; }
  .meta-card { border: 1px solid #cbd5e1; border-radius: 6px; padding: 7px 10px; background: #f8fafc; }
  .meta-card .k { font-size: 9px; text-transform: uppercase; color: #64748b; font-weight: 800; }
  .meta-card .v { font-size: 12px; font-weight: 800; color: #0f172a; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 14px; font-size: 12px; }
  th { background: #002060; color: #fff; padding: 7px 8px; text-transform: uppercase; font-size: 10px; border: 1px solid #002060; text-align: left; }
  td { padding: 6px 8px; border: 1px solid #cbd5e1; }
  tr:nth-child(even) td { background: #f8fafc; }
  .totals { display: flex; justify-content: space-between; align-items: stretch; gap: 10px; margin-bottom: 18px; }
  .total-box { flex: 1; border: 2px solid #002060; border-radius: 8px; padding: 10px 14px; background: #eff6ff; }
  .total-box .k { font-size: 10px; text-transform: uppercase; color: #1e3a8a; font-weight: 800; }
  .total-box .v { font-size: 18px; font-weight: 900; color: #002060; margin-top: 2px; }
  .notes { border: 1px dashed #94a3b8; border-radius: 6px; padding: 8px 10px; font-size: 11px; margin-bottom: 24px; background: #fffbeb; }
  .signs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; margin-top: 32px; text-align: center; font-size: 11px; }
  .sign-line { border-top: 1px solid #334155; padding-top: 5px; font-weight: 700; color: #334155; }
</style>
</head>
<body>
  <div class="header">
    <div class="logo-box"><img src="${window.location.origin}/ita-acos-logo.png" alt="Ita Aços" /></div>
    <div class="title-box">
      <h1>${isPartial ? 'Romaneio de Transporte Parcial' : 'Ordem de Transferência de Material'}</h1>
      <p>${isPartial ? `Referente à Transferência Mãe ${order.code} • Viagem #${trip?.tripNumber}` : 'Controle Geral de Transferência (Mãe) • Estoque Baixado no MSM'}</p>
    </div>
    <div class="code-box">
      <div class="lbl">${isPartial ? 'Viagem Parcial' : 'Código Mãe'}</div>
      <div class="val">${docCode}</div>
    </div>
  </div>

  <div class="meta-grid">
    <div class="meta-card"><div class="k">Destino / Filial</div><div class="v">${order.destination}</div></div>
    <div class="meta-card"><div class="k">Data / Hora</div><div class="v">${dateBr}</div></div>
    <div class="meta-card"><div class="k">Responsável ADM</div><div class="v">${trip ? trip.createdBy : order.createdBy}</div></div>
    ${
        trip
            ? `<div class="meta-card"><div class="k">Caminhão / Placa</div><div class="v">${trip.truckPlate || '-'}</div></div>
               <div class="meta-card"><div class="k">Motorista</div><div class="v">${trip.driverName || '-'}</div></div>
               <div class="meta-card"><div class="k">NF / Romaneio</div><div class="v">${trip.invoiceNumber || '-'}</div></div>`
            : `<div class="meta-card"><div class="k">Categoria</div><div class="v">${order.materialCategory}</div></div>
               <div class="meta-card"><div class="k">Total de Lotes (Mãe)</div><div class="v">${order.items.length} lote(s)</div></div>
               <div class="meta-card"><div class="k">Status Estoque</div><div class="v">${order.stockDeducted ? 'Baixado no MSM' : 'Pendente'}</div></div>`
    }
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:36px;text-align:center;">#</th>
        <th style="width:110px;">Lote</th>
        <th style="width:105px;">Material</th>
        <th>Bitola / Modelo / Código</th>
        <th style="width:105px;text-align:right;">Peso (kg)</th>
        <th style="width:105px;text-align:center;">Viagem</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>

  <div class="totals">
    <div class="total-box">
      <div class="k">${isPartial ? 'Nesta Viagem' : 'Total da Transferência'}</div>
      <div class="v">${itemsToPrint.length} lote(s) • ${Math.round(totalWeight).toLocaleString('pt-BR')} kg</div>
    </div>
    <div class="total-box" style="background:#f8fafc;border-color:#475569;">
      <div class="k" style="color:#475569;">Saldo Restante da Mãe (${order.code})</div>
      <div class="v" style="color:#0f172a;">${remainingCount} lote(s) • ${Math.round(remainingWeight).toLocaleString('pt-BR')} kg</div>
    </div>
  </div>

  ${
      (trip?.notes || order.notes)
          ? `<div class="notes"><strong>Observações:</strong> ${trip?.notes || order.notes}</div>`
          : ''
  }

  <div class="signs">
    <div class="sign-line">Expedição / Responsável</div>
    <div class="sign-line">Motorista (${trip?.driverName || '___________________'})</div>
    <div class="sign-line">Recebimento / Conferência</div>
  </div>

  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=900,height=750');
    if (win) {
        win.document.open();
        win.document.write(html);
        win.document.close();
    }
};
