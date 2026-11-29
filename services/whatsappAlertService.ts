import { supabase } from '../supabaseClient';

export interface WhatsAppAlertConfig {
    enabled: boolean;
    phone: string;
    apikey: string;
    notifyStop: boolean;
    notifyResume: boolean;
    notifyRollChange: boolean;
}

const DEFAULT_CONFIG: WhatsAppAlertConfig = {
    enabled: false,
    phone: '',
    apikey: '',
    notifyStop: true,
    notifyResume: true,
    notifyRollChange: true,
};

const CACHE_TTL_MS = 60_000;
let cachedConfig: WhatsAppAlertConfig | null = null;
let cachedAt = 0;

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
            phone: String(data.work_start || '').replace(/\D/g, ''),
            apikey: String(data.work_end || '').trim(),
            ...flags,
        };
        cachedAt = Date.now();
        return cachedConfig;
    } catch {
        return cachedConfig || { ...DEFAULT_CONFIG };
    }
};

export const saveWhatsAppAlertConfig = async (cfg: WhatsAppAlertConfig): Promise<boolean> => {
    const cleanPhone = String(cfg.phone || '').replace(/\D/g, '');
    const cleanKey = String(cfg.apikey || '').trim();
    const payload = {
        id: 'whatsapp_alerts',
        work_start: cleanPhone,
        work_end: cleanKey,
        lunch_start: cfg.enabled ? 'enabled' : 'disabled',
        lunch_end: encodeFlags(cfg),
        work_days: [1, 2, 3, 4, 5],
        updated_at: new Date().toISOString(),
    };

    const { error } = await supabase
        .from('pcp_shift_config')
        .upsert(payload, { onConflict: 'id' });

    if (error) {
        console.error('Erro ao salvar config WhatsApp:', error);
        return false;
    }

    cachedConfig = {
        ...cfg,
        phone: cleanPhone,
        apikey: cleanKey,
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

const dispatchWhatsAppAlert = (message: string, phone: string, apikey: string): void => {
    try {
        fetch('/api/whatsapp-alert', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message, phone, apikey }),
            keepalive: true,
        }).catch(() => {});
    } catch {
        // Nunca interrompe o fluxo de produção
    }
};

export const notifyMachineStopped = (machine: string, reason: string, orderNumber?: string): void => {
    const cleanReason = String(reason || '').trim();
    const reasonLower = cleanReason.toLowerCase();
    // Ignorar eventos internos de sistema
    if (reasonLower.includes('final de turno') || reasonLower.includes('aguardando operador')) return;

    fetchWhatsAppAlertConfig()
        .then((cfg) => {
            if (!cfg.enabled || !cfg.notifyStop || !cfg.phone || !cfg.apikey) return;
            if (!cfg.notifyRollChange && reasonLower.includes('troca de rolo')) return;

            const timeStr = formatNowTimeBr();
            const opPart = orderNumber ? ` | OP #${orderNumber}` : '';
            const msg = `🔴 *Máquina ${machine} PARADA*\nMotivo: ${cleanReason || 'Não informado'}\n⏰ ${timeStr}${opPart}`;
            dispatchWhatsAppAlert(msg, cfg.phone, cfg.apikey);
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
            if (!cfg.enabled || !cfg.notifyResume || !cfg.phone || !cfg.apikey) return;
            if (!cfg.notifyRollChange && reasonLower.includes('troca de rolo')) return;

            const timeStr = formatNowTimeBr();
            const durText = formatDurationPtBr(durationMs);
            const opPart = orderNumber ? ` | OP #${orderNumber}` : '';
            const reasonLine = prevReason ? `\nMotivo anterior: ${prevReason}` : '';
            const msg = `🟢 *Máquina ${machine} ATIVA*\nTempo de parada: ${durText}${reasonLine}\n⏰ ${timeStr}${opPart}`;
            dispatchWhatsAppAlert(msg, cfg.phone, cfg.apikey);
        })
        .catch(() => {});
};

export const sendTestWhatsAppAlert = async (
    phone: string,
    apikey: string
): Promise<{ ok: boolean; error?: string }> => {
    try {
        const cleanPhone = String(phone || '').replace(/\D/g, '');
        const cleanKey = String(apikey || '').trim();
        if (!cleanPhone || !cleanKey) {
            return { ok: false, error: 'Preencha o número do WhatsApp e a API Key.' };
        }
        const timeStr = formatNowTimeBr();
        const message = `✅ *Alertas MSM Produção ativados!*\nVocê receberá avisos quando as máquinas pararem e voltarem a produzir.\n⏰ Teste realizado às ${timeStr}`;

        const res = await fetch('/api/whatsapp-alert', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message, phone: cleanPhone, apikey: cleanKey, isTest: true }),
        });

        const text = await res.text();
        try {
            const parsed = JSON.parse(text);
            return { ok: Boolean(parsed.ok), error: parsed.error };
        } catch {
            return { ok: false, error: 'O envio de teste funciona na versão publicada na Vercel (gestao-inteligente-three.vercel.app).' };
        }
    } catch (err: any) {
        return { ok: false, error: err?.message || 'Erro de conexão.' };
    }
};
