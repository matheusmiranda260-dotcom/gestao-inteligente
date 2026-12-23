import { supabase } from '../supabaseClient';

export type MotivationPillar = 'seguranca' | 'organizacao' | 'metas' | 'crescimento' | 'aviso';

export interface CustomMotivationMessage {
    id: string;
    pillar: MotivationPillar;
    badge: string;
    emoji: string;
    title: string;
    body: string;
    cta: string;
    celebrationText: string;
    active: boolean;
}

export interface NoticeReadReceipt {
    userId: string;
    employeeId?: string;
    username: string;
    readAt: string;
}

export interface DirectEmployeeNotice {
    id: string;
    title: string;
    body: string;
    emoji: string;
    cta: string;
    targetEmployeeId: string; // 'ALL' ou employee.id
    targetEmployeeName: string;
    actionPage?: 'peopleManagement' | 'none';
    showMode: 'once' | 'always';
    active: boolean;
    createdAt: string;
    createdBy: string;
    readBy: NoticeReadReceipt[];
}

export interface MotivationSystemConfig {
    enabled: boolean;
    showOnEveryAccess: boolean; // true = aparece toda vez que acessa; false = respeita intervalMinutes
    intervalMinutes: number;    // intervalo mínimo entre exibições (e repetição com tela aberta)
    oncePerDay: boolean;        // se true, mostra no máximo 1 frase rotativa por dia
    messages: CustomMotivationMessage[];
    directNotices: DirectEmployeeNotice[];
    updatedAt?: string;
}

export const PILLAR_STYLES: Record<
    MotivationPillar,
    { label: string; gradient: string; badgeCls: string; buttonCls: string; defaultEmoji: string }
> = {
    seguranca: {
        label: 'Segurança',
        gradient: 'from-emerald-900 via-teal-900 to-slate-900',
        badgeCls: 'bg-emerald-400/20 text-emerald-300 border-emerald-400/40',
        buttonCls: 'bg-emerald-500 hover:bg-emerald-400 text-slate-950',
        defaultEmoji: '🛡️',
    },
    organizacao: {
        label: 'Organização (5S)',
        gradient: 'from-sky-900 via-[#0F3F5C] to-slate-950',
        badgeCls: 'bg-sky-400/20 text-sky-300 border-sky-400/40',
        buttonCls: 'bg-sky-400 hover:bg-sky-300 text-slate-950',
        defaultEmoji: '🧹',
    },
    metas: {
        label: 'Metas & Foco',
        gradient: 'from-amber-900 via-orange-950 to-slate-950',
        badgeCls: 'bg-amber-400/20 text-amber-300 border-amber-400/40',
        buttonCls: 'bg-amber-400 hover:bg-amber-300 text-slate-950',
        defaultEmoji: '🎯',
    },
    crescimento: {
        label: 'Crescimento & Atitude',
        gradient: 'from-indigo-900 via-purple-950 to-slate-950',
        badgeCls: 'bg-indigo-400/20 text-indigo-200 border-indigo-400/40',
        buttonCls: 'bg-indigo-400 hover:bg-indigo-300 text-slate-950',
        defaultEmoji: '🚀',
    },
    aviso: {
        label: 'Aviso do Gestor',
        gradient: 'from-[#0F3F5C] via-blue-950 to-slate-950',
        badgeCls: 'bg-amber-400/25 text-amber-200 border-amber-400/50',
        buttonCls: 'bg-amber-400 hover:bg-amber-300 text-slate-950',
        defaultEmoji: '📢',
    },
};

export const DEFAULT_MOTIVATION_MESSAGES: CustomMotivationMessage[] = [
    {
        id: 'seg-1',
        pillar: 'seguranca',
        badge: 'Segurança em 1º Lugar',
        emoji: '🛡️',
        title: 'E como tá sua segurança hoje?',
        body: 'Está usando todos os EPIs certinho? Óculos, protetor, bota e luva não são detalhe — sua família te espera inteiro em casa!',
        cta: '✅ Tô de EPI e Seguro!',
        celebrationText: '🛡️ SEGURANÇA 100%!',
        active: true,
    },
    {
        id: 'seg-2',
        pillar: 'seguranca',
        badge: 'Atenção & Segurança',
        emoji: '⚠️',
        title: 'Pressa nunca compensa um acidente!',
        body: 'Antes de mexer na máquina, confira proteções e travas. Trabalho bem feito começa com segurança 100%.',
        cta: '👍 Combinado, Segurança 100%!',
        celebrationText: '🛡️ ZERO ACIDENTE!',
        active: true,
    },
    {
        id: 'seg-3',
        pillar: 'seguranca',
        badge: 'Cuidado Diário',
        emoji: '🦺',
        title: 'Tudo certo com seus EPIs agora?',
        body: 'Dê uma olhada rápida ao seu redor: piso limpo, proteção fechada e EPI no lugar. Disciplina salva vidas!',
        cta: '✅ Tudo Certo Aqui!',
        celebrationText: '🦺 EXEMPLO DE SEGURANÇA!',
        active: true,
    },
    {
        id: 'org-1',
        pillar: 'organizacao',
        badge: 'Organização & 5S',
        emoji: '🧹',
        title: 'E aí, como tá a organização hoje?',
        body: 'O Matheus preza muito por isso! Posto limpo, ferramentas no lugar e rolos organizados mostram o nível do profissional.',
        cta: '👍 Posto Organizado!',
        celebrationText: '✨ POSTO PADRÃO OURO!',
        active: true,
    },
    {
        id: 'org-2',
        pillar: 'organizacao',
        badge: 'Padrão Ita Aços',
        emoji: '✨',
        title: 'Seu setor é o seu cartão de visitas!',
        body: 'Se um auditor da ISO 9001 passar na sua máquina agora, ela passa de primeira? Mantenha tudo no padrão!',
        cta: '✅ No Padrão ISO!',
        celebrationText: '✨ NOTA 10 NA ISO 9001!',
        active: true,
    },
    {
        id: 'org-3',
        pillar: 'organizacao',
        badge: 'Disciplina no Posto',
        emoji: '📦',
        title: 'Entregue o posto melhor do que recebeu!',
        body: 'Sucata no lugar certo, chão limpo e apontamento em dia. Quem cuida do próprio posto se destaca na equipe.',
        cta: '👍 Pode Deixar Comigo!',
        celebrationText: '✨ CAPRICHO TOTAL!',
        active: true,
    },
    {
        id: 'meta-1',
        pillar: 'metas',
        badge: 'Foco na Meta',
        emoji: '🎯',
        title: 'E aí, vai bater a meta hoje?',
        body: 'Cada minuto sem parada desnecessária aproxima você do resultado. Bora acelerar com qualidade e fazer acontecer!',
        cta: '🔥 Bora Bater a Meta!',
        celebrationText: '🔥 RUMO À META!',
        active: true,
    },
    {
        id: 'meta-2',
        pillar: 'metas',
        badge: 'Ritmo de Produção',
        emoji: '⚡',
        title: 'Como tá o ritmo da máquina?',
        body: 'Troca de rolo ágil, pesagem na hora e zero desperdício. É assim que a gente constrói um turno campeão!',
        cta: '✅ Ritmo Forte!',
        celebrationText: '⚡ RITMO DE CAMPEÃO!',
        active: true,
    },
    {
        id: 'meta-3',
        pillar: 'metas',
        badge: 'Compromisso',
        emoji: '🏆',
        title: 'Foco total no turno de hoje!',
        body: 'Confira se todos os lotes estão pesados e apontados certinho. Resultado se conquista nos detalhes!',
        cta: '👍 Tô Focado!',
        celebrationText: '🏆 FOCO TOTAL!',
        active: true,
    },
    {
        id: 'cresc-1',
        pillar: 'crescimento',
        badge: 'Crescimento & Atitude',
        emoji: '🚀',
        title: 'Você quer crescer? Ganhar mais?',
        body: 'Depende exclusivamente de você! Quem tem disciplina, capricho e entrega resultado todos os dias sempre é visto e valorizado.',
        cta: '💪 Depende de Mim — OK!',
        celebrationText: '🚀 PRA CIMA, CAMPEÃO!',
        active: true,
    },
    {
        id: 'cresc-2',
        pillar: 'crescimento',
        badge: 'Mentalidade Campeã',
        emoji: '💡',
        title: 'Disciplina faz o que a vontade não faz!',
        body: 'Fazer bem feito mesmo quando ninguém está olhando é o que separa quem fica parado de quem cresce aqui dentro.',
        cta: '✅ Entendido, Pra Cima!',
        celebrationText: '🚀 ATITUDE DE VENCEDOR!',
        active: true,
    },
    {
        id: 'cresc-3',
        pillar: 'crescimento',
        badge: 'Valorização',
        emoji: '⭐',
        title: 'Seu futuro é construído no turno de hoje!',
        body: 'Atitude, pontualidade, organização e qualidade. Quem veste a camisa cresce junto com a empresa!',
        cta: '🚀 Vamos Pra Cima!',
        celebrationText: '⭐ VOCÊ FAZ A DIFERENÇA!',
        active: true,
    },
];

export const DEFAULT_MOTIVATION_CONFIG: MotivationSystemConfig = {
    enabled: true,
    showOnEveryAccess: true,
    intervalMinutes: 30,
    oncePerDay: false,
    messages: DEFAULT_MOTIVATION_MESSAGES,
    directNotices: [],
};

const REMOTE_RECORD_ID = 'motivation_messages_config_v1';
const LOCAL_STORAGE_KEY = 'ita_motivation_messages_config_v1';

const normalizeConfig = (raw: any): MotivationSystemConfig => {
    if (!raw || typeof raw !== 'object') return DEFAULT_MOTIVATION_CONFIG;
    return {
        enabled: raw.enabled !== undefined ? Boolean(raw.enabled) : true,
        showOnEveryAccess: raw.showOnEveryAccess !== undefined ? Boolean(raw.showOnEveryAccess) : true,
        intervalMinutes:
            typeof raw.intervalMinutes === 'number' && !isNaN(raw.intervalMinutes)
                ? Math.max(0, raw.intervalMinutes)
                : 30,
        oncePerDay: Boolean(raw.oncePerDay),
        messages:
            Array.isArray(raw.messages) && raw.messages.length > 0
                ? raw.messages
                : DEFAULT_MOTIVATION_MESSAGES,
        directNotices: Array.isArray(raw.directNotices) ? raw.directNotices : [],
        updatedAt: raw.updatedAt,
    };
};

export const loadMotivationConfig = async (): Promise<MotivationSystemConfig> => {
    try {
        const { data, error } = await supabase
            .from('pcp_shift_config')
            .select('work_days')
            .eq('id', REMOTE_RECORD_ID)
            .maybeSingle();

        if (!error && data?.work_days) {
            const cfg = normalizeConfig(data.work_days);
            try {
                localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(cfg));
            } catch {
                // ignore
            }
            return cfg;
        }
    } catch (e) {
        console.warn('[MotivationConfig] Falha ao carregar do Supabase, usando cache local:', e);
    }

    try {
        const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (cached) {
            return normalizeConfig(JSON.parse(cached));
        }
    } catch {
        // ignore
    }

    return DEFAULT_MOTIVATION_CONFIG;
};

export const saveMotivationConfig = async (
    config: MotivationSystemConfig
): Promise<MotivationSystemConfig> => {
    const next: MotivationSystemConfig = {
        ...config,
        updatedAt: new Date().toISOString(),
    };

    try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next));
    } catch {
        // ignore
    }

    try {
        const { error } = await supabase.from('pcp_shift_config').upsert({
            id: REMOTE_RECORD_ID,
            work_days: next,
            updated_at: next.updatedAt,
        });
        if (error) {
            console.error('[MotivationConfig] Erro ao salvar no Supabase:', error);
        }
    } catch (e) {
        console.error('[MotivationConfig] Erro de rede ao salvar no Supabase:', e);
    }

    return next;
};

export const markDirectNoticeRead = async (
    noticeId: string,
    reader: { userId: string; employeeId?: string; username: string }
): Promise<void> => {
    const cfg = await loadMotivationConfig();
    let changed = false;
    const updatedNotices = cfg.directNotices.map(n => {
        if (n.id !== noticeId) return n;
        const already = n.readBy.some(
            r =>
                (reader.employeeId && r.employeeId === reader.employeeId) ||
                r.userId === reader.userId ||
                r.username.toLowerCase() === reader.username.toLowerCase()
        );
        if (already) return n;
        changed = true;
        return {
            ...n,
            readBy: [
                ...n.readBy,
                {
                    userId: reader.userId,
                    employeeId: reader.employeeId,
                    username: reader.username,
                    readAt: new Date().toISOString(),
                },
            ],
        };
    });

    if (changed) {
        await saveMotivationConfig({ ...cfg, directNotices: updatedNotices });
    }
};
