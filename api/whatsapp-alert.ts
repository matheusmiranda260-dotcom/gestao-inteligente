// Vercel Serverless Function para envio gratuito de alertas WhatsApp via CallMeBot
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
        const message = String(body.message || '').trim();
        const isTest = Boolean(body.isTest);

        if (!message) {
            return res.status(400).json({ ok: false, error: 'Mensagem vazia.' });
        }

        let phone = String(body.phone || '').replace(/\D/g, '');
        let apikey = String(body.apikey || '').trim();

        // Se não vieram no body, busca a configuração salva no Supabase
        if (!phone || !apikey) {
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
                    phone = phone || String(row.work_start || '').replace(/\D/g, '');
                    apikey = apikey || String(row.work_end || '').trim();
                }
            }
        }

        if (!phone || !apikey) {
            return res.status(200).json({ ok: false, skipped: true, error: 'WhatsApp não configurado.' });
        }

        // Suporte a múltiplos números separados por vírgula (opcional futuro) ou único número
        const callmebotUrl = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(phone)}&text=${encodeURIComponent(message)}&apikey=${encodeURIComponent(apikey)}`;
        const cmRes = await fetch(callmebotUrl, { method: 'GET' });
        const cmText = await cmRes.text();

        const hasError = !cmRes.ok || cmText.toLowerCase().includes('apikey is invalid') || cmText.toLowerCase().includes('error');
        if (hasError) {
            return res.status(200).json({
                ok: false,
                error: cmText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200)
            });
        }

        return res.status(200).json({ ok: true, providerResponse: cmText.slice(0, 120) });
    } catch (err: any) {
        return res.status(200).json({ ok: false, error: err?.message || 'Erro interno ao enviar alerta.' });
    }
}
