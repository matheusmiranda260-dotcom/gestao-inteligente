import { supabase, directSupabaseUrl, supabaseUrl, supabaseAnonKey } from '../supabaseClient';

export type K7UnitStatus = 'na_maquina' | 'setup_pronto' | 'em_limpeza' | 'guardado';

export interface K7CassetteUnit {
    id: string; // 'K7-01' .. 'K7-06'
    name: string;
    status: K7UnitStatus;
    /** Posição na Trefila 1 (1, 2, 3 ou 4) quando status === 'na_maquina' */
    machinePosition?: 1 | 2 | 3 | 4 | null;
    /** Bitola montada atualmente neste cassete (ex: '5,50 → 4,80 mm') */
    currentBitola?: string;
    notes?: string;
    updatedAt: string;
    updatedBy?: string;
}

export type K7MeshGroupId =
    | 'flanges'
    | 'garfos'
    | 'pinos_refrig'
    | 'eixo_porca'
    | 'pinos_14_25'
    | 'base'
    | 'redutores'
    | 'mangueiras'
    | 'conexoes_bicos'
    | 'rolamentos_axk'
    | 'aneis'
    | 'rolamentos_rolo'
    | 'outro';

export type K7PartCategory = 'estrutural' | 'laminacao' | 'rolamento' | 'hidraulica_lubrif';

export interface K7PartMedia {
    id: string;
    type: 'image' | 'video';
    name: string;
    url: string;
    storagePath?: string;
    caption?: string;
    uploadedAt: string;
    uploadedBy?: string;
}

export interface K7PartItem {
    id: string;
    manualItem?: number; // Item 1..20 da Tabela 6.2 MCL Masiero + 21/22 rolos/mancais
    meshGroup: K7MeshGroupId;
    category?: K7PartCategory;
    code: string;
    name: string;
    dimensions: string;
    mountLocation?: string; // Onde encaixa no cassete (ex: face externa da flange lateral)
    fasteners?: string; // Parafusos, roscas, travas (ex: 6x Allen M10x35)
    detailedSpecs?: string; // Medidas detalhadas (Ø ext, Ø int, comp., passo rosca, material)
    media?: K7PartMedia[]; // Fotos e vídeos reais da peça
    qtyPerCassette: number;
    qtyInMachine: number;
    qtyCleaning: number;
    qtyStored: number;
    minStock: number;
    notes?: string;
    photoUrl?: string;
    updatedAt: string;
}

export interface K7ControlStore {
    schemaVersion?: number;
    cassettes: K7CassetteUnit[];
    parts: K7PartItem[];
    updatedAt: string;
}

export const ASIC_M_SPECS = {
    model: 'Cassete de Laminação ASIC-M',
    manufacturer: 'MCL – Masiero Comércio de Produtos Metalúrgicos (Piracicaba/SP) • Sistema Atomat',
    length: '552 mm',
    width: '400 mm',
    height: '341 mm',
    totalWeight: '220 kg (sem mancais e sem rolos)',
    baseCenterHeight: '150 mm (furação base 460 × 330 mm • R11 • 4 parafusos M20)',
    liftingBolt: 'Olhal de içamento rosca M12 (ponte rolante / dispositivo em C)',
    bearingType: 'Ø82 × Ø25 × 15* mm (mancal do rolo)',
    ringType: 'Ø125 × Ø82 × 15* mm (anel de laminação metal duro)',
    ringThicknessNote: '*Espessura padrão 15 mm para bitolas até 8 mm; acima de 8 mm usar rolos e suportes de 20 mm.',
    modulesArchitecture: '2 módulos laterais (esquerdo + direito), 3 conjuntos de rolos a 120° por módulo = 6 rolos/garfos por cassete.',
    coolingFlow: '450 litros/hora • Pressão: 5 a 6 BAR',
    maxTemp: '100 °C máx. nos mancais e rolos de metal duro',
    lubrication: 'Manual • 6 bicos de engraxar 1/8 BSP (3 por lateral) • Graxa Millenium 505 – Condat • 1 a 2g por rolamento a cada 4h',
    adjustment: 'Sentido horário fecha os rolos simultaneamente • 1 volta na chave catraca = ~0,10 mm no diâmetro do arame',
};

const DB_ID = 'trefila_k7_atomat_v1';
const LOCAL_KEY = 'ita_trefila_k7_atomat_v2';
const STORAGE_BUCKET = 'kb-files';
const CURRENT_SCHEMA_VERSION = 2;

// Comprime fotos pesadas de celular (> 1,2 MB) para ~300-500 KB mantendo ótima nitidez
const compressImageIfNeeded = async (file: File): Promise<File> => {
    if (!file.type.startsWith('image/') || file.size <= 1.2 * 1024 * 1024) return file;
    try {
        const bitmap = await createImageBitmap(file);
        const maxSide = 1600;
        const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
        const w = Math.round(bitmap.width * scale);
        const h = Math.round(bitmap.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return file;
        ctx.drawImage(bitmap, 0, 0, w, h);
        bitmap.close();
        const blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.84)
        );
        if (!blob || blob.size >= file.size) return file;
        const baseName = file.name.replace(/\.[^.]+$/, '');
        return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
    } catch {
        return file;
    }
};

// Upload via XMLHttpRequest com progresso real (%) e detector de travamento (firewall FortiGate)
const uploadWithXhr = (
    baseUrl: string,
    storagePath: string,
    file: File,
    onProgress?: (pct: number) => void,
    stallTimeoutMs = 12000
): Promise<void> => {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        const url = `${baseUrl}/storage/v1/object/${STORAGE_BUCKET}/${storagePath}`;
        let settled = false;
        let lastLoaded = 0;

        let stallTimer = window.setTimeout(() => {
            if (!settled) {
                settled = true;
                xhr.abort();
                reject(new Error('TIMEOUT_FIREWALL'));
            }
        }, stallTimeoutMs);

        const resetStallTimer = () => {
            window.clearTimeout(stallTimer);
            stallTimer = window.setTimeout(() => {
                if (!settled) {
                    settled = true;
                    xhr.abort();
                    reject(new Error('TIMEOUT_FIREWALL'));
                }
            }, 25000);
        };

        xhr.upload.onprogress = (ev) => {
            if (ev.loaded > lastLoaded) {
                lastLoaded = ev.loaded;
                resetStallTimer();
            }
            if (ev.lengthComputable && ev.total > 0 && onProgress) {
                onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
            }
        };

        xhr.onload = () => {
            window.clearTimeout(stallTimer);
            if (settled) return;
            settled = true;
            if (xhr.status >= 200 && xhr.status < 300) {
                if (onProgress) onProgress(100);
                resolve();
            } else {
                reject(new Error(`HTTP_${xhr.status}: ${xhr.responseText || xhr.statusText}`));
            }
        };

        xhr.onerror = () => {
            window.clearTimeout(stallTimer);
            if (settled) return;
            settled = true;
            reject(new Error('NETWORK_ERROR'));
        };

        xhr.open('POST', url, true);
        xhr.setRequestHeader('apikey', supabaseAnonKey);
        xhr.setRequestHeader('Authorization', `Bearer ${supabaseAnonKey}`);
        xhr.setRequestHeader('x-upsert', 'true');
        xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
        xhr.send(file);
    });
};

export const uploadK7PartMedia = async (
    partId: string,
    file: File,
    uploadedBy: string,
    caption?: string,
    onProgress?: (pct: number, sizeMb: string) => void
): Promise<K7PartMedia> => {
    const isVideo = file.type.startsWith('video/') || /\.(mp4|mov|webm|m4v|avi)$/i.test(file.name);
    const preparedFile = isVideo ? file : await compressImageIfNeeded(file);
    const sizeMb = (preparedFile.size / (1024 * 1024)).toFixed(1);
    const safeName = preparedFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `trefila-k7-media/${partId}/${Date.now()}_${safeName}`;

    // Proxy da Vercel aceita até ~4,0 MB. Arquivos maiores (vídeos) precisam subir direto no Supabase.
    const isLarge = preparedFile.size > 4.0 * 1024 * 1024;
    if (onProgress) onProgress(1, sizeMb);

    try {
        if (isLarge) {
            await uploadWithXhr(directSupabaseUrl, storagePath, preparedFile, (p) => onProgress?.(p, sizeMb), 10000);
        } else {
            // Arquivos <= 4 MB sobem pelo proxy (funciona inclusive na Wi-Fi da fábrica!)
            try {
                await uploadWithXhr(supabaseUrl, storagePath, preparedFile, (p) => onProgress?.(p, sizeMb), 15000);
            } catch {
                await uploadWithXhr(directSupabaseUrl, storagePath, preparedFile, (p) => onProgress?.(p, sizeMb), 10000);
            }
        }
    } catch (err: any) {
        const msg = String(err?.message || err || '');
        if (isLarge && /TIMEOUT_FIREWALL|NETWORK_ERROR|HTTP_413/i.test(msg)) {
            throw new Error(
                `Vídeo de ${sizeMb} MB: na Wi-Fi da fábrica o firewall bloqueia vídeos acima de 4 MB. Desligue o Wi-Fi do celular (use 4G/5G) para enviar vídeos grandes!`
            );
        }
        throw new Error(msg || 'Erro ao enviar arquivo.');
    }

    const { data } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(storagePath);
    return {
        id: `k7m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: isVideo ? 'video' : 'image',
        name: preparedFile.name,
        url: data.publicUrl,
        storagePath,
        caption: caption?.trim() || '',
        uploadedAt: new Date().toISOString(),
        uploadedBy,
    };
};

export const deleteK7PartMedia = async (storagePath?: string): Promise<void> => {
    if (!storagePath) return;
    try {
        await supabase.storage.from(STORAGE_BUCKET).remove([storagePath]);
    } catch (_) {}
};

export const getOfficialAsicMParts = (now = new Date().toISOString()): K7PartItem[] => [
    // --- Tabela 6.2 MCL Masiero (Itens 1 a 20 oficiais do manual ASIC-M) ---
    {
        id: 'asic-01',
        manualItem: 1,
        meshGroup: 'flanges',
        category: 'estrutural',
        code: 'ITEM 01',
        name: 'Flange lateral (porta garfo)',
        dimensions: 'Flange circular c/ 3 guias em V a 120° (2 módulos/cassete)',
        qtyPerCassette: 2,
        qtyInMachine: 6,
        qtyCleaning: 2,
        qtyStored: 4,
        minStock: 2,
        updatedAt: now,
    },
    {
        id: 'asic-02',
        manualItem: 2,
        meshGroup: 'garfos',
        category: 'laminacao',
        code: 'ITEM 02',
        name: 'Garfo (suporte porta-rolo)',
        dimensions: 'Suporte em U p/ mancal e anel (3 por módulo = 6/K7)',
        qtyPerCassette: 6,
        qtyInMachine: 18,
        qtyCleaning: 6,
        qtyStored: 12,
        minStock: 6,
        updatedAt: now,
    },
    {
        id: 'asic-03',
        manualItem: 3,
        meshGroup: 'pinos_refrig',
        category: 'laminacao',
        code: 'ITEM 03',
        name: 'Pino de refrigeração com passagem direta',
        dimensions: 'Comp. 145,07 mm • Haste Ø25 mm c/ furo graxa • Colar Ø35 mm • Rosca + Porca (6/K7)',
        mountLocation: 'Atravessa o Garfo (Item 2) e o Rolamento do Rolo Ø82×Ø25×15mm, travado na ponta pela porca sextavada.',
        fasteners: 'Porca sextavada de travamento na ponta roscada + conexões 1/4 NPT (água) e 1/8 BSP lateral (graxa).',
        detailedSpecs: 'Comprimento total medido no paquímetro: 145,07 mm | Haste retificada Ø25 mm com furo radial central de lubrificação | Colar escalonado Ø35 mm com entrada lateral de graxa | Cabeça com 2 rebaixos paralelos para chave | Furo passante longitudinal para refrigeração direta.',
        qtyPerCassette: 6,
        qtyInMachine: 18,
        qtyCleaning: 6,
        qtyStored: 12,
        minStock: 6,
        updatedAt: now,
    },
    {
        id: 'asic-04',
        manualItem: 4,
        meshGroup: 'eixo_porca',
        category: 'estrutural',
        code: 'ITEM 04',
        name: 'Eixo árvore',
        dimensions: 'Eixo central roscado do módulo (1 por lado = 2/K7)',
        qtyPerCassette: 2,
        qtyInMachine: 6,
        qtyCleaning: 2,
        qtyStored: 4,
        minStock: 2,
        updatedAt: now,
    },
    {
        id: 'asic-05',
        manualItem: 5,
        meshGroup: 'pinos_14_25',
        category: 'laminacao',
        code: 'ITEM 05',
        name: 'Pino diâmetro 14mm',
        dimensions: 'Ø14 mm (aço temperado retificado • 6/K7)',
        qtyPerCassette: 6,
        qtyInMachine: 18,
        qtyCleaning: 6,
        qtyStored: 12,
        minStock: 6,
        updatedAt: now,
    },
    {
        id: 'asic-06',
        manualItem: 6,
        meshGroup: 'pinos_14_25',
        category: 'laminacao',
        code: 'ITEM 06',
        name: 'Pino Diâmetro 25mm',
        dimensions: 'Ø25 mm (aço temperado retificado • 6/K7)',
        qtyPerCassette: 6,
        qtyInMachine: 18,
        qtyCleaning: 6,
        qtyStored: 12,
        minStock: 6,
        updatedAt: now,
    },
    {
        id: 'asic-07',
        manualItem: 7,
        meshGroup: 'base',
        category: 'estrutural',
        code: 'ITEM 07',
        name: 'Base soldada (150mm)',
        dimensions: '552×400 mm • Alt. centro 150 mm • Furação 460×330 (4x M20)',
        qtyPerCassette: 1,
        qtyInMachine: 3,
        qtyCleaning: 1,
        qtyStored: 2,
        minStock: 1,
        updatedAt: now,
    },
    {
        id: 'asic-08',
        manualItem: 8,
        meshGroup: 'eixo_porca',
        category: 'estrutural',
        code: 'ITEM 08',
        name: 'Porca de aperto M80x2',
        dimensions: 'Rosca M80 × passo 2 mm (trava do eixo árvore • 2/K7)',
        qtyPerCassette: 2,
        qtyInMachine: 6,
        qtyCleaning: 2,
        qtyStored: 4,
        minStock: 2,
        updatedAt: now,
    },
    {
        id: 'asic-09',
        manualItem: 9,
        meshGroup: 'redutores',
        category: 'estrutural',
        code: 'ITEM 09',
        name: 'Redutor Atomat 10:1',
        dimensions: 'Redução 10:1 c/ contador de voltas (~0,10 mm/volta • 2/K7)',
        qtyPerCassette: 2,
        qtyInMachine: 6,
        qtyCleaning: 2,
        qtyStored: 4,
        minStock: 2,
        updatedAt: now,
    },
    {
        id: 'asic-10',
        manualItem: 10,
        meshGroup: 'mangueiras',
        category: 'hidraulica_lubrif',
        code: 'ITEM 10',
        name: 'Mangueira de refrigeração 3/8" (5 metros)',
        dimensions: 'Ø 3/8" • Rolo 5 m • Vazão 450 L/h @ 5–6 BAR',
        qtyPerCassette: 1,
        qtyInMachine: 3,
        qtyCleaning: 1,
        qtyStored: 3,
        minStock: 2,
        updatedAt: now,
    },
    {
        id: 'asic-11',
        manualItem: 11,
        meshGroup: 'mangueiras',
        category: 'hidraulica_lubrif',
        code: 'ITEM 11',
        name: 'Mangueira de lubrificação 400mm (mod. Atomat)',
        dimensions: 'Comprimento 400 mm • Modelo Atomat (2/K7)',
        qtyPerCassette: 2,
        qtyInMachine: 6,
        qtyCleaning: 2,
        qtyStored: 4,
        minStock: 4,
        updatedAt: now,
    },
    {
        id: 'asic-12',
        manualItem: 12,
        meshGroup: 'mangueiras',
        category: 'hidraulica_lubrif',
        code: 'ITEM 12',
        name: 'Mangueira de lubrificação 500mm (mod. Atomat)',
        dimensions: 'Comprimento 500 mm • Modelo Atomat (4/K7)',
        qtyPerCassette: 4,
        qtyInMachine: 12,
        qtyCleaning: 4,
        qtyStored: 8,
        minStock: 6,
        updatedAt: now,
    },
    {
        id: 'asic-13',
        manualItem: 13,
        meshGroup: 'conexoes_bicos',
        category: 'hidraulica_lubrif',
        code: 'ITEM 13',
        name: 'Conexão 1/4 NPT x espigão reto 3/8"',
        dimensions: 'Rosca 1/4 NPT × espigão reto 3/8" (6/K7)',
        qtyPerCassette: 6,
        qtyInMachine: 18,
        qtyCleaning: 6,
        qtyStored: 12,
        minStock: 6,
        updatedAt: now,
    },
    {
        id: 'asic-14',
        manualItem: 14,
        meshGroup: 'conexoes_bicos',
        category: 'hidraulica_lubrif',
        code: 'ITEM 14',
        name: 'Conexão 1/4 NPT x espigão 90° 3/8"',
        dimensions: 'Rosca 1/4 NPT × espigão 90° 3/8" (6/K7)',
        qtyPerCassette: 6,
        qtyInMachine: 18,
        qtyCleaning: 6,
        qtyStored: 12,
        minStock: 6,
        updatedAt: now,
    },
    {
        id: 'asic-15',
        manualItem: 15,
        meshGroup: 'conexoes_bicos',
        category: 'hidraulica_lubrif',
        code: 'ITEM 15',
        name: 'Conexão 1/8 BSP x mangueira mod. Atomat (cotovelo 90°)',
        dimensions: 'Rosca 1/8 BSP × cotovelo 90° Atomat (10/K7)',
        qtyPerCassette: 10,
        qtyInMachine: 30,
        qtyCleaning: 10,
        qtyStored: 16,
        minStock: 10,
        updatedAt: now,
    },
    {
        id: 'asic-16',
        manualItem: 16,
        meshGroup: 'conexoes_bicos',
        category: 'hidraulica_lubrif',
        code: 'ITEM 16',
        name: 'Conexão 1/8 BSP x mangueira mod. Atomat (reta)',
        dimensions: 'Rosca 1/8 BSP × reta Atomat (2/K7)',
        qtyPerCassette: 2,
        qtyInMachine: 6,
        qtyCleaning: 2,
        qtyStored: 6,
        minStock: 4,
        updatedAt: now,
    },
    {
        id: 'asic-17',
        manualItem: 17,
        meshGroup: 'conexoes_bicos',
        category: 'hidraulica_lubrif',
        code: 'ITEM 17',
        name: 'Bico de engraxar reto 1/8 BSP',
        dimensions: 'Graxeira reta 1/8 BSP (3 por lateral = 6/K7 • Graxa Millenium 505)',
        qtyPerCassette: 6,
        qtyInMachine: 18,
        qtyCleaning: 6,
        qtyStored: 12,
        minStock: 6,
        updatedAt: now,
    },
    {
        id: 'asic-18',
        manualItem: 18,
        meshGroup: 'rolamentos_axk',
        category: 'rolamento',
        code: 'ITEM 18',
        name: 'Rolamento AXK 120155',
        dimensions: 'Rolamento axial de agulhas AXK 120155 (Ø120×Ø155 • 2/K7)',
        qtyPerCassette: 2,
        qtyInMachine: 6,
        qtyCleaning: 2,
        qtyStored: 4,
        minStock: 2,
        updatedAt: now,
    },
    {
        id: 'asic-19',
        manualItem: 19,
        meshGroup: 'rolamentos_axk',
        category: 'rolamento',
        code: 'ITEM 19',
        name: 'Chapa AS120155',
        dimensions: 'Arruela/pista axial AS120155 (par p/ cada AXK • 4/K7)',
        qtyPerCassette: 4,
        qtyInMachine: 12,
        qtyCleaning: 4,
        qtyStored: 8,
        minStock: 4,
        updatedAt: now,
    },
    {
        id: 'asic-20',
        manualItem: 20,
        meshGroup: 'rolamentos_axk',
        category: 'rolamento',
        code: 'ITEM 20',
        name: 'Rolamento 51116',
        dimensions: 'Rolamento axial de esferas 51116 (Ø80×Ø105×19 mm • 2/K7)',
        qtyPerCassette: 2,
        qtyInMachine: 6,
        qtyCleaning: 2,
        qtyStored: 4,
        minStock: 2,
        updatedAt: now,
    },
    // --- Itens de Desgaste / Laminação (Seção 4.2 — vendidos separadamente + sub-peças reais RO) ---
    {
        id: 'asic-21',
        manualItem: 21,
        meshGroup: 'aneis',
        category: 'laminacao',
        code: 'ANEL RO',
        name: 'Anel de Laminação Metal Duro Mod. RO (Ø125×Ø82×15mm)',
        dimensions: 'Ø ext 125,00 mm × Ø int 82,00 mm × Esp. 14,95 mm (chanfro 45° + canal) • 6/K7',
        mountLocation: 'Encaixa no assento Ø82mm do Cubo Cônico Porta-Anel e é travado pela Porca Castelo 4 Rasgos (Ø90,15mm); o conjunto desliza no Item 03 (Pino Ø25mm).',
        fasteners: 'Travado por Porca Castelo Ø90,15mm com 4 rasgos (chave gancho) sobre o Cubo Cônico.',
        detailedSpecs: 'Medidas reais no paquímetro: Ø externo 125,00 mm | Ø interno 82,00 mm | Espessura 14,95 mm (padrão 15 mm) | Perfil RO com chanfros duplos a 45° e canal central | Marcação gravada a laser.',
        qtyPerCassette: 6,
        qtyInMachine: 18,
        qtyCleaning: 6,
        qtyStored: 12,
        minStock: 12,
        notes: '3 anéis no módulo esquerdo + 3 anéis no módulo direito = 6 por K7',
        updatedAt: now,
    },
    {
        id: 'asic-22',
        manualItem: 22,
        meshGroup: 'rolamentos_rolo',
        category: 'rolamento',
        code: 'MANCAL',
        name: 'Rolamento do Rolo / Mancal (Ø82×Ø25×15mm)',
        dimensions: 'Ø82 × Ø25 × 15 mm (montado dentro do Cubo Cônico • desliza no Item 03) • 6/K7',
        mountLocation: 'Alojado internamente no Cubo Cônico Porta-Anel (alt. 47,85mm) c/ bucha interna de 2 furos; gira sobre a haste Ø25mm do Item 03.',
        fasteners: 'Engraxado pelo furo radial central do Item 03 (1–2g Millenium 505 – Condat a cada 4h).',
        qtyPerCassette: 6,
        qtyInMachine: 18,
        qtyCleaning: 6,
        qtyStored: 10,
        minStock: 12,
        notes: 'Engraxar 1–2g Millenium 505 – Condat a cada 4h de trabalho',
        updatedAt: now,
    },
    {
        id: 'asic-23',
        manualItem: 23,
        meshGroup: 'rolamentos_rolo',
        category: 'laminacao',
        code: 'CUBO RO',
        name: 'Cubo Cônico Porta-Anel RO (c/ 2 faces planas)',
        dimensions: 'Alt. total 47,85 mm • Assento Ø82 mm p/ Anel RO • Furo p/ Mancal Ø25 mm (6/K7)',
        mountLocation: 'Base do conjunto do rolo: recebe o Anel RO (Ø125×Ø82×15mm) por fora, o Mancal por dentro e encaixa no Item 03 dentro do Garfo.',
        fasteners: 'Rosca externa superior para travamento da Porca Castelo 4 Rasgos (Ø90,15mm).',
        detailedSpecs: 'Altura total medida: 47,85 mm | Corpo cônico aço oxidado preto com 2 rebaixos planos paralelos na base | Bucha interna inox com 2 furos axiais.',
        qtyPerCassette: 6,
        qtyInMachine: 18,
        qtyCleaning: 6,
        qtyStored: 12,
        minStock: 6,
        updatedAt: now,
    },
    {
        id: 'asic-24',
        manualItem: 24,
        meshGroup: 'rolamentos_rolo',
        category: 'laminacao',
        code: 'PORCA RO',
        name: 'Porca Castelo 4 Rasgos (Trava do Anel RO)',
        dimensions: 'Ø ext 90,15 mm • 4 rasgos a 90° p/ chave gancho • Rosca interna p/ Cubo RO (6/K7)',
        mountLocation: 'Rosqueada no topo do Cubo Cônico Porta-Anel para travar axialmente o Anel de Laminação RO.',
        fasteners: 'Aperto com chave gancho nos 4 rasgos radiais.',
        detailedSpecs: 'Diâmetro externo medido no paquímetro: 90,15 mm | 4 rasgos a 90° | Aço temperado.',
        qtyPerCassette: 6,
        qtyInMachine: 18,
        qtyCleaning: 6,
        qtyStored: 12,
        minStock: 6,
        updatedAt: now,
    },
];

export const getDefaultK7Store = (): K7ControlStore => {
    const now = new Date().toISOString();
    const cassettes: K7CassetteUnit[] = [
        { id: 'K7-01', name: 'Cassete K7-01', status: 'na_maquina', machinePosition: 1, currentBitola: '5,50 → 4,80 mm', updatedAt: now },
        { id: 'K7-02', name: 'Cassete K7-02', status: 'na_maquina', machinePosition: 2, currentBitola: '4,80 → 4,20 mm', updatedAt: now },
        { id: 'K7-03', name: 'Cassete K7-03', status: 'na_maquina', machinePosition: 3, currentBitola: '4,20 → 3,40 mm', updatedAt: now },
        { id: 'K7-04', name: 'Cassete K7-04', status: 'setup_pronto', machinePosition: null, currentBitola: 'Setup Reserva', updatedAt: now },
        { id: 'K7-05', name: 'Cassete K7-05', status: 'em_limpeza', machinePosition: null, currentBitola: '', updatedAt: now },
        { id: 'K7-06', name: 'Cassete K7-06', status: 'guardado', machinePosition: null, currentBitola: '', updatedAt: now },
    ];

    return {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        cassettes,
        parts: getOfficialAsicMParts(now),
        updatedAt: now,
    };
};

const migrateIfNeeded = (raw: K7ControlStore): K7ControlStore => {
    if ((raw.schemaVersion || 1) >= CURRENT_SCHEMA_VERSION) return raw;
    // Preserva os 6 cassetes configurados pelo usuário e atualiza para o catálogo oficial ASIC-M (22 itens)
    const now = new Date().toISOString();
    const upgraded: K7ControlStore = {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        cassettes: Array.isArray(raw.cassettes) && raw.cassettes.length > 0 ? raw.cassettes : getDefaultK7Store().cassettes,
        parts: getOfficialAsicMParts(now),
        updatedAt: now,
    };
    saveK7Store(upgraded);
    return upgraded;
};

export const loadK7Store = async (): Promise<K7ControlStore> => {
    try {
        const { data, error } = await supabase
            .from('pcp_shift_config')
            .select('work_days')
            .eq('id', DB_ID)
            .maybeSingle();

        if (!error && data?.work_days && Array.isArray(data.work_days.cassettes) && Array.isArray(data.work_days.parts)) {
            const store = migrateIfNeeded(data.work_days as K7ControlStore);
            try {
                localStorage.setItem(LOCAL_KEY, JSON.stringify(store));
            } catch (_) {}
            return store;
        }
    } catch (_) {}

    try {
        const raw = localStorage.getItem(LOCAL_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed?.cassettes && parsed?.parts) return migrateIfNeeded(parsed as K7ControlStore);
        }
    } catch (_) {}

    return getDefaultK7Store();
};

export const saveK7Store = async (store: K7ControlStore): Promise<boolean> => {
    const payload: K7ControlStore = {
        ...store,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        updatedAt: new Date().toISOString(),
    };
    try {
        localStorage.setItem(LOCAL_KEY, JSON.stringify(payload));
    } catch (_) {}

    try {
        const { error } = await supabase.from('pcp_shift_config').upsert(
            {
                id: DB_ID,
                work_start: String(payload.cassettes.length),
                work_end: 'k7_asic_m_v2',
                lunch_start: '00:00',
                lunch_end: '00:00',
                work_days: payload,
                updated_at: payload.updatedAt,
            },
            { onConflict: 'id' }
        );
        return !error;
    } catch (_) {
        return false;
    }
};
