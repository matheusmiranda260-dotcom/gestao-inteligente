import { supabase } from '../supabaseClient';

export type FinanceColumnType = 'saida' | 'entrada';

export type ExpenseCategoryId =
    | 'mercado'
    | 'padaria'
    | 'combustivel'
    | 'restaurante'
    | 'farmacia'
    | 'casa'
    | 'compras'
    | 'transporte'
    | 'lazer'
    | 'outros';

export const EXPENSE_CATEGORIES: Record<
    ExpenseCategoryId,
    { label: string; icon: string; color: string; barClass: string; badgeClass: string }
> = {
    mercado: { label: 'Mercado', icon: '🛒', color: '#10b981', barClass: 'bg-emerald-500', badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-200' },
    padaria: { label: 'Padaria / Café', icon: '🥖', color: '#f59e0b', barClass: 'bg-amber-500', badgeClass: 'bg-amber-100 text-amber-900 border-amber-200' },
    combustivel: { label: 'Combustível', icon: '⛽', color: '#ef4444', barClass: 'bg-rose-500', badgeClass: 'bg-rose-100 text-rose-900 border-rose-200' },
    restaurante: { label: 'Lanche / Rest.', icon: '🍔', color: '#f97316', barClass: 'bg-orange-500', badgeClass: 'bg-orange-100 text-orange-900 border-orange-200' },
    farmacia: { label: 'Farmácia / Saúde', icon: '💊', color: '#ec4899', barClass: 'bg-pink-500', badgeClass: 'bg-pink-100 text-pink-900 border-pink-200' },
    casa: { label: 'Casa / Contas', icon: '🏠', color: '#3b82f6', barClass: 'bg-blue-500', badgeClass: 'bg-blue-100 text-blue-900 border-blue-200' },
    compras: { label: 'Compras / Loja', icon: '🛍️', color: '#8b5cf6', barClass: 'bg-violet-500', badgeClass: 'bg-violet-100 text-violet-900 border-violet-200' },
    transporte: { label: 'Transporte / Auto', icon: '🚗', color: '#06b6d4', barClass: 'bg-cyan-500', badgeClass: 'bg-cyan-100 text-cyan-900 border-cyan-200' },
    lazer: { label: 'Lazer', icon: '🎉', color: '#eab308', barClass: 'bg-yellow-500', badgeClass: 'bg-yellow-100 text-yellow-900 border-yellow-200' },
    outros: { label: 'Outros', icon: '📦', color: '#64748b', barClass: 'bg-slate-500', badgeClass: 'bg-slate-100 text-slate-800 border-slate-200' },
};

export interface FinanceColumn {
    id: string;
    name: string;
    dueLabel?: string; // Ex: "Venc. dia 05", "Dia 20", "Mensal"
    type: FinanceColumnType;
    isCard?: boolean; // true para cartões de crédito (Santander, Mercado Pago, Nubank...)
    cardColor?: string; // cor do cartão visual
}

export interface ReceiptLineItem {
    name: string;
    qty?: number;
    price: number;
}

export interface CardPurchaseItem {
    id: string;
    monthKey: string;
    cardColId: string; // 's_santander', 's_mp', ou 'pix_debito'
    cardName: string;
    merchant: string; // Ex: "Supermercado Savegnago"
    category: ExpenseCategoryId;
    date: string; // YYYY-MM-DD
    total: number;
    installmentLabel?: string; // Ex: "1/3"
    addedToBill?: boolean; // true se o valor foi somado automaticamente na coluna do mês
    items: ReceiptLineItem[]; // Ex: [{name: "Pão Francês", price: 8.5}, {name: "Leite 1L", price: 5.99}]
    notes?: string;
    createdAt: string;
}

export interface FinanceExtraItem {
    id: string;
    monthKey: string;
    type: FinanceColumnType;
    description: string;
    amount: number;
    paid: boolean;
    date?: string;
    category?: ExpenseCategoryId;
}

export interface FinanceMonthRow {
    key: string;
    label: string;
    subLabel?: string;
    values: Record<string, number>;
    paid: Record<string, boolean>;
}

export interface PersonalFinanceStore {
    yearTitle: string;
    customPin?: string;
    columns: FinanceColumn[];
    months: FinanceMonthRow[];
    extras: FinanceExtraItem[];
    purchases?: CardPurchaseItem[];
    updatedAt: string;
}

export interface ScannedReceiptResult {
    merchant: string;
    date: string;
    total: number;
    category: ExpenseCategoryId;
    installments: number;
    items: ReceiptLineItem[];
    summary?: string;
}

const DB_ID = 'gestor_personal_finance_vault_v1';
const LOCAL_KEY = 'ita_gestor_personal_finance_vault_v1';

export const formatBRL = (val: number, hidden = false): string => {
    if (hidden) return 'R$ •••••';
    const num = Number.isFinite(val) ? val : 0;
    return num.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
};

export const getDefaultPersonalFinanceStore = (): PersonalFinanceStore => {
    const columns: FinanceColumn[] = [
        // SAÍDAS (CUSTOS DO MÊS)
        { id: 's_santander', name: 'Santander', dueLabel: 'Venc. dia 05', type: 'saida', isCard: true, cardColor: 'from-red-700 via-red-600 to-rose-800' },
        { id: 's_mp', name: 'Mercado Pago', dueLabel: 'Venc. dia 05', type: 'saida', isCard: true, cardColor: 'from-sky-600 via-blue-600 to-indigo-800' },
        { id: 's_agua', name: 'Água', dueLabel: 'Venc. dia 12', type: 'saida' },
        { id: 's_luz', name: 'Luz', dueLabel: 'Venc. dia 12', type: 'saida' },
        { id: 's_net', name: 'Net', dueLabel: 'Venc. dia 10', type: 'saida' },
        { id: 's_terreno', name: 'Terreno', dueLabel: 'Venc. dia 08', type: 'saida' },
        // ENTRADAS (RECEITAS)
        { id: 'e_bicos', name: 'Bicos', dueLabel: 'Extra', type: 'entrada' },
        { id: 'e_clt', name: 'Salário CLT', dueLabel: 'Dia 05', type: 'entrada' },
        { id: 'e_fora', name: 'Salário Fora', dueLabel: 'Dia 30', type: 'entrada' },
        { id: 'e_vale', name: 'Vale', dueLabel: 'Dia 20', type: 'entrada' },
        { id: 'e_daniel', name: 'Daniel', dueLabel: 'Dia 08', type: 'entrada' },
        { id: 'e_mariane', name: 'Mariane', dueLabel: 'Mensal', type: 'entrada' },
        { id: 'e_keila', name: 'Keila', dueLabel: 'Dia 20', type: 'entrada' },
    ];

    const months: FinanceMonthRow[] = [
        {
            key: 'm00_dez',
            label: 'DEZ',
            subLabel: 'Inicial',
            values: {
                s_santander: 4000.0, s_mp: 3450.02, s_agua: 150, s_luz: 300, s_net: 100, s_terreno: 850,
                e_bicos: 0, e_clt: 3400, e_fora: 3400, e_vale: 400, e_daniel: 1000, e_mariane: 820, e_keila: 535,
            },
            paid: {},
        },
        {
            key: 'm01_jan',
            label: 'JAN',
            values: {
                s_santander: 4618.46, s_mp: 1498.97, s_agua: 150, s_luz: 300, s_net: 100, s_terreno: 850,
                e_bicos: 0, e_clt: 3400, e_fora: 3400, e_vale: 400, e_daniel: 1000, e_mariane: 820, e_keila: 535,
            },
            paid: {},
        },
        {
            key: 'm02_fev',
            label: 'FEV',
            values: {
                s_santander: 3320.91, s_mp: 1498.97, s_agua: 150, s_luz: 300, s_net: 100, s_terreno: 850,
                e_bicos: 0, e_clt: 3400, e_fora: 3400, e_vale: 400, e_daniel: 1000, e_mariane: 820, e_keila: 535,
            },
            paid: {},
        },
        {
            key: 'm03_mar',
            label: 'MAR',
            values: {
                s_santander: 2814.96, s_mp: 1498.97, s_agua: 150, s_luz: 300, s_net: 100, s_terreno: 850,
                e_bicos: 0, e_clt: 3400, e_fora: 3400, e_vale: 400, e_daniel: 1000, e_mariane: 820, e_keila: 0,
            },
            paid: {},
        },
        {
            key: 'm04_abr',
            label: 'ABR',
            values: {
                s_santander: 2301.46, s_mp: 1498.97, s_agua: 150, s_luz: 300, s_net: 100, s_terreno: 850,
                e_bicos: 0, e_clt: 3400, e_fora: 3400, e_vale: 400, e_daniel: 500, e_mariane: 820, e_keila: 0,
            },
            paid: {},
        },
        {
            key: 'm05_mai',
            label: 'MAI',
            values: {
                s_santander: 2301.46, s_mp: 1498.97, s_agua: 150, s_luz: 300, s_net: 100, s_terreno: 850,
                e_bicos: 0, e_clt: 3400, e_fora: 3400, e_vale: 400, e_daniel: 0, e_mariane: 820, e_keila: 0,
            },
            paid: {},
        },
        {
            key: 'm06_jun',
            label: 'JUN',
            values: {
                s_santander: 2301.46, s_mp: 599.49, s_agua: 150, s_luz: 300, s_net: 100, s_terreno: 850,
                e_bicos: 0, e_clt: 3400, e_fora: 3400, e_vale: 400, e_daniel: 0, e_mariane: 820, e_keila: 0,
            },
            paid: {},
        },
        {
            key: 'm07_jul',
            label: 'JUL',
            values: {
                s_santander: 1851.72, s_mp: 564.06, s_agua: 150, s_luz: 300, s_net: 100, s_terreno: 850,
                e_bicos: 0, e_clt: 3400, e_fora: 3400, e_vale: 400, e_daniel: 0, e_mariane: 820, e_keila: 0,
            },
            paid: {},
        },
        {
            key: 'm08_ago',
            label: 'AGO',
            values: {
                s_santander: 1851.72, s_mp: 564.06, s_agua: 150, s_luz: 300, s_net: 100, s_terreno: 850,
                e_bicos: 0, e_clt: 3400, e_fora: 3400, e_vale: 400, e_daniel: 0, e_mariane: 214, e_keila: 0,
            },
            paid: {},
        },
        {
            key: 'm09_set',
            label: 'SET',
            values: {
                s_santander: 565.9, s_mp: 215.98, s_agua: 150, s_luz: 300, s_net: 100, s_terreno: 850,
                e_bicos: 0, e_clt: 3400, e_fora: 3400, e_vale: 400, e_daniel: 0, e_mariane: 0, e_keila: 0,
            },
            paid: {},
        },
        { key: 'm10_out', label: 'OUT', values: {}, paid: {} },
        { key: 'm11_nov', label: 'NOV', values: {}, paid: {} },
        { key: 'm12_dez', label: 'DEZ', subLabel: 'Final', values: {}, paid: {} },
    ];

    return {
        yearTitle: 'Controle Financeiro Anual — Entradas vs. Saídas',
        columns,
        months,
        extras: [],
        purchases: [],
        updatedAt: new Date().toISOString(),
    };
};

const normalizeStore = (raw: PersonalFinanceStore): PersonalFinanceStore => {
    const columns = (raw.columns || []).map((c) => {
        if (c.isCard === undefined && (c.id === 's_santander' || c.id === 's_mp')) {
            return {
                ...c,
                isCard: true,
                cardColor: c.id === 's_santander' ? 'from-red-700 via-red-600 to-rose-800' : 'from-sky-600 via-blue-600 to-indigo-800',
            };
        }
        return c;
    });
    return {
        ...raw,
        columns,
        extras: Array.isArray(raw.extras) ? raw.extras : [],
        purchases: Array.isArray(raw.purchases) ? raw.purchases : [],
    };
};

export const loadPersonalFinanceStore = async (): Promise<PersonalFinanceStore> => {
    try {
        const { data, error } = await supabase
            .from('pcp_shift_config')
            .select('work_days')
            .eq('id', DB_ID)
            .maybeSingle();

        if (!error && data?.work_days && Array.isArray(data.work_days.months) && Array.isArray(data.work_days.columns)) {
            const store = normalizeStore(data.work_days as PersonalFinanceStore);
            try {
                localStorage.setItem(LOCAL_KEY, JSON.stringify(store));
            } catch {}
            return store;
        }
    } catch {}

    try {
        const raw = localStorage.getItem(LOCAL_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed?.months && parsed?.columns) return normalizeStore(parsed as PersonalFinanceStore);
        }
    } catch {}

    return getDefaultPersonalFinanceStore();
};

export const savePersonalFinanceStore = async (store: PersonalFinanceStore): Promise<boolean> => {
    const payload: PersonalFinanceStore = { ...store, updatedAt: new Date().toISOString() };
    try {
        localStorage.setItem(LOCAL_KEY, JSON.stringify(payload));
    } catch {}

    try {
        const { error } = await supabase.from('pcp_shift_config').upsert(
            {
                id: DB_ID,
                work_start: String(payload.months.length),
                work_end: 'pfin_v2',
                lunch_start: '00:00',
                lunch_end: '00:00',
                work_days: payload,
                updated_at: payload.updatedAt,
            },
            { onConflict: 'id' }
        );
        return !error;
    } catch {
        return false;
    }
};

// Converte e comprime foto do cupom para base64 leve (envio rápido no celular para a IA)
const fileToCompressedBase64 = async (file: File): Promise<{ base64: string; mimeType: string }> => {
    try {
        const bitmap = await createImageBitmap(file);
        const maxSide = 1400;
        const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
        const w = Math.round(bitmap.width * scale);
        const h = Math.round(bitmap.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
            ctx.drawImage(bitmap, 0, 0, w, h);
            bitmap.close();
            const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
            return { base64: dataUrl.split(',')[1], mimeType: 'image/jpeg' };
        }
        bitmap.close();
    } catch {}

    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const res = String(reader.result || '');
            const idx = res.indexOf(',');
            resolve({ base64: idx >= 0 ? res.slice(idx + 1) : res, mimeType: file.type || 'image/jpeg' });
        };
        reader.onerror = () => reject(new Error('Erro ao ler imagem do cupom.'));
        reader.readAsDataURL(file);
    });
};

// Leitor Inteligente de Cupom / Nota Fiscal / Print de Compra com Gemini Vision
export const scanReceiptPhotoWithAI = async (file: File): Promise<ScannedReceiptResult> => {
    const apiKey = import.meta.env.VITE_GEMINI_API_KEY || '';
    if (!apiKey) {
        throw new Error('Chave Gemini (VITE_GEMINI_API_KEY) não configurada neste ambiente.');
    }

    const { base64, mimeType } = await fileToCompressedBase64(file);
    const today = new Date().toISOString().slice(0, 10);

    const prompt = `Você é um assistente financeiro brasileiro especialista em leitura de cupons fiscais, NFC-e, notas de mercado, comprovantes de cartão e prints de compra.
Analise a imagem enviada e extraia OS DADOS REAIS em JSON ESTRITO (sem markdown, sem \`\`\`json, apenas o objeto JSON puro):
{
  "merchant": "Nome do estabelecimento (ex: Supermercado Savegnago, Padaria Central, Posto Ipiranga)",
  "date": "YYYY-MM-DD (se não encontrar data, use ${today})",
  "total": 0.00,
  "category": "uma das opções exatas: mercado | padaria | combustivel | restaurante | farmacia | casa | compras | transporte | lazer | outros",
  "installments": 1,
  "items": [
    { "name": "Nome limpo do produto (ex: Pão Francês, Leite Integral 1L)", "qty": 1, "price": 0.00 }
  ],
  "summary": "Resumo curto em 1 frase do gasto"
}
Regras:
- Converta valores com vírgula (ex: 12,90) para número decimal com ponto (12.9).
- Se for um cupom de mercado/padaria, liste TODOS os itens legíveis com seus preços finais.
- Se não houver itens detalhados (ex: comprovante de maquininha), coloque 1 item com o nome do estabelecimento e o valor total.
- Identifique corretamente a categoria pelo tipo de loja/produtos (ex: pão/leite/arroz -> mercado ou padaria; gasolina/etanol -> combustivel; remédio -> farmacia).`;

    const models = ['gemini-2.5-flash', 'gemini-2.0-flash'];
    let rawText = '';
    let lastErr = '';

    for (const model of models) {
        try {
            const controller = new AbortController();
            const timer = window.setTimeout(() => controller.abort(), 35000);
            const resp = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        contents: [
                            {
                                parts: [
                                    { text: prompt },
                                    { inlineData: { mimeType, data: base64 } },
                                ],
                            },
                        ],
                        generationConfig: { temperature: 0.1 },
                    }),
                    signal: controller.signal,
                }
            );
            window.clearTimeout(timer);
            if (!resp.ok) {
                const errData = await resp.json().catch(() => ({}));
                lastErr = errData?.error?.message || `HTTP ${resp.status}`;
                continue;
            }
            const data = await resp.json();
            rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
            if (rawText) break;
        } catch (e: any) {
            lastErr = e?.message || 'Erro de conexão com a IA';
        }
    }

    if (!rawText) {
        throw new Error(`Não foi possível ler o cupom com a IA (${lastErr || 'sem resposta'}). Você pode preencher manualmente.`);
    }

    const cleaned = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    const jsonStr = firstBrace >= 0 && lastBrace > firstBrace ? cleaned.slice(firstBrace, lastBrace + 1) : cleaned;

    const parsed = JSON.parse(jsonStr);
    const validCat = (Object.keys(EXPENSE_CATEGORIES) as ExpenseCategoryId[]).includes(parsed.category)
        ? (parsed.category as ExpenseCategoryId)
        : 'outros';

    const items: ReceiptLineItem[] = Array.isArray(parsed.items)
        ? parsed.items
              .filter((it: any) => it && it.name)
              .map((it: any) => ({
                  name: String(it.name).trim(),
                  qty: Number(it.qty) > 0 ? Number(it.qty) : 1,
                  price: Math.round((Number(it.price) || 0) * 100) / 100,
              }))
        : [];

    const computedTotal =
        Number(parsed.total) > 0
            ? Math.round(Number(parsed.total) * 100) / 100
            : Math.round(items.reduce((s, it) => s + (it.price || 0), 0) * 100) / 100;

    return {
        merchant: String(parsed.merchant || 'Compra no Cartão').trim(),
        date: /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.date || '')) ? String(parsed.date) : today,
        total: computedTotal,
        category: validCat,
        installments: Math.max(1, Math.min(24, Math.round(Number(parsed.installments) || 1))),
        items,
        summary: parsed.summary ? String(parsed.summary) : undefined,
    };
};
