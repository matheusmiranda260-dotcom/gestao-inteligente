import { supabase } from '../supabaseClient';

export type K7UnitStatus = 'na_maquina' | 'setup_pronto' | 'em_limpeza' | 'guardado';

export interface K7CassetteUnit {
    id: string; // 'K7-01' .. 'K7-06'
    name: string;
    status: K7UnitStatus;
    /** Posição na Trefila 1 (1, 2, 3 ou 4) quando status === 'na_maquina' */
    machinePosition?: 1 | 2 | 3 | 4 | null;
    /** Bitola montada atualmente neste cassete (ex: '5.50 -> 4.20mm') */
    currentBitola?: string;
    notes?: string;
    updatedAt: string;
    updatedBy?: string;
}

export type K7MeshGroupId =
    | 'carcaca'
    | 'flanges'
    | 'aneis'
    | 'eixos'
    | 'blocos'
    | 'rolamentos'
    | 'espacadores'
    | 'vedacoes'
    | 'indicadores'
    | 'mangueiras'
    | 'parafusos'
    | 'outro';

export interface K7PartItem {
    id: string;
    meshGroup: K7MeshGroupId;
    code: string;
    name: string;
    dimensions: string; // Medidas (ex: Ø ext 120mm x Ø int 55mm x 22mm)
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
    cassettes: K7CassetteUnit[];
    parts: K7PartItem[];
    updatedAt: string;
}

const DB_ID = 'trefila_k7_atomat_v1';
const LOCAL_KEY = 'ita_trefila_k7_atomat_v1';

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

    const parts: K7PartItem[] = [
        {
            id: 'k7p-carcaca',
            meshGroup: 'carcaca',
            code: 'ATM-M-01',
            name: 'Carcaça Principal Atomat M',
            dimensions: 'Base e barras azuis estruturais (Modelo M até 8,0mm)',
            qtyPerCassette: 1,
            qtyInMachine: 3,
            qtyCleaning: 1,
            qtyStored: 2,
            minStock: 1,
            updatedAt: now,
        },
        {
            id: 'k7p-flanges',
            meshGroup: 'flanges',
            code: 'ATM-M-02',
            name: 'Anéis / Flanges Laterais de Aço',
            dimensions: 'Par lateral esquerdo/direito de fechamento',
            qtyPerCassette: 2,
            qtyInMachine: 6,
            qtyCleaning: 2,
            qtyStored: 4,
            minStock: 2,
            updatedAt: now,
        },
        {
            id: 'k7p-aneis',
            meshGroup: 'aneis',
            code: 'ATM-M-03',
            name: 'Anel / Disco Laminador Metal Duro (120°)',
            dimensions: 'Informar Ø ext × Ø int × espessura (mm)',
            qtyPerCassette: 3,
            qtyInMachine: 9,
            qtyCleaning: 3,
            qtyStored: 6,
            minStock: 6,
            notes: '3 anéis montados a 120° por cassete',
            updatedAt: now,
        },
        {
            id: 'k7p-blocos',
            meshGroup: 'blocos',
            code: 'ATM-M-04',
            name: 'Bloco / Suporte Porta-Rolo',
            dimensions: 'Informar medidas do bloco porta-rolo',
            qtyPerCassette: 3,
            qtyInMachine: 9,
            qtyCleaning: 3,
            qtyStored: 6,
            minStock: 3,
            updatedAt: now,
        },
        {
            id: 'k7p-eixos',
            meshGroup: 'eixos',
            code: 'ATM-M-05',
            name: 'Eixo / Pino Central do Rolo',
            dimensions: 'Informar Ø × comprimento (mm)',
            qtyPerCassette: 3,
            qtyInMachine: 9,
            qtyCleaning: 3,
            qtyStored: 6,
            minStock: 3,
            updatedAt: now,
        },
        {
            id: 'k7p-rolamentos',
            meshGroup: 'rolamentos',
            code: 'ATM-M-06',
            name: 'Rolamentos do Eixo (Par por Rolo)',
            dimensions: 'Informar código do rolamento / medidas',
            qtyPerCassette: 6,
            qtyInMachine: 18,
            qtyCleaning: 6,
            qtyStored: 12,
            minStock: 6,
            updatedAt: now,
        },
        {
            id: 'k7p-espacadores',
            meshGroup: 'espacadores',
            code: 'ATM-M-07',
            name: 'Bucha Espaçadora / Arruela de Calço',
            dimensions: 'Informar Ø ext × Ø int × espessura (mm)',
            qtyPerCassette: 6,
            qtyInMachine: 18,
            qtyCleaning: 6,
            qtyStored: 12,
            minStock: 6,
            updatedAt: now,
        },
        {
            id: 'k7p-vedacoes',
            meshGroup: 'vedacoes',
            code: 'ATM-M-08',
            name: 'Retentor / Anel O-Ring de Vedação',
            dimensions: 'Informar Ø × seção (mm)',
            qtyPerCassette: 6,
            qtyInMachine: 18,
            qtyCleaning: 6,
            qtyStored: 10,
            minStock: 12,
            updatedAt: now,
        },
        {
            id: 'k7p-indicadores',
            meshGroup: 'indicadores',
            code: 'ATM-M-09',
            name: 'Indicador Digital de Ajuste Lateral',
            dimensions: 'Contador mecânico/digital lateral de abertura',
            qtyPerCassette: 2,
            qtyInMachine: 6,
            qtyCleaning: 2,
            qtyStored: 4,
            minStock: 2,
            updatedAt: now,
        },
        {
            id: 'k7p-mangueiras',
            meshGroup: 'mangueiras',
            code: 'ATM-M-10',
            name: 'Mangueira Trançada de Refrigeração / Lubrif.',
            dimensions: 'Malha de aço flexível + conexões',
            qtyPerCassette: 6,
            qtyInMachine: 18,
            qtyCleaning: 4,
            qtyStored: 6,
            minStock: 6,
            updatedAt: now,
        },
        {
            id: 'k7p-parafusos',
            meshGroup: 'parafusos',
            code: 'ATM-M-11',
            name: 'Olhal de Içamento & Kit Parafusos Allen',
            dimensions: 'Informar rosca M... × comprimento',
            qtyPerCassette: 12,
            qtyInMachine: 36,
            qtyCleaning: 12,
            qtyStored: 24,
            minStock: 12,
            updatedAt: now,
        },
    ];

    return { cassettes, parts, updatedAt: now };
};

export const loadK7Store = async (): Promise<K7ControlStore> => {
    try {
        const { data, error } = await supabase
            .from('pcp_shift_config')
            .select('work_days')
            .eq('id', DB_ID)
            .maybeSingle();

        if (!error && data?.work_days && Array.isArray(data.work_days.cassettes) && Array.isArray(data.work_days.parts)) {
            const store = data.work_days as K7ControlStore;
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
            if (parsed?.cassettes && parsed?.parts) return parsed as K7ControlStore;
        }
    } catch (_) {}

    return getDefaultK7Store();
};

export const saveK7Store = async (store: K7ControlStore): Promise<boolean> => {
    const payload: K7ControlStore = { ...store, updatedAt: new Date().toISOString() };
    try {
        localStorage.setItem(LOCAL_KEY, JSON.stringify(payload));
    } catch (_) {}

    try {
        const { error } = await supabase.from('pcp_shift_config').upsert(
            {
                id: DB_ID,
                work_start: String(payload.cassettes.length),
                work_end: 'k7_v1',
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
