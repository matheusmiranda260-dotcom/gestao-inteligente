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
