import { supabase } from '../supabaseClient';

export type ReceivingMaterialCategory = 'Fio Máquina' | 'CA-60' | 'Outros';

export type ReceivingStageId =
    | 'rascunho'
    | 'fiscal'
    | 'merco'
    | 'etiquetar'
    | 'isgq001'
    | 'concluido';

export interface ReceivingLotLine {
    id: string;
    internalLot: string;
    supplierLot?: string; // Lote Fornecedor (opcional - ex: Ita Aços RJ)
    steelType: string;
    runNumber: string;
    materialType: string;
    bitola: string;
    productCode?: string;
    description?: string;
    labelWeight: number;
    scaleWeight?: number; // Peso da Balança por lote (opcional - registro)
    quantity?: number;
}

export interface IsgqDiameterSample {
    id: string;
    lotNumber: string;
    measuredMm: string;
    result: '' | 'APROVADO' | 'REPROVADO';
    responsible?: string;
    date?: string;
}

export interface ReceivingLaudoAttachment {
    id: string;
    name: string;
    storagePath: string;
    url: string;
    size?: number;
    fileType?: string;
    uploadedAt: string;
    uploadedBy: string;
}

export interface IsgqInspectionData {
    norma: string;
    certificateNumber: string;
    responsibleName: string;
    recommendedSamples: number;
    samples: IsgqDiameterSample[];
    oxidationLevel: '' | 'Leve' | 'Parcial' | 'Total';
    visualResult: '' | 'APROVADO' | 'REPROVADO';
    visualResponsible?: string;
    finalVerdict: '' | 'APROVADO' | 'REPROVADO' | 'CONDICIONAL';
    notes?: string;
    attachments: ReceivingLaudoAttachment[];
}

export interface ReceivingHistoryEntry {
    at: string;
    by: string;
    action: string;
    note?: string;
}

export interface ReceivingProcessRecord {
    id: string;
    code: string; // ENT-001
    sequenceNumber: number;
    materialCategory: ReceivingMaterialCategory;
    entryDate: string; // YYYY-MM-DD
    supplier: string;
    nfe: string;
    conferenceNumber: string;
    scaleWeightKg?: number;
    notes?: string;
    lots: ReceivingLotLine[];
    totalLabelWeightKg: number;
    stage: ReceivingStageId;
    stageEnteredAt: string; // ISO
    /** Tempo acumulado (ms) nas etapas de controle de tempo */
    stageTimersMs: Partial<Record<'fiscal' | 'merco' | 'etiquetar' | 'isgq001', number>>;
    isgq: IsgqInspectionData;
    stockEntered: boolean;
    createdAt: string;
    createdBy: string;
    history: ReceivingHistoryEntry[];
    archived?: boolean;
}

export interface ReceivingControlStore {
    nextSequence: number;
    records: Record<string, ReceivingProcessRecord>;
}

const LOCAL_KEY = 'msm_admin_receiving_control_v1';
const DB_ID = 'admin_receiving_control_v1';
const STORAGE_BUCKET = 'kb-files';

export const getDefaultReceivingStore = (): ReceivingControlStore => ({
    nextSequence: 1,
    records: {},
});

export const formatReceivingCode = (seq: number): string =>
    `ENT-${String(seq).padStart(3, '0')}`;

/**
 * Sugere quantidade de amostras conforme quantidade de rolos/lotes (padrão ISGQ-001 / recebimento).
 * O usuário sempre pode adicionar ou remover amostras livremente na ficha.
 */
export const computeIsgqRecommendedSamples = (lotCount: number): number => {
    if (lotCount <= 2) return Math.max(1, lotCount);
    if (lotCount <= 5) return 2;
    if (lotCount <= 15) return 3;
    if (lotCount <= 30) return 4;
    if (lotCount <= 50) return 5;
    return 6;
};

export const buildDefaultIsgqData = (lotCount: number, responsibleName: string): IsgqInspectionData => {
    const recCount = computeIsgqRecommendedSamples(lotCount);
    const todayBr = new Date().toLocaleDateString('pt-BR');
    const samples: IsgqDiameterSample[] = Array.from({ length: recCount }, (_, idx) => ({
        id: `smp-${Date.now()}-${idx}`,
        lotNumber: '',
        measuredMm: '',
        result: '',
        responsible: responsibleName,
        date: todayBr,
    }));
    return {
        norma: 'ISGQ 001 / NBR 7480',
        certificateNumber: '',
        responsibleName,
        recommendedSamples: recCount,
        samples,
        oxidationLevel: '',
        visualResult: '',
        visualResponsible: responsibleName,
        finalVerdict: '',
        notes: '',
        attachments: [],
    };
};

export const formatDurationCompact = (ms?: number): string => {
    if (!ms || ms <= 0) return '0s';
    const totalSec = Math.floor(ms / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    if (h > 0) return `${h}h ${m}m`;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
};

export const loadReceivingControlStore = async (): Promise<ReceivingControlStore> => {
    let localStore: ReceivingControlStore = getDefaultReceivingStore();
    try {
        const raw = localStorage.getItem(LOCAL_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
                localStore = {
                    nextSequence: Number(parsed.nextSequence || 1),
                    records: parsed.records || {},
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
            const remote = data.work_days as Partial<ReceivingControlStore>;
            const merged: ReceivingControlStore = {
                nextSequence: Number(remote.nextSequence || localStore.nextSequence || 1),
                records: remote.records || {},
            };
            try {
                localStorage.setItem(LOCAL_KEY, JSON.stringify(merged));
            } catch (_) {}
            return merged;
        }
    } catch (_) {}

    return localStore;
};

export const saveReceivingControlStore = async (store: ReceivingControlStore): Promise<boolean> => {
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
                    work_end: 'receiving_v1',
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

export const uploadReceivingLaudo = async (
    code: string,
    file: File,
    uploadedBy: string
): Promise<ReceivingLaudoAttachment> => {
    const safeCode = code.replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `receiving-laudos/${safeCode}_${Date.now()}_${safeName}`;

    const { error } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(storagePath, file, { upsert: true });

    if (error) {
        throw new Error(`Falha ao enviar laudo: ${error.message}`);
    }

    const { data } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(storagePath);

    return {
        id: `laudo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        storagePath,
        url: data.publicUrl,
        size: file.size,
        fileType: file.type,
        uploadedAt: new Date().toISOString(),
        uploadedBy,
    };
};

/**
 * Imprime a ficha oficial "CONTROLE DE ENTRADA DE MATÉRIA-PRIMA (CONFERÊNCIA DE CARGA)" em A4
 * gerada ao finalizar a 1ª etapa (Conferência), antes da geração dos lotes internos no Merco.
 */
export const printRawMaterialEntryConference = (rec: ReceivingProcessRecord): void => {
    const dateBr = rec.entryDate ? rec.entryDate.split('-').reverse().join('/') : '-';
    const totalLabel = rec.lots.reduce((sum, l) => sum + Number(l.labelWeight || 0), 0);
    const totalScale = rec.lots.reduce((sum, l) => sum + Number(l.scaleWeight || 0), 0);
    const totalDiff = totalScale > 0 ? totalScale - totalLabel : 0;

    const rowsHtml = rec.lots
        .map((l, idx) => {
            const lbl = Number(l.labelWeight || 0);
            const scl = Number(l.scaleWeight || 0);
            const diff = scl > 0 ? scl - lbl : null;
            return `
                <tr>
                    <td style="text-align:center;font-weight:700;">${idx + 1}</td>
                    <td style="font-weight:800;color:#002060;">${l.supplierLot || '-'}</td>
                    <td style="text-align:center;font-weight:700;">${l.steelType || '-'}</td>
                    <td style="font-weight:700;">${l.runNumber || '-'}</td>
                    <td>${l.bitola ? `${l.bitola} mm` : '-'}${l.productCode ? ` [${l.productCode}]` : ''}</td>
                    <td style="text-align:right;font-weight:900;">${Math.round(lbl).toLocaleString('pt-BR')} kg</td>
                    <td style="text-align:right;font-weight:900;">${scl > 0 ? `${Math.round(scl).toLocaleString('pt-BR')} kg` : '-'}</td>
                    <td style="text-align:right;font-weight:700;color:${diff !== null && Math.abs(diff) > 30 ? '#b45309' : '#334155'};">
                        ${diff !== null ? `${diff > 0 ? '+' : ''}${Math.round(diff)} kg` : '-'}
                    </td>
                    <td style="text-align:center;font-weight:800;color:#475569;">${l.internalLot || ''}</td>
                </tr>
            `;
        })
        .join('');

    const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8" />
<title>Controle de Entrada ${rec.conferenceNumber || rec.code} — Grupo Ita Aços</title>
<style>
  @page { size: A4 portrait; margin: 8mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #002060; margin: 0; padding: 0; }
  .sheet { border: 1.8px solid #002060; border-radius: 8px; padding: 10px; background: #fff; }
  .header { display: flex; align-items: center; justify-content: space-between; border: 1.8px solid #002060; margin-bottom: 10px; }
  .logo-box { padding: 6px 12px; background: #fff; border-right: 1.8px solid #002060; display: flex; align-items: center; }
  .logo-box img { height: 42px; object-fit: contain; display: block; }
  .title-box { flex: 1; text-align: center; padding: 6px 10px; }
  .title-box h1 { margin: 0; font-size: 16px; color: #002060; font-weight: 900; text-transform: uppercase; }
  .title-box p { margin: 2px 0 0; font-size: 11px; color: #334155; font-weight: 800; }
  .code-box { background: #002060; color: #fff; padding: 6px 12px; text-align: center; min-width: 125px; align-self: stretch; display: flex; flex-direction: column; justify-content: center; }
  .code-box .lbl { font-size: 8.5px; text-transform: uppercase; opacity: 0.85; font-weight: 700; }
  .code-box .val { font-size: 16px; font-weight: 900; margin-top: 1px; }

  .meta-table { width: 100%; border-collapse: collapse; margin-bottom: 10px; font-size: 11px; color: #0f172a; }
  .meta-table td { border: 1.2px solid #002060; padding: 5px 8px; }
  .meta-table .k { font-size: 8.5px; text-transform: uppercase; color: #475569; font-weight: 900; display: block; }
  .meta-table .v { font-size: 12px; font-weight: 900; color: #002060; }

  .lots-table { width: 100%; border-collapse: collapse; margin-bottom: 10px; font-size: 10px; color: #0f172a; }
  .lots-table th { background: #002060; color: #fff; padding: 4.5px 5px; text-transform: uppercase; font-size: 8.5px; font-weight: 900; border: 1px solid #002060; text-align: left; }
  .lots-table td { padding: 3.5px 5px; border: 1px solid #cbd5e1; }
  .lots-table tr:nth-child(even) td { background: #f8fafc; }

  .totals { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 12px; }
  .tot-box { border: 1.4px solid #002060; border-radius: 6px; padding: 6px 10px; background: #eff6ff; }
  .tot-box .k { font-size: 8.5px; font-weight: 900; text-transform: uppercase; color: #1e3a8a; }
  .tot-box .v { font-size: 14px; font-weight: 900; color: #002060; margin-top: 1px; }

  .notes { border: 1px dashed #64748b; border-radius: 5px; padding: 6px 8px; font-size: 10px; color: #0f172a; margin-bottom: 16px; background: #fffbeb; }
  .signs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; margin-top: 26px; text-align: center; font-size: 10px; color: #334155; }
  .sign-line { border-top: 1px solid #334155; padding-top: 4px; font-weight: 800; }
</style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div class="logo-box"><img src="${window.location.origin}/ita-acos-logo.png" alt="Grupo Ita Aços" /></div>
      <div class="title-box">
        <h1>CONTROLE DE ENTRADA DE MATÉRIA-PRIMA</h1>
        <p>CONFERÊNCIA DE CARGA — ${rec.materialCategory.toUpperCase()}</p>
      </div>
      <div class="code-box">
        <div class="lbl">Nº Conferência</div>
        <div class="val">${rec.conferenceNumber || rec.code}</div>
      </div>
    </div>

    <table class="meta-table">
      <tr>
        <td style="width:18%;"><span class="k">Data Entrada</span><span class="v">${dateBr}</span></td>
        <td style="width:36%;"><span class="k">Fornecedor</span><span class="v">${rec.supplier || '-'}</span></td>
        <td style="width:20%;"><span class="k">Nota Fiscal (NFe)</span><span class="v">${rec.nfe || '-'}</span></td>
        <td style="width:14%;"><span class="k">Material</span><span class="v">${rec.materialCategory}</span></td>
        <td style="width:12%;"><span class="k">Rolos</span><span class="v">${rec.lots.length}</span></td>
      </tr>
    </table>

    <table class="lots-table">
      <thead>
        <tr>
          <th style="width:28px;text-align:center;">#</th>
          <th style="width:95px;">Lote Fornec.</th>
          <th style="width:58px;text-align:center;">Aço</th>
          <th style="width:105px;">Corrida</th>
          <th>Bitola / Produto</th>
          <th style="width:82px;text-align:right;">Peso Etiq.</th>
          <th style="width:82px;text-align:right;">Peso Balança</th>
          <th style="width:65px;text-align:right;">Dif.</th>
          <th style="width:85px;text-align:center;">Lote Merco</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <div class="totals">
      <div class="tot-box">
        <div class="k">Total Peso Etiqueta (${rec.lots.length} rolos)</div>
        <div class="v">${Math.round(totalLabel).toLocaleString('pt-BR')} kg</div>
      </div>
      <div class="tot-box" style="background:#fffbeb;border-color:#d97706;">
        <div class="k" style="color:#92400e;">Total Peso Balança</div>
        <div class="v" style="color:#78350f;">${totalScale > 0 ? `${Math.round(totalScale).toLocaleString('pt-BR')} kg` : 'Não informado'}</div>
      </div>
      <div class="tot-box" style="background:#f8fafc;border-color:#475569;">
        <div class="k" style="color:#475569;">Diferença (Balança − Etiqueta)</div>
        <div class="v" style="color:#0f172a;">${totalScale > 0 ? `${totalDiff > 0 ? '+' : ''}${Math.round(totalDiff).toLocaleString('pt-BR')} kg` : '-'}</div>
      </div>
    </div>

    ${rec.notes ? `<div class="notes"><strong>Observações:</strong> ${rec.notes}</div>` : ''}

    <div class="signs">
      <div class="sign-line">Conferente (${rec.createdBy})</div>
      <div class="sign-line">Fiscal / Logística</div>
      <div class="sign-line">Lançamento MERCO</div>
    </div>
  </div>

  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=920,height=800');
    if (win) {
        win.document.open();
        win.document.write(html);
        win.document.close();
    }
};

/**
 * Imprime a ficha oficial "PLANO DE CONTROLE - RECEBIMENTO DE MATÉRIA PRIMA (ISGQ 001)" em A4.
 */
export const printIsgq001ControlPlan = (rec: ReceivingProcessRecord): void => {
    const dateBr = rec.entryDate ? rec.entryDate.split('-').reverse().join('/') : '-';
    const bitolas = Array.from(new Set(rec.lots.map((l) => l.bitola).filter(Boolean))).join(', ') || '-';
    const steelTypes = Array.from(new Set(rec.lots.map((l) => l.steelType).filter(Boolean))).join(', ') || '-';
    const totalWeight = rec.lots.reduce((sum, l) => sum + Number(l.labelWeight || 0), 0);
    const totalScaleWeight =
        rec.lots.reduce((sum, l) => sum + Number(l.scaleWeight || 0), 0) || Number(rec.scaleWeightKg || 0);

    // Garante pelo menos 6 linhas na tabela de amostras como na ficha oficial
    const sampleRows = [...(rec.isgq.samples || [])];
    while (sampleRows.length < 6) {
        sampleRows.push({
            id: `empty-${sampleRows.length}`,
            lotNumber: '',
            measuredMm: '',
            result: '',
            responsible: '',
            date: '',
        });
    }

    const samplesHtml = sampleRows
        .map(
            (s) => `
            <tr>
                <td style="text-align:center;">&nbsp;</td>
                <td style="font-weight:800;">Nº: ${s.lotNumber || ''}</td>
                <td style="text-align:center;font-weight:700;">${s.measuredMm ? '1' : ''}</td>
                <td style="text-align:center;font-weight:900;">${s.measuredMm ? `${s.measuredMm} mm` : ''}</td>
                <td style="text-align:center;font-weight:900;color:${s.result === 'REPROVADO' ? '#b91c1c' : '#047857'};">${s.result || ''}</td>
                <td style="text-align:center;font-size:10px;">${s.measuredMm ? `${s.responsible || rec.isgq.responsibleName || ''} ${s.date ? `• ${s.date}` : ''}` : ''}</td>
            </tr>
        `
        )
        .join('');

    const ox = rec.isgq.oxidationLevel;
    const lotsSorted = [...rec.lots].sort((a, b) =>
        String(a.internalLot || '').localeCompare(String(b.internalLot || ''), undefined, { numeric: true })
    );
    const cols = 3;
    const rowsPerCol = Math.ceil(lotsSorted.length / cols);
    const compactLotRows: string[] = [];
    for (let r = 0; r < rowsPerCol; r++) {
        let cells = '';
        for (let c = 0; c < cols; c++) {
            const idx = r + c * rowsPerCol;
            const l = lotsSorted[idx];
            if (l) {
                cells += `<td class="cn">${idx + 1}</td><td class="cl">${l.internalLot || '-'}</td><td class="ck">${Math.round(l.labelWeight || 0).toLocaleString('pt-BR')} kg</td>`;
            } else {
                cells += `<td class="cn"></td><td class="cl"></td><td class="ck"></td>`;
            }
        }
        compactLotRows.push(`<tr>${cells}</tr>`);
    }

    const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8" />
<title>Plano de Controle ISGQ 001 — ${rec.conferenceNumber || rec.code}</title>
<style>
  @page { size: A4 portrait; margin: 8mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 0; padding: 4px; }
  .top { display: flex; align-items: center; gap: 14px; margin-bottom: 10px; }
  .top img { height: 48px; object-fit: contain; }
  .top h1 { flex: 1; text-align: center; font-size: 16px; font-weight: 900; margin: 0; letter-spacing: 0.3px; }
  .top .code-tag { font-size: 10px; font-weight: 900; border: 1.5px solid #002060; padding: 4px 8px; color: #002060; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 8px; font-size: 10.5px; }
  th, td { border: 1.2px solid #0f172a; padding: 4px 6px; }
  th { background: #f1f5f9; font-weight: 900; text-transform: uppercase; font-size: 9.5px; text-align: center; }
  .val { text-align: center; font-weight: 800; font-size: 11px; min-height: 18px; }
  .sub-grid { display: flex; justify-content: space-between; gap: 16px; margin-top: 8px; }
  .ox-box { width: 42%; }
  .laudo-box { width: 46%; align-self: flex-start; }
  .lots-title { background: #002060; color: #fff; padding: 4px 8px; font-size: 9.5px; font-weight: 900; text-transform: uppercase; margin-top: 10px; display: flex; justify-content: space-between; }
  .lots-tbl { font-size: 9px; margin-top: 0; }
  .lots-tbl td, .lots-tbl th { padding: 2px 4px; border: 1px solid #94a3b8; }
  .cn { width: 4%; text-align: center; color: #64748b; }
  .cl { width: 16%; font-weight: 900; color: #002060; }
  .ck { width: 13.3%; text-align: right; font-weight: 800; border-right: 1.5px solid #334155 !important; }
</style>
</head>
<body>
  <div class="top">
    <img src="${window.location.origin}/ita-acos-logo.png" alt="Grupo Ita Aços" />
    <h1>PLANO DE CONTROLE - RECEBIMENTO DE MATÉRIA PRIMA</h1>
    <div class="code-tag">ISGQ 001 • ${rec.code}</div>
  </div>

  <table>
    <thead>
      <tr>
        <th>DATA</th>
        <th>MATERIAL</th>
        <th>NORMA</th>
        <th>Nº CONFERÊNCIA</th>
        <th>BITOLA</th>
        <th>Nº CERTIF.</th>
        <th>NOME RESPONSÁVEL</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td class="val">${dateBr}</td>
        <td class="val">${rec.materialCategory}</td>
        <td class="val">${rec.isgq.norma || 'ISGQ 001'}</td>
        <td class="val">${rec.conferenceNumber || '-'}</td>
        <td class="val">${bitolas}</td>
        <td class="val">${rec.isgq.certificateNumber || '-'}</td>
        <td class="val">${rec.isgq.responsibleName || rec.createdBy}</td>
      </tr>
    </tbody>
  </table>

  <table>
    <thead>
      <tr>
        <th>TIPO DE AÇO</th>
        <th>FORNECEDOR</th>
        <th>PESO TOTAL (ETIQUETA)</th>
        <th>PESO BALANÇA</th>
        <th>NF</th>
        <th>LAUDO</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td class="val">${steelTypes}</td>
        <td class="val">${rec.supplier || '-'}</td>
        <td class="val">${Math.round(totalWeight).toLocaleString('pt-BR')} kg</td>
        <td class="val">${totalScaleWeight > 0 ? `${Math.round(totalScaleWeight).toLocaleString('pt-BR')} kg` : '-'}</td>
        <td class="val">${rec.nfe || '-'}</td>
        <td class="val" style="color:${rec.isgq.finalVerdict === 'REPROVADO' ? '#b91c1c' : '#047857'};">${rec.isgq.finalVerdict || '-'}</td>
      </tr>
    </tbody>
  </table>

  <table>
    <thead>
      <tr>
        <th style="width:20%;">CARACTERÍSTICAS DE CONTROLE<br/>(Conf. Tabela)</th>
        <th style="width:16%;">EQUIPAMENTO DE CONTROLE</th>
        <th style="width:14%;">QUANT. DE AMOSTRA<br/>(Conf. Tabela: ${rec.isgq.recommendedSamples})</th>
        <th style="width:14%;">REGISTRO</th>
        <th style="width:16%;">LAUDO<br/>(APROV/REPROV.)</th>
        <th style="width:20%;">RESPONSÁVEL<br/>VISTO/DATA</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td style="text-align:center;font-weight:900;">DIÂMETRO NOMINAL</td>
        <td style="text-align:center;font-weight:900;">PAQUÍMETRO</td>
        <td colspan="4" style="text-align:center;font-size:9.5px;color:#475569;font-weight:700;">
          Medições registradas abaixo (${(rec.isgq.samples || []).filter((s) => s.measuredMm).length} amostra(s) medida(s))
        </td>
      </tr>
      ${samplesHtml}
    </tbody>
  </table>

  <div class="sub-grid">
    <div class="ox-box">
      <table>
        <thead>
          <tr><th>ACABAMENTO</th><th>VISUAL</th></tr>
        </thead>
        <tbody>
          <tr><td colspan="2" style="text-align:center;font-weight:800;background:#f8fafc;">Oxidação Permitida:</td></tr>
          <tr><td style="font-weight:700;">- Leve</td><td style="text-align:center;font-weight:900;">${ox === 'Leve' ? 'X' : ''}</td></tr>
          <tr><td style="font-weight:700;">- Parcial</td><td style="text-align:center;font-weight:900;">${ox === 'Parcial' ? 'X' : ''}</td></tr>
          <tr><td style="font-weight:700;">- Total</td><td style="text-align:center;font-weight:900;">${ox === 'Total' ? 'X' : ''}</td></tr>
        </tbody>
      </table>
    </div>
    <div class="laudo-box">
      <table>
        <thead>
          <tr><th>LAUDO (APROV/REPROV.)</th><th>RESPONSÁVEL VISTO/DATA</th></tr>
        </thead>
        <tbody>
          <tr>
            <td class="val" style="height:36px;color:${rec.isgq.visualResult === 'REPROVADO' ? '#b91c1c' : '#047857'};">
              ${rec.isgq.visualResult || rec.isgq.finalVerdict || ''}
            </td>
            <td class="val" style="height:36px;">
              ${rec.isgq.visualResponsible || rec.isgq.responsibleName || ''}
            </td>
          </tr>
        </tbody>
      </table>
      ${
          rec.isgq.notes
              ? `<div style="border:1px dashed #64748b;padding:5px 7px;font-size:9.5px;background:#fffbeb;"><strong>Obs.:</strong> ${rec.isgq.notes}</div>`
              : ''
      }
    </div>
  </div>

  ${
      lotsSorted.length > 0
          ? `<div class="lots-title">
               <span>LOTES RECEBIDOS (${lotsSorted.length} LOTES • ${Math.round(totalWeight).toLocaleString('pt-BR')} KG)</span>
               <span>CONF. ${rec.conferenceNumber || rec.code}</span>
             </div>
             <table class="lots-tbl">
               <thead>
                 <tr>
                   <th class="cn">#</th><th class="cl">Lote</th><th class="ck">Peso</th>
                   <th class="cn">#</th><th class="cl">Lote</th><th class="ck">Peso</th>
                   <th class="cn">#</th><th class="cl">Lote</th><th class="ck">Peso</th>
                 </tr>
               </thead>
               <tbody>${compactLotRows.join('')}</tbody>
             </table>`
          : ''
  }

  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=920,height=820');
    if (win) {
        win.document.open();
        win.document.write(html);
        win.document.close();
    }
};
