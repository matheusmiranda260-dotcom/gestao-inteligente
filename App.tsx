import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import type { Page, User, Employee, StockItem, ConferenceData, ProductionOrderData, TransferRecord, Bitola, MaterialType, MachineType, PartsRequest, ShiftReport, ProductionRecord, TransferredLotInfo, ProcessedLot, DowntimeEvent, OperatorLog, TrelicaSelectedLots, WeighedPackage, FinishedProductItem, Ponta, PontaItem, FinishedGoodsTransferRecord, TransferredFinishedGoodInfo, KaizenProblem, Meeting, MeetingItem, MeetingCategory, StockMovement, DowntimeConfig, UserAccessLog, ProductionSchedule, PcpShiftConfig, PcpHoliday } from './types';
import { FioMaquinaBitolaOptions, TrefilaBitolaOptions, CA60BitolaOptions, DefaultElectrodeGauges, DefaultSabaoGauges, DefaultTrelicaGauges, DefaultMalhaGauges, DefaultAmarrilGauges } from './types';
import Login from './components/Login';
import MainMenu from './components/MainMenu';
import StockControl from './components/StockControl';
import MachineControl from './components/MachineControl';
import ProductionOrder from './components/ProductionOrder';
import ProductionOrderTrelica from './components/ProductionOrderTrelica';
import ProductionOrderMalha from './components/ProductionOrderMalha';
import Reports from './components/Reports';
import ReportsFechamentoOP from './components/ReportsFechamentoOP';
import ReportsFinalTrelica from './components/ReportsFinalTrelica';
import LabelGenerator from './components/LabelGenerator';
import UserManagement from './components/UserManagement';
import Notification from './components/Notification';
import Sidebar from './components/Sidebar';
import ProductionDashboard from './components/ProductionDashboard';
import { trelicaModels } from './components/ProductionOrderTrelica';
import FinishedGoods from './components/FinishedGoods';
import TrelicaStockManager from './components/TrelicaStockManager';
import SparePartsManager from './components/SparePartsManager';
import ElectrodeStockManager from './components/ElectrodeStockManager';
import ProductionControl from './components/ProductionControl';
import { PCPBoard } from './components/PCPBoard';
import ProductionScheduling from './components/ProductionScheduling';
import ProductsManagement from './components/ProductsManagement';

import ContinuousImprovement from './components/ContinuousImprovement';
import WorkInstructions from './components/WorkInstructions';
import PeopleManagement from './components/PeopleManagement';


import StockTransfer from './components/StockTransfer';
import GaugesManager from './components/GaugesManager';
import TrefilaWeighing from './components/TrefilaWeighing';
import StickyNotes from './components/StickyNotes';
import MeetingsTasks from './components/MeetingsTasks';
import Laboratory from './components/Laboratory';
import DocumentManager from './components/DocumentManager';
import MaintenanceManager from './components/MaintenanceManager';
import QualitySGQManager from './components/QualitySGQManager';
import TrefilaK7ManagerModal from './components/TrefilaK7ManagerModal';
import PersonalFinanceVaultModal from './components/PersonalFinanceVaultModal';
import {
    CalibrationAlertsSummary,
    getCalibrationAlertsSummary,
    loadMeasuringEquipment,
} from './services/measuringEquipmentService';
import StatisticalControlManager from './components/StatisticalControlManager';
import EpiRequestsManager from './components/EpiRequestsManager';
import AdminProcessKanban from './components/AdminProcessKanban';
import { loadEpiRequests } from './services/epiRequestService';
import { loadAttitudeActions, getCategoryMeta } from './services/attitudeActionService';
import ShiftMotivationPrompt from './components/ShiftMotivationPrompt';
import PwaInstallPrompt from './components/PwaInstallPrompt';
import DowntimeConfigManager from './components/DowntimeConfigManager';
import { supabase } from './supabaseClient';
import type { StockGauge, StickyNote } from './types';

import { fetchTable, insertItem, updateItem, deleteItem, deleteItemByColumn, updateItemByColumn, mapToCamelCase, fetchByColumn, deductTrelicaSpoolStandConsumption, fetchPcpShiftConfig, fetchPcpHolidays } from './services/supabaseService';
import { DEFAULT_GLOBAL_SHIFT_CONFIG, DEFAULT_MACHINE_SHIFTS, checkMachineShiftStatus, resolveMachineShiftConfig } from './services/shiftConfigService';
import { notifyMachineStopped, notifyMachineResumed } from './services/whatsappAlertService';
import {
    fetchMaintenanceConfig,
    fetchMaintenanceMonth,
    getLocalDateStr,
    getMonthKeyFromDate,
    getPendingMaintenanceForDate,
} from './services/maintenanceService';
import { loadAdminProcessStore, removeAdminProcessCardsForOrder, type MachineNoOpAlert } from './services/adminProcessService';
import { useAllRealtimeSubscriptions } from './hooks/useSupabaseRealtime';
import { getDeviceId, getDeviceInfo, getFocusStatus, getPageFriendlyName, markUserInteraction } from './utils/deviceTracker';

const SESSION_VERSION = 1;

const generateId = (prefix: string) => `${prefix.toUpperCase()}-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

const App: React.FC = () => {
    const [page, setPage] = useState<Page>('login');
    const [currentUser, setCurrentUser] = useState<User | null>(null);
    const [notification, setNotification] = useState<{ message: string; type: 'success' | 'error' | 'warning' | 'info' } | null>(null);
    const [loading, setLoading] = useState(true);

    const [users, setUsers] = useState<User[]>([]);
    const [accessLogs, setAccessLogs] = useState<UserAccessLog[]>([]);
    const [employees, setEmployees] = useState<Employee[]>([]);
    const [stock, setStock] = useState<StockItem[]>([]);
    const [conferences, setConferences] = useState<ConferenceData[]>([]);
    const [transfers, setTransfers] = useState<TransferRecord[]>([]);
    const [rawProductionOrders, setRawProductionOrders] = useState<ProductionOrderData[]>([]);
    const productionOrders = useMemo(() => {
        return rawProductionOrders.map(o => {
            const rawO = o as any;
            const opLogs = o.operatorLogs || rawO.operator_logs || [];
            const procLots = o.processedLots || rawO.processed_lots || [];
            const weighPkgs = o.weighedPackages || rawO.weighed_packages || [];
            const ghostLog = opLogs.find((log: any) => log.operator === 'GHOST_ORDER_FLAG');
            return {
                ...o,
                operatorLogs: opLogs,
                processedLots: procLots,
                weighedPackages: weighPkgs,
                actualProducedWeight: o.actualProducedWeight ?? rawO.actual_produced_weight ?? rawO.total_produced_weight,
                actualProducedQuantity: o.actualProducedQuantity ?? rawO.actual_produced_quantity ?? rawO.current_quantity ?? rawO.total_overall,
                orderNumber: o.orderNumber ?? rawO.order_number ?? rawO.op_number,
                isGhostOrder: !!ghostLog,
                inputBitola: ghostLog?.action || ''
            };
        });
    }, [rawProductionOrders]);
    const setProductionOrders = useCallback((value: React.SetStateAction<ProductionOrderData[]>) => {
        setRawProductionOrders(value);
    }, []);
    const [finishedGoods, setFinishedGoods] = useState<FinishedProductItem[]>([]);
    const [pontasStock, setPontasStock] = useState<PontaItem[]>([]);
    const [finishedGoodsTransfers, setFinishedGoodsTransfers] = useState<FinishedGoodsTransferRecord[]>([]);
    const [partsRequests, setPartsRequests] = useState<PartsRequest[]>([]);
    const [shiftReports, setShiftReports] = useState<ShiftReport[]>([]);
    const [trefilaProduction, setTrefilaProduction] = useState<ProductionRecord[]>([]);
    const [trelicaProduction, setTrelicaProduction] = useState<ProductionRecord[]>([]);
    const [malhaProduction, setMalhaProduction] = useState<ProductionRecord[]>([]);

    const [gauges, setGauges] = useState<StockGauge[]>([]);
    const [stickyNotes, setStickyNotes] = useState<StickyNote[]>([]);
    const [meetings, setMeetings] = useState<Meeting[]>([]);
    const [meetingCategories, setMeetingCategories] = useState<MeetingCategory[]>([]);
    const [downtimeConfigs, setDowntimeConfigs] = useState<DowntimeConfig[]>([]);
    const [productionSchedules, setProductionSchedules] = useState<ProductionSchedule[]>([]);

    const [pcpShiftConfig, setPcpShiftConfig] = useState<PcpShiftConfig>(() => {
        try {
            const raw = localStorage.getItem('pcp_daily_shift_config');
            if (raw) return JSON.parse(raw);
        } catch (_) { }
        return {
            ...DEFAULT_GLOBAL_SHIFT_CONFIG,
            machineConfigs: { ...DEFAULT_MACHINE_SHIFTS }
        };
    });

    const [pcpHolidays, setPcpHolidays] = useState<PcpHoliday[]>(() => {
        try {
            const raw = localStorage.getItem('pcp_holidays');
            if (raw) return JSON.parse(raw);
        } catch (_) { }
        return [];
    });

    const [pendingKaizenCount, setPendingKaizenCount] = useState(0);
    const [pendingRequestsInfo, setPendingRequestsInfo] = useState<{
        count: number;
        urgentCount: number;
        epiCount: number;
        partCount: number;
        latestItem?: string;
        latestRequester?: string;
    }>({ count: 0, urgentCount: 0, epiCount: 0, partCount: 0 });
    const prevPendingReqCountRef = useRef<number | null>(null);
    const [pendingAttitudeInfo, setPendingAttitudeInfo] = useState<{
        count: number;
        latestSender?: string;
        latestLabel?: string;
    }>({ count: 0 });
    const prevPendingAttCountRef = useRef<number | null>(null);
    const [pendingMaintenanceInfo, setPendingMaintenanceInfo] = useState<{
        count: number;
        dailyCount: number;
        weeklyCount: number;
        otherCount: number;
        operatorCount: number;
        mechanicCount: number;
    }>({ count: 0, dailyCount: 0, weeklyCount: 0, otherCount: 0, operatorCount: 0, mechanicCount: 0 });
    const [machineNoOpAlerts, setMachineNoOpAlerts] = useState<MachineNoOpAlert[]>([]);
    const [pendingPcpDeliveryOps, setPendingPcpDeliveryOps] = useState<
        { id: string; orderNumber: string; machine: string; quantityLabel?: string }[]
    >([]);
    const [calibrationAlerts, setCalibrationAlerts] = useState<CalibrationAlertsSummary | null>(null);
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
    const [isK7QuickModalOpen, setIsK7QuickModalOpen] = useState(false);
    const [isPersonalVaultOpen, setIsPersonalVaultOpen] = useState(false);
    const vaultTapCountRef = useRef<{ count: number; lastAt: number }>({ count: 0, lastAt: 0 });

    const handleSecretLampTap = () => {
        if ((currentUser?.username || '').trim().toLowerCase() !== 'gestor') return;
        const now = Date.now();
        if (now - vaultTapCountRef.current.lastAt > 1500) {
            vaultTapCountRef.current = { count: 1, lastAt: now };
        } else {
            vaultTapCountRef.current.count += 1;
            vaultTapCountRef.current.lastAt = now;
        }
        if (vaultTapCountRef.current.count >= 3) {
            vaultTapCountRef.current = { count: 0, lastAt: 0 };
            setIsPersonalVaultOpen(true);
        }
    };
    const [isPcpFullscreen, setIsPcpFullscreen] = useState<boolean>(() => {
        return localStorage.getItem('pcp_fullscreen_mode') === 'true';
    });

    const motivacionais = useMemo(() => [
        "A qualidade começa com você! Faça sempre o seu melhor.",
        "Segurança em primeiro lugar, sempre.",
        "Juntos somos mais fortes e produzimos melhor.",
        "Atenção aos detalhes faz toda a diferença.",
        "Um ambiente limpo é um ambiente seguro e produtivo.",
        "A melhoria contínua é o caminho para o sucesso de todos.",
        "Sua dedicação é o motor que move nossa fábrica.",
        "Pense antes de agir: a segurança é responsabilidade de todos.",
        "Qualidade não é um ato isolado, é um hábito diário.",
        "Os desafios de hoje são as grandes conquistas de amanhã."
    ], []);

    const [fraseIndex, setFraseIndex] = useState(0);

    useEffect(() => {
        const interval = setInterval(() => {
            setFraseIndex(prev => (prev + 1) % motivacionais.length);
        }, 12000); // 12 seconds loop
        return () => clearInterval(interval);
    }, [motivacionais]);

    useEffect(() => {
        if (page === 'productionDashboard') {
            setPage('pcpBoard');
        }
    }, [page]);

    useEffect(() => {
        if (currentUser?.employeeId) {
            const checkTasks = async () => {
                try {
                    const allProblems = await fetchTable<KaizenProblem>('kaizen_problems');
                    const myTasks = allProblems.filter(p => {
                        const isResponsibleId = p.responsibleIds?.includes(currentUser.employeeId!);
                        const isResponsibleName = p.responsible && currentUser.username && p.responsible.includes(currentUser.username);
                        return (isResponsibleId || isResponsibleName) && p.status !== 'Resolvido';
                    });
                    setPendingKaizenCount(myTasks.length);
                } catch (e) {
                    console.error('Error fetching pending tasks for menu', e);
                }
            };
            checkTasks();
        }
    }, [currentUser, page]); // Refresh when page changes too

    useEffect(() => {
        const hydrateOrderList = (orders: any[]) =>
            (orders || []).map((o: any) => {
                if (o.summary && typeof o.summary === 'object') {
                    return {
                        ...o.summary,
                        ...o,
                        targetSpeed: o.targetSpeed ?? o.summary.target_speed ?? o.summary.targetSpeed,
                        rollChangeTimeMinutes: o.rollChangeTimeMinutes ?? o.summary.roll_change_time_minutes ?? o.summary.rollChangeTimeMinutes,
                        setupTimeMinutes: o.setupTimeMinutes ?? o.summary.setup_time_minutes ?? o.summary.setupTimeMinutes,
                        estimatedProductionHours: o.estimatedProductionHours ?? o.summary.estimated_production_hours ?? o.summary.estimatedProductionHours,
                        dailyWorkHours: o.dailyWorkHours ?? o.summary.daily_work_hours ?? o.summary.dailyWorkHours,
                        shiftConfig: o.shiftConfig ?? o.summary.shift_config ?? o.summary.shiftConfig,
                    };
                }
                return o;
            });

        const safeFetch = <T,>(table: string, critical = false): Promise<T[]> =>
            fetchTable<T>(table).catch((err) => {
                console.warn(`[loadData] Falha ao carregar tabela ${table}:`, err);
                if (critical) throw err;
                return [];
            });

        const loadData = async () => {
            try {
                // Fase 1 (Prioritária): Carrega primeiro os dados essenciais do PCP e autenticação
                const [
                    fetchedOrders, fetchedReports, fetchedEmployees, fetchedUsers,
                    fetchedGauges, fetchedDowntimeConfigs, dbShift, dbHolidays
                ] = await Promise.all([
                    safeFetch<ProductionOrderData>('production_orders', true),
                    safeFetch<ShiftReport>('shift_reports'),
                    safeFetch<Employee>('employees'),
                    safeFetch<User>('app_users'),
                    safeFetch<StockGauge>('stock_gauges'),
                    safeFetch<DowntimeConfig>('downtime_configs'),
                    fetchPcpShiftConfig().catch(() => null),
                    fetchPcpHolidays().catch(() => [])
                ]);

                setUsers(fetchedUsers);
                setEmployees(fetchedEmployees);
                setProductionOrders(hydrateOrderList(fetchedOrders));
                setShiftReports(fetchedReports);
                setDowntimeConfigs(fetchedDowntimeConfigs || []);

                const baseGauges = fetchedGauges || [];
                const hasElectrodeGauges = baseGauges.some(g => g.materialType === 'Eletrodos Treliças');
                if (!hasElectrodeGauges) {
                    const defaultElStockGauges = DefaultElectrodeGauges.map(e => ({
                        id: `default_el_${e.productCode}`,
                        materialType: e.materialType,
                        gauge: e.gauge,
                        productCode: e.productCode,
                        description: e.description
                    })) as StockGauge[];
                    setGauges([...baseGauges, ...defaultElStockGauges]);
                } else {
                    setGauges(baseGauges);
                }

                if (dbShift) {
                    setPcpShiftConfig(dbShift);
                }
                if (dbHolidays && dbHolidays.length > 0) {
                    setPcpHolidays(dbHolidays);
                }

                // Fase 2 (Secundária): Estoque, conferências, reuniões e logs sem travar o Quadro PCP
                const [
                    fetchedStock, fetchedConferences, fetchedTransfers,
                    fetchedFinishedGoods, fetchedPontas, fetchedFGTransfers,
                    fetchedParts, fetchedProductionRecords, fetchedNotes,
                    fetchedMeetings, fetchedCategories, fetchedAccessLogs
                ] = await Promise.all([
                    safeFetch<StockItem>('stock_items'),
                    safeFetch<ConferenceData>('conferences'),
                    safeFetch<TransferRecord>('transfers'),
                    safeFetch<FinishedProductItem>('finished_goods'),
                    safeFetch<PontaItem>('pontas_stock'),
                    safeFetch<FinishedGoodsTransferRecord>('finished_goods_transfers'),
                    safeFetch<PartsRequest>('parts_requests'),
                    safeFetch<ProductionRecord>('production_records'),
                    safeFetch<StickyNote>('sticky_notes'),
                    safeFetch<Meeting>('meetings'),
                    safeFetch<MeetingCategory>('meeting_categories'),
                    safeFetch<UserAccessLog>('user_access_logs')
                ]);

                setStock(fetchedStock);
                setConferences(fetchedConferences);
                setTransfers(fetchedTransfers);
                setFinishedGoods(fetchedFinishedGoods);
                setPontasStock(fetchedPontas);
                setFinishedGoodsTransfers(fetchedFGTransfers);
                setPartsRequests(fetchedParts);
                setStickyNotes(fetchedNotes || []);
                setMeetings(fetchedMeetings || []);
                setMeetingCategories(fetchedCategories || []);
                setAccessLogs(fetchedAccessLogs || []);

                // Split production records
                setTrefilaProduction(fetchedProductionRecords.filter(r => r.machine.startsWith('Trefila')));
                setTrelicaProduction(fetchedProductionRecords.filter(r => r.machine.startsWith('Treliça')));
                setMalhaProduction(fetchedProductionRecords.filter(r => r.machine.toLowerCase().startsWith('malha')));

            } catch (error) {
                console.error("Failed to load data from Supabase", error);
                showNotification("Erro ao carregar dados do servidor.", 'error');
            }
        };

        if (currentUser) {
            loadData();
        }

        // Sincronização periódica leve (a cada 20s) para manter o PCP sempre atualizado mesmo sem WebSocket (via proxy Vercel)
        let syncInterval: any = null;
        if (currentUser) {
            syncInterval = setInterval(async () => {
                if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
                try {
                    const [freshOrders, freshReports] = await Promise.all([
                        fetchTable<ProductionOrderData>('production_orders'),
                        fetchTable<ShiftReport>('shift_reports')
                    ]);
                    if (freshOrders && freshOrders.length > 0) {
                        setProductionOrders(hydrateOrderList(freshOrders));
                    }
                    if (freshReports) {
                        setShiftReports(freshReports);
                    }
                } catch {
                    // silencioso no polling em segundo plano
                }
            }, 20000);
        }

        return () => {
            if (syncInterval) clearInterval(syncInterval);
        };
    }, [currentUser]);

    const showNotification = (message: string, type: 'success' | 'error' | 'warning' | 'info') => {
        setNotification({ message, type });
    };

    const handleAddMeetingCategory = async (label: string) => {
        try {
            const { data, error } = await supabase
                .from('meeting_categories')
                .insert([{ label }])
                .select()
                .single();
            if (error) throw error;
            if (data) {
                const mapped = mapToCamelCase(data) as MeetingCategory;
                setMeetingCategories(prev => [...prev, mapped]);
            }
            showNotification(`Grupo "${label}" adicionado!`, 'success');
        } catch (e: any) {
            console.error('Add category error:', e);
            showNotification(`Erro ao adicionar grupo: ${e?.message || 'erro desconhecido'}`, 'error');
        }
    };

    const handleDeleteMeetingCategory = async (id: string) => {
        try {
            const { error } = await supabase
                .from('meeting_categories')
                .delete()
                .eq('id', id);
            if (error) throw error;
            setMeetingCategories(prev => prev.filter(c => c.id !== id));
            showNotification('Grupo removido!', 'success');
        } catch (e: any) {
            console.error('Delete category error:', e);
            showNotification(`Erro ao remover grupo: ${e?.message || 'erro desconhecido'}`, 'error');
        }
    };

    // Supabase Realtime - Atualiza dados automaticamente quando há mudanças no banco
    // Supabase Realtime - Atualiza dados automaticamente quando há mudanças no banco
    const realtimeSetters = useMemo(() => ({
        setStock,
        setConferences,
        setProductionOrders,
        setTransfers,
        setFinishedGoods,
        setPontasStock,
        setFinishedGoodsTransfers,
        setPartsRequests,
        setShiftReports,
        setTrefilaProduction,
        setTrelicaProduction,

        setGauges,
        setStickyNotes,
        setMeetings,
        setMeetingCategories,
        setDowntimeConfigs,
        setUsers,
        setAccessLogs,
    }), []);

    useAllRealtimeSubscriptions(realtimeSetters, !!currentUser || page === 'productionDashboard' || page === 'pcpBoard');

    useEffect(() => {
        const channel = supabase
            .channel('app_pcp_holidays_realtime')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'pcp_holidays' }, async () => {
                const list = await fetchPcpHolidays();
                setPcpHolidays(list);
            })
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, []);

    const getInitialPageForUser = (user: any): Page => {
        const isManagerOrViewer =
            user?.role === 'gestor' ||
            user?.role === 'admin' ||
            user?.role === 'viewer' ||
            Boolean(user?.permissions?.pcpBoard);
        if (isManagerOrViewer) return 'pcpBoard';

        const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 1024;
        const hasLinkedEmployee = Boolean(user?.employeeId || user?.employee_id);
        const hasPeopleAccess = Boolean(user?.permissions?.peopleManagement) || hasLinkedEmployee;
        if (isMobileViewport && user?.role === 'user' && hasPeopleAccess) {
            return 'peopleManagement';
        }
        return 'menu';
    };

    useEffect(() => {
        // Load stored user from localStorage if exists
        const storedUser = localStorage.getItem('msm_user');
        if (storedUser) {
            try {
                const user = JSON.parse(storedUser);
                if (user.sessionVersion === SESSION_VERSION) {
                    setCurrentUser(user);
                    if (page === 'login' || page === 'productionDashboard') {
                        setPage(getInitialPageForUser(user));
                    }
                } else {
                    localStorage.removeItem('msm_user');
                    setCurrentUser(null);
                    setPage('login');
                }
            } catch (e) {
                console.error("Failed to parse stored user", e);
                localStorage.removeItem('msm_user');
            }
        }

        // Check active Supabase session (for hybrid support)
        supabase.auth.getSession().then(({ data: { session } }) => {
            if (session?.user) {
                handleUserSession(session.user);
            }
            setLoading(false);
        });

        const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
            if (session?.user) {
                handleUserSession(session.user);
            } else if (!_event.includes('SIGNED_IN') && !localStorage.getItem('msm_user')) {
                // Only reset if no custom session exists either
                setCurrentUser(null);
                setPage('login');
            }
        });

        return () => subscription.unsubscribe();
    }, []);

    // Garantir inicialização da sessão única por aba/dispositivo
    const ensureActiveSessionLog = useCallback(async (user: User) => {
        if (!user || !user.id || user.id === 'local-admin-gestor') return;

        let sessionLogId = sessionStorage.getItem('msm_tab_session_log_id');
        if (!sessionLogId) {
            sessionLogId = generateId('log');
            sessionStorage.setItem('msm_tab_session_log_id', sessionLogId);
            localStorage.setItem('msm_session_log_id', sessionLogId);
        }

        const nowIso = new Date().toISOString();
        const pageFriendly = getPageFriendlyName(page);
        const deviceId = getDeviceId();
        const deviceInfo = getDeviceInfo();
        const focus = getFocusStatus();

        try {
            const { data: existing } = await supabase
                .from('user_access_logs')
                .select('id')
                .eq('id', sessionLogId)
                .maybeSingle();

            if (!existing) {
                const initialAction = {
                    action: `Acessou o sistema (${pageFriendly})`,
                    page: page,
                    timestamp: nowIso
                };
                const newLog = {
                    id: sessionLogId,
                    user_id: user.id,
                    username: user.username,
                    login_at: nowIso,
                    last_activity_at: nowIso,
                    duration_seconds: 0,
                    is_active: true,
                    device_id: deviceId,
                    device_info: deviceInfo,
                    current_page: pageFriendly,
                    focus_status: focus,
                    actions: [initialAction]
                };
                await supabase.from('user_access_logs').insert(newLog);
                setAccessLogs(prev => [mapToCamelCase(newLog) as UserAccessLog, ...prev.filter(l => l.id !== sessionLogId)]);

                // Incrementa contador de acessos também quando reabre sessão salva no celular/navegador
                try {
                    const { data: freshUser } = await supabase
                        .from('app_users')
                        .select('login_count')
                        .eq('id', user.id)
                        .maybeSingle();
                    const nextCount = (freshUser?.login_count || user.loginCount || 0) + 1;
                    await supabase
                        .from('app_users')
                        .update({
                            login_count: nextCount,
                            last_login_at: nowIso,
                            is_online: true,
                            last_seen_at: nowIso,
                            current_page: pageFriendly,
                            focus_status: focus,
                        })
                        .eq('id', user.id);
                    return;
                } catch {
                    // fallback abaixo
                }
            } else {
                await supabase
                    .from('user_access_logs')
                    .update({
                        last_activity_at: nowIso,
                        is_active: true,
                        current_page: pageFriendly,
                        focus_status: focus,
                        device_info: deviceInfo
                    })
                    .eq('id', sessionLogId);
            }

            // Atualiza pulso na tabela app_users
            await supabase
                .from('app_users')
                .update({
                    is_online: true,
                    last_seen_at: nowIso,
                    current_page: pageFriendly,
                    focus_status: focus
                })
                .eq('id', user.id);
        } catch (e) {
            console.error('Erro ao inicializar sessão de acesso:', e);
        }
    }, [page]);

    // Atualizar log da sessão no Supabase e estado local
    const updateSessionLogDb = async (sessionLogId: string, newAction?: any, customFocus?: 'active' | 'background' | 'idle') => {
        if (!currentUser || !currentUser.id || currentUser.id === 'local-admin-gestor') return;
        try {
            const nowIso = new Date().toISOString();
            const focus = customFocus || getFocusStatus();
            const pageFriendly = getPageFriendlyName(page);
            const deviceInfo = getDeviceInfo();

            const { data: existing } = await supabase
                .from('user_access_logs')
                .select('*')
                .eq('id', sessionLogId)
                .maybeSingle();

            if (existing) {
                const currentActions = Array.isArray(existing.actions) ? existing.actions : [];
                let updatedActions = currentActions;
                if (newAction) {
                    const lastAction = currentActions[currentActions.length - 1];
                    const lastText = typeof lastAction === 'string' ? lastAction : lastAction?.action;
                    if (lastText !== newAction.action) {
                        updatedActions = [...currentActions, newAction];
                    }
                }
                const startMs = new Date(existing.login_at).getTime();
                const durationSec = Math.max(0, Math.round((Date.now() - startMs) / 1000));

                await supabase
                    .from('user_access_logs')
                    .update({
                        last_activity_at: nowIso,
                        duration_seconds: durationSec,
                        is_active: true,
                        current_page: pageFriendly,
                        focus_status: focus,
                        device_info: deviceInfo,
                        actions: updatedActions
                    })
                    .eq('id', sessionLogId);
            }

            // Atualizar pulso do usuário na tabela app_users
            await supabase
                .from('app_users')
                .update({
                    is_online: true,
                    last_seen_at: nowIso,
                    current_page: pageFriendly,
                    focus_status: focus
                })
                .eq('id', currentUser.id);
        } catch (e) {
            // Silently handle
        }
    };

    const logUserAction = (actionText: string, pageKey?: string, details?: string) => {
        if (!currentUser || !currentUser.id || currentUser.id === 'local-admin-gestor') return;

        const sessionLogId = sessionStorage.getItem('msm_tab_session_log_id') || localStorage.getItem('msm_session_log_id');
        if (!sessionLogId) return;

        const nowIso = new Date().toISOString();
        const actionItem = {
            action: actionText,
            page: pageKey,
            details,
            timestamp: nowIso
        };

        setAccessLogs(prev => {
            return prev.map(log => {
                if (log.id === sessionLogId) {
                    const existingActions = Array.isArray(log.actions) ? log.actions : [];
                    const lastAction = existingActions[existingActions.length - 1];
                    const lastText = typeof lastAction === 'string' ? lastAction : (lastAction as any)?.action;
                    if (lastText === actionText) {
                        return {
                            ...log,
                            lastActivityAt: nowIso,
                            currentPage: getPageFriendlyName(pageKey || page)
                        };
                    }
                    const updatedActions = [...existingActions, actionItem];
                    const startMs = new Date(log.loginAt).getTime();
                    const durationSec = Math.max(0, Math.round((Date.now() - startMs) / 1000));
                    return {
                        ...log,
                        lastActivityAt: nowIso,
                        durationSeconds: durationSec,
                        currentPage: getPageFriendlyName(pageKey || page),
                        actions: updatedActions
                    };
                }
                return log;
            });
        });

        updateSessionLogDb(sessionLogId, actionItem);
    };

    // Inicialização da sessão quando usuário estiver carregado
    useEffect(() => {
        if (currentUser && currentUser.id && currentUser.id !== 'local-admin-gestor') {
            ensureActiveSessionLog(currentUser);
        }
    }, [currentUser?.id]);

    // Log de navegação de páginas do usuário
    useEffect(() => {
        if (!currentUser || !currentUser.id || page === 'login') return;
        const pageLabel = getPageFriendlyName(page);
        logUserAction(`Acessou ${pageLabel}`, page);
    }, [page]);

    // Heartbeat contínuo de presença e engajamento em tempo real (a cada 8s)
    useEffect(() => {
        if (!currentUser || !currentUser.id || currentUser.id === 'local-admin-gestor') return;

        const sendKeepaliveStatus = (status: 'active' | 'background' | 'idle') => {
            const supabaseUrl = (supabase as any).supabaseUrl;
            const supabaseKey = (supabase as any).supabaseKey;
            if (!supabaseUrl || !supabaseKey) return;
            const sessionLogId = sessionStorage.getItem('msm_tab_session_log_id') || localStorage.getItem('msm_session_log_id');
            const nowIso = new Date().toISOString();
            const pageFriendly = getPageFriendlyName(page);

            if (sessionLogId) {
                try {
                    fetch(`${supabaseUrl}/rest/v1/user_access_logs?id=eq.${sessionLogId}`, {
                        method: 'PATCH',
                        headers: {
                            'Content-Type': 'application/json',
                            'apikey': supabaseKey,
                            'Authorization': `Bearer ${supabaseKey}`
                        },
                        body: JSON.stringify({
                            last_activity_at: nowIso,
                            is_active: true,
                            current_page: pageFriendly,
                            focus_status: status
                        }),
                        keepalive: true
                    });
                } catch { }
            }

            try {
                fetch(`${supabaseUrl}/rest/v1/app_users?id=eq.${currentUser.id}`, {
                    method: 'PATCH',
                    headers: {
                        'Content-Type': 'application/json',
                        'apikey': supabaseKey,
                        'Authorization': `Bearer ${supabaseKey}`
                    },
                    body: JSON.stringify({
                        is_online: true,
                        last_seen_at: nowIso,
                        current_page: pageFriendly,
                        focus_status: status
                    }),
                    keepalive: true
                });
            } catch { }
        };

        const sendHeartbeat = (customFocus?: 'active' | 'background' | 'idle') => {
            const curSessionId = sessionStorage.getItem('msm_tab_session_log_id') || localStorage.getItem('msm_session_log_id');
            if (curSessionId) {
                updateSessionLogDb(curSessionId, undefined, customFocus);
            }
        };

        // Envia imediatamente com o estado real atual
        sendHeartbeat(getFocusStatus());

        // Heartbeat preciso a cada 8 segundos
        const interval = setInterval(() => {
            sendHeartbeat();
        }, 8000);

        // Detectar alteração de visibilidade (minimizar celular ou trocar de aba)
        const handleVisibility = () => {
            if (document.visibilityState === 'hidden') {
                // keepalive garante entrega no Android/iOS antes de congelar a aba
                sendKeepaliveStatus('background');
            } else {
                markUserInteraction();
                sendHeartbeat('active');
            }
        };

        const handleWindowFocus = () => {
            markUserInteraction();
            sendHeartbeat('active');
        };

        const handleWindowBlur = () => {
            // Trocou de janela no PC ou abriu outro app no celular
            sendKeepaliveStatus('background');
        };

        document.addEventListener('visibilitychange', handleVisibility);
        window.addEventListener('focus', handleWindowFocus);
        window.addEventListener('blur', handleWindowBlur);

        return () => {
            clearInterval(interval);
            document.removeEventListener('visibilitychange', handleVisibility);
            window.removeEventListener('focus', handleWindowFocus);
            window.removeEventListener('blur', handleWindowBlur);
        };
    }, [currentUser?.id, page]);

    // Encerramento de sessão ao fechar aba/navegador
    useEffect(() => {
        if (currentUser && currentUser.id && currentUser.id !== 'local-admin-gestor') {
            const handleBeforeUnload = () => {
                const supabaseUrl = (supabase as any).supabaseUrl;
                const supabaseKey = (supabase as any).supabaseKey;
                if (!supabaseUrl || !supabaseKey) return;

                const sessionLogId = sessionStorage.getItem('msm_tab_session_log_id') || localStorage.getItem('msm_session_log_id');
                const nowIso = new Date().toISOString();

                // 1. Atualizar user_access_logs com encerramento de sessão
                if (sessionLogId) {
                    const urlLog = `${supabaseUrl}/rest/v1/user_access_logs?id=eq.${sessionLogId}`;
                    try {
                        fetch(urlLog, {
                            method: 'PATCH',
                            headers: {
                                'Content-Type': 'application/json',
                                'apikey': supabaseKey,
                                'Authorization': `Bearer ${supabaseKey}`
                            },
                            body: JSON.stringify({
                                logout_at: nowIso,
                                last_activity_at: nowIso,
                                is_active: false,
                                focus_status: 'background'
                            }),
                            keepalive: true
                        });
                    } catch (e) { }
                }

                // 2. Atualizar app_users como offline
                const urlUser = `${supabaseUrl}/rest/v1/app_users?id=eq.${currentUser.id}`;
                try {
                    fetch(urlUser, {
                        method: 'PATCH',
                        headers: {
                            'Content-Type': 'application/json',
                            'apikey': supabaseKey,
                            'Authorization': `Bearer ${supabaseKey}`
                        },
                        body: JSON.stringify({
                            is_online: false,
                            last_seen_at: nowIso,
                            focus_status: 'background'
                        }),
                        keepalive: true
                    });
                } catch (e) { }
            };

            window.addEventListener('beforeunload', handleBeforeUnload);
            window.addEventListener('pagehide', handleBeforeUnload);

            return () => {
                window.removeEventListener('beforeunload', handleBeforeUnload);
                window.removeEventListener('pagehide', handleBeforeUnload);
                const sessionLogId = sessionStorage.getItem('msm_tab_session_log_id') || localStorage.getItem('msm_session_log_id');
                if (sessionLogId) {
                    supabase
                        .from('user_access_logs')
                        .update({ is_active: false, last_activity_at: new Date().toISOString(), logout_at: new Date().toISOString() })
                        .eq('id', sessionLogId)
                        .then();
                }
            };
        }
    }, [currentUser?.id]);

    const handleUserSession = (supabaseUser: any) => {
        const role = (supabaseUser.email?.includes('gestor') || supabaseUser.email?.includes('admin') || supabaseUser.email === 'matheusmiranda357@gmail.com') ? 'gestor' : 'user';

        const appUser: User = {
            id: supabaseUser.id,
            username: supabaseUser.email || 'Usuario',
            password: '',
            role: role,
            permissions: { trelica: true, trefila: true },
            sessionVersion: SESSION_VERSION
        };
        setCurrentUser(appUser);
        localStorage.setItem('msm_user', JSON.stringify(appUser));
        setPage(role === 'gestor' ? 'pcpBoard' : 'menu');
    };

    const handleLogin = async (username: string, password: string): Promise<void> => {
        try {
            // 1. Try Simple Auth (app_users table)
            const { data: usersFound, error: dbError } = await supabase
                .from('app_users')
                .select('*')
                .eq('username', username)
                .single();

            if (usersFound && usersFound.password === password) {
                const updatedFields = {
                    is_online: true,
                    login_count: (usersFound.login_count || 0) + 1,
                    last_login_at: new Date().toISOString()
                };

                try {
                    await supabase
                        .from('app_users')
                        .update(updatedFields)
                        .eq('id', usersFound.id);
                } catch (dbUpdateErr) {
                    console.error('Failed to update login statistics in Supabase:', dbUpdateErr);
                }

                const sessionLogId = generateId('log');
                sessionStorage.setItem('msm_tab_session_log_id', sessionLogId);
                localStorage.setItem('msm_session_log_id', sessionLogId);

                const targetPage = getInitialPageForUser(usersFound);
                const pageFriendly = getPageFriendlyName(targetPage);
                const deviceId = getDeviceId();
                const deviceInfo = getDeviceInfo();
                const focus = getFocusStatus();

                const initialAction = {
                    action: `Login no sistema (${pageFriendly})`,
                    page: targetPage,
                    timestamp: new Date().toISOString()
                };

                // Gravar log de acesso com identificação de dispositivo e ações
                const newAccessLog = {
                    id: sessionLogId,
                    user_id: usersFound.id,
                    username: usersFound.username,
                    login_at: new Date().toISOString(),
                    last_activity_at: new Date().toISOString(),
                    duration_seconds: 0,
                    is_active: true,
                    device_id: deviceId,
                    device_info: deviceInfo,
                    current_page: pageFriendly,
                    focus_status: focus,
                    actions: [initialAction]
                };
                try {
                    await supabase.from('user_access_logs').insert(newAccessLog);
                    setAccessLogs(prev => [mapToCamelCase(newAccessLog) as UserAccessLog, ...prev.filter(l => l.id !== sessionLogId)]);
                } catch (logErr) {
                    console.error('Failed to create user access log:', logErr);
                }

                const appUser = mapToCamelCase({
                    ...usersFound,
                    ...updatedFields,
                    lastSeenAt: new Date().toISOString(),
                    currentPage: pageFriendly,
                    focusStatus: focus
                }) as User;
                appUser.sessionVersion = SESSION_VERSION;

                setCurrentUser(appUser);
                localStorage.setItem('msm_user', JSON.stringify(appUser));
                setPage(targetPage as Page);
                showNotification(`Bem-vindo, ${appUser.username}!`, 'success');
                return;
            }

            // 2. Legacy/Admin Hardcoded Fallback
            if ((username.toLowerCase() === 'gestor' || username.toLowerCase() === 'matheusmiranda357@gmail.com') && password === '32727854') {
                const adminUser: User = {
                    id: 'local-admin-gestor',
                    username: 'Matheus Miranda',
                    password: '',
                    role: 'gestor',
                    permissions: { trelica: true, trefila: true },
                    sessionVersion: SESSION_VERSION
                };
                setCurrentUser(adminUser);
                localStorage.setItem('msm_user', JSON.stringify(adminUser));
                setPage('pcpBoard');
                showNotification('Login realizado com sucesso (Modo Gestor).', 'success');
                return;
            }

            showNotification('Usuário ou senha incorretos.', 'error');

        } catch (error: any) {
            console.error('Login error:', error);
            showNotification('Erro ao tentar realizar login. Verifique sua conexão.', 'error');
        }
    };

    const handleLogout = async (): Promise<void> => {
        const sessionLogId = sessionStorage.getItem('msm_tab_session_log_id') || localStorage.getItem('msm_session_log_id');
        if (sessionLogId) {
            try {
                const nowIso = new Date().toISOString();
                const { data: existing } = await supabase
                    .from('user_access_logs')
                    .select('*')
                    .eq('id', sessionLogId)
                    .single();
                if (existing) {
                    const startMs = new Date(existing.login_at).getTime();
                    const durationSec = Math.max(0, Math.round((Date.now() - startMs) / 1000));
                    const currentActions = Array.isArray(existing.actions) ? existing.actions : [];
                    await supabase
                        .from('user_access_logs')
                        .update({
                            logout_at: nowIso,
                            last_activity_at: nowIso,
                            duration_seconds: durationSec,
                            is_active: false,
                            focus_status: 'background',
                            actions: [...currentActions, { action: 'Desconectou (Logout)', page: 'logout', timestamp: nowIso }]
                        })
                        .eq('id', sessionLogId);
                }
            } catch (err) {
                console.error('Failed to update session logout:', err);
            }
            sessionStorage.removeItem('msm_tab_session_log_id');
            localStorage.removeItem('msm_session_log_id');
        }

        if (currentUser && currentUser.id && currentUser.id !== 'local-admin-gestor') {
            try {
                await supabase
                    .from('app_users')
                    .update({
                        is_online: false,
                        last_seen_at: new Date().toISOString(),
                        focus_status: 'background'
                    })
                    .eq('id', currentUser.id);
            } catch (err) {
                console.error('Failed to set user offline during logout:', err);
            }
        }
        localStorage.removeItem('msm_user');
        setCurrentUser(null);
        setPage('login');
    };



    // User Management
    const addUser = async (data: { username: string; password: string; permissions: Partial<Record<Page, boolean>>; role: string; employeeId?: string; allowedMachines?: string[] }) => {
        const newUser: User = {
            id: generateId('user'),
            username: data.username,
            password: data.password, // Storing simple password as requested
            role: (data.role as any) || 'user',
            permissions: data.permissions,
            employeeId: data.employeeId || null,
            allowedMachines: data.allowedMachines || [],
        };

        try {
            await insertItem<User>('app_users', newUser);
            setUsers(prev => [...prev, newUser]);
            showNotification('Usuário adicionado com sucesso!', 'success');
        } catch (error: any) {
            showNotification('Erro ao adicionar usuário: ' + (error.message || 'Erro desconhecido'), 'error');
        }
    };

    const updateUser = async (userId: string, data: Partial<User>) => {
        try {
            const sanitizedData = { ...data };
            if ('employeeId' in sanitizedData) {
                sanitizedData.employeeId = sanitizedData.employeeId || null;
            }
            await updateItem<User>('app_users', userId, sanitizedData);
            setUsers(prev => prev.map(u => u.id === userId ? { ...u, ...sanitizedData } : u));
            if (currentUser && currentUser.id === userId) {
                const updatedCurrentUser = { ...currentUser, ...sanitizedData };
                setCurrentUser(updatedCurrentUser);
                localStorage.setItem('currentUser', JSON.stringify(updatedCurrentUser));
            }
            showNotification('Usuário atualizado com sucesso!', 'success');
        } catch (error) {
            showNotification('Erro ao atualizar usuário.', 'error');
        }
    };

    const deleteUser = async (userId: string) => {
        try {
            await deleteItem('app_users', userId);
            setUsers(prev => prev.filter(u => u.id !== userId));
            showNotification('Usuário removido com sucesso!', 'success');
        } catch (error) {
            showNotification('Erro ao remover usuário.', 'error');
        }
    };

    const addGauge = async (data: Omit<StockGauge, 'id'>) => {
        try {
            const saved = await insertItem<StockGauge>('stock_gauges', data as StockGauge);
            setGauges(prev => [...prev, saved]);
            showNotification('Produto cadastrado e salvo no banco de dados com sucesso!', 'success');
        } catch (error) {
            console.error(error);
            showNotification('Erro ao cadastrar produto. Verifique se a tabela stock_gauges existe.', 'error');
        }
    };

    const deleteGauge = async (id: string) => {
        try {
            if (id.startsWith('default_')) {
                try {
                    const delStr = localStorage.getItem('deleted_default_gauges') || '[]';
                    const delList = JSON.parse(delStr);
                    if (!delList.includes(id)) {
                        delList.push(id);
                        localStorage.setItem('deleted_default_gauges', JSON.stringify(delList));
                    }
                } catch (e) {
                    console.warn(e);
                }
            } else {
                await deleteItem('stock_gauges', id);
            }
            setGauges(prev => prev.filter(g => g.id !== id));
            showNotification('Item removido com sucesso!', 'success');
        } catch (error) {
            console.error(error);
            setGauges(prev => prev.filter(g => g.id !== id));
            showNotification('Item removido com sucesso!', 'success');
        }
    };

    const updateGauge = async (id: string, data: Partial<StockGauge>) => {
        try {
            let savedOrUpdated: StockGauge | null = null;
            const isSyntheticId = id.startsWith('default_');

            if (isSyntheticId) {
                // Find existing item from current gauges or default lists
                const existing = gauges.find(g => g.id === id) ||
                    DefaultTrelicaGauges.find(t => (t.id || `default_tr_${t.productCode}`) === id) ||
                    DefaultElectrodeGauges.find(e => `default_el_${e.productCode}` === id) ||
                    DefaultSabaoGauges.find(s => `default_sb_${s.productCode}` === id) ||
                    DefaultAmarrilGauges.find(a => (a.id || `default_am_${a.productCode}`) === id) ||
                    DefaultMalhaGauges.find(m => (m.id || `default_ml_${m.productCode}`) === id);

                const itemToInsert: Omit<StockGauge, 'id'> = {
                    materialType: data.materialType || existing?.materialType || 'Malha',
                    gauge: data.gauge || existing?.gauge || '',
                    description: data.description !== undefined ? data.description : existing?.description,
                    productCode: data.productCode !== undefined ? data.productCode : existing?.productCode,
                    tamanho: data.tamanho || existing?.tamanho,
                    superior: data.superior || existing?.superior,
                    inferior: data.inferior || existing?.inferior,
                    senozoide: data.senozoide || existing?.senozoide,
                    peso_final: data.peso_final || existing?.peso_final,
                    peso_superior: data.peso_superior || existing?.peso_superior,
                    peso_inferior: data.peso_inferior || existing?.peso_inferior,
                    peso_senozoide: data.peso_senozoide || existing?.peso_senozoide,
                    longitudinal: data.longitudinal || (existing as any)?.longitudinal,
                    transversal: data.transversal || (existing as any)?.transversal,
                    linearMeters: data.linearMeters || (existing as any)?.linearMeters,
                    meshSpacing: data.meshSpacing || (existing as any)?.meshSpacing,
                    panelDimensions: data.panelDimensions || (existing as any)?.panelDimensions,
                    peso_peca: data.peso_peca || (existing as any)?.peso_peca
                };

                savedOrUpdated = await insertItem<StockGauge>('stock_gauges', itemToInsert as StockGauge);

                // Track this synthetic ID as overridden so it doesn't duplicate
                try {
                    const replacedStr = localStorage.getItem('overridden_default_gauges') || '[]';
                    const replacedList = JSON.parse(replacedStr);
                    if (!replacedList.includes(id)) {
                        replacedList.push(id);
                        localStorage.setItem('overridden_default_gauges', JSON.stringify(replacedList));
                    }
                } catch (e) {
                    console.warn(e);
                }

                // Replace the synthetic item in state with the real DB-saved item
                setGauges(prev => {
                    const filtered = prev.filter(g => g.id !== id);
                    return [...filtered, savedOrUpdated!];
                });
            } else {
                savedOrUpdated = await updateItem<StockGauge>('stock_gauges', id, data);
                setGauges(prev => prev.map(g => g.id === id ? { ...g, ...savedOrUpdated } : g));
            }

            // If it's a Treliça, also sync to trelica_models table (if exists) and localStorage
            if ((savedOrUpdated?.materialType || data.materialType) === 'Treliça') {
                const trData = {
                    cod: data.productCode || savedOrUpdated?.productCode || '',
                    modelo: data.description || savedOrUpdated?.description || '',
                    tamanho: data.tamanho || savedOrUpdated?.tamanho || (savedOrUpdated?.gauge || '').replace(/\D/g, '') || '12',
                    superior: data.superior || savedOrUpdated?.superior || '',
                    inferior: data.inferior || savedOrUpdated?.inferior || '',
                    senozoide: data.senozoide || savedOrUpdated?.senozoide || '',
                    peso_final: data.peso_final || savedOrUpdated?.peso_final || '',
                    peso_superior: data.peso_superior || savedOrUpdated?.peso_superior || '',
                    peso_inferior: data.peso_inferior || savedOrUpdated?.peso_inferior || '',
                    peso_senozoide: data.peso_senozoide || savedOrUpdated?.peso_senozoide || ''
                };
                try {
                    await supabase.from('trelica_models').upsert([trData], { onConflict: 'cod' });
                } catch (e) { }
                try {
                    const cachedStr = localStorage.getItem('cached_trelica_models');
                    let list = cachedStr ? JSON.parse(cachedStr) : [];
                    const idx = list.findIndex((m: any) => (trData.cod && m.cod === trData.cod) || (m.modelo === trData.modelo && m.tamanho === trData.tamanho));
                    if (idx >= 0) {
                        list[idx] = { ...list[idx], ...trData, pesoFinal: trData.peso_final };
                    } else {
                        list.push({ id: String(Date.now()), ...trData, pesoFinal: trData.peso_final });
                    }
                    localStorage.setItem('cached_trelica_models', JSON.stringify(list));
                } catch (e) { }
            }

            // Sincroniza automaticamente a descrição e código atualizados com todos os lotes deste produto no estoque
            const previousGauge = gauges.find(g => g.id === id);
            const oldCode = previousGauge?.productCode;
            const targetMaterial = data.materialType || savedOrUpdated?.materialType || previousGauge?.materialType;
            const targetGauge = previousGauge?.gauge || data.gauge || savedOrUpdated?.gauge;
            const newDesc = data.description !== undefined ? data.description : savedOrUpdated?.description;
            const newCode = data.productCode !== undefined ? data.productCode : savedOrUpdated?.productCode;
            const newGauge = data.gauge !== undefined ? data.gauge : savedOrUpdated?.gauge;

            if (targetMaterial && (newDesc !== undefined || newCode !== undefined || newGauge !== undefined)) {
                const gaugeVariations = targetGauge ? Array.from(new Set([
                    targetGauge,
                    targetGauge.replace('.', ','),
                    targetGauge.replace(',', '.')
                ])) : [];

                setStock(prev => prev.map(item => {
                    const matchesCode = Boolean(oldCode && item.productCode === oldCode);
                    const matchesGauge = Boolean(
                        item.materialType === targetMaterial &&
                        targetGauge &&
                        gaugeVariations.includes(item.bitola) &&
                        (!oldCode || item.productCode === oldCode || !item.productCode)
                    );

                    if (matchesCode || matchesGauge) {
                        return {
                            ...item,
                            description: newDesc !== undefined ? newDesc : item.description,
                            productCode: newCode !== undefined ? newCode : item.productCode,
                            bitola: newGauge !== undefined ? newGauge : item.bitola
                        };
                    }
                    return item;
                }));

                try {
                    const stockItemUpdates: any = {};
                    if (newDesc !== undefined) stockItemUpdates.description = newDesc;
                    if (newCode !== undefined) stockItemUpdates.product_code = newCode;
                    if (newGauge !== undefined) stockItemUpdates.bitola = newGauge;

                    if (Object.keys(stockItemUpdates).length > 0) {
                        if (oldCode) {
                            await supabase.from('stock_items')
                                .update(stockItemUpdates)
                                .eq('product_code', oldCode);
                        }
                        if (targetMaterial && targetGauge) {
                            for (const gVar of gaugeVariations) {
                                await supabase.from('stock_items')
                                    .update(stockItemUpdates)
                                    .eq('material_type', targetMaterial)
                                    .eq('bitola', gVar);
                            }
                        }
                    }
                } catch (err) {
                    console.warn('Erro ao atualizar descrição nos lotes de estoque:', err);
                }
            }

            showNotification('Produto atualizado e salvo com sucesso!', 'success');
        } catch (error: any) {
            console.error('Erro ao atualizar produto:', error);
            setGauges(prev => {
                const exists = prev.some(g => g.id === id);
                if (exists) {
                    return prev.map(g => g.id === id ? { ...g, ...data } : g);
                }
                return [...prev, { id, ...data } as StockGauge];
            });
            showNotification('Produto atualizado localmente!', 'info');
        }
    };

    const restoreDefaultGauges = async () => {
        if (!confirm('Deseja restaurar todas as bitolas, insumos, eletrodos e modelos de treliça padrão no banco de dados?')) return;

        try {
            localStorage.removeItem('deleted_default_gauges');
            localStorage.removeItem('overridden_default_gauges');

            const defaults: Array<Omit<StockGauge, 'id'>> = [
                ...FioMaquinaBitolaOptions.map(g => ({ materialType: 'Fio Máquina' as MaterialType, gauge: g, description: `Fio Máquina ${g.replace('.', ',')}mm` })),
                ...CA60BitolaOptions.map(g => ({ materialType: 'CA-60' as MaterialType, gauge: g, description: `CA-60 ${g.replace('.', ',')}mm` })),
                ...DefaultElectrodeGauges.map(e => ({ materialType: e.materialType, gauge: e.gauge, productCode: e.productCode, description: e.description })),
                ...DefaultSabaoGauges.map(s => ({ materialType: s.materialType, gauge: s.gauge, productCode: s.productCode, description: s.description })),
                ...DefaultAmarrilGauges.map(a => ({
                    materialType: 'Amarril' as MaterialType,
                    gauge: a.gauge,
                    productCode: a.productCode,
                    description: a.description,
                    peso_peca: a.peso_peca,
                    peso_final: a.peso_peca
                })),
                ...DefaultTrelicaGauges.map(t => ({
                    materialType: 'Treliça' as MaterialType,
                    gauge: t.gauge,
                    productCode: t.productCode,
                    description: t.description,
                    tamanho: t.tamanho,
                    superior: t.superior,
                    inferior: t.inferior,
                    senozoide: t.senozoide,
                    peso_final: t.peso_final,
                    peso_superior: t.peso_superior,
                    peso_inferior: t.peso_inferior,
                    peso_senozoide: t.peso_senozoide
                })),
                ...DefaultMalhaGauges.map(m => ({
                    materialType: 'Malha' as MaterialType,
                    gauge: m.gauge,
                    productCode: m.productCode,
                    description: m.description,
                    longitudinal: m.longitudinal,
                    transversal: m.transversal,
                    linearMeters: m.linearMeters,
                    meshSpacing: m.meshSpacing,
                    panelDimensions: m.panelDimensions,
                    peso_peca: m.peso_peca,
                    peso_final: m.peso_peca
                }))
            ];

            let addedCount = 0;
            for (const item of defaults) {
                // Check if exists in current gauges state
                const alreadyExists = gauges.some(g =>
                    g.materialType === item.materialType &&
                    ((item.productCode && g.productCode === item.productCode) ||
                        (item.materialType === 'Treliça' && g.description === item.description && (g.tamanho === item.tamanho || g.gauge === item.gauge)) ||
                        (item.materialType !== 'Treliça' && g.gauge === item.gauge && (g.description === item.description || !item.productCode)))
                );

                if (alreadyExists) continue;

                try {
                    const saved = await insertItem<StockGauge>('stock_gauges', item as StockGauge);
                    setGauges(prev => [...prev, saved]);
                    addedCount++;
                } catch (e) {
                    console.warn('Skipping or error adding gauge', item, e);
                }
            }

            if (addedCount > 0) {
                showNotification(`${addedCount} novos produtos padrão salvos no banco de dados com sucesso!`, 'success');
            } else {
                showNotification('Todos os produtos padrão já estão cadastrados no banco de dados.', 'info');
            }
        } catch (error) {
            console.error(error);
            showNotification('Erro ao restaurar padrões.', 'error');
        }
    };

    // Stock Control
    const addConference = async (data: ConferenceData) => {
        // Prevent duplicate conference number
        if (conferences.some(c => c.conferenceNumber === data.conferenceNumber)) {
            throw new Error('Esta conferência já foi registrada no sistema!');
        }

        try {
            // Filter out 'lots' array before saving to conferences table
            // This prevents errors if the table doesn't have a JSONB 'lots' column
            const { lots, ...conferenceHeader } = data;
            await insertItem<any>('conferences', conferenceHeader);

            // Also add stock items from conference
            const newStockItems: StockItem[] = data.lots.map(lot => ({
                id: generateId('STOCK'),
                entryDate: data.entryDate,
                supplier: lot.supplier || data.supplier,
                nfe: data.nfe,
                conferenceNumber: data.conferenceNumber,
                internalLot: lot.internalLot,
                supplierLot: (lot as any).supplierLot || '',
                runNumber: lot.runNumber,
                steelType: (lot.materialType === 'Eletrodos Treliças' || lot.materialType === 'Sabão') ? '' : (lot.steelType || '1006'),
                materialType: lot.materialType,
                bitola: lot.bitola,
                productCode: lot.productCode || '',
                description: lot.description || '',
                labelWeight: lot.labelWeight,
                initialQuantity: lot.labelWeight,
                remainingQuantity: lot.labelWeight,
                quantity: lot.quantity,
                status: 'Disponível',
                history: [{
                    type: 'Entrada',
                    date: new Date().toISOString(),
                    details: {
                        action: 'Conferência de Recebimento',
                        weight: lot.labelWeight,
                        quantity: lot.quantity,
                    }
                }]
            }));

            for (const item of newStockItems) {
                await insertItem<StockItem>('stock_items', item);
            }

            // Atualizar estado local imediatamente para não depender do delay do Realtime
            setConferences(prev => [...prev, data as ConferenceData]);
            setStock(prev => [...prev, ...newStockItems]);

            showNotification('Conferência salva com sucesso!', 'success');
        } catch (error: any) {
            console.error('Error adding conference:', error);
            throw new Error(error.message || 'Erro ao salvar conferência no banco de dados.');
        }
    };

    const editConference = async (conferenceNumber: string, updatedData: ConferenceData) => {
        try {
            // Find the conference
            const conference = conferences.find(c => c.conferenceNumber === conferenceNumber);
            if (!conference) {
                showNotification('Conferência não encontrada.', 'error');
                return;
            }

            // Get all stock items from this conference
            const conferenceStockItems = stock.filter(item => item.conferenceNumber === conferenceNumber);

            // Build a map of existing lot states to preserve status info where possible
            const existingLotMap = new Map<string, StockItem>();
            conferenceStockItems.forEach(item => {
                existingLotMap.set(item.internalLot.trim().toLowerCase(), item);
            });

            // Delete all old stock items associated with this conference directly from DB
            await deleteItemByColumn('stock_items', 'conference_number', conferenceNumber);

            // Update conference using conference_number column
            // Filter out 'lots' array to avoid DB errors
            const { lots, ...conferenceHeader } = updatedData;
            await updateItemByColumn<any>('conferences', 'conference_number', conferenceNumber, conferenceHeader);

            // Create new stock items, preserving status of lots that existed before
            const newStockItems: StockItem[] = updatedData.lots.map(lot => {
                const key = lot.internalLot.trim().toLowerCase();
                const existingItem = existingLotMap.get(key);

                return {
                    id: existingItem?.id || generateId('STOCK'),
                    entryDate: updatedData.entryDate,
                    supplier: lot.supplier || updatedData.supplier,
                    nfe: updatedData.nfe,
                    conferenceNumber: updatedData.conferenceNumber,
                    internalLot: lot.internalLot,
                    supplierLot: '', // No longer used
                    runNumber: lot.runNumber,
                    steelType: lot.steelType || '1006',
                    materialType: lot.materialType,
                    bitola: lot.bitola,
                    productCode: lot.productCode || existingItem?.productCode || '',
                    description: lot.description || existingItem?.description || '',
                    labelWeight: lot.labelWeight,
                    initialQuantity: lot.labelWeight,
                    remainingQuantity: existingItem?.remainingQuantity ?? lot.labelWeight,
                    quantity: lot.quantity ?? existingItem?.quantity,
                    status: existingItem?.status ?? 'Disponível',
                    history: [...(existingItem?.history || []), {
                        type: 'Entrada (Editada)',
                        date: new Date().toISOString(),
                        details: {
                            action: 'Conferência Editada',
                            weight: lot.labelWeight,
                            quantity: lot.quantity ?? existingItem?.quantity,
                        }
                    }],
                    productionOrderIds: existingItem?.productionOrderIds,
                    location: existingItem?.location,
                    lastAuditDate: existingItem?.lastAuditDate,
                    auditObservation: existingItem?.auditObservation,
                };
            });

            for (const item of newStockItems) {
                await insertItem<StockItem>('stock_items', item);
            }

            // Atualizar localmente
            setConferences(prev => prev.map(c => c.conferenceNumber === conferenceNumber ? updatedData : c));
            setStock(prev => [...prev.filter(s => s.conferenceNumber !== conferenceNumber), ...newStockItems]);

            showNotification('Conferência editada com sucesso!', 'success');
        } catch (error: any) {
            console.error('Error editing conference:', error);
            showNotification(`Erro ao editar conferência: ${error.message || error} `, 'error');
        }
    };

    const deleteConference = async (conferenceNumber: string) => {
        try {
            // Get all stock items from this conference
            const conferenceStockItems = stock.filter(item => item.conferenceNumber === conferenceNumber);

            // Check if any lot is in use
            const lotsInUse = conferenceStockItems.filter(item =>
                item.status !== 'Disponível' &&
                item.status !== 'Disponível - Suporte Treliça'
            );

            if (lotsInUse.length > 0) {
                showNotification('Não é possível excluir: alguns lotes estão em uso na produção.', 'error');
                return;
            }

            // Delete all stock items associated with this conference directly from DB
            await deleteItemByColumn('stock_items', 'conference_number', conferenceNumber);

            // Delete conference itself
            await deleteItemByColumn('conferences', 'conference_number', conferenceNumber);

            // Atualizar localmente
            setConferences(prev => prev.filter(c => c.conferenceNumber !== conferenceNumber));
            setStock(prev => prev.filter(s => s.conferenceNumber !== conferenceNumber));

            showNotification('Conferência excluída com sucesso!', 'success');
        } catch (error: any) {
            console.error('Error deleting conference:', error);
            showNotification(`Erro ao excluir conferência: ${error.message || error} `, 'error');
        }
    };
    const addStockItem = async (item: StockItem) => {
        try {
            return await insertItem<StockItem>('stock_items', item);
        } catch (error) {
            showNotification('Erro ao adicionar item ao estoque.', 'error');
            return null;
        }
    };

    const updateStockItem = async (id: string, updates: Partial<StockItem>) => {
        try {
            const existing = stock.find(s => s.id === id);
            await updateItem<StockItem>('stock_items', id, updates);
            const lotLabel = existing?.internalLot || updates.internalLot || id;
            const statusPart = updates.status ? `Status: ${updates.status}` : '';
            const qtyPart = updates.remainingQuantity !== undefined ? `Saldo: ${updates.remainingQuantity}kg` : '';
            const details = [statusPart, qtyPart].filter(Boolean).join(' • ') || 'Dados do lote atualizados';
            const verb = updates.status && ['Consumido', 'Encerrado', 'Transferido'].includes(updates.status)
                ? `Encerrou/Finalizou lote #${lotLabel}`
                : `Editou lote #${lotLabel}`;
            logUserAction(verb, 'stock', details);
        } catch (error) {
            showNotification('Erro ao atualizar item do estoque.', 'error');
        }
    };
    const deleteStockItem = async (id: string) => {
        try {
            const existing = stock.find(s => s.id === id);
            await deleteItem('stock_items', id);
            logUserAction(
                `Excluiu lote #${existing?.internalLot || id}`,
                'stock',
                existing ? `${existing.materialType} • ${existing.bitola}` : undefined
            );
            showNotification('Lote removido com sucesso!', 'success');
        } catch (error) {
            showNotification('Erro ao remover lote.', 'error');
        }
    };







    const createTransfer = async (destinationSector: string, lotsToTransfer: Map<string, number>): Promise<TransferRecord | null> => {
        if (!currentUser) return null;

        const transferredLotsInfo: TransferredLotInfo[] = [];
        const updates: { id: string, changes: Partial<StockItem> }[] = [];

        // Calculate updates first
        for (const item of stock) {
            if (lotsToTransfer.has(item.id)) {
                const transferQty = lotsToTransfer.get(item.id)!;
                if (transferQty > item.remainingQuantity || transferQty <= 0) continue;

                const remaining = item.remainingQuantity - transferQty;
                const newStatus = remaining <= 0 ? 'Transferido' : item.status;

                const newHistory = [...(item.history || []), {
                    type: `Transferência para ${destinationSector} `,
                    date: new Date().toISOString(),
                    details: {
                        'Quantidade Transferida': `${transferQty.toFixed(2)} kg`,
                        'Operador': currentUser.username,
                    }
                }];

                updates.push({
                    id: item.id,
                    changes: {
                        remainingQuantity: remaining,
                        status: newStatus as any,
                        history: newHistory
                    }
                });

                transferredLotsInfo.push({
                    lotId: item.id,
                    internalLot: item.internalLot,
                    materialType: item.materialType,
                    bitola: item.bitola,
                    transferredQuantity: transferQty,
                });
            }
        }

        if (transferredLotsInfo.length === 0) {
            showNotification('Nenhuma quantidade válida para transferir.', 'error');
            return null;
        }

        const newTransferRecord: TransferRecord = {
            id: String(transfers.length + 1),
            date: new Date().toISOString(),
            operator: currentUser.username,
            destinationSector,
            transferredLots: transferredLotsInfo,
        };

        try {
            // Save transfer record
            const savedTransfer = await insertItem<TransferRecord>('transfers', newTransferRecord);

            // Update stock items
            for (const update of updates) {
                await updateItem<StockItem>('stock_items', update.id, update.changes);
            }

            logUserAction(
                `Transferiu ${transferredLotsInfo.length} lote(s) para ${destinationSector}`,
                'stockTransfer',
                transferredLotsInfo.map(l => `#${l.internalLot} (${l.transferredQuantity}kg)`).join(', ').slice(0, 160)
            );
            showNotification('Transferência realizada com sucesso!', 'success');
            return savedTransfer;
        } catch (error) {
            showNotification('Erro ao realizar transferência.', 'error');
            return null;
        }
    };

    const createFinishedGoodsTransfer = async (data: { destinationSector: string; otherDestination?: string; items: Map<string, number>; withdrawPhysicalNow?: boolean }): Promise<FinishedGoodsTransferRecord | null> => {
        if (!currentUser) return null;

        const transferredItems: TransferredFinishedGoodInfo[] = [];
        const finishedGoodsUpdates: { id: string, changes: Partial<FinishedProductItem> }[] = [];
        const pontasUpdates: { id: string, changes: Partial<PontaItem> }[] = [];

        // Process Finished Goods
        for (const item of finishedGoods) {
            if (data.items.has(item.id)) {
                const transferQty = data.items.get(item.id)!;

                // Valida limite de estoque físico disponível (físico total - pendente de retirada)
                const availablePhys = (item.physicalQuantity || 0) - (item.pendingTransferQuantity || 0);
                if (transferQty > availablePhys) {
                    showNotification(`Erro: Quantidade a transferir para ${item.model} (${transferQty} pçs) excede o saldo físico disponível (${availablePhys} pçs).`, 'error');
                    return null;
                }

                const weightPerPiece = item.totalWeight / item.quantity;
                const transferredWeight = weightPerPiece * transferQty;

                transferredItems.push({
                    productId: item.id,
                    productType: item.productType,
                    model: item.model,
                    size: item.size,
                    transferredQuantity: transferQty,
                    totalWeight: transferredWeight,
                });

                const newQuantity = item.quantity - transferQty;
                const movement: StockMovement = {
                    id: Math.random().toString(36).substring(2, 11),
                    date: new Date().toISOString(),
                    type: data.withdrawPhysicalNow ? 'out' : 'transfer',
                    from: 'virtual',
                    to: data.withdrawPhysicalNow ? 'out' : 'physical',
                    quantity: transferQty,
                    operator: currentUser.username,
                    observations: data.withdrawPhysicalNow
                        ? `[Setor: ${data.destinationSector}] Transferência e retirada imediata`
                        : `[Setor: ${data.destinationSector}] Transferência reservada (Aguardando Retirada)`
                };
                const newHistory = [...(item.movementHistory || []), movement];

                if (data.withdrawPhysicalNow) {
                    const newPhysical = Math.max(0, (item.physicalQuantity || 0) - transferQty);
                    finishedGoodsUpdates.push({
                        id: item.id,
                        changes: {
                            quantity: newQuantity > 0 ? newQuantity : 0,
                            totalWeight: newQuantity > 0 ? item.totalWeight - transferredWeight : 0,
                            status: newQuantity > 0 ? item.status : 'Transferido',
                            physicalQuantity: newPhysical,
                            movementHistory: newHistory
                        }
                    });
                } else {
                    const newPending = (item.pendingTransferQuantity || 0) + transferQty;
                    finishedGoodsUpdates.push({
                        id: item.id,
                        changes: {
                            quantity: newQuantity > 0 ? newQuantity : 0,
                            totalWeight: newQuantity > 0 ? item.totalWeight - transferredWeight : 0,
                            status: newQuantity > 0 ? item.status : 'Transferido',
                            pendingTransferQuantity: newPending,
                            movementHistory: newHistory
                        }
                    });
                }
            }
        }

        // Process Pontas
        for (const item of pontasStock) {
            if (data.items.has(item.id)) {
                const transferQty = data.items.get(item.id)!;

                // Valida limite de estoque físico disponível
                const availablePhys = (item.physicalQuantity || 0) - (item.pendingTransferQuantity || 0);
                if (transferQty > availablePhys) {
                    showNotification(`Erro: Quantidade a transferir para ponta ${item.model} (${transferQty} pçs) excede o saldo físico disponível (${availablePhys} pçs).`, 'error');
                    return null;
                }

                const weightPerPiece = item.totalWeight / item.quantity;
                const transferredWeight = weightPerPiece * transferQty;

                transferredItems.push({
                    productId: item.id,
                    productType: item.productType,
                    model: item.model,
                    size: item.size,
                    transferredQuantity: transferQty,
                    totalWeight: transferredWeight,
                });

                const newQuantity = item.quantity - transferQty;
                const movement: StockMovement = {
                    id: Math.random().toString(36).substring(2, 11),
                    date: new Date().toISOString(),
                    type: data.withdrawPhysicalNow ? 'out' : 'transfer',
                    from: 'virtual',
                    to: data.withdrawPhysicalNow ? 'out' : 'physical',
                    quantity: transferQty,
                    operator: currentUser.username,
                    observations: data.withdrawPhysicalNow
                        ? `[Setor: ${data.destinationSector}] Transferência e retirada imediata`
                        : `[Setor: ${data.destinationSector}] Transferência reservada (Aguardando Retirada)`
                };
                const newHistory = [...(item.movementHistory || []), movement];

                if (data.withdrawPhysicalNow) {
                    const newPhysical = Math.max(0, (item.physicalQuantity || 0) - transferQty);
                    pontasUpdates.push({
                        id: item.id,
                        changes: {
                            quantity: newQuantity > 0 ? newQuantity : 0,
                            totalWeight: newQuantity > 0 ? item.totalWeight - transferredWeight : 0,
                            status: newQuantity > 0 ? item.status : 'Transferido',
                            physicalQuantity: newPhysical,
                            movementHistory: newHistory
                        }
                    });
                } else {
                    const newPending = (item.pendingTransferQuantity || 0) + transferQty;
                    pontasUpdates.push({
                        id: item.id,
                        changes: {
                            quantity: newQuantity > 0 ? newQuantity : 0,
                            totalWeight: newQuantity > 0 ? item.totalWeight - transferredWeight : 0,
                            status: newQuantity > 0 ? item.status : 'Transferido',
                            pendingTransferQuantity: newPending,
                            movementHistory: newHistory
                        }
                    });
                }
            }
        }

        if (transferredItems.length === 0) {
            showNotification('Nenhum item válido para transferir.', 'error');
            return null;
        }

        const newTransferRecord: FinishedGoodsTransferRecord = {
            id: generateId('transf-pa'),
            date: new Date().toISOString(),
            operator: currentUser.username,
            destinationSector: data.destinationSector,
            otherDestination: data.otherDestination,
            transferredItems,
        };

        try {
            const savedTransfer = await insertItem<FinishedGoodsTransferRecord>('finished_goods_transfers', newTransferRecord);

            for (const update of finishedGoodsUpdates) {
                await updateItem<FinishedProductItem>('finished_goods', update.id, update.changes);
            }
            for (const update of pontasUpdates) {
                await updateItem<PontaItem>('pontas_stock', update.id, update.changes);
            }

            showNotification('Transferência de produto acabado realizada com sucesso!', 'success');
            return savedTransfer;
        } catch (error) {
            showNotification('Erro ao realizar transferência.', 'error');
            return null;
        }
    };

    const addProductionOrder = async (orderData: Omit<ProductionOrderData, 'id' | 'status' | 'creationDate'>) => {
        const { isGhostOrder, inputBitola, trelicaSuperior, trelicaInferior, trelicaSinusoide, os_items, operator, ...orderDataToSave } = orderData as any;

        // Build initial operator logs if provided
        let initialOperatorLogs = orderDataToSave.operatorLogs || [];
        if (isGhostOrder && initialOperatorLogs.length === 0) {
            initialOperatorLogs = [{ operator: 'GHOST_ORDER_FLAG', action: inputBitola || '', startTime: new Date().toISOString() }];
        } else if (operator && initialOperatorLogs.length === 0) {
            initialOperatorLogs = [{ operator, action: 'Criada no PCP', startTime: new Date().toISOString() }];
        }

        const newOrder: Record<string, any> = {
            ...orderDataToSave,
            // id is NOT set here to allow insertItem to generate a proper UUID for Supabase
            status: 'pending',
            creationDate: new Date().toISOString(),
            downtimeEvents: orderDataToSave.downtimeEvents || [],
            processedLots: orderDataToSave.processedLots || [],
            operatorLogs: initialOperatorLogs,
            weighedPackages: orderDataToSave.weighedPackages || [],
            pontas: orderDataToSave.pontas || [],
            // Preserve ghost/desbobinadeira fields
            isGhostOrder: isGhostOrder ?? false,
            inputBitola: inputBitola || null,
            trelicaSuperior: trelicaSuperior || orderDataToSave.trelicaSuperior || null,
            trelicaInferior: trelicaInferior || orderDataToSave.trelicaInferior || null,
            trelicaSinusoide: trelicaSinusoide || orderDataToSave.trelicaSinusoide || null,
            // Ensure quantityToProduce defaults to 0 if not provided (Desbobinadeira doesn't use it)
            quantityToProduce: orderDataToSave.quantityToProduce ?? 0,
            // os_items: store directly (already extracted to avoid mapToSnakeCase double-converting)
            osItems: os_items || orderDataToSave.osItems || null,
        };

        try {
            const savedOrder = await insertItem<ProductionOrderData>('production_orders', newOrder);

            // CRITICAL: Immediately update local state so the order is immediately visible everywhere without needing a page refresh
            setProductionOrders(prev => [savedOrder, ...prev.filter(o => o.id !== savedOrder.id)]);

            // Update stock items status
            if (!orderData.isGhostOrder) {
                if (savedOrder.machine.startsWith('Trefila') || savedOrder.machine.startsWith('Desbobinadeira')) {
                    const lotIds = savedOrder.selectedLotIds as string[];
                    if (Array.isArray(lotIds)) {
                        for (const lotId of lotIds) {
                            const stockItem = stock.find(s => s.id === lotId);
                            if (stockItem) {
                                await updateItem<StockItem>('stock_items', lotId, {
                                    status: `Em Produção - ${savedOrder.machine}`,
                                    productionOrderIds: [...(stockItem.productionOrderIds || []), savedOrder.id]
                                });
                            }
                        }
                    }
                } else if (savedOrder.machine.startsWith('Treliça')) {
                    const lots = savedOrder.selectedLotIds as TrelicaSelectedLots;
                    if (lots && typeof lots === 'object') {
                        const lotRoleMap = new Map<string, string>();

                        const assignRole = (ids: string | string[] | undefined, role: string) => {
                            if (!ids) return;
                            if (Array.isArray(ids)) {
                                ids.forEach(id => {
                                    if (id) lotRoleMap.set(String(id).trim(), role);
                                });
                            } else {
                                if (ids) lotRoleMap.set(String(ids).trim(), role);
                            }
                        };

                        assignRole(lots.allSuperior || lots.superior, 'Superior');
                        assignRole(lots.allInferiorLeft || lots.inferior1, 'Inferior Esq.');
                        assignRole(lots.allInferiorRight || lots.inferior2, 'Inferior Dir.');
                        assignRole(lots.allSenozoideLeft || lots.senozoide1, 'Senozoide Esq.');
                        assignRole(lots.allSenozoideRight || lots.senozoide2, 'Senozoide Dir.');

                        for (const [lotId, role] of lotRoleMap.entries()) {
                            const stockItem = stock.find(s => s.id === lotId);
                            if (stockItem) {
                                await updateItem<StockItem>('stock_items', lotId, {
                                    status: 'Em Produção - Treliça',
                                    location: role,
                                    productionOrderIds: [...(stockItem.productionOrderIds || []), savedOrder.id]
                                });
                            }
                        }
                    }
                }
            }

            logUserAction(
                `Criou OP #${savedOrder.orderNumber} (${savedOrder.machine})`,
                'productionOrder',
                `${savedOrder.trelicaModel || savedOrder.malhaModel || savedOrder.targetBitola || ''} • Qtd: ${savedOrder.quantityToProduce || 0}`
            );
            showNotification('Ordem de produção criada com sucesso!', 'success');
            return savedOrder;
        } catch (error: any) {
            console.error('Error creating production order:', error);
            const detail = error?.message || error?.details || error?.hint || JSON.stringify(error);
            showNotification(`Erro ao criar ordem de produção: ${detail}`, 'error');
            throw error;
        }
    };

    const updateProductionOrder = async (orderId: string, updates: Partial<ProductionOrderData>) => {
        try {
            const existing = productionOrders.find(o => o.id === orderId);
            const updatedOrder = await updateItem<ProductionOrderData>('production_orders', orderId, updates);
            setProductionOrders(prev => prev.map(o => o.id === orderId ? updatedOrder : o));
            const opNum = updatedOrder?.orderNumber || existing?.orderNumber || orderId;
            const isClosing = updates.status === 'completed' || updates.status === 'Finalizado';
            logUserAction(
                isClosing ? `Encerrou OP #${opNum}` : `Editou OP #${opNum}`,
                page,
                `${existing?.machine || ''}${updates.status ? ` • Status: ${updates.status}` : ''}`.trim()
            );
            showNotification('Ordem de produção atualizada com sucesso!', 'success');
        } catch (error: any) {
            console.error('Erro ao atualizar ordem de produção:', error);
            showNotification(`Erro ao atualizar ordem de produção: ${error?.message || error}`, 'error');
            throw error;
        }
    };

    const deleteProductionOrder = async (orderId: string) => {
        try {
            const orderToDelete = productionOrders.find(o => o.id === orderId);
            if (!orderToDelete) return;

            if (!window.confirm(`⚠️ EXCLUSÃO DEFINITIVA: Tem certeza que deseja remover a ordem ${orderToDelete.orderNumber}? Isso apagará permanentemente todos os registros vinculados (relatórios, pesagens, etc).`)) {
                return;
            }

            // 1. Collect all lot IDs to restore their status in stock
            let lotIds: string[] = [];
            const rawSelected = orderToDelete.selectedLotIds;

            if (orderToDelete.machine.startsWith('Treliça') && rawSelected && !Array.isArray(rawSelected)) {
                const lots = rawSelected as TrelicaSelectedLots;
                // Standard single-lot fields (old format)
                const singleIds = [lots.superior, lots.inferior1, lots.inferior2, lots.senozoide1, lots.senozoide2].filter(Boolean);
                // Multi-lot array fields (new format)
                const multiIds = [
                    ...(lots.allSuperior || []),
                    ...(lots.allInferiorLeft || []),
                    ...(lots.allInferiorRight || []),
                    ...(lots.allSenozoideLeft || []),
                    ...(lots.allSenozoideRight || [])
                ].filter(Boolean);

                lotIds = [...new Set([...singleIds, ...multiIds])];
            } else if (Array.isArray(rawSelected)) {
                lotIds = rawSelected.filter(Boolean);
            } else if (rawSelected && typeof rawSelected === 'object') {
                lotIds = Object.values(rawSelected).flat().filter(Boolean) as string[];
            }

            // 1.5. Identificar lotes de CA-60 gerados por conversão desta OP (para desconverter/estornar!)
            const opConfTag = `OP-${orderToDelete.orderNumber}`;
            const convertedCa60Lots = stock.filter(
                (s) =>
                    s.conferenceNumber === opConfTag ||
                    (Array.isArray(s.history) &&
                        s.history.some(
                            (h: any) =>
                                String(h?.type || h?.action || '').toLowerCase().includes('convers') &&
                                JSON.stringify(h?.details || '').includes(String(orderToDelete.orderNumber))
                        ) &&
                        s.materialType === 'CA-60')
            );
            const convertedLotIds = new Set(convertedCa60Lots.map((c) => c.id));

            // Coleta também os lotes originais de Fio Máquina que deram origem aos sub-lotes convertidos (ex.: 7346-1 -> 7346)
            const originLotNumbersFromConverted = new Set<string>();
            convertedCa60Lots.forEach((c) => {
                if (c.internalLot && c.internalLot.includes('-')) {
                    originLotNumbersFromConverted.add(c.internalLot.split('-')[0].trim().toLowerCase());
                }
            });
            const processedLotIds = Array.isArray(orderToDelete.processedLots)
                ? orderToDelete.processedLots.map((p: any) => p.lotId).filter(Boolean)
                : [];
            const originStockIdsByNumber = stock
                .filter(
                    (s) =>
                        !convertedLotIds.has(s.id) &&
                        originLotNumbersFromConverted.has((s.internalLot || '').trim().toLowerCase())
                )
                .map((s) => s.id);

            lotIds = [...new Set([...lotIds, ...processedLotIds, ...originStockIdsByNumber])];

            // 2. Excluir lotes de CA-60 gerados pela conversão desta OP (desconversão)
            for (const convLot of convertedCa60Lots) {
                try {
                    await deleteItem('stock_items', convLot.id);
                } catch (e) {
                    console.warn('Erro ao remover lote convertido:', convLot.internalLot, e);
                }
            }

            // 2.5. Restaurar lotes originais (Fio Máquina / CA-60) para Disponível com o peso original
            const restoredStockUpdates = new Map<string, Partial<StockItem>>();
            for (const lotId of lotIds) {
                if (convertedLotIds.has(lotId)) continue;
                const stockItem = stock.find(s => s.id === lotId);
                if (stockItem) {
                    const newProductionOrderIds = (stockItem.productionOrderIds || []).filter(id => id !== orderId);
                    const isNowAvailable = newProductionOrderIds.length === 0;

                    let newStatus = stockItem.status;
                    if (isNowAvailable) {
                        if (stockItem.status.includes('Treliça')) {
                            newStatus = 'Disponível - Suporte Treliça';
                        } else {
                            newStatus = 'Disponível';
                        }
                    }

                    const restoredQty =
                        stockItem.remainingQuantity <= 0 || stockItem.status === 'Consumido'
                            ? Number(stockItem.initialQuantity || stockItem.labelWeight || stockItem.weight || 0)
                            : stockItem.remainingQuantity;

                    const cleanedHistory = Array.isArray(stockItem.history)
                        ? stockItem.history.filter(
                              (h: any) =>
                                  !(
                                      String(h?.type || h?.action || '').toLowerCase().includes('convers') &&
                                      JSON.stringify(h?.details || '').includes(String(orderToDelete.orderNumber))
                                  )
                          )
                        : stockItem.history;

                    const updates: Partial<StockItem> = {
                        status: newStatus,
                        remainingQuantity: restoredQty,
                        location: isNowAvailable ? '' : stockItem.location,
                        productionOrderIds: newProductionOrderIds.length > 0 ? newProductionOrderIds : undefined,
                        history: cleanedHistory,
                    };

                    await updateItem<StockItem>('stock_items', lotId, updates);
                    restoredStockUpdates.set(lotId, updates);
                }
            }

            if (convertedLotIds.size > 0 || restoredStockUpdates.size > 0) {
                setStock((prev) =>
                    prev
                        .filter((s) => !convertedLotIds.has(s.id))
                        .map((s) => (restoredStockUpdates.has(s.id) ? { ...s, ...restoredStockUpdates.get(s.id) } : s))
                );
            }

            // 3. Clear related records in other tables to avoid foreign key violations
            try {
                await deleteItemByColumn('shift_reports', 'production_order_id', orderId);
            } catch (e) { console.warn('No reports to delete or table missing'); }

            try {
                await deleteItemByColumn('finished_goods', 'production_order_id', orderId);
            } catch (e) { console.warn('No finished goods to delete or table missing'); }

            try {
                await deleteItemByColumn('pontas_stock', 'production_order_id', orderId);
            } catch (e) { console.warn('No pontas to delete or table missing'); }

            try {
                await deleteItemByColumn('parts_requests', 'production_order_id', orderId);
            } catch (e) { console.warn('No parts requests to delete or table missing'); }

            // 4. Delete the order itself
            await deleteItem('production_orders', orderId);

            // 4.5. Sync removal with Processos ADM Kanban so no ghost card remains
            await removeAdminProcessCardsForOrder(orderId, orderToDelete.orderNumber);

            // 5. Update local state
            setProductionOrders(prev => prev.filter(o => o.id !== orderId));
            logUserAction(
                `Excluiu OP #${orderToDelete.orderNumber} (${orderToDelete.machine})`,
                page,
                `Bitola/Modelo: ${orderToDelete.trelicaModel || orderToDelete.malhaModel || orderToDelete.targetBitola || '-'}`
            );

            showNotification(
                convertedLotIds.size > 0
                    ? `OP #${orderToDelete.orderNumber} cancelada! ${convertedLotIds.size} lote(s) CA-60 desconvertido(s) e Fio Máquina original restaurado para Disponível.`
                    : 'Ordem de produção e registros relacionados removidos com sucesso.',
                'success'
            );
        } catch (error: any) {
            console.error('Erro ao remover ordem:', error);
            showNotification(`Erro ao remover ordem: ${error.message || 'Verifique se existem registros vinculados.'}`, 'error');
        }
    };

    const shiftWorkDate = (dateStr: string, days: number): string => {
        if (!dateStr) return '';
        const d = new Date(dateStr + 'T00:00:00');
        if (isNaN(d.getTime())) return '';
        const step = days >= 0 ? 1 : -1;
        let count = 0;
        while (count < Math.abs(days)) {
            d.setDate(d.getDate() + step);
            const dayOfWeek = d.getDay();
            if (dayOfWeek !== 0 && dayOfWeek !== 6) {
                count++;
            }
        }
        return d.toISOString().split('T')[0];
    };

    const addWorkDays = (startDateStr: string, numDays: number): string => {
        if (!startDateStr) return '';
        const d = new Date(startDateStr + 'T00:00:00');
        if (isNaN(d.getTime())) return '';
        while (d.getDay() === 0 || d.getDay() === 6) {
            d.setDate(d.getDate() + 1);
        }
        let count = 1;
        while (count < numDays) {
            d.setDate(d.getDate() + 1);
            if (d.getDay() !== 0 && d.getDay() !== 6) {
                count++;
            }
        }
        return d.toISOString().split('T')[0];
    };

    const executePauseOrder = async (orderId: string, reason?: string) => {
        const orderToPause = productionOrders.find(o => o.id === orderId);
        if (!orderToPause) return;
        const now = new Date().toISOString();

        // 1. Close any open logs for any operator on this machine
        const closedLogs = (orderToPause.operatorLogs || []).map(log =>
            !log.endTime ? { ...log, endTime: now, endQuantity: orderToPause.actualProducedQuantity || 0 } : log
        );

        // Registro explícito da pausa nos logs
        closedLogs.push({
            operator: currentUser?.username || 'Sistema',
            action: 'OP Pausada (Interrompida)',
            startTime: now,
            endTime: now,
            details: {
                reason: reason || 'Ordem pausada para liberar máquina para outra OP prioritária',
                producedSoFar: orderToPause.actualProducedQuantity || orderToPause.actualProducedWeight || 0
            }
        });

        // 2. Close any open downtime events
        const closedEvents = (orderToPause.downtimeEvents || []).map(event =>
            !event.resumeTime ? { ...event, resumeTime: now } : event
        );

        const updatedSummary = {
            ...(orderToPause.summary || {}),
            isPaused: true,
            pausedAt: now,
            pauseReason: reason || 'Ordem pausada para liberar máquina'
        };

        const updatePayload: any = {
            status: 'paused',
            operatorLogs: closedLogs,
            downtimeEvents: closedEvents,
            summary: updatedSummary,
            isPaused: true,
            pausedAt: now,
            pauseReason: reason || 'Ordem pausada para liberar máquina'
        };

        // 3. Posicionar automaticamente a OP Pausada no final do calendário (após qualquer ordem agendada/ativa na mesma máquina)
        const machName = orderToPause.scheduledMachine || (orderToPause.machine as string);
        const otherMachOps = productionOrders.filter(o =>
            o.id !== orderId &&
            (o.scheduledMachine === machName || o.machine === machName) &&
            o.status !== 'completed' && o.status !== 'Finalizado' && o.status !== 'Cancelada' && o.status !== 'cancelled' &&
            o.plannedEndDate
        );
        if (otherMachOps.length > 0) {
            const latestEnd = otherMachOps.reduce((max, cur) => {
                const e = cur.plannedEndDate || '';
                return e > max ? e : max;
            }, '');
            if (latestEnd) {
                const newStart = shiftWorkDate(latestEnd, 1);
                const dur = orderToPause.estimatedDurationDays || 1;
                const newEnd = addWorkDays(newStart, dur);
                updatePayload.plannedStartDate = newStart;
                updatePayload.plannedEndDate = newEnd;
            }
        }

        let updatedOrder: ProductionOrderData;
        try {
            // Tenta com status: 'paused'
            updatedOrder = await updateItem<ProductionOrderData>('production_orders', orderId, updatePayload);
        } catch (err: any) {
            // Fallback seguro caso o Supabase possua constraint CHECK sem 'paused'
            console.warn('Banco rejeitou status paused, salvando como pending com summary.isPaused = true:', err);
            updatePayload.status = 'pending';
            updatedOrder = await updateItem<ProductionOrderData>('production_orders', orderId, updatePayload);
        }

        // Update local state IMMEDIATELY
        setProductionOrders(prev => prev.map(o => o.id === orderId ? { ...o, ...updatedOrder, isPaused: true } : o));
        return updatedOrder;
    };

    const pauseProductionOrder = async (orderId: string, reason?: string) => {
        try {
            const ord = productionOrders.find(o => o.id === orderId);
            await executePauseOrder(orderId, reason);
            logUserAction(`Pausou OP #${ord?.orderNumber || orderId}`, page, reason || 'Pausa manual');
            showNotification('Ordem de produção pausada com sucesso. A máquina está liberada.', 'success');
        } catch (error) {
            console.error('Erro ao pausar ordem:', error);
            showNotification('Erro ao pausar ordem de produção.', 'error');
        }
    };

    const resumeProductionOrder = async (orderId: string) => {
        try {
            const orderToResume = productionOrders.find(o => o.id === orderId);
            if (!orderToResume) return;

            const now = new Date().toISOString();
            const updatedLogs = [...(orderToResume.operatorLogs || [])];
            updatedLogs.push({
                operator: currentUser?.username || 'Operador',
                action: 'OP Retomada após Pausa',
                startTime: now,
                details: {
                    producedSoFar: orderToResume.actualProducedQuantity || orderToResume.actualProducedWeight || 0
                }
            });

            const updatedSummary = {
                ...(orderToResume.summary || {}),
                isPaused: false,
                resumedAt: now
            };

            const updatePayload: any = {
                status: 'in_progress',
                operatorLogs: updatedLogs,
                summary: updatedSummary,
                isPaused: false,
                lastQuantityUpdate: now
            };

            const updated = await updateItem<ProductionOrderData>('production_orders', orderId, updatePayload);
            setProductionOrders(prev => prev.map(o => o.id === orderId ? { ...o, ...updated, isPaused: false } : o));
            showNotification(`Ordem #${orderToResume.orderNumber} retomada com sucesso!`, 'success');
        } catch (error: any) {
            console.error('Erro ao retomar ordem:', error);
            showNotification(`Erro ao retomar ordem: ${error.message || error}`, 'error');
        }
    };

    const cancelProductionOrder = async (orderId: string) => {
        try {
            const orderToCancel = productionOrders.find(o => o.id === orderId);
            if (!orderToCancel) return;

            const now = new Date().toISOString();

            // Close all open operator logs
            const closedLogs = (orderToCancel.operatorLogs || []).map(log =>
                !log.endTime ? { ...log, endTime: now, endQuantity: orderToCancel.actualProducedQuantity || 0 } : log
            );

            // Close any open downtime events
            const closedEvents = [...(orderToCancel.downtimeEvents || [])];
            for (let i = closedEvents.length - 1; i >= 0; i--) {
                if (!closedEvents[i].resumeTime) {
                    closedEvents[i] = { ...closedEvents[i], resumeTime: now };
                    break;
                }
            }

            // Update the order to cancelled
            const updatedOrder = await updateItem<ProductionOrderData>('production_orders', orderId, {
                status: 'cancelled',
                endTime: now,
                operatorLogs: closedLogs,
                downtimeEvents: closedEvents,
            });

            // Update local state IMMEDIATELY
            setProductionOrders(prev => prev.map(o => o.id === orderId ? updatedOrder : o));

            // Collect all lot IDs from the order
            let lotIds: string[] = [];
            if (orderToCancel.machine.startsWith('Treliça') && !Array.isArray(orderToCancel.selectedLotIds)) {
                const lots = orderToCancel.selectedLotIds as TrelicaSelectedLots;
                if (lots.allSuperior && lots.allInferior && lots.allSenozoide) {
                    lotIds = [...lots.allSuperior, ...lots.allInferior, ...lots.allSenozoide];
                } else {
                    const allIds = [
                        ...(lots.allSuperior || [lots.superior]),
                        ...(lots.allInferiorLeft || [lots.inferior1]),
                        ...(lots.allInferiorRight || [lots.inferior2]),
                        ...(lots.allSenozoideLeft || [lots.senozoide1]),
                        ...(lots.allSenozoideRight || [lots.senozoide2]),
                    ];
                    lotIds = [...new Set(allIds.filter(Boolean))];
                }
            } else {
                lotIds = Array.isArray(orderToCancel.selectedLotIds)
                    ? orderToCancel.selectedLotIds
                    : Object.values(orderToCancel.selectedLotIds).flat().filter(Boolean) as string[];
            }

            // Return lots to available status
            for (const lotId of lotIds) {
                const stockItem = stock.find(s => s.id === lotId);
                if (stockItem) {
                    const newProductionOrderIds = (stockItem.productionOrderIds || []).filter(id => id !== orderId);
                    const hasOtherActive = newProductionOrderIds.some(id => {
                        const o = productionOrders.find(po => po.id === id);
                        return o && (o.status === 'pending' || o.status === 'in_progress');
                    });

                    let newStatus = stockItem.status;
                    if (!hasOtherActive) {
                        // If it was being used in treliça production, return to support status
                        if (stockItem.status === 'Em Produção - Treliça' || stockItem.status === 'Disponível - Suporte Treliça') {
                            newStatus = 'Disponível - Suporte Treliça';
                        } else {
                            newStatus = 'Disponível';
                        }
                    }

                    await updateItem<StockItem>('stock_items', lotId, {
                        status: newStatus,
                        productionOrderIds: newProductionOrderIds.length > 0 ? newProductionOrderIds : undefined,
                        history: [...(stockItem.history || []), {
                            type: 'Ordem Cancelada',
                            date: now,
                            details: {
                                'Ordem': orderToCancel.orderNumber,
                                'Status Anterior': stockItem.status,
                                'Status Novo': newStatus,
                            }
                        }]
                    });
                }
            }

            // Refresh stock from database
            const freshStock = await fetchTable<StockItem>('stock_items');
            setStock(freshStock);

            showNotification(`Ordem ${orderToCancel.orderNumber} cancelada com sucesso. Lotes devolvidos ao estoque.`, 'success');
        } catch (error) {
            console.error('Erro ao cancelar ordem:', error);
            showNotification('Erro ao cancelar ordem de produção.', 'error');
        }
    };

    const startProductionOrder = async (orderId: string) => {
        if (!currentUser) return;
        const now = new Date().toISOString();

        const newOrders = [...productionOrders];
        const newOrderIndex = newOrders.findIndex(o => o.id === orderId);
        if (newOrderIndex === -1) return;

        const orderToStartData = newOrders[newOrderIndex];

        if (orderToStartData.status === 'in_progress') {
            showNotification('Ordem já iniciada.', 'warning');
            return;
        }

        const newOrderMachine = orderToStartData.machine;

        try {
            // 0. Transition Guard: If there are other orders in progress, ask for manager PIN
            const inProgressOrders = productionOrders.filter(o => o.machine === newOrderMachine && o.status === 'in_progress' && o.id !== orderId);
            if (inProgressOrders.length > 0) {
                const pin = window.prompt("⚠️ Troca de Ordem detectada. Insira a SENHA do encarregado para continuar:");
                if (pin !== "1234") {
                    if (pin !== null) showNotification("Senha incorreta!", "error");
                    return;
                }
            }

            // 1. Close ALL other in-progress orders on this machine (properly)
            if (inProgressOrders.length > 0) {
                await Promise.all(inProgressOrders.map(orderToPause =>
                    executePauseOrder(orderToPause.id, now)
                ));
            }

            // 2. Set up the new order
            // Close any previously open downtime events on THIS order (e.g. from last time it was paused)
            const closedPreviousEvents = (orderToStartData.downtimeEvents || []).map(e =>
                !e.resumeTime ? { ...e, resumeTime: now } : e
            );

            // Add a new "Aguardando" event to signal it's not yet producing
            const updates: Partial<ProductionOrderData> = {
                status: 'in_progress',
                startTime: orderToStartData.startTime || now,
                downtimeEvents: [
                    ...closedPreviousEvents,
                    {
                        stopTime: now,
                        resumeTime: null,
                        reason: 'Aguardando Início da Produção'
                    }
                ]
            };

            // 3. If the current user already has an open shift somewhere on this machine,
            //    auto-carry their session into this new order (no need to click 'Iniciar Turno' again)
            const existingOpenLog = productionOrders
                .filter(o => o.machine === newOrderMachine && o.id !== orderId)
                .flatMap(o => o.operatorLogs || [])
                .find(log => log.operator === currentUser.username && !log.endTime);

            if (existingOpenLog) {
                // Carry the existing log into the new order, using the current quantity as start baseline
                updates.operatorLogs = [
                    ...(orderToStartData.operatorLogs || []).map(log =>
                        !log.endTime ? { ...log, endTime: now, endQuantity: orderToStartData.actualProducedQuantity || 0 } : log
                    ),
                    {
                        operator: currentUser.username,
                        startTime: now,
                        endTime: null,
                        startQuantity: orderToStartData.actualProducedQuantity || 0
                    }
                ];
                // Also immediately close the "Aguardando" event since the operator is already active
                const lastEvent = updates.downtimeEvents![updates.downtimeEvents!.length - 1];
                if (lastEvent && !lastEvent.resumeTime) {
                    lastEvent.resumeTime = now;
                }
            }

            await updateItem('production_orders', orderToStartData.id, updates);

            // 4. Posicionar no final do calendário qualquer OP pausada nesta máquina para não sobrepor dias
            const activeEnd = updates.plannedEndDate || orderToStartData.plannedEndDate || new Date().toISOString().split('T')[0];
            const otherPausedOps = productionOrders.filter(o =>
                o.id !== orderId &&
                (o.machine === newOrderMachine || o.scheduledMachine === newOrderMachine) &&
                (o.status === 'paused' || o.status === 'Pausada' || Boolean((o as any).isPaused) || Boolean(o.summary?.isPaused))
            );
            for (const pausedOp of otherPausedOps) {
                if (activeEnd && (!pausedOp.plannedStartDate || pausedOp.plannedStartDate <= activeEnd)) {
                    const nextStart = shiftWorkDate(activeEnd, 1);
                    const dur = pausedOp.estimatedDurationDays || 1;
                    const nextEnd = addWorkDays(nextStart, dur);
                    await updateItem('production_orders', pausedOp.id, {
                        plannedStartDate: nextStart,
                        plannedEndDate: nextEnd
                    });
                    setProductionOrders(prev => prev.map(o => o.id === pausedOp.id ? { ...o, plannedStartDate: nextStart, plannedEndDate: nextEnd } : o));
                }
            }

            showNotification('Ordem de produção iniciada.', 'success');
        } catch (error) {
            showNotification('Erro ao iniciar ordem de produção.', 'error');
        }
    };

    const startOperatorShift = async (
        orderId: string,
        options?: {
            isOvertime?: boolean;
            managerAuthorized?: string;
            checkinOnly?: boolean;
            handoverFrom?: string;
            handoverReason?: string;
        }
    ) => {
        if (!currentUser) return;
        const now = new Date().toISOString();

        const fetchedOrders = await fetchByColumn<ProductionOrderData>('production_orders', 'id', orderId);
        const order = fetchedOrders[0];
        if (!order) return;

        // Verificar se já existia um log aberto aguardando check-in (auto-iniciado pelo sistema)
        const openCheckinLogIndex = (order.operatorLogs || []).findIndex(
            l => !l.endTime && (l.pendingOperatorCheckin || (l.operator && l.operator.toUpperCase().includes('SISTEMA')))
        );

        let updatedLogs: OperatorLog[];
        const isTr = (typeof order.machine === 'string' && order.machine.startsWith('Trefila')) || (typeof order.scheduledMachine === 'string' && order.scheduledMachine.startsWith('Trefila'));
        const currentQty = isTr
            ? (Number(order.actualProducedWeight) || Number(order.totalProducedWeight) || 0)
            : (Number(order.actualProducedQuantity) || 0);

        let handoverClosedLog: OperatorLog | null = null;
        let isHandoverAction = false;

        if (openCheckinLogIndex >= 0) {
            // Preserva o horário de início oficial do turno agendado!
            updatedLogs = (order.operatorLogs || []).map((log, idx) => {
                if (idx === openCheckinLogIndex) {
                    const isOt = options?.isOvertime !== undefined ? options.isOvertime : log.isOvertime;
                    const mgrAuth = options?.managerAuthorized || log.managerAuthorized;
                    return {
                        ...log,
                        operator: currentUser.username,
                        pendingOperatorCheckin: false,
                        isOvertime: isOt,
                        is_overtime: isOt,
                        managerAuthorized: mgrAuth,
                        manager_authorized: mgrAuth
                    };
                }
                return log;
            });
        } else {
            // Fecha logs anteriores se houver (se for outro operador, registra passagem de posto e gera relatório)
            const newLogs = (order.operatorLogs || []).map(log => {
                if (!log.endTime) {
                    const prevOp = log.operator;
                    const isDifferentOp = prevOp && prevOp.toLowerCase() !== currentUser.username.toLowerCase();
                    const reason = options?.handoverReason || (isDifferentOp ? 'Cobertura / Assumiu a máquina' : 'Troca de operador');
                    const note = isDifferentOp
                        ? `Posto assumido por ${currentUser.username} às ${new Date(now).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} (Motivo: ${reason}). Quantidade produzida no trecho: ${Math.max(0, currentQty - (Number(log.startQuantity) || 0))} ${isTr ? 'kg' : 'pçs'}.`
                        : undefined;

                    const closed: OperatorLog = {
                        ...log,
                        endTime: now,
                        endQuantity: currentQty,
                        handoverTo: isDifferentOp ? currentUser.username : undefined,
                        handoverReason: isDifferentOp ? reason : undefined,
                        observation: note || log.observation
                    };
                    if (isDifferentOp) {
                        handoverClosedLog = closed;
                        isHandoverAction = true;
                    }
                    return closed;
                }
                return log;
            });

            const isOt = Boolean(options?.isOvertime);
            const mgrAuth = options?.managerAuthorized;
            const prevOpName = options?.handoverFrom || (handoverClosedLog ? (handoverClosedLog as any).operator : undefined);
            const newLogObs = prevOpName
                ? `Assumiu a máquina de ${prevOpName} às ${new Date(now).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} (Motivo: ${options?.handoverReason || 'Cobertura de Operação'}). Saldo inicial: ${currentQty} ${isTr ? 'kg' : 'pçs'}.`
                : undefined;

            updatedLogs = [...newLogs, {
                operator: currentUser.username,
                startTime: now,
                endTime: null,
                startQuantity: currentQty,
                isOvertime: isOt,
                is_overtime: isOt,
                managerAuthorized: mgrAuth,
                manager_authorized: mgrAuth,
                handoverFrom: prevOpName,
                handoverReason: prevOpName ? (options?.handoverReason || 'Cobertura de Operação') : undefined,
                observation: newLogObs
            }];
        }

        // Close ALL open downtime events (not just the last one!)
        const closedEvents = (order.downtimeEvents || []).map(event =>
            !event.resumeTime ? { ...event, resumeTime: now } : event
        );

        // Se o operador estiver iniciando após o horário programado do turno (ex: turno 07:45, operador entrou 07:52),
        // registrar evento de parada "Aguardando Operador Iniciar o Turno" cobrindo o intervalo 07:45 -> 07:52.
        const nowDate = new Date(now);
        const shiftCfg = resolveMachineShiftConfig(order.scheduledMachine || order.machine, pcpShiftConfig);
        const workStart = shiftCfg.workStart || '07:45';
        const [wH, wM] = workStart.split(':').map(Number);

        let delayedStartDowntime: DowntimeEvent | null = null;
        if (!isNaN(wH) && !isNaN(wM)) {
            const shiftStartDate = new Date(nowDate);
            shiftStartDate.setHours(wH, wM, 0, 0);

            const diffMs = nowDate.getTime() - shiftStartDate.getTime();
            const isToday = nowDate.toDateString() === shiftStartDate.toDateString();
            const todayDateStr = nowDate.toDateString();

            // 1. Checar se já houve QUALQUER check-in de operador hoje nesta OP (antes de agora)
            const hadPriorCheckinToday = (order.operatorLogs || []).some((l: any) => {
                const rawStart = l.startTime || l.start_time;
                if (!rawStart || l.action === 'Criada no PCP' || l.operator === 'GHOST_ORDER_FLAG') return false;
                const d = new Date(rawStart);
                return !isNaN(d.getTime()) && d.toDateString() === todayDateStr && d.getTime() < (nowDate.getTime() - 5000);
            });

            // 2. Checar se já houve atividade/parada real da máquina hoje antes de agora
            // (ex: operador retomou 'Final de Turno' às 07:22 ou registrou paradas às 07:32, 08:30, etc.)
            const hadPriorMachineActivityToday = (order.downtimeEvents || []).some((ev: any) => {
                const reasonNorm = (ev.reason || '').toLowerCase();
                if (reasonNorm.includes('aguardando operador iniciar o turno')) return false;

                const rawStop = ev.stopTime || ev.stop_time;
                const rawResume = ev.resumeTime || ev.resume_time;

                if (rawStop) {
                    const stDate = new Date(rawStop);
                    if (!isNaN(stDate.getTime()) && stDate.toDateString() === todayDateStr && stDate.getTime() < (nowDate.getTime() - 5000)) {
                        return true;
                    }
                }
                if (rawResume && rawResume !== now) {
                    const resDate = new Date(rawResume);
                    if (!isNaN(resDate.getTime()) && resDate.toDateString() === todayDateStr && resDate.getTime() < (nowDate.getTime() - 5000)) {
                        return true;
                    }
                }
                return false;
            });

            // 3. Checar se já houve lotes ou pacotes apontados hoje antes de agora
            const hadPriorProductionToday = (order.processedLots || []).some((lot: any) => {
                const t = lot.startTime || lot.start_time || lot.endTime || lot.end_time;
                return t && new Date(t).toDateString() === todayDateStr;
            }) || (order.weighedPackages || []).some((pkg: any) => {
                const t = pkg.timestamp || pkg.createdAt || pkg.created_at;
                return t && new Date(t).toDateString() === todayDateStr;
            });

            if (isToday && diffMs >= 60000 && diffMs < 12 * 3600 * 1000 && !hadPriorCheckinToday && !hadPriorMachineActivityToday && !hadPriorProductionToday && !isHandoverAction && openCheckinLogIndex < 0) {
                const hasExistingCoverage = (order.downtimeEvents || []).some(ev => {
                    const rawStop = ev.stopTime || (ev as any).stop_time;
                    const st = rawStop ? new Date(rawStop).getTime() : 0;
                    return Math.abs(st - shiftStartDate.getTime()) < 3 * 60000;
                });

                if (!hasExistingCoverage) {
                    delayedStartDowntime = {
                        stopTime: shiftStartDate.toISOString(),
                        resumeTime: now,
                        reason: 'Aguardando Operador Iniciar o Turno'
                    };
                }
            }
        }

        const baseEvents = delayedStartDowntime ? [delayedStartDowntime, ...closedEvents] : closedEvents;

        const updates: Partial<ProductionOrderData> = {
            operatorLogs: updatedLogs,
            downtimeEvents: baseEvents,
        };

        // For Trefila: if no active lot, add a prep event (machine needs setup)
        // NOTE: We do NOT add a stuck event for Treliça here - let the operators start directly
        if (order.machine.startsWith('Trefila') && (!order.activeLotProcessing || !order.activeLotProcessing.lotId)) {
            updates.downtimeEvents = [
                ...baseEvents,
                {
                    stopTime: now,
                    resumeTime: null,
                    reason: 'Troca de Rolo / Preparação'
                }
            ];
        }

        try {
            const updatedOrder = await updateItem<ProductionOrderData>('production_orders', orderId, updates);

            // Se houve passagem de posto, gerar relatório imediato para o trecho do operador anterior
            if (handoverClosedLog && (handoverClosedLog as any).operator && (handoverClosedLog as any).operator !== 'GHOST_ORDER_FLAG') {
                try {
                    await generateShiftReport(updatedOrder, handoverClosedLog, (handoverClosedLog as any).observation);
                } catch (e) {
                    console.warn('Erro ao gerar relatório do operador anterior na assunção de máquina:', e);
                }
            }

            setProductionOrders(prev => prev.map(o => o.id === orderId ? { ...o, ...updates } : o));

            if (isHandoverAction && handoverClosedLog) {
                showNotification(`Você assumiu a máquina de ${(handoverClosedLog as any).operator}! O trecho dele foi gravado no relatório.`, 'success');
            } else if (openCheckinLogIndex >= 0) {
                showNotification('Check-in confirmado! Turno vinculado ao seu usuário.', 'success');
            } else {
                showNotification('Turno iniciado com sucesso.', 'success');
            }
        } catch (error) {
            showNotification('Erro ao iniciar turno.', 'error');
        }
    };

    const generateShiftReport = async (order: ProductionOrderData, operatorLog: OperatorLog, customObservation?: string) => {
        if (!operatorLog.endTime) return;
        const shiftStart = new Date(operatorLog.startTime);
        const shiftEnd = new Date(operatorLog.endTime);

        const shiftDowntimeEvents = (order.downtimeEvents || []).filter(event => {
            const stopTime = new Date(event.stopTime).getTime();
            const resumeTime = event.resumeTime ? new Date(event.resumeTime).getTime() : shiftEnd.getTime();
            const sStart = shiftStart.getTime();
            const sEnd = shiftEnd.getTime();
            // Event overlaps with shift if it starts before shift ends AND ends after shift starts
            return stopTime <= sEnd && resumeTime >= sStart && event.reason !== 'Final de Turno';
        });

        const shiftProcessedLots = (order.processedLots || []).filter(lot => {
            const lotEndTime = new Date(lot.endTime).getTime();
            const sStart = shiftStart.getTime();
            const sEnd = shiftEnd.getTime();
            return lotEndTime >= sStart && lotEndTime < sEnd;
        });

        // Trelica specific: Packages weighed during this shift
        const shiftPackages = (order.weighedPackages || []).filter(pkg => {
            const pkgTime = new Date(pkg.timestamp);
            return pkgTime >= shiftStart && pkgTime < shiftEnd;
        });

        // Pontas produced during this shift
        const orderEndedInShift = order.endTime && new Date(order.endTime) >= shiftStart && new Date(order.endTime) < shiftEnd;
        const shiftPontas = orderEndedInShift ? (order.pontas || []) : [];

        let totalProducedWeight = 0;
        let totalProducedMeters = 0;

        if (order.machine.startsWith('Trefila')) {
            totalProducedWeight = shiftProcessedLots.reduce((sum, lot) => sum + (lot.finalWeight || 0), 0);

            const bitolaMm = parseFloat(order.targetBitola);
            const steelDensityKgPerM3 = 7850;
            const radiusM = (bitolaMm / 1000) / 2;
            const areaM2 = Math.PI * Math.pow(radiusM, 2);
            const volumeM3 = totalProducedWeight / steelDensityKgPerM3;
            totalProducedMeters = areaM2 > 0 ? volumeM3 / areaM2 : 0;
        } else {
            // Treliça: sum of packages + pontas weights
            const packageWeight = shiftPackages.reduce((sum, pkg) => sum + (pkg.weight || 0), 0);
            const pontasWeight = shiftPontas.reduce((sum, p) => sum + (p.totalWeight || 0), 0);
            const pontasMeters = shiftPontas.reduce((sum, p) => sum + (p.quantity * p.size), 0);

            // Total quantity (pieces) produced in the shift
            const shiftQuantity = (operatorLog.endQuantity || 0) - (operatorLog.startQuantity || 0);
            const tamanhoMeters = parseFloat(order.tamanho || '0');

            // FIX: Metros = peças produzidas × tamanho da peça (ex: 716 × 6 = 4296m)
            totalProducedMeters = (shiftQuantity * tamanhoMeters) + pontasMeters;

            if (packageWeight === 0 && shiftQuantity > 0) {
                const modelInfo = trelicaModels.find(m => m.modelo === order.trelicaModel && m.tamanho === order.tamanho);
                if (modelInfo) {
                    const theoreticalPieceWeight = parseFloat(modelInfo.pesoFinal.replace(',', '.'));
                    totalProducedWeight = (shiftQuantity * theoreticalPieceWeight) + pontasWeight;
                } else {
                    totalProducedWeight = pontasWeight;
                }
            } else {
                totalProducedWeight = packageWeight + pontasWeight;
            }
        }

        const totalScrapWeight = orderEndedInShift ? (order.scrapWeight || 0) : 0;
        const scrapPercentage = (totalProducedWeight + totalScrapWeight) > 0
            ? (totalScrapWeight / (totalProducedWeight + totalScrapWeight)) * 100
            : 0;

        const totalProducedQuantity = (operatorLog.endQuantity || 0) - (operatorLog.startQuantity || 0);

        const report: ShiftReport = {
            id: generateId('shift'),
            date: shiftEnd.toISOString(),
            operator: operatorLog.operator,
            machine: order.machine,
            productionOrderId: order.id,
            orderNumber: order.orderNumber,
            targetBitola: order.targetBitola,
            trelicaModel: order.trelicaModel,
            tamanho: order.tamanho,
            quantityToProduce: order.quantityToProduce,
            shiftStartTime: operatorLog.startTime,
            shiftEndTime: operatorLog.endTime,
            processedLots: shiftProcessedLots,
            downtimeEvents: shiftDowntimeEvents,
            totalProducedQuantity,
            totalProducedWeight,
            totalProducedMeters,
            totalScrapWeight,
            scrapPercentage,
            isOvertime: operatorLog.isOvertime,
            managerAuthorized: operatorLog.managerAuthorized,
            autoClosed: operatorLog.autoClosed,
            observation: customObservation || (operatorLog as any).observation || (operatorLog.autoClosed ? 'Encerramento Automático pelo Sistema (Operador ausente)' : undefined)
        };

        try {
            await insertItem<ShiftReport>('shift_reports', report);
            setShiftReports(prev => [...(prev || []), report]);
        } catch (error) {
            showNotification('Erro ao salvar relatório de turno.', 'error');
        }
    };


    const endOperatorShift = async (
        orderId: string,
        finalQuantity?: number,
        options?: { autoClosed?: boolean; observation?: string; isOvertime?: boolean; managerAuthorized?: string; customEndTime?: string }
    ) => {
        const fetchedOrders = await fetchByColumn<ProductionOrderData>('production_orders', 'id', orderId);
        const order = fetchedOrders[0];
        if (!order) return;

        // Verificar se todos os logs já estão fechados e a máquina já está em Final de Turno
        const isLogEndedCheck = (l: any) => Boolean(l.endTime || l.end_time);
        const hasOpenLogs = (order.operatorLogs || []).some(l => !isLogEndedCheck(l));
        const lastDtCheck = (order.downtimeEvents || []).slice(-1)[0];
        if (!hasOpenLogs && lastDtCheck && lastDtCheck.reason === 'Final de Turno' && !lastDtCheck.resumeTime) {
            return;
        }

        const now = options?.customEndTime || new Date().toISOString();

        // Trava de segurança contra relógio/data errados em outro computador:
        // Se for auto-encerramento e o relógio local ('now') for anterior ao startTime do turno aberto, aborta imediatamente!
        if (options?.autoClosed) {
            const nowMs = new Date(now).getTime();
            const isClockBehindShiftStart = (order.operatorLogs || []).some((l: any) => {
                if (isLogEndedCheck(l)) return false;
                const st = l.startTime || l.start_time;
                return st && new Date(st).getTime() > nowMs;
            });
            if (isClockBehindShiftStart) {
                console.warn(`[Watchdog Bloqueado] Relógio local (${now}) está atrasado em relação ao início do turno aberto da OP #${order.orderNumber}. Auto-encerramento cancelado.`);
                return;
            }
        }

        // Cálculo seguro de quantidade final para evitar que encerramentos automáticos zerem a produção
        const calculateSafeFinalQty = (o: ProductionOrderData, passedQty?: number) => {
            const orderQty = Number(o.actualProducedQuantity) || 0;
            const pkgQty = (o.weighedPackages || []).reduce((acc: number, p: any) => acc + (Number(p.quantity) || 200), 0);
            const lotWeight = (o.processedLots || []).reduce((acc: number, l: any) => acc + (Number(l.finalWeight || l.final_weight) || 0), 0);
            const isTr = (typeof o.machine === 'string' && o.machine.startsWith('Trefila')) || (typeof o.scheduledMachine === 'string' && o.scheduledMachine.startsWith('Trefila'));
            const maxKnown = isTr ? (lotWeight > 0 ? lotWeight : orderQty) : Math.max(orderQty, pkgQty);
            if (passedQty !== undefined && passedQty > 0) {
                return Math.max(passedQty, maxKnown);
            }
            return maxKnown;
        };

        const safeFinalQty = calculateSafeFinalQty(order, finalQuantity);

        const logsToReport: OperatorLog[] = [];
        // Close ALL open logs for this order to avoid ghost shifts on the dashboard
        const newLogs = (order.operatorLogs || []).map(log => {
            if (!isLogEndedCheck(log)) {
                const sQty = Number(log.startQuantity) || Number((log as any).start_quantity) || 0;
                const resolvedEndQty = Math.max(safeFinalQty, sQty);
                const closedLog: OperatorLog = {
                    ...log,
                    endTime: now,
                    end_time: now,
                    endQuantity: resolvedEndQty,
                    end_quantity: resolvedEndQty,
                    autoClosed: options?.autoClosed,
                    auto_closed: options?.autoClosed,
                    isOvertime: options?.isOvertime !== undefined ? options.isOvertime : (log.isOvertime || (log as any).is_overtime),
                    managerAuthorized: options?.managerAuthorized || log.managerAuthorized || (log as any).manager_authorized
                };
                if (log.operator && log.operator !== 'GHOST_ORDER_FLAG') {
                    logsToReport.push(closedLog);
                }
                return closedLog;
            }
            return log;
        });

        const updates: Partial<ProductionOrderData> = {
            operatorLogs: newLogs,
            actualProducedQuantity: Math.max(Number(order.actualProducedQuantity) || 0, safeFinalQty),
            lastQuantityUpdate: now
        };

        // Automatically stop machine and mark as Shift End (deduplicating 0-min ghost events)
        let newDowntimeEvents = [...(order.downtimeEvents || [])];

        // Purge old 0-min loop artifacts of 'Final de Turno'
        newDowntimeEvents = newDowntimeEvents.filter(evt => {
            if (evt.reason === 'Final de Turno' && evt.resumeTime && evt.stopTime === evt.resumeTime) {
                return false;
            }
            return true;
        });

        const lastDowntime = newDowntimeEvents.length > 0 ? newDowntimeEvents[newDowntimeEvents.length - 1] : null;

        // If the machine is ALREADY in an open 'Final de Turno', don't create duplicates!
        if (lastDowntime && lastDowntime.reason === 'Final de Turno' && !lastDowntime.resumeTime) {
            // Already off and in Final de Turno, keep existing open event
        } else {
            // Close any existing open non-shift-end event first
            if (lastDowntime && !lastDowntime.resumeTime) {
                lastDowntime.resumeTime = now;
            }

            // Add Final de Turno to signify machine is off between shifts
            newDowntimeEvents.push({
                stopTime: now,
                resumeTime: null,
                reason: 'Final de Turno',
                justification: options?.autoClosed ? 'Encerramento Automático pelo Sistema' : undefined
            });
        }
        updates.downtimeEvents = newDowntimeEvents;

        if (options?.autoClosed) {
            const lastLog = logsToReport[logsToReport.length - 1];
            updates.pendingAutoCloseReview = {
                closedAt: now,
                closedQty: safeFinalQty,
                operator: lastLog?.operator || 'Operador',
                reviewed: false
            };
        } else if (order.pendingAutoCloseReview) {
            updates.pendingAutoCloseReview = {
                ...order.pendingAutoCloseReview,
                reviewed: true
            };
        }

        try {
            const updatedOrder = await updateItem<ProductionOrderData>('production_orders', orderId, updates);

            for (const logToReport of logsToReport) {
                await generateShiftReport(updatedOrder, logToReport, options?.observation || (options?.autoClosed ? 'Encerramento Automático pelo Sistema (Operador ausente)' : undefined));
            }

            setProductionOrders(prev => prev.map(o => o.id === orderId ? updatedOrder : o));
            showNotification(options?.autoClosed ? 'Turno encerrado automaticamente pelo sistema.' : 'Turno finalizado com sucesso e registrado no PCP.', 'success');
        } catch (error) {
            showNotification('Erro ao finalizar turno.', 'error');
        }
    };

    const reviewAutoClosedShiftQuantity = async (orderId: string, adjustedQuantity: number, operatorJustification?: string) => {
        const fetchedOrders = await fetchByColumn<ProductionOrderData>('production_orders', 'id', orderId);
        const order = fetchedOrders[0];
        if (!order) return;

        const isTr = (typeof order.machine === 'string' && order.machine.startsWith('Trefila')) || (typeof order.scheduledMachine === 'string' && order.scheduledMachine.startsWith('Trefila'));
        const oldQty = isTr
            ? (Number(order.actualProducedWeight) || Number(order.totalProducedWeight) || 0)
            : (Number(order.actualProducedQuantity) || 0);

        // Atualiza EXCLUSIVAMENTE o último log de operador que foi auto-fechado (nunca sobrescreve dias anteriores!)
        const rawOrderLogs = order.operatorLogs || [];
        let lastAutoClosedIdx = -1;
        for (let i = rawOrderLogs.length - 1; i >= 0; i--) {
            const lg: any = rawOrderLogs[i];
            if (lg && (lg.autoClosed || lg.auto_closed)) {
                lastAutoClosedIdx = i;
                break;
            }
        }
        const updatedLogs = rawOrderLogs.map((l: any, idx: number) => {
            if (idx === lastAutoClosedIdx) {
                const note = operatorJustification || `Quantidade confirmada/retificada pelo operador após auto-encerramento: de ${oldQty} para ${adjustedQuantity} ${isTr ? 'kg' : 'pçs'}.`;
                return {
                    ...l,
                    endQuantity: adjustedQuantity,
                    end_quantity: adjustedQuantity,
                    observation: l.observation ? `${l.observation} | ${note}` : note
                };
            }
            return l;
        });

        const updates: Partial<ProductionOrderData> = {
            operatorLogs: updatedLogs,
            lastQuantityUpdate: new Date().toISOString(),
            pendingAutoCloseReview: {
                closedAt: order.pendingAutoCloseReview?.closedAt || new Date().toISOString(),
                closedQty: adjustedQuantity,
                operator: order.pendingAutoCloseReview?.operator,
                reviewed: true
            }
        };

        if (isTr) {
            updates.actualProducedWeight = adjustedQuantity;
            updates.totalProducedWeight = adjustedQuantity;
        } else {
            updates.actualProducedQuantity = adjustedQuantity;
        }

        try {
            const updatedOrder = await updateItem<ProductionOrderData>('production_orders', orderId, updates);

            // Atualiza o relatório de turno correspondente mais recente
            const latestAutoRep = (shiftReports || []).slice().reverse().find(r =>
                (r.productionOrderId === order.id || r.orderNumber === order.orderNumber) &&
                (r.autoClosed || (r as any).auto_closed)
            );

            if (latestAutoRep) {
                const repUpdates: any = isTr
                    ? { totalProducedWeight: adjustedQuantity }
                    : { totalProducedQuantity: adjustedQuantity };
                const repNote = operatorJustification || `Quantidade final retificada pelo operador: de ${oldQty} para ${adjustedQuantity} ${isTr ? 'kg' : 'pçs'}.`;
                repUpdates.observation = latestAutoRep.observation ? `${latestAutoRep.observation} | ${repNote}` : repNote;
                await updateItem('shift_reports', latestAutoRep.id, repUpdates);
                setShiftReports(prev => prev.map(r => r.id === latestAutoRep.id ? { ...r, ...repUpdates } : r));
            }

            setProductionOrders(prev => prev.map(o => o.id === orderId ? updatedOrder : o));
            showNotification(`Quantidade do turno confirmada/atualizada para ${adjustedQuantity.toLocaleString('pt-BR')} ${isTr ? 'kg' : 'pçs'} com sucesso!`, 'success');
        } catch (err) {
            console.error('Erro ao retificar quantidade do auto-encerramento:', err);
            showNotification('Erro ao salvar ajuste de quantidade.', 'error');
        }
    };

    // Watchdog Central de Auto-Encerramento de Turnos e Auto-Saneamento Retroativo
    // Monitora todas as máquinas e ordens em andamento da fábrica periodicamente.
    // 1. Saneia retroativamente qualquer turno de operador ou parada de dia anterior que tenha ficado órfão (ex: app fechado à noite).
    // 2. Encerra automaticamente turnos vencidos no dia de hoje se o expediente acabou e a tolerância expirou.
    const autoCloseInProgressRef = useRef<Set<string>>(new Set());

    useEffect(() => {
        const checkAutoEndShifts = async () => {
            if (!productionOrders || productionOrders.length === 0) return;
            const now = new Date();
            const todayStr = now.toLocaleDateString('sv-SE');

            const activeOrders = productionOrders.filter(o =>
                (o.status === 'in_progress' || o.status === 'Em Produção')
            );

            for (const order of activeOrders) {
                const machName = order.scheduledMachine || order.machine;
                if (!machName) continue;

                // 1. Verificar se há operadores com log em aberto (suporta camelCase e snake_case)
                const isLogEnded = (l: any) => Boolean(l.endTime || l.end_time);
                const openLogs = (order.operatorLogs || []).filter(l =>
                    !isLogEnded(l) &&
                    l.operator &&
                    l.operator !== 'GHOST_ORDER_FLAG' &&
                    l.action !== 'Criada no PCP' &&
                    l.operator.toLowerCase() !== 'gestor pcp' &&
                    l.operator.toLowerCase() !== 'gestor' &&
                    !l.pendingOperatorCheckin &&
                    !l.operator.toUpperCase().includes('SISTEMA')
                );

                // 1.1 SANEAMENTO RETROATIVO: Se há log aberto de um DIA ANTERIOR (ex: ontem que não foi fechado porque fecharam o navegador)
                // REGRA CRÍTICA: Se a máquina possui log aberto de HOJE, NUNCA executa saneamento retroativo que feche a máquina!
                const hasActiveLogToday = openLogs.some(l => {
                    const rawStart = l.startTime || l.start_time;
                    return rawStart && new Date(rawStart).toLocaleDateString('sv-SE') === todayStr;
                });

                const pastDayLog = !hasActiveLogToday ? openLogs.find(l => {
                    const rawStart = l.startTime || l.start_time;
                    if (!rawStart) return false;
                    const logDate = new Date(rawStart).toLocaleDateString('sv-SE');
                    return logDate < todayStr;
                }) : null;

                if (pastDayLog) {
                    const rawStart = pastDayLog.startTime || (pastDayLog as any).start_time;
                    const logDateStr = new Date(rawStart).toLocaleDateString('sv-SE');
                    const lockKey = `retro_${order.id}_${logDateStr}`;
                    if (!autoCloseInProgressRef.current.has(lockKey)) {
                        autoCloseInProgressRef.current.add(lockKey);

                        try {
                            // Buscar dados frescos do Supabase para evitar que uma aba antiga em cache sobrescreva logs recentes de hoje!
                            const freshArr = await fetchByColumn<ProductionOrderData>('production_orders', 'id', order.id);
                            const freshOrder = freshArr[0] || order;
                            const freshLogs = freshOrder.operatorLogs || (freshOrder as any).operator_logs || [];

                            const freshHasActiveToday = freshLogs.some((l: any) => {
                                const lStart = l.startTime || l.start_time;
                                return !isLogEnded(l) && lStart && new Date(lStart).toLocaleDateString('sv-SE') === todayStr;
                            });
                            const freshStillHasOpenPastLog = freshLogs.some((l: any) => {
                                const lStart = l.startTime || l.start_time;
                                return !isLogEnded(l) && lStart && new Date(lStart).toLocaleDateString('sv-SE') < todayStr;
                            });

                            if (freshHasActiveToday || !freshStillHasOpenPastLog) {
                                // A aba local estava apenas desatualizada; sincronizar estado local sem sobrescrever o banco
                                setProductionOrders(prev => prev.map(o => o.id === order.id ? freshOrder : o));
                                continue;
                            }

                            const machCfg = resolveMachineShiftConfig(machName, pcpShiftConfig);
                            const [endH, endM] = (machCfg.workEnd || '17:33').split(':').map(Number);
                            const retroEndDate = new Date(rawStart);
                            retroEndDate.setHours(!isNaN(endH) ? endH : 17, !isNaN(endM) ? endM : 33, 0, 0);
                            const retroEndIso = retroEndDate.toISOString();

                            console.log(`[Watchdog] Saneando apenas log órfão antigo para ${machName} (OP #${freshOrder.orderNumber}, data: ${logDateStr})`);

                            // Fecha EXCLUSIVAMENTE os logs do dia anterior sobre a lista FRESCA do banco
                            const updatedLogs = freshLogs.map((l: any) => {
                                const lStart = l.startTime || l.start_time;
                                if (!isLogEnded(l) && lStart && new Date(lStart).toLocaleDateString('sv-SE') < todayStr) {
                                    const pkgPieces = (freshOrder.weighedPackages || []).reduce((acc: number, p: any) => acc + (Number(p.quantity) || 200), 0);
                                    const safeEndQty = Math.max(
                                        Number(l.endQuantity) || 0,
                                        Number(l.end_quantity) || 0,
                                        Number(freshOrder.actualProducedQuantity) || 0,
                                        pkgPieces,
                                        Number(l.startQuantity) || 0,
                                        Number(l.start_quantity) || 0
                                    );
                                    return {
                                        ...l,
                                        endTime: retroEndIso,
                                        end_time: retroEndIso,
                                        autoClosed: true,
                                        auto_closed: true,
                                        endQuantity: safeEndQty,
                                        end_quantity: safeEndQty
                                    };
                                }
                                return l;
                            });

                            const updatedOrder = await updateItem<ProductionOrderData>('production_orders', order.id, { operatorLogs: updatedLogs });
                            setProductionOrders(prev => prev.map(o => o.id === order.id ? updatedOrder : o));
                        } catch (err) {
                            console.error(`Erro ao sanear log antigo ${machName}:`, err);
                            autoCloseInProgressRef.current.delete(lockKey);
                        }
                    }
                    continue;
                }

                // 2. LIMPEZA DE PARADA 'Final de Turno' RESIDUAL EM TURNOS ATIVOS HOJE
                const isDowntimeOpen = (e: any) => !e.resumeTime && !e.resume_time;
                if (openLogs.length > 0) {
                    const hasStaleShiftEnd = (order.downtimeEvents || []).some(e => isDowntimeOpen(e) && (e.reason === 'Final de Turno' || e.reason?.toLowerCase().includes('turno')));
                    if (hasStaleShiftEnd) {
                        const activeLog = openLogs[0];
                        const resumeIso = activeLog.startTime || (activeLog as any).start_time || now.toISOString();
                        const cleanedEvents = (order.downtimeEvents || []).map((e: any) =>
                            isDowntimeOpen(e) && (e.reason === 'Final de Turno' || e.reason?.toLowerCase().includes('turno'))
                                ? { ...e, resumeTime: resumeIso, resume_time: resumeIso }
                                : e
                        );
                        try {
                            const updatedOrder = await updateItem<ProductionOrderData>('production_orders', order.id, { downtimeEvents: cleanedEvents });
                            setProductionOrders(prev => prev.map(o => o.id === order.id ? updatedOrder : o));
                        } catch (err) {
                            console.error(`Erro ao limpar Final de Turno residual para ${machName}:`, err);
                        }
                    }
                }

                // 3. SANEAMENTO RETROATIVO DE PARADAS: Fechar paradas órfãs de dias anteriores (ex: Treliça 2 parou ontem em setup e app foi fechado)
                const openDowntimes = (order.downtimeEvents || []).filter(e => isDowntimeOpen(e) && (e.stopTime || (e as any).stop_time));
                const pastDayDowntime = openDowntimes.find(e => {
                    const stopRaw = e.stopTime || (e as any).stop_time;
                    const stopDate = new Date(stopRaw).toLocaleDateString('sv-SE');
                    return stopDate < todayStr && e.reason !== 'Final de Turno';
                });

                if (pastDayDowntime) {
                    const stopRaw = pastDayDowntime.stopTime || (pastDayDowntime as any).stop_time;
                    const dtDateStr = new Date(stopRaw).toLocaleDateString('sv-SE');
                    const lockKey = `retro_dt_${order.id}_${dtDateStr}`;
                    if (!autoCloseInProgressRef.current.has(lockKey)) {
                        autoCloseInProgressRef.current.add(lockKey);

                        const machCfg = resolveMachineShiftConfig(machName, pcpShiftConfig);
                        const [endH, endM] = (machCfg.workEnd || '17:33').split(':').map(Number);
                        const retroEndDate = new Date(stopRaw);
                        retroEndDate.setHours(!isNaN(endH) ? endH : 17, !isNaN(endM) ? endM : 33, 0, 0);
                        const retroEndIso = retroEndDate.toISOString();

                        console.log(`[Watchdog] Fechando parada órfã de dia anterior para ${machName} (OP #${order.orderNumber}, motivo: ${pastDayDowntime.reason}, data: ${dtDateStr})`);

                        const updatedEvents = (order.downtimeEvents || []).map((e: any) => {
                            const eStop = e.stopTime || e.stop_time;
                            return isDowntimeOpen(e) && eStop && new Date(eStop).toLocaleDateString('sv-SE') < todayStr
                                ? { ...e, resumeTime: retroEndIso, resume_time: retroEndIso }
                                : e;
                        });

                        // Só adiciona marcador de final de turno se NÃO houver operador ativo hoje
                        if (openLogs.length === 0) {
                            const hasShiftEnd = updatedEvents.some(e => e.reason === 'Final de Turno');
                            if (!hasShiftEnd) {
                                updatedEvents.push({
                                    stopTime: retroEndIso,
                                    resumeTime: retroEndIso,
                                    reason: 'Final de Turno',
                                    justification: 'Encerramento automático pelo sistema (fim de expediente)'
                                });
                            }
                        }

                        try {
                            const updatedOrder = await updateItem<ProductionOrderData>('production_orders', order.id, { downtimeEvents: updatedEvents });
                            setProductionOrders(prev => prev.map(o => o.id === order.id ? updatedOrder : o));
                        } catch (err) {
                            console.error(`Erro ao fechar parada órfã ${machName}:`, err);
                            autoCloseInProgressRef.current.delete(lockKey);
                        }
                    }
                    continue;
                }

                if (openLogs.length === 0) continue;

                // Proteção contra relógio desajustado em outro dispositivo:
                // Se algum log aberto tem startTime futuro em relação a 'now' (relógio local atrasado), não auto-encerrar!
                const hasClockSkew = (order.operatorLogs || []).some((l: any) => {
                    const st = l.startTime || l.start_time;
                    if (!st) return false;
                    return new Date(st).getTime() > (now.getTime() + 5 * 60 * 1000);
                });
                if (hasClockSkew) continue;

                // 3. Avaliar a jornada atual da máquina no dia de HOJE
                const shiftEval = checkMachineShiftStatus(machName, pcpShiftConfig, now, pcpHolidays);

                // Se a máquina possui autoEndShift ativo e o horário do turno encerrou + tolerância esgotada
                // REGRA CRÍTICA: Não auto-encerrar compulsoriamente se for feriado ou folga com operador trabalhando
                if (shiftEval.autoEndShift && shiftEval.isOvertime && !shiftEval.inShiftWindow && !shiftEval.isAutoEndCountdown && !shiftEval.isHoliday && shiftEval.isWorkDay !== false) {
                    const postShiftGraceCutoffMs = (shiftEval.shiftEndMs || 0) - 15 * 60 * 1000;
                    const hasManagerOvertime = openLogs.some(l => {
                        const hasOvertimeFlags = Boolean(
                            l.managerAuthorized ||
                            (l as any).manager_authorized ||
                            l.isOvertime ||
                            (l as any).is_overtime
                        );
                        if (!hasOvertimeFlags) return false;
                        // Se foi explicitamente estendido para hora extra no fim do turno
                        if ((l as any).overtimeExtendedAt || (l as any).overtime_extended_at) return true;
                        // Ou se o turno foi iniciado já próximo ou após o fim do expediente (hora extra pós-turno)
                        const st = l.startTime || (l as any).start_time;
                        const startMs = st ? new Date(st).getTime() : 0;
                        return postShiftGraceCutoffMs > 0 && startMs >= postShiftGraceCutoffMs;
                    });
                    if (hasManagerOvertime) continue;

                    const lockKey = `${order.id}_${todayStr}_${shiftEval.shiftName}`;
                    if (autoCloseInProgressRef.current.has(lockKey)) continue;

                    autoCloseInProgressRef.current.add(lockKey);

                    console.log(`[Watchdog de Turno] Encerrando automaticamente ${machName} (OP #${order.orderNumber}). Horário limite: ${shiftEval.workEnd}`);

                    // Usar o horário oficial de fim de expediente (workEnd) para não estender paradas nem gerar hora extra fantasma
                    // caso todos os PCs tenham ficado desligados/sem energia e o sistema só seja reaberto horas depois (ex: 19:39).
                    const scheduledEndDate = new Date(now);
                    const [weH, weM] = (shiftEval.workEnd || '17:33').split(':').map(Number);
                    if (!isNaN(weH) && !isNaN(weM)) {
                        scheduledEndDate.setHours(weH, weM, 0, 0);
                    }
                    const latestOpenStartMs = Math.max(
                        0,
                        ...openLogs.map((l: any) => {
                            const st = l.startTime || l.start_time;
                            return st ? new Date(st).getTime() : 0;
                        }),
                        ...(order.downtimeEvents || [])
                            .filter((e: any) => !e.resumeTime && !e.resume_time && (e.stopTime || e.stop_time))
                            .map((e: any) => new Date(e.stopTime || e.stop_time).getTime() || 0)
                    );
                    const resolvedAutoEndMs = Math.min(
                        now.getTime(),
                        Math.max(scheduledEndDate.getTime(), latestOpenStartMs)
                    );
                    const customEndTime = new Date(resolvedAutoEndMs).toISOString();

                    const pkgPieces = (order.weighedPackages || []).reduce((acc: number, p: any) => acc + (Number(p.quantity) || 200), 0);
                    const finalQty = Math.max(Number(order.actualProducedQuantity) || 0, pkgPieces);
                    try {
                        await endOperatorShift(order.id, finalQty, {
                            autoClosed: true,
                            customEndTime,
                            observation: `Encerramento automático pelo sistema por fim do ${shiftEval.shiftName} (${shiftEval.shiftLabel}). Horário limite atingido (${shiftEval.workEnd} + ${shiftEval.autoEndTimeoutMin}m de tolerância). Quantidade registrada: ${finalQty}.`
                        });
                    } catch (err) {
                        console.error(`Erro ao auto-encerrar turno da máquina ${machName}:`, err);
                        autoCloseInProgressRef.current.delete(lockKey);
                    }
                }
            }
        };

        checkAutoEndShifts();
        const watchdogTimer = setInterval(checkAutoEndShifts, 10000);
        return () => clearInterval(watchdogTimer);
    }, [productionOrders, pcpShiftConfig, pcpHolidays]);

    const logDowntime = async (orderId: string, reason: string) => {
        const now = new Date().toISOString();
        const fetchedOrders = await fetchByColumn<ProductionOrderData>('production_orders', 'id', orderId);
        const order = fetchedOrders[0];
        if (!order) return;

        // Close ALL open downtime events (not just the last one)
        const newEvents = (order.downtimeEvents || []).map(event =>
            !event.resumeTime ? { ...event, resumeTime: now } : event
        );
        newEvents.push({ stopTime: now, resumeTime: null, reason });

        const updates: Partial<ProductionOrderData> = { downtimeEvents: newEvents };

        try {
            const updatedOrder = await updateItem<ProductionOrderData>('production_orders', orderId, updates);
            setProductionOrders(prev => prev.map(o => o.id === orderId ? updatedOrder : o));
            showNotification('Parada registrada.', 'success');
            notifyMachineStopped(order.scheduledMachine || (order.machine as string) || 'Máquina', reason, order.orderNumber);
        } catch (error) {
            showNotification('Erro ao registrar parada.', 'error');
        }
    };

    const logResumeProduction = async (orderId: string, justification?: string) => {
        const now = new Date().toISOString();
        const fetchedOrders = await fetchByColumn<ProductionOrderData>('production_orders', 'id', orderId);
        const order = fetchedOrders[0];
        if (!order) return;

        // Capturar a última parada aberta para calcular duração exata no alerta WhatsApp
        const lastOpenStop = [...(order.downtimeEvents || [])].reverse().find(e => !e.resumeTime);

        // Close ALL open downtime events
        const newEvents = (order.downtimeEvents || []).map(event =>
            !event.resumeTime ? { ...event, resumeTime: now, justification } : event
        );

        // Trefila requirement: machine must be in "Troca de Rolo" if no lot is active
        let autoEnteredRollChange = false;
        if (order.machine.startsWith('Trefila') && (!order.activeLotProcessing || !order.activeLotProcessing.lotId)) {
            const lastClosedReason = (order.downtimeEvents || []).filter(e => !e.resumeTime).map(e => e.reason).pop();
            if (lastClosedReason !== 'Troca de Rolo / Preparação') {
                newEvents.push({ stopTime: now, resumeTime: null, reason: 'Troca de Rolo / Preparação' });
                autoEnteredRollChange = true;
            }
        }

        try {
            const updatedOrder = await updateItem<ProductionOrderData>('production_orders', orderId, { downtimeEvents: newEvents });
            setProductionOrders(prev => prev.map(o => o.id === orderId ? updatedOrder : o));
            showNotification('Produção retomada.', 'success');
            if (!autoEnteredRollChange) {
                const durMs = lastOpenStop?.stopTime ? Math.max(0, new Date(now).getTime() - new Date(lastOpenStop.stopTime).getTime()) : 0;
                notifyMachineResumed(order.scheduledMachine || (order.machine as string) || 'Máquina', durMs, order.orderNumber, lastOpenStop?.reason);
            }
        } catch (error) {
            showNotification('Erro ao retomar produção.', 'error');
        }
    };

    const startLotProcessing = async (orderId: string, lotId: string, speed?: number) => {
        const now = new Date().toISOString();
        const fetchedOrders = await fetchByColumn<ProductionOrderData>('production_orders', 'id', orderId);
        const order = fetchedOrders[0];
        if (!order) return;

        const lastOpenStop = [...(order.downtimeEvents || [])].reverse().find(e => !e.resumeTime);

        // Close ALL open downtime events
        const newEvents = (order.downtimeEvents || []).map(event =>
            !event.resumeTime ? { ...event, resumeTime: now } : event
        );

        const updates: Partial<ProductionOrderData> = {
            activeLotProcessing: { lotId, startTime: now, speed },
            downtimeEvents: newEvents
        };

        try {
            const updatedOrder = await updateItem<ProductionOrderData>('production_orders', orderId, updates);
            setProductionOrders(prev => prev.map(o => o.id === orderId ? updatedOrder : o));
            showNotification('Processamento de lote iniciado.', 'success');
            if (lastOpenStop?.stopTime) {
                const durMs = Math.max(0, new Date(now).getTime() - new Date(lastOpenStop.stopTime).getTime());
                notifyMachineResumed(order.scheduledMachine || (order.machine as string) || 'Máquina', durMs, order.orderNumber, lastOpenStop.reason);
            }
        } catch (error) {
            showNotification('Erro ao iniciar lote.', 'error');
        }
    };

    const finishLotProcessing = async (orderId: string, lotId: string) => {
        const now = new Date().toISOString();
        const fetchedOrders = await fetchByColumn<ProductionOrderData>('production_orders', 'id', orderId);
        const order = fetchedOrders[0];
        if (!order || order.activeLotProcessing?.lotId !== lotId) return;

        const processedLot: ProcessedLot = {
            lotId,
            finalWeight: null,
            startTime: order.activeLotProcessing.startTime,
            endTime: now,
        };
        const newDowntime: DowntimeEvent = {
            stopTime: now,
            resumeTime: null,
            reason: 'Troca de Rolo / Preparação'
        };

        const updates: Partial<ProductionOrderData> = {
            activeLotProcessing: { lotId: '', startTime: '' },
            processedLots: [...(order.processedLots || []), processedLot],
            downtimeEvents: [...(order.downtimeEvents || []), newDowntime]
        };

        try {
            const updatedOrder = await updateItem<ProductionOrderData>('production_orders', orderId, updates);
            setProductionOrders(prev => prev.map(o => o.id === orderId ? updatedOrder : o));

            // Add the lot to the active shift report for this order
            const activeReport = shiftReports?.find(r => r.productionOrderId === orderId && !r.endTime);
            if (activeReport) {
                const newReportLots = [...(activeReport.processedLots || []), processedLot];
                await updateItem('shift_reports', activeReport.id, {
                    processedLots: newReportLots
                });
                setShiftReports(prev => prev.map(r => r.id === activeReport.id ? { ...r, processedLots: newReportLots } : r));
            }

            showNotification('Processamento de lote finalizado.', 'success');
            notifyMachineStopped(order.scheduledMachine || (order.machine as string) || 'Máquina', 'Troca de Rolo / Preparação', order.orderNumber);
        } catch (error) {
            showNotification('Erro ao finalizar lote.', 'error');
        }
    };

    const completeProduction = async (orderId: string, finalData: { actualProducedQuantity?: number; scrapWeight?: number; pontas?: Ponta[] }) => {
        const now = new Date().toISOString();
        const fetchedOrders = await fetchByColumn<ProductionOrderData>('production_orders', 'id', orderId);
        const orderToComplete = fetchedOrders[0];

        if (!orderToComplete || orderToComplete.status === 'completed') return;

        let updates: Partial<ProductionOrderData> = {};
        const stockUpdates: { id: string, changes: Partial<StockItem> }[] = [];

        // Close ALL open downtime events
        const newEvents = (orderToComplete.downtimeEvents || []).map(event =>
            !event.resumeTime ? { ...event, resumeTime: now } : event
        );

        // Close ALL open operator logs when completing the order
        const newLogs = (orderToComplete.operatorLogs || []).map(log =>
            !log.endTime ? { ...log, endTime: now, endQuantity: orderToComplete.actualProducedQuantity } : log
        );

        updates.operatorLogs = newLogs;

        if (orderToComplete.machine.startsWith('Trefila') || orderToComplete.machine.startsWith('Desbobinadeira')) {
            const actualProducedWeight = (orderToComplete.processedLots || []).reduce((sum, lot) => sum + (lot.finalWeight || 0), 0);
            const totalInputWeight = (orderToComplete.processedLots || []).reduce((sum, processedLot) => {
                const originalLot = stock.find(s => s.id === processedLot.lotId);
                return sum + (originalLot?.initialQuantity || 0);
            }, 0);
            const calculatedScrapWeight = totalInputWeight - actualProducedWeight;

            updates = {
                status: 'completed',
                endTime: now,
                downtimeEvents: newEvents,
                actualProducedWeight,
                scrapWeight: calculatedScrapWeight >= 0 ? calculatedScrapWeight : 0,
            };

            if (!orderToComplete.isGhostOrder) {
                for (const item of stock) {
                    const processedLotData = (orderToComplete.processedLots || []).find(pLot => pLot.lotId === item.id);
                    if (processedLotData) {
                        const finalWeight = processedLotData.finalWeight || 0;
                        stockUpdates.push({
                            id: item.id,
                            changes: {
                                materialType: 'CA-60',
                                bitola: orderToComplete.targetBitola,
                                labelWeight: finalWeight,
                                initialQuantity: finalWeight,
                                remainingQuantity: finalWeight,
                                status: 'Disponível',
                                productionOrderIds: (item.productionOrderIds || []).filter(id => id !== orderId),
                                history: [...(item.history || []), {
                                    type: 'Transformado em CA-60',
                                    date: now,
                                    details: {
                                        'Ordem': orderToComplete.orderNumber,
                                        'Bitola Original': item.bitola,
                                        'Bitola Final': orderToComplete.targetBitola,
                                        'Peso Final (kg)': finalWeight.toFixed(2)
                                    }
                                }]
                            }
                        });
                    }
                }
            } else {
                // If it's a ghost order, we still might want to remove the order ID from the lots' list
                // but keep the weight and status unchanged.
                for (const item of stock) {
                    const isLinked = (item.productionOrderIds || []).includes(orderId);
                    if (isLinked) {
                        stockUpdates.push({
                            id: item.id,
                            changes: {
                                productionOrderIds: item.productionOrderIds?.filter(id => id !== orderId)
                            }
                        });
                    }
                }
            }
        } else if (orderToComplete.machine && orderToComplete.machine.startsWith('Malha')) {
            // Malha - Encerramento limpo sem alterar estoque bruto conforme especificado
            let fullQty = Number(finalData.actualProducedQuantity || 0);
            if (fullQty <= 0) {
                fullQty = Number(orderToComplete.actualProducedQuantity || 0);
            }
            if (fullQty <= 0) {
                fullQty = Number(orderToComplete.quantityToProduce || 0);
            }

            let actualWeight = Number(orderToComplete.actualProducedWeight || 0);
            if (actualWeight <= 0 && orderToComplete.weighedPackages?.length) {
                actualWeight = orderToComplete.weighedPackages.reduce((sum, pkg) => sum + (pkg.weight || 0), 0);
            }

            updates = {
                status: 'completed',
                endTime: now,
                downtimeEvents: newEvents,
                actualProducedQuantity: fullQty,
                actualProducedWeight: actualWeight,
            };
        } else { // Treliça
            try {
                // Determine actual production quantity
                // Priority: 1. Modal data, 2. Current production count, 3. Planned order quantity
                let fullQty = Number(finalData.actualProducedQuantity || 0);
                if (fullQty <= 0) {
                    fullQty = Number(orderToComplete.actualProducedQuantity || 0);
                }
                if (fullQty <= 0) {
                    fullQty = Number(orderToComplete.quantityToProduce || 1); // Ultimate fallback to 1 piece to avoid 0 consumption if completed
                }

                let actualWeight = (orderToComplete.weighedPackages || []).reduce((sum, pkg) => sum + pkg.weight, 0);
                const modelInfo = trelicaModels.find(m =>
                    m.modelo.trim().toLowerCase() === orderToComplete.trelicaModel?.trim().toLowerCase() &&
                    String(m.tamanho).trim() === String(orderToComplete.tamanho).trim()
                );

                if (!modelInfo) {
                    showNotification('Erro: Modelo de treliça não encontrado no cadastro.', 'error');
                    return;
                }

                // If no packages weighed but we have production qty, estimate weight
                if ((actualWeight === 0 || isNaN(actualWeight)) && fullQty > 0) {
                    actualWeight = parseFloat(String(modelInfo.pesoFinal).replace(',', '.')) * fullQty;
                }

                updates = {
                    status: 'completed',
                    endTime: now,
                    downtimeEvents: newEvents,
                    actualProducedQuantity: fullQty,
                    pontas: finalData.pontas,
                    actualProducedWeight: actualWeight,
                };

                const latestStock = await fetchTable<StockItem>('stock_items');
                const currentStockLookup = new Map(latestStock.map(s => [String(s.id).trim(), { ...s }]));

                // Helper to normalize lot lists from old/new formats
                const getLotsArray = (ids: any, fallback?: any) => {
                    const primary = Array.isArray(ids) ? ids : (ids ? [ids] : []);
                    const secondary = Array.isArray(fallback) ? fallback : (fallback ? [fallback] : []);
                    const combined = [...primary, ...secondary]
                        .map(id => String(id || '').trim())
                        .filter(id => id.length > 0 && id !== 'undefined' && id !== 'null');
                    return [...new Set(combined)];
                };

                let lotsObj: TrelicaSelectedLots;
                const rawSelected = orderToComplete.selectedLotIds;
                if (Array.isArray(rawSelected)) {
                    lotsObj = {
                        superior: rawSelected[0] || '',
                        inferior1: rawSelected[1] || '',
                        inferior2: rawSelected[2] || '',
                        senozoide1: rawSelected[3] || '',
                        senozoide2: rawSelected[4] || '',
                        allSuperior: [rawSelected[0]].filter(Boolean),
                        allInferiorLeft: [rawSelected[1]].filter(Boolean),
                        allInferiorRight: [rawSelected[2]].filter(Boolean),
                        allSenozoideLeft: [rawSelected[3]].filter(Boolean),
                        allSenozoideRight: [rawSelected[4]].filter(Boolean)
                    };
                } else {
                    lotsObj = rawSelected as TrelicaSelectedLots;
                }

                const parseW = (s: any) => parseFloat(String(s || '0').replace(',', '.'));

                // Calculate total consumption needs
                const totalConsumed = {
                    superior: parseW(modelInfo.pesoSuperior) * fullQty,
                    inferior: parseW(modelInfo.pesoInferior) * fullQty,
                    senozoide: parseW(modelInfo.pesoSenozoide) * fullQty,
                };

                // Account for pontas (extra consumption for scrap/leftover items being created)
                const totalModelWeight = parseW(modelInfo.pesoFinal);
                if (finalData.pontas && totalModelWeight > 0) {
                    for (const ponta of finalData.pontas) {
                        totalConsumed.superior += (parseW(modelInfo.pesoSuperior) / totalModelWeight) * ponta.totalWeight;
                        totalConsumed.inferior += (parseW(modelInfo.pesoInferior) / totalModelWeight) * ponta.totalWeight;
                        totalConsumed.senozoide += (parseW(modelInfo.pesoSenozoide) / totalModelWeight) * ponta.totalWeight;
                    }
                }

                const consumedMap = new Map<string, number>();
                const dist = (lotIds: string[], weight: number) => {
                    if (lotIds.length === 0 || weight <= 0) return;
                    let remainingToDistribute = weight;

                    const items = lotIds
                        .map(id => currentStockLookup.get(id))
                        .filter((i): i is StockItem => !!i)
                        .sort((a, b) => {
                            const pA = a.status.includes('Suporte') || a.status.includes('Produção');
                            const pB = b.status.includes('Suporte') || b.status.includes('Produção');
                            if (pA && !pB) return -1;
                            if (!pA && pB) return 1;
                            return a.internalLot.localeCompare(b.internalLot, undefined, { numeric: true });
                        });

                    for (const item of items) {
                        if (remainingToDistribute <= 0.0001) break;
                        const currentBalance = parseW(item.remainingQuantity);
                        const alreadyConsumedInThisOrder = consumedMap.get(item.id) || 0;
                        const availableInThisLot = Math.max(0, currentBalance - alreadyConsumedInThisOrder);

                        const consume = Math.min(remainingToDistribute, availableInThisLot);
                        if (consume > 0) {
                            consumedMap.set(item.id, alreadyConsumedInThisOrder + consume);
                            remainingToDistribute -= consume;
                        }
                    }
                };

                // Execute distribution across all components
                dist(getLotsArray(lotsObj.allSuperior, lotsObj.superior), totalConsumed.superior);
                dist(getLotsArray(lotsObj.allInferiorLeft, lotsObj.inferior1), totalConsumed.inferior / 2);
                dist(getLotsArray(lotsObj.allInferiorRight, lotsObj.inferior2), totalConsumed.inferior / 2);
                dist(getLotsArray(lotsObj.allSenozoideLeft, lotsObj.senozoide1), totalConsumed.senozoide / 2);
                dist(getLotsArray(lotsObj.allSenozoideRight, lotsObj.senozoide2), totalConsumed.senozoide / 2);

                // Involved IDs for both status update and weight deduction
                const involved = new Set<string>();
                const lotToRole = new Map<string, string>();

                const trackRole = (ids: any, role: string) => {
                    getLotsArray(ids).forEach(id => {
                        involved.add(id);
                        lotToRole.set(id, role);
                    });
                };

                trackRole(lotsObj.allSuperior || lotsObj.superior, 'Superior');
                trackRole(lotsObj.allInferiorLeft || lotsObj.inferior1, 'Inferior Esq.');
                trackRole(lotsObj.allInferiorRight || lotsObj.inferior2, 'Inferior Dir.');
                trackRole(lotsObj.allSenozoideLeft || lotsObj.senozoide1, 'Senozoide Esq.');
                trackRole(lotsObj.allSenozoideRight || lotsObj.senozoide2, 'Senozoide Dir.');

                consumedMap.forEach((_, id) => involved.add(id));

                involved.forEach(lotId => {
                    const item = currentStockLookup.get(lotId);
                    if (item) {
                        const consumed = consumedMap.get(lotId) || 0;
                        const oldRem = parseW(item.remainingQuantity);
                        let newRem = Math.max(0, oldRem - consumed);

                        const remIds = (item.productionOrderIds || []).filter(id => id !== orderId);
                        const hasOtherActive = remIds.some(id => {
                            const o = productionOrders.find(po => po.id === id);
                            return o && (o.status === 'pending' || o.status === 'in_progress');
                        });

                        let newStatus = item.status;
                        if (newRem <= 0.05) {
                            newStatus = 'Consumido para fazer treliça';
                            newRem = 0;
                        } else if (!hasOtherActive) {
                            newStatus = 'Disponível - Suporte Treliça';
                        } else {
                            newStatus = 'Em Produção - Treliça';
                        }

                        stockUpdates.push({
                            id: item.id,
                            changes: {
                                remainingQuantity: Number(newRem.toFixed(2)),
                                labelWeight: Number(newRem.toFixed(2)),
                                productionOrderIds: remIds,
                                status: newStatus,
                                location: lotToRole.get(lotId) || item.location, // Assign support role as location
                                history: [...(item.history || []), {
                                    type: 'Consumido na Produção de Treliça',
                                    date: now,
                                    details: {
                                        'Ordem': orderToComplete.orderNumber,
                                        'Consumo': consumed.toFixed(2) + 'kg',
                                        'Saldo Anterior': oldRem.toFixed(2) + 'kg',
                                        'Saldo Novo': newRem.toFixed(2) + 'kg',
                                        'Status Novo': newStatus,
                                        'Local Novo': lotToRole.get(lotId) || item.location
                                    }
                                }]
                            }
                        });
                    }
                });
            } catch (err: any) {
                showNotification(`Erro no cálculo de treliça: ${err.message} `, 'error');
                return;
            }
        }


        try {
            const updatedOrder = await updateItem<ProductionOrderData>('production_orders', orderId, updates);
            setProductionOrders(prev => prev.map(o => o.id === orderId ? updatedOrder : o));

            for (const update of stockUpdates) {
                await updateItem<StockItem>('stock_items', update.id, update.changes);
            }

            const finalStock = await fetchTable<StockItem>('stock_items');
            setStock(finalStock);

            if (orderToComplete.machine === 'Treliça') {
                if (finalData.pontas) {
                    const pontasItems: PontaItem[] = finalData.pontas.map(p => ({
                        id: generateId('ponta'), productionDate: now, productionOrderId: orderId, orderNumber: orderToComplete.orderNumber,
                        productType: 'Ponta de Treliça', model: orderToComplete.trelicaModel!, size: `${p.size} `, quantity: p.quantity,
                        physicalQuantity: p.quantity, pendingTransferQuantity: 0, totalWeight: p.totalWeight, status: 'Disponível',
                        isConferred: false, opStartTime: orderToComplete.startTime, opEndTime: now
                    }));

                    for (const pi of pontasItems) await insertItem('pontas_stock', pi);
                    const allPontas = await fetchTable<PontaItem>('pontas_stock');
                    setPontasStock(allPontas.sort((a, b) => new Date(b.productionDate).getTime() - new Date(a.productionDate).getTime()));
                }
                const weight = updates.actualProducedWeight || 0;
                if (weight > 0) {
                    const fg: FinishedProductItem = {
                        id: generateId('fg'), productionDate: now, productionOrderId: orderId, orderNumber: orderToComplete.orderNumber,
                        productType: 'Treliça', model: orderToComplete.trelicaModel!, size: `${orderToComplete.tamanho!} `,
                        quantity: finalData.actualProducedQuantity || 0, physicalQuantity: finalData.actualProducedQuantity || 0,
                        pendingTransferQuantity: 0, totalWeight: weight, status: 'Disponível',
                        isConferred: false, opStartTime: orderToComplete.startTime, opEndTime: now
                    };

                    await insertItem('finished_goods', fg);
                    const allFG = await fetchTable<FinishedProductItem>('finished_goods');
                    setFinishedGoods(allFG.sort((a, b) => new Date(b.productionDate).getTime() - new Date(a.productionDate).getTime()));
                }
            }
            showNotification(`Ordem ${orderToComplete.orderNumber} finalizada com sucesso.`, 'success');
        } catch (err: any) {
            console.error('Erro fatal ao finalizar ordem:', err);
            showNotification(`Erro ao salvar finalização: ${err.message} `, 'error');
        }
    };

    const recordLotWeight = async (orderId: string, lotId: string, finalWeight?: number | null, measuredGauge?: number) => {
        console.log(`[Trefila] Registrando peso/bitola para lote ${lotId} na ordem ${orderId}:`, { finalWeight, measuredGauge });
        try {
            // Fetch the latest version of the order using fetchByColumn which handles camelCase conversion
            const orders = await fetchByColumn<ProductionOrderData>('production_orders', 'id', orderId);
            const order = orders[0];

            if (!order) {
                console.error('Order not found for weight update:', orderId);
                showNotification('Erro ao buscar dados da ordem.', 'error');
                return;
            }

            // Map and merge updates - support both lotId and lot_id
            const currentProcessedLots = order.processedLots || (order as any).processed_lots || [];
            const newProcessedLots = currentProcessedLots.map((p: any) => {
                const pLotId = p.lotId || p.lot_id;
                if (pLotId === lotId) {
                    const updatedWeight = finalWeight !== undefined ? finalWeight : (p.finalWeight ?? p.final_weight);
                    const updatedGauge = measuredGauge !== undefined ? measuredGauge : (p.measuredGauge ?? p.measured_gauge);
                    return {
                        ...p,
                        lotId: pLotId,
                        finalWeight: updatedWeight,
                        measuredGauge: updatedGauge,
                        final_weight: updatedWeight,
                        measured_gauge: updatedGauge
                    };
                }
                return p;
            });

            // Calculate actualProducedWeight as the sum of all weighed lots
            const newActualWeight = newProcessedLots.reduce((sum: number, lot: any) => sum + (lot.finalWeight || lot.final_weight || 0), 0);

            // Use updateItem service which handles snake_case conversion for the database
            const updatedOrder = await updateItem<ProductionOrderData>('production_orders', orderId, {
                processedLots: newProcessedLots,
                actualProducedWeight: newActualWeight
            });

            // 3. Find and update the shift report that contains this lotId
            const matchingReport = shiftReports?.find(r =>
                r.productionOrderId === orderId &&
                (r.processedLots || (r as any).processed_lots || []).some((l: any) => (l.lotId || l.lot_id) === lotId)
            );
            if (matchingReport) {
                const currentReportLots = matchingReport.processedLots || (matchingReport as any).processed_lots || [];
                const updatedReportLots = currentReportLots.map((l: any) => {
                    const lLotId = l.lotId || l.lot_id;
                    if (lLotId === lotId) {
                        const updatedWeight = finalWeight !== undefined ? finalWeight : (l.finalWeight ?? l.final_weight);
                        const updatedGauge = measuredGauge !== undefined ? measuredGauge : (l.measuredGauge ?? l.measured_gauge);
                        return {
                            ...l,
                            lotId: lLotId,
                            finalWeight: updatedWeight,
                            measuredGauge: updatedGauge,
                            final_weight: updatedWeight,
                            measured_gauge: updatedGauge
                        };
                    }
                    return l;
                });

                const reportWeight = updatedReportLots.reduce((sum: number, l: any) => sum + (l.finalWeight || 0), 0);

                // Calculate meters for Trefila
                const bitolaMm = parseFloat(order.targetBitola || '0');
                const steelDensityKgPerM3 = 7850;
                const radiusM = (bitolaMm / 1000) / 2;
                const areaM2 = Math.PI * Math.pow(radiusM, 2);
                const volumeM3 = reportWeight / steelDensityKgPerM3;
                const reportMeters = areaM2 > 0 ? volumeM3 / areaM2 : 0;

                await updateItem('shift_reports', matchingReport.id, {
                    processedLots: updatedReportLots,
                    totalProducedWeight: reportWeight,
                    totalProducedMeters: reportMeters
                });

                // Update local state for shiftReports as well
                setShiftReports(prev => prev.map(r => r.id === matchingReport.id ? {
                    ...r,
                    processedLots: updatedReportLots,
                    totalProducedWeight: reportWeight,
                    totalProducedMeters: reportMeters
                } : r));
            }

            setProductionOrders(prev => prev.map(o => o.id === orderId ? updatedOrder : o));
            showNotification('Dados do lote salvos com sucesso.', 'success');
        } catch (error: any) {
            console.error('Error updating lot weight/gauge:', error);
            showNotification('Erro ao registrar dados no banco.', 'error');
        }
    };

    const recordPackageWeight = async (orderId: string, packageData: { packageNumber: number; quantity: number; weight: number; }) => {
        const fetchedOrders = await fetchByColumn<ProductionOrderData>('production_orders', 'id', orderId);
        const order = fetchedOrders[0];
        if (!order) return;
        const nowIso = new Date().toISOString();
        const newPackage: WeighedPackage = { ...packageData, timestamp: nowIso };
        const newWeighedPackages = [...(order.weighedPackages || []).filter(p => p.packageNumber !== packageData.packageNumber), newPackage].sort((a, b) => a.packageNumber - b.packageNumber);

        // Acumular total de peças de todos os pacotes pesados para garantir que actualProducedQuantity nunca fique zerada
        const totalPackagePieces = newWeighedPackages.reduce((acc, p) => acc + (Number(p.quantity) || 200), 0);
        const prevQty = Number(order.actualProducedQuantity) || 0;
        const updatedQty = Math.max(prevQty, totalPackagePieces);
        const deltaPieces = Math.max(0, updatedQty - prevQty);

        const updates: Partial<ProductionOrderData> = {
            weighedPackages: newWeighedPackages,
            actualProducedQuantity: updatedQty,
            lastQuantityUpdate: nowIso
        };

        try {
            const updatedOrder = await updateItem<ProductionOrderData>('production_orders', orderId, updates);
            setProductionOrders(prev => prev.map(o => o.id === orderId ? updatedOrder : o));
            showNotification(`Peso do pacote #${packageData.packageNumber} registrado (${updatedQty} pçs acumuladas).`, 'success');

            // Abater o consumo das bobinas nos porta-rolos da Treliça proporcional ao acréscimo
            const machine = order.machine || order.scheduledMachine || '';
            if (machine.startsWith('Treliça') && deltaPieces > 0) {
                const model = order.trelicaModel || (order as any)?.trelica_model || '';
                const tamanho = order.tamanho;
                deductTrelicaSpoolStandConsumption(machine, model, tamanho, deltaPieces).catch(e => {
                    console.warn('Erro ao abater nível das bobinas no pacote:', e);
                });
            }
        } catch (error) {
            showNotification('Erro ao registrar pacote.', 'error');
        }
    };

    const addLotToOrder = async (orderId: string, lotIdOrIds: string | string[]) => {
        const lotIds = Array.isArray(lotIdOrIds) ? lotIdOrIds : [lotIdOrIds];
        if (lotIds.length === 0) return;

        console.log(`[Trefila] Adicionando ${lotIds.length} lote(s) à ordem ${orderId}:`, lotIds);
        const fetchedOrders = await fetchByColumn<ProductionOrderData>('production_orders', 'id', orderId);
        const order = fetchedOrders[0];
        if (!order) {
            console.error(`[Trefila] Ordem não encontrada: ${orderId}`);
            return;
        }

        const currentLots = Array.isArray(order.selectedLotIds)
            ? (order.selectedLotIds as any[]).map((l: any) => typeof l === 'string' ? l : (l?.lotId || l?.id)).filter(Boolean)
            : [];

        const newUniqueLotIds = lotIds.filter(id => !currentLots.includes(id));
        if (newUniqueLotIds.length === 0) {
            showNotification('O(s) lote(s) selecionado(s) já constam nesta ordem.', 'error');
            return;
        }

        // Calcular peso somado dos novos lotes a partir do estoque para aumentar meta a produzir
        const addedWeight = newUniqueLotIds.reduce((sum, id) => {
            const item = stock.find(s => s.id === id);
            return sum + (Number(item?.remainingQuantity || item?.initialQuantity) || 0);
        }, 0);

        const currentTotalWeight = Number(order.totalWeight) || Number(order.quantityToProduce) || 0;
        const newTotalWeight = currentTotalWeight + addedWeight;

        const isTrefila = (typeof order.machine === 'string' && order.machine.startsWith('Trefila')) ||
            (typeof order.scheduledMachine === 'string' && order.scheduledMachine.startsWith('Trefila'));

        const updates: Partial<ProductionOrderData> = {
            selectedLotIds: [...currentLots, ...newUniqueLotIds],
            lastQuantityUpdate: new Date().toISOString()
        };

        if (isTrefila && addedWeight > 0) {
            updates.totalWeight = newTotalWeight;
            updates.quantityToProduce = newTotalWeight;
        }

        try {
            const updatedOrder = await updateItem<ProductionOrderData>('production_orders', orderId, updates);
            setProductionOrders(prev => prev.map(o => o.id === orderId ? updatedOrder : o));
            const weightMsg = addedWeight > 0 ? ` (+${addedWeight.toLocaleString('pt-BR')} kg adicionados à meta)` : '';
            showNotification(`${newUniqueLotIds.length} lote(s) adicionado(s) à ordem com sucesso${weightMsg}.`, 'success');
        } catch (error) {
            console.error('[Trefila] Erro ao adicionar lotes:', error);
            showNotification('Erro ao adicionar lotes à ordem.', 'error');
        }
    };

    const updateProducedQuantity = async (orderId: string, quantity: number) => {
        try {
            const now = new Date().toISOString();
            const currentOrder = productionOrders.find(o => o.id === orderId);
            const prevQty = Number(currentOrder?.actualProducedQuantity) || 0;
            const deltaPieces = Math.max(0, quantity - prevQty);

            const updates: Partial<ProductionOrderData> = {
                actualProducedQuantity: quantity,
                lastQuantityUpdate: now
            };

            // Auto-saneamento de operatorLogs: se houver logs fechados posicionados APÓS um log aberto,
            // reordena cronologicamente os fechados antes do aberto e re-encadeia startQuantity/endQuantity.
            const rawLogs: any[] = currentOrder?.operatorLogs || (currentOrder as any)?.operator_logs || [];
            const firstOpenIdx = rawLogs.findIndex((l: any) => !l.endTime && !l.end_time);
            const hasClosedAfterOpen = firstOpenIdx !== -1 && rawLogs.slice(firstOpenIdx + 1).some((l: any) => Boolean(l.endTime || l.end_time));
            if (hasClosedAfterOpen) {
                const sorted = [...rawLogs].sort((a: any, b: any) => {
                    const aEnd = a.endTime ?? a.end_time ?? null;
                    const bEnd = b.endTime ?? b.end_time ?? null;
                    if (!aEnd !== !bEnd) return !aEnd ? 1 : -1;
                    const aCr = Boolean(a.action?.includes('Criada no PCP') || a.operator === 'GHOST_ORDER_FLAG');
                    const bCr = Boolean(b.action?.includes('Criada no PCP') || b.operator === 'GHOST_ORDER_FLAG');
                    if (aCr !== bCr) return aCr ? -1 : 1;
                    const tA = new Date(a.startTime || a.start_time || aEnd || 0).getTime() || 0;
                    const tB = new Date(b.startTime || b.start_time || bEnd || 0).getTime() || 0;
                    return tA - tB;
                });
                let acc = 0;
                updates.operatorLogs = sorted.map((l: any) => {
                    const hasEnd = Boolean(l.endTime ?? l.end_time);
                    const sQ = Number(l.startQuantity ?? l.start_quantity ?? 0) || 0;
                    const eQ = Number(l.endQuantity ?? l.end_quantity ?? 0) || 0;
                    if (hasEnd) {
                        const diff = Math.max(0, eQ - sQ);
                        const newStart = acc;
                        acc += diff;
                        return { ...l, startQuantity: newStart, start_quantity: newStart, endQuantity: acc, end_quantity: acc };
                    } else {
                        return { ...l, startQuantity: acc, start_quantity: acc };
                    }
                });
            }

            const updatedOrder = await updateItem<ProductionOrderData>('production_orders', orderId, updates);
            setProductionOrders(prev => prev.map(o => o.id === orderId ? updatedOrder : o));
            showNotification('Contagem de peças atualizada.', 'success');

            // Se for máquina de Treliça e houve acréscimo de peças, abater o consumo das bobinas nos porta-rolos
            const machine = currentOrder?.machine || updatedOrder?.machine || '';
            if (machine.startsWith('Treliça') && deltaPieces > 0) {
                const model = currentOrder?.trelicaModel || (currentOrder as any)?.trelica_model || updatedOrder?.trelicaModel || '';
                const tamanho = currentOrder?.tamanho || updatedOrder?.tamanho;
                deductTrelicaSpoolStandConsumption(machine, model, tamanho, deltaPieces).catch(e => {
                    console.warn('Erro ao abater nível das bobinas:', e);
                });
            }
        } catch (error) { showNotification('Erro ao atualizar contagem.', 'error'); }
    };

    const addPartsRequest = async (data: Omit<PartsRequest, 'id' | 'date' | 'operator' | 'status'>) => {
        if (!currentUser) return;
        const activeOrder = productionOrders.find(o => o.status === 'in_progress');
        if (!activeOrder) return;
        const newRequest: PartsRequest = { ...data, id: generateId('part'), date: new Date().toISOString(), operator: currentUser.username, status: 'Pendente', machine: activeOrder.machine, productionOrderId: activeOrder.id };
        try {
            await insertItem<PartsRequest>('parts_requests', newRequest);
            showNotification('Solicitação de peças enviada.', 'success');
        } catch (error) { showNotification('Erro ao enviar solicitação.', 'error'); }
    };

    const logPostProductionActivity = async (activity: string) => {
        if (!currentUser) return;
        let targetOrderIndex = -1;
        let latestEndTime = 0;
        productionOrders.forEach((order, index) => {
            if (order.status === 'completed' && order.endTime) {
                const orderEndTime = new Date(order.endTime).getTime();
                const hasOpenLog = (order.operatorLogs || []).some(log => log.operator === currentUser.username && !log.endTime);
                if (hasOpenLog && orderEndTime > latestEndTime) { latestEndTime = orderEndTime; targetOrderIndex = index; }
            }
        });
        if (targetOrderIndex !== -1) {
            const targetOrder = { ...productionOrders[targetOrderIndex] };
            const logsCopy = [...(targetOrder.operatorLogs || [])];
            const logIndex = logsCopy.findIndex(log => log.operator === currentUser.username && !log.endTime);
            if (logIndex !== -1) {
                const updatedActivities = [...(logsCopy[logIndex].postProductionActivities || []), { timestamp: new Date().toISOString(), description: activity }];
                logsCopy[logIndex] = { ...logsCopy[logIndex], postProductionActivities: updatedActivities };
                try {
                    const updatedOrder = await updateItem('production_orders', targetOrder.id, { operatorLogs: logsCopy });
                    setProductionOrders(prev => prev.map(o => o.id === targetOrder.id ? updatedOrder : o));
                    showNotification('Atividade registrada.', 'success');
                } catch (error) { showNotification('Erro ao registrar atividade.', 'error'); }
            }
        }
    };

    const handleAddStickyNote = async (content: string, color: string) => {
        if (!currentUser) return;
        const newNote: StickyNote = {
            id: generateId('note'),
            content,
            color,
            author: currentUser.username,
            date: new Date().toISOString(),
            completed: false
        };
        try {
            await insertItem('sticky_notes', newNote);
            setStickyNotes(prev => [...prev, newNote]); // Update local state after successful DB insert
        } catch (e) {
            console.error('Notes error', e);
            // Fallback to local state if table doesn't exist (for UX)
            setStickyNotes(prev => [...prev, newNote]);
            showNotification('Lembrete salvo localmente (Banco offline).', 'warning');
        }
    };

    const handleDeleteStickyNote = async (id: string) => {
        try {
            await deleteItem('sticky_notes', id);
            setStickyNotes(prev => prev.filter(n => n.id !== id)); // Update local state after successful DB delete
        } catch (e) {
            console.error('Notes error', e);
            setStickyNotes(prev => prev.filter(n => n.id !== id));
            showNotification('Erro ao excluir lembrete (Excluído localmente).', 'warning');
        }
    };

    const handleToggleStickyNote = async (id: string) => {
        const note = stickyNotes.find(n => n.id === id);
        if (!note) return;
        try {
            await updateItem('sticky_notes', id, { completed: !note.completed });
            setStickyNotes(prev => prev.map(n => n.id === id ? { ...n, completed: !n.completed } : n)); // Update local state
        } catch (e) {
            console.error('Notes error', e);
            setStickyNotes(prev => prev.map(n => n.id === id ? { ...n, completed: !n.completed } : n));
            showNotification('Erro ao atualizar lembrete (Atualizado localmente).', 'warning');
        }
    };

    const handleAddMeeting = async (title: string, date: string) => {
        if (!currentUser) return;
        const newMeetingData: Partial<Meeting> = {
            title,
            meetingDate: date,
            createdAt: new Date().toISOString(),
            author: currentUser.username,
            items: []
        };
        try {
            const savedMeeting = await insertItem<Meeting>('meetings', newMeetingData);
            setMeetings(prev => [savedMeeting, ...prev]);
            showNotification('Reunião agendada com sucesso!', 'success');
        } catch (e) {
            console.error('Meeting error', e);
            showNotification('Erro ao salvar reunião no banco.', 'error');
        }
    };

    const handleUpdateMeeting = async (id: string, updates: Partial<Meeting>) => {
        try {
            const meeting = meetings.find(m => m.id === id);
            if (!meeting) return;

            // Optimistic update
            setMeetings(prev => prev.map(m => m.id === id ? { ...m, ...updates } : m));

            await updateItem('meetings', id, updates);
        } catch (e) {
            console.error('Meeting update error', e);
            showNotification('Erro ao atualizar reunião.', 'error');
        }
    };

    const handleDeleteMeeting = async (id: string) => {
        try {
            await deleteItem('meetings', id);
            setMeetings(prev => prev.filter(m => m.id !== id));
            showNotification('Reunião excluída.', 'success');
        } catch (e) {
            console.error('Meeting delete error', e);
            showNotification('Erro ao excluir reunião.', 'error');
        }
    };

    const registerProduction = async (machine: MachineType, producedWeight: number) => {
        const newRecord: ProductionRecord = { id: generateId('prod'), date: new Date().toISOString(), machine, producedWeight, consumedLots: [] };
        try {
            await insertItem<ProductionRecord>('production_records', newRecord);
            showNotification(`Produção registrada.`, 'success');
        } catch (error) { showNotification('Erro ao registrar produção.', 'error'); }
    };

    const deleteFinishedGoods = async (ids: string[]) => {
        if (!confirm('Excluir itens?')) return;
        try {
            for (const id of ids) await deleteItem('finished_goods', id);
            setFinishedGoods(prev => prev.filter(item => !ids.includes(item.id)));
            const pontasToDelete = pontasStock.filter(p => ids.includes(p.id));
            for (const p of pontasToDelete) await deleteItem('pontas_stock', p.id);
            if (pontasToDelete.length > 0) setPontasStock(prev => prev.filter(p => !ids.includes(p.id)));
            showNotification('Excluído.', 'success');
        } catch (error) { showNotification('Erro ao excluir.', 'error'); }
    };

    const updateFinishedGood = async (id: string, updates: Partial<FinishedProductItem>, movement?: StockMovement) => {
        try {
            const item = finishedGoods.find(i => i.id === id);
            if (!item) return;

            // Mapeamento para o banco de dados (snake_case)
            const dbUpdates: any = {};
            if (updates.quantity !== undefined) dbUpdates.quantity = updates.quantity;
            if (updates.physicalQuantity !== undefined) dbUpdates.physical_quantity = updates.physicalQuantity;
            if (updates.pendingTransferQuantity !== undefined) dbUpdates.pending_transfer_quantity = updates.pendingTransferQuantity;
            if (updates.movementHistory !== undefined) dbUpdates.movement_history = updates.movementHistory;
            if (updates.isConferred !== undefined) dbUpdates.is_conferred = updates.isConferred;
            if (updates.conferralJustification !== undefined) dbUpdates.conferral_justification = updates.conferralJustification;
            if (updates.opStartTime !== undefined) dbUpdates.op_start_time = updates.opStartTime;
            if (updates.opEndTime !== undefined) dbUpdates.op_end_time = updates.opEndTime;

            // Re-calcula peso se a quantidade virtual mudar
            if (updates.quantity !== undefined) {
                const weightPerPiece = item.quantity > 0 ? item.totalWeight / item.quantity : 0;
                dbUpdates.total_weight = weightPerPiece * updates.quantity;
                updates.totalWeight = dbUpdates.total_weight;
            }

            await updateItem('finished_goods', id, dbUpdates);
            setFinishedGoods(prev => prev.map(i => i.id === id ? { ...i, ...updates } : i));

            if (movement) {
                showNotification(`Movimentação de ${movement.quantity} realizada.`, 'success');
            }
        } catch (error) { showNotification('Erro ao atualizar.', 'error'); }
    };

    const resetTrelicaStock = async (operatorName: string) => {
        try {
            const trelicaItems = finishedGoods.filter(i =>
                i.productType === 'Treliça' &&
                (i.quantity > 0 || i.physicalQuantity > 0 || (i.pendingTransferQuantity || 0) > 0)
            );

            if (trelicaItems.length === 0) {
                showNotification('Nenhum item com estoque ativo para zerar.', 'warning');
                return;
            }

            const now = new Date().toISOString();

            for (const item of trelicaItems) {
                const movement: StockMovement = {
                    id: Math.random().toString(36).substring(2, 11),
                    date: now,
                    type: 'adjustment',
                    from: 'system',
                    to: 'out',
                    quantity: item.quantity,
                    operator: operatorName,
                    observations: 'Zerar Estoque Geral (Senha do Gestor)'
                };

                const dbUpdates: any = {
                    quantity: 0,
                    physical_quantity: 0,
                    pending_transfer_quantity: 0,
                    total_weight: 0,
                    is_conferred: true,
                    movement_history: [...(item.movementHistory || []), movement]
                };

                await updateItem('finished_goods', item.id, dbUpdates);
            }

            setFinishedGoods(prev => prev.map(item => {
                if (item.productType === 'Treliça' && (item.quantity > 0 || item.physicalQuantity > 0 || (item.pendingTransferQuantity || 0) > 0)) {
                    const movement: StockMovement = {
                        id: Math.random().toString(36).substring(2, 11),
                        date: now,
                        type: 'adjustment',
                        from: 'system',
                        to: 'out',
                        quantity: item.quantity,
                        operator: operatorName,
                        observations: 'Zerar Estoque Geral (Senha do Gestor)'
                    };
                    return {
                        ...item,
                        quantity: 0,
                        physicalQuantity: 0,
                        pendingTransferQuantity: 0,
                        totalWeight: 0,
                        isConferred: true,
                        movementHistory: [...(item.movementHistory || []), movement]
                    };
                }
                return item;
            }));

            showNotification('Estoque de treliças zerado com sucesso.', 'success');
        } catch (error) {
            console.error('Erro ao zerar estoque de treliças:', error);
            showNotification('Erro ao zerar o estoque no banco de dados.', 'error');
        }
    };

    const updatePonta = async (id: string, updates: Partial<PontaItem>, movement?: StockMovement) => {
        try {
            const item = pontasStock.find(i => i.id === id);
            if (!item) return;

            const dbUpdates: any = {};
            if (updates.quantity !== undefined) dbUpdates.quantity = updates.quantity;
            if (updates.physicalQuantity !== undefined) dbUpdates.physical_quantity = updates.physicalQuantity;
            if (updates.pendingTransferQuantity !== undefined) dbUpdates.pending_transfer_quantity = updates.pendingTransferQuantity;
            if (updates.movementHistory !== undefined) dbUpdates.movement_history = updates.movementHistory;
            if (updates.isConferred !== undefined) dbUpdates.is_conferred = updates.isConferred;
            if (updates.conferralJustification !== undefined) dbUpdates.conferral_justification = updates.conferralJustification;
            if (updates.opStartTime !== undefined) dbUpdates.op_start_time = updates.opStartTime;
            if (updates.opEndTime !== undefined) dbUpdates.op_end_time = updates.opEndTime;

            if (updates.quantity !== undefined) {
                const weightPerPiece = item.totalWeight / item.quantity;
                dbUpdates.total_weight = weightPerPiece * updates.quantity;
                updates.totalWeight = dbUpdates.total_weight;
            }

            await updateItem('pontas_stock', id, dbUpdates);
            setPontasStock(prev => prev.map(i => i.id === id ? { ...i, ...updates } : i));

            if (movement) {
                showNotification(`Movimentação de ${movement.quantity} realizada.`, 'success');
            }
        } catch (error) { showNotification('Erro ao atualizar ponta.', 'error'); }
    };


    const addManualFinishedGood = async (itemData: Omit<FinishedProductItem, 'id' | 'status' | 'productionDate'>) => {
        const newItem: FinishedProductItem = {
            ...itemData,
            id: generateId('fg'),
            physicalQuantity: itemData.quantity, // Espelha o virtual imediatamente
            pendingTransferQuantity: 0,
            isConferred: false, // Inicia não conferido (Aguardando)
            status: 'Disponível',
            productionDate: new Date().toISOString()
        };

        try {
            await insertItem('finished_goods', newItem);
            setFinishedGoods(prev => [newItem, ...prev]);
            showNotification('Item adicionado ao estoque.', 'success');
        } catch (error) { showNotification('Erro ao adicionar item.', 'error'); }
    };


    const deleteShiftReport = async (reportId: string) => {
        if (!isGestorUser) {
            showNotification('Apenas Gestores ou Administradores têm permissão para excluir relatórios de turno.', 'error');
            return;
        }

        const report = shiftReports?.find(r => r.id === reportId);
        if (!report) {
            showNotification('Relatório não encontrado.', 'error');
            return;
        }

        const confirmDelete = confirm(
            `⚠️ EXCLUSÃO DE RELATÓRIO DE TURNO\n\n` +
            `Operador: ${report.operator}\nMáquina: ${report.machine}\nData: ${new Date(report.date || report.shiftStartTime || '').toLocaleDateString('pt-BR')}\n` +
            `Produção no Relatório: ${report.totalProducedQuantity || 0} pçs / ${report.totalProducedWeight || 0} kg\n\n` +
            `Tem certeza que deseja excluir este relatório?`
        );
        if (!confirmDelete) return;

        // Perguntar explicitamente se deseja abater da OP ou apenas apagar o relatório duplicado
        const shouldDeduct = confirm(
            `🔒 TRAVA DE SEGURANÇA DE PRODUÇÃO:\n\n` +
            `Deseja também SUBTRAIR as ${report.totalProducedQuantity || 0} pçs / ${report.totalProducedWeight || 0} kg da Ordem de Produção mãe?\n\n` +
            `• [OK] = Sim, abater as peças da OP mãe e remover o log.\n` +
            `• [CANCELAR] = Não, MANTER a quantidade da OP mãe intacta (recomendado se for relatório duplicado ou correção de registro).`
        );

        try {
            // 1. Delete from database
            await deleteItem('shift_reports', reportId);

            // 2. Subtract from parent order ONLY if explicitly requested by manager
            if (shouldDeduct && report.productionOrderId) {
                const parentOrder = productionOrders?.find(o => o.id === report.productionOrderId);
                if (parentOrder) {
                    const qtyDelta = -(report.totalProducedQuantity || 0);
                    const newQty = Math.max(0, (parentOrder.actualProducedQuantity || 0) + qtyDelta);
                    const newWeight = Math.max(0, (parentOrder.actualProducedWeight || 0) - (report.totalProducedWeight || 0));

                    const orderUpdates: Partial<ProductionOrderData> = {
                        actualProducedQuantity: newQty,
                        actualProducedWeight: newWeight
                    };

                    if (parentOrder.operatorLogs && parentOrder.operatorLogs.length > 0) {
                        orderUpdates.operatorLogs = parentOrder.operatorLogs
                            .filter(log => {
                                const isMatch = log.operator === report.operator && log.startTime === report.shiftStartTime;
                                return !isMatch;
                            })
                            .map(log => {
                                if (!log.endTime) {
                                    return {
                                        ...log,
                                        startQuantity: Math.max(0, (log.startQuantity || 0) + qtyDelta)
                                    };
                                }
                                return log;
                            });
                    }

                    await updateProductionOrder(parentOrder.id, orderUpdates);
                }
            }

            // Update local state for shiftReports
            setShiftReports(prev => prev.filter(r => r.id !== reportId));
            showNotification(
                shouldDeduct
                    ? 'Relatório excluído e quantidades subtraídas da ordem.'
                    : 'Relatório excluído. As quantidades da ordem foram PRESERVADAS intactas.',
                'success'
            );
        } catch (error: any) {
            console.error("Erro ao excluir relatório:", error);
            showNotification(`Erro ao excluir o relatório: ${error.message || error}`, 'error');
        }
    };

    const handleUpdateShiftReport = async (reportId: string, updates: Partial<ShiftReport>) => {
        try {
            const originalReport = shiftReports?.find(r => r.id === reportId);
            if (!originalReport) throw new Error("Relatório não encontrado");

            const qtyDelta = (updates.totalProducedQuantity ?? originalReport.totalProducedQuantity ?? 0) - (originalReport.totalProducedQuantity ?? 0);
            const weightDelta = (updates.totalProducedWeight ?? originalReport.totalProducedWeight ?? 0) - (originalReport.totalProducedWeight ?? 0);

            // Update shift_reports in Supabase
            await updateItem('shift_reports', reportId, updates);

            // Update parent production order and adjust active shift startQuantity if present
            if (originalReport.productionOrderId) {
                const parentOrder = productionOrders?.find(o => o.id === originalReport.productionOrderId);
                if (parentOrder) {
                    const orderUpdates: Partial<ProductionOrderData> = {
                        actualProducedQuantity: Math.max(0, (parentOrder.actualProducedQuantity || 0) + qtyDelta),
                        actualProducedWeight: Math.max(0, (parentOrder.actualProducedWeight || 0) + weightDelta)
                    };

                    if (parentOrder.operatorLogs && parentOrder.operatorLogs.length > 0) {
                        orderUpdates.operatorLogs = parentOrder.operatorLogs.map(log => {
                            // If it's the operator log of this shift report, update its endQuantity
                            if (log.operator === originalReport.operator && log.startTime === originalReport.shiftStartTime) {
                                return {
                                    ...log,
                                    endQuantity: (log.startQuantity || 0) + (updates.totalProducedQuantity ?? originalReport.totalProducedQuantity ?? 0)
                                };
                            }
                            // If it's the active operator log, adjust its startQuantity
                            if (!log.endTime) {
                                return {
                                    ...log,
                                    startQuantity: Math.max(0, (log.startQuantity || 0) + qtyDelta)
                                };
                            }
                            return log;
                        });
                    }

                    await updateProductionOrder(parentOrder.id, orderUpdates);
                }
            }
            // Update local state for shiftReports as well
            setShiftReports(prev => prev.map(r => r.id === reportId ? { ...r, ...updates } : r));
            showNotification('Relatório de turno atualizado com sucesso!', 'success');
        } catch (error: any) {
            console.error("Erro ao atualizar relatório:", error);
            showNotification(`Erro ao atualizar relatório: ${error.message || error}`, 'error');
            throw error;
        }
    };

    const renderPage = () => {
        const mcProps = {
            setPage, stock, currentUser, registerProduction, productionOrders, shiftReports,
            startProductionOrder, startOperatorShift, endOperatorShift, logDowntime,
            logResumeProduction, startLotProcessing, finishLotProcessing, recordLotWeight,
            addPartsRequest, logPostProductionActivity, completeProduction, recordPackageWeight,
            updateProducedQuantity, users, deleteShiftReport, gauges, cancelProductionOrder,
            pauseProductionOrder, resumeProductionOrder, addLotToOrder, downtimeConfigs,
            updateProductionOrder, onUpdateReport: handleUpdateShiftReport,
            reviewAutoClosedShiftQuantity,
            pcpShiftConfig,
            holidays: pcpHolidays
        };

        switch (page) {
            case 'login': return <Login onLogin={handleLogin} error={notification?.type === 'error' ? notification.message : null} />;
            case 'menu': return <MainMenu setPage={setPage} onLogout={handleLogout} currentUser={currentUser} />;
            case 'stock': return <StockControl stock={stock} conferences={conferences} transfers={transfers} setPage={setPage} addConference={addConference} deleteStockItem={deleteStockItem} updateStockItem={(item) => updateStockItem(item.id, item)} createTransfer={createTransfer} editConference={editConference} deleteConference={deleteConference} productionOrders={productionOrders} initialView="list" gauges={gauges} currentUser={currentUser} />;

            case 'stockAdd': return <StockControl stock={stock} conferences={conferences} transfers={transfers} setPage={setPage} addConference={addConference} deleteStockItem={deleteStockItem} updateStockItem={(item) => updateStockItem(item.id, item)} createTransfer={createTransfer} editConference={editConference} deleteConference={deleteConference} productionOrders={productionOrders} initialView="add" gauges={gauges} currentUser={currentUser} />;

            case 'stockTransfer': return <StockTransfer stock={stock} transfers={transfers} setPage={setPage} createTransfer={createTransfer} gauges={gauges} />;
            case 'stockLabels': return <LabelGenerator stock={stock} gauges={gauges} setPage={setPage} />;
            case 'trefilaFechamentoOP': return <ReportsFechamentoOP stock={stock} productionOrders={productionOrders} currentUser={currentUser} setPage={setPage} />;
            case 'trelicaFinalReport': return <ReportsFinalTrelica stock={stock} setPage={setPage} gauges={gauges} />;
            case 'trefila': return <MachineControl machineType="Trefila" {...mcProps} initialView="dashboard" initialModal={null} />;
            case 'trefilaInProgress': return <MachineControl machineType="Trefila" {...mcProps} initialView="in_progress" initialModal={null} />;
            case 'trefilaPending': return <MachineControl machineType="Trefila" {...mcProps} initialView="pending" initialModal={null} />;
            case 'trefilaCompleted': return <MachineControl machineType="Trefila" {...mcProps} initialView="completed" initialModal={null} />;
            case 'trefilaReports': return <MachineControl machineType="Trefila" {...mcProps} initialView="dashboard" initialModal="reports" />;
            case 'trefilaParts': return <MachineControl machineType="Trefila" {...mcProps} initialView="dashboard" initialModal="parts" />;
            case 'trefilaWeighing': return <TrefilaWeighing productionOrders={productionOrders} stock={stock} recordLotWeight={recordLotWeight} />;
            case 'trefilaRings': return <MachineControl machineType="Trefila" {...mcProps} initialView="dashboard" initialModal="rings" />;
            case 'trefilaBitolaCheck': return <MachineControl machineType="Trefila" {...mcProps} initialView="dashboard" initialModal="bitolaCheck" />;

            case 'trelica': return <MachineControl machineType="Treliça" {...mcProps} initialView="dashboard" initialModal={null} />;
            case 'trelicaInProgress': return <MachineControl machineType="Treliça" {...mcProps} initialView="in_progress" initialModal={null} />;
            case 'trelicaPending': return <MachineControl machineType="Treliça" {...mcProps} initialView="pending" initialModal={null} />;
            case 'trelicaCompleted': return <MachineControl machineType="Treliça" {...mcProps} initialView="completed" initialModal={null} />;
            case 'trelicaReports': return <MachineControl machineType="Treliça" {...mcProps} initialView="dashboard" initialModal="reports" />;
            case 'trelicaParts': return <MachineControl machineType="Treliça" {...mcProps} initialView="dashboard" initialModal="parts" />;

            case 'malha': return <MachineControl machineType="Malha" {...mcProps} initialView="dashboard" initialModal={null} />;
            case 'malhaInProgress': return <MachineControl machineType="Malha" {...mcProps} initialView="in_progress" initialModal={null} />;
            case 'malhaPending': return <MachineControl machineType="Malha" {...mcProps} initialView="pending" initialModal={null} />;
            case 'malhaCompleted': return <MachineControl machineType="Malha" {...mcProps} initialView="completed" initialModal={null} />;
            case 'malhaReports': return <MachineControl machineType="Malha" {...mcProps} initialView="dashboard" initialModal="reports" />;

            case 'productionOrder': return <ProductionOrder setPage={setPage} stock={stock} productionOrders={productionOrders} addProductionOrder={addProductionOrder} showNotification={showNotification} updateProductionOrder={updateProductionOrder} deleteProductionOrder={deleteProductionOrder} gauges={gauges} currentUser={currentUser} />;
            case 'productionOrderTrelica': return <ProductionOrderTrelica setPage={setPage} stock={stock} productionOrders={productionOrders} addProductionOrder={addProductionOrder} showNotification={showNotification} updateProductionOrder={updateProductionOrder} deleteProductionOrder={deleteProductionOrder} gauges={gauges} currentUser={currentUser} />;
            case 'productionOrderMalha': return <ProductionOrderMalha setPage={setPage} stock={stock} productionOrders={productionOrders} addProductionOrder={addProductionOrder} showNotification={showNotification} updateProductionOrder={updateProductionOrder} deleteProductionOrder={deleteProductionOrder} gauges={gauges} currentUser={currentUser} />;
            case 'productionDashboard': return <ProductionDashboard setPage={setPage} productionOrders={productionOrders} stock={stock} currentUser={currentUser} downtimeConfigs={downtimeConfigs} />;

            case 'productionScheduling': return <ProductionScheduling schedules={productionSchedules} setSchedules={setProductionSchedules} setPage={setPage} />;
            case 'productsManagement': return <ProductsManagement setPage={setPage} currentUser={currentUser} showNotification={showNotification} />;
            case 'trefilaControl': return <ProductionControl machineCategory="Trefila" setPage={setPage} productionOrders={productionOrders} shiftReports={shiftReports} currentUser={currentUser} onUpdateReport={handleUpdateShiftReport} onDeleteReport={deleteShiftReport} updateProductionOrder={updateProductionOrder} stock={stock} />;
            case 'trelicaControl': return <ProductionControl machineCategory="Treliça" setPage={setPage} productionOrders={productionOrders} shiftReports={shiftReports} currentUser={currentUser} onUpdateReport={handleUpdateShiftReport} onDeleteReport={deleteShiftReport} updateProductionOrder={updateProductionOrder} stock={stock} />;
            case 'malhaControl': return <ProductionControl machineCategory="Malha" setPage={setPage} productionOrders={productionOrders} shiftReports={shiftReports} currentUser={currentUser} onUpdateReport={handleUpdateShiftReport} onDeleteReport={deleteShiftReport} updateProductionOrder={updateProductionOrder} stock={stock} />;
            case 'reports': return <Reports setPage={setPage} stock={stock} trefilaProduction={trefilaProduction} trelicaProduction={trelicaProduction} malhaProduction={malhaProduction} gauges={gauges} productionOrders={productionOrders} shiftReports={shiftReports} />;
            case 'userManagement': return <UserManagement users={users} employees={employees} addUser={addUser} updateUser={updateUser} deleteUser={deleteUser} setPage={setPage} accessLogs={accessLogs} />;
            case 'finishedGoods': return <FinishedGoods finishedGoods={finishedGoods} pontasStock={pontasStock} setPage={setPage} finishedGoodsTransfers={finishedGoodsTransfers} createFinishedGoodsTransfer={createFinishedGoodsTransfer} onDelete={deleteFinishedGoods} onUpdateFinishedGood={updateFinishedGood} onUpdatePonta={updatePonta} currentUser={currentUser} users={users} />;
            case 'trelicaStock': return <TrelicaStockManager finishedGoods={finishedGoods} setPage={setPage} createFinishedGoodsTransfer={createFinishedGoodsTransfer} onDelete={deleteFinishedGoods} onUpdateQuantity={updateFinishedGood} onAddManual={addManualFinishedGood} currentUser={currentUser} productionOrders={productionOrders} stock={stock} users={users} onUpdateFinishedGood={updateFinishedGood} onResetStock={resetTrelicaStock} />;


            case 'partsManager': return <SparePartsManager />;
            case 'electrodesStock': return <StockControl stock={stock} conferences={conferences} transfers={transfers} setPage={setPage} addConference={addConference} deleteStockItem={deleteStockItem} updateStockItem={(item) => updateStockItem(item.id, item)} createTransfer={createTransfer} editConference={editConference} deleteConference={deleteConference} productionOrders={productionOrders} initialView="list" initialTab="eletrodos" gauges={gauges} currentUser={currentUser} />;
            case 'continuousImprovement': return <ContinuousImprovement setPage={setPage} />;
            case 'workInstructions': return <WorkInstructions setPage={setPage} />;
            case 'peopleManagement': return <PeopleManagement setPage={setPage} currentUser={currentUser} />;
            case 'documents': return <DocumentManager setPage={setPage} currentUser={currentUser} />;
            case 'gaugesManager': return <GaugesManager gauges={gauges} onAdd={addGauge} onDelete={deleteGauge} onUpdate={updateGauge} onRestoreDefaults={restoreDefaultGauges} />;
            case 'meetingsTasks':
                return <MeetingsTasks
                    meetings={meetings}
                    currentUser={currentUser}
                    employees={employees}
                    categories={meetingCategories}
                    onAddMeeting={handleAddMeeting}
                    onUpdateMeeting={handleUpdateMeeting}
                    onDeleteMeeting={handleDeleteMeeting}
                    onAddCategory={handleAddMeetingCategory}
                    onDeleteCategory={handleDeleteMeetingCategory}
                />;
            case 'laboratory': return <Laboratory setPage={setPage} currentUser={currentUser} gauges={gauges} />;
            case 'maintenance': return <MaintenanceManager currentUser={currentUser} />;
            case 'qualitySgq': return <QualitySGQManager setPage={setPage} currentUser={currentUser} />;
            case 'statisticalControl': return <StatisticalControlManager setPage={setPage} currentUser={currentUser} />;
            case 'epiRequests': return <EpiRequestsManager setPage={setPage} currentUser={currentUser} />;
            case 'adminProcesses': return (
                <AdminProcessKanban
                    productionOrders={productionOrders}
                    gauges={gauges}
                    stock={stock}
                    conferences={conferences}
                    users={users}
                    currentUser={currentUser}
                    setPage={setPage}
                    deleteProductionOrder={deleteProductionOrder}
                    onConvertStockToCa60={async ({ orderNumber, machineName, conversions, performedBy, productionStartDate, productionEndDate }) => {
                        const nowIso = new Date().toISOString();
                        const todayDate = nowIso.slice(0, 10);
                        const fmtBrDate = (iso?: string) => {
                            if (!iso) return todayDate.split('-').reverse().join('/');
                            if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso.split('-').reverse().join('/');
                            const d = new Date(iso);
                            if (isNaN(d.getTime())) return todayDate.split('-').reverse().join('/');
                            return d.toLocaleDateString('pt-BR');
                        };
                        const prodInicioBr = fmtBrDate(productionStartDate);
                        const prodFimBr = fmtBrDate(productionEndDate);
                        const produzidoPeriodo =
                            prodInicioBr === prodFimBr
                                ? prodInicioBr
                                : `de ${prodInicioBr} até ${prodFimBr}`;

                        const consumedIds = new Set<string>();
                        const updatedStockMap = new Map<string, Partial<StockItem>>();
                        const createdItems: StockItem[] = [];

                        for (const conv of conversions) {
                            const srcItem = conv.sourceLotId ? stock.find((s) => s.id === conv.sourceLotId) : undefined;
                            const srcConf = conferences.find(
                                (c) =>
                                    (srcItem?.conferenceNumber && c.conferenceNumber === srcItem.conferenceNumber) ||
                                    (Array.isArray(c.lots) &&
                                        c.lots.some((l) => (l.internalLot || '').trim().toLowerCase() === (conv.sourceLotNumber || '').trim().toLowerCase()))
                            );
                            const rawEntryIso = srcConf?.date || srcItem?.history?.[0]?.date || (srcItem?.entryDate ? `${srcItem.entryDate}T12:00:00.000Z` : nowIso);
                            const entryDtObj = new Date(rawEntryIso);
                            const entradaDateBr = !isNaN(entryDtObj.getTime()) ? entryDtObj.toLocaleDateString('pt-BR') : fmtBrDate(srcItem?.entryDate);
                            const entradaTimeBr = !isNaN(entryDtObj.getTime()) ? entryDtObj.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '-';
                            const fioEntradaTxt = `Fio Máquina ${conv.sourceBitola || srcItem?.bitola || ''}`.trim();
                            const pesoEntradaTxt = `${Math.round(conv.sourceWeight || srcItem?.initialQuantity || 0).toLocaleString('pt-BR')} kg`;
                            const pesoSaidaTxt = `${Math.round(conv.outputWeight).toLocaleString('pt-BR')} kg`;
                            const confNum = srcConf?.conferenceNumber || srcItem?.conferenceNumber || '-';
                            const confOperator = srcConf?.operator || 'gestor';
                            const todayBrStr = todayDate.split('-').reverse().join('/');
                            const nowTimeBr = new Date(nowIso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
                            const machineUpper = (machineName || 'TREFILA 1').toUpperCase();

                            const entryEvent = {
                                type: `Entrada do Lote (${conv.sourceLotNumber || srcItem?.internalLot || '-'})`,
                                date: rawEntryIso,
                                details: {
                                    'Conferência': confNum,
                                    'Fio de Entrada': fioEntradaTxt,
                                    'Peso de Entrada': pesoEntradaTxt,
                                    'Data': entradaDateBr,
                                    'Horário': entradaTimeBr,
                                    'Responsável': confOperator,
                                },
                            };

                            const prodEvent = {
                                type: `Conversão (${machineUpper})`,
                                date: nowIso,
                                details: {
                                    'OP': `#${orderNumber}`,
                                    'Peso Saída': pesoSaidaTxt,
                                    'Data': todayBrStr,
                                    'Horário': nowTimeBr,
                                    'Responsável': performedBy,
                                    'Máquina': machineUpper,
                                },
                            };

                            if (conv.sourceLotId && !consumedIds.has(conv.sourceLotId) && srcItem) {
                                consumedIds.add(conv.sourceLotId);
                                const changes: Partial<StockItem> = {
                                    status: 'Consumido',
                                    remainingQuantity: 0,
                                    lastMovement: nowIso,
                                    history: [...(srcItem.history || []), prodEvent],
                                };
                                await updateItem<StockItem>('stock_items', srcItem.id, changes);
                                updatedStockMap.set(srcItem.id, changes);
                            }

                            const newId = generateId('LOT');
                            const newLot: StockItem = {
                                id: newId,
                                internalLot: conv.newLotNumber,
                                runNumber: srcItem?.runNumber || '',
                                steelType: 'CA-60',
                                materialType: 'CA-60',
                                bitola: conv.outputBitola as Bitola,
                                labelWeight: conv.outputWeight,
                                initialQuantity: conv.outputWeight,
                                remainingQuantity: conv.outputWeight,
                                weight: conv.outputWeight,
                                supplier: srcItem?.supplier || 'Produção Interna (Trefila)',
                                nfe: srcItem?.nfe || `OP-${orderNumber}`,
                                conferenceNumber: `OP-${orderNumber}`,
                                entryDate: todayDate,
                                status: 'Disponível',
                                sector: 'Trefila',
                                productCode: conv.outputProductCode || undefined,
                                description: conv.outputDescription || `CA-60 ${conv.outputBitola}mm`,
                                lastMovement: nowIso,
                                history: [entryEvent, prodEvent],
                            };
                            const inserted = await insertItem<StockItem>('stock_items', newLot);
                            createdItems.push(inserted || newLot);
                        }

                        setStock((prev) => [
                            ...createdItems,
                            ...prev.map((item) =>
                                updatedStockMap.has(item.id)
                                    ? { ...item, ...updatedStockMap.get(item.id) }
                                    : item
                            ),
                        ]);

                        logUserAction(
                            `Converteu estoque Fio Máquina → CA-60 na OP #${orderNumber}`,
                            'adminProcesses',
                            `${consumedIds.size} lote(s) Fio Máquina baixado(s) → ${createdItems.length} lote(s) CA-60 gerado(s)`
                        );
                    }}
                    onDeductTransferStock={async ({ transferCode, destination, stockItemIds, performedBy }) => {
                        const nowIso = new Date().toISOString();
                        const todayBr = nowIso.slice(0, 10).split('-').reverse().join('/');
                        const nowTimeBr = new Date(nowIso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
                        const updatedMap = new Map<string, Partial<StockItem>>();

                        for (const id of stockItemIds) {
                            const item = stock.find((s) => s.id === id);
                            if (!item) continue;
                            const transferEvent = {
                                type: `Transferência (${transferCode})`,
                                date: nowIso,
                                details: {
                                    'Ordem': transferCode,
                                    'Destino': destination,
                                    'Data': todayBr,
                                    'Horário': nowTimeBr,
                                    'Responsável': performedBy,
                                },
                            };
                            const changes: Partial<StockItem> = {
                                status: 'Transferido',
                                remainingQuantity: 0,
                                lastMovement: nowIso,
                                history: [...(item.history || []), transferEvent],
                            };
                            await updateItem<StockItem>('stock_items', item.id, changes);
                            updatedMap.set(item.id, changes);
                        }

                        if (updatedMap.size > 0) {
                            setStock((prev) =>
                                prev.map((item) =>
                                    updatedMap.has(item.id)
                                        ? { ...item, ...updatedMap.get(item.id) }
                                        : item
                                )
                            );
                        }

                        logUserAction(
                            `Criou transferência ${transferCode} (${destination})`,
                            'adminProcesses',
                            `${updatedMap.size} lote(s) baixado(s) do estoque`
                        );
                    }}
                    onRestoreTransferStock={async ({ transferCode, stockItemIds, performedBy }) => {
                        const nowIso = new Date().toISOString();
                        const updatedMap = new Map<string, Partial<StockItem>>();

                        for (const id of stockItemIds) {
                            const item = stock.find((s) => s.id === id);
                            if (!item) continue;
                            const restoredQty = Number(item.initialQuantity || item.labelWeight || item.weight || 0);
                            const cleanedHistory = (item.history || []).filter(
                                (h: any) => h?.type !== `Transferência (${transferCode})`
                            );
                            const changes: Partial<StockItem> = {
                                status: 'Disponível',
                                remainingQuantity: restoredQty,
                                lastMovement: nowIso,
                                history: cleanedHistory,
                            };
                            await updateItem<StockItem>('stock_items', item.id, changes);
                            updatedMap.set(item.id, changes);
                        }

                        if (updatedMap.size > 0) {
                            setStock((prev) =>
                                prev.map((item) =>
                                    updatedMap.has(item.id)
                                        ? { ...item, ...updatedMap.get(item.id) }
                                        : item
                                )
                            );
                        }

                        logUserAction(
                            `Cancelou transferência ${transferCode} e estornou estoque`,
                            'adminProcesses',
                            `${updatedMap.size} lote(s) devolvido(s) como Disponível por ${performedBy}`
                        );
                    }}
                    onFinalizeReceivingToStock={async (confData) => {
                        await addConference(confData);
                        logUserAction(
                            `Finalizou entrada de matéria-prima Conf. ${confData.conferenceNumber} (ISGQ-001)`,
                            'adminProcesses',
                            `${confData.lots.length} lote(s) lançados na Gestão de Lotes`
                        );
                    }}
                    showNotification={showNotification}
                />
            );
            case 'pcpBoard': return <PCPBoard
                setPage={setPage}
                productionOrders={productionOrders}
                updateProductionOrder={updateProductionOrder}
                pauseProductionOrder={pauseProductionOrder}
                resumeProductionOrder={resumeProductionOrder}
                stock={stock}
                currentUser={currentUser}
                addProductionOrder={addProductionOrder}
                deleteProductionOrder={deleteProductionOrder}
                showNotification={showNotification}
                gauges={gauges}
                shiftReports={shiftReports}
                downtimeConfigs={downtimeConfigs}
                isPcpFullscreen={isPcpFullscreen}
                setIsPcpFullscreen={setIsPcpFullscreen}
                employees={employees}
                users={users}
                updateProducedQuantity={updateProducedQuantity}
                shiftConfig={pcpShiftConfig}
                onUpdateShiftConfig={setPcpShiftConfig}
                recordLotWeight={recordLotWeight}
                onLogout={handleLogout}
            />;
        }
    };

    const isViewerUser = currentUser?.role === 'viewer';
    const isGestorUser =
        currentUser?.role === 'admin' ||
        currentUser?.role === 'gestor' ||
        currentUser?.username?.toLowerCase() === 'admin' ||
        currentUser?.username?.toLowerCase() === 'gestor' ||
        Boolean(currentUser?.username?.toLowerCase().includes('matheusmiranda'));

    // Monitoramento em tempo real de Requisições (EPI, Peças e Ferramentas) para o Gestor
    useEffect(() => {
        if (!currentUser || !isGestorUser) return;

        let cancelled = false;
        const todayMonthKey = getMonthKeyFromDate(getLocalDateStr());
        const syncPendingRequests = async () => {
            try {
                const todayStr = getLocalDateStr();
                const currentMonthKey = getMonthKeyFromDate(todayStr);
                const [all, allAtt, maintCfg, maintLogs, adminStore] = await Promise.all([
                    loadEpiRequests(),
                    loadAttitudeActions(),
                    fetchMaintenanceConfig(),
                    fetchMaintenanceMonth(currentMonthKey),
                    loadAdminProcessStore(),
                ]);
                if (cancelled) return;
                const pending = all.filter(r => r.status === 'pendente');
                const urgentCount = pending.filter(r => r.priority === 'Urgente').length;
                const partCount = pending.filter(r => r.requestType === 'peca_ferramenta').length;
                const epiCount = pending.length - partCount;
                const latest = pending[0];

                if (prevPendingReqCountRef.current !== null && pending.length > prevPendingReqCountRef.current && latest) {
                    const icon = latest.requestType === 'peca_ferramenta' ? '🔧' : '🦺';
                    showNotification(
                        `${icon} Nova requisição: ${latest.employeeName} pediu ${latest.quantity}x ${latest.item}!`,
                        'info'
                    );
                }
                prevPendingReqCountRef.current = pending.length;

                setPendingRequestsInfo({
                    count: pending.length,
                    urgentCount,
                    epiCount,
                    partCount,
                    latestItem: latest ? `${latest.quantity}x ${latest.item}` : undefined,
                    latestRequester: latest?.employeeName,
                });

                const pendingAtt = allAtt.filter(a => a.status === 'pendente');
                const latestAtt = pendingAtt[0];
                const latestAttCat = latestAtt ? getCategoryMeta(latestAtt.category) : null;
                if (prevPendingAttCountRef.current !== null && pendingAtt.length > prevPendingAttCountRef.current && latestAtt) {
                    showNotification(
                        `🌟 Nova Melhoria/5S: ${latestAtt.employeeName} enviou ${latestAttCat?.label || 'ação'} para validar!`,
                        'success'
                    );
                }
                prevPendingAttCountRef.current = pendingAtt.length;
                setPendingAttitudeInfo({
                    count: pendingAtt.length,
                    latestSender: latestAtt?.employeeName,
                    latestLabel: latestAttCat ? `${latestAttCat.emoji} ${latestAttCat.label}` : undefined,
                });

                const pendingMaint = getPendingMaintenanceForDate(todayStr, maintLogs, maintCfg);
                const dailyCount = pendingMaint.filter(a => a.frequency === 'turno_8h' || a.frequency === 'diario').length;
                const weeklyCount = pendingMaint.filter(a => a.frequency === 'semanal').length;
                const otherCount = pendingMaint.length - dailyCount - weeklyCount;
                const operatorCount = pendingMaint.filter(a => a.role === 'OPERADOR').length;
                const mechanicCount = pendingMaint.filter(a => a.role === 'MECÂNICO').length;
                setPendingMaintenanceInfo({
                    count: pendingMaint.length,
                    dailyCount,
                    weeklyCount,
                    otherCount,
                    operatorCount,
                    mechanicCount,
                });

                const noOpList = Object.values(adminStore.machineNoOpAlerts || {});
                setMachineNoOpAlerts(noOpList);

                const pcpDeliveryList = Object.values(adminStore.cards || {})
                    .filter((c) => !c.archived && c.stage === 'levar_pcp_samuel' && !c.pcpDeliveryAlertMuted)
                    .map((c) => ({
                        id: c.id,
                        orderNumber: c.orderNumber,
                        machine: c.machineLabel || c.sector,
                        quantityLabel: c.quantityLabel,
                    }));
                setPendingPcpDeliveryOps(pcpDeliveryList);

                try {
                    const eqps = await loadMeasuringEquipment();
                    setCalibrationAlerts(getCalibrationAlertsSummary(eqps));
                } catch {}
            } catch {
                // ignore
            }
        };

        syncPendingRequests();
        const interval = setInterval(syncPendingRequests, 25000);
        const channel = supabase
            .channel('gestor-epi-parts-requests-watch')
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'pcp_shift_config', filter: 'id=eq.sgq_dsgq011_measuring_equipment_v1' },
                () => {
                    syncPendingRequests();
                }
            )
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'pcp_shift_config', filter: 'id=eq.epi_requests_v1' },
                () => {
                    syncPendingRequests();
                }
            )
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'pcp_shift_config', filter: 'id=eq.employee_attitude_actions_v1' },
                () => {
                    syncPendingRequests();
                }
            )
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'pcp_shift_config', filter: `id=eq.maint_trefila_${todayMonthKey}` },
                () => {
                    syncPendingRequests();
                }
            )
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'pcp_shift_config', filter: 'id=eq.admin_process_kanban_v1' },
                () => {
                    syncPendingRequests();
                }
            )
            .subscribe();

        return () => {
            cancelled = true;
            clearInterval(interval);
            supabase.removeChannel(channel);
        };
    }, [currentUser?.id, isGestorUser]);

    const isPcpFocus = (page === 'pcpBoard' && (isPcpFullscreen || isViewerUser));

    return (
        <div className={`app-container ${isPcpFocus ? 'pcp-fullscreen-active' : ''}`}>
            {notification && <Notification message={notification.message} type={notification.type} onClose={() => setNotification(null)} />}
            {currentUser && page !== 'login' && !isPcpFocus && (
                <>
                    <div className={`sidebar-overlay ${isMobileMenuOpen ? 'active' : ''}`} onClick={() => setIsMobileMenuOpen(false)} />
                    <Sidebar
                        page={page}
                        setPage={(p) => { setPage(p); setIsMobileMenuOpen(false); }}
                        currentUser={currentUser}
                        notificationCount={pendingKaizenCount}
                        pendingRequestsCount={isGestorUser ? pendingRequestsInfo.count : 0}
                        pendingMaintenanceCount={isGestorUser ? pendingMaintenanceInfo.count : 0}
                        isMobileMenuOpen={isMobileMenuOpen}
                        onLogout={handleLogout}
                    />
                </>
            )}
            <main className={`main-content ${isPcpFocus ? '!p-0 !m-0 !w-full !max-w-full overflow-hidden' : ''}`}>
                {currentUser && page !== 'login' && !isPcpFocus && (
                    <header className="top-bar no-print">
                        <div className="flex items-center gap-4">
                            <button onClick={() => setIsMobileMenuOpen(true)} className="mobile-menu-btn">
                                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-6 h-6"><path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" /></svg>
                            </button>
                            <span className="hidden sm:flex text-slate-400 text-sm font-black uppercase tracking-widest items-center gap-2">
                                <div className="w-1.5 h-1.5 rounded-full bg-slate-400"></div>
                                {page === 'trefilaInProgress' ? 'Produção Trefila' :
                                    page === 'trelicaInProgress' ? 'Produção Treliça' :
                                        page === 'trefilaControl' ? 'Controle Trefila' :
                                            page === 'trelicaControl' ? 'Controle Treliça' :
                                                page === 'pcpBoard' ? 'Quadro PCP' :
                                                    page === 'adminProcesses' ? 'Processos ADM (Kanban)' :
                                                        page === 'maintenance' ? 'Manutenção Preventiva' :
                                                        page === 'qualitySgq' ? 'ISO 9001 / SGQ' :
                                                            page === 'statisticalControl' ? 'Controle Estatístico (QLP)' :
                                                                page === 'epiRequests' ? 'Requisições (EPI / Peças)' :
                                                                    page === 'stockLabels' ? 'Gerar Etiquetas de Lotes' :
                                                                        page === 'trefilaFechamentoOP' ? 'Fechamento de OP (Rendimento)' :
                                                                            page === 'trelicaFinalReport' ? 'Relatório Final - Treliça' :
                                                                                page === 'productionDashboard' ? 'Painel de Controle' :
                                                            page.charAt(0).toUpperCase() + page.slice(1).replace(/([A-Z])/g, ' $1')}
                            </span>
                        </div>


                        <div className="flex-1 flex justify-center px-2 sm:mx-4 overflow-hidden h-[32px] sm:h-[36px]">
                            <div className="flex items-center gap-2 sm:gap-3 px-3 sm:px-6 py-1 bg-gradient-to-r from-blue-50 to-slate-50 rounded-full border border-blue-100 shadow-sm w-full max-w-[500px]">
                                <span
                                    onClick={handleSecretLampTap}
                                    className="text-sm sm:text-lg leading-none select-none"
                                >
                                    💡
                                </span>
                                <span key={fraseIndex} className="text-[#0F3F5C] text-[10px] sm:text-xs font-bold italic tracking-tight sm:tracking-wide truncate animate-fade-in flex-1 text-center">
                                    "{motivacionais[fraseIndex]}"
                                </span>
                            </div>
                        </div>

                        <div className="flex items-center gap-2 sm:gap-4 shrink-0">
                            <button
                                type="button"
                                onClick={() => setIsK7QuickModalOpen(true)}
                                title="Abrir Cassetes K7 ASIC-M (3D, Vídeos, Fotos e Peças)"
                                className="flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-full bg-gradient-to-r from-[#0F3F5C] to-[#0284C7] hover:from-[#092334] hover:to-[#0369A1] text-white text-[11px] font-black uppercase tracking-wide shadow-sm transition cursor-pointer"
                            >
                                <span>🧊</span>
                                <span>K7 3D</span>
                            </button>
                            {isGestorUser && calibrationAlerts && calibrationAlerts.totalAlerts > 0 && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        try { sessionStorage.setItem('msm_sgq_open_tab', 'dsgq011'); } catch {}
                                        setPage('qualitySgq');
                                    }}
                                    title={`DSGQ 011 (Calibração): ${calibrationAlerts.expiredCount + calibrationAlerts.unfitCount} vencido(s)/inapto(s), ${calibrationAlerts.expiringSoonCount} próximo(s) a vencer`}
                                    className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full text-[11px] font-black uppercase tracking-wide shadow-sm transition cursor-pointer animate-pulse ${
                                        calibrationAlerts.expiredCount + calibrationAlerts.unfitCount > 0
                                            ? 'bg-rose-600 hover:bg-rose-500 text-white'
                                            : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                                    }`}
                                >
                                    <span>📏</span>
                                    <span>
                                        {calibrationAlerts.totalAlerts} Calibr.
                                    </span>
                                </button>
                            )}
                            {isGestorUser && pendingPcpDeliveryOps.length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => setPage('adminProcesses')}
                                    title={`OP(s) finalizada(s) aguardando levar p/ PCP (Samuel): ${pendingPcpDeliveryOps.map(o => `#${o.orderNumber}`).join(', ')}`}
                                    className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full text-[11px] font-black uppercase tracking-wide shadow-sm transition cursor-pointer bg-indigo-600 hover:bg-indigo-500 text-white animate-pulse"
                                >
                                    <span>📤</span>
                                    <span>
                                        {pendingPcpDeliveryOps.length} PCP Samuel
                                    </span>
                                </button>
                            )}
                            {isGestorUser && machineNoOpAlerts.length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => setPage('adminProcesses')}
                                    title={machineNoOpAlerts.map(a => `${a.machineName}: ${a.message}`).join(' | ')}
                                    className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full text-[11px] font-black uppercase tracking-wide shadow-sm transition cursor-pointer bg-rose-600 hover:bg-rose-500 text-white animate-pulse"
                                >
                                    <span>🚨</span>
                                    <span>
                                        {machineNoOpAlerts.length} Sem OP
                                    </span>
                                </button>
                            )}
                            {isGestorUser && pendingMaintenanceInfo.count > 0 && (
                                <button
                                    type="button"
                                    onClick={() => setPage('maintenance')}
                                    title={`Trefila 1: ${pendingMaintenanceInfo.count} item(ns) de manutenção pendente(s) hoje`}
                                    className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full text-[11px] font-black uppercase tracking-wide shadow-sm transition cursor-pointer bg-orange-600 hover:bg-orange-500 text-white animate-pulse"
                                >
                                    <span>🔧</span>
                                    <span>
                                        {pendingMaintenanceInfo.count} Manut.
                                    </span>
                                </button>
                            )}
                            {isGestorUser && pendingAttitudeInfo.count > 0 && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        try { sessionStorage.setItem('msm_people_open_tab', 'cha'); } catch { }
                                        setPage('peopleManagement');
                                    }}
                                    title={`${pendingAttitudeInfo.count} melhoria(s) / 5S aguardando validação para somar pontos na Atitude`}
                                    className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full text-[11px] font-black uppercase tracking-wide shadow-sm transition cursor-pointer bg-emerald-600 hover:bg-emerald-500 text-white animate-pulse"
                                >
                                    <span>🌟</span>
                                    <span>
                                        {pendingAttitudeInfo.count} 5S
                                    </span>
                                </button>
                            )}
                            {isGestorUser && pendingRequestsInfo.count > 0 && (
                                <button
                                    type="button"
                                    onClick={() => setPage('epiRequests')}
                                    title={`${pendingRequestsInfo.count} requisição(ões) pendente(s): ${pendingRequestsInfo.epiCount} EPI(s), ${pendingRequestsInfo.partCount} Peça(s)/Ferramenta(s)`}
                                    className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full text-[11px] font-black uppercase tracking-wide shadow-sm transition cursor-pointer animate-pulse ${
                                        pendingRequestsInfo.urgentCount > 0
                                            ? 'bg-rose-600 hover:bg-rose-500 text-white'
                                            : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                                    }`}
                                >
                                    <span>{pendingRequestsInfo.urgentCount > 0 ? '🚨' : '🔔'}</span>
                                    <span>
                                        {pendingRequestsInfo.count} {pendingRequestsInfo.count === 1 ? 'Requisição' : 'Requisições'}
                                    </span>
                                </button>
                            )}
                            <div className="hidden sm:flex flex-col items-end">
                                <span className="text-sm font-bold text-slate-800">{currentUser?.username}</span>
                                <span className="text-[10px] text-slate-400 uppercase tracking-wider font-bold">{currentUser?.role}</span>
                            </div>
                            <button onClick={handleLogout} className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"><svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" /></svg></button>
                        </div>
                    </header>
                )}
                {/* Faixa de Alerta no Dashboard / Quadro PCP para Equipamentos de Medição (DSGQ 011) Vencidos / Próximos a Vencer */}
                {currentUser && isGestorUser && !isPcpFocus && (page === 'pcpBoard' || page === 'productionDashboard') && calibrationAlerts && calibrationAlerts.totalAlerts > 0 && (
                    <div className="no-print px-4 pt-3">
                        <button
                            type="button"
                            onClick={() => {
                                try { sessionStorage.setItem('msm_sgq_open_tab', 'dsgq011'); } catch {}
                                setPage('qualitySgq');
                            }}
                            className={`w-full rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-left shadow-lg border-2 transition cursor-pointer ${
                                calibrationAlerts.expiredCount + calibrationAlerts.unfitCount > 0
                                    ? 'border-rose-500 bg-gradient-to-r from-rose-700 via-red-600 to-rose-600 hover:from-rose-800 hover:to-red-700 text-white'
                                    : 'border-amber-400 bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-400 hover:from-amber-600 hover:to-amber-500 text-slate-950'
                            }`}
                        >
                            <div className="flex items-center gap-3 min-w-0">
                                <span className="text-2xl shrink-0">📏</span>
                                <div className="min-w-0">
                                    <div className="text-xs sm:text-sm font-black uppercase tracking-wide">
                                        DSGQ 011 (ISO 9001):{' '}
                                        {calibrationAlerts.expiredCount + calibrationAlerts.unfitCount > 0
                                            ? `${calibrationAlerts.expiredCount + calibrationAlerts.unfitCount} equipamento(s) de medição VENCIDO(S)`
                                            : `${calibrationAlerts.expiringSoonCount} equipamento(s) de medição PRÓXIMO(S) A VENCER`}
                                        {calibrationAlerts.expiredCount + calibrationAlerts.unfitCount > 0 && calibrationAlerts.expiringSoonCount > 0
                                            ? ` + ${calibrationAlerts.expiringSoonCount} a vencer`
                                            : ''}
                                    </div>
                                    <div className="text-[11px] font-bold opacity-90 truncate">
                                        {[...calibrationAlerts.expiredItems, ...calibrationAlerts.expiringItems]
                                            .slice(0, 4)
                                            .map((e) => `${e.code} (${e.name})`)
                                            .join(' • ')}
                                    </div>
                                </div>
                            </div>
                            <span className="px-3 py-1.5 rounded-lg bg-black/20 font-black text-xs shrink-0">
                                Abrir DSGQ 011 ›
                            </span>
                        </button>
                    </div>
                )}
                {/* Faixa de Alerta no Dashboard / Quadro PCP quando houver OP Finalizada faltando levar p/ PCP (Samuel) */}
                {currentUser && isGestorUser && !isPcpFocus && (page === 'pcpBoard' || page === 'productionDashboard') && pendingPcpDeliveryOps.length > 0 && (
                    <div className="no-print px-4 pt-3">
                        <button
                            type="button"
                            onClick={() => setPage('adminProcesses')}
                            className="w-full rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-left shadow-lg shadow-indigo-500/20 border-2 border-indigo-500 bg-gradient-to-r from-indigo-700 via-blue-700 to-sky-600 hover:from-indigo-800 hover:to-sky-700 text-white transition cursor-pointer"
                        >
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                                <span className="text-xl shrink-0 bg-white/20 rounded-lg p-1.5 animate-bounce">📤</span>
                                <div className="min-w-0 leading-snug">
                                    <div className="text-xs sm:text-sm font-black uppercase tracking-wide">
                                        📋 {pendingPcpDeliveryOps.length}{' '}
                                        {pendingPcpDeliveryOps.length === 1
                                            ? 'OP FINALIZADA — FALTA LEVAR P/ PCP (SAMUEL)!'
                                            : 'OPS FINALIZADAS — FALTA LEVAR P/ PCP (SAMUEL)!'}
                                    </div>
                                    <div className="text-[11px] sm:text-xs font-bold text-sky-100 mt-0.5 flex flex-wrap items-center gap-x-2">
                                        {pendingPcpDeliveryOps.map((op, idx) => (
                                            <span key={op.id}>
                                                {idx > 0 ? ' • ' : ''}
                                                <strong>OP #{op.orderNumber}</strong> ({op.machine}
                                                {op.quantityLabel ? ` • ${op.quantityLabel}` : ''})
                                            </span>
                                        ))}
                                    </div>
                                </div>
                            </div>
                            <span className="px-3.5 py-1.5 rounded-lg text-xs font-black uppercase shrink-0 bg-white text-indigo-800 shadow-sm">
                                Processos ADM ›
                            </span>
                        </button>
                    </div>
                )}

                {/* Faixa de Alerta no Dashboard / Quadro PCP quando houver Máquina Sem OP (Verificar com PCP Samuel) */}
                {currentUser && isGestorUser && !isPcpFocus && (page === 'pcpBoard' || page === 'productionDashboard') && machineNoOpAlerts.length > 0 && (
                    <div className="no-print px-4 pt-3">
                        <button
                            type="button"
                            onClick={() => setPage('adminProcesses')}
                            className="w-full rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-left shadow-lg shadow-rose-500/20 border-2 border-rose-600 bg-gradient-to-r from-rose-700 via-rose-600 to-red-600 hover:from-rose-800 hover:to-red-700 text-white transition cursor-pointer"
                        >
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                                <span className="text-xl shrink-0 bg-white/20 rounded-lg p-1.5 animate-bounce">🚨</span>
                                <div className="min-w-0 leading-snug">
                                    <div className="text-xs sm:text-sm font-black uppercase tracking-wide">
                                        ⚠️ ALERTA PCP (SAMUEL): {machineNoOpAlerts.map(a => a.machineName).join(', ')} SEM OP!
                                    </div>
                                    <div className="text-[11px] sm:text-xs font-bold text-rose-100 mt-0.5 flex flex-wrap items-center gap-x-2">
                                        {machineNoOpAlerts.map((a, idx) => (
                                            <span key={a.machineName}>
                                                {idx > 0 ? ' • ' : ''}
                                                <strong>{a.machineName}:</strong> {a.message}
                                            </span>
                                        ))}
                                    </div>
                                </div>
                            </div>
                            <span className="px-3.5 py-1.5 rounded-lg text-xs font-black uppercase shrink-0 bg-white text-rose-700 shadow-sm">
                                Processos ADM ›
                            </span>
                        </button>
                    </div>
                )}

                {/* Faixa de Alerta no Dashboard / Quadro PCP quando houver Manutenções Agendadas pendentes na Trefila 1 */}
                {currentUser && isGestorUser && !isPcpFocus && (page === 'pcpBoard' || page === 'productionDashboard') && pendingMaintenanceInfo.count > 0 && (
                    <div className="no-print px-4 pt-3">
                        <button
                            type="button"
                            onClick={() => setPage('maintenance')}
                            className="w-full rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-left shadow-lg shadow-orange-500/20 border-2 border-orange-500 bg-gradient-to-r from-orange-600 via-orange-500 to-amber-500 hover:from-orange-700 hover:to-amber-600 text-white transition cursor-pointer"
                        >
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                                <span className="text-xl shrink-0 bg-white/20 rounded-lg p-1.5 animate-bounce">🔧</span>
                                <div className="min-w-0 leading-snug">
                                    <div className="text-xs sm:text-sm font-black uppercase tracking-wide flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                        <span>
                                            ⚠️ TREFILA 1: {pendingMaintenanceInfo.count}{' '}
                                            {pendingMaintenanceInfo.count === 1 ? 'MANUTENÇÃO PENDENTE HOJE' : 'MANUTENÇÕES PENDENTES HOJE'}
                                        </span>
                                    </div>
                                    <div className="text-[11px] sm:text-xs font-bold text-orange-50/95 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                                        <span>
                                            {[
                                                pendingMaintenanceInfo.dailyCount > 0 ? `Diárias: ${pendingMaintenanceInfo.dailyCount}` : '',
                                                pendingMaintenanceInfo.weeklyCount > 0 ? `Semanais: ${pendingMaintenanceInfo.weeklyCount}` : '',
                                                pendingMaintenanceInfo.otherCount > 0 ? `Mensal/Periód.: ${pendingMaintenanceInfo.otherCount}` : '',
                                            ].filter(Boolean).join(' • ')}
                                        </span>
                                        <span className="opacity-70">|</span>
                                        <span>👷 Op: {pendingMaintenanceInfo.operatorCount} • 🛠️ Mec: {pendingMaintenanceInfo.mechanicCount}</span>
                                    </div>
                                </div>
                            </div>
                            <span className="px-3.5 py-1.5 rounded-lg text-xs font-black uppercase shrink-0 bg-white text-orange-700 shadow-sm">
                                Abrir Checklist ›
                            </span>
                        </button>
                    </div>
                )}

                {/* Faixa de Alerta no Dashboard / Quadro PCP quando houver Melhorias/5S aguardando validação */}
                {currentUser && isGestorUser && !isPcpFocus && (page === 'pcpBoard' || page === 'productionDashboard') && pendingAttitudeInfo.count > 0 && (
                    <div className="no-print px-4 pt-3">
                        <button
                            type="button"
                            onClick={() => {
                                try { sessionStorage.setItem('msm_people_open_tab', 'cha'); } catch { }
                                setPage('peopleManagement');
                            }}
                            className="w-full rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 text-left shadow-sm border bg-emerald-50 border-emerald-300 hover:bg-emerald-100 text-emerald-950 transition cursor-pointer"
                        >
                            <div className="flex items-center gap-2.5 min-w-0">
                                <span className="text-lg shrink-0 animate-bounce">🌟</span>
                                <div className="min-w-0 text-xs sm:text-sm">
                                    <span className="font-black uppercase">
                                        {pendingAttitudeInfo.count}{' '}
                                        {pendingAttitudeInfo.count === 1 ? 'Melhoria / 5S para Validar' : 'Melhorias / 5S para Validar'}
                                    </span>
                                    {pendingAttitudeInfo.latestSender && (
                                        <span className="hidden sm:inline text-xs font-semibold opacity-85 ml-2">
                                            — Última: <strong>{pendingAttitudeInfo.latestSender}</strong> ({pendingAttitudeInfo.latestLabel})
                                        </span>
                                    )}
                                </div>
                            </div>
                            <span className="px-3 py-1 rounded-lg text-xs font-black uppercase shrink-0 bg-emerald-600 text-white">
                                Validar ›
                            </span>
                        </button>
                    </div>
                )}

                {/* Faixa de Alerta no Dashboard / Quadro PCP quando houver requisições pendentes */}
                {currentUser && isGestorUser && !isPcpFocus && (page === 'pcpBoard' || page === 'productionDashboard') && pendingRequestsInfo.count > 0 && (
                    <div className="no-print px-4 pt-3">
                        <button
                            type="button"
                            onClick={() => setPage('epiRequests')}
                            className={`w-full rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 text-left shadow-sm border transition cursor-pointer ${
                                pendingRequestsInfo.urgentCount > 0
                                    ? 'bg-rose-50 border-rose-300 hover:bg-rose-100 text-rose-950'
                                    : 'bg-amber-50 border-amber-300 hover:bg-amber-100 text-amber-950'
                            }`}
                        >
                            <div className="flex items-center gap-2.5 min-w-0">
                                <span className="text-lg shrink-0 animate-bounce">
                                    {pendingRequestsInfo.urgentCount > 0 ? '🚨' : '🔔'}
                                </span>
                                <div className="min-w-0 text-xs sm:text-sm">
                                    <span className="font-black uppercase">
                                        {pendingRequestsInfo.count}{' '}
                                        {pendingRequestsInfo.count === 1 ? 'Requisição Pendente' : 'Requisições Pendentes'}
                                    </span>
                                    <span className="font-semibold ml-1.5">
                                        ({pendingRequestsInfo.epiCount > 0 ? `🦺 ${pendingRequestsInfo.epiCount} EPI` : ''}
                                        {pendingRequestsInfo.epiCount > 0 && pendingRequestsInfo.partCount > 0 ? ' • ' : ''}
                                        {pendingRequestsInfo.partCount > 0 ? `🔧 ${pendingRequestsInfo.partCount} Peça/Ferram.` : ''})
                                    </span>
                                    {pendingRequestsInfo.latestRequester && (
                                        <span className="hidden md:inline text-xs opacity-80 ml-2">
                                            — Último: <strong>{pendingRequestsInfo.latestRequester}</strong> ({pendingRequestsInfo.latestItem})
                                        </span>
                                    )}
                                </div>
                            </div>
                            <span className={`px-3 py-1 rounded-lg text-xs font-black uppercase shrink-0 ${
                                pendingRequestsInfo.urgentCount > 0 ? 'bg-rose-600 text-white' : 'bg-amber-500 text-slate-950'
                            }`}>
                                Atender ›
                            </span>
                        </button>
                    </div>
                )}
                <div className={currentUser && page !== 'login' && !isPcpFocus ? 'p-4' : ''}>
                    {renderPage()}
                </div>
                <ShiftMotivationPrompt currentUser={currentUser} setPage={setPage} />
                <PwaInstallPrompt />
                {isK7QuickModalOpen && (
                    <TrefilaK7ManagerModal
                        isOpen={isK7QuickModalOpen}
                        onClose={() => setIsK7QuickModalOpen(false)}
                        currentUser={currentUser}
                        showNotification={showNotification}
                    />
                )}
                {isPersonalVaultOpen && (currentUser?.username || '').trim().toLowerCase() === 'gestor' && (
                    <PersonalFinanceVaultModal
                        isOpen={isPersonalVaultOpen}
                        onClose={() => setIsPersonalVaultOpen(false)}
                        currentUser={currentUser}
                    />
                )}
            </main>
        </div>
    );
};

export default App;
