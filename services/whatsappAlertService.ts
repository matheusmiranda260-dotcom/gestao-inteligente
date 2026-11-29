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

const dispatchPushAlert = (payload: {
    topic: string;
    title: string;
    message: string;
    priority?: number;
    tags?: string[];
}): void => {
    try {
        fetch('/api/whatsapp-alert', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            keepalive: true,
        }).catch(() => {});
    } catch {
        // Nunca interrompe o fluxo de produção
    }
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
    try {
        const cleanTopic = sanitizeTopic(topic);
        if (!cleanTopic) {
            return { ok: false, error: 'Informe um nome de canal (ex: ita-acos-pcp-2026).' };
        }
        const timeStr = formatNowTimeBr();

        const res = await fetch('/api/whatsapp-alert', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                topic: cleanTopic,
                title: '✅ Alertas MSM Produção ativados!',
                message: `Você receberá avisos aqui quando as máquinas pararem ou voltarem a produzir.\n⏰ Teste às ${timeStr}`,
                priority: 3,
                tags: ['white_check_mark'],
                isTest: true,
            }),
        });

        const text = await res.text();
        try {
            const parsed = JSON.parse(text);
            return { ok: Boolean(parsed.ok), error: parsed.error };
        } catch {
            return { ok: false, error: 'O teste funciona na versão publicada (gestao-inteligente-three.vercel.app).' };
        }
    } catch (err: any) {
        return { ok: false, error: err?.message || 'Erro de conexão.' };
    }
};
