import { supabase } from '../supabaseClient';

export type SgqCategory = string;

export interface SgqCategoryMeta {
    id: SgqCategory;
    shortLabel: string;
    fullTitle: string;
    description: string;
    badgeBg: string;
    badgeText: string;
    borderAccent: string;
    isCustom?: boolean;
}

export const SGQ_CATEGORY_COLOR_PRESETS = [
    { id: 'purple', label: 'Roxo', swatch: 'bg-purple-600', badgeBg: 'bg-purple-100', badgeText: 'text-purple-800', borderAccent: 'border-l-purple-600' },
    { id: 'teal', label: 'Teal', swatch: 'bg-teal-600', badgeBg: 'bg-teal-100', badgeText: 'text-teal-800', borderAccent: 'border-l-teal-600' },
    { id: 'rose', label: 'Rosa', swatch: 'bg-rose-600', badgeBg: 'bg-rose-100', badgeText: 'text-rose-800', borderAccent: 'border-l-rose-600' },
    { id: 'cyan', label: 'Ciano', swatch: 'bg-cyan-600', badgeBg: 'bg-cyan-100', badgeText: 'text-cyan-800', borderAccent: 'border-l-cyan-600' },
    { id: 'blue', label: 'Azul', swatch: 'bg-blue-600', badgeBg: 'bg-blue-100', badgeText: 'text-blue-800', borderAccent: 'border-l-blue-600' },
    { id: 'emerald', label: 'Verde', swatch: 'bg-emerald-600', badgeBg: 'bg-emerald-100', badgeText: 'text-emerald-800', borderAccent: 'border-l-emerald-600' },
    { id: 'amber', label: 'Âmbar', swatch: 'bg-amber-600', badgeBg: 'bg-amber-100', badgeText: 'text-amber-800', borderAccent: 'border-l-amber-600' },
];

export const SGQ_CATEGORIES: SgqCategoryMeta[] = [
    {
        id: 'PSGQ',
        shortLabel: 'PSGQ',
        fullTitle: 'PSGQ — Procedimento Sistema de Gestão da Qualidade',
        description: 'Procedimentos gerais do SGQ (ISO 9001)',
        badgeBg: 'bg-blue-100',
        badgeText: 'text-blue-800',
        borderAccent: 'border-l-blue-600',
    },
    {
        id: 'ISGQ',
        shortLabel: 'ISGQ',
        fullTitle: 'ISGQ — Instrução Sistema de Gestão da Qualidade',
        description: 'Instruções de trabalho e recebimento',
        badgeBg: 'bg-emerald-100',
        badgeText: 'text-emerald-800',
        borderAccent: 'border-l-emerald-600',
    },
    {
        id: 'DSGQ',
        shortLabel: 'DSGQ',
        fullTitle: 'DSGQ — Documentos do Sistema de Gestão da Qualidade',
        description: 'Registros, políticas, planos, fichas e listas mestras',
        badgeBg: 'bg-indigo-100',
        badgeText: 'text-indigo-800',
        borderAccent: 'border-l-indigo-600',
    },
    {
        id: 'MTO',
        shortLabel: 'MTO',
        fullTitle: 'MTO — Manual Técnico Operacional',
        description: 'Manuais de equipamentos, segurança, laboratório e controle',
        badgeBg: 'bg-amber-100',
        badgeText: 'text-amber-800',
        borderAccent: 'border-l-amber-600',
    },
];

export interface SgqAttachment {
    id: string;
    name: string;
    storagePath?: string;
    url?: string;
    size?: number;
    fileType?: string;
    uploadedAt: string;
    uploadedBy?: string;
}

export interface SgqDocumentItem {
    id: string;
    category: SgqCategory;
    number: number;
    code: string;
    title: string;
    revision: string;
    updatedAt: string; // YYYY-MM-DD or ''
    notes?: string;
    alertActive?: boolean; // Alerta de pendência / ajuste necessário neste item
    highlight?: boolean;
    attachments: SgqAttachment[];
}

const STORAGE_BUCKET = 'kb-files';
const REMOTE_RECORD_ID = 'sgq_iso9001_docs_v1';
const LOCAL_STORAGE_KEY = 'ita_sgq_iso9001_v1';
const REMOTE_CATEGORIES_ID = 'sgq_iso9001_categories_v1';
const LOCAL_CATEGORIES_KEY = 'ita_sgq_iso9001_categories_v1';

const mergeWithDefaultCategories = (custom: SgqCategoryMeta[]): SgqCategoryMeta[] => {
    const defaultIds = new Set(SGQ_CATEGORIES.map(c => c.id));
    const filteredCustom = custom
        .filter(c => c && c.id && !defaultIds.has(c.id))
        .map(c => ({ ...c, isCustom: true }));
    return [...SGQ_CATEGORIES, ...filteredCustom];
};

export const loadSgqCategories = async (): Promise<SgqCategoryMeta[]> => {
    try {
        const { data, error } = await supabase
            .from('pcp_shift_config')
            .select('work_days')
            .eq('id', REMOTE_CATEGORIES_ID)
            .maybeSingle();

        if (!error && data?.work_days && Array.isArray(data.work_days.categories)) {
            const merged = mergeWithDefaultCategories(data.work_days.categories as SgqCategoryMeta[]);
            try {
                localStorage.setItem(LOCAL_CATEGORIES_KEY, JSON.stringify(merged));
            } catch {}
            return merged;
        }
    } catch (e) {
        console.warn('[SGQ] Falha ao carregar categorias do Supabase:', e);
    }

    try {
        const cached = localStorage.getItem(LOCAL_CATEGORIES_KEY);
        if (cached) {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed)) return mergeWithDefaultCategories(parsed as SgqCategoryMeta[]);
        }
    } catch {}

    return [...SGQ_CATEGORIES];
};

export const saveSgqCategories = async (categories: SgqCategoryMeta[]): Promise<void> => {
    const merged = mergeWithDefaultCategories(categories);
    try {
        localStorage.setItem(LOCAL_CATEGORIES_KEY, JSON.stringify(merged));
    } catch {}

    try {
        const { error } = await supabase
            .from('pcp_shift_config')
            .upsert({
                id: REMOTE_CATEGORIES_ID,
                work_days: {
                    categories: merged,
                    updatedAt: new Date().toISOString(),
                },
                updated_at: new Date().toISOString(),
            });
        if (error) {
            console.error('[SGQ] Erro ao salvar categorias no Supabase:', error);
        }
    } catch (e) {
        console.error('[SGQ] Erro de rede ao salvar categorias:', e);
    }
};

export const formatSgqCode = (category: SgqCategory, num: number): string => {
    return `${category} ${String(num).padStart(3, '0')}`;
};

export const getSgqFileUrl = (att: SgqAttachment): string => {
    if (att.storagePath) {
        const { data } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(att.storagePath);
        return data.publicUrl;
    }
    return att.url || '';
};

export const DEFAULT_SGQ_DOCUMENTS: SgqDocumentItem[] = [
    // PSGQ - Procedimento Sistema de Gestão da Qualidade
    {
        id: 'psgq-1',
        category: 'PSGQ',
        number: 1,
        code: 'PSGQ 001',
        title: 'AQUISIÇÃO',
        revision: '',
        updatedAt: '',
        attachments: [],
    },
    {
        id: 'psgq-2',
        category: 'PSGQ',
        number: 2,
        code: 'PSGQ 002',
        title: 'TRATAMENTO DE RECLAMAÇÃO DE CLIENTES',
        revision: '00',
        updatedAt: '2026-04-15',
        attachments: [
            {
                id: 'att-psgq-2-1',
                name: 'PSGQ 002 - Tratamento de Reclamação de Cliente (Rev. 00).doc',
                storagePath: 'sgq/PSGQ_002_TRATAMENTO_RECLAMACAO_DE_CLIENTE_REV00_15_04_26.doc',
                size: 192000,
                fileType: 'application/msword',
                uploadedAt: '2026-04-15T12:00:00.000Z',
                uploadedBy: 'Sistema',
            },
        ],
    },
    {
        id: 'psgq-3',
        category: 'PSGQ',
        number: 3,
        code: 'PSGQ 003',
        title: 'AUDITORIA INTERNA',
        revision: '',
        updatedAt: '',
        attachments: [],
    },
    {
        id: 'psgq-4',
        category: 'PSGQ',
        number: 4,
        code: 'PSGQ 004',
        title: 'PESQUISA SATISFAÇÃO',
        revision: '',
        updatedAt: '',
        attachments: [],
    },

    // ISGQ - Instrução Sistema de Gestão da Qualidade
    {
        id: 'isgq-1',
        category: 'ISGQ',
        number: 1,
        code: 'ISGQ 001',
        title: 'RECEBIMENTO DE MATÉRIA PRIMA',
        revision: '',
        updatedAt: '',
        attachments: [],
    },

    // DSGQ - Documentos do Sistema de Gestão da Qualidade
    {
        id: 'dsgq-1',
        category: 'DSGQ',
        number: 1,
        code: 'DSGQ 001',
        title: 'PLANEJAMENTO ESTRATÉGICO',
        revision: '',
        updatedAt: '',
        attachments: [],
    },
    {
        id: 'dsgq-2',
        category: 'DSGQ',
        number: 2,
        code: 'DSGQ 002',
        title: 'CONTEXTO DA ORGANIZAÇÃO',
        revision: '',
        updatedAt: '',
        attachments: [],
    },
    {
        id: 'dsgq-3',
        category: 'DSGQ',
        number: 3,
        code: 'DSGQ 003',
        title: 'ORGANOGRAMA SETORIAL',
        revision: '',
        updatedAt: '',
        attachments: [],
    },
    {
        id: 'dsgq-4',
        category: 'DSGQ',
        number: 4,
        code: 'DSGQ 004',
        title: 'LISTA MESTRA',
        revision: '',
        updatedAt: '',
        attachments: [],
    },
    {
        id: 'dsgq-5',
        category: 'DSGQ',
        number: 5,
        code: 'DSGQ 005',
        title: 'POLÍTICA DA QUALIDADE',
        revision: '',
        updatedAt: '',
        attachments: [],
    },
    {
        id: 'dsgq-6',
        category: 'DSGQ',
        number: 6,
        code: 'DSGQ 006',
        title: 'POLÍTICA DE TRATAMENTO DE RECLAMAÇÃO',
        revision: '',
        updatedAt: '',
        attachments: [],
    },
    {
        id: 'dsgq-7',
        category: 'DSGQ',
        number: 7,
        code: 'DSGQ 007',
        title: 'PLANILHA SETORIAL X FUNÇÕES',
        revision: '',
        updatedAt: '',
        attachments: [],
    },
    {
        id: 'dsgq-8',
        category: 'DSGQ',
        number: 8,
        code: 'DSGQ 008',
        title: 'FICHA INDIVIDUAL',
        revision: '01',
        updatedAt: '2026-12-08',
        attachments: [
            {
                id: 'att-dsgq-8-1',
                name: '01 - Diretor Marco Antonio Klettinger.docx',
                storagePath: 'sgq/DSGQ_008_01_Diretor_Marco_Antonio_Klettinger.docx',
                size: 49718,
                fileType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                uploadedAt: '2026-12-08T12:00:00.000Z',
                uploadedBy: 'Sistema',
            },
            {
                id: 'att-dsgq-8-2',
                name: '02 - Gerente Industrial Adilson Vaz.docx',
                storagePath: 'sgq/DSGQ_008_02_Gerente_Industrial_Adilson_Vaz.docx',
                size: 49481,
                fileType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                uploadedAt: '2026-12-08T12:00:00.000Z',
                uploadedBy: 'Sistema',
            },
            {
                id: 'att-dsgq-8-3',
                name: '03 - Gerente RH Cristiane Galvão.docx',
                storagePath: 'sgq/DSGQ_008_03_Gerente_RH_Cristiane_Galvao.docx',
                size: 49449,
                fileType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                uploadedAt: '2026-12-08T12:00:00.000Z',
                uploadedBy: 'Sistema',
            },
        ],
    },
    {
        id: 'dsgq-9',
        category: 'DSGQ',
        number: 9,
        code: 'DSGQ 009',
        title: 'PLANO DE TREINAMENTO 2026',
        revision: '01',
        updatedAt: '2026-01-09',
        attachments: [
            {
                id: 'att-dsgq-9-1',
                name: 'DSGQ 009 - Plano de Treinamento 2025 (Atualizado 08/12/25).xls',
                storagePath: 'sgq/DSGQ_009_PLANO_DE_TREINAMENTO_2025_ATUALIZADO_08_12_25.xls',
                size: 37376,
                fileType: 'application/vnd.ms-excel',
                uploadedAt: '2025-12-08T12:00:00.000Z',
                uploadedBy: 'Sistema',
            },
            {
                id: 'att-dsgq-9-2',
                name: 'DSGQ 009 - Plano de Treinamento 2026 (Rev. 01 - 09/01/26).xls',
                storagePath: 'sgq/DSGQ_009_PLANO_DE_TREINAMENTO_2026_REV01_09_01_26.xls',
                size: 37376,
                fileType: 'application/vnd.ms-excel',
                uploadedAt: '2026-01-09T12:00:00.000Z',
                uploadedBy: 'Sistema',
            },
        ],
    },
    {
        id: 'dsgq-10',
        category: 'DSGQ',
        number: 10,
        code: 'DSGQ 010',
        title: 'APROVAÇÃO FORNECEDOR ESPECIAL',
        revision: '',
        updatedAt: '',
        attachments: [],
    },
    {
        id: 'dsgq-11',
        category: 'DSGQ',
        number: 11,
        code: 'DSGQ 011',
        title: 'TABELA INSTRUMENTO DE MEDIÇÃO',
        revision: '',
        updatedAt: '',
        attachments: [],
    },
    {
        id: 'dsgq-12',
        category: 'DSGQ',
        number: 12,
        code: 'DSGQ 012',
        title: 'RELATÓRIO DE NÃO CONFORMIDADE',
        revision: '',
        updatedAt: '',
        attachments: [],
    },
    {
        id: 'dsgq-13',
        category: 'DSGQ',
        number: 13,
        code: 'DSGQ 013',
        title: 'ANÁLISE CRÍTICA',
        revision: '',
        updatedAt: '',
        attachments: [],
    },
    {
        id: 'dsgq-14',
        category: 'DSGQ',
        number: 14,
        code: 'DSGQ 014',
        title: 'RELATÓRIO DE AUDITORIA INTERNA',
        revision: '',
        updatedAt: '',
        attachments: [],
    },
    {
        id: 'dsgq-15',
        category: 'DSGQ',
        number: 15,
        code: 'DSGQ 015',
        title: 'RELATÓRIO DE RECLAMAÇÃO DE CLIENTES',
        revision: '',
        updatedAt: '',
        attachments: [],
    },
    {
        id: 'dsgq-16',
        category: 'DSGQ',
        number: 16,
        code: 'DSGQ 016',
        title: 'ANÁLISE CRÍTICA DO RRC',
        revision: '',
        updatedAt: '',
        attachments: [],
    },
    {
        id: 'dsgq-17',
        category: 'DSGQ',
        number: 17,
        code: 'DSGQ 017',
        title: 'RASTREABILIDADE',
        revision: '',
        updatedAt: '',
        attachments: [],
    },
    {
        id: 'dsgq-18',
        category: 'DSGQ',
        number: 18,
        code: 'DSGQ 018',
        title: '???',
        revision: '',
        updatedAt: '',
        notes: 'Item pendente de definição — clique em Editar para renomear ou Excluir.',
        highlight: true,
        attachments: [],
    },
    {
        id: 'dsgq-19',
        category: 'DSGQ',
        number: 19,
        code: 'DSGQ 019',
        title: 'LISTA DE FORNECEDOR APROVADO',
        revision: '01',
        updatedAt: '2026-12-07',
        attachments: [
            {
                id: 'att-dsgq-19-1',
                name: 'DSGQ 019 - Lista de Fornecedor Aprovado (Rev. 01).doc',
                storagePath: 'sgq/DSGQ_019_LISTA_DE_FORNECEDOR_APROVADO_REV01_07_12_26.doc',
                size: 30208,
                fileType: 'application/msword',
                uploadedAt: '2026-12-07T12:00:00.000Z',
                uploadedBy: 'Sistema',
            },
        ],
    },
    {
        id: 'dsgq-20',
        category: 'DSGQ',
        number: 20,
        code: 'DSGQ 020',
        title: 'CRONOGRAMA DE AUDITORIAS',
        revision: '',
        updatedAt: '',
        attachments: [],
    },
    {
        id: 'dsgq-21',
        category: 'DSGQ',
        number: 21,
        code: 'DSGQ 021',
        title: 'PLANEJAMENTO MUDANÇAS',
        revision: '',
        updatedAt: '',
        attachments: [],
    },
    {
        id: 'dsgq-22',
        category: 'DSGQ',
        number: 22,
        code: 'DSGQ 022',
        title: 'TABELA DE MASSA',
        revision: '00',
        updatedAt: '2026-01-05',
        attachments: [
            {
                id: 'att-dsgq-22-1',
                name: 'DSGQ 022 - Tabela de Massa Fio de Aço (Rev. 00).docx',
                storagePath: 'sgq/DSGQ_022_TABELA_DE_MASSA_FIO_DE_ACO_REV00_05_01_26.docx',
                size: 21422,
                fileType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                uploadedAt: '2026-01-05T12:00:00.000Z',
                uploadedBy: 'Sistema',
            },
        ],
    },

    // MTO - Manual Técnico Operacional
    {
        id: 'mto-1',
        category: 'MTO',
        number: 1,
        code: 'MTO 001',
        title: 'MANUAL TREFILADORA DHALMAR',
        revision: '',
        updatedAt: '',
        attachments: [],
    },
    {
        id: 'mto-2',
        category: 'MTO',
        number: 2,
        code: 'MTO 002',
        title: 'MANUAL OPERACIONAL TREFILADORA DHALMAR',
        revision: '00',
        updatedAt: '2025-08-28',
        attachments: [
            {
                id: 'att-mto-2-1',
                name: 'MTO 002 - Manual Técnico Operacional de Segurança.docx',
                storagePath: 'sgq/MTO_002_Manual_tecnico_operacional_de_seguranca.docx',
                size: 8756910,
                fileType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                uploadedAt: '2025-08-28T12:00:00.000Z',
                uploadedBy: 'Sistema',
            },
        ],
    },
    {
        id: 'mto-3',
        category: 'MTO',
        number: 3,
        code: 'MTO 003',
        title: 'MANUAL DO LABORATÓRIO DE AUTO CONTROLE',
        revision: '00',
        updatedAt: '2026-01-23',
        attachments: [
            {
                id: 'att-mto-3-1',
                name: 'MTO 003 - Manual Operacional Auto Controle Laboratório (Rev. 00).doc',
                storagePath: 'sgq/MTO_003_MANUAL_OPERACIONAL_AUTO_CONTROLE_LABORATORIO_REV00_23_01_26.doc',
                size: 3726848,
                fileType: 'application/msword',
                uploadedAt: '2026-01-23T12:00:00.000Z',
                uploadedBy: 'Sistema',
            },
        ],
    },
    {
        id: 'mto-4',
        category: 'MTO',
        number: 4,
        code: 'MTO 004',
        title: 'MÁQUINA DE ENSAIO DRAKO',
        revision: '00',
        updatedAt: '2026-02-17',
        attachments: [
            {
                id: 'att-mto-4-1',
                name: 'MTO 004 - Ensaios de Tração Drako (17/02/26).docx',
                storagePath: 'sgq/MTO_004_ENSAIOS_DE_TRACAO_DRAKO_17_02_26.docx',
                size: 724924,
                fileType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                uploadedAt: '2026-02-17T12:00:00.000Z',
                uploadedBy: 'Sistema',
            },
        ],
    },
    {
        id: 'mto-5',
        category: 'MTO',
        number: 5,
        code: 'MTO 005',
        title: 'CONTROLE ESTATÍSTICO NÍVEL QCP',
        revision: '00',
        updatedAt: '2026-01-26',
        attachments: [
            {
                id: 'att-mto-5-1',
                name: 'MTO 005 - Controle Qualidade a Longo Prazo (Rev. 00).docx',
                storagePath: 'sgq/MTO_005_CONTROLE_QUALIDADE_A_LONGO_PRAZO_REV00_26_01_26.docx',
                size: 27730,
                fileType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                uploadedAt: '2026-01-26T12:00:00.000Z',
                uploadedBy: 'Sistema',
            },
        ],
    },
];

export const loadSgqDocuments = async (): Promise<SgqDocumentItem[]> => {
    try {
        const { data, error } = await supabase
            .from('pcp_shift_config')
            .select('work_days')
            .eq('id', REMOTE_RECORD_ID)
            .maybeSingle();

        if (!error && data?.work_days && Array.isArray(data.work_days.items)) {
            const items = data.work_days.items as SgqDocumentItem[];
            try {
                localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(items));
            } catch {
                // ignore storage quota errors
            }
            return items;
        }
    } catch (e) {
        console.warn('[SGQ] Falha ao carregar do Supabase, tentando cache local:', e);
    }

    try {
        const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (cached) {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed) && parsed.length > 0) {
                return parsed as SgqDocumentItem[];
            }
        }
    } catch {
        // ignore parse errors
    }

    // Seed initial master list and persist
    const initial = DEFAULT_SGQ_DOCUMENTS.map(d => ({ ...d, attachments: [...d.attachments] }));
    await saveSgqDocuments(initial);
    return initial;
};

export const saveSgqDocuments = async (items: SgqDocumentItem[]): Promise<void> => {
    try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(items));
    } catch {
        // ignore
    }

    try {
        const { error } = await supabase
            .from('pcp_shift_config')
            .upsert({
                id: REMOTE_RECORD_ID,
                work_days: {
                    items,
                    updatedAt: new Date().toISOString(),
                },
                updated_at: new Date().toISOString(),
            });
        if (error) {
            console.error('[SGQ] Erro ao salvar no Supabase:', error);
        }
    } catch (e) {
        console.error('[SGQ] Erro de rede ao salvar no Supabase:', e);
    }
};

export const uploadSgqAttachment = async (
    docCode: string,
    file: File,
    uploadedBy?: string
): Promise<SgqAttachment> => {
    const safeCode = docCode.replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `sgq/${safeCode}_${Date.now()}_${safeName}`;

    const { error } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(storagePath, file, { upsert: true });

    if (error) {
        throw new Error(`Falha ao enviar arquivo: ${error.message}`);
    }

    return {
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        storagePath,
        size: file.size,
        fileType: file.type,
        uploadedAt: new Date().toISOString(),
        uploadedBy: uploadedBy || 'Usuário',
    };
};

export const deleteSgqStorageFile = async (storagePath?: string): Promise<void> => {
    if (!storagePath) return;
    try {
        await supabase.storage.from(STORAGE_BUCKET).remove([storagePath]);
    } catch (e) {
        console.warn('[SGQ] Não foi possível remover arquivo do storage:', e);
    }
};

export const formatFileSize = (bytes?: number): string => {
    if (!bytes || bytes <= 0) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export const formatDateBR = (iso?: string): string => {
    if (!iso) return '—';
    const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return iso;
    return `${match[3]}/${match[2]}/${match[1]}`;
};
