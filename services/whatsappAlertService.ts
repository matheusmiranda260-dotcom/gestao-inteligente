import { supabase } from '../supabaseClient';

export interface WhatsAppAlertConfig {
    enabled: boolean;
    topic: string;
    notifyStop: boolean;
    notifyResume: boolean;
    notifyRollChange: boolean;
}

const DEFAULT_CONFIG: WhatsAppAlertConfig = {
    enabled: false,
    topic: '',
    notifyStop: true,
    notifyResume: true,
    notifyRollChange: true,
};

const CACHE_TTL_MS = 60_000;
let cachedConfig: WhatsAppAlertConfig | null = null;
let cachedAt = 0;

const sanitizeTopic = (raw?: string | null): string =>
    String(raw || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');

const encodeFlags = (cfg: WhatsAppAlertConfig): string =>
    `stop:${cfg.notifyStop ? 1 : 0}|resume:${cfg.notifyResume ? 1 : 0}|roll:${cfg.notifyRollChange ? 1 : 0}`;

const decodeFlags = (raw?: string | null): Pick<WhatsAppAlertConfig, 'notifyStop' | 'notifyResume' | 'notifyRollChange'> => {
    const str = String(raw || '');
    return {
        notifyStop: !str.includes('stop:0'),
        notifyResume: !str.includes('resume:0'),
        notifyRollChange: !str.includes('roll:0'),
    };
};

export const fetchWhatsAppAlertConfig = async (forceRefresh = false): Promise<WhatsAppAlertConfig> => {
    if (!forceRefresh && cachedConfig && Date.now() - cachedAt < CACHE_TTL_MS) {
        return cachedConfig;
    }
    try {
        const { data, error } = await supabase
            .from('pcp_shift_config')
            .select('*')
            .eq('id', 'whatsapp_alerts')
            .maybeSingle();

        if (error || !data) {
            cachedConfig = { ...DEFAULT_CONFIG };
            cachedAt = Date.now();
            return cachedConfig;
        }

        const flags = decodeFlags(data.lunch_end);
        cachedConfig = {
            enabled: data.lunch_start === 'enabled',
            topic: sanitizeTopic(data.work_start),
            ...flags,
        };
        cachedAt = Date.now();
        return cachedConfig;
    } catch {
        return cachedConfig || { ...DEFAULT_CONFIG };
    }
};

export const saveWhatsAppAlertConfig = async (cfg: WhatsAppAlertConfig): Promise<boolean> => {
    const cleanTopic = sanitizeTopic(cfg.topic);
    const payload = {
        id: 'whatsapp_alerts',
        work_start: cleanTopic,
        work_end: 'ntfy',
        lunch_start: cfg.enabled ? 'enabled' : 'disabled',
        lunch_end: encodeFlags(cfg),
        work_days: [1, 2, 3, 4, 5],
        updated_at: new Date().toISOString(),
    };

    const { error } = await supabase
        .from('pcp_shift_config')
        .upsert(payload, { onConflict: 'id' });

    if (error) {
        console.error('Erro ao salvar config de alertas:', error);
        return false;
    }

    cachedConfig = {
        ...cfg,
        topic: cleanTopic,
    };
    cachedAt = Date.now();
    return true;
};

const formatDurationPtBr = (durationMs: number): string => {
    const totalSec = Math.max(0, Math.round(durationMs / 1000));
    if (totalSec < 60) return `${totalSec} seg`;
    const totalMin = Math.round(totalSec / 60);
    if (totalMin < 60) return `${totalMin} min`;
    const hrs = Math.floor(totalMin / 60);
    const mins = totalMin % 60;
    return mins > 0 ? `${hrs}h ${mins}min` : `${hrs}h`;
};

const formatNowTimeBr = (): string => {
    try {
        return new Date().toLocaleTimeString('pt-BR', {
            timeZone: 'America/Sao_Paulo',
            hour: '2-digit',
            minute: '2-digit',
        });
    } catch {
        return new Date().toTimeString().slice(0, 5);
    }
};

const isLocalDevHost = (): boolean =>
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

const postToNtfy = async (payload: {
    topic: string;
    title: string;
    message: string;
    priority?: number;
    tags?: string[];
}): Promise<{ ok: boolean; error?: string }> => {
    const body = JSON.stringify({
        topic: payload.topic,
        title: payload.title,
        message: payload.message,
        priority: payload.priority || 3,
        ...(payload.tags && payload.tags.length > 0 ? { tags: payload.tags } : {}),
    });

    // Na Vercel usa /ntfy-proxy (passa pelo Fortinet); no localhost usa https://ntfy.sh/ direto
    const endpoints = isLocalDevHost()
        ? ['https://ntfy.sh/']
        : ['/ntfy-proxy', 'https://ntfy.sh/'];

    let lastError = 'Falha ao conectar ao serviço de notificações.';
    for (const url of endpoints) {
        try {
            const res = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body,
            });
            const text = await res.text();
            // ntfy.sh retorna JSON com "id" quando enviado com sucesso
            if (res.ok && text.trim().startsWith('{')) {
                return { ok: true };
            }
            lastError = `HTTP ${res.status}`;
        } catch (err: any) {
            lastError = err?.message || lastError;
        }
    }
    return { ok: false, error: lastError };
};

const dispatchPushAlert = (payload: {
    topic: string;
    title: string;
    message: string;
    priority?: number;
    tags?: string[];
}): void => {
    postToNtfy(payload).catch(() => {});
};

export const notifyMachineStopped = (machine: string, reason: string, orderNumber?: string): void => {
    const cleanReason = String(reason || '').trim();
    const reasonLower = cleanReason.toLowerCase();
    if (reasonLower.includes('final de turno') || reasonLower.includes('aguardando operador')) return;

    fetchWhatsAppAlertConfig()
        .then((cfg) => {
            if (!cfg.enabled || !cfg.notifyStop || !cfg.topic) return;
            if (!cfg.notifyRollChange && reasonLower.includes('troca de rolo')) return;

            const timeStr = formatNowTimeBr();
            const opPart = orderNumber ? ` | OP #${orderNumber}` : '';
            dispatchPushAlert({
                topic: cfg.topic,
                title: `🔴 Máquina ${machine} PARADA`,
                message: `Motivo: ${cleanReason || 'Não informado'}\n⏰ ${timeStr}${opPart}`,
                priority: 4,
                tags: ['red_circle'],
            });
        })
        .catch(() => {});
};

export const notifyMachineResumed = (
    machine: string,
    durationMs: number,
    orderNumber?: string,
    prevReason?: string
): void => {
    const reasonLower = String(prevReason || '').toLowerCase();
    if (reasonLower.includes('final de turno') || reasonLower.includes('aguardando operador')) return;

    fetchWhatsAppAlertConfig()
        .then((cfg) => {
            if (!cfg.enabled || !cfg.notifyResume || !cfg.topic) return;
            if (!cfg.notifyRollChange && reasonLower.includes('troca de rolo')) return;

            const timeStr = formatNowTimeBr();
            const durText = formatDurationPtBr(durationMs);
            const opPart = orderNumber ? ` | OP #${orderNumber}` : '';
            const reasonLine = prevReason ? `\nMotivo anterior: ${prevReason}` : '';
            dispatchPushAlert({
                topic: cfg.topic,
                title: `🟢 Máquina ${machine} ATIVA`,
                message: `Tempo de parada: ${durText}${reasonLine}\n⏰ ${timeStr}${opPart}`,
                priority: 3,
                tags: ['green_circle'],
            });
        })
        .catch(() => {});
};

export const sendTestWhatsAppAlert = async (
    topic: string
): Promise<{ ok: boolean; error?: string }> => {
    const cleanTopic = sanitizeTopic(topic);
    if (!cleanTopic) {
        return { ok: false, error: 'Informe um nome de canal (ex: alertas_msm).' };
    }
    const timeStr = formatNowTimeBr();
    return postToNtfy({
        topic: cleanTopic,
        title: '✅ Alertas MSM Produção ativados!',
        message: `Você receberá avisos aqui quando as máquinas pararem ou voltarem a produzir.\n⏰ Teste às ${timeStr}`,
        priority: 3,
        tags: ['white_check_mark'],
    });
};
