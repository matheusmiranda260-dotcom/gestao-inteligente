import html2canvas from 'html2canvas';
import { supabase } from '../supabaseClient';

export interface EpiCatalogItem {
    id: string;
    label: string;
    emoji: string;
    hasSize?: boolean;
    sizePlaceholder?: string;
}

export const EPI_CATALOG: EpiCatalogItem[] = [
    { id: 'oculos', label: 'Óculos', emoji: '🥽', hasSize: false },
    { id: 'botina', label: 'Botina', emoji: '🥾', hasSize: true, sizePlaceholder: 'Ex: 39, 40, 41, 42' },
    { id: 'calcas', label: 'Calças', emoji: '👖', hasSize: true, sizePlaceholder: 'Ex: 42, G, GG' },
    { id: 'camiseta', label: 'Camiseta', emoji: '👕', hasSize: true, sizePlaceholder: 'Ex: M, G, GG' },
    { id: 'luvas', label: 'Luvas', emoji: '🧤', hasSize: true, sizePlaceholder: 'Ex: M, G' },
    { id: 'mangote', label: 'Mangote', emoji: '🦾', hasSize: false },
    { id: 'outro', label: 'Outro EPI', emoji: '🦺', hasSize: true, sizePlaceholder: 'Tamanho / Detalhe' },
];

export const PARTS_TOOLS_CATALOG: EpiCatalogItem[] = [
    { id: 'ferramenta', label: 'Ferramenta / Chave', emoji: '🔧' },
    { id: 'peca', label: 'Peça de Máquina', emoji: '⚙️' },
    { id: 'fixacao', label: 'Parafuso / Porca', emoji: '🔩' },
    { id: 'solda', label: 'Eletrodo / Solda', emoji: '⚡' },
    { id: 'insumo', label: 'Óleo / Graxa / Sabão', emoji: '🧴' },
    { id: 'outro_peca', label: 'Outro Item', emoji: '📦' },
];

export type RequestCategoryType = 'epi' | 'peca_ferramenta';

export interface EpiRequest {
    id: string;
    requestType?: RequestCategoryType; // default 'epi'
    employeeId: string;
    employeeName: string;
    sector?: string;
    jobTitle?: string;
    machine?: string;
    priority?: 'Normal' | 'Urgente';
    item: string;
    quantity: number;
    size?: string;
    notes?: string;
    status: 'pendente' | 'entregue';
    requestedAt: string; // ISO string
    deliveredAt?: string;
    deliveredBy?: string;
    /** Controle de 3 etapas no Processos ADM (Chegada -> Solicitado -> Entregue) */
    admStage?: 'chegada' | 'solicitado' | 'entregue';
    admBatchId?: string;
    admBatchLabel?: string;
    admRequestedAt?: string;
    admRequestedBy?: string;
    admSentTo?: string; // 'Técnico de Segurança' | 'Compras'
    admNote?: string;
}

export const getEpiRequestAdmStage = (r: EpiRequest): 'chegada' | 'solicitado' | 'entregue' => {
    if (r.status === 'entregue' || r.admStage === 'entregue') return 'entregue';
    if (r.admStage === 'solicitado') return 'solicitado';
    return 'chegada';
};

export const buildRequestsWhatsAppText = (
    title: string,
    sentTo: string,
    items: EpiRequest[]
): string => {
    const todayBr = new Date().toLocaleDateString('pt-BR');
    const lines: string[] = [
        `*${title.toUpperCase()}*`,
        `📅 Data: ${todayBr}`,
        `📌 Destino: *${sentTo}*`,
        `📦 Total: *${items.length} ${items.length === 1 ? 'pedido' : 'pedidos'}*`,
        `──────────────────`,
    ];

    items.forEach((it, idx) => {
        const isPart = it.requestType === 'peca_ferramenta';
        const urg = it.priority === 'Urgente' ? ' 🚨 *URGENTE*' : '';
        const sizeTxt = it.size ? ` (Tam/Det: ${it.size})` : '';
        const where = it.machine ? ` • Máq: ${it.machine}` : it.sector ? ` • Setor: ${it.sector}` : '';
        lines.push(
            `${idx + 1}. ${isPart ? '🔧' : '🦺'} *${it.quantity}x ${it.item}*${sizeTxt}${urg}\n   👤 ${it.employeeName}${where}${it.notes ? `\n   📝 Obs: ${it.notes}` : ''}`
        );
    });

    lines.push(`──────────────────`);
    lines.push(`_Enviado via Gestão Inteligente — Grupo Ita Aços_`);
    return lines.join('\n');
};

/**
 * Gera uma imagem PNG em alta definição (escala 2x) com o mesmo layout oficial da impressão
 * (porém SEM assinaturas e SEM coluna de Visto/Entrega) e copia direto para a área de transferência
 * para colar com Ctrl+V no WhatsApp.
 */
export const copyRequestsImageForWhatsApp = async (
    title: string,
    sentTo: string,
    items: EpiRequest[],
    responsibleName: string
): Promise<'copied' | 'downloaded'> => {
    const todayBr = new Date().toLocaleDateString('pt-BR');
    const rowsHtml = items
        .map((it, idx) => {
            const isPart = it.requestType === 'peca_ferramenta';
            const dt = new Date(it.requestedAt).toLocaleDateString('pt-BR');
            return `
                <tr style="background:${idx % 2 === 1 ? '#f8fafc' : '#ffffff'};">
                    <td style="text-align:center;font-weight:700;padding:7px 6px;border:1px solid #9ca3af;">${idx + 1}</td>
                    <td style="font-weight:800;padding:7px 8px;border:1px solid #9ca3af;color:#0f172a;">${it.employeeName}</td>
                    <td style="padding:7px 8px;border:1px solid #9ca3af;color:#334155;">${it.machine || it.sector || '-'}</td>
                    <td style="font-weight:800;padding:7px 8px;border:1px solid #9ca3af;color:#002060;">${it.item}${it.priority === 'Urgente' ? ' <span style="color:#b91c1c;font-weight:900;">[URGENTE]</span>' : ''}</td>
                    <td style="text-align:center;font-weight:900;padding:7px 6px;border:1px solid #9ca3af;">${it.quantity}</td>
                    <td style="text-align:center;padding:7px 6px;border:1px solid #9ca3af;">${it.size || '-'}</td>
                    <td style="font-size:11px;padding:7px 8px;border:1px solid #9ca3af;color:#334155;">${it.notes || (isPart ? 'Peça/Ferram.' : 'EPI')}</td>
                    <td style="text-align:center;font-size:11px;padding:7px 6px;border:1px solid #9ca3af;">${dt}</td>
                </tr>
            `;
        })
        .join('');

    const container = document.createElement('div');
    container.style.position = 'fixed';
    container.style.left = '-10000px';
    container.style.top = '0';
    container.style.width = '980px';
    container.style.background = '#ffffff';
    container.style.padding = '18px';
    container.style.fontFamily = 'Arial, Helvetica, sans-serif';
    container.style.color = '#111827';
    container.style.zIndex = '-1';

    container.innerHTML = `
      <div style="border:2px solid #002060;border-radius:8px;padding:14px;background:#ffffff;">
        <div style="display:flex;align-items:center;justify-content:space-between;border:1.5px solid #002060;margin-bottom:12px;">
          <div style="padding:8px 14px;border-right:1.5px solid #002060;background:#ffffff;">
            <img src="${window.location.origin}/ita-acos-logo.png" alt="Grupo Ita Aços" style="height:44px;display:block;object-fit:contain;" />
          </div>
          <div style="flex:1;text-align:center;padding:8px 12px;">
            <div style="font-size:17px;color:#002060;font-weight:900;text-transform:uppercase;">${title}</div>
            <div style="margin-top:3px;font-size:12px;color:#334155;font-weight:700;">
              Destino: ${sentTo} • Emissão: ${todayBr} • Responsável ADM: ${responsibleName}
            </div>
          </div>
          <div style="background:#e5e7eb;padding:10px 16px;text-align:center;min-width:140px;align-self:stretch;display:flex;flex-direction:column;justify-content:center;border-left:1.5px solid #002060;">
            <div style="font-size:9.5px;font-weight:800;color:#475569;text-transform:uppercase;">Total de Pedidos</div>
            <div style="font-size:15px;font-weight:900;color:#111827;">${items.length} ${items.length === 1 ? 'item' : 'itens'}</div>
          </div>
        </div>

        <table style="width:100%;border-collapse:collapse;font-size:12px;">
          <thead>
            <tr>
              <th style="width:32px;background:#e5e7eb;color:#111827;padding:7px 6px;font-size:10.5px;font-weight:900;text-transform:uppercase;border:1px solid #9ca3af;">#</th>
              <th style="width:170px;background:#e5e7eb;color:#111827;padding:7px 8px;font-size:10.5px;font-weight:900;text-transform:uppercase;border:1px solid #9ca3af;text-align:left;">Colaborador</th>
              <th style="width:120px;background:#e5e7eb;color:#111827;padding:7px 8px;font-size:10.5px;font-weight:900;text-transform:uppercase;border:1px solid #9ca3af;text-align:left;">Setor / Máq.</th>
              <th style="background:#e5e7eb;color:#111827;padding:7px 8px;font-size:10.5px;font-weight:900;text-transform:uppercase;border:1px solid #9ca3af;text-align:left;">Item Solicitado</th>
              <th style="width:52px;background:#e5e7eb;color:#111827;padding:7px 6px;font-size:10.5px;font-weight:900;text-transform:uppercase;border:1px solid #9ca3af;">Qtd</th>
              <th style="width:82px;background:#e5e7eb;color:#111827;padding:7px 6px;font-size:10.5px;font-weight:900;text-transform:uppercase;border:1px solid #9ca3af;">Tam./Det.</th>
              <th style="width:155px;background:#e5e7eb;color:#111827;padding:7px 8px;font-size:10.5px;font-weight:900;text-transform:uppercase;border:1px solid #9ca3af;text-align:left;">Observação</th>
              <th style="width:78px;background:#e5e7eb;color:#111827;padding:7px 6px;font-size:10.5px;font-weight:900;text-transform:uppercase;border:1px solid #9ca3af;">Data</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    `;

    document.body.appendChild(container);
    try {
        // Aguarda carregamento da logo antes de renderizar o canvas
        const imgs = Array.from(container.querySelectorAll('img'));
        await Promise.all(
            imgs.map(
                (img) =>
                    img.complete
                        ? Promise.resolve()
                        : new Promise((res) => {
                              img.onload = res;
                              img.onerror = res;
                          })
            )
        );

        const canvas = await html2canvas(container, {
            scale: 2,
            backgroundColor: '#ffffff',
            useCORS: true,
            logging: false,
        });

        const blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob((b) => resolve(b), 'image/png', 1.0)
        );
        if (!blob) throw new Error('Falha ao gerar imagem PNG');

        // Tenta copiar imagem diretamente para o Clipboard (Ctrl+V no WhatsApp Web)
        if (navigator.clipboard && typeof (window as any).ClipboardItem !== 'undefined') {
            try {
                await navigator.clipboard.write([
                    new (window as any).ClipboardItem({ 'image/png': blob }),
                ]);
                return 'copied';
            } catch {
                // fallback para download abaixo
            }
        }

        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `requisicao_${todayBr.replace(/\//g, '-')}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        return 'downloaded';
    } finally {
        container.remove();
    }
};

export const printRequestsListDocument = (
    title: string,
    sentTo: string,
    items: EpiRequest[],
    responsibleName: string
): void => {
    const todayBr = new Date().toLocaleDateString('pt-BR');
    const rowsHtml = items
        .map((it, idx) => {
            const isPart = it.requestType === 'peca_ferramenta';
            const dt = new Date(it.requestedAt).toLocaleDateString('pt-BR');
            return `
                <tr>
                    <td style="text-align:center;font-weight:700;">${idx + 1}</td>
                    <td style="font-weight:800;">${it.employeeName}</td>
                    <td>${it.machine || it.sector || '-'}</td>
                    <td style="font-weight:800;color:#002060;">${it.item}${it.priority === 'Urgente' ? ' <span style="color:#b91c1c;">[URGENTE]</span>' : ''}</td>
                    <td style="text-align:center;font-weight:900;">${it.quantity}</td>
                    <td style="text-align:center;">${it.size || '-'}</td>
                    <td style="font-size:10px;">${it.notes || (isPart ? 'Peça/Ferram.' : 'EPI')}</td>
                    <td style="text-align:center;font-size:10px;">${dt}</td>
                    <td style="width:110px;">&nbsp;</td>
                </tr>
            `;
        })
        .join('');

    const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8" />
<title>${title} — Grupo Ita Aços</title>
<style>
  @page { size: A4 landscape; margin: 8mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111827; margin: 0; padding: 0; }
  .header { display: flex; align-items: center; justify-content: space-between; border: 1.5px solid #002060; margin-bottom: 10px; }
  .logo { padding: 6px 14px; border-right: 1.5px solid #002060; }
  .logo img { height: 42px; display: block; }
  .title { flex: 1; text-align: center; padding: 6px 10px; }
  .title h1 { margin: 0; font-size: 16px; color: #002060; font-weight: 900; text-transform: uppercase; }
  .title p { margin: 2px 0 0; font-size: 11px; color: #334155; font-weight: 700; }
  .meta { background: #e5e7eb; padding: 8px 14px; text-align: center; min-width: 145px; align-self: stretch; display: flex; flex-direction: column; justify-content: center; border-left: 1.5px solid #002060; }
  .meta .k { font-size: 9px; font-weight: 800; color: #475569; text-transform: uppercase; }
  .meta .v { font-size: 13px; font-weight: 900; color: #111827; }
  table { width: 100%; border-collapse: collapse; font-size: 10.5px; }
  th { background: #e5e7eb; color: #111827; padding: 6px 6px; font-size: 10px; font-weight: 900; text-transform: uppercase; border: 1px solid #9ca3af; }
  td { padding: 5px 6px; border: 1px solid #9ca3af; }
  .signs { display: grid; grid-template-columns: repeat(2, 1fr); gap: 40px; margin-top: 34px; text-align: center; font-size: 11px; color: #334155; }
  .sign-line { border-top: 1px solid #334155; padding-top: 5px; font-weight: 800; }
</style>
</head>
<body>
  <div class="header">
    <div class="logo"><img src="${window.location.origin}/ita-acos-logo.png" alt="Grupo Ita Aços" /></div>
    <div class="title">
      <h1>${title}</h1>
      <p>Destino: ${sentTo} • Emissão: ${todayBr} • Responsável ADM: ${responsibleName}</p>
    </div>
    <div class="meta">
      <div class="k">Total de Pedidos</div>
      <div class="v">${items.length} ${items.length === 1 ? 'item' : 'itens'}</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:28px;">#</th>
        <th style="width:155px;">Colaborador</th>
        <th style="width:110px;">Setor / Máq.</th>
        <th>Item Solicitado</th>
        <th style="width:45px;">Qtd</th>
        <th style="width:70px;">Tam./Det.</th>
        <th style="width:140px;">Observação</th>
        <th style="width:72px;">Data</th>
        <th style="width:110px;">Visto / Entrega</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>

  <div class="signs">
    <div class="sign-line">Responsável ADM (${responsibleName})</div>
    <div class="sign-line">${sentTo} (Recebimento)</div>
  </div>

  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=1000,height=750');
    if (win) {
        win.document.open();
        win.document.write(html);
        win.document.close();
    }
};

const REMOTE_RECORD_ID = 'epi_requests_v1';
const LOCAL_STORAGE_KEY = 'ita_epi_requests_v1';

export const loadEpiRequests = async (): Promise<EpiRequest[]> => {
    try {
        const { data, error } = await supabase
            .from('pcp_shift_config')
            .select('work_days')
            .eq('id', REMOTE_RECORD_ID)
            .maybeSingle();

        if (!error && data?.work_days && Array.isArray(data.work_days.requests)) {
            const list = data.work_days.requests as EpiRequest[];
            try {
                localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(list));
            } catch {
                // ignore
            }
            return list;
        }
    } catch (e) {
        console.warn('[EPI] Falha ao carregar do Supabase, usando cache local:', e);
    }

    try {
        const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (cached) {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed)) return parsed as EpiRequest[];
        }
    } catch {
        // ignore
    }

    return [];
};

export const saveEpiRequests = async (requests: EpiRequest[]): Promise<void> => {
    try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(requests));
    } catch {
        // ignore
    }

    try {
        const { error } = await supabase
            .from('pcp_shift_config')
            .upsert({
                id: REMOTE_RECORD_ID,
                work_days: {
                    requests,
                    updatedAt: new Date().toISOString(),
                },
                updated_at: new Date().toISOString(),
            });
        if (error) {
            console.error('[EPI] Erro ao salvar no Supabase:', error);
        }
    } catch (e) {
        console.error('[EPI] Erro de rede ao salvar no Supabase:', e);
    }
};

export const createEpiRequest = async (input: {
    requestType?: RequestCategoryType;
    employeeId: string;
    employeeName: string;
    sector?: string;
    jobTitle?: string;
    machine?: string;
    priority?: 'Normal' | 'Urgente';
    item: string;
    quantity: number;
    size?: string;
    notes?: string;
}): Promise<EpiRequest[]> => {
    const current = await loadEpiRequests();
    const reqType: RequestCategoryType = input.requestType || 'epi';
    const created: EpiRequest = {
        id: `${reqType === 'peca_ferramenta' ? 'part' : 'epi'}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        requestType: reqType,
        employeeId: input.employeeId,
        employeeName: input.employeeName,
        sector: input.sector,
        jobTitle: input.jobTitle,
        machine: input.machine?.trim() || undefined,
        priority: input.priority || 'Normal',
        item: input.item,
        quantity: Math.max(1, Number(input.quantity) || 1),
        size: input.size?.trim() || undefined,
        notes: input.notes?.trim() || undefined,
        status: 'pendente',
        requestedAt: new Date().toISOString(),
    };
    const next = [created, ...current];
    await saveEpiRequests(next);
    return next;
};

export const markEpiRequestDelivered = async (
    id: string,
    deliveredBy: string
): Promise<EpiRequest[]> => {
    const current = await loadEpiRequests();
    const next = current.map(r =>
        r.id === id
            ? {
                ...r,
                status: 'entregue' as const,
                deliveredAt: new Date().toISOString(),
                deliveredBy,
            }
            : r
    );
    await saveEpiRequests(next);
    return next;
};

export const reopenEpiRequest = async (id: string): Promise<EpiRequest[]> => {
    const current = await loadEpiRequests();
    const next = current.map(r =>
        r.id === id
            ? {
                ...r,
                status: 'pendente' as const,
                deliveredAt: undefined,
                deliveredBy: undefined,
            }
            : r
    );
    await saveEpiRequests(next);
    return next;
};

export const deleteEpiRequest = async (id: string): Promise<EpiRequest[]> => {
    const current = await loadEpiRequests();
    const next = current.filter(r => r.id !== id);
    await saveEpiRequests(next);
    return next;
};

export const formatDateTimeBR = (iso?: string): { date: string; time: string } => {
    if (!iso) return { date: '—', time: '—' };
    try {
        const d = new Date(iso);
        return {
            date: d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
            time: d.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }),
        };
    } catch {
        return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
    }
};
