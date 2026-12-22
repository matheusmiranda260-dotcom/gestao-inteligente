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
    sequenceId?: string;
}): Promise<{ ok: boolean; error?: string }> => {
    const body = JSON.stringify({
        topic: payload.topic,
        title: payload.title,
        message: payload.message,
        priority: payload.priority || 3,
        ...(payload.tags && payload.tags.length > 0 ? { tags: payload.tags } : {}),
        ...(payload.sequenceId ? { sequence_id: payload.sequenceId } : {}),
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
    sequenceId?: string;
}): void => {
    postToNtfy(payload).catch(() => {});
};

interface ActiveStopTracker {
    timeoutId: ReturnType<typeof setTimeout> | null;
    startedAt: number;
    startTimeStr: string;
    machine: string;
    reason: string;
    orderNumber?: string;
    sequenceId: string;
    topic: string;
}

const activeStopTrackers = new Map<string, ActiveStopTracker>();

const makeMachineSequenceId = (machine: string): string => {
    const slug = String(machine || 'maquina')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
    return `parada-${slug || 'maquina'}`;
};

const clearMachineStopTracker = (sequenceId: string): ActiveStopTracker | undefined => {
    const existing = activeStopTrackers.get(sequenceId);
    if (existing) {
        if (existing.timeoutId) clearTimeout(existing.timeoutId);
        activeStopTrackers.delete(sequenceId);
    }
    return existing;
};

/**
 * Intervalo progressivo para atualizar o timer na mesma notificação sem estourar o limite do ntfy.sh:
 * - Primeiros 10 min: a cada 1 min
 * - De 10 a 60 min: a cada 5 min
 * - De 1h a 4h: a cada 15 min
 */
const getNextTimerDelayMs = (elapsedMs: number): number | null => {
    const elapsedMin = elapsedMs / 60_000;
    if (elapsedMin >= 240) return null; // encerra ticks após 4h (mantém notificação até retomar)
    if (elapsedMin < 10) return 60_000;
    if (elapsedMin < 60) return 5 * 60_000;
    return 15 * 60_000;
};

const scheduleStopTimerUpdate = (sequenceId: string): void => {
    const tracker = activeStopTrackers.get(sequenceId);
    if (!tracker) return;

    const elapsedMs = Date.now() - tracker.startedAt;
    const nextDelay = getNextTimerDelayMs(elapsedMs);
    if (nextDelay === null) return;

    tracker.timeoutId = setTimeout(() => {
        const current = activeStopTrackers.get(sequenceId);
        if (!current) return;

        const durText = formatDurationPtBr(Date.now() - current.startedAt);
        const opPart = current.orderNumber ? ` | OP #${current.orderNumber}` : '';

        // priority: 2 (silencioso) + mesmo sequenceId => apenas atualiza o cronômetro na mesma notificação
        dispatchPushAlert({
            topic: current.topic,
            title: `🔴 ${current.machine} PARADA • ${durText}`,
            message: `⏱️ Tempo parada: ${durText} (início ${current.startTimeStr})\nMotivo: ${current.reason || 'Não informado'}${opPart}`,
            priority: 2,
            tags: ['red_circle'],
            sequenceId: current.sequenceId,
        });

        scheduleStopTimerUpdate(sequenceId);
    }, nextDelay);
};

export const notifyMachineStopped = (machine: string, reason: string, orderNumber?: string): void => {
    const cleanReason = String(reason || '').trim();
    const reasonLower = cleanReason.toLowerCase();
    if (reasonLower.includes('final de turno') || reasonLower.includes('aguardando operador')) return;

    fetchWhatsAppAlertConfig()
        .then((cfg) => {
            if (!cfg.enabled || !cfg.notifyStop || !cfg.topic) return;
            if (!cfg.notifyRollChange && reasonLower.includes('troca de rolo')) return;

            const sequenceId = makeMachineSequenceId(machine);
            clearMachineStopTracker(sequenceId);

            const startedAt = Date.now();
            const timeStr = formatNowTimeBr();
            const opPart = orderNumber ? ` | OP #${orderNumber}` : '';

            dispatchPushAlert({
                topic: cfg.topic,
                title: `🔴 ${machine} PARADA`,
                message: `⏱️ Tempo parada: 0 min (início ${timeStr})\nMotivo: ${cleanReason || 'Não informado'}${opPart}`,
                priority: 4,
                tags: ['red_circle'],
                sequenceId,
            });

            activeStopTrackers.set(sequenceId, {
                timeoutId: null,
                startedAt,
                startTimeStr: timeStr,
                machine,
                reason: cleanReason,
                orderNumber,
                sequenceId,
                topic: cfg.topic,
            });
            scheduleStopTimerUpdate(sequenceId);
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

    const sequenceId = makeMachineSequenceId(machine);
    const prevTracker = clearMachineStopTracker(sequenceId);

    fetchWhatsAppAlertConfig()
        .then((cfg) => {
            if (!cfg.enabled || !cfg.notifyResume || !cfg.topic) return;
            if (!cfg.notifyRollChange && reasonLower.includes('troca de rolo')) return;

            const timeStr = formatNowTimeBr();
            const effectiveDurMs = durationMs > 0
                ? durationMs
                : prevTracker
                    ? Math.max(0, Date.now() - prevTracker.startedAt)
                    : 0;
            const durText = formatDurationPtBr(effectiveDurMs);
            const opPart = orderNumber ? ` | OP #${orderNumber}` : '';
            const startPart = prevTracker?.startTimeStr ? ` (parou às ${prevTracker.startTimeStr})` : '';
            const reasonLine = prevReason ? `\nMotivo anterior: ${prevReason}` : '';

            // Mesmo sequenceId => substitui a notificação vermelha pela verde finalizada (sem gerar 2 alertas)
            dispatchPushAlert({
                topic: cfg.topic,
                title: `🟢 ${machine} ATIVA • Parou ${durText}`,
                message: `✅ Retornou às ${timeStr}${startPart}${reasonLine}${opPart}`,
                priority: 3,
                tags: ['green_circle'],
                sequenceId,
            });
        })
        .catch(() => {});
};

export const notifyLabRejected = (
    orderNumber: string,
    lote: string,
    targetBitola: string,
    failedReasons: string[],
    operatorLab?: string
): void => {
    fetchWhatsAppAlertConfig()
        .then((cfg) => {
            if (!cfg.enabled || !cfg.topic) return;
            const timeStr = formatNowTimeBr();
            const reasonsText = failedReasons.length > 0 ? failedReasons.join(', ') : 'Fora da norma NBR 7480';
            dispatchPushAlert({
                topic: cfg.topic,
                title: `🔴 NC Laboratório DRAKO • Lote ${lote}`,
                message: `OP #${orderNumber} | Ø ${targetBitola}mm\nMotivo: ${reasonsText}\nTécnico: ${operatorLab || 'Laboratório'} • ⏰ ${timeStr}`,
                priority: 4,
                tags: ['rotating_light', 'test_tube'],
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
