// Vercel Serverless Function para envio gratuito de notificações push via ntfy.sh
// Roda no servidor da Vercel (contorna CORS e firewall Fortinet da fábrica)

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://lumgdncfbznjgvtsriwp.supabase.co';
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imx1bWdkbmNmYnpuamd2dHNyaXdwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjM1OTMyNDgsImV4cCI6MjA3OTE2OTI0OH0.z66FVw-bMWlQbWBotC7_c_pjR9XMU--QMLMr4S5u9NU';

export default async function handler(req: any, res: any) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ ok: false, error: 'Method not allowed' });
    }

    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
        const title = String(body.title || 'MSM Gestão de Produção').trim();
        const message = String(body.message || '').trim();
        const priority = Number(body.priority) || 3;
        const tags = Array.isArray(body.tags) ? body.tags : undefined;
        const sequenceId = body.sequence_id || body.sequenceId ? String(body.sequence_id || body.sequenceId).trim() : undefined;
        const isTest = Boolean(body.isTest);

        if (!message) {
            return res.status(400).json({ ok: false, error: 'Mensagem vazia.' });
        }

        let topic = String(body.topic || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');

        // Se não veio no body, busca o canal salvo no Supabase
        if (!topic) {
            const cfgRes = await fetch(
                `${SUPABASE_URL}/rest/v1/pcp_shift_config?id=eq.whatsapp_alerts&select=*`,
                {
                    headers: {
                        apikey: SUPABASE_ANON_KEY,
                        Authorization: `Bearer ${SUPABASE_ANON_KEY}`
                    }
                }
            );
            if (cfgRes.ok) {
                const rows = await cfgRes.json();
                const row = Array.isArray(rows) ? rows[0] : null;
                if (row) {
                    if (!isTest && row.lunch_start !== 'enabled') {
                        return res.status(200).json({ ok: true, skipped: true, reason: 'Alertas desativados' });
                    }
                    topic = String(row.work_start || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
                }
            }
        }

        if (!topic) {
            return res.status(200).json({ ok: false, skipped: true, error: 'Canal ntfy não configurado.' });
        }

        const ntfyPayload: Record<string, any> = {
            topic,
            title,
            message,
            priority,
        };
        if (tags && tags.length > 0) {
            ntfyPayload.tags = tags;
        }
        if (sequenceId) {
            ntfyPayload.sequence_id = sequenceId;
        }

        const ntfyRes = await fetch('https://ntfy.sh/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(ntfyPayload),
        });

        if (!ntfyRes.ok) {
            const errText = await ntfyRes.text();
            return res.status(200).json({
                ok: false,
                error: errText.slice(0, 200) || `HTTP ${ntfyRes.status}`,
            });
        }

        return res.status(200).json({ ok: true, topic });
    } catch (err: any) {
        return res.status(200).json({ ok: false, error: err?.message || 'Erro interno ao enviar alerta.' });
    }
}
