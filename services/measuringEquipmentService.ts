import { supabase } from '../supabaseClient';

export type CalibrationResult = 'APTO' | 'APTO_COM_RESTRICAO' | 'INAPTO';
export type CalibrationAlertStatus = 'APTO' | 'PROXIMO_VENCER' | 'VENCIDO' | 'INAPTO';

export interface EquipmentLaudoAttachment {
    id: string;
    name: string;
    storagePath: string;
    url: string;
    size?: number;
    fileType?: string;
    calibrationDate?: string;
    certificateNumber?: string;
    uploadedAt: string;
    uploadedBy: string;
}

export interface MeasuringEquipmentItem {
    id: string;
    code: string; // Ex: PAQ-01, MIC-01, BAL-01
    name: string; // Ex: Paquímetro Digital 150mm
    brandModel?: string;
    serialNumber?: string;
    sector: string;
    measuringRange?: string;
    resolution?: string;
    lastCalibrationDate: string; // YYYY-MM-DD
    validityMonths: number; // default 12
    nextCalibrationDate: string; // YYYY-MM-DD
    warningDaysBefore: number; // default 30
    certificateNumber?: string;
    laboratory?: string;
    calibrationResult: CalibrationResult;
    notes?: string;
    laudos: EquipmentLaudoAttachment[];
    active: boolean;
    updatedAt: string;
    updatedBy: string;
}

const DB_ID = 'sgq_dsgq011_measuring_equipment_v1';
const LOCAL_KEY = 'ita_dsgq011_measuring_equipment_v1';
const STORAGE_BUCKET = 'kb-files';

export const addMonthsToYmd = (ymd: string, months: number): string => {
    if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return '';
    const [y, m, d] = ymd.split('-').map(Number);
    const dt = new Date(y, (m - 1) + Number(months || 12), d);
    const yy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    return `${yy}-${mm}-${dd}`;
};

export const formatYmdBr = (ymd?: string): string => {
    if (!ymd) return '—';
    const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return ymd;
    return `${m[3]}/${m[2]}/${m[1]}`;
};

export const getEquipmentCalibrationStatus = (
    item: MeasuringEquipmentItem
): {
    status: CalibrationAlertStatus;
    daysRemaining: number | null;
    label: string;
} => {
    if (item.calibrationResult === 'INAPTO') {
        return { status: 'INAPTO', daysRemaining: null, label: 'INAPTO (Reprovado)' };
    }
    if (!item.nextCalibrationDate || !/^\d{4}-\d{2}-\d{2}$/.test(item.nextCalibrationDate)) {
        return { status: 'VENCIDO', daysRemaining: -1, label: 'Sem validade definida' };
    }
    const now = new Date();
    const todayLocal = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const [y, m, d] = item.nextCalibrationDate.split('-').map(Number);
    const dueLocal = new Date(y, m - 1, d).getTime();
    const diffDays = Math.round((dueLocal - todayLocal) / (1000 * 60 * 60 * 24));
    const warnDays = Number(item.warningDaysBefore || 30);

    if (diffDays < 0) {
        const overdue = Math.abs(diffDays);
        return {
            status: 'VENCIDO',
            daysRemaining: diffDays,
            label: `Vencido há ${overdue} ${overdue === 1 ? 'dia' : 'dias'}`,
        };
    }
    if (diffDays <= warnDays) {
        return {
            status: 'PROXIMO_VENCER',
            daysRemaining: diffDays,
            label: diffDays === 0 ? 'Vence HOJE!' : `Vence em ${diffDays} ${diffDays === 1 ? 'dia' : 'dias'}`,
        };
    }
    return {
        status: 'APTO',
        daysRemaining: diffDays,
        label: `Apto (${diffDays}d restantes)`,
    };
};

export interface CalibrationAlertsSummary {
    total: number;
    aptoCount: number;
    expiringSoonCount: number;
    expiredCount: number;
    unfitCount: number;
    totalAlerts: number;
    expiredItems: MeasuringEquipmentItem[];
    expiringItems: MeasuringEquipmentItem[];
}

export const getCalibrationAlertsSummary = (items: MeasuringEquipmentItem[]): CalibrationAlertsSummary => {
    const activeItems = items.filter((i) => i.active !== false);
    const expiredItems: MeasuringEquipmentItem[] = [];
    const expiringItems: MeasuringEquipmentItem[] = [];
    let aptoCount = 0;
    let unfitCount = 0;

    activeItems.forEach((it) => {
        const st = getEquipmentCalibrationStatus(it).status;
        if (st === 'VENCIDO') expiredItems.push(it);
        else if (st === 'INAPTO') {
            unfitCount += 1;
            expiredItems.push(it);
        } else if (st === 'PROXIMO_VENCER') expiringItems.push(it);
        else aptoCount += 1;
    });

    const expiredCount = expiredItems.length - unfitCount;
    const expiringSoonCount = expiringItems.length;
    return {
        total: activeItems.length,
        aptoCount,
        expiringSoonCount,
        expiredCount,
        unfitCount,
        totalAlerts: expiredItems.length + expiringSoonCount,
        expiredItems,
        expiringItems,
    };
};

export const loadMeasuringEquipment = async (): Promise<MeasuringEquipmentItem[]> => {
    try {
        const { data, error } = await supabase
            .from('pcp_shift_config')
            .select('work_days')
            .eq('id', DB_ID)
            .maybeSingle();

        if (!error && data?.work_days && Array.isArray(data.work_days.items)) {
            const items = data.work_days.items as MeasuringEquipmentItem[];
            try {
                localStorage.setItem(LOCAL_KEY, JSON.stringify(items));
            } catch (_) {}
            return items;
        }
    } catch (_) {}

    try {
        const raw = localStorage.getItem(LOCAL_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) return parsed as MeasuringEquipmentItem[];
        }
    } catch (_) {}

    return [];
};

export const saveMeasuringEquipment = async (items: MeasuringEquipmentItem[]): Promise<boolean> => {
    try {
        localStorage.setItem(LOCAL_KEY, JSON.stringify(items));
    } catch (_) {}

    try {
        const { error } = await supabase.from('pcp_shift_config').upsert(
            {
                id: DB_ID,
                work_start: String(items.length),
                work_end: 'dsgq011_v1',
                lunch_start: '00:00',
                lunch_end: '00:00',
                work_days: { items, updatedAt: new Date().toISOString() },
                updated_at: new Date().toISOString(),
            },
            { onConflict: 'id' }
        );
        return !error;
    } catch (_) {
        return false;
    }
};

export const uploadEquipmentLaudo = async (
    code: string,
    file: File,
    uploadedBy: string,
    calibrationDate?: string,
    certificateNumber?: string
): Promise<EquipmentLaudoAttachment> => {
    const safeCode = (code || 'EQP').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `dsgq011-laudos/${safeCode}_${Date.now()}_${safeName}`;

    const { error } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(storagePath, file, { upsert: true });

    if (error) {
        throw new Error(`Falha ao enviar laudo: ${error.message}`);
    }

    const { data } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(storagePath);

    return {
        id: `eqp-laudo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        storagePath,
        url: data.publicUrl,
        size: file.size,
        fileType: file.type,
        calibrationDate,
        certificateNumber,
        uploadedAt: new Date().toISOString(),
        uploadedBy,
    };
};

export const printDsgq011Report = (items: MeasuringEquipmentItem[]): void => {
    const summary = getCalibrationAlertsSummary(items);
    const todayBr = new Date().toLocaleDateString('pt-BR');

    const rowsHtml = items
        .map((it, idx) => {
            const st = getEquipmentCalibrationStatus(it);
            const stColor =
                st.status === 'APTO'
                    ? '#047857'
                    : st.status === 'PROXIMO_VENCER'
                        ? '#b45309'
                        : '#b91c1c';
            return `
                <tr>
                    <td style="text-align:center;font-weight:700;">${idx + 1}</td>
                    <td style="font-weight:900;color:#002060;">${it.code}</td>
                    <td><strong>${it.name}</strong>${it.brandModel ? `<br/><span style="font-size:9px;color:#475569;">${it.brandModel}${it.serialNumber ? ` • S/N: ${it.serialNumber}` : ''}</span>` : ''}</td>
                    <td>${it.sector}</td>
                    <td style="text-align:center;">${it.measuringRange || '-'}</td>
                    <td style="text-align:center;font-weight:700;">${formatYmdBr(it.lastCalibrationDate)}</td>
                    <td style="text-align:center;font-weight:900;">${formatYmdBr(it.nextCalibrationDate)}</td>
                    <td style="text-align:center;">${it.certificateNumber || '-'}</td>
                    <td style="text-align:center;font-weight:900;color:${stColor};">${st.label}</td>
                </tr>
            `;
        })
        .join('');

    const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8" />
<title>DSGQ 011 — Controle de Equipamentos de Medição — Grupo Ita Aços</title>
<style>
  @page { size: A4 landscape; margin: 8mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 0; padding: 0; }
  .header { display: flex; align-items: center; justify-content: space-between; border: 2px solid #002060; margin-bottom: 10px; }
  .logo { padding: 6px 14px; border-right: 2px solid #002060; }
  .logo img { height: 42px; display: block; }
  .title { flex: 1; text-align: center; padding: 6px 10px; }
  .title h1 { margin: 0; font-size: 16px; color: #002060; font-weight: 900; }
  .title p { margin: 2px 0 0; font-size: 11px; color: #334155; font-weight: 800; }
  .code { background: #002060; color: #fff; padding: 8px 14px; text-align: center; min-width: 120px; align-self: stretch; display: flex; flex-direction: column; justify-content: center; }
  .code .k { font-size: 9px; opacity: 0.85; font-weight: 700; }
  .code .v { font-size: 15px; font-weight: 900; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 10px; }
  .kpi { border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 10px; background: #f8fafc; text-align: center; }
  .kpi .k { font-size: 9px; font-weight: 900; text-transform: uppercase; color: #475569; }
  .kpi .v { font-size: 16px; font-weight: 900; color: #002060; }
  table { width: 100%; border-collapse: collapse; font-size: 10px; }
  th { background: #002060; color: #fff; padding: 5px 6px; font-size: 9px; text-transform: uppercase; border: 1px solid #002060; }
  td { padding: 4.5px 6px; border: 1px solid #cbd5e1; }
  tr:nth-child(even) td { background: #f8fafc; }
  .footer { margin-top: 22px; display: flex; justify-content: space-between; font-size: 10px; color: #334155; }
  .sign { width: 240px; border-top: 1px solid #334155; padding-top: 4px; text-align: center; font-weight: 800; }
</style>
</head>
<body>
  <div class="header">
    <div class="logo"><img src="${window.location.origin}/ita-acos-logo.png" alt="Grupo Ita Aços" /></div>
    <div class="title">
      <h1>CONTROLE DE EQUIPAMENTOS DE MEDIÇÃO E CALIBRAÇÃO</h1>
      <p>ISO 9001 • SGQ — Emissão: ${todayBr}</p>
    </div>
    <div class="code">
      <div class="k">DOCUMENTO</div>
      <div class="v">DSGQ 011</div>
    </div>
  </div>

  <div class="kpis">
    <div class="kpi"><div class="k">Total Instrumentos</div><div class="v">${summary.total}</div></div>
    <div class="kpi"><div class="k">Aptos</div><div class="v" style="color:#047857;">${summary.aptoCount}</div></div>
    <div class="kpi"><div class="k">Próximos a Vencer</div><div class="v" style="color:#b45309;">${summary.expiringSoonCount}</div></div>
    <div class="kpi"><div class="k">Vencidos / Inaptos</div><div class="v" style="color:#b91c1c;">${summary.expiredCount + summary.unfitCount}</div></div>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:28px;">#</th>
        <th style="width:75px;">Código</th>
        <th>Instrumento / Marca / Série</th>
        <th style="width:115px;">Setor</th>
        <th style="width:95px;">Faixa</th>
        <th style="width:82px;">Últ. Calibr.</th>
        <th style="width:82px;">Validade</th>
        <th style="width:90px;">Certificado</th>
        <th style="width:130px;">Situação</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>

  <div class="footer">
    <div class="sign">Responsável Qualidade / SGQ</div>
    <div class="sign">Gestor / Diretoria</div>
  </div>

  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=1050,height=750');
    if (win) {
        win.document.open();
        win.document.write(html);
        win.document.close();
    }
};
